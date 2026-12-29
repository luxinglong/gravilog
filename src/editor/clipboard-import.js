// External markup is parsed in a template, never inserted verbatim. Rebuild only
// editor content, without source classes, handlers, URLs for remote images or IDs.
function clipboardImportHTML(html) {
  const source = document.createElement('template');
  source.innerHTML = html;
  const root = source.content;
  root.querySelectorAll('script,style,link,meta,noscript,iframe,object,embed,template,svg,math,select,button,textarea,br.Apple-interchange-newline,[hidden]').forEach(el => el.remove());
  normalizeOfficeLists(root);
  const today = todayStr();

  function appendChildren(parent, node) {
    for (const child of node.childNodes) append(parent, child);
  }

  function append(parent, node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.data.trim()) {
        if (!parent.matches('ul,ol,table,thead,tbody,tfoot,tr') && !/[\r\n]/.test(node.data)) parent.append(node.data);
        return;
      }
      const span = document.createElement('span');
      span.dataset.writtenOn = today;
      span.textContent = node.data;
      parent.append(span);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.style?.display === 'none') return;
    let tag = node.localName;
    const level = node.className?.match?.(/\bMsoHeading([1-6])\b/i)?.[1] ||
      (node.getAttribute('role') === 'heading' && node.getAttribute('aria-level'));
    if (/^[1-6]$/.test(level)) tag = 'h' + level;
    if (tag === 'pre') {
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      const lang = node.querySelector('code')?.className.match(/\blanguage-([\w+#-]+)/)?.[1];
      code.className = 'language-' + normalizeCodeLang(lang);
      node.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
      code.textContent = node.textContent;
      pre.append(code);
      parent.append(pre);
      return;
    }
    if (tag === 'img') {
      if (node.alt) parent.append(node.alt);
      return;
    }
    if (tag === 'input') {
      if (node.type === 'checkbox') parent.append(node.checked ? '☑ ' : '☐ ');
      return;
    }
    if (tag === 'td' && node.closest('thead')) tag = 'th';
    const container = /^(div|section|article|main|header|footer|aside|figure|figcaption|address)$/.test(tag);
    const block = /^(p|h[1-6]|blockquote|ul|ol|li|table|caption|thead|tbody|tfoot|tr|th|td|hr)$/.test(tag);
    // Google Docs may wrap an entire document in a single styled <b>.
    if (container || (!block && node.querySelector('p,div,h1,h2,h3,h4,h5,h6,ol,ul,li,table,pre,blockquote'))) {
      const group = document.createElement('div');
      appendChildren(group, node);
      if (container) groupClipboardParagraphs(group);
      parent.append(...group.childNodes);
      return;
    }
    const href = tag === 'a' && normalizeLinkHref(node.getAttribute('href'));
    const inline = /^(br|b|strong|i|em|u|s|strike|del|mark|code|sub|sup)$/.test(tag);
    const el = document.createElement(block || inline || href ? tag : 'span');
    if (href) el.setAttribute('href', href);
    if (tag === 'ol') {
      if (node.hasAttribute('start')) el.start = node.start;
      if (node.reversed) el.reversed = true;
      if (/^[1aAiI]$/.test(node.type)) el.type = node.type;
    }
    if (tag === 'li' && node.hasAttribute('value')) el.value = node.value;
    if (tag === 'td' || tag === 'th') {
      if (node.colSpan > 1) el.colSpan = node.colSpan;
      if (node.rowSpan !== 1) el.rowSpan = node.rowSpan;
      const align = node.style.textAlign || node.align;
      if (/^(left|right|center)$/.test(align)) el.style.textAlign = align;
    }
    appendChildren(el, node);
    if (tag === 'table') {
      const row = el.rows[0];
      if (!row) return;
      if (!el.tHead && row.cells.length && Array.from(row.cells).every(cell => cell.localName === 'th')) el.createTHead().append(row);
    }
    if (tag === 'li' || tag === 'td' || tag === 'th') {
      const p = el.firstElementChild;
      if (p?.matches('p') && (!p.nextElementSibling || p.nextElementSibling.matches('ul,ol'))) p.replaceWith(...p.childNodes);
      if (!el.childNodes.length) el.append(document.createElement('br'));
    }
    if (tag === 'ol' || tag === 'ul') {
      normalizeClipboardList(el);
      if (!el.firstElementChild) return;
    }
    if (el.localName === 'span') {
      const style = node.style;
      if (style.fontWeight === 'bold' || Number(style.fontWeight) >= 600) el.style.fontWeight = 'bold';
      if (style.fontStyle === 'italic') el.style.fontStyle = 'italic';
      const lines = style.textDecorationLine.match(/underline|line-through/g);
      if (lines) el.style.textDecoration = lines.join(' ');
      if (!el.style.length) {
        parent.append(...el.childNodes);
        return;
      }
    }
    parent.append(el);
  }

  const out = document.createElement('div');
  appendChildren(out, root);
  groupClipboardParagraphs(out);
  return out;
}

// Some sources copy only <li> siblings, or put a sublist next to its owner.
function normalizeClipboardList(list) {
  for (const child of Array.from(list.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE && !child.textContent.trim()) child.remove();
    else if (child.nodeName === 'LI') continue;
    else if (child.nodeName === 'BR') child.remove();
    else if (child.matches?.('ul,ol') && child.previousElementSibling) child.previousElementSibling.append(child);
    else if (child.matches?.('ul,ol')) child.replaceWith(...child.children);
    else {
      const item = document.createElement('li');
      child.replaceWith(item);
      item.append(child);
    }
  }
}

function groupClipboardParagraphs(root) {
  let group;
  for (const node of Array.from(root.childNodes)) {
    if (node.matches?.(EDITOR_CLIPBOARD_BLOCKS)) { group = null; continue; }
    if (node.nodeType === Node.TEXT_NODE && !node.textContent.trim() && group?.localName !== 'p') {
      node.remove();
      continue;
    }
    const tag = node.nodeName === 'LI' ? 'ul' : 'p';
    if (group?.localName !== tag) {
      group = document.createElement(tag);
      node.before(group);
    }
    group.append(node);
  }
  // Some clipboard producers serialize each bullet in its own list.
  for (const list of root.querySelectorAll(':scope > ul + ul')) {
    list.previousElementSibling.append(...list.children);
    list.remove();
  }
}

// Word often exports list paragraphs with a separate marker span instead of li.
function normalizeOfficeLists(root) {
  let stack = [], previous;
  for (const p of root.querySelectorAll('p[class*="MsoList"],p[style*="mso-list"]')) {
    const marker = p.querySelector('span[style*="Ignore" i]');
    const label = (marker?.textContent || p.textContent).trimStart();
    const match = label.match(/^(\d+)[.)]|^[•·●○▪➢\uf0b7\uf0a7o-]/);
    if (!marker && !match) continue;
    if (p.previousElementSibling !== previous) stack = [];
    const depth = Math.max(0, Math.min(stack.length, Number(p.getAttribute('style')?.match(/\blevel(\d+)/i)?.[1] || 1) - 1));
    const tag = match?.[1] ? 'ol' : 'ul';
    stack.length = depth + 1;
    if (stack[depth]?.localName !== tag) {
      const list = document.createElement(tag);
      if (tag === 'ol') list.start = Number(match[1]);
      if (depth) stack[depth - 1].lastElementChild.append(list);
      else p.before(list);
      stack[depth] = list;
    }
    if (marker) marker.remove();
    else {
      const first = document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode();
      if (first) first.data = first.data.trimStart().slice(match[0].length).trimStart();
    }
    const item = document.createElement('li');
    item.append(...p.childNodes);
    stack[depth].append(item);
    previous = stack[0];
    p.remove();
  }
}

