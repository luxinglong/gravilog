// One temporary editing host, centred on the caret. All other blocks remain
// mounted in the same scrolling document. A native selection can span the
// whole document whenever we restore the outer editing host.
let editWindow = null;
let movingEditorFocus = false;
const EDIT_WINDOW_RADIUS = 48;
const EDIT_WINDOW_MIN = 240;

function editorHost() {
  return editWindow || doc;
}

function editorBlockParent(node) {
  return node === doc || isEditorGroup(node) || (!!editWindow && node === editWindow);
}

// History and exports always see the original sequence of top-level nodes.
function* diaryBlocks() {
  for (let node = doc.firstChild; node; node = node.nextSibling) {
    if (node === editWindow || isEditorGroup(node)) {
      for (let child = node.firstChild; child; child = child.nextSibling) yield child;
    } else yield node;
  }
}

function moveEditorFocus(change, focus, anchor, offset, end = anchor, endOffset = offset) {
  const scroll = doc.scrollTop;
  movingEditorFocus = true;
  try {
    change();
    if (focus) editorHost().focus({ preventScroll: true });
    if (anchor && doc.contains(anchor) && doc.contains(end)) {
      getSelection().setBaseAndExtent(anchor, offset, end, endOffset);
      editorSavedRange = getSelection().getRangeAt(0).cloneRange();
    }
    doc.scrollTop = scroll;
  } finally {
    movingEditorFocus = false;
  }
}

function expandEditor(focus = document.activeElement === editWindow) {
  const host = editWindow;
  if (!host) return;
  if (host.parentNode !== doc) {
    editWindow = null;
    doc.contentEditable = String(syncReady && !editorReadOnly);
    return;
  }
  const selection = getSelection();
  const restore = focus && host.contains(selection.anchorNode) && host.contains(selection.focusNode);
  // Grouped sections are permanent layout containers. Only change which
  // element owns the native selection, preserving all nodes and offsets.
  if (isEditorGroup(host)) {
    const points = restore ? [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset] : [];
    moveEditorFocus(() => {
      editWindow = null;
      doc.contentEditable = String(syncReady && !editorReadOnly);
      host.removeAttribute('contenteditable');
    }, focus, ...points);
    return;
  }
  // A caret after a BR, image or empty block can be expressed relative to the host.
  function point(node, offset) {
    if (node !== host) return [node, offset];
    let index = 0;
    for (let n = host.previousSibling; n; n = n.previousSibling) index++;
    return [doc, index + offset];
  }
  const start = restore ? point(selection.anchorNode, selection.anchorOffset) : [];
  const end = restore ? point(selection.focusNode, selection.focusOffset) : [];
  moveEditorFocus(() => {
    editWindow = null;
    while (host.firstChild) doc.insertBefore(host.firstChild, host);
    host.remove();
    doc.contentEditable = String(syncReady && !editorReadOnly);
  }, focus, ...start, ...end);
}

function narrowEditor() {
  if (editWindow || !doc.isContentEditable || document.activeElement !== doc ||
      !syncReady || editorReadOnly || (blinkEditor ? !isEditorGroup(doc.firstElementChild) : doc.childElementCount < EDIT_WINDOW_MIN) ||
      composingStats || activeTex) return;
  const selection = getSelection();
  const caret = selection.anchorNode;
  if (!selection.isCollapsed || !caret || caret === doc || !doc.contains(caret)) return;
  const block = editorBlockRootFromNode(caret);
  if (!block || !block.matches('p,div,h1,h2,h3,h4,h5,h6,blockquote,ul,ol') ||
      !block.isContentEditable || block.closest('.folded-block')) return;

  if (blinkEditor) {
    // Limit Blink's IME text and selection queries to the current section.
    // Moving nodes would disturb live Ranges, lazy images and undo caches.
    const host = block.parentNode;
    if (!isEditorGroup(host) || host.parentNode !== doc) return;
    // Software keyboards can delete across a boundary without a keydown.
    // Leave those paragraphs in the outer host so the neighbour stays editable.
    if (androidEditor && atSectionBoundary(host, block)) return;
    moveEditorFocus(() => {
      host.contentEditable = 'true';
      doc.removeAttribute('contenteditable');
      editWindow = host;
    }, true, caret, selection.anchorOffset);
    return;
  }
  let first = block, last = block;
  for (let i = 0; i < EDIT_WINDOW_RADIUS; i++) {
    first = first.previousSibling || first;
    last = last.nextSibling || last;
  }
  const host = document.createElement('section');
  host.className = 'diary-edit-window';
  host.contentEditable = 'true';
  const stop = last.nextSibling;
  moveEditorFocus(() => {
    doc.removeAttribute('contenteditable');
    doc.insertBefore(host, first);
    while (host.nextSibling !== stop) host.append(host.nextSibling);
    editWindow = host;
  }, true, caret, selection.anchorOffset);
}

function atSectionBoundary(host, block) {
  return (!block?.previousSibling && host.previousSibling) || (!block?.nextSibling && host.nextSibling);
}

