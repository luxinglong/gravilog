const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(name, variable) {
  const source = fs.readFileSync(path.join(__dirname, '../src/library', name + '.js'), 'utf8');
  return vm.runInNewContext(source + '\n' + variable);
}
const reading = load('reading-state', 'libraryReading');
const art = load('artwork', 'libraryArtwork');
const shelf = (...states) => new Map(states.map((state, id) => [id, { id, title: '书' + id, state }]));

test('only the active book can finish, and finishing frees the slot for new books and rereads', () => {
  const books = shelf('想读', '在读', '已读');
  expect(reading.allowed(books, 0, '在读')).toBe(false);
  expect(reading.allowed(books, 2, '在读')).toBe(false);
  expect(reading.allowed(books, undefined, '在读')).toBe(false);
  expect(reading.allowed(books, 1, '想读')).toBe(false);
  expect(reading.allowed(books, 1, '在读')).toBe(true);
  expect(reading.allowed(books, 1, '已读')).toBe(true);
  books.get(1).state = '已读';
  expect(reading.allowed(books, 0, '在读')).toBe(true);
  expect(reading.allowed(books, 2, '在读')).toBe(true);
  expect(reading.allowed(books, undefined, '在读')).toBe(true);
  expect(reading.allowed(books, 0, '暂停')).toBe(false);
});

test('batch deletion and single deletion cannot free the reading slot', () => {
  const books = shelf('已读', '在读', '想读');
  expect(reading.canRemove(books, new Set([1]))).toBe(false);
  expect(reading.canRemove(books, new Set([0, 1, 2]))).toBe(false);
  expect(reading.canRemove(books, new Set([0, 2]))).toBe(true);
});

test('multiple active books from a legacy file or sync conflict require an explicit current choice', () => {
  const books = shelf('在读', '已读', '在读', '想读', '在读');
  books.get(0).cover = 'keep';
  expect(reading.allowed(books, 3, '在读')).toBe(false);
  expect(reading.allowed(books, 0, '已读')).toBe(false);
  expect(reading.resolve(books, books.get(3))).toBe(false);
  expect(reading.resolve(books, { ...books.get(0) })).toBe(false);
  expect(reading.active(books)).toHaveLength(3);
  expect(reading.resolve(books, books.get(2))).toBe(true);
  expect([...books.values()].map((b) => b.state)).toEqual(['想读', '已读', '在读', '想读', '想读']);
  expect(books.get(0).cover).toBe('keep');
});

test('catalogue refresh cannot reset a design choice or change active state or identity', () => {
  const book = { id: 'a', title: '旧名', state: '在读', designCover: true, format: '纸书' };
  const update = reading.merge(book, { id: 'b', title: '新名', state: '想读', designCover: false, cover: 'new' });
  expect(update).toEqual({ ...book, title: '新名', cover: 'new' });
  expect(book.title).toBe('旧名');
});

test('all twelve jackets from the approved preview are reused by book title, independent of record id', () => {
  const preview = fs.readFileSync(path.join(__dirname, '../docs/reading-focus.html'), 'utf8');
  const draw = vm.runInNewContext(
    preview.slice(preview.indexOf('const esc ='), preview.indexOf('// Preview data')) + '\ncover',
  );
  const titles = [
    '悉达多',
    '摄影师手册',
    '先写再说',
    '研究是一门艺术',
    '一个乐手的自我修养',
    '演员的自我修养',
    '置身事内',
    'The Making of the Atomic Bomb',
    '观看之道',
    '局外人',
    '写作这回事',
    '看不见的城市',
  ];
  for (const [id, title] of titles.entries()) {
    const author = '示例作者';
    const expected = draw({ id, title, author })
      .match(/<svg[^>]*>(.*)<\/svg>/s)[1]
      .replaceAll('--serif', '--lib-serif');
    expect(art.cover({ title, author, id: 'uuid' })).toContain('>' + expected + '</svg>');
  }
});

test('generated covers are stable, escape arbitrary titles and authors, and need no external images', () => {
  const title = '<img>&',
    author = '<script>';
  const svg = art.cover({ title, author });
  expect(svg).toContain('&lt;img&gt;&amp;');
  expect(svg).toContain('&lt;script&gt;');
  expect(svg).not.toMatch(/<img|<script|http:/);
  expect(svg).toBe(art.cover({ id: 'other', title, author }));
});

