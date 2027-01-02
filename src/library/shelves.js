// Measure a group once. All the dimensions below are CSS pixels, including the
// metal rails between adjacent bays. A filter only ever plans for its own results.
const libraryShelves = (() => {
  const rail = 2;
  const androidColumns = 3;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  // Desktop: the viewport sets the maximum grid. A small collection can
  // use fewer, larger bays. Once full, keep that grid even on the last page.
  const desktopPitch = 116 + rail;
  const booksPerBay = 8;
  function desktopGrid(count, width, height) {
    const across = Math.max(1, Math.floor((width - rail) / desktopPitch));
    const down = Math.max(1, Math.floor((height - rail) / desktopPitch));
    const capacity = across * down * booksPerBay;
    const ratio = Number.isFinite(height) ? width / Math.max(1, height) : 1;
    const preferred = count <= 12
      ? (width < 390 ? 1 : Math.ceil(count / 4))
      : Math.ceil(Math.sqrt(count * ratio / 5));
    const columns = Math.min(count, across, Math.max(1, preferred, Math.ceil(count / (down * booksPerBay))));
    const rows = Math.min(down, Math.ceil(count / (columns * 5)));
    const side = Math.max(1, Math.min(240, Math.floor((width - rail) / columns) - rail,
      Math.floor((height - rail) / rows) - rail));
    return { columns, rows, side, capacity };
  }

  function desktopPages(groups, width, height) {
    const pages = [];
    let start = 0;
    for (const [label, books] of groups) {
      if (!books.length) continue;
      const heading = label ? 36 : 0;
      const { columns, rows, side, capacity } = desktopGrid(books.length, width, height - heading);
      const used = heading + rail + rows * (side + rail);
      for (let offset = 0; offset < books.length; offset += capacity) {
        let page = pages.at(-1);
        if (!page || page.remaining < used) {
          page = { start, end: start, remaining: height, sections: [] };
          pages.push(page);
        }
        const end = start + Math.min(books.length - offset, capacity);
        page.sections.push({ label, start, end, columns, rows, side, fixed: books.length > capacity });
        page.remaining -= used;
        page.end = end;
        start = end;
      }
    }
    return pages;
  }

  // Measure the clear opening between rails. Derive the outer width from
  // integer openings too, so fractional grid tracks cannot change the ratio.
  function plan(count, width, mode, options = {}) {
    let { columns, rows, side } = options;
    const { panel = rail, touch = false, fixed = false, availableHeight = Infinity } = options;
    if (!count) return { width: 0, columns: 0, rows: 0, panel: 0, height: 0, bayWidth: 0 };
    // Narrow, scrolling phone layouts can drop a column. Expanded Android
    // uses the explicit columns and row budget from pages(), even in portrait.
    if (!options.android && !touch && columns == null) {
      const fit = desktopGrid(count, width, availableHeight);
      columns = fit.columns;
      rows = fit.rows;
      side = fit.side;
    }
    columns ??= width >= 390 ? androidColumns : width >= 280 && count > 12 ? 2 : 1;
    if (!fixed) columns = clamp(columns, 1, count);
    const available = Math.floor((width - (columns + 1) * panel) / columns);
    const bayWidth = Math.max(1, Math.min(available, side ?? (count === 1 ? 208 : 240)));
    const perBay = touch ? 4.5 : count <= 54 ? 5 : mode === 'mixed' ? 7 : 8;
    rows ??= Math.ceil(count / (columns * perBay));
    return { width: columns * bayWidth + (columns + 1) * panel, columns, rows, panel, height: bayWidth, bayWidth };
  }

  // Keep a common square size across pages, including the last page. Reserve
  // a full heading for each group before counting the rows that can fit.
  function pages(groups, width, availableHeight) {
    const result = [];
    let start = 0;
    for (const [label, books] of groups) {
      if (!books.length) continue;
      const overhead = rail + (label ? 36 : 0);
      const { bayWidth: side } = plan(androidColumns, width, 'mixed', {
        columns: androidColumns, side: Math.min(192, Math.floor(availableHeight - overhead - rail)),
      });
      const rowHeight = side + rail;
      const fit = Math.max(1, Math.floor((availableHeight - overhead) / rowHeight));
      const capacity = fit * androidColumns * 4;
      // Spread the remainder over the first pages, even when only a
      // single row fits above the keyboard.
      const pageCount = Math.ceil(books.length / capacity);
      const size = Math.floor(books.length / pageCount);
      for (let index = 0; index < pageCount; index++) {
        const count = size + (index < books.length % pageCount ? 1 : 0);
        const columns = Math.min(androidColumns, count);
        // Use the spare row on a balanced page to leave room for jackets.
        const rows = Math.min(fit, Math.ceil(count / (columns * 3.4)));
        const used = overhead + rows * rowHeight;
        let page = result.at(-1);
        if (!page || page.remaining < used) {
          page = { start, end: start, remaining: availableHeight, sections: [] };
          result.push(page);
        }
        page.sections.push({ label, start, end: start + count, columns, rows, side });
        page.remaining -= used;
        start += count;
        page.end = start;
      }
    }
    return result;
  }

  // Allow space for the binding and legible type on thin volumes. The page
  // estimate is only for display and never becomes part of the book record.
  function spineWidth(book, side) {
    const pages = libraryReading.pageCount(book) || 260;
    const binding = clamp(side * 0.07, 10.5, 14);
    return Math.min(32, binding + side * Math.min(pages, 720) * 0.00013);
  }

  // Alternate the displayed jacket without changing the catalogue order.
  // A current read, then an original cover, takes precedence over position.
  function jacketIndex(books, bay) {
    const preferred = bay % 2 ? books.length - 1 : 0;
    let best = -1, score = -Infinity;
    for (const [i, book] of books.entries()) {
      if (book.state === '在读') return i;
      const rank = (book.cover && !book.designCover ? books.length : 0) - Math.abs(i - preferred);
      if (rank > score) {
        score = rank;
        best = i;
      }
    }
    return best;
  }

  function layout(books, shelfWidth, mode, options) {
    if (!books.length) return [];
    const { columns, rows, height, bayWidth } = plan(books.length, shelfWidth, mode, options);
    const mixed = mode === 'mixed';
    const slots = columns * rows;
    // Leave the unused end of a sparse final page empty. One remaining
    // volume must not expand to a new cabinet or create duplicate cards.
    const bays = options?.fixed && books.length < slots * 4 ? Math.ceil(books.length / 5) : slots;
    // Decorations use only occupied bays on this page, never an extra row.
    const fullRows = Math.floor(bays / columns);
    const display = options?.sculpture && mixed && fullRows >= 2 && bays >= 6;
    const david = display ? columns + Math.floor(columns / 2) : -1;
    // Use the rightmost bay in the penultimate row, moving to the far
    // row on short shelves to keep the two figures on different tiers.
    const damoRow = fullRows === 3 ? 2 : fullRows - 2;
    const damo = display ? (damoRow + 1) * columns - 1 : -1;
    const dense = books.length / bays > 5;
    const edge = Math.max(3, Math.floor(bayWidth * 0.05));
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
      if (i === david || i === damo) {
        const kind = i === david ? 'david' : 'damo';
        return { kind, reserved: Math.floor(innerWidth * (kind === 'david' ? .47 : .45)), weight: 0, jacket: false, stack: false };
      }
      if (accents.has(i) && i !== activeBay) {
        return { accent: accents.get(i), weight: .76, jacket: false, stack: false };
      }
      const jacket = mixed && (!dense || i === activeBay || (i * 5 + 6) % 11 === 0);
      const stack = dense && !jacket && (i * 11 + 7) % 17 < 2;
      return { jacket, stack, weight: dense && jacket ? 0.58 : stack ? 0.81 : 1 };
    });
    // Budget both pairs before distributing the other books. This keeps the
    // last bay from inheriting all the overflow on a densely packed page.
    const figures = display ? 2 : 0;
    const pair = books.length >= bays + figures ? 2 : 1;
    let available = books.length - pair * figures;
    let ordinary = bays - figures;
    // With very few bays at desktop capacity, equal shares preserve the
    // minimum spine width even in bays next to a face-out cover.
    if (display && !options.touch && available > ordinary * booksPerBay) {
      for (const bay of weights) if (!bay.kind) bay.weight = 1;
    }
    let remaining = weights.reduce((sum, bay) => sum + bay.weight, 0);
    let start = 0;
    for (const [index, bay] of weights.entries()) {
      let size = pair;
      if (!bay.kind) {
        ordinary--;
        size = clamp(Math.round(available * bay.weight / remaining), 1, available - ordinary);
        available -= size;
        remaining -= bay.weight;
      }
      const group = books.slice(start, start + size);
      const current = active >= start && active < start + size;
      start += size;
      const reserved = bay.reserved || 0;
      // A narrow bay always gives priority to readable spines.
      const spare = innerWidth - size * 12;
      const ornament = bay.accent && !current ? Math.floor(Math.min(40, height * .26, innerWidth * .23, spare - 2)) : 0;
      const bookend = ornament >= 16 ? { shape: bay.accent, size: ornament } : null;
      const room = innerWidth - reserved - (bookend ? ornament + 2 : 0);
      const seeds = group.map((book) => libraryArtwork.bookSeed(book.title));
      const seed = seeds[0];
      const stack = bay.stack && !current;
      const showCover = mixed && (bay.jacket || current);
      const front = showCover ? jacketIndex(group, index) : -1;
      const thickness = group.map((book, i) => i === front ? 0 : spineWidth(book, height));
      const total = thickness.reduce((a, b) => a + b, 0);
      // The jacket can give up some space to a thick volume. A sparse bay
      // retains its empty space instead of stretching the books to fill it.
      // An active book can fall into a denser bay after weighting. Reserve
      // at least eight pixels per adjacent spine on desktop before sizing it.
      const jacketMin = options?.touch ? room * 0.42 : Math.min(room * 0.42, Math.max(16, room - (size - 1) * 8));
      const jacket = showCover ? clamp(room - total, jacketMin, height * 0.52 + 3) : 0;
      const free = room - jacket;
      const lean = !reserved && !bookend && !showCover && !stack && size > 2 && seed % 5 < 2
        ? clamp(free - total, 0, height * 0.13) : 0;
      const leaning = seed % 2 ? size - 1 : 0;
      const budget = stack ? height * 0.84 : free - lean;
      // In a crowded bay compress only the part above the type allowance.
      const spines = showCover ? size - 1 : size;
      const base = Math.min(10.5, budget / Math.max(1, spines));
      const scale = total <= budget ? 1 : Math.max(0, (budget - base * spines) / (total - base * spines));
      let x = 0;
      const items = group.map((book, i) => {
        const seed = seeds[i];
        const cover = i === front;
        const width = cover ? jacket : Math.floor((base + (thickness[i] - base) * scale) * 10) / 10;
        const length = stack
          ? bayWidth * (0.74 + ((seed >>> 7) % 15) / 100)
          : cover
            ? (jacket - 3) * 1.5
            : height * (0.73 + ((seed >>> 8) % 14) / 100);
        const gap = i === leaning ? lean : 0;
        const tilt = gap ? ((Math.asin(gap / length) * 180) / Math.PI) * (i ? 1 : -1) : 0;
        if (!i) x += gap;
        const center = x + width / 2;
        x += width + (i ? gap : 0);
        return { book, seed, width, height: Math.floor(length), tilt, center, cover, stack };
      });
      const extra = bookend ? ornament + 2 : 0;
      let inset = stack ? edge : Math.max(edge, Math.floor((bayWidth - x - extra) / 2));
      let sculpture;
      if (bay.kind) {
        // One continuous block of books opposite the figure. Centre the
        // base on the shelf space left by their actual binding widths.
        const margin = clamp(bayWidth * .085, edge, bayWidth - x - reserved - edge);
        const opening = bayWidth - margin - x;
        const left = bay.kind === 'david';
        inset = left ? opening : margin;
        const center = left ? opening * .49 : bayWidth - opening * .51;
        // Bound the whole image, including its baked-in contact shadow, by the bay height.
        const width = Math.min(opening * .98, bayWidth * (left ? 448 / 700 : 400 / 669));
        sculpture = { kind: bay.kind, center, width };
      }
      const onLeft = bookend?.shape === 'wedge';
      if (bookend) bookend.left = onLeft ? inset : x + inset + 2;
      for (const item of items) item.center += inset + (onLeft ? extra : 0);
      result.push({ items, edge: inset, height, stack, sculpture, bookend });
    }
    while (result.length < slots) result.push({ items: [], edge, height, stack: false });
    return result;
  }
  return { plan, layout, pages, desktopPages };
})();
