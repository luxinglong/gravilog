// The shelf supplies length (height) and thickness (width) in either orientation.
const librarySpines = (() => {
  function span(name, text = '') {
    const node = document.createElement('span');
    node.className = 'lib-spine' + name;
    node.textContent = text;
    return node;
  }

  function print(binding, [paper, ink]) {
    binding.style.setProperty('--paper-color', paper);
    binding.style.setProperty('--print-color', ink);
  }

  // Sample the fold, where the jacket meets the spine. A median pixel ignores
  // isolated lettering and keeps the original hue on illustrated covers.
  const colors = new WeakMap();
  const pending = new WeakMap();
  let paint;
  function sample(image) {
    if (!paint) {
      const swatch = document.createElement('canvas');
      swatch.width = 1;
      swatch.height = 15;
      paint = swatch.getContext('2d', { willReadFrequently: true });
    }
    paint.fillStyle = '#f6f1e7';
    paint.fillRect(0, 0, 1, 15);
    paint.drawImage(image, 0, 0, image.naturalWidth * 0.12, image.naturalHeight, 0, 0, 1, 15);
    const pixels = paint.getImageData(0, 0, 1, 15).data;
    const strip = [];
    for (let i = 0; i < pixels.length; i += 4) {
      const rgb = pixels.slice(i, i + 3);
      const [r, g, b] = Array.from(rgb, (v) => ((v / 255 + 0.055) / 1.055) ** 2.4);
      strip.push({ rgb, luminance: 0.2126 * r + 0.7152 * g + 0.0722 * b });
    }
    const { rgb, luminance } = strip.sort((a, b) => a.luminance - b.luminance)[7];
    const dark = luminance < 0.18;
    const paper = rgb.map((value) => Math.round(value * 0.84 + (dark ? 3 : 40)));
    return ['rgb(' + paper.join(' ') + ')', dark ? '#fff8e8' : '#201e1b'];
  }

  // Never mount the full set of cover photos just to paint a cabinet. Keep only
  // the sampled pair for the lifetime of this book, including during resizes.
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !target.isConnected) continue;
      observer.unobserve(target);
      const book = pending.get(target);
      const image = new Image();
      image.src = book.cover;
      image.decode().then(() => {
        const pair = sample(image);
        colors.set(book, pair);
        if (target.isConnected) print(target, pair);
      }).catch(() => { /* Keep the generated colors if a local cover is unreadable. */ });
    }
  });

  // CJK glyphs advance one em in vertical type. Measure proportional runs
  // separately so punctuation and narrow Latin letters don't cost full cells.
  let measure;
  function lengthInEm(text, font = 'Arial') {
    measure ??= document.createElement('canvas').getContext('2d');
    measure.font = '100px ' + font;
    let length = 0;
    for (const run of text.match(/[\u0020-\u024f]+|./gu) || []) {
      length += run.codePointAt(0) <= 0x24f ? measure.measureText(run).width / 100 : 1;
    }
    return length;
  }

  function imprint(edition, width) {
    const name = edition?.split(' · ')[0].trim();
    const parts = name?.match(/^([\p{Script=Han}]{2,5})(出版社|出版公司|出版集团|书局|书店)$/u);
    if (!parts) return null;
    const size = Math.min(7, (width - 3) / Math.max(parts[1].length, parts[2].length));
    if (size < 5) return null;
    const mark = span('-imprint', parts[1] + '\n' + parts[2]);
    mark.style.fontSize = size + 'px';
    return mark;
  }

  // One title column, with a quieter byline only where it fits. Never
  // break a narrow spine into two columns or stretch short titles to fill it.
  function typeset(binding, { book, height, width }) {
    const latin = /^[\u0020-\u024f]+$/.test(book.title);
    const font = latin ? 'Georgia, serif' : 'Arial, sans-serif';
    const inset = Math.max(4, Math.round(height * 0.08));
    const usable = height - inset * 2 - 2;
    const maxSize = Math.min(latin ? 15 : 14, width * 0.73, Math.max(9, height * 0.112));
    const minSize = Math.min(maxSize, latin ? 9 : 8.5);
    let text = book.title.trim();
    let length = lengthInEm(text, font);
    if (length * minSize > usable) {
      // Only abbreviate the binding. The preview and accessible label retain
      // the complete title and edition, including any subtitle.
      const main = text.split(/[：:（(]|——|\s[–—]\s/)[0].trim();
      if (main.length >= 2) {
        text = main;
        length = lengthInEm(text, font);
      }
    }
    const chars = Array.from(text).length;
    const tracking = Math.min(latin ? 0.02 : length <= 4 ? 0.1 : 0.04,
      Math.max(0, (usable / minSize - length) / (chars || 1)));
    const ems = length + tracking * chars;
    const size = Math.max(minSize, Math.min(maxSize, usable / (ems || 1)));
    const title = span('-title', text);
    if (latin) title.style.fontFamily = font;
    title.style.fontSize = size + 'px';
    title.style.letterSpacing = tracking + 'em';
    binding.style.paddingInline = inset + 'px';
    binding.append(title);

    const free = usable - ems * size;
    const author = book.author?.trim();
    if (author && free >= 28 && width >= 13) {
      const authorEms = lengthInEm(author) + 0.04 * Array.from(author).length;
      const authorSize = Math.min(9, size * 0.72, (free - 12) / authorEms);
      if (authorSize >= 7) {
        const byline = span('-author', author);
        byline.style.fontSize = authorSize + 'px';
        binding.append(byline);
      }
    }
    return free;
  }

  function render(item) {
    const binding = span('');
    binding.setAttribute('aria-hidden', 'true');
    resize(binding, item);
    return binding;
  }

  // Keep the book and its sampled color through a repack. A paged-out book
  // can return with the same dimensions after its observer was disconnected.
  const geometry = new WeakMap();
  function resize(binding, item) {
    const { book, seed, width, height, stack } = item;
    const photo = libraryArtwork.hasCover(book);
    const [paper, ink] = libraryArtwork.binding(book.title, seed);
    if (!geometry.has(binding) || colors.has(book)) print(binding, colors.get(book) || [paper, ink]);
    if (photo && !colors.has(book)) {
      pending.set(binding, book);
      observer.observe(binding);
    }

    const last = geometry.get(binding);
    if (last && last.width === width && last.height === height && last.stack === stack) return;
    geometry.set(binding, { width, height, stack });
    if (last) binding.replaceChildren();
    const free = typeset(binding, item);
    if (!stack && width >= 22 && free >= 34 && binding.childElementCount === 1) {
      const mark = imprint(book.edition, width);
      if (mark) binding.append(mark);
    }
  }

  return { render, resize, release: node => observer.unobserve(node), disconnect: () => observer.disconnect() };
})();
