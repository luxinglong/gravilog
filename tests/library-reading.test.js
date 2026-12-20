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
  const { createHash } = require('node:crypto');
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
  const expected = [
    'c5441d6c8b1da657d9aa982a54a881552e72253356d2b9833d8fda62e12596bd',
    '093e4f221106375feff8908f050282231e2bb13ba25dbaf087c56fd135be2d1b',
    'fa8463d7596c6e0589ff9f9414b55aad34174840c3ec959963127883e9344d7e',
    '28884a50e26d2bbf3d5aeb0ba398f19eaf14a1594fa2b54a27ef09588616b17b',
    'dfbdeaa67971588fc5db57d3cd91cf23c7ec7e9db0646f8bba4e016c856b89cc',
    '547244c9375d660e320503147b43e4acf6e1b61d1655246e763d951496df18d4',
    '433e7e01ed1ee7fc4b124ef766ac4acfd59dac25da2fcc40cbbac43a71384102',
    '41decb79ecd55dc826a7b49a6ca7ed3ea759181f88e7edd60de83171e6266e28',
    'bcfebf5e7c0da05ac1c17ae67ba7678175fde57c2d7b42859ded173e563a43d0',
    '9374faf2febb04bda14028a0e5cf3ffafd8a3d86f51bb9191d47f1fdfc23349b',
    '1937f4fba047ad4a67916f827125f142c09be9440ea12f9f75b9249e215cd6f7',
    'a7fde7786924cc69eb2ebf78c9367d6ba224a4a528ade94f206d4a2be0b064d7',
  ];
  for (const [id, title] of titles.entries()) {
    const svg = art.cover({ title, author: '示例作者', id: 'uuid' });
    const drawing = svg.match(/<svg[^>]*>(.*)<\/svg>/s)[1];
    expect(createHash('sha256').update(drawing).digest('hex')).toBe(expected[id]);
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