function externalPasteContents(html, text) {
  const out = html && clipboardImportHTML(html);
  const structural = 'h1,h2,h3,h4,h5,h6,ol,ul,table,blockquote,pre,hr';
  if (out && out.querySelector(structural)) return out;
  if (/^\s*<table[\s>]/i.test(text)) return clipboardImportHTML(text);
  // A spreadsheet may only offer a rectangular, tab-separated text selection.
  if (text.includes('\t') && /[\r\n]/.test(text)) {
    const rows = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(line => line.split('\t'));
    if (rows.length > 1 && rows[0].length > 1 && rows.every(row => row.length === rows[0].length && row[0].trim())) {
      const body = rows.map(row => '<tr>' + row.map(value => '<td>' + escHTML(value) + '</td>').join('') + '</tr>');
      return clipboardImportHTML('<table>' + body.join('') + '</table>');
    }
  }
  // Android clipboards can supply only plain text. Parse explicit Markdown
  // structures, leaving normal prose and literal HTML on the plain-text path.
  if (/^[ \t]*(?:#{1,6}|[-+*•●▪◦]|\d+[.)])[ \t]+\S|^\s*\|?\s*:?-+:?\s*\|[ :|-]*$/m.test(text)) {
    const renderer = new marked.Renderer();
    renderer.html = token => escHTML(token.text);
    const markdown = text.replace(/^([ \t]*)[•●▪◦]\s+/gm, '$1- ');
    const parsed = clipboardImportHTML(marked.parse(markdown, { renderer, breaks: true }));
    if (parsed.querySelector(structural)) return parsed;
  }
  if (out && (out.childElementCount > 1 || out.querySelector('strong,b,i,em,s,strike,del,u,mark,a,sub,sup,code,br,[style]'))) return out;
  return null;
}

// Split a paragraph or list item at the caret without cloning block/task IDs.
// Return a gap between siblings, so the browser cannot merge the first pasted
// line with the one before it or move the caret outside the list.
function clipboardInsertionGap(range, block) {
  const empty = !block.textContent.trim() && !block.querySelector('img,input,table,ul,ol,pre,.tex,.tex-display,[data-task-ui]');
  // The end of a parent's text can precede its child list. Keep those children
  // attached to their parent instead of splitting them into an empty new row.
  const children = block.matches('li') && block.querySelector(':scope > :is(ul,ol)');
  if (children && range.comparePoint(block, Array.from(block.childNodes).indexOf(children)) >= 0) {
    const tail = range.cloneRange();
    tail.setEndBefore(children);
    if (!tail.toString().trim()) {
      range.setStartAfter(block);
      range.collapse(true);
      return;
    }
  }
  if (empty && !block.hasAttribute('data-task-id')) {
    range.selectNode(block);
    range.deleteContents();
  } else if (clipboardBlockEdge(range, block, true)) {
    range.setStartBefore(block);
  } else if (clipboardBlockEdge(range, block, false)) {
    range.setStartAfter(block);
  } else {
    const tail = range.cloneRange();
    tail.setEnd(block, block.childNodes.length);
    const after = document.createElement(block.localName);
    if (block.matches('ol')) {
      const count = block.querySelectorAll(':scope > li').length;
      const start = clipboardListStart(block, count);
      after.reversed = block.reversed;
      after.type = block.type;
      after.start = start + range.startOffset * (block.reversed ? -1 : 1);
      if (block.reversed) block.start = start;
    }
    after.append(tail.extractContents());
    block.after(after);
    range.setStartBefore(after);
  }
  range.collapse(true);
}

function insertClipboardBlocks(range, fragment) {
  const first = fragment.firstElementChild;
  if (!first || !first.matches(EDITOR_CLIPBOARD_BLOCKS)) return false;
  const list = first.matches('ul,ol') && !first.nextElementSibling ? first : null;
  const start = rangeElement(range.startContainer);
  const item = start.closest('li');
  const block = editorBlockRootFromNode(start);
  if (start.closest('td,th,.todo-text') || block?.matches('.folded-block')) return false;

  // Join matching lists at the current depth, including nested lists. A
  // selection can also be expressed as offsets on the list itself.
  const parent = start.matches('ul,ol') ? start : item?.parentElement;
  if (list?.lastElementChild && parent?.localName === list.localName && parent.contains(range.endContainer)) {
    const end = rangeElement(range.endContainer).closest('li');
    if (item && item.parentElement === parent && end?.parentElement === parent && item !== end) {
      if (clipboardBlockEdge(range, item, true)) range.setStartBefore(item);
      if (clipboardBlockEdge(range, end, false)) range.setEndAfter(end);
    }
    range.deleteContents();
    if (range.startContainer !== parent) {
      const row = rangeElement(range.startContainer).closest('li');
      if (row) clipboardInsertionGap(range, row);
    }
    const last = list.lastElementChild;
    const rows = document.createDocumentFragment();
    rows.append(...list.children);
    range.insertNode(rows);
    placeClipboardCaret(last);
    return true;
  }

  if (!range.collapsed) {
    const end = editorBlockRootFromNode(range.endContainer);
    if (block && clipboardBlockEdge(range, block, true)) range.setStartBefore(block);
    if (end && clipboardBlockEdge(range, end, false)) range.setEndAfter(end);
    range.deleteContents();
  }
  const target = editorBlockRootFromNode(range.startContainer);
  if (target?.matches('ul,ol')) {
    const row = rangeElement(range.startContainer).closest('li');
    if (row?.parentElement === target) clipboardInsertionGap(range, row);
  }
  if (target) clipboardInsertionGap(range, target);
  const last = fragment.lastElementChild;
  const lastRow = list?.lastElementChild;
  range.insertNode(fragment);
  if (list?.matches('ul') && lastRow) {
    const previous = list.previousElementSibling;
    const next = list.nextElementSibling;
    if (previous?.matches('ul')) {
      previous.append(...list.children);
      list.remove();
    }
    if (next?.matches('ul')) {
      lastRow.parentElement.append(...next.children);
      next.remove();
    }
  }
  placeClipboardCaret(lastRow || last);
  return true;
}

function placeClipboardCaret(last) {
  if (last.matches('table,pre,hr')) {
    const p = document.createElement('p');
    p.append(document.createElement('br'));
    last.after(p);
    getSelection().collapse(p, 0);
    return;
  }
  const target = last.matches('ul,ol,li') ? Array.from(last.querySelectorAll('li')).at(-1) || last : last;
  setCursorInText(target, target.textContent.length);
}
