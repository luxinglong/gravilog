// Offline EPUB 2/3 catalogue import. The book text never enters the journal.
const libraryEpub = (() => {
  let loading;
  function loadZip() {
    // @zip.js/zip.js 2.31.0, dist/zip-native.min.js. The pure JS fallback also
    // works in Android WebViews where the app's CSP disables WebAssembly.
    return loading ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './src/library/vendor/zip-native.min.js';
      script.onload = () => resolve(window.zip);
      script.onerror = () => {
        loading = null;
        reject(new Error('无法加载 EPUB 组件'));
      };
      document.head.append(script);
    });
  }

  function resolvePath(base, href) {
    if (!href || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(href)) return '';
    const parts = href.startsWith('/') ? [] : base.split('/').slice(0, -1);
    const path = decodeURIComponent(href.split(/[?#]/)[0]);
    for (const part of path.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (!parts.length) return '';
        parts.pop();
      } else parts.push(part);
    }
    return parts.join('/');
  }

  const elements = (root, name) => Array.from(root.getElementsByTagNameNS('*', name));

  function parseXml(bytes) {
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    const text = new TextDecoder(encoding).decode(bytes);
    if (/<!ENTITY\b/i.test(text)) throw new Error('不支持自定义 XML 实体');
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error('无效的 EPUB 元数据');
    return xml;
  }

  function metadataOf(metadata) {
    const values = name => elements(metadata, name).map(el => el.textContent.trim()).filter(Boolean);
    const identifiers = values('identifier').map(id => id.replace(/^(?:urn:)?isbn:?\s*/i, ''));
    const isbn = identifiers.find(id => /^(?:97[89]\d{10}|\d{9}[\dX])$/i.test(id.replace(/[\s-]/g, '')));
    return {
      title: values('title')[0] || '',
      author: values('creator').join(' / '),
      edition: values('publisher')[0] || '',
      published: values('date')[0] || '',
      isbn: isbn || '',
      catalogSource: 'EPUB',
    };
  }

  async function coverOf(opf, base, read) {
    const legacyId = elements(opf, 'meta').find(el => el.getAttribute('name') === 'cover')?.getAttribute('content');
    const items = elements(opf, 'item');
    const item = items.find(el => el.getAttribute('properties')?.split(/\s+/).includes('cover-image'))
      || (legacyId && items.find(el => el.getAttribute('id') === legacyId))
      || elements(opf, 'reference').find(el => el.getAttribute('type') === 'cover')
      || items.find(el => /(?:^|\/)cover\.(?:jpe?g|png|webp)$/i.test(el.getAttribute('href')));
    if (!item) return '';
    let path = resolvePath(base, item.getAttribute('href'));
    if (/\.(?:x?html?|svg)$/i.test(path) || /(?:xhtml|svg)/.test(item.getAttribute('media-type'))) {
      const page = parseXml(await read(path));
      const image = elements(page, 'img')[0] || elements(page, 'image')[0];
      path = resolvePath(path, image?.getAttribute('src') || image?.getAttribute('href') || image?.getAttribute('xlink:href'));
    }
    const bytes = await read(path, 8_000_000);
    const bitmap = await createImageBitmap(new Blob([bytes]));
    try {
      if (bitmap.width * bitmap.height > 20_000_000) return '';
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', .91);
    } finally { bitmap.close(); }
  }

  async function readBook(file) {
    if (!file.size || file.size > 80_000_000) throw new Error('文件无效或过大');
    const zip = await loadZip();
    const archive = new zip.ZipReader(new zip.BlobReader(file), { useWebWorkers: false, checkSignature: true });
    const entries = new Map();
    async function read(path, limit = 2_000_000) {
      const entry = entries.get(path);
      if (!entry || entry.encrypted || entry.directory || entry.uncompressedSize > limit) throw new Error('无法读取 EPUB 条目');
      return entry.getData(new zip.Uint8ArrayWriter());
    }
    try {
      let count = 0;
      for await (const entry of archive.getEntriesGenerator()) {
        if (++count > 20000) throw new Error('EPUB 条目过多');
        entries.set(entry.filename, entry);
      }
      const container = parseXml(await read('META-INF/container.xml'));
      const root = elements(container, 'rootfile')[0]?.getAttribute('full-path');
      const base = entries.has(root) ? root : resolvePath('', root);
      const opf = parseXml(await read(base));
      const metadata = elements(opf, 'metadata')[0];
      if (opf.documentElement.localName !== 'package' || !metadata) throw new Error('找不到 EPUB 书目');
      const book = metadataOf(metadata);
      try { book.cover = await coverOf(opf, base, read); }
      catch { book.cover = ''; } // A missing or damaged cover doesn't invalidate the catalogue.
      return book;
    } finally { await archive.close(); }
  }

  const accepts = file => /\.epub$/i.test(file.name) || file.type === 'application/epub+zip';
  return { accepts, readBook };
})();
