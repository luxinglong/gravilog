const diaryLibrary = (() => {
  const byId = id => document.getElementById(id);
  const shelf = byId('library');
  const detail = byId('libraryDetail');
  const body = byId('bookBody');
  const android = document.body.classList.contains('android-app');
  // A modal makes the background editor inert. For book metadata on Android,
  // use the app's write locks and the declared editing host, not the WebView's
  // computed isContentEditable on a background element.
  function mobileJournalReady() {
    return syncReady && !mountConflict && !document.body.inert &&
      !document.body.classList.contains('phone-cover') && !byId('journalOpening')?.open;
  }
  function canEditBooks() {
    if (!android) return taskCanEdit();
    return mobileJournalReady() && !editorReadOnly && editorHost().contentEditable === 'true';
  }
  function canLeaveReadingMode() {
    return android && mobileJournalReady() && editorReadOnly && !byId('phoneReadingMode').disabled;
  }
  const { states } = libraryReading;
  const formats = ['纸书', '电子书', '纸书、电子书'];
  let collection = new Map();
  let statusFilter = '';
  let linking = null;
  let generation = 0;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(text, action, cls) {
    const node = element('button', text, cls);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  const confirmDialog = byId('libraryConfirm');
  const hero = shelf.querySelector('.lib-hero');
  const focus = byId('libraryFocus');
  const tabs = byId('libraryTabs');
  const advanced = byId('libraryAdvanced');
  const options = byId('libraryOptions');
  const {icon} = libraryArtwork;
  let painted = false;
  let lastFinished = null;

  byId('libraryImportEpub').insertAdjacentHTML('afterbegin',icon('book'));
  byId('libraryAdd').insertAdjacentHTML('afterbegin',icon('plus'));
  shelf.querySelector('.lib-search').insertAdjacentHTML('afterbegin',icon('search'));
  advanced.innerHTML = icon('filters');
  advanced.onclick = () => {
    options.hidden = !options.hidden;
    advanced.setAttribute('aria-expanded', String(!options.hidden));
  };
  byId('libraryCancel').onclick = () => confirmDialog.close();
  byId('bookClose').innerHTML = icon('close');

  function action(title, onClick, symbol, cls = '') {
    const node = button(title,onClick,cls);
    node.insertAdjacentHTML('afterbegin',icon(symbol));
    return node;
  }
  function confirmAction(title, text, yes, no, accept) {
    byId('libraryConfirmTitle').textContent = title;
    byId('libraryConfirmText').textContent = text;
    byId('libraryCancel').textContent = no;
    byId('libraryAccept').textContent = yes;
    byId('libraryAccept').onclick = () => {
      confirmDialog.close();
      accept();
    };
    confirmDialog.showModal();
    byId('libraryCancel').focus();
  }
  function writeNote(book) {
    if (!collection.has(book.id) || !canEditBooks()) return;
    panel('写笔记');
    const note = element('textarea');
    note.rows = 5;
    note.className = 'lib-note-input';
    note.placeholder = '记下这一页的想法…';
    note.setAttribute('aria-label','读书笔记');
    const actions = element('div','','lib-actions');
    const submit = button('保存笔记',()=>{
      const text = note.value.trim();
      if (!text || !collection.has(book.id)) return;
      const p = element('p');
      p.dataset.readingBook = book.id;
      p.dataset.readingEdited = new Date().toISOString();
      const run = element('span');
      run.dataset.writtenOn = todayStr();
      for (const [i,line] of text.split('\n').entries()) {
        if (i) run.append(element('br'));
        run.append(line);
      }
      p.append(run);
      if (change(() => doc.append(p))) detail.close();
    },'lib-primary');
    submit.disabled = true;
    note.oninput = () => { submit.disabled = !note.value.trim(); };
    actions.append(button('取消',()=>detail.close()),submit);
    body.append(element('p','《'+book.title+'》'),note,actions);
    note.focus();
  }
  function filterByState(state, clear = false) {
    statusFilter = state;
    if (clear) {
      byId('libraryQuery').value = '';
      byId('libraryFormat').selectedIndex = filterRating.selectedIndex = filterYear.selectedIndex = 0;
    }
    draw();
  }
  function showWanted() {
    filterByState('想读',true);
    tabs.scrollIntoView({block:'start'});
    byId('libraryGrid').querySelector('.lib-open')?.focus({preventScroll:true});
  }
  function rules() {
    panel('读书不二');
    body.append(element('p','同一时间，只能有一本书在读。开始后需要先读完它，才能换书。'),
      element('p','你仍可以添加想读的书、查看其他书的资料、写笔记。在读的书不能退回想读或删除。'),
      element('p','确认读完后，笔记随书保留。你可以稍后再选，也可以重读一本旧书。'),
      button('知道了',()=>detail.close(),'lib-primary'));
  }
  function chooseActive() {
    panel('保留哪一本在读？');
    body.append(element('p','其余书籍将移到「想读」，所有读书笔记都会保留。'));
    for (const book of libraryReading.active(collection)) {
      const item = button('',()=>{
        confirmAction('继续读《'+book.title+'》？','其他在读书籍会移到「想读」，笔记和书目信息保留。',
          '确认保留','再想想',()=>{
            if (collection.get(book.id) !== book || libraryReading.active(collection).length < 2) return;
            if (change(()=>libraryReading.resolve(collection,book))) detail.close();
          });
      },'lib-choice');
      item.append(art(book),element('span',[book.title, book.author,book.edition,book.format].filter(Boolean).join(' · ')));
      body.append(item);
    }
  }

  // The form, native context menu, book details and hero share a single write gate.
  function saveBook(before, book, onSaved) {
    const id = book.id;
    const changed = before?.state !== book.state;
    const canSave = () => canEditBooks() && collection.get(id) === (before || undefined)
      && libraryReading.allowed(collection,id,book.state);
    if (!canSave()) return;
    const start = changed && book.state === '在读';
    const finish = changed && before?.state === '在读';
    const commit = () => {
      if (!canSave()) return;
      if (start || finish) {
        lastFinished = finish ? id : null;
        statusFilter = '';
      }
      if (!change(() => collection.set(id,book))) return;
      onSaved();
      if (shelf.open && (start || finish)) shelf.querySelector('main').scrollTop = 0;
    };
    if (start) confirmAction('开始读《'+book.title+'》？','开始后，这将是唯一在读的书。读完之前不能换书。','确认开始','再想想',commit);
    else if (finish) confirmAction('读完《'+book.title+'》了吗？','确认后，这本书会移到「已读」，所有笔记都会保留。你可以选择下一本，也可以先停在这里。','确认读完','还在读',commit);
    else commit();
  }
  function setReading(book, next) {
    saveBook(book,{...book,state:next},()=>detail.close());
  }
  function drawFocus(books) {
    const active = libraryReading.active(collection);
    const book = active.length === 1 ? active[0] : null;
    const wanted = books.some(b=>b.state==='想读');
    const done = collection.get(lastFinished);
    const editable = canEditBooks();
    const advancedOn = !!(filterYear.selectedIndex || filterRating.selectedIndex || groupBooks.selectedIndex);
    advanced.classList.toggle('lib-on',advancedOn);
    for (const tab of tabs.children) {
      const state = tab.dataset.state;
      tab.lastChild.textContent = state ? books.filter(b=>b.state===state).length : books.length;
      tab.setAttribute('aria-pressed', String(statusFilter === state));
    }
    hero.hidden = !!(linking || selected);
    if (hero.hidden) return;
    if (!painted) {
      painted = true;
      try { libraryArtwork.landscape(byId('libraryScene')); }
      catch { byId('libraryScene').hidden = true; }
    }
    const copy = element('div','','lib-copy');
    const intro = element('div','','lib-intro');
    const eyebrow = action('读书不二',rules,'bookmark','lib-eyebrow');
    eyebrow.insertAdjacentHTML('beforeend',icon('info'));
    const actions = element('div','','lib-actions');
    const meta = element('div','','lib-meta');
    const heading = element('h3');
    intro.append(eyebrow,heading,meta);
    focus.replaceChildren();
    focus.classList.toggle('lib-empty-focus',!book);
    if (book) {
      const cover = button('',()=>details(book),'lib-focus-cover');
      cover.setAttribute('aria-label','查看在读书籍');
      cover.append(art(book));
      focus.append(cover);
      heading.textContent = book.title;
      meta.append(element('strong','在读'));
      for (const text of [book.author,book.format].filter(Boolean)) meta.append(element('i'),element('span',text));
      meta.append(element('i'),button(notes(book.id).length+' 条笔记',()=>details(book),'lib-link'));
      const rule = element('p','读完这一本，才能开始下一本。','lib-rule');
      rule.insertAdjacentHTML('afterbegin',icon('lock'));
      intro.append(rule);
      if (editable) actions.append(action('写笔记',()=>writeNote(book),'pen','lib-primary'),
        action('标为读完',()=>setReading(book,'已读'),'check'));
    } else if (active.length) {
      heading.textContent = '选择一本继续读';
      meta.textContent = '发现 '+active.length+' 本在读书籍。选定一本后，其余移到「想读」，笔记保留。';
      if (editable) actions.append(action('选择在读书',chooseActive,'book','lib-primary'));
    } else {
      heading.textContent = done ? '下一本，读什么？' : '选一本，开始读';
      meta.textContent = done ? '《'+done.title+'》已读完，笔记已保留。' : '一次只读一本，读完再选下一本。';
      if (wanted) actions.append(action('从想读中选一本',showWanted,'book','lib-primary'));
      else if (editable) actions.append(action('添加想读的书',()=>edit(),'plus','lib-primary'));
    }
    copy.append(intro,actions);
    focus.append(copy);
  }
  for (const state of ['',...states]) {
    const tab = button(state || '全部',()=>filterByState(state));
    tab.dataset.state = state;
    tab.append(element('span'));
    tabs.append(tab);
  }

  let selected = null;
  let refreshing = false;
  const refreshStatus = element('small');
  refreshStatus.setAttribute('role','status');
  const grid = byId('libraryGrid');
  const viewBar = byId('libraryViews');
  const viewKey = 'gravilog.library.view';
  const views = {mixed:'混排',covers:'封面',spines:'书脊'};
  let view = 'mixed';
  try {
    const saved = localStorage.getItem(viewKey);
    if (Object.hasOwn(views,saved)) view = saved;
  } catch { /* The view can still change without local storage. */ }
  for (const [mode,label] of Object.entries(views)) {
    const control = action('', () => {
      if (view === mode) return;
      view = mode;
      try { localStorage.setItem(viewKey,mode); } catch { /* Session only. */ }
      draw();
    },mode);
    control.append(element('span',label));
    control.title = mode === 'mixed' ? '自动搭配封面和书脊' : '全部显示' + label;
    control.dataset.view = mode;
    control.setAttribute('aria-label',label);
    control.setAttribute('aria-controls','libraryGrid');
    viewBar.append(control);
  }

  const visitKey = 'gravilog.library.recentVisits';
  let visits = [];
  try {
    const saved = JSON.parse(localStorage.getItem(visitKey) || '[]');
    if (Array.isArray(saved)) visits = saved.filter(id => typeof id === 'string');
  } catch { /* The shelf remains usable with session-only history. */ }
  const sortBooks = element('select');
  sortBooks.setAttribute('aria-label','书架排序');
  for (const option of ['最近添加','豆瓣评分从高到低','出版时间从新到旧','最近访问']) sortBooks.append(element('option',option));
  byId('libraryFormat').after(sortBooks);
  const ratingBands = ['9–10 分','8–不足 9 分','7–不足 8 分','不足 7 分','暂无评分'];
  function shelfSelect(label, values) {
    const select = element('select');
    select.setAttribute('aria-label',label);
    select.append(...values.map(value => element('option',value)));
    select.onchange = draw;
    return select;
  }
  const groupBooks = shelfSelect('书架分组',['不分组','按豆瓣评分分组','按出版年份分组']);
  const filterRating = shelfSelect('豆瓣评分筛选',['全部评分',...ratingBands]);
  const filterYear = shelfSelect('出版年份筛选',['全部年份']);
  options.append(groupBooks,filterRating,filterYear);
  const sizing = element('span','','lib-measure');
  shelf.append(sizing);
  function fitSort() {
    sizing.textContent = sortBooks.value;
    sortBooks.style.width = (Math.ceil(sizing.getBoundingClientRect().width) + 44) + 'px';
  }
  sortBooks.onchange = () => {fitSort();draw();};
  byId('libraryGrid').before(refreshStatus);
  const refreshSelected = button('批量刷新豆瓣', async () => {
    if (refreshing || !selected?.size || !canEditBooks()) return;
    const books = [...selected].map(id => collection.get(id)).filter(book => book && validDouban(book.douban));
    const skipped = selected.size - books.length;
    const originalCollection = collection;
    const updates = new Map();
    refreshing = true;
    draw();
    for (const [index,book] of books.entries()) {
      if (collection !== originalCollection || !canEditBooks()) break;
      refreshStatus.textContent = '正在刷新豆瓣 ' + (index+1) + '/' + books.length;
      try {
        const updated = await window.gravilogDouban.book(validDouban(book.douban).split('/')[4]);
        updates.set(book.id,{original:book,updated});
      } catch { /* Continue with the remaining books. */ }
    }
    refreshing = false;
    if (collection !== originalCollection || !canEditBooks()) { refreshStatus.textContent='刷新已停止'; draw(); return; }
    let saved = 0;
    if (updates.size) change(() => {
      for (const [id,{original,updated}] of updates) {
        if (collection.get(id) !== original) continue;
        collection.set(id,libraryReading.merge(original,{...updated,catalogSource:'douban',cover:updated.cover || original.cover}));
        saved++;
      }
    });
    refreshStatus.textContent = '已刷新 ' + saved + ' 本' +
      (skipped ? ' · ' + skipped + ' 本尚未关联豆瓣' : '') +
      (books.length > saved ? ' · ' + (books.length-saved) + ' 本未更新' : '');
    draw();
  });
  const selectBooks = button('选择', () => {
    selected = selected ? null : new Set();
    draw();
  });
  const selectAll = button('全选当前结果', () => {
    for (const node of shelf.querySelectorAll('[data-select-book]')) selected.add(node.dataset.selectBook);
    draw();
  });
  const deleteSelected = button('删除', () => {
    if (selected?.size && removeBooks(selected, '选中的 ' + selected.size + ' 本书')) {
      selected = null;
      draw();
    }
  });
  byId('libraryBatch').before(selectBooks,selectAll,refreshSelected,deleteSelected);
  function removeBooks(ids, label) {
    if (!canEditBooks() || !libraryReading.canRemove(collection, ids) || !window.confirm('从图书馆删除' + label + '？关联的日记原文会保留。')) return false;
    return change(() => {
      for (const id of ids) collection.delete(id);
      for (const block of doc.querySelectorAll('[data-reading-book]')) {
        if (ids.has(block.dataset.readingBook)) {
          delete block.dataset.readingBook;
          delete block.dataset.readingEdited;
        }
      }
    });
  }
  let metadataCache = null;
  function load() {
    metadataCache = null;
    confirmDialog.close();
    lastFinished = null;
    selected = null;
    collection = new Map();
    doc.querySelectorAll(':scope > template[data-library-book]').forEach(record => {
      try {
        const b = JSON.parse(record.dataset.libraryBook);
        if (typeof b.id === 'string' && typeof b.title === 'string') collection.set(b.id,states.includes(b.state) ? b : {...b,state:'想读'});
      } catch { /* Ignore malformed legacy records. */ }
      record.remove();
    });
    detail.close();
    linking = null;
    if (shelf.open) draw();
  }
  function metadata() {
    return metadataCache ??= Array.from(collection.values(), b => {
      const record = element('template');
      record.dataset.blockId = 'book_' + b.id;
      record.dataset.libraryBook = JSON.stringify(b);
      return record.outerHTML;
    }).join('');
  }
  function change(action) {
    if (!canEditBooks()) return false;
    pushUndo();
    action();
    metadataCache = null;
    pushUndo();
    save();
    draw();
    return true;
  }
  function art(book) {
    const box = element('span','','lib-art');
    box.setAttribute('aria-hidden','true');
    const design = () => { box.innerHTML = libraryArtwork.cover({title:book.title || '未命名',author:book.author}); };
    if (!book.designCover && /^data:image\/(jpeg|png|webp);base64,/i.test(book.cover || '')) {
      const img = element('img');
      img.alt = '';
      img.decoding = 'async';
      img.onerror = design;
      img.src = book.cover;
      box.append(img);
    } else design();
    return box;
  }
  function notes(id) {
    return Array.from(doc.querySelectorAll('[data-reading-book]'))
      .filter(block => block.dataset.readingBook === id && block.textContent.trim())
      .map(block => {
        const dates = [block.dataset.writtenOn, ...Array.from(block.querySelectorAll('[data-written-on]'), n => n.dataset.writtenOn)].filter(Boolean).sort();
        const last = dates.at(-1) || '';
        return { block, last, order: block.dataset.readingEdited || last };
      }).reverse().sort((a,b) => b.order.localeCompare(a.order));
  }
  function calendar(day) {
    const list = byId('calendarBooks');
    list.replaceChildren();
    const ids = new Set();
    for (const span of doc.querySelectorAll('[data-written-on="' + day + '"]')) {
      const block = span.closest('[data-reading-book]');
      if (block) ids.add(block.dataset.readingBook);
      for (const child of span.querySelectorAll('[data-reading-book]')) ids.add(child.dataset.readingBook);
    }
    for (const id of ids) {
      const book = collection.get(id);
      if (!book) continue;
      const item = button('', () => details(book));
      item.title = book.title;
      item.setAttribute('aria-label', book.title);
      item.append(art(book));
      list.append(item);
    }
  }
  function nameKey(title) {
    return title.normalize('NFKC').toLowerCase().replace(/[《》\s]/g,'');
  }
  function publication(book) {
    return book.published || book.edition?.match(/(?:^| · )(\d{4}(?:[-年]\d{1,2}(?:[-月]\d{1,2})?)?)(?:[年月日])?$/)?.[1] || '';
  }
  function publicationOrder(book) {
    const [year = 0,month = 0,day = 0] = (publication(book).match(/\d+/g) || []).map(Number);
    return year * 10000 + month * 100 + day;
  }
  function ratingBand(book) {
    const rating = Number(book.rating);
    if (!rating || rating < 0 || rating > 10) return ratingBands[4];
    return ratingBands[rating >= 9 ? 0 : rating >= 8 ? 1 : rating >= 7 ? 2 : 3];
  }
  function publicationYear(book) {
    return publication(book).match(/\b(?:1\d{3}|20\d{2})\b/)?.[0] || '年份未知';
  }
  function spine(item) {
    const {book,seed} = item;
    const binding = element('span','','lib-spine');
    binding.setAttribute('aria-hidden','true');
    binding.dataset.cloth = (seed >>> 15) % 10;
    binding.dataset.trim = (seed >>> 5) % 4;
    const title = element('span',book.title,'lib-spine-title');
    const length = Array.from(book.title).reduce((n,ch) => n + (ch.codePointAt(0) < 128 ? .6 : 1),0);
    title.style.fontSize = Math.max(12,Math.min(17,(item.height - 55) / Math.max(1,length) - 1)) + 'px';
    binding.append(title);
    return binding;
  }

  let shelfWidth = 0;
  new ResizeObserver(() => {
    if (!shelf.open || view === 'covers' || grid.clientWidth === shelfWidth) return;
    const focused = grid.contains(document.activeElement) ? [...grid.querySelectorAll('button')].indexOf(document.activeElement) : -1;
    draw();
    if (focused >= 0) grid.querySelectorAll('button')[focused]?.focus({preventScroll:true});
  }).observe(grid);

  function draw() {
    if (!shelf.open) return;
    shelfWidth = grid.clientWidth;
    grid.replaceChildren();
    for (const control of viewBar.children) control.setAttribute('aria-pressed',String(control.dataset.view === view));
    refreshSelected.hidden = !selected || !window.gravilogDouban;
    selectBooks.hidden = !canEditBooks() || !!linking || !collection.size;
    selectBooks.textContent = selected ? '取消' : '选择';
    selectAll.hidden = deleteSelected.hidden = !selected;
    byId('libraryAdd').hidden = byId('libraryImportEpub').hidden = !!(selected || linking);
    byId('libraryBatch').hidden = !!(selected || linking) || !window.gravilogBookOCR?.shelf;
    const editable = canEditBooks();
    byId('libraryBatch').disabled = byId('libraryImportEpub').disabled = !editable;
    byId('libraryAdd').disabled = !editable && !canLeaveReadingMode();
    const query = byId('libraryQuery').value.trim().toLocaleLowerCase();
    const titleCounts = new Map();
    for (const book of collection.values()) {
      const key = nameKey(book.title);
      titleCounts.set(key,(titleCounts.get(key) || 0)+1);
    }
    const books = Array.from(collection.values()).reverse();
    if (sortBooks.selectedIndex === 1) books.sort((a,b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));
    if (sortBooks.selectedIndex === 2) books.sort((a,b) => publicationOrder(b) - publicationOrder(a));
    if (sortBooks.value === '最近访问') {
      const order = new Map(visits.map((id,index) => [id,index]));
      books.sort((a,b) => (order.get(a.id) ?? visits.length) - (order.get(b.id) ?? visits.length));
    }
    const years = [...new Set(books.map(publicationYear))].sort((a,b) =>
      (Number(b) || 0) - (Number(a) || 0));
    const year = filterYear.value;
    filterYear.replaceChildren(...['全部年份',...years].map(value => element('option',value)));
    if (years.includes(year)) filterYear.value = year;
    drawFocus(books);
    const groupBy = groupBooks.selectedIndex === 1 ? ratingBand :
      groupBooks.selectedIndex === 2 ? publicationYear : null;
    const groupOrder = groupBooks.selectedIndex === 1 ? ratingBands : years;
    if (groupBy) books.sort((a,b) => groupOrder.indexOf(groupBy(a)) - groupOrder.indexOf(groupBy(b)));
    const groups = new Map();
    for (const b of books) {
      if (filterRating.selectedIndex && filterRating.value !== ratingBand(b)) continue;
      if (filterYear.selectedIndex && filterYear.value !== publicationYear(b)) continue;
      if (statusFilter && b.state !== statusFilter) continue;
      if (byId('libraryFormat').value !== '全部' && !b.format?.split('、').includes(byId('libraryFormat').value)) continue;
      if (!(b.title + ' ' + b.author).toLocaleLowerCase().includes(query)) continue;
      const group = groupBy?.(b);
      if (!groups.has(group)) groups.set(group,[]);
      groups.get(group).push(b);
    }

    function bookCard(b,item) {
      const card = element('article', '', 'lib-card');
      const open = button('', () => {
        if (selected) {
          if (selected.has(b.id)) selected.delete(b.id);
          else selected.add(b.id);
          open.setAttribute('aria-pressed', String(selected.has(b.id)));
          updateDeleteCount();
          return;
        }
        if (!linking) return details(b);
        const block = linking;
        if (doc.contains(block) && change(() => { block.dataset.readingBook = b.id; })) shelf.close();
      }, 'lib-open');
      if (selected) {
        open.dataset.selectBook = b.id;
        open.setAttribute('aria-pressed', String(selected.has(b.id)));
      }
      const description = [b.title,b.author,b.format,publication(b),b.rating && '豆瓣 '+b.rating,b.state].filter(Boolean).join(' · ');
      open.setAttribute('aria-label',description);
      if (!item) open.title = description;
      const slot = element('span','','lib-slot');
      if (item) {
        card.style.width = item.width + 'px';
        card.style.setProperty('--book-height',item.height + 'px');
        card.style.setProperty('--book-center',item.center + 'px');
        card.dataset.facing = item.cover ? 'cover' : 'spine';
      }
      slot.append(item && !item.cover ? spine(item) : art(b));
      const caption = element('span','','lib-caption');
      caption.append(element('strong',b.title),element('small',b.author || b.format || '　'));
      open.append(slot,caption);
      const state = button(b.state, () => filterByState(b.state), 'lib-status');
      state.dataset.state = b.state;
      if (item) {
        caption.append(element('small',b.state));
        state.setAttribute('aria-label','只看' + b.state + '的书');
      }
      if (filterYear.selectedIndex || sortBooks.selectedIndex === 2) caption.append(element('small',publication(b) || '出版时间未知'));
      if (b.rating && (filterRating.selectedIndex || sortBooks.selectedIndex === 1)) caption.append(element('small','豆瓣 '+b.rating,'lib-rating'));
      if (titleCounts.get(nameKey(b.title)) > 1) caption.append(element('span','重名','lib-duplicate'));
      card.addEventListener('contextmenu', async event => {
        const menu = window.gravilogEditorMenu;
        if (!menu || selected || linking || !canEditBooks()) return;
        event.preventDefault();
        try {
          const next = await menu.show({
            editable:true, readingStateMenu:true, readingState:b.state,
            allowedReadingStates:states.filter(s=>libraryReading.allowed(collection,b.id,s)), x:event.clientX, y:event.clientY,
          });
          if (states.includes(next) && next !== b.state && collection.get(b.id) === b) {
            setReading(b,next);
          }
        } catch { /* The detail editor remains available. */ }
      });
      card.append(open, state);
      return card;
    }

    for (const [group,books] of groups) {
      if (groupBy) grid.append(element('h3',group,'lib-group-heading'));
      if (view === 'covers' || (view === 'mixed' && books.length <= 2)) {
        const stack = element('div','','lib-stack');
        for (const book of books) stack.append(bookCard(book));
        grid.append(stack);
      } else {
        const cabinet = element('div','','lib-cabinet');
        // Leave room for the side panels and divider before placing any books.
        const columns = shelfWidth >= 760 && books.length > (view === 'mixed' ? 6 : 12) ? 2 : 1;
        const panel = columns === 2 ? 7 : 4;
        cabinet.style.setProperty('--panel',panel + 'px');
        cabinet.classList.toggle('lib-divided',columns === 2);
        for (const row of libraryShelves.layout(books,shelfWidth,view,{columns,panel})) {
          const tier = element('div','','lib-tier');
          tier.style.paddingInline = row.edge + 'px';
          tier.style.setProperty('--shelf-height',row.height + 'px');
          for (const item of row.items) tier.append(bookCard(item.book,item));
          cabinet.append(tier);
        }
        grid.append(cabinet);
      }
    }
    if (selected) {
      const visible = new Set(Array.from(grid.querySelectorAll('[data-select-book]'), node => node.dataset.selectBook));
      for (const id of selected) if (!visible.has(id)) selected.delete(id);
      selectAll.disabled = !visible.size;
      updateDeleteCount();
    }
    if (!grid.children.length) grid.append(element('p',collection.size ? '没有找到相符的书籍' : '书架还是空的。添加第一本书，或粘贴一张封面。'));
  }
  function updateDeleteCount() {
    deleteSelected.textContent = '删除（' + selected.size + '）';
    const blocked = !libraryReading.canRemove(collection,selected);
    deleteSelected.disabled = refreshing || !selected.size || blocked;
    deleteSelected.title = blocked ? '请先取消选择在读的书' : '';
    if (blocked) deleteSelected.textContent = '在读书不可删除';
    refreshSelected.disabled = refreshing || !selected.size;
  }
  function openShelf(block = null) {
    selected = null;
    closeProfileMenu();
    linking = block;
    if (block) groupBooks.selectedIndex = filterRating.selectedIndex = filterYear.selectedIndex = 0;
    byId('libraryTitle').textContent = block ? '选择要关联的书' : '图书馆';
    statusFilter = '';
    byId('libraryFormat').value = '全部';
    byId('libraryQuery').value = '';
    if (!shelf.open) shelf.showModal();
    draw();
    fitSort();
    shelf.querySelector('main').scrollTop = 0;
  }
  function panel(title) {
    generation++;
    detail.ondrop = detail.ondragover = detail.onpaste = null;
    byId('bookHeading').textContent = title;
    body.replaceChildren();
    if (!detail.open) detail.showModal();
    detail.scrollTop = 0;
  }
  function showBlock(block) {
    detail.close();
    shelf.close();
    if (!doc.contains(block)) return;
    if (typeof expandEditor === 'function') expandEditor(false);
    doc.focus();
    placeCursorInBlock(block);
    block.scrollIntoView({block:'center'});
    block.animate([{backgroundColor:'var(--profile-accent)'},{backgroundColor:'transparent'}], {duration:800});
  }
  async function completeBook(b, results) {
    const token = generation;
    const active = () => detail.open && token === generation && collection.get(b.id) === b;
    const apply = book => {
      if (!active()) return;
      const fields = Object.fromEntries(Object.entries(book).filter(([,value]) => typeof value === 'string' && value.trim()));
      if (change(() => collection.set(b.id,libraryReading.merge(b,fields)))) details(collection.get(b.id));
    };
    const source = window.gravilogBookSources;
    const douban = window.gravilogDouban;
    const link = validDouban(b.douban);
    results.textContent = '正在查询书目和封面…';
    if (link && douban) {
      try {
        const book = await douban.book(link.split('/')[4]);
        if (book.author && book.edition && book.cover) {
          apply({...book,catalogSource:'douban',sourceURL:''});
          return;
        }
      } catch { /* Continue with other sources. */ }
    }
    const isbn = b.isbn?.trim();
    const name = b.title.trim().replace(/^《|》$/g,'');
    const requests = [
      isbn ? source.lookup(isbn) : source.title(name),
      douban && douban.search(isbn || name,0),
    ].filter(Boolean);
    const [other, db] = await Promise.allSettled(requests);
    if (!active()) return;
    const candidates = other?.status === 'fulfilled' ? other.value : [];
    if (isbn && candidates.length) {
      const fields = {};
      for (const key of ['title','author','edition','published','isbn','cover']) {
        const candidate = candidates.find(book=>book[key]);
        if (candidate) fields[key] = candidate[key];
      }
      apply({...fields,catalogSource:candidates[0].catalogSource,sourceURL:candidates[0].sourceURL});
      return;
    }
    const hits = db?.status === 'fulfilled' ? db.value.hits.slice(0,8) : [];
    results.replaceChildren();
    if (!candidates.length && !hits.length) {
      results.textContent = '在线来源暂未返回书目。可展开下方「从网页粘贴书目信息」。';
      body.querySelector('.lib-bibliographic-paste').open = true;
      return;
    }
    results.append(element('small','请选择与你手中的书一致的版本'));
    for (const book of candidates) {
      results.append(button([book.title,book.author,book.edition,book.published,book.catalogSource].filter(Boolean).join(' · '), () => apply(book)));
    }
    for (const hit of hits) {
      const pick = button([hit.title,hit.author,hit.year,'豆瓣'].filter(Boolean).join(' · '),async () => {
        pick.disabled = true;
        try {
          const book = await douban.book(hit.id);
          apply({...book,catalogSource:'douban',sourceURL:''});
        } catch { if (active()) pick.textContent = '读取失败，点击重试 · '+hit.title; }
        finally { pick.disabled = false; }
      });
      results.append(pick);
    }
  }
  function details(b) {
    if (visits[0] !== b.id) {
      visits = [b.id,...visits.filter(id => id !== b.id)].slice(0,2000);
      try { localStorage.setItem(visitKey,JSON.stringify(visits)); }
      catch { /* Keep the history in memory if local storage is unavailable. */ }
      if (shelf.open && sortBooks.value === '最近访问') draw();
    }
    panel(b.title);
    const summary = element('div','','lib-summary');
    const meta = element('div');
    meta.append(element('strong',b.state),element('p',[b.author,b.format].filter(Boolean).join(' · ')),
      element('small',[b.edition,publication(b),b.isbn,b.rating && '豆瓣 '+b.rating].filter(Boolean).join(' · ')));
    summary.append(art(b),meta);
    body.append(summary);
    if (canEditBooks()) {
      const active = libraryReading.active(collection);
      const actions = element('div','','lib-actions');
      actions.append(action('写笔记',()=>writeNote(b),'pen'));
      if (active.length > 1) {
        actions.append(action('选择在读书',chooseActive,'book','lib-primary'));
      } else if (active[0] === b) {
        actions.append(action('标为读完',()=>setReading(b,'已读'),'check','lib-primary'));
      } else if (active.length) {
        const notice = element('p','正在读《'+active[0].title+'》。读完后才能'+(b.state==='已读'?'重读':'开始读')+'这本书。','lib-notice');
        notice.insertAdjacentHTML('afterbegin',icon('lock'));
        body.append(notice);
        actions.append(action('查看在读书',()=>details(active[0]),'book','lib-primary'));
      } else {
        actions.append(action(b.state==='已读'?'开始重读':'开始阅读',()=>setReading(b,'在读'),'book','lib-primary'));
      }
      body.append(actions);
    }
    const recent = notes(b.id);
    if (recent.length) {
      body.append(element('strong','最近的笔记'));
      for (const {block,last} of recent) {
        const first = block.textContent.trim().split(/(?<=[。！？.!?])|\n/u)[0];
        body.append(button([last,first.slice(0,100)].filter(Boolean).join('　'), () => showBlock(block), 'lib-note'));
      }
    }
    const link = element('a', b.douban ? '在豆瓣打开 ↗' : '去豆瓣查找这个版本 ↗');
    link.href = validDouban(b.douban) || 'https://search.douban.com/book/subject_search?search_text=' + encodeURIComponent(b.isbn || [b.title,b.author].join(' '));
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    body.append(link);
    if (b.catalogSource === 'EPUB') body.append(element('small','书目来源 · EPUB'));
    if (b.catalogSource && b.sourceURL && /^https:\/\/(?:books\.google\.com|openlibrary\.org)\//.test(b.sourceURL)) {
      const source = element('a','书目来源 · '+b.catalogSource+' ↗');
      source.href = b.sourceURL;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
      body.append(source);
    }
    if (!canEditBooks()) return;
    if (window.gravilogBookSources) {
      const results = element('div','','lib-catalog');
      const complete = button('一键补全书目',async () => {
        complete.disabled = true;
        try { await completeBook(b,results); }
        finally { complete.disabled = false; }
      });
      body.append(complete,results);
    }
    const pasteDetails = element('details');
    pasteDetails.append(element('summary','从网页粘贴书目信息'));
    const webSearch = element('a','在浏览器搜索书目 ↗');
    webSearch.href = 'https://www.bing.com/search?q='+encodeURIComponent([b.title,b.isbn || b.author,'出版社 ISBN'].filter(Boolean).join(' '));
    webSearch.target = '_blank';
    webSearch.rel = 'noopener noreferrer';
    const input = element('textarea');
    input.setAttribute('aria-label','网页书目信息');
    input.placeholder = '粘贴作者、出版社、出版时间、ISBN 或豆瓣评分';
    input.rows = 5;
    const feedback = element('small');
    feedback.setAttribute('role','status');
    const apply = button('提取并保存书目信息', () => {
      const text = input.value.normalize('NFKC');
      const value = (pattern) => text.match(pattern)?.[1].trim() || '';
      const author = value(/^(?:作者|著者|Author)[ \t]*:[ \t]*([^\n\r]+)/im);
      const edition = value(/^(?:出版社|Publisher)[ \t]*:[ \t]*([^\n\r]+)/im);
      const published = value(/^(?:出版时间|出版日期|出版年|Published(?: date)?)[ \t]*:[ \t]*([^\n\r]+)/im);
      const isbn = value(/ISBN(?:-1[03])?[ \t]*:?[ \t]*([\dXx-]{10,17})/i).replace(/-/g,'');
      const score = value(/^[ \t]*豆瓣评分[ \t]*:?[ \t\r\n]*(\d{1,2}(?:\.\d+)?)[ \t]*(?:分)?[ \t]*$/m);
      const rating = score && Number(score) > 0 && Number(score) <= 10 ? score : '';
      const fields = Object.fromEntries(Object.entries({author,edition,published,isbn,rating}).filter(([,v])=>v));
      if (!Object.keys(fields).length) {
        feedback.textContent = '未识别到书目信息，请复制含“作者”“出版社”等标签的文字。';
        return;
      }
      if (collection.get(b.id) === b && change(() => collection.set(b.id,{...b,...fields}))) details(collection.get(b.id));
    });
    pasteDetails.append(webSearch,input,apply,feedback);
    pasteDetails.className = 'lib-bibliographic-paste';
    body.append(pasteDetails);
    if (window.gravilogDouban) {
      const version = generation;
      const form = element('form','','lib-catalog');
      const label = element('label','豆瓣图书链接');
      const url = element('input');
      url.value = b.douban || '';
      url.placeholder = '粘贴豆瓣图书条目链接';
      label.append(url);
      const message = element('small');
      message.setAttribute('role','status');
      const update = element('button','按链接更新豆瓣资料');
      update.type = 'submit';
      const saveLink = button('仅保存链接', () => {
        const canonical = validDouban(url.value.trim());
        if (!canonical) { message.textContent='请输入完整的豆瓣图书条目链接。'; return; }
        if (collection.get(b.id) === b && change(() => collection.set(b.id,{
          ...b,douban:canonical,catalogSource:canonical === validDouban(b.douban) ? b.catalogSource : '',
        }))) details(collection.get(b.id));
      });
      form.append(label,update,saveLink,message);
      body.append(form);
      form.onsubmit = async event => {
        event.preventDefault();
        const canonical = validDouban(url.value.trim());
        if (!canonical) { message.textContent='请输入完整的豆瓣图书条目链接。'; return; }
        update.disabled = true;
        message.textContent='正在读取豆瓣书目与封面…';
        try {
          const book = await window.gravilogDouban.book(canonical.split('/')[4]);
          if (detail.open && generation === version && collection.get(b.id) === b &&
              change(() => collection.set(b.id,libraryReading.merge(b,{...book,cover:book.cover || (validDouban(b.douban) === book.douban ? b.cover : ''),catalogSource:'douban'})))) details(collection.get(b.id));
        } catch (error) {
          if (error.message.includes('DOUBAN_LOGIN_REQUIRED')) {
            message.textContent='豆瓣要求登录，客户端暂时无法读取资料。你可以先保存链接，再在浏览器打开。';
            return;
          }
          message.textContent=error.message.includes('DOUBAN_RATE_LIMIT') ? '豆瓣限流，请稍后再更新。' : '豆瓣资料暂时无法读取，可以先保存链接。';
        } finally { update.disabled = false; }
      };
    }
    body.append(button('编辑书目与阅读状态', () => edit(b)));
    if (b.state !== '在读') body.append(button('删除藏书', () => {
      if (removeBooks(new Set([b.id]), '《' + b.title + '》')) detail.close();
    }));
  }
  function validDouban(value) {
    const match = /^https:\/\/book\.douban\.com\/subject\/(\d+)\/?(?:[?#].*)?$/.exec(value || '');
    return match ? 'https://book.douban.com/subject/' + match[1] + '/' : '';
  }
  function catalogPicker(input, host, apply, current) {
    const api = window.gravilogDouban;
    const choice = element('select');
    choice.setAttribute('aria-label','豆瓣版本');
    const message = element('small');
    const preview = element('div');
    let nextPage = null;
    const more = button('更多豆瓣结果', () => search(nextPage));
    more.hidden = true;
    let version = 0;
    const live = id => version === id && host.isConnected && detail.open;
    function reset() {
      version++;
      apply(null);
      more.hidden = true;
      nextPage = null;
      choice.replaceChildren();
      choice.hidden = true;
      preview.replaceChildren();
      message.textContent = '';
    }
    async function selectBook(id) {
      const sequence = ++version;
      apply(null);
      preview.replaceChildren();
      if (!id) return;
      message.textContent = '正在读取豆瓣书目与封面…';
      try {
        const stored = !current && host.closest('.lib-batch-row') && [...collection.values()].find(
          book => book.catalogSource === 'douban' && book.cover && validDouban(book.douban)?.split('/')[4] === id);
        const book = stored ? Object.fromEntries(['title','author','edition','isbn','published','rating','douban','cover'].map(key=>[key,stored[key] || ''])) : await api.book(id);
        if (!live(sequence)) return;
        apply(book);
        preview.replaceChildren(art(book),element('small',[book.author,book.edition,book.isbn].filter(Boolean).join(' · ')));
        message.textContent = '已匹配豆瓣版本';
      } catch { if (live(sequence)) message.textContent = '豆瓣条目或封面读取失败，请重试。'; }
    }
    async function search(start = 0) {
      if (!Number.isInteger(start)) start = 0;
      if (!start) reset();
      more.disabled = true;
      const query = input.value.trim();
      if (!query) return;
      const sequence = version;
      message.textContent = '正在搜索豆瓣…';
      try {
        const direct = validDouban(query);
        if (direct) return selectBook(direct.split('/')[4]);
        const {hits,next,limited,fuzzy} = await api.search(query,start);
        if (!live(sequence)) return;
        const blank = element('option','请选择豆瓣版本');
        blank.value = '';
        if (!start) choice.append(blank);
        nextPage = next;
        more.hidden = next == null;
        for (const hit of hits) {
          if (Array.from(choice.options).some(option => option.value === hit.id)) continue;
          const option = element('option',[hit.title,hit.author,hit.year].filter(Boolean).join(' · '));
          option.value = hit.id;
          choice.append(option);
        }
        choice.hidden = choice.options.length <= 1;
        message.textContent = limited && hits.length ? '豆瓣联想结果，请选择版本' : fuzzy && hits.length ? '已补充近似书名，请核对作者和版本' : hits.length ? '请核对出版社和年份' : '未找到条目，可修改检索词或粘贴豆瓣图书链接。';
        if (!limited && !start && next == null && hits.length === 1 && hits[0].title === query) {
          choice.value = hits[0].id;
          await selectBook(choice.value);
        }
      } catch (error) {
        const limited = error.message.includes('DOUBAN_RATE_LIMIT');
        if (live(sequence)) message.textContent = limited ? '豆瓣限流，请稍后继续' : '豆瓣搜索暂不可用，请稍后重试或粘贴豆瓣图书链接。';
        return limited ? 'limited' : undefined;
      } finally { more.disabled = false; }
    }
    input.addEventListener('input',reset);
    choice.onchange = () => selectBook(choice.value);
    choice.hidden = true;
    host.append(button('查豆瓣',search),choice,more,message,preview);
    if (current) message.textContent = '已关联豆瓣';
    return search;
  }
  function edit(existing = null, files = [], chooseEpub = false) {
    const importing = chooseEpub || (files.length > 0 && libraryEpub.accepts(files[0]));
    panel(existing ? '编辑书籍' : importing ? '导入 EPUB' : '添加书籍');
    const token = generation;
    const current = existing || {format:importing ? '电子书' : '纸书',state:'想读'};
    const pending = files.slice(1);
    let cover = current.cover || '';
    const form = element('form');
    const message = element('small');
    message.setAttribute('role','status');
    const upload = element('input');
    upload.type = 'file';
    upload.accept = 'image/*';
    upload.multiple = !existing;
    upload.setAttribute('aria-label','选择封面照片或截图');
    const preview = element('div');
    const fields = {};
    for (const [key,label,values] of [
      ['title','书名'],['author','作者 / 译者'],['edition','版本 / 出版社'],['published','出版时间'],['isbn','ISBN'],
      ['format','藏书形式',formats],['state','阅读状态',states],['douban','豆瓣条目链接']
    ]) {
      const wrapper = element('label',label);
      const input = element(values ? 'select' : 'input');
      if (values) for (const value of values) input.append(element('option',value));
      input.value = current[key] || '';
      input.required = key === 'title';
      wrapper.append(input);
      form.append(wrapper);
      fields[key] = input;
    }
    for (const choice of fields.state.options) {
      choice.disabled = !libraryReading.allowed(collection,existing?.id,choice.value);
    }
    if (fields.state.querySelector('option:disabled')) {
      fields.state.parentElement.after(element('small','读书不二 · 在读的书需先读完，才能换书。'));
    }
    preview.className = 'lib-cover-preview';
    const designLabel = element('label','封面样式');
    const style = element('select');
    style.append(element('option','优先使用原图'),element('option','设计封面'));
    style.selectedIndex = current.designCover ? 1 : 0;
    designLabel.append(style);
    const rendered = element('div');
    function renderCover() {
      rendered.replaceChildren(art({cover,title:fields.title.value,author:fields.author.value,designCover:style.selectedIndex===1}));
    }
    style.onchange = fields.title.oninput = fields.author.oninput = renderCover;
    preview.append(rendered,designLabel);
    renderCover();
    const submit = element('button',pending.length ? '保存并核对下一本' : '保存');
    submit.type = 'submit';
    let catalog = null;
    let alternative = null;
    let searchCatalog;
    if (window.gravilogDouban) {
      const box = element('div','','lib-catalog');
      fields.title.parentElement.after(box);
      searchCatalog = catalogPicker(fields.title, box, book => {
        catalog = book;
        if (book) {
          for (const key of ['title','author','edition','isbn','published','douban']) fields[key].value = book[key] || '';
          cover = book.cover || cover;
          renderCover();
        }
      }, catalog);
      fields.title.onchange = () => searchCatalog();
    }
    const sources = element('div','','lib-catalog');
    const links = element('div','','lib-row');
    const nlc = element('a','国家图书馆检索 ↗');
    nlc.href = 'https://meta.nlc.cn/v2/index.html';
    nlc.target = '_blank';
    nlc.rel = 'noopener noreferrer';
    links.append(nlc);
    if (window.gravilogBookSources) {
      const lookup = button('按 ISBN 查书目', async () => {
        const isbn = fields.isbn.value.trim();
        if (!/^(?:[\d -]{9,}[\dXx])$/.test(isbn)) {
          sources.textContent='请先填写版权页上的 ISBN。';
          return;
        }
        lookup.disabled = true;
        sources.textContent='正在查询书目…';
        try {
          const results = await window.gravilogBookSources.lookup(isbn);
          if (!detail.open || generation !== token || fields.isbn.value.trim() !== isbn) {
            sources.replaceChildren();
            return;
          }
          sources.replaceChildren();
          for (const book of results) {
            const choose = button([book.title,book.author,book.edition,book.published,book.catalogSource].filter(Boolean).join(' · '), () => {
              alternative = book;
              catalog = null;
              for (const key of ['title','author','edition','published','isbn']) fields[key].value = book[key] || '';
              if (book.cover) cover = book.cover;
              renderCover();
              sources.textContent = '已采用 '+book.catalogSource+' 的书目';
            });
            if (book.cover) choose.prepend(art(book));
            sources.append(choose);
          }
          if (!results.length) sources.textContent='没有查到相同 ISBN，可以手动录入或去国家图书馆核对。';
        } catch { sources.textContent='书目来源暂不可用，可以手动录入。'; }
        finally { lookup.disabled = false; }
      });
      links.prepend(lookup);
    }
    fields.isbn.parentElement.after(links,sources);
    const localCover = element('input');
    localCover.type = 'file';
    localCover.accept = 'image/*';
    const coverLabel = element('label','采用本地封面');
    coverLabel.append(localCover);
    localCover.onchange = async () => {
      if (!localCover.files[0]) return;
      importingFile(true);
      try {
        const bitmap = await createImageBitmap(localCover.files[0]);
        try {
          const canvas = element('canvas');
          const scale = Math.min(1,640/Math.max(bitmap.width,bitmap.height));
          canvas.width = Math.max(1,Math.round(bitmap.width*scale));
          canvas.height = Math.max(1,Math.round(bitmap.height*scale));
          canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
          cover = canvas.toDataURL('image/jpeg',.92);
          renderCover();
        } finally { bitmap.close(); }
      } catch { message.textContent='无法读取本地封面。'; }
      finally { importingFile(false); }
    };
    const epub = element('input');
    epub.type = 'file';
    epub.accept = '.epub,application/epub+zip';
    epub.multiple = !existing;
    epub.setAttribute('aria-label','从 EPUB 读取书目与封面');
    epub.hidden = upload.hidden = true;
    const imports = element('div','','lib-imports');
    const chooseBook = action('导入 EPUB', () => epub.click(), 'book');
    const choosePhoto = action('封面照片或截图', () => upload.click(), 'covers');
    imports.append(chooseBook,choosePhoto,epub,upload);
    const skip = button('跳过这本', () => edit(null,pending));
    skip.hidden = !pending.length;
    form.append(coverLabel,submit,skip);
    body.append(imports,preview,message,form);

    function importingFile(busy) {
      chooseBook.disabled = choosePhoto.disabled = localCover.disabled = submit.disabled = skip.disabled = busy;
    }

    async function readEpub(file) {
      const relevant = () => detail.open && generation === token;
      importingFile(true);
      message.textContent = '正在本机读取 ' + file.name + '…';
      try {
        if (file.size > 80_000_000) {
          message.textContent = 'EPUB 超过 80 MB，请选择较小的文件。';
          return;
        }
        let book;
        if (window.gravilogBookSources?.epub) {
          try { book = await window.gravilogBookSources.epub(new Uint8Array(await file.arrayBuffer())); }
          catch { /* The desktop OCR environment is optional. */ }
        }
        book ||= await libraryEpub.readBook(file);
        if (!relevant()) return;
        alternative = book;
        catalog = null;
        for (const key of ['title','author','edition','published','isbn']) {
          if (book[key] || !existing) fields[key].value = book[key] || '';
        }
        if (!fields.title.value) fields.title.value = file.name.replace(/\.epub$/i,'');
        fields.format.value = '电子书';
        cover = book.cover || existing?.cover || '';
        if (book.cover) style.selectedIndex = 0;
        renderCover();
        message.textContent = (book.cover ? '已读取书目和封面。' : '已读取书目，未找到可用封面。') + '请核对后保存，正文保留在原文件中。';
      } catch {
        if (relevant()) message.textContent = '无法读取 EPUB，请检查文件是否损坏或加密，也可以手动填写书目。';
      } finally { if (relevant()) importingFile(false); }
    }

    async function recognize(file) {
      const relevant = () => detail.open && generation === token;
      importingFile(true);
      const initialValues = Object.fromEntries(Object.entries(fields).map(([k,v]) => [k,v.value]));
      try {
        const bitmap = await createImageBitmap(file);
        function jpeg(limit) {
          const ratio = Math.min(1, limit / Math.max(bitmap.width,bitmap.height));
          const canvas = element('canvas');
          canvas.width = Math.max(1,Math.round(bitmap.width*ratio));
          canvas.height = Math.max(1,Math.round(bitmap.height*ratio));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0,0,canvas.width,canvas.height);
          ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
          return canvas.toDataURL('image/jpeg',.85);
        }
        if (!relevant()) { bitmap.close(); return; }
        if (!existing?.cover) cover = jpeg(320);
        const image = jpeg(1800);
        bitmap.close();
        renderCover();
        if (!window.gravilogBookOCR) { message.textContent='封面已就绪，可手动填写书目。'; return; }
        message.textContent='正在本机识别…';
        const result = await window.gravilogBookOCR.read(image);
        if (!relevant()) return;
        for (const key of ['title','author','edition','isbn']) {
          if (!initialValues[key] && !fields[key].value && result[key]) fields[key].value = result[key];
        }
        renderCover();
        message.textContent = '已用' + result.engine + '识别，请核对书目。';
        const evidence = element('details');
        evidence.append(element('summary','查看识别原文'),element('p',result.text));
        preview.querySelector('details')?.remove();
        preview.append(evidence);
        if (searchCatalog && !existing) await searchCatalog();
      } catch { if (relevant()) message.textContent='未能识别这张图片，可重新选择或手动填写。'; }
      finally { if (relevant()) importingFile(false); }
    }
    function readFile(file, asEpub = false) {
      if (asEpub || libraryEpub.accepts(file)) readEpub(file);
      else recognize(file);
    }
    function accept(list, asEpub = false) {
      if (!list.length || submit.disabled || !canEditBooks()) return;
      if (!existing) pending.push(...list.slice(1));
      skip.hidden = !pending.length;
      submit.textContent = pending.length ? '保存并核对下一本' : '保存';
      readFile(list[0],asEpub);
    }
    for (const input of [epub,upload]) input.onchange = () => {
      accept(Array.from(input.files),input === epub);
      input.value = '';
    };
    detail.ondragover = e => e.preventDefault();
    detail.ondrop = e => { e.preventDefault(); accept(Array.from(e.dataTransfer.files)); };
    detail.onpaste = e => {
      if (e.clipboardData.files.length) { e.preventDefault(); accept(Array.from(e.clipboardData.files)); }
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (submit.disabled) return;
      const values = Object.fromEntries(Object.entries(fields).map(([k,v]) => [k,v.value.trim()]));
      if (!values.title) { fields.title.focus(); return; }
      if (values.douban && !validDouban(values.douban)) { message.textContent='请输入豆瓣读书的具体图书条目链接。'; fields.douban.focus(); return; }
      const book = {...existing,...values,...(alternative && {catalogSource:alternative.catalogSource,sourceURL:alternative.sourceURL}),
        ...(catalog && {rating:catalog.rating,catalogSource:'douban',sourceURL:''}),
        cover,designCover:style.selectedIndex===1,id:existing?.id || crypto.randomUUID(),addedOn:existing?.addedOn || todayStr()};
      saveBook(existing,book,()=>{
        if (pending.length) edit(null,pending);
        else if (existing) details(book);
        else detail.close();
      });
    };
    if (files.length) readFile(files[0]);
    else if (chooseEpub) epub.click();
  }
  docLibraryListeners();
  function docLibraryListeners() {
    const editor = byId('doc');
    editor.addEventListener('input', () => {
      const anchor = getSelection()?.anchorNode;
      const block = (anchor?.nodeType === 1 ? anchor : anchor?.parentElement)?.closest('[data-reading-book]');
      if (block && editor.contains(block)) block.dataset.readingEdited = new Date().toISOString();
    }, true);
  }
  shelf.ondragover = e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); };
  shelf.ondrop = e => {
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      if (canEditBooks()) edit(null, Array.from(e.dataTransfer.files));
    }
  };
  byId('libraryTrigger').onclick = () => openShelf();
  byId('libraryBack').onclick = byId('libraryMacBack').onclick = () => shelf.close();
  byId('libraryQuery').oninput = byId('libraryFormat').onchange = draw;
  const draftDB = () => new Promise((resolve,reject) => {
    const request = indexedDB.open('gravilog-library-import',1);
    request.onupgradeneeded = () => request.result.createObjectStore('draft');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  function batchImport() {
    panel('批量导入书籍');
    const format = element('select');
    format.setAttribute('aria-label','本批藏书形式');
    const placeholder = element('option','选择本批藏书形式');
    placeholder.value = '';
    format.append(placeholder,...formats.map(value => element('option',value)));
    const token = generation;
    const active = () => detail.open && generation === token;
    const picker = element('input');
    picker.type = 'file';
    picker.accept = 'image/*,.json';
    picker.multiple = true;
    picker.setAttribute('aria-label','选择照片或截图');
    const status = element('small','选择、拖入或粘贴书架照片、电子书截图或书单，可多选。');
    status.setAttribute('role','status');
    const rows = element('div','','lib-batch-rows');
    const review = element('div','','lib-photo-review');
    const left = element('div','','lib-photo-pane');
    const right = element('div','','lib-result-pane');
    const photos = element('select');
    photos.setAttribute('aria-label','核对照片');
    const canvasView = element('div','','lib-photo-scroll');
    const original = element('img');
    original.alt = '待核对的完整书架照片';
    canvasView.append(original);
    const zoom = button('原始大小', () => {
      const enlarged = canvasView.classList.toggle('enlarged');
      zoom.textContent = enlarged ? '适应窗口' : '原始大小';
    });
    left.append(photos,zoom,canvasView);
    left.hidden = true;
    review.append(left,right);
    const urls = [];
    const imageFiles = [];
    const storage = draftDB();
    let ready = false;
    function showPhoto(url) {
      original.src = url;
      photos.value = url;
    }
    photos.onchange = () => showPhoto(photos.value);
    detail.addEventListener('close', () => urls.forEach(url => URL.revokeObjectURL(url)), {once:true});
    const items = [];
    async function storeDraft() {
      if (!ready) return;
      const snapshot = {format:format.value,files:[...imageFiles],items:items.map(item => ({
        title:item.name.value,checked:item.check.checked,raw:item.raw,
        photoIndex:item.photoIndex,catalog:item.catalog(),
      }))};
      try {
        const db = await storage;
        const tx = db.transaction('draft','readwrite');
        tx.objectStore('draft').put(snapshot,'current');
        tx.onerror = () => { if (active()) status.textContent='无法保存本地导入草稿'; };
      } catch { if (active()) status.textContent='无法打开本地导入草稿'; }
    }
    function addPhoto(file) {
      imageFiles.push(file);
      const url = URL.createObjectURL(file);
      urls.push(url);
      const option = element('option',file.name);
      option.value = url;
      photos.append(option);
      left.hidden = false;
      showPhoto(url);
      return urls.length-1;
    }
    let busy = false;
    const summary = element('small');
    const submit = button('添加选中的书', () => {
      const selected = items.filter(item => item.check.checked && item.name.value.trim());
      if (busy || !selected.length || !format.value) return;
      if (change(() => {
        for (const item of selected) {
          const id = crypto.randomUUID();
          const book = {id,title:item.name.value.trim(),author:'',format:format.value,state:'想读',
            addedOn:todayStr(),cover:'',edition:'',isbn:'',douban:''};
          const catalog = item.catalog();
          collection.set(id,catalog ? libraryReading.merge(book,{...catalog,catalogSource:'douban'}) : book);
        }
      })) {
        for (const item of selected) { items.splice(items.indexOf(item),1); item.row.remove(); }
        storeDraft();
        if (!items.length) detail.close();
        else counts();
      }
    });
    function counts() {
      const n = items.filter(item => item.check.checked && item.name.value.trim()).length;
      summary.textContent = items.length ? '已选 ' + n + ' / ' + items.length : '';
      submit.textContent = n ? '添加选中的 '+n+' 本书' : '添加选中的书';
      submit.disabled = busy || !n || !format.value;
      storeDraft();
    }
    function addRow(title,cover,raw,candidate = null,saved = {}) {
      const row = element('div','','lib-batch-row');
      const check = element('input');
      check.type = 'checkbox';
      check.setAttribute('aria-label','选择此书');
      check.checked = !!title && (!candidate || candidate.supported) && !Array.from(collection.values()).some(book => book.title === title);
      const name = element('input');
      name.setAttribute('aria-label','候选书名');
      name.placeholder = '填写书名';
      name.value = title;
      if (cover) {
        const img = element('img');
        img.alt = '书脊局部';
        img.src = cover;
        row.append(img);
      }
      const fields = element('div');
      fields.append(name);
      let catalog = saved.catalog || null;
      let search;
      if (window.gravilogDouban) {
        const box = element('div','','lib-catalog');
        fields.append(box);
        search = catalogPicker(name,box,book => {catalog=book;counts();},catalog);
      }
      const confirmed = {author: () => '', edition: () => ''};
      if (candidate) {
        const evidence = element('details');
        evidence.append(element('summary',candidate.supported ? '核对作者、版本与原文' : '书名待核对 · 查看原文'));
        for (const [key,label] of (search ? [] : [['author','作者'],['edition','版本或分卷']])) {
          const line = element('div','','lib-field-review');
          const input = element('input');
          input.value = candidate[key] || '';
          input.placeholder = label;
          input.setAttribute('aria-label',label + '候选');
          const approval = element('label');
          const toggle = element('input');
          toggle.type = 'checkbox';
          approval.append(toggle,document.createTextNode('采用' + label));
          line.append(input,approval);
          evidence.append(line);
          confirmed[key] = () => toggle.checked ? input.value.trim() : '';
        }
        evidence.append(element('small','全图识别结果'),element('p',raw || '未读到文字'));
        fields.append(evidence);
      }
      row.prepend(check);
      row.append(fields);
      rows.append(row);
      if (saved.checked !== undefined) check.checked = saved.checked;
      if (saved.photoIndex >= 0) row.addEventListener('focusin', () => showPhoto(urls[saved.photoIndex]));
      items.push({row,check,name,cover,raw,photoIndex:saved.photoIndex,...confirmed,search,catalog:()=>catalog});
      check.onchange = counts;
      name.oninput = () => { check.checked = !!name.value.trim(); counts(); };
      counts();
      return name;
    }
    async function process(files) {
      if (busy || !files.length) return;
      busy = picker.disabled = true;
      counts();
      let failed = 0;
      for (const [index,file] of files.entries()) {
        if (!active()) return;
        status.textContent = '正在本机识别完整原图 · ' + (index+1) + '/' + files.length + ' · ' + file.name;
        let photo;
        try {
          if (file.name.toLowerCase().endsWith('.json')) {
            const batch = JSON.parse(await file.text());
            if (batch.format !== 'gravilog-bookshelf-1' || !Array.isArray(batch.books)) throw Error('书单格式无效');
            if (!active()) return;
            for (const book of batch.books) {
              if (typeof book.title !== 'string' || !book.title.trim()) continue;
              const cover = typeof book.cover === 'string' && /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(book.cover) ? book.cover : '';
              addRow(book.title,cover,'');
            }
            continue;
          }
          photo = addPhoto(file);
          storeDraft();
          const bytes = new Uint8Array(await file.arrayBuffer());
          const candidates = await window.gravilogBookOCR.shelf(bytes);
          if (!active()) return;
          rows.append(element('strong',file.name));
          for (const candidate of candidates) {
            addRow(candidate.title,'',candidate.text,candidate,{photoIndex:photo});
          }
        } catch { failed++; }
      }
      if (!active()) return;
      busy = picker.disabled = false;
      picker.value = '';
      status.textContent = (failed ? failed+' 张识别失败，可重新选择。' : '') +
        (items.length ? '请对照书脊核对书名和分卷。' : '没有找到清晰的书脊，可换一张照片或手动补录。');
      counts();
    }
    picker.onchange = () => process(Array.from(picker.files));
    detail.ondragover = e => e.preventDefault();
    detail.ondrop = e => {e.preventDefault();process(Array.from(e.dataTransfer.files));};
    detail.onpaste = e => {if(e.clipboardData.files.length){e.preventDefault();process(Array.from(e.clipboardData.files));}};
    const controls = element('div','','lib-row');
    controls.append(button('全选',()=>{items.forEach(i=>i.check.checked=!!i.name.value.trim());counts();}),
      button('清空选择',()=>{items.forEach(i=>i.check.checked=false);counts();}),summary);
    const match = button('匹配待处理书目', async () => {
      if (busy || !ready) return;
      busy = picker.disabled = true;
      counts();
      for (const item of [...items]) {
        if (!active()) return;
        if (!item.search || item.catalog() || !item.name.value.trim()) continue;
        status.textContent = '正在匹配豆瓣 · ' + item.name.value;
        if (await item.search() === 'limited') {
          status.textContent = '豆瓣已限流，草稿已保存，稍后可继续匹配。';
          busy = picker.disabled = false;
          counts();
          return;
        }
      }
      if (!active()) return;
      busy = picker.disabled = false;
      status.textContent = '请核对豆瓣版本，未匹配的书目会保留在草稿里。';
      counts();
    });
    picker.disabled = true;
    storage.then(db => {
      const request = db.transaction('draft').objectStore('draft').get('current');
      request.onsuccess = () => {
        if (!active()) return;
        const draft = request.result;
        if (draft) {
          format.value = draft.format;
          draft.files.forEach(addPhoto);
          draft.items.forEach(item => addRow(item.title,'',item.raw,null,item));
        }
        ready = true;
        picker.disabled = false;
        counts();
      };
    }).catch(() => { ready = true; picker.disabled = false; status.textContent='本地草稿不可用'; });
    format.onchange = counts;
    right.append(format,picker,status,match,controls,rows,button('补一本',()=>addRow('','','').focus()),submit);
    body.append(review);
    counts();
  }
  byId('libraryBatch').onclick = () => batchImport();
  byId('libraryAdd').onclick = () => {
    if (canEditBooks()) return edit();
    if (!canLeaveReadingMode()) return;
    confirmAction('当前为仅阅览模式', '切换到编辑模式后，可以添加书籍。', '切换并添加', '取消', () => {
      if (!shelf.open) return;
      if (canLeaveReadingMode()) byId('phoneReadingMode').click();
      if (canEditBooks()) edit();
    });
  };
  if (android) {
    document.addEventListener('gravilog:tasks', () => {
      if (!shelf.open) return;
      const editable = canEditBooks();
      if (byId('libraryImportEpub').disabled !== !editable ||
          byId('libraryAdd').disabled !== !(editable || canLeaveReadingMode())) draw();
    });
  }
  byId('libraryImportEpub').onclick = () => edit(null,[],true);
  byId('bookClose').onclick = () => detail.close();
  shelf.onpaste = e => {
    if (canEditBooks() && e.clipboardData.files.length) { e.preventDefault(); edit(null,Array.from(e.clipboardData.files)); }
  };
  return {load,metadata,calendar,pick:openShelf,hasBooks:() => collection.size > 0};
})();
