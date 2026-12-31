const EDITOR_TEX_SELECTOR = '.tex[data-tex],.tex-display[data-tex]';
const TEX_EDITING = '.tex-editing';
let activeTex = null;
let composingTex = false;

function texDelimiter(el) {
  return el.classList.contains('tex-display') ? '$$' : '$';
}

function texSource(text) {
  return text.replace(/\u200b/g, '').replace(/\u00a0/g, ' ');
}

function renderEditorTex(el) {
  el.classList.remove('tex-editing');
  el.setAttribute('contenteditable', 'false');
  const source = el.dataset.tex;
  if (source && typeof katex !== 'undefined') {
    try {
      katex.render(source, el, { throwOnError: false, displayMode: texDelimiter(el) === '$$' });
      return;
    } catch (e) {}
  }
  el.textContent = source || texDelimiter(el);
}

function commitTexSource(el, source, emptyText = '') {
  if (source.trim()) {
    el.dataset.tex = source;
    renderEditorTex(el);
    return;
  }
  el.classList.remove('tex', 'tex-display', 'tex-editing');
  el.removeAttribute('data-tex');
  el.removeAttribute('contenteditable');
  el.textContent = emptyText;
}

// Attach large journals with Chromium's native lazy image loading. Explicit
// loading preferences are preserved. Generated hints stay out of history.
const journalImages = new WeakSet();
let hasLazyImages = false;
function mountDiaryHTML(html) {
  hasLazyImages = false;
  if (!directoryHandle?.journal || !/<img\b/i.test(html) || !('loading' in HTMLImageElement.prototype)) {
    doc.innerHTML = html;
    return;
  }
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const img of template.content.querySelectorAll('img:not([loading])')) {
    img.loading = 'lazy';
    journalImages.add(img);
    hasLazyImages = true;
  }
  doc.replaceChildren(template.content);
}

function editorSnapshotElement(root) {
  const grouped = root === doc && root.querySelector('section.editor-group');
  let hints;
  if (hasLazyImages) {
    const images = root.matches('img') ? [root] : root.querySelectorAll('img[loading="lazy"]');
    for (let i = 0; i < images.length; i++) {
      if (journalImages.has(images[i])) (hints ??= []).push(i);
    }
  }
  if (!grouped && !hints && !root.matches(TEX_EDITING) && !root.querySelector(TEX_EDITING + ',' + TASK_SOURCE_UI)) return root;
  // Keep the live caret while serializing formulas and removing editor controls.
  const copy = root.cloneNode(true);
  if (hints) {
    const copies = copy.matches('img') ? [copy] : copy.querySelectorAll('img[loading="lazy"]');
    for (const i of hints) copies[i].removeAttribute('loading');
  }
  if (grouped) flattenEditorGroups(copy);
  const drafts = copy.matches(TEX_EDITING) ? [copy] : copy.querySelectorAll(TEX_EDITING);
  for (const el of drafts) commitTexSource(el, texSource(el.textContent), el.dataset.tex ? '' : texDelimiter(el));
  copy.querySelectorAll(TASK_SOURCE_UI).forEach(element => element.remove());
  return copy;
}

function editorSnapshotHTML() {
  if (editWindow) return snapshotHTML(captureSnapshot());
  return diaryHTMLWithTasks(editorSnapshotElement(doc).innerHTML);
}

function texSelection(el, selection = window.getSelection()) {
  return el.contains(selection.anchorNode) && el.contains(selection.focusNode);
}

