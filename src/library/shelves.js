// Measure a group once. All the dimensions below are CSS pixels, including the
// metal rails between adjacent bays. A filter only ever plans for its own results.
const libraryShelves = (() => {
  const rail = 2;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  function plan(count, width, mode, { availableHeight = Infinity, touch = false, columns, panel, perBay } = {}) {
    if (!count) return { width: 0, columns: 0, rows: 0, panel: 0, height: 0, bayWidth: 0 };
    const mixed = mode === 'mixed';
    const target = perBay ?? (touch ? 5.5 : count <= 18 ? 6 : count <= 54 ? 6.5 : mixed ? 7.8 : 8.6);
    const capacity = Math.ceil(count / target);
    const across = Math.max(1, Math.floor(width / (touch ? 144 : count <= 18 ? 202 : 124)));
    columns ??= Math.min(across, capacity, Math.max(2, Math.round(Math.sqrt(capacity * 1.1))));
    columns = clamp(columns, 1, count);
    panel ??= rail;
    const rows = Math.ceil(count / (columns * target));
    const maxWidth =
      !mixed && count <= 6
        ? count * 42 + 44
        : count <= 2
          ? count * 165 + 48
          : columns * (count <= 18 ? 364 : count <= 54 ? 264 : 184);
    const outerWidth = Math.min(width, maxWidth);
    const bayWidth = Math.floor((outerWidth - (columns + 1) * panel) / columns);
    const byWidth =
      !mixed && count <= 6
        ? 210
        : count <= 2
          ? ((bayWidth - 24) * 1.5) / count
          : bayWidth * (count <= 18 ? 0.72 : 0.98);
    const byHeight = (availableHeight - panel) / rows - panel;
    const height = Math.floor(
      clamp(Math.min(byWidth, byHeight), touch ? 132 : 110, count <= 18 ? 236 : count <= 54 ? 184 : 152),
    );
    return { width: outerWidth, columns, rows, panel, height, bayWidth };
  }

  // On the inner display, budget whole rows and group headings. Keep the
  // same order as the browser, with contiguous [start, end) ranges per page.
  function pages(groups, width, availableHeight) {
    const panel = rail, perBay = 5, minRow = 132 + panel;
    const across = Math.max(1, Math.floor(width / 148));
    const result = [];
    let start = 0;
    for (const [label, books] of groups) {
      const overhead = panel + (label ? 36 : 0);
      const rows = Math.max(1, Math.floor((availableHeight - overhead) / minRow));
      const capacity = rows * across * perBay;
      // Balance the last page so a single extra book does not get a whole screen.
      const size = Math.ceil(books.length / Math.ceil(books.length / capacity));
      for (let offset = 0; offset < books.length; offset += size) {
        const count = Math.min(size, books.length - offset);
        const columns = Math.min(across, Math.ceil(count / perBay));
        const needed = Math.ceil(count / (columns * perBay));
        let page = result.at(-1);
        if (!page || page.remaining < overhead + needed * minRow) {
          page = { start, end: start, remaining: availableHeight, sections: [] };
          result.push(page);
        }
        page.sections.push({ label, start, end: start + count, columns, rows: needed, panel, perBay });
        page.remaining -= overhead + needed * minRow;
        start += count;
        page.end = start;
      }
    }
    for (const page of result) {
      const rows = page.sections.reduce((n, section) => n + section.rows, 0);
      const extra = Math.max(0, Math.floor(page.remaining / rows));
      for (const section of page.sections) section.availableHeight = section.rows * (minRow + extra) + panel;
    }
    return result;
  }

  function faces(books, count) {
    if (!count) return new Set();
    // Give the active book priority, then original jackets, keeping the shelf in sort order.
    const indices = books.map((book, i) => ({
      i,
      rank:
        (book.state === '在读' ? 4 : 0) +
        (book.cover && !book.designCover ? 2 : 0) +
        Math.abs(i - (books.length - 1) / 2) / books.length,
    }));
    return new Set(
      indices
        .sort((a, b) => b.rank - a.rank)
        .slice(0, count)
        .map(({ i }) => i),
    );
  }

  function layout(books, shelfWidth, mode, options) {
    if (!books.length) return [];
    const { columns, rows, height, bayWidth } = plan(books.length, shelfWidth, mode, options);
    const mixed = mode === 'mixed';
    const bays = columns * rows;
    const sculptureBay = options?.sculpture && mixed && rows >= 2 && bays >= 6 ? columns + Math.floor(columns / 2) : -1;
    const dense = books.length > 54;
    const edge = Math.max(3, Math.floor(bayWidth * (dense ? 0.022 : 0.04)));
    const innerWidth = bayWidth - edge * 2;
    const active = books.findIndex((book) => book.state === '在读');
    const activeBay = Math.floor((active * bays) / books.length);
    const result = [];
    // Spread the three enamel forms out vertically, leaving the sculpture,
    // stacks and current read alone. Allocate fewer books to these bays.
    const accents = new Map();
    if (options?.sculpture && mixed && columns > 1 && bays >= 4) {
      accents.set(columns - 1, 'disc');
      if (rows >= 3) accents.set(Math.floor(rows / 2) * columns, 'wedge');
      if (rows >= 4) accents.set(bays - Math.ceil(columns / 2), 'block');
    }
    // A displayed jacket occupies several bindings' worth of space. Balance the
    // free space across *all* bays so even the final shelf has books in every bay.
    const weights = Array.from({ length: bays }, (_, i) => {
      // Share the bay with upright books, leaving space around the plinth.
      if (i === sculptureBay) {
        const reserved = Math.floor(Math.min(innerWidth, height) * 0.46);
        return { reserved, weight: (innerWidth - reserved) / innerWidth, jacket: false, stack: false };
      }
      if (accents.has(i) && i !== activeBay) {
        return { accent: accents.get(i), weight: .76, jacket: false, stack: false };
      }
      const jacket = mixed && (!dense || i === activeBay || (i * 5 + 6) % 11 === 0);
      const stack = dense && !jacket && (i * 11 + 7) % 17 < 2;
      return { jacket, stack, weight: dense && jacket ? 0.58 : stack ? 0.81 : 1 };
    });
    let remaining = weights.reduce((sum, bay) => sum + bay.weight, 0);
    let start = 0;
    for (const [index, bay] of weights.entries()) {
      const left = books.length - start;
      const size = clamp(Math.round((left * bay.weight) / remaining), 1, left - (bays - index - 1));
      remaining -= bay.weight;
      const group = books.slice(start, start + size);
      const current = active >= start && active < start + size;
      start += size;
      const reserved = bay.reserved || 0;
      // A narrow bay always gives priority to readable spines.
      const spare = innerWidth - size * (options?.touch ? 19 : dense ? 12 : 18);
      const ornament = bay.accent && !current ? Math.floor(Math.min(40, height * .26, innerWidth * .23, spare - 2)) : 0;
      const bookend = ornament >= 20 ? { shape: bay.accent, size: ornament } : null;
      const room = innerWidth - reserved - (bookend ? ornament + 2 : 0);
      const seed = libraryArtwork.bookSeed(group[0].title);
      const seeds = group.map((book) => libraryArtwork.bookSeed(book.title));
      const stack = bay.stack && !current;
      const showCover = mixed && (bay.jacket || current);
      const count = !showCover
        ? 0
        : books.length <= 2
          ? size
          : !dense && size >= 4 && room >= height * 0.98 + (size - 2) * 21
            ? 2
            : 1;
      const front = faces(group, count);
      const minSpine = Math.min(dense ? 12 : 22, (room * (count ? 0.64 : 0.8)) / Math.max(1, size - count));
      const coverWidth = count ? Math.min(((height - 10) * 2) / 3, (room - minSpine * (size - count)) / count - 3) : 0;
      const free = room - (coverWidth + 3) * count;
      const lean =
        !reserved && !bookend && !count && !stack && size > 2 && seed % 5 < 2
          ? Math.max(0, Math.min(free - size * minSpine, height * (0.12 + (seed % 9) * 0.012)))
          : 0;
      const leaning = seed % 2 ? size - 1 : 0;
      // Vary thickness without allowing rounding errors to push the last spine through a panel.
      const thickness = seeds.map((value, i) => (front.has(i) ? 0 : 8 + (value % 41)));
      const total = thickness.reduce((a, b) => a + b, 0);
      const roomForSpines = stack ? height * 0.85 : free - lean;
      const base = Math.min(options?.touch ? 18 : dense ? 10 : 16, roomForSpines / Math.max(size - count, 1));
      const scale = Math.min(((dense ? 23 : 40) - base) / 28, (roomForSpines - base * (size - count)) / (total || 1));
      let sculpture;
      let x = 0;
      const items = group.map((book, i) => {
        if (reserved && i === Math.floor(size / 2)) {
          sculpture = { center: x + reserved / 2, width: reserved };
          x += reserved;
        }
        const seed = seeds[i];
        const cover = front.has(i);
        const width = cover ? coverWidth + 3 : Math.floor((base + thickness[i] * scale) * 10) / 10;
        const length = stack
          ? bayWidth * (0.77 + ((seed >>> 7) % 19) / 100)
          : cover
            ? coverWidth * 1.5
            : height * (0.79 + ((seed >>> 8) % 18) / 100);
        const gap = i === leaning ? lean : 0;
        const tilt = gap ? ((Math.asin(gap / length) * 180) / Math.PI) * (i ? 1 : -1) : 0;
        if (!i) x += gap;
        const center = x + width / 2;
        x += width + (i ? gap : 0);
        return { book, seed, width, height: Math.floor(length), tilt, center, cover, stack };
      });
      const extra = bookend ? ornament + 2 : 0;
      const inset = stack ? edge : Math.max(edge, Math.floor((bayWidth - x - extra) / 2));
      const onLeft = bookend?.shape === 'wedge';
      if (bookend) bookend.left = onLeft ? inset : x + inset + 2;
      for (const item of items) item.center += inset + (onLeft ? extra : 0);
      if (sculpture) sculpture.center += inset;
      result.push({ items, edge: inset, height, stack, sculpture, bookend });
    }
    return result;
  }
  return { plan, layout, pages };
})();