const shelves = vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, '../src/library/shelves.js'), 'utf8') + '\nlibraryShelves',
  { libraryArtwork: art, libraryReading: reading },
);

test('mixed shelves keep the current read and available cover photos face out without changing order', () => {
  const books = Array.from({ length: 12 }, (_, id) => ({ id, title: '书' + id }));
  books[3].state = '在读';
  books[5].cover = 'photo';
  const rows = shelves.layout(books, 1040, 'mixed');
  expect(rows).toEqual(shelves.layout(books, 1040, 'mixed'));
  const items = rows.flatMap((row) => row.items);
  expect(items.map((item) => item.book.id)).toEqual(books.map((book) => book.id));
  expect(items[3].cover).toBe(true);
  expect(items[5].cover).toBe(true);
  expect(items.some((item) => !item.cover)).toBe(true);
});

test('shelf layout fits each group at mobile and desktop widths without dropping or repeating books', () => {
  const books = Array.from({ length: 51 }, (_, id) => ({ id, title: '第' + id + '卷' }));
  for (const width of [256, 288, 351, 480, 500, 720, 910, 1040]) {
    for (const mode of ['mixed', 'spines']) {
      const rows = shelves.layout(books, width, mode);
      expect(rows.flatMap((row) => row.items.map((item) => item.book.id))).toEqual(books.map((book) => book.id));
      for (const { items, edge } of rows) {
        expect(items.reduce((total, item) => total + item.width, edge * 2)).toBeLessThanOrEqual(width);
        expect(items.some((item) => item.cover)).toBe(mode === 'mixed');
        expect(items.some((item) => !item.cover)).toBe(true);
      }
    }
  }
});

test('wide cabinets reserve both side panels and the divider without stranding an empty bay', () => {
  for (const width of [760, 990, 1040]) {
    for (const count of [13, 24, 35, 51]) {
      const books = Array.from({ length: count }, (_, id) => ({ id, title: '书' + id }));
      for (const mode of ['mixed', 'spines']) {
        const bays = shelves.layout(books, width, mode, { columns: 2, panel: 7 });
        expect(bays.length % 2).toBe(0);
        expect(bays.flatMap((bay) => bay.items.map((item) => item.book.id))).toEqual(books.map((book) => book.id));
        for (const { items, edge } of bays) {
          expect(items.length).toBeGreaterThan(0);
          expect(items.reduce((total, item) => total + item.width, edge * 2)).toBeLessThanOrEqual((width - 21) / 2);
        }
      }
    }
  }
});

test('the cabinet scales down to the filtered result and has no filler bays', () => {
  const books = Array.from({ length: 184 }, (_, id) => ({ id, title: '第' + id + '本' }));
  books[40].state = '在读';
  const space = { availableHeight: 718 };
  expect(shelves.plan(books.length, 670, 'mixed', space)).toMatchObject({ columns: 5, rows: 6 });
  const bays = shelves.layout(books, 670, 'mixed', space);
  expect(bays).toHaveLength(30);
  expect(bays.some((bay) => bay.stack)).toBe(true);
  expect(bays.flatMap((bay) => bay.items).find((item) => item.book === books[40]).cover).toBe(true);
  const one = shelves.plan(1, 670, 'mixed', space);
  expect(one).toMatchObject({ columns: 1, rows: 1 });
  expect(one.width).toBeLessThan(300);
  expect(shelves.plan(0, 670, 'mixed', space)).toMatchObject({ columns: 0, rows: 0 });
  expect(shelves.layout([], 670, 'mixed', space)).toEqual([]);
});

