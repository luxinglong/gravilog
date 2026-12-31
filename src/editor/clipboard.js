// Range.cloneContents() omits the common ancestor. A selection inside a single
// list item or heading still needs that context when pasted into another app.
function clipboardSelectionContents(selection, wholeTask) {
  const range = selection.cloneRange();
  const common = range.commonAncestorContainer;
  // A selection ending at the beginning of the next line should not create
  // an extra empty heading or list marker (and conversely at the start).
  while (range.endContainer !== common && range.endOffset === 0) range.setEndBefore(range.endContainer);
  while (range.startContainer !== common) {
    const node = range.startContainer;
    if (range.startOffset !== (node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length)) break;
    range.setStartAfter(node);
  }

  const contents = document.createElement('div');
  contents.append(range.cloneContents());
  const ancestor = rangeElement(range.commonAncestorContainer);
  const block = editorBlockRootFromNode(ancestor);
  const list = ancestor.closest('ul,ol');
  let context = list || ancestor.closest('h1,h2,h3,h4,h5,h6,blockquote,pre');
  if (!context && block?.matches(EDITOR_CLIPBOARD_BLOCKS) &&
      clipboardBlockEdge(range, block, true) && clipboardBlockEdge(range, block, false)) context = block;
  if (!context && ancestor.matches('tr,thead,tbody,tfoot')) context = ancestor.closest('table');
  const stop = context ? context.parentElement : ancestor.closest('p,div,li,td,th,pre');
  for (let node = ancestor; node && !editorBlockParent(node) && node !== stop; node = node.parentElement) {
    const wrapper = node.cloneNode(false);
    if (!wholeTask) wrapper.removeAttribute('data-task-id');
    wrapper.append(...contents.childNodes);
    contents.append(wrapper);
  }

  flattenEditorGroups(contents);
  // Cloning part of an ordered list otherwise restarts its counter. Match the
  // selected lists in document order, including nested and reversed lists.
  const copies = contents.querySelectorAll('ol');
  if (copies.length) {
    const root = context || ancestor;
    const originals = root.matches('ol') ? [root] : [];
    for (const ol of root.querySelectorAll('ol')) if (range.intersectsNode(ol)) originals.push(ol);
    copies.forEach((copy, index) => {
      const original = originals[index];
      if (!original) return;
      const items = original.querySelectorAll(':scope > li');
      if (copy.querySelectorAll(':scope > li').length === items.length) return;
      let number = clipboardListStart(original, items.length);
      for (const item of items) {
        if (item.hasAttribute('value')) number = item.value;
        if (range.intersectsNode(item)) {
          copy.start = number;
          break;
        }
        number += original.reversed ? -1 : 1;
      }
    });
  }
  contents.querySelectorAll('.code-highlight-layer,' + TASK_SOURCE_UI).forEach(node => node.remove());
  return contents;
}

function clipboardListStart(list, length) {
  if (list.matches('ul')) return 1;
  return list.reversed && !list.hasAttribute('start') ? length : list.start;
}

// Pasting a few words back into a sentence must not split the destination
// paragraph. Keep inline formatting, and restore blocks for complete items.
function internalClipboardHTML(snapshot, range) {
  const line = rangeElement(range.commonAncestorContainer).closest('li,h1,h2,h3,h4,h5,h6,blockquote,pre');
  if (line && (!clipboardBlockEdge(range, line, true) || !clipboardBlockEdge(range, line, false))) {
    const selected = snapshot.querySelector(line.localName);
    if (selected) return selected.innerHTML;
  }
  return snapshot.innerHTML;
}

// Keep the original snapshot for an internal paste. Export only the writing,
// without editor controls, document identifiers or private writing dates.
function externalClipboardContents(snapshot, cut) {
  const copy = snapshot.cloneNode(true);
  // Older entries can store a sublist beside its owning item.
  for (const sublist of copy.querySelectorAll(':is(ul,ol) > :is(ul,ol)')) {
    const owner = sublist.previousElementSibling;
    if (owner?.matches('li')) owner.append(sublist);
  }
  copy.querySelectorAll('.code-lang,.code-dots,.code-delete,.cl-count,.cl-remove,.cl-head button,.cl-head progress,.cl-head span').forEach(node => node.remove());
  copy.querySelectorAll(EDITOR_TEX_SELECTOR).forEach(node => {
    const delimiter = texDelimiter(node);
    node.textContent = delimiter + node.dataset.tex + delimiter;
  });
  for (const el of copy.querySelectorAll('*')) {
    for (const key of el.getAttributeNames()) {
      if (cut && key === 'data-task-id') continue;
      if (key.startsWith('data-') || key === 'contenteditable' || key === 'spellcheck') el.removeAttribute(key);
    }
    if (el.matches('span') && !el.attributes.length) el.replaceWith(...el.childNodes);
  }
  return copy;
}

// Plain-text destinations cannot read HTML. Keep headings and list structure
// readable there too, without adding markup around ordinary inline selections.
function clipboardStructuredText(root) {
  function children(node) {
    let text = '';
    let afterBlock = false;
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const value = child.data.replace(/\u200b/g, '');
        if (!value || (!value.trim() && (afterBlock || !text) && /[\r\n]/.test(value))) continue;
        if (afterBlock) text += '\n';
        text += value;
        afterBlock = false;
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const block = child.matches(EDITOR_CLIPBOARD_BLOCKS + ',li');
      if ((block && text && !text.endsWith('\n')) || afterBlock) text += '\n';
      text += render(child);
      afterBlock = block;
    }
    return text;
  }

  function render(el) {
    if (el.matches('br')) return '\n';
    if (el.matches('p,div') && el.childNodes.length === 1 && el.firstChild.nodeName === 'BR') return '';
    if (el.matches('hr')) return '---';
    if (el.matches('img')) return el.alt;
    if (el.matches('input[type=checkbox]')) return el.checked ? '[x] ' : '[ ] ';
    if (el.matches('h1,h2,h3,h4,h5,h6')) return '#'.repeat(headingLevel(el)) + ' ' + children(el);
    if (el.matches('blockquote')) return children(el).replace(/^/gm, '> ');
    if (el.matches('table')) {
      return Array.from(el.rows, row => Array.from(row.cells, children).join('\t')).join('\n');
    }
    if (el.matches('ul,ol')) {
      const items = el.querySelectorAll(':scope > li');
      let number = clipboardListStart(el, items.length);
      return Array.from(el.children, item => {
        if (!item.matches('li')) return render(item);
        if (item.hasAttribute('value')) number = item.value;
        const marker = el.matches('ol') ? number + '. ' : '- ';
        number += el.reversed ? -1 : 1;
        const indent = ' '.repeat(marker.length);
        return marker + children(item).replace(/\n/g, '\n' + indent);
      }).join('\n');
    }
    return children(el);
  }
  return children(root);
}
