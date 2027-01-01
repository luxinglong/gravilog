// Gravilog 2. The root is the sole mutable object. Each referenced part is
// immutable, including the original markup and the order of undated blocks.
const journalStore = (() => {
  const format = 'gravilog-journal';
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const digestPattern = /^[a-f0-9]{64}$/;
  const limit = 64 * 1024 * 1024;
  const path = hash => 'parts/' + hash + '.json';
  const bytes = value => encoder.encode(JSON.stringify(value));
  const invalid = () => new DOMException('日记索引或分片不完整，请等待同步完成后重试。原有内容已保留。', 'DiarySyncUnavailable');

  async function digest(data) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  // An IndexedDB entry is a disposable download cache. Never trust it as a
  // revision or use it to verify migration. Each hit is checked against the root.
  let database;
  function cache() {
    return database ??= new Promise(resolve => {
      const request = indexedDB.open('gravilog-journal-parts', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('parts');
      request.onblocked = request.onerror = () => resolve(null);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = null; };
        resolve(db);
      };
    });
  }
  async function cached(key, value) {
    try {
      const db = await cache();
      if (!db) return;
      const tx = db.transaction('parts', value ? 'readwrite' : 'readonly');
      const store = tx.objectStore('parts');
      const request = value ? store.put(value, key) : store.get(key);
      return await new Promise(resolve => {
        tx.onabort = tx.onerror = () => resolve();
        tx.oncomplete = () => resolve(request.result);
      });
    } catch { /* A disabled or full cache only costs an extra download. */ }
  }

  async function clearCache(id, root = null) {
    try { desktopDirectoryAPI.partCache?.retain(id, root); } catch { /* disposable cache */ }
    try {
      const db = await cache();
      if (!db) return;
      const keep = new Set(root?.parts.map(part => part.hash));
      const tx = db.transaction('parts', 'readwrite');
      const store = tx.objectStore('parts');
      const range = IDBKeyRange.bound([id], [id, []]);
      const cursor = store.openKeyCursor(range);
      cursor.onsuccess = () => {
        const item = cursor.result;
        if (!item) return;
        const [, journal, hash] = item.key;
        if (journal !== root?.journal || !keep.has(hash)) store.delete(item.key);
        item.continue();
      };
      await new Promise(resolve => { tx.oncomplete = tx.onabort = tx.onerror = resolve; });
    } catch { /* An unavailable cache must not block durable saves. */ }
  }

  // Preserve the continuous document. Group adjacent months, never sort dates.
  // Full-size images, canvas scenes and library records get their own parts.
  function* sections(snapshot, pages, media) {
    const history = snapshotBlocks.get(snapshot);
    let blocks;
    if (history?.doc === snapshot.doc) {
      blocks = history.blocks.map(item => item.html);
      // Undo keeps the whole book shelf and task store in one trailing block.
      // Match the per-record boundaries of a freshly opened or migrated diary.
      const tail = blocks.at(-1);
      if (tail?.startsWith('<template ')) {
        blocks.pop();
        for (const record of tail.split(/(?<=<\/template>)(?=<template data-block-id="(?:book_|gravilog_task_store"))/)) {
          blocks.push(record);
        }
      }
    } else {
      const tpl = document.createElement('template');
      tpl.innerHTML = snapshot.doc;
      blocks = Array.from(tpl.content.childNodes, node => node.outerHTML ?? undoEscapeHTML(node.textContent));
      if (blocks.join('') !== snapshot.doc) blocks = [snapshot.doc];
    }
    let month = 'undated', group = '', count = 0;
    for (const html of blocks) {
      if (!html) continue;
      const next = /\bdata-written-on="(\d{4}-\d{2})-\d{2}"/.exec(html)?.[1] || month;
      const isolated = html.length > 32768 || /<(?:template|img)\b/i.test(html);
      if (group && (next !== month || isolated || group.length + html.length > 65536 || count >= 128)) {
        pages.push(month);
        yield { kind: 'body', month, value: group };
        group = '';
        count = 0;
      }
      month = next;
      if (isolated) {
        const metadata = /^<template\b/i.test(html);
        let first = true;
        function* emit(value) {
          // Preserve the exact markup and order, including surrogate pairs.
          for (let i = 0; i < value.length; i += 512 * 1024) {
            pages.push(first ? (metadata ? '-' : month) : '+');
            first = false;
            yield { kind: 'body', month, value: value.slice(i, i + 512 * 1024) };
          }
        }
        // An imported paragraph can contain dozens of multi-megabyte images.
        // Split at complete tags without parsing or reserializing the source.
        let offset = 0;
        if (!metadata && html.length > 65536 && /<img\b/i.test(html)) {
          for (const match of html.matchAll(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
            if (match[0].length < 8192) continue;
            yield* emit(html.slice(offset,match.index));
            const start = pages.length;
            yield* emit(match[0]);
            media.push([start,pages.length]);
            offset = match.index + match[0].length;
          }
        }
        yield* emit(html.slice(offset));
      } else {
        group += html;
        count++;
      }
    }
    if (group) {
      pages.push(month);
      yield { kind: 'body', month, value: group };
    }
    yield { kind: 'calendar', value: snapshot.todos };
    yield { kind: 'writing', value: { dates: snapshot.dates, stats: snapshot.stats } };
    yield { kind: 'profile', value: snapshot.profile ?? null };
  }

  async function validate(root) {
    const { checksum, ...index } = root;
    if (index.format !== format || index.version !== 3 || !/^[0-9a-f]{32}$/.test(index.journal) ||
        !Array.isArray(index.parents) || index.parents.length > 32 || index.parents.some(hash => !digestPattern.test(hash)) ||
        typeof index.savedAt !== 'string' || !Array.isArray(index.parts) || index.parts.length < 3 ||
        index.parts.length > 16384 || !digestPattern.test(checksum) || await digest(bytes(index)) !== checksum) throw invalid();
    let total = 0;
    for (const part of index.parts) {
      if (typeof part?.hash !== 'string' || !digestPattern.test(part.hash) || !Number.isSafeInteger(part.size) ||
          part.size <= 0 || (total += part.size) > limit) throw invalid();
    }
  }

  async function rememberPart(key, data, stamp) {
    try {
      if (await desktopDirectoryAPI.partCache?.put(key, data, stamp)) return;
    } catch { /* Older WebView or unavailable SQLite. */ }
    if (!stamp) await cached(key, data);
  }

  async function validPart(data, ref) {
    return data instanceof Uint8Array && data.length === ref.size && await digest(data) === ref.hash;
  }

  async function readCached(handle, root, ref, stamp) {
    const key = [handle.id, root.journal, ref.hash];
    try {
      const hit = await desktopDirectoryAPI.partCache?.read(key, stamp);
      if (await validPart(hit, ref)) return hit;
    } catch { /* Fall through to the previous cache or the original. */ }
    const hit = handle.offlineSync && await cached(key);
    if (await validPart(hit, ref)) {
      if (desktopDirectoryAPI.partCache) await rememberPart(key, hit);
      return hit;
    }
  }

  async function readPart(handle, root, ref, verify, stamp) {
    const useCache = !verify && (handle.offlineSync || stamp?.startsWith(ref.size + ':'));
    if (useCache) {
      const hit = await readCached(handle, root, ref, stamp);
      if (hit) return hit;
    }
    let data;
    try {
      const file = await fileStoreGetFileByPath(handle, path(ref.hash), false);
      data = new Uint8Array(await (await file.getFile()).arrayBuffer());
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
      throw invalid();
    }
    if (!await validPart(data, ref)) throw invalid();
    if (useCache) await rememberPart([handle.id, root.journal, ref.hash], data, stamp);
    return data;
  }

  // A small optional copy of the latest changes travels with the index. All
  // canonical files are still committed first. Only a phone with the direct
  // parent can use this shortcut; a migration always reads the real files.
  const deltaBudget = 512 * 1024;
  const deltaChars = 12288;
  async function attachDelta(index, changed) {
    if (!changed.length || typeof CompressionStream === 'undefined') return;
    try {
      const input = bytes(changed);
      if (input.length > deltaBudget) return;
      const stream = new Blob([input]).stream().pipeThrough(new CompressionStream('gzip'));
      const result = new Uint8Array(await new Response(stream).arrayBuffer());
      if (result.length > deltaChars * 3 / 4 || result.length * 2 > input.length) return;
      index.delta = btoa(String.fromCharCode(...result));
    } catch { /* Optional transfer hint. */ }
  }

  async function receiveDelta(handle, root) {
    const data = root.delta;
    if (!handle.offlineSync || !handle.parentReceipt || root.parents[0] !== handle.parentReceipt.checksum ||
        root.journal !== handle.parentReceipt.journal || typeof data !== 'string' || data.length > deltaChars ||
        typeof DecompressionStream === 'undefined') return;
    try {
      const compressed = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        if ((size += next.value.length) > deltaBudget) { await reader.cancel(); return; }
        chunks.push(next.value);
      }
      const entries = JSON.parse(decoder.decode(await new Blob(chunks).arrayBuffer()));
      if (!Array.isArray(entries) || entries.length > 64) return;
      const result = new Map();
      for (const [position, part] of entries) {
        const ref = Number.isInteger(position) && root.parts[position];
        if (!ref) return;
        const payload = bytes(part);
        if (!await validPart(payload, ref)) return;
        result.set(ref.hash, {size: ref.size, part, payload});
      }
      for (const [hash, entry] of result) {
        await rememberPart([handle.id, root.journal, hash], entry.payload);
        delete entry.payload;
      }
      return result;
    } catch { /* Invalid or unsupported hints always fall back to canonical parts. */ }
  }

  // Keep each successful download even if another request in the same
  // window was interrupted. A retry sends only the missing hashes.
  async function cloudWindow(handle, root, refs, reuse) {
    const parts = refs.map(reuse);
    const needed = new Map();
    await Promise.all(refs.map(async (ref, i) => {
      if (parts[i]) return;
      const data = await readCached(handle, root, ref);
      if (data) parts[i] = JSON.parse(decoder.decode(data));
      else needed.set(ref.hash, ref);
    }));
    for (let attempt = 0; needed.size; attempt++) {
      const missing = Array.from(needed.values());
      const replies = await desktopDirectoryAPI.readCloudParts(handle.id, missing);
      if (replies?.length !== missing.length) throw invalid();
      let failure, corrupt = false;
      for (let i = 0; i < missing.length; i++) {
        const ref = missing[i], response = replies[i];
        if (response.error) {
          if (!failure || response.retryAfterMs > failure.retryAfterMs ||
              (!response.retryable && !failure.retryAfterMs)) failure = response;
          continue;
        }
        const data = response.data;
        if (!await validPart(data, ref)) { corrupt = true; continue; }
        await rememberPart([handle.id, root.journal, ref.hash], data);
        const parsed = JSON.parse(decoder.decode(data));
        refs.forEach((other, n) => { if (other.hash === ref.hash) parts[n] = parsed; });
        needed.delete(ref.hash);
      }
      if (corrupt) throw invalid();
      if (!failure) break;
      const delay = Math.max(failure.retryAfterMs || 0, attempt ? 700 : 200);
      const error = Object.assign(new Error(failure.error), {
        retryable: failure.retryable === true, retryAfterMs: failure.retryAfterMs || 0,
      });
      if (!error.retryable || attempt >= 2 || delay > 2000 || document.hidden || !navigator.onLine) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
      if (document.hidden || !navigator.onLine) throw error;
    }
    return parts;
  }

  // Only fetch missing pieces. Desktop batches have both a byte and an IPC
  // count bound. Android uses four small immutable downloads per window.
  async function* loadParts(handle, root, refs, verify, progress, delta) {
    const prior = !verify && handle.verifiedParts;
    let stamps;
    if (!verify && !handle.offlineSync) {
      try { stamps = desktopDirectoryAPI.partCache?.stamps(handle.id); } catch { /* normal file path */ }
    }
    const unchanged = new Set(prior && handle.unchangedResources
      ? await handle.unchangedResources(refs.map(ref => path(ref.hash))) : []);
    const reuse = ref => {
      const old = delta?.get(ref.hash) || (prior && prior.get(ref.hash));
      if (old?.size !== ref.size || (!handle.offlineSync && !unchanged.has(path(ref.hash)))) return;
      return old.part;
    };
    const batch = !verify && desktopDirectoryAPI.readJournalParts;
    for (let i = 0; i < refs.length;) {
      if (progress) await progress(i, refs.length);
      const ref = refs[i];
      const old = reuse(ref);
      if (old) {
        yield old;
        i++;
      } else if (!verify && handle.offlineSync && desktopDirectoryAPI.readCloudParts && ref.size <= 262144) {
        let end = i + 1, total = ref.size;
        while (end < refs.length && end - i < 4 && refs[end].size <= 262144 && total + refs[end].size <= 393216) {
          total += refs[end++].size;
        }
        const values = await cloudWindow(handle, root, refs.slice(i, end), reuse);
        for (const value of values) yield value;
        i = end;
      } else if (batch) {
        let end = i + 1, total = ref.size;
        while (end < refs.length && end - i < 64 && total + refs[end].size <= 2097152 && !reuse(refs[end])) {
          total += refs[end++].size;
        }
        const values = checkNativeSyncResult(await batch(handle.id, refs.slice(i, end)));
        if (values?.length !== end - i) throw invalid();
        // Native reader rechecks length, SHA-256 and the on-disk file stamp.
        for (const value of values) {
          if (value.length !== refs[i++].size) throw invalid();
          yield JSON.parse(decoder.decode(value));
        }
      } else {
        yield JSON.parse(decoder.decode(await readPart(handle, root, ref, verify, stamps?.[ref.hash])));
        i++;
      }
    }
  }

  // A reader is pinned to one validated immutable manifest. It cannot set
  // handle.journal or grant a write token. "+" denotes a split HTML block,
  // "-" an editor metadata template. Older manifests support numbered pages.
  async function reader(handle, root) {
    if (!handle.offlineSync) throw invalid();
    await validate(root);
    const refs = root.parts.slice(0, -3);
    const labels = Array.isArray(root.pages) && root.pages.length === refs.length &&
      root.pages.every(label => typeof label === 'string' && /^(?:[+-]|undated|\d{4}-(?:0[1-9]|1[0-2]))$/.test(label))
      ? root.pages : null;
    const pages = [];
    for (let i = 0; i < refs.length;) {
      const start = i++;
      while (labels?.[i] === '+') i++;
      const label = labels?.[start];
      if (label !== '-' && label !== '+') pages.push({ start, end: i, month: label || '' });
    }
    // A media range points to the original <img> bytes, including canvas
    // metadata. Only this read-only projection may omit them.
    const media = new Map();
    if (labels && Array.isArray(root.media) && root.media.length <= refs.length) {
      let last = 0;
      for (const pair of root.media) {
        if (!Array.isArray(pair) || pair.length !== 2) { media.clear(); break; }
        const [start, end] = pair;
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < last || start >= end ||
            end > refs.length || labels.slice(start + 1,end).some(label => label !== '+')) {
          media.clear();
          break;
        }
        media.set(start,end);
        last = end;
      }
    }
    async function bodyValues(slice) {
      const values = [];
      for await (const part of loadParts(handle, root, slice, false)) {
        if (part?.kind !== 'body' || typeof part.value !== 'string') throw invalid();
        values.push(part.value);
      }
      return values;
    }
    async function page(n) {
      const range = pages[n];
      if (!range) throw invalid();
      const slice = [], body = [], images = [];
      const nonce = crypto.randomUUID();
      for (let i = range.start; i < range.end;) {
        const end = media.get(i);
        if (!end || end > range.end) {
          body.push(slice.length);
          slice.push(refs[i++]);
          continue;
        }
        const imageRefs = refs.slice(i,end);
        const size = imageRefs.reduce((sum,ref) => sum + ref.size,0);
        body.push('<img data-page-image="' + nonce + '" data-index="' + images.length + '">');
        images.push({ size, async load() {
          if (size > 16 * 1024 * 1024) throw new Error('请完整打开后查看此图。');
          const html = (await bodyValues(imageRefs)).join('');
          const tpl = document.createElement('template');
          tpl.innerHTML = html;
          if (tpl.content.childNodes.length !== 1 || !tpl.content.firstElementChild?.matches('img')) throw invalid();
          return tpl.content.firstElementChild.getAttribute('src');
        }});
        i = end;
      }
      if (slice.reduce((total, ref) => total + ref.size, 0) > 4194304)
        return { notice: '这一页包含大型附件，请完整打开后查看。' };
      const values = await bodyValues(slice);
      if (!labels && (values[0].length >= 524288 || !/^\s*</.test(values[0]) ||
          (range.start && refs[range.start - 1].size >= 524288))) {
        return { notice: '旧版分片可能含有跨页内容，请完整打开后查看。' };
      }
      return { html: body.map(item => typeof item === 'number' ? values[item] : item).join(''), images, nonce };
    }
    return { pages, page, savedAt: root.savedAt };
  }

  // Metadata is a projection, never a writable snapshot. It does not change
  // the editor's revision, undo history, merge base or durable sync receipt.
  async function read(handle, root, { verify = false, metadataOnly = false, opening = false, progress } = {}) {
    if (opening && !verify && !metadataOnly && handle.offlineSync && window.openJournalPages &&
        root.parts?.length >= 11 && document.getElementById('journalOpening')?.open) {
      const source = await reader(handle, root);
      if (source.pages.length) return window.openJournalPages(source, notify => read(handle, root, {progress:notify}));
    }
    if (!handle.nativeSync) throw invalid();
    await validate(root);
    const retained = new Map();
    const body = [];
    const snapshot = { savedAt: root.savedAt };
    const delta = !metadataOnly && !verify ? await receiveDelta(handle, root) : null;
    const refs = metadataOnly ? root.parts.slice(-3) : root.parts;
    let i = 0;
    for await (const part of loadParts(handle, root, refs, verify, progress, delta)) {
      const ref = refs[i];
      const kind = ['calendar', 'writing', 'profile'][i++ - refs.length + 3] || 'body';
      if (part?.kind !== kind) throw invalid();
      if (handle.unchangedResources || handle.offlineSync || desktopDirectoryAPI.partCache) retained.set(ref.hash, { size: ref.size, part });
      const value = part.value;
      if (kind === 'body') {
        if (typeof value !== 'string') throw invalid();
        body.push(value);
      } else if (kind === 'calendar') snapshot.todos = value;
      else if (kind === 'writing') {
        snapshot.dates = value.dates;
        snapshot.stats = value.stats;
      } else snapshot.profile = value ?? undefined;
    }
    if (progress) await progress(i, refs.length);
    if (!metadataOnly) snapshot.doc = body.join('');
    const normalized = normalizeSnapshot(snapshot);
    for (const key of ['todos','dates','stats','profile']) {
      if (JSON.stringify(normalized[key]) !== JSON.stringify(snapshot[key])) throw invalid();
    }
    if (await handle.hasExternalChange()) {
      if (desktopDirectoryAPI.desktopDrafts) {
        throw new DOMException('读取期间日记版本发生变化，请稍后重试。', 'DiarySyncUnavailable');
      }
      const error = invalid();
      if (handle.offlineSync) error.retryable = true;
      throw error;
    }
    if (metadataOnly) return snapshot;
    handle.journal = root;
    handle.journalBase = normalized;
    handle.verifiedParts = retained;
    return normalized;
  }

  async function publish(handle, snapshot, { migrate = false } = {}) {
    const previous = handle.journal;
    if (migrate ? previous || handle.revision !== null : !previous) throw invalid();
    if (previous) await validate(previous);
    const journal = previous?.journal || crypto.randomUUID().replaceAll('-', '');
    const known = new Set(previous?.parts.map(ref => ref.hash));
    const normalized = normalizeSnapshot(snapshot);
    const history = snapshotBlocks.get(snapshot);
    if (history?.doc === normalized.doc && snapshotHTML(history.blocks) === normalized.doc) {
      rememberSnapshotBlocks(normalized, history.blocks);
    }
    const retained = new Map();
    const parents = previous ? [previous.checksum, ...previous.parents].slice(0, 32) : [];
    const index = { format, version: 3, journal, savedAt: normalized.savedAt, parents, parts: [] };
    // A plain text edit should not encode and hash years of unchanged
    // markup again. Match exact payload AND month, even after insertions.
    const reusable = new Map();
    for (const ref of previous?.parts || []) {
      const part = handle.verifiedParts?.get(ref.hash)?.part;
      if (part?.kind === 'body') reusable.set(part.value, { month: part.month, ref, part });
    }
    let total = 0;
    const changed = [];
    let budget = deltaBudget;
    index.pages = [];
    const media = [];
    for (const section of sections(normalized, index.pages, media)) {
      const old = section.kind === 'body' && reusable.get(section.value);
      if (old && old.month === section.month) {
        if ((total += old.ref.size) > limit || index.parts.length >= 16384) throw invalid();
        index.parts.push(old.ref);
        retained.set(old.ref.hash, { size: old.ref.size, part: old.part });
        continue;
      }
      const data = bytes(section);
      if ((total += data.length) > limit || index.parts.length >= 16384) throw invalid();
      const hash = await digest(data);
      index.parts.push({ hash, size: data.length });
      if (handle.unchangedResources || handle.offlineSync || desktopDirectoryAPI.partCache) {
        retained.set(hash, { size: data.length, part: section.kind === 'body' ? section : JSON.parse(decoder.decode(data)) });
      }
      if (!known.has(hash)) {
        if (previous && changed.length < 64 && data.length <= budget && !/<(?:img|template)\b/i.test(section.kind === 'body' ? section.value : '')) {
          changed.push([index.parts.length - 1, section]);
          budget -= data.length;
        }
        const part = await fileStoreGetFileByPath(handle, path(hash), true);
        await fileStoreWriteData(part, data);
        if (handle.offlineSync) await rememberPart([handle.id, journal, hash], data);
        known.add(hash);
      }
    }
    if (media.length) index.media = media;
    await attachDelta(index, changed);
    const root = { ...index, checksum: await digest(bytes(index)) };
    if (migrate) {
      // Verify the complete copy from disk before making the root visible.
      const check = nativeSyncDirectory(handle, null);
      const copy = await read(check, root, { verify: true });
      if (snapshotsDiffer(normalized, copy)) throw invalid();
    }
    const file = await handle.getFileHandle('diary.json', { create: true });
    await fileStoreWriteData(file, bytes(root));
    handle.journal = root;
    handle.journalBase = normalized;
    handle.verifiedParts = retained;
  }

  // Two desktop cloud clients can publish siblings before either sees the
  // other. If their recent histories overlap, require review of the fork.
  function diverged(before, after) {
    if (!before) return false;
    if (!after || before.journal !== after.journal) return true;
    if (before.checksum === after.checksum || after.parents.includes(before.checksum)) return false;
    return before.parents.includes(after.checksum) ||
      before.parents.some(hash => after.parents.includes(hash));
  }

  return { format, read, reader, publish, validate, diverged, clearCache };
})();