test('the two figures face opposite pairs of books without changing their order', () => {
  const books = Array.from({ length: 184 }, (_, id) => ({ id, title: '第' + id + '册', pageCount:id % 2 ? 100 : 720 }));
  books[60].state = '在读';
  for (const [width, touch, position] of [
    [670, false, 7], [351, true, 3], [291, true, 3], [256, true, 1],
  ]) {
    const options = { touch, sculpture: true };
    const plan = shelves.plan(books.length, width, 'mixed', options);
    const bays = shelves.layout(books, width, 'mixed', options);
    expect(bays).toHaveLength(plan.rows * plan.columns);
    expect(bays[position].sculpture.kind).toBe('david');
    const displays = bays.filter(bay => bay.sculpture);
    expect(displays.map(b => b.sculpture.kind).sort()).toEqual(['damo', 'david']);
    for (const {sculpture, items, bookend} of displays) {
      expect(items).toHaveLength(2);
      expect(bookend).toBeFalsy();
      expect(items[0].center + items[0].width / 2).toBeCloseTo(items[1].center - items[1].width / 2);
      expect(sculpture.center - sculpture.width / 2).toBeGreaterThanOrEqual(-0.01);
      expect(sculpture.center + sculpture.width / 2).toBeLessThanOrEqual(plan.bayWidth + 0.01);
      const height = sculpture.width * (sculpture.kind === 'david' ? 700 / 448 : 669 / 400);
      expect(height).toBeLessThanOrEqual(plan.height + 0.01);
      for (const item of items) {
        expect(item.stack).toBe(false);
        expect(item.tilt).toBe(0);
        const gap = (item.center - sculpture.center) * (sculpture.kind === 'david' ? 1 : -1);
        expect(gap).toBeGreaterThanOrEqual((item.width + sculpture.width) / 2 - 0.01);
      }
    }
    const items = bays.flatMap(bay => bay.items);
    expect(items.map(item => item.book.id)).toEqual(books.map(book => book.id));
    expect(items[60].cover).toBe(true);
    expect(shelves.layout(books.slice(0, 2), width, 'mixed', options).some(b => b.sculpture)).toBe(false);
    expect(shelves.layout(books, width, 'spines', options).some(b => b.sculpture)).toBe(false);
  }
});

test('the unfolded display keeps its three columns and uses the same pages as an undecorated shelf', () => {
  const books = Array.from({length:96}, (_,id) => ({id,title:'卷' + id}));
  const pages = shelves.pages(new Map([[null,books]]),373,672);
  expect(pages.map(page => page.end)).toEqual([48,96]);
  for (const {sections:[section]} of pages) {
    expect(section).toMatchObject({columns:3, rows:5, side:121});
    const subset = books.slice(section.start,section.end);
    const opts = {...section,touch:true};
    const layout = sculpture => shelves.layout(subset,373,'mixed',{...opts,sculpture});
    const bays = layout(true);
    expect(bays[4].sculpture.kind).toBe('david');
    expect(bays[11].sculpture.kind).toBe('damo');
    expect(bays[4].items).toHaveLength(2);
    expect(bays[11].items).toHaveLength(2);
    const order = rows => rows.flatMap(bay => bay.items.map(item => item.book.id));
    expect(order(bays)).toEqual(order(layout(false)));
    const active = bays[4].items[0].book;
    active.state = '在读';
    expect(layout(true).flatMap(b => b.items).find(i => i.book === active).cover).toBe(true);
  }
});

test('tilted and stacked volumes stay inside their bays at changing collection sizes', () => {
  const library = Array.from({ length: 540 }, (_, id) => ({ id, title: '藏书 ' + id }));
  for (const [width, touch] of [
    [256, true],
    [351, true],
    [506, false],
    [670, false],
    [1050, false],
  ]) {
    for (const count of [1, 2, 3, 7, 18, 19, 54, 55, 184, 185, 540]) {
      const books = library.slice(0, count);
      const options = { touch, availableHeight: 650, sculpture: true };
      for (const mode of ['mixed', 'spines']) {
        const { columns, rows, bayWidth, height } = shelves.plan(count, width, mode, options);
        const bays = shelves.layout(books, width, mode, options);
        expect(bays).toHaveLength(rows * columns);
        expect(bays.flatMap((bay) => bay.items.map((item) => item.book.id))).toEqual(books.map((book) => book.id));
        expect(bays.every((bay) => bay.items.length > 0)).toBe(true);
        expect(
          bays.every(({ stack, items }) => {
            if (stack) {
              return (
                items.reduce((total, item) => total + item.width, 0) <= height &&
                items.every((item) => item.height <= bayWidth && !item.cover)
              );
            }
            return items.every((item) => {
              const displacement = item.height * Math.sin((item.tilt * Math.PI) / 180);
              return (
                item.center - item.width / 2 + Math.min(displacement, 0) >= -0.01 &&
                item.center + item.width / 2 + Math.max(displacement, 0) <= bayWidth + 0.01 &&
                item.height <= height &&
                item.width > 0
              );
            });
          }),
        ).toBe(true);
      }
    }
  }
});

