const WRITTEN_TEXT = '[data-written-on]';
const WRITING_HIGHLIGHT = 'diary-writing-day';
const WRITING_EXCLUDED = 'pre,.katex-mathml,.tex-editing,[contenteditable="false"]';
const writingDateTooltip = document.getElementById('writingDateTooltip');
let composingWriting = false;
let pastingWriting = false;
let highlightedWritingDay = '';
let writingHighlightFrame = 0;
let writingHighlightTimer = 0;
let hoveredWriting = null;
let writingTooltipTimer = 0;

function writingTextComparable(text) {
  return text.replace(/\r\n?|\n/g, '').replace(/\u00a0/g, ' ');
}

function recordWrittenText(text) {
  const expected = writingTextComparable(text);
  if (!expected.length) return;
  const selection = window.getSelection();
  if (!selection.rangeCount || !selection.isCollapsed || !doc.contains(selection.focusNode)) return;
  const caretNode = selection.focusNode;
  const caretOffset = selection.focusOffset;
  const date = todayStr();
  if (caretNode.nodeType === Node.TEXT_NODE && caretOffset >= expected.length &&
      caretNode.parentElement.closest(WRITTEN_TEXT)?.dataset.writtenOn === date) return;
  const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
  let node = caretNode;
  let end = caretOffset;
  if (node.nodeType !== Node.TEXT_NODE) {
    if (caretOffset > 0) {
      node = node.childNodes[caretOffset - 1];
      while (node.lastChild) node = node.lastChild;
    }
    end = node.nodeType === Node.TEXT_NODE ? node.length : 0;
  }
  walker.currentNode = node;
  const segments = [];
  let remaining = expected.length;
  // Chromium places the caret after the insertion, including after the final line of a paste.
  while (node && remaining > 0) {
    if (node.nodeType === Node.TEXT_NODE && end > 0) {
      if (node.parentElement.closest(WRITING_EXCLUDED)) return;
      const start = Math.max(0, end - remaining);
      const value = writingTextComparable(node.data.slice(start, end));
      if (!expected.slice(0, remaining).endsWith(value)) return;
      remaining -= value.length;
      segments.push({ node, start, end });
    }
    if (!remaining) break;
    node = walker.previousNode();
    end = node?.length || 0;
  }
  if (remaining) return;

  for (const segment of segments) {
    if (segment.node.parentElement.closest(WRITTEN_TEXT)?.dataset.writtenOn === date) continue;
    if (editorBlockParent(segment.node.parentNode)) {
      const paragraph = document.createElement('p');
      segment.node.before(paragraph);
      paragraph.append(segment.node);
    }
    const wrapper = document.createElement('span');
    wrapper.dataset.writtenOn = date;
    const range = document.createRange();
    range.setStart(segment.node, segment.start);
    range.setEnd(segment.node, segment.end);
    range.surroundContents(wrapper);
    if (segment.node === caretNode && segment.end === caretOffset) {
      selection.collapse(wrapper.firstChild, wrapper.firstChild.length);
    }
  }
}

function insertDatedPaste(text) {
  pastingWriting = true;
  try {
    insertPlainEditorText(text);
  } finally {
    pastingWriting = false;
  }
  recordWrittenText(text);
  if(text)renderPendingMarkdownLink(true);
}

doc.addEventListener('compositionstart', () => { composingWriting = true; clearTimeout(writingHighlightTimer); });
doc.addEventListener('compositionend', event => {
  composingWriting = false;
  if (event.data) recordWrittenText(event.data);
});
doc.addEventListener('input', event => {
  hideWritingDate();
  if (composingWriting || event.isComposing || pastingWriting) return;
  if (event.inputType === 'insertText' || event.inputType === 'insertReplacementText') {
    const text = event.data ?? event.dataTransfer?.getData('text/plain');
    if (text) recordWrittenText(text);
  }
});

function paintWritingDay(reveal = false) {
  if (!highlightedWritingDay || !CSS.highlights) return;
  const highlight = new Highlight();
  let firstVisible = null;
  for (const run of doc.querySelectorAll(`[data-written-on="${highlightedWritingDay}"]`)) {
    const walker = document.createTreeWalker(run, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!node.data.trim() || parent.closest(WRITTEN_TEXT) !== run || parent.closest('.katex-mathml')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      highlight.add(range);
      if (reveal && !firstVisible && range.getClientRects().length) firstVisible = parent;
    }
  }
  CSS.highlights.set(WRITING_HIGHLIGHT, highlight);
  firstVisible?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function highlightWritingDay(date = '', reveal = false) {
  if (date === highlightedWritingDay && !reveal) return;
  clearTimeout(writingHighlightTimer);
  highlightedWritingDay = date;
  if (date) paintWritingDay(reveal);
  else CSS.highlights?.delete(WRITING_HIGHLIGHT);
}

function refreshWritingHighlight() {
  if (!highlightedWritingDay) return;
  if (blinkEditor) {
    // Existing live ranges already follow edits. Collect new runs once
    // after a burst, outside IME composition and the next paint.
    clearTimeout(writingHighlightTimer);
    if (!composingWriting) writingHighlightTimer = setTimeout(() => paintWritingDay(), 280);
    return;
  }
  if (writingHighlightFrame) return;
  writingHighlightFrame = requestAnimationFrame(() => {
    writingHighlightFrame = 0;
    paintWritingDay();
  });
}
doc.addEventListener('compositionend', refreshWritingHighlight);
new MutationObserver(refreshWritingHighlight).observe(doc, { subtree: true, childList: true, characterData: true });

function hideWritingDate() {
  clearTimeout(writingTooltipTimer);
  hoveredWriting = null;
  if (!writingDateTooltip.hidden) writingDateTooltip.hidden = true;
}

function writingDateHoverTarget(element) {
  const text = element.closest(`${WRITTEN_TEXT},p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th,.todo-text`);
  return text?.textContent.trim() ? text : null;
}

function showWritingDate(target, x, y) {
  const date = target.closest(WRITTEN_TEXT)?.dataset.writtenOn;
  writingDateTooltip.textContent = date || '写作日期未知';
  writingDateTooltip.hidden = false;
  const width = writingDateTooltip.offsetWidth;
  const height = writingDateTooltip.offsetHeight;
  const gutter = doc.getBoundingClientRect().left - width - 10;
  const beside = gutter >= 8;
  const left = beside ? gutter : Math.max(8, Math.min(x + 12, window.innerWidth - width - 8));
  const top = beside ? y - height / 2 : y >= height + 16 ? y - height - 8 : y + 16;
  writingDateTooltip.style.left = `${left}px`;
  writingDateTooltip.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
}

doc.addEventListener('pointermove', event => {
  if (event.pointerType === 'touch' || event.buttons) return;
  const target = writingDateHoverTarget(event.target);
  if (target === hoveredWriting) return;
  hideWritingDate();
  if (!target) return;
  hoveredWriting = target;
  writingTooltipTimer = setTimeout(() => showWritingDate(target, event.clientX, event.clientY), 400);
});
doc.addEventListener('pointerleave', hideWritingDate);
doc.addEventListener('scroll', hideWritingDate, { passive: true });
doc.addEventListener('keydown', hideWritingDate);
document.addEventListener('pointerdown', hideWritingDate);
doc.addEventListener('click', event => {
  if (event.pointerType !== 'touch') return;
  const target = writingDateHoverTarget(event.target);
  if (target) showWritingDate(target, event.clientX, event.clientY);
});
