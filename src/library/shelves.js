// Lay out each filtered group independently. The bounds include the gaps between books.
const libraryShelves = (() => {
  function faces(books, count, row) {
    const front = new Set();
    if (!count) return front;
    // Vary the spacing between face-out books without changing their list order.
    const targets = Array.from({ length: count }, (_, i) => {
      if (row % 3 === 0) return (i * (books.length - 1)) / Math.max(1, count - 1);
      const offset = (i + row) % 2 ? 0.88 : 0.12;
      return ((i + offset) * books.length) / count - 0.5;
    });
    const active = books.findIndex((book) => book.state === '在读');
    if (active >= 0) {
      front.add(active);
      const nearest = targets.reduce((a, b) => (Math.abs(a - active) < Math.abs(b - active) ? a : b));
      targets.splice(targets.indexOf(nearest), 1);
    }
    for (const target of targets) {
      let best = -1,
        score = -Infinity;
      books.forEach((book, index) => {
        if (front.has(index)) return;
        const photo = book.cover && !book.designCover;
        const value = (photo ? books.length : 0) - Math.abs(index - target);
        if (value > score) {
          best = index;
          score = value;
        }
      });
      front.add(best);
    }
    return front;
  }

  function layout(books, shelfWidth, mode, { columns = 1, panel = 0 } = {}) {
    if (!books.length) return [];
    const width = Math.floor((shelfWidth - (columns + 1) * panel) / columns);
    const edge = Math.min(24, Math.max(7, Math.floor(width * 0.025) - panel / 2));
    const room = width - 2 * edge;
    const height = Math.min(216, Math.max(156, Math.floor(shelfWidth * 0.21)));
    const face = Math.ceil(height / 1.5) + (width < 500 ? 6 : 12);
    const spine = width < 500 ? 36 : 42;
    const mixed = mode === 'mixed';
    // Reserve space for roughly one cover per three books. In spine view
    // use the average thickness, then cap each binding at its available share.
    const capacity = Math.max(1, Math.floor(mixed ? (3 * room) / (face + spine * 2) : room / (spine - 3)));
    const bays = columns * Math.ceil(books.length / (capacity * columns));
    const rows = [];
    let start = 0;
    while (start < books.length) {
      const left = books.length - start;
      // Distribute the last books across both bays instead of leaving a blank compartment.
      let size = Math.min(left, capacity);
      if (columns > 1) size = Math.ceil(left / (bays - rows.length));
      else if (mixed && left > capacity && left < capacity * 2) size = Math.ceil(left / 2);
      const group = books.slice(start, start + size);
      const fits = Math.floor((room - size * spine) / (face - spine));
      const count = mixed ? Math.max(0, Math.min(fits, Math.ceil(size / 2))) : 0;
      const front = faces(group, count, rows.length);
      let x = edge;
      const items = group.map((book, i) => {
        const cover = front.has(i);
        const seed = libraryArtwork.bookSeed(book.title);
        const pitch = cover ? face : Math.min(spine - (seed % 7), Math.floor(room / size));
        const center = x + pitch / 2;
        x += pitch;
        return { book, cover, center, width: pitch, seed, height: cover ? height : height - ((seed >>> 8) % 26) };
      });
      const spare = width - edge - x;
      const inset = spare < width * 0.13 ? Math.floor(spare / 2) : 0;
      for (const item of items) item.center += inset;
      rows.push({ items, edge: edge + inset, height: height + Math.max(edge, Math.round(height * 0.08)) });
      start += size;
    }
    return rows;
  }
  return { layout };
})();