test('expanded shelves keep whole rows and group headings on screen without duplicating a book', () => {
  for (const [width, available] of [[308, 490], [411, 744], [491, 260], [491, 790], [535, 738], [950, 900]]) {
    for (const sizes of [[184], [1], [4, 8, 109, 61, 2]]) {
      const groups = new Map(sizes.map((n, i) => [sizes.length > 1 ? '组' + i : null, Array(n)]));
      const pages = shelves.pages(groups, width, available);
      let index = 0;
      for (const page of pages) {
        expect(page.start).toBe(index);
        let used = 0;
        for (const section of page.sections) {
          const {label, start, end, rows, columns} = section;
          expect(start).toBe(index);
          expect(end).toBeGreaterThan(start);
          const plan = shelves.plan(end - start, width, 'mixed', { ...section, touch: true });
          expect(plan).toMatchObject({ rows, columns, panel: 2 });
          expect(plan.columns).toBe(Math.min(3, end - start));
          expect(plan.height).toBe(plan.bayWidth);
          expect(plan.width).toBe(plan.columns * plan.height + (plan.columns + 1) * plan.panel);
          expect(plan.height).toBeGreaterThan(0);
          expect(plan.width).toBeLessThanOrEqual(width);
          used += (label ? 36 : 0) + (plan.height + plan.panel) * rows + plan.panel;
          index = end;
        }
        expect(used).toBeLessThanOrEqual(available);
        expect(page.end).toBe(index);
      }
      expect(index).toBe(sizes.reduce((a,b)=>a+b,0));
    }
  }
});

test('steel shelves reserve the bookend footprint and keep the active book facing out', () => {
  for (const [count,width,touch] of [[184,650,false], [62,491,true], [46,491,true], [27,308,true]]) {
    const books = Array.from({ length: count }, (_, i) => ({ title: '摄影手册 ' + i, state: i === 7 ? '在读' : '想读' }));
    const section = touch ? shelves.pages(new Map([[null,books]]),width,790)[0].sections[0] : {};
    const options = { ...section, sculpture:true, touch, availableHeight:790 };
    const { bayWidth } = shelves.plan(count,width,'mixed',options);
    const bays = shelves.layout(books,width,'mixed',options);
    const ends = bays.filter(bay=>bay.bookend);
    expect(ends.length).toBeGreaterThan(0);
    expect(ends.length).toBeLessThanOrEqual(3);
    expect(bays.flatMap(bay=>bay.items)[7].cover).toBe(true);
    for (const {items,bookend,sculpture,stack} of ends) {
      expect(sculpture).toBeFalsy();
      expect(stack).toBe(false);
      const {left,size} = bookend;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left+size).toBeLessThanOrEqual(bayWidth);
      for (const item of items) {
        expect(item.center + item.width / 2 < left || item.center - item.width / 2 > left + size).toBe(true);
      }
    }
  }
});


test('page counts are optional, tolerate pasted units and survive incomplete catalogue updates', () => {
  const original = { id: 'a', pageCount: '168', state: '想读' };
  expect(reading.pageCount({ pages: '１，０２４ 页' })).toBe(1024);
  expect(reading.pageCount({ pageCount: 512 })).toBe(512);
  for (const pageCount of [undefined, '', '0', '-25', '17.3', '12-88', '2026-01', '2册', 'NaN']) {
    expect(reading.pageCount({ pageCount })).toBe(0);
    expect(reading.merge(original, { pageCount })).toEqual(original);
  }
  expect(reading.merge(original, { pageCount: '402 pages' })).toEqual({ ...original, pageCount: '402' });
});

