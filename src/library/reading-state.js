// State is derived from the journal's book records, including after undo and sync.
// An old journal can have several active records. Never rewrite them on load.
const libraryReading = (() => {
  const states = ['想读', '在读', '已读'];

  function active(collection) {
    return Array.from(collection.values()).filter((book) => book.state === '在读');
  }

  function allowed(collection, id, next) {
    if (!states.includes(next)) return false;
    const before = collection.get(id)?.state;
    if (before === next) return true;
    if (next === '在读') return !active(collection).length;
    if (before === '在读') return next === '已读' && active(collection).length === 1;
    return true;
  }

  function canRemove(collection, ids) {
    return !active(collection).some((book) => ids.has(book.id));
  }

  function resolve(collection, keep) {
    const conflicts = active(collection);
    if (conflicts.length < 2 || !conflicts.includes(keep)) return false;
    for (const book of conflicts) {
      if (book !== keep) collection.set(book.id, { ...book, state: '想读' });
    }
    return true;
  }

  // A missing page count stays unknown. Do not interpret dates, page
  // ranges or multi-volume lists as a single book's length.
  function pageCount(book) {
    const raw = book.pageCount ?? book.pages;
    if (typeof raw !== 'string' && typeof raw !== 'number') return 0;
    const count = String(raw).normalize('NFKC').trim().match(/^(\d{1,5}|\d{1,2},\d{3})\s*(?:页|pages?|p\.?)?$/i);
    return count ? Number(count[1].replace(',', '')) : 0;
  }

  // Catalogue providers supply bibliographic fields only, never reading state or identity.
  function merge(book, incoming) {
    const result = { ...book };
    const pages = pageCount(incoming);
    if (pages) result.pageCount = String(pages);
    for (const key of [
      'title',
      'author',
      'edition',
      'published',
      'isbn',
      'rating',
      'cover',
      'douban',
      'catalogSource',
      'sourceURL',
    ]) {
      if (Object.hasOwn(incoming, key)) result[key] = incoming[key];
    }
    return result;
  }

  return { states, active, allowed, canRemove, resolve, merge, pageCount };
})();
