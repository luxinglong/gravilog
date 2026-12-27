(() => {
  const dialog = document.getElementById('diarySearch');
  const input = dialog.querySelector('input');
  const results = dialog.querySelector('.search-results');
  const status = dialog.querySelector('[role=status]');
  const trigger = document.getElementById('diarySearchButton');
  const highlight = 'diary-search';
  let timer, index, hits = [], active = 0;

  // Group adjacent text runs so inline formatting and writing dates never split a word.
  function passages() {
    const rows = [];
    const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
    let row;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (parent.closest('select,button,script,style,.code-dots,.code-highlight-layer,.katex-mathml,[hidden],' + TASK_SOURCE_UI)) continue;
      const block = parent.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th,pre,div') || doc;
      if (row?.block !== block) {
        row = { block, text: '', runs: [] };
        rows.push(row);
      }
      row.runs.push({ node, offset: row.text.length });
      row.text += node.data;
    }
    return rows;
  }

  function locate(row, start, length) {
    const first = row.runs.findLast(run => run.offset <= start);
    const last = row.runs.findLast(run => run.offset < start + length);
    const range = document.createRange();
    range.setStart(first.node, start - first.offset);
    range.setEnd(last.node, start + length - last.offset);
    return range;
  }

  function clearHighlight() {
    CSS.highlights?.delete(highlight);
    doc.classList.remove('search-preview');
  }

  function reveal(hit) {
    if (!hit || !doc.contains(hit.row.block)) return;
    dialog.close();
    clearHighlight();
    stopEditorMomentum();
    const ranges = hit.matches.map(match => locate(hit.row, match.index, match[0].length));
    const first = ranges[0];
    const fold = hit.row.block.closest('.folded-block');
    if (fold && !editorReadOnly) {
      // Preview only while focused. Searching must not rewrite the folded diary.
      doc.classList.add('search-preview');
      fold.focus({ preventScroll: true });
    } else if (doc.isContentEditable) {
      doc.focus({ preventScroll: true });
      getSelection().collapse(first.startContainer, first.startOffset);
      rememberEditorSelection();
    }
    if (CSS.highlights) CSS.highlights.set(highlight, new Highlight(...ranges));
    const bounds = doc.getBoundingClientRect();
    const rect = first.getClientRects()[0] || hit.row.block.getBoundingClientRect();
    doc.scrollTop += rect.top - bounds.top - (bounds.height - rect.height) / 2;
    const scroller = hit.row.block.closest('table,pre');
    if (scroller && scroller.scrollWidth > scroller.clientWidth) {
      scroller.scrollLeft += rect.left - scroller.getBoundingClientRect().left - 20;
    }
  }

  function showMore() {
    results.querySelector('.search-more')?.remove();
    const start = results.childElementCount;
    for (const hit of hits.slice(start, start + 50)) {
      const button = document.createElement('button');
      button.type = 'button';
      const date = document.createElement('small');
      date.textContent = hit.date || '日期未知';
      const text = hit.row.text;
      const excerpt = document.createElement('span');
      let cursor = 0;
      for (const match of hit.matches) {
        const from = Math.max(cursor, match.index - 30);
        if (from > cursor) excerpt.append('…');
        excerpt.append(text.slice(from, match.index));
        const mark = document.createElement('mark');
        mark.textContent = match[0];
        excerpt.append(mark);
        cursor = match.index + match[0].length;
      }
      excerpt.append(text.slice(cursor, cursor + 65), text.length > cursor + 65 ? '…' : '');
      button.append(date, excerpt);
      button.addEventListener('click', () => reveal(hit));
      results.append(button);
    }
    if (results.childElementCount < hits.length) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'search-more';
      more.textContent = '显示更多';
      more.onclick = showMore;
      results.append(more);
    }
  }

  function search() {
    clearTimeout(timer);
    timer = 0;
    results.replaceChildren();
    results.scrollTop = 0;
    active = 0;
    hits = [];
    const query = input.value.trim();
    if (!query) {
      status.textContent = '空格分隔多个关键词，查找同时包含它们的段落';
      return;
    }
    const terms = query.split(/\s+/).map(word => new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu'));
    index ??= passages();
    for (const row of index) {
      const found = terms.map(term => term.exec(row.text));
      if (found.includes(null)) continue;
      found.sort((a, b) => a.index - b.index || b[0].length - a[0].length);
      const matches = [];
      for (const match of found) {
        const previous = matches.at(-1);
        if (!previous || match.index >= previous.index + previous[0].length) matches.push(match);
      }
      const run = row.runs.findLast(part => part.offset <= matches[0].index);
      const date = run.node.parentElement.closest('[data-written-on]')?.dataset.writtenOn;
      hits.push({ row, matches, date });
    }
    hits.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    status.textContent = hits.length ? '找到 ' + hits.length + ' 段记录' : '没有找到匹配的记录，请试试其他关键词';
    showMore();
    results.firstElementChild?.classList.add('current');
  }

  function openSearch() {
    if (!syncReady || document.querySelector('dialog[open],.presenter.show,.canvas-overlay.show')) return;
    closeProfileMenu();
    clearHighlight();
    dialog.showModal();
    input.select();
    search();
  }

  trigger.addEventListener('click', event => { event.stopPropagation(); openSearch(); });
  dialog.querySelector('header button').onclick = () => dialog.close();
  dialog.addEventListener('click', event => event.stopPropagation());
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    index = null;
    hits = [];
    results.replaceChildren();
  });
  input.addEventListener('input', () => {
    clearTimeout(timer);
    results.replaceChildren();
    timer = setTimeout(search, 100);
  });
  input.addEventListener('keydown', event => {
    if (event.isComposing || !['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    if (timer) search();
    if (event.key === 'Enter') return reveal(hits[active]);
    if (!hits.length) return;
    results.children[active].classList.remove('current');
    active = Math.max(0, Math.min(hits.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)));
    if (results.children[active].classList.contains('search-more')) showMore();
    const target = results.children[active];
    target.classList.add('current');
    target.scrollIntoView({ block: 'nearest' });
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) {
      clearHighlight();
      if (dialog.open) {
        event.preventDefault();
        dialog.close();
      }
    }
    if (!syncReady || event.isComposing || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey ||
        event.key.toLowerCase() !== 'f' || document.querySelector('dialog[open]:not(#diarySearch)')) return;
    event.preventDefault();
    if (dialog.open) input.select();
    else openSearch();
  });
  doc.addEventListener('beforeinput', clearHighlight);
  doc.addEventListener('pointerdown', event => {
    if (!event.target.closest('.folded-block')) clearHighlight();
  });
  new MutationObserver(() => {
    index = null;
    if (dialog.open) search();
    else if (CSS.highlights?.has(highlight) || doc.classList.contains('search-preview')) clearHighlight();
  }).observe(doc, { childList: true, subtree: true, characterData: true });
})();