test('thickness follows the page count and leaves spare room in a square bay', () => {
  const books = [96, 260, 580, null].map((pageCount, i) => ({ title: '册' + i, pageCount }));
  for (const width of [112, 138, 236]) {
    const [bay] = shelves.layout(books, width, 'spines', { columns: 1 });
    const [thin, mid, thick, fallback] = bay.items.map(item => item.width);
    expect(thin).toBeLessThan(mid);
    expect(mid).toBeLessThan(thick);
    expect(fallback).toBe(mid);
    expect(thick).toBeLessThan(width * 0.2);
    expect(bay.items.reduce((sum, i) => sum + i.width, 0)).toBeLessThan(bay.height * .65);
  }
  expect(books.at(-1).pageCount).toBeNull();
});

test('expanded pages use three square openings and fit the complete collection in order', () => {
  const books = Array.from({ length: 181 }, (_, id) => ({
    id, title: '第' + id + '册', pageCount: id % 3 ? 120 : 950, state: id === 26 ? '在读' : '想读',
  }));
  for (const [width, available] of [[264, 490], [374, 673], [419, 790], [458, 260], [512, 172]]) {
    const pages = shelves.pages(new Map([[null, books]]), width, available);
    const placed = [];
    for (const page of pages) {
      const [section] = page.sections;
      const { start, end, columns, rows, side } = section;
      expect(columns).toBe(3);
      expect((side + 2) * rows + 2).toBeLessThanOrEqual(available);
      const tiers = shelves.layout(books.slice(start, end), width, 'mixed', { ...section, touch: true, sculpture: true });
      expect(tiers).toHaveLength(rows * columns);
      for (const tier of tiers) {
        expect(tier.height).toBe(side);
        for (const item of tier.items) {
          expect(item.center - item.width / 2).toBeGreaterThanOrEqual(0);
          expect(item.center + item.width / 2).toBeLessThanOrEqual(side);
          expect(item.height).toBeLessThan(side);
          if (item.book.state === '在读') expect(item.cover).toBe(true);
          placed.push(item.book.id);
        }
      }
    }
    expect(placed).toEqual(books.map(book => book.id));
  }
});

test('desktop pages keep the same footprint even if the final page has a single book', () => {
  for (const [width, height, columns, rows] of [[360, 722, 3, 6], [648, 600, 5, 5], [638, 722, 5, 6], [900, 540, 7, 4]]) {
    const capacity = columns * rows * 8;
    const books = Array.from({ length: 2 * capacity + 1 }, (_, id) => ({
      id, title: '藏书' + id, pageCount: id % 2 ? 720 : 100, state: id === capacity ? '在读' : '想读',
    }));
    const pages = shelves.desktopPages(new Map([[null, books]]), width, height);
    expect(pages.map(page => page.end - page.start)).toEqual([capacity, capacity, 1]);
    const seen = [];
    for (const page of pages) {
      const section = page.sections[0];
      expect(section).toMatchObject({ columns, rows, side: pages[0].sections[0].side });
      const subset = books.slice(page.start, page.end);
      const plan = shelves.plan(subset.length, width, 'mixed', section);
      expect(plan.width).toBeLessThanOrEqual(width);
      expect(plan.panel + rows * (plan.height + plan.panel)).toBeLessThanOrEqual(height);
      const bays = shelves.layout(subset, width, 'mixed', { ...section, sculpture: true });
      expect(bays).toHaveLength(columns * rows);
      for (const item of bays.flatMap(bay => bay.items)) {
        seen.push(item.book.id);
        if (item.book.state === '在读') expect(item.cover).toBe(true);
        expect(item.width).toBeGreaterThanOrEqual(8);
      }
    }
    expect(seen).toEqual(books.map(book => book.id));
  }
});

test('desktop grouped shelves budget each heading and do not split or lose books on resize', () => {
  const groups = new Map([['A', Array(1)], ['B', Array(8)], ['C', Array(437)], ['D', Array(27)]]);
  for (const [width, height] of [[305, 320], [485, 535], [640, 710], [800, 580], [970, 900]]) {
    let cursor = 0;
    for (const page of shelves.desktopPages(groups, width, height)) {
      let used = 0;
      expect(page.start).toBe(cursor);
      for (const section of page.sections) {
        expect(section.start).toBe(cursor);
        expect(section.end).toBeGreaterThan(cursor);
        used += 36 + 2 + section.rows * (section.side + 2);
        cursor = section.end;
      }
      expect(page.end).toBe(cursor);
      expect(used).toBeLessThanOrEqual(height);
    }
    expect(cursor).toBe(473);
  }
});
