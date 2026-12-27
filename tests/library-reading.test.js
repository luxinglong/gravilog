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
  { libraryArtwork: art },
);

test('mixed shelves keep the current read and available cover photos face out without changing order', () => {
  const books = Array.from({ length: 12 }, (_, id) => ({ id, title: '书' + id }));
  books[3].state = '在读';
  books[5].cover = 'photo';
  const rows = shelves.layout(books, 1040, 'mixed');
  expect(rows).toEqual(shelves.layout(books, 1040, 'mixed'));
  const items = rows.flatMap(row => row.items);
  expect(items.map(item => item.book.id)).toEqual(books.map(book => book.id));
  expect(items[3].cover).toBe(true);
  expect(items[5].cover).toBe(true);
  expect(items.some(item => !item.cover)).toBe(true);
});

test('shelf layout fits each group at mobile and desktop widths without dropping or repeating books', () => {
  const books = Array.from({ length: 51 }, (_, id) => ({ id, title: '第' + id + '卷' }));
  for (const width of [256, 288, 351, 480, 500, 720, 910, 1040]) {
    for (const mode of ['mixed', 'spines']) {
      const rows = shelves.layout(books, width, mode);
      expect(rows.flatMap(row => row.items.map(item => item.book.id))).toEqual(books.map(book => book.id));
      for (const { items, edge } of rows) {
        expect(items.reduce((total, item) => total + item.width, edge * 2)).toBeLessThanOrEqual(width);
        expect(items.some(item => item.cover)).toBe(mode === 'mixed');
        expect(items.some(item => !item.cover)).toBe(true);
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
        expect(bays.flatMap(bay => bay.items.map(item => item.book.id))).toEqual(books.map(book => book.id));
        for (const { items, edge } of bays) {
          expect(items.length).toBeGreaterThan(0);
          expect(items.reduce((total, item) => total + item.width, edge * 2)).toBeLessThanOrEqual((width - 21) / 2);
        }
      }
    }
  }
});