function placeCaretAroundTex(el, before) {
  const range = document.createRange();
  range.selectNode(el);
  range.collapse(before);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

function finishTexEdit({ direction = null, cancel = false, discardEmpty = false } = {}) {
  if (!activeTex) return;
  const { el, original, inserted } = activeTex;
  activeTex = null;
  if (!doc.contains(el)) return;
  const edited = texSource(el.textContent);
  if (direction !== null || texSelection(el)) placeCaretAroundTex(el, direction === 'before');
  const source = cancel ? original : edited;
  const emptyText = inserted && !cancel && !discardEmpty ? texDelimiter(el) : '';
  commitTexSource(el, source, emptyText);
  if (!source.trim() && !emptyText) el.remove();
  resetWritingBaseline();
  if (inserted || edited !== original) {
    commitKeyboardEdit();
  }
}

function beginTexEdit(el, fromLeft = false, inserted = false) {
  if (!editorHost().isContentEditable || !doc.contains(el) || el.closest('.folded-block')) return false;
  if (activeTex?.el === el) return true;
  finishTexEdit();
  if (!inserted) pushUndo();
  activeTex = { el, original: el.dataset.tex, inserted, closingDollar: false };
  el.classList.add('tex-editing');
  el.removeAttribute('contenteditable');
  el.textContent = el.dataset.tex || '\u200b';
  window.getSelection().collapse(el.firstChild, fromLeft ? 0 : el.firstChild.length);
  resetWritingBaseline();
  return true;
}

function createEditorTex(source, display) {
  const el = document.createElement('span');
  el.className = display ? 'tex-display' : 'tex';
  el.dataset.tex = source;
  return el;
}

function texTextBeforeCaret(el, selection) {
  const prefix = document.createRange();
  prefix.selectNodeContents(el);
  prefix.setEnd(selection.anchorNode, selection.anchorOffset);
  return texSource(prefix.toString());
}

function afterTextIsEscaped(text) {
  return Boolean((text.match(/\\+$/)?.[0].length || 0) % 2);
}

function adjacentEditorTex(backward) {
  const selection = window.getSelection();
  if (!selection.rangeCount || !selection.isCollapsed) return null;
  const caret = selection.getRangeAt(0);
  const anchor = caret.startContainer;
  const element = anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement;
  if (!doc.contains(element) || element.closest('pre,code,[contenteditable="false"]')) return null;
  if (anchor.nodeType === Node.TEXT_NODE) {
    const between = backward ? anchor.data.slice(0, caret.startOffset) : anchor.data.slice(caret.startOffset);
    if (between.replace(/\u200b/g, '')) return null;
  }
  const block = element.closest('p,div,li,td,th,blockquote,h1,h2,h3,h4,h5,h6') || doc;
  for (const formula of block.querySelectorAll(EDITOR_TEX_SELECTOR)) {
    const gap = document.createRange();
    gap.selectNode(formula);
    gap.collapse(!backward);
    const side = caret.comparePoint(gap.startContainer, gap.startOffset);
    if (backward ? side > 0 : side < 0) continue;
    if (backward) gap.setEnd(anchor, caret.startOffset);
    else gap.setStart(anchor, caret.startOffset);
    const fragment = gap.cloneContents();
    if (!fragment.textContent.replace(/\u200b/g, '') && !fragment.querySelector('br,img,input,hr,table,pre,.tex,.tex-display')) return formula;
  }
  return null;
}

function handleTexKeydown(event) {
  if (event.defaultPrevented || event.isComposing || composingTex || event.altKey || event.ctrlKey || event.metaKey) return false;
  const selection = window.getSelection();
  const el = activeTex?.el;
  if (el && texSelection(el, selection)) {
    if (event.key === 'Escape') {
      event.preventDefault();
      finishTexEdit({ direction: 'after', cancel: true });
    } else if (event.key === 'Tab' || event.key === 'Enter') {
      event.preventDefault();
      finishTexEdit({ direction: event.key === 'Tab' && event.shiftKey ? 'before' : 'after' });
    } else if (!event.shiftKey && selection.isCollapsed) {
      const before = texTextBeforeCaret(el, selection);
      const length = texSource(el.textContent).length;
      if ((event.key === 'ArrowLeft' && !before.length) || (event.key === 'ArrowRight' && before.length === length)) {
        event.preventDefault();
        finishTexEdit({ direction: event.key === 'ArrowLeft' ? 'before' : 'after' });
      }
    }
    return true;
  }
  if (!event.shiftKey && editorHost().isContentEditable && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    const backward = event.key === 'ArrowLeft';
    const formula = adjacentEditorTex(backward);
    if (formula && beginTexEdit(formula, !backward)) {
      event.preventDefault();
      return true;
    }
  }
  return false;
}

function deleteTexSource(event, el, selection, backward) {
  const length = texSource(el.textContent).length;
  if (!length) {
    event.preventDefault();
    finishTexEdit({ direction: 'after', discardEmpty: true });
    return;
  }
  const offset = texTextBeforeCaret(el, selection).length;
  if (selection.isCollapsed && (backward ? offset === 0 : offset === length)) {
    event.preventDefault();
    return;
  }
  const target = event.getTargetRanges?.()[0];
  const deletion = selection.getRangeAt(0).cloneRange();
  if (target) {
    deletion.setStart(target.startContainer, target.startOffset);
    deletion.setEnd(target.endContainer, target.endOffset);
  }
  const removingAll = texSource(deletion.toString()).length === length;
  if (!removingAll && !(selection.isCollapsed && !target && length === 1)) return;
  // Chromium otherwise removes the inline element when its last character is deleted.
  event.preventDefault();
  el.textContent = '\u200b';
  selection.collapse(el.firstChild, 1);
  doc.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: event.inputType }));
}