function bindEditWindow() {
  // Keep the full document available for selection and navigation until
  // the user places a caret or starts typing in a grouped document.
  let canNarrow = !blinkEditor;
  let pointerDown = false;
  let selecting = false;
  let pending = 0;
  let lastInput = -Infinity;
  // A selection handle or a soft-keyboard join can reach a section edge
  // without pointerup on the new caret and without a physical keydown.
  function restoreAndroidBoundary() {
    if (!androidEditor || !editWindow || composingStats || movingEditorFocus) return;
    const sel = getSelection();
    if (sel.isCollapsed && editWindow.contains(sel.anchorNode) &&
        atSectionBoundary(editWindow, activeEditorBlockRoot())) expandEditor();
  }
  function schedule() {
    if (blinkEditor && (!canNarrow || editWindow || !isEditorGroup(doc.firstElementChild))) return;
    if (pending || selecting || pointerDown || movingEditorFocus || composingStats || document.activeElement !== editorHost()) return;
    if (editWindow && editWindow.childElementCount < 150) return;
    // On Blink let the first keystroke paint before switching the host.
    // A pointer placement can prepare it ahead of the first key.
    const prepare = () => {
      if (blinkEditor && canNarrow && performance.now() - lastInput < 85) {
        pending = setTimeout(prepare, 90);
        return;
      }
      pending = 0;
      if (blinkEditor && !canNarrow) return;
      if (selecting || pointerDown || composingStats || CSS.highlights?.has('diary-search') || document.activeElement !== editorHost() || !getSelection().isCollapsed) return;
      if (editWindow) expandEditor();
      narrowEditor();
    };
    pending = requestAnimationFrame(() => {
      if (blinkEditor) setTimeout(prepare, 0);
      else prepare();
    });
  }

  // Moving an editing host must not trigger a save or dismiss the toolbar.
  doc.addEventListener('blur', event => {
    if (movingEditorFocus) {
      event.stopImmediatePropagation();
    } else if (event.target === editWindow) {
      finishTexEdit();
      flushEditorDraft();
      queueMicrotask(() => {
        if (editWindow && document.activeElement !== editWindow) expandEditor(false);
      });
    }
  }, true);
  document.addEventListener('selectionchange', () => {
    // Native menu actions (including Android's selection toolbar) can invoke
    // Select All without dispatching a keyboard shortcut.
    if (editWindow && !composingStats && !pointerDown && !movingEditorFocus) {
      const sel = getSelection();
      if (androidEditor && sel.isCollapsed) {
        restoreAndroidBoundary();
        return;
      }
      if (!sel.isCollapsed && sel.rangeCount && editWindow.contains(sel.anchorNode) && editWindow.contains(sel.focusNode)) {
        const range = sel.getRangeAt(0);
        const first = editWindow.firstChild, last = editWindow.lastChild;
        if (first && last && ((range.startContainer === editWindow && range.startOffset === 0 &&
            range.endContainer === editWindow && range.endOffset === editWindow.childNodes.length) ||
            (first.contains(range.startContainer) && last.contains(range.endContainer) &&
             atFoldBlockEdge(first, range.startContainer, range.startOffset, true) &&
             atFoldBlockEdge(last, range.endContainer, range.endOffset, false)))) {
          expandEditor();
          sel.selectAllChildren(doc);
          return;
        }
      }
    }
    schedule();
  });
  doc.addEventListener('compositionend', () => {
    if (androidEditor) {
      lastInput = performance.now();
      canNarrow = true;
      selecting = false;
    }
    schedule();
  });
  window.addEventListener('pointerdown', event => {
    if(event.target.closest?.('.todo-hit,.todo-item input[type=checkbox]'))return;
    pointerDown = true;
    // Never replace the editing host between successive clicks or during a
    // native selection gesture. Re-enable windowing when typing resumes.
    if (doc.contains(event.target)) selecting = true;
    if (blinkEditor) canNarrow = false;
    // A touch in the current section may just be scrolling. Keep the IME
    // attached until the user needs a different section or a range action.
    if (androidEditor && event.pointerType === 'touch' && editWindow?.contains(event.target)) return;
    if (!composingStats) expandEditor();
  }, true);
  doc.addEventListener('input', event => {
    if (androidEditor && (event.isComposing || composingStats)) return;
    if (event.inputType?.startsWith('delete')) restoreAndroidBoundary();
    if (blinkEditor && !editWindow) lastInput = performance.now();
    canNarrow = true;
    selecting = false;
    schedule();
  });
  function release(event) {
    pointerDown = false;
    restoreAndroidBoundary();
    if (blinkEditor && event.type === 'pointerup' && event.button === 0 && doc.contains(event.target) && getSelection().isCollapsed) {
      canNarrow = true;
      selecting = false;
    }
    schedule();
  }
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  window.addEventListener('blur', () => { pointerDown = false; });
  doc.addEventListener('keydown', event => {
    if (event.isComposing || composingStats) return;
    if (blinkEditor && (event.ctrlKey || event.metaKey || event.altKey || /^(Arrow|Page|Home|End|Tab)/.test(event.key))) {
      canNarrow = false;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey &&
        event.key.toLowerCase() === 'a' && event.target === editorHost() &&
        (editWindow || isEditorGroup(doc.firstElementChild) || doc.childElementCount >= EDIT_WINDOW_MIN)) {
      event.preventDefault();
      expandEditor();
      getSelection().selectAllChildren(doc);
      return;
    }
    if (!editWindow) return;
    // Let Chromium move and extend ranges across boundaries and handle global
    // commands on the original flat tree, including select-all, cut and undo.
    if (event.metaKey || event.ctrlKey || event.altKey || /^(Page|Home|End|Tab)/.test(event.key)) {
      expandEditor();
    } else if (/^(Arrow|Backspace|Delete)/.test(event.key)) {
      const block = activeEditorBlockRoot();
      if (event.shiftKey || atSectionBoundary(editWindow, block)) expandEditor();
    }
  }, true);
  for (const type of ['copy', 'cut', 'paste', 'drop', 'contextmenu']) {
    doc.addEventListener(type, () => {
      if (blinkEditor) canNarrow = false;
      if (!composingStats) expandEditor();
    }, true);
  }
}