function handleTexBeforeInput(event) {
  if (!activeTex && !event.inputType.startsWith('delete') && event.data !== '$' && event.data !== '$$') return;
  if (event.defaultPrevented || !event.cancelable || event.isComposing || composingTex || !editorHost().isContentEditable) return;
  const selection = window.getSelection();
  const el = activeTex?.el;
  const inside = el && texSelection(el, selection);
  if (event.inputType.startsWith('delete')) {
    const backward = event.inputType.endsWith('Backward');
    if (inside) {
      deleteTexSource(event, el, selection, backward);
    } else if (selection.isCollapsed && /^deleteContent(Backward|Forward)$/.test(event.inputType)) {
      const formula = adjacentEditorTex(backward);
      if (formula && beginTexEdit(formula, !backward)) event.preventDefault();
    }
    return;
  }
  if (inside && (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak')) {
    event.preventDefault();
    finishTexEdit({ direction: 'after' });
    return;
  }
  if (event.inputType !== 'insertText' || (event.data !== '$' && event.data !== '$$')) {
    if (inside) activeTex.closingDollar = false;
    return;
  }
  if (inside) {
    if (!selection.isCollapsed) return;
    const prefix = texTextBeforeCaret(el, selection);
    if (prefix.length !== texSource(el.textContent).length || afterTextIsEscaped(prefix)) return;
    event.preventDefault();
    if (!prefix && activeTex.inserted && texDelimiter(el) === '$') {
      el.classList.replace('tex', 'tex-display');
    } else if (texDelimiter(el) === '$$' && event.data === '$' && !activeTex.closingDollar) {
      activeTex.closingDollar = true;
    } else {
      finishTexEdit({ direction: 'after' });
    }
    return;
  }
  if (!selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!doc.contains(range.commonAncestorContainer)) return;
  const start = range.startContainer;
  const parent = start.nodeType === Node.ELEMENT_NODE ? start : start.parentElement;
  if (parent.closest('pre,code,[contenteditable="false"]') || range.cloneContents().querySelector('p,div,li,table,br,.tex,.tex-display')) return;
  if (start.nodeType === Node.TEXT_NODE && afterTextIsEscaped(start.data.slice(0, range.startOffset))) return;
  event.preventDefault();
  pushUndo();
  const formula = createEditorTex(range.toString(), event.data === '$$');
  formula.dataset.writtenOn = todayStr();
  range.deleteContents();
  range.insertNode(formula);
  beginTexEdit(formula, false, true);
}

function bindTexEditor() {
  doc.addEventListener('beforeinput', handleTexBeforeInput);
  doc.addEventListener('compositionstart', () => { composingTex = true; });
  doc.addEventListener('compositionend', () => { composingTex = false; });
  doc.addEventListener('blur', () => finishTexEdit());
  document.addEventListener('selectionchange', () => {
    if (activeTex && !composingTex && !texSelection(activeTex.el)) finishTexEdit();
  });
}
