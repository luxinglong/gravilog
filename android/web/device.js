window.EXCALIDRAW_ASSET_PATH = new URL('./vendor/excalidraw/', location.href).href;
window.gravilogAppearance = {
  systemDark: () => window.GravilogDevice.systemDark?.(),
  setDark: dark => window.GravilogDevice.setDarkMode(dark),
};

(() => {
  const files = window.GravilogDiary;
  const cloud = window.GravilogOneDrive;
  const local = { id: 'android-local', name: '本机日记', existing: true };
  const isCloud = id => id?.startsWith('onedrive-') === true;
  const requests = new Map();
  let requestNumber = 0;
  let finishSelection;
  window.gravilogFolderSelected = result => {
    const finish = finishSelection;
    finishSelection = null;
    finish?.(result);
  };
  function check(json) {
    const result = JSON.parse(json);
    if (result?.error) throw Object.assign(new Error(result.error), {
      retryable: result.retryable === true,
      retryAfterMs: Number(result.retryAfterMs) || 0,
    });
    return result;
  }
  function oneDrive(operation, args = {}) {
    return new Promise((resolve, reject) => {
      const request = String(++requestNumber);
      requests.set(request, { resolve, reject });
      cloud.request(request, operation, JSON.stringify(args));
    });
  }
  // Keep the same pending UI operation through brief connection drops.
  // Writes already have their own revision-aware recovery queue.
  async function readCloud(operation, args) {
    const start = performance.now();
    for (let attempt = 0; ; attempt++) {
      try { return await oneDrive(operation, attempt ? { ...args, retry: true } : args); }
      catch (error) {
        const delay = Math.max(attempt ? 600 : 200, error.retryAfterMs || 0);
        if (!error.retryable || attempt >= 2 || delay > 2000 || performance.now() - start + delay >= 12000 ||
            document.hidden || !navigator.onLine) throw error;
        await new Promise(resolve => setTimeout(resolve, delay));
        if (document.hidden || !navigator.onLine) throw error;
      }
    }
  }
  window.gravilogOneDriveResult = (request, result) => {
    const action = request === 'signin'
      ? { resolve: value => window.gravilogOneDriveSignIn?.(value), reject: error => window.gravilogOneDriveSignIn?.(null, error) }
      : requests.get(request);
    if (!action) return;
    requests.delete(request);
    try { action.resolve(check(result)); }
    catch (error) { action.reject(error); }
  };
  function encode(data) {
    if (data.toBase64) return data.toBase64();
    const chunks = [];
    for (let i = 0; i < data.length; i += 8192) chunks.push(String.fromCharCode(...data.subarray(i, i + 8192)));
    return btoa(chunks.join(''));
  }

  function decode(encoded) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(encoded);
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // Draft writes are serialized by draftTail. A failed or interrupted
  // encoding always falls back to the complete snapshot held by the editor.
  let encoder = null, encoderId = null, interruptEncoding = null;
  let flushUntil = 0;
  function stopEncoder() {
    interruptEncoding?.();
    encoder?.terminate();
    encoder = encoderId = null;
  }
  function encodeDraft(id, draft) {
    if (draft.base === null) {
      stopEncoder();
      if (draft.insert.reduce((size, html) => size + html.length, 0) < 65536) return null;
      encoder = new Worker('./src/storage/diary-encoder.js');
      encoderId = id;
    }
    if (!encoder || encoderId !== id) return null;
    return new Promise(resolve => {
      const worker = encoder;
      const timer = setTimeout(() => finish(null), 3000);
      function finish(result) {
        clearTimeout(timer);
        worker.onmessage = worker.onerror = worker.onmessageerror = interruptEncoding = null;
        resolve(result);
      }
      interruptEncoding = worker.onerror = worker.onmessageerror = () => finish(null);
      worker.onmessage = event => finish(event.data);
      worker.postMessage({ draft });
    });
  }

  window.desktopDiarySync = {
    backgroundEncoding: true,
    flushDraftEncoding() {
      // onPause may suspend the worker before its reply. Include any
      // already queued checkpoint in the synchronous flush.
      flushUntil = performance.now() + 1000;
      stopEncoder();
    },
    async saveDraftBlocks(id, draft) {
      if (document.hidden || performance.now() < flushUntil || typeof Worker === 'undefined') return null;
      let result;
      try { result = await encodeDraft(id, draft); }
      catch { stopEncoder(); }
      if (!result?.encoded) return null;
      // The original atomic write is the acknowledgement, never the worker reply.
      check(files.writeFile(id, 'draft.json', result.encoded, ''));
      return result.version;
    },
    partCache: files.cachedPart && files.cachePart && files.retainParts ? {
      stamps(id) {
        return id.startsWith('folder-') ? JSON.parse(files.folderPartStamps(id)) : null;
      },
      read([id, journal, hash], stamp = '') {
        const value = files.cachedPart(id + ':' + journal, hash, stamp);
        return value ? decode(value) : null;
      },
      put([id, journal, hash], data, stamp = '') {
        return files.cachePart(id + ':' + journal, hash, encode(data), stamp);
      },
      retain(id, root) {
        files.retainParts(id, root?.journal || '', JSON.stringify(root?.parts.map(ref => ref.hash) || []));
      },
    } : null,
    async restore() {
      const connected = await oneDrive('restore');
      if (connected) return connected;
      const folder = check(files.restoreFolder());
      if (folder) return folder;
      const error = files.initialize();
      if (error) throw new Error(error);
      return local;
    },
    async choose() {
      if (finishSelection) return null;
      const result = await new Promise(resolve => {
        finishSelection = resolve;
        window.GravilogDevice.selectFolder();
      });
      return check(result);
    },
    oneDriveConfigured: () => cloud.configured(),
    authorizeOneDrive: clientId => oneDrive('authorize', { clientId }),
    browseOneDrive: location => oneDrive('browse', location),
    selectOneDrive: selection => oneDrive('select', selection),
    disconnectOneDrive: () => oneDrive('unlink'),
    async remember(id) {
      if (isCloud(id)) return oneDrive('remember', { id });
      const error = files.rememberFolder(id);
      if (error) throw new Error(error);
      await oneDrive('suspend');
    },
    readCloudParts: cloud?.supportsPartBatch?.() ? async (id, refs) => {
      const { parts } = await readCloud('parts', { id, refs: refs.map(({hash, size}) => ({hash, size})) });
      return parts.map(part => part.error ? part : {data:decode(part.data)});
    } : null,
    async revision(id, revision) {
      const result = isCloud(id) ? await readCloud('revision', { id, revision }) : check(files.readRevision(id));
      return result.revision;
    },
    async read(id, path) {
      const result = isCloud(id) && path !== 'draft.json' && path !== 'base.json'
        ? await readCloud('read', { id, path })
        : check(files.readFile(id, path));
      if (result.transfer) {
        const bytes = new Uint8Array(result.length);
        for (let offset = 0; offset < bytes.length;) {
          const part = decode(cloud.readChunk(result.transfer, offset));
          if (!part.length || part.length > bytes.length - offset) throw new Error('OneDrive 文件读取中断，请重新打开。');
          bytes.set(part, offset);
          offset += part.length;
        }
        result.data = bytes;
      } else if (result.data !== null) result.data = decode(result.data);
      return result;
    },
    async write(id, path, bytes, revision) {
      if (isCloud(id) && path !== 'draft.json' && path !== 'base.json') {
        return oneDrive('write', { id, path, data: encode(bytes), revision: revision ?? '' });
      }
      return check(files.writeFile(id, path, encode(bytes), revision ?? ''));
    },
    async readDraft(id) {
      const { data } = await this.read(id, 'draft.json');
      return data === null ? null : JSON.parse(new TextDecoder().decode(data));
    },
    async saveDraft(id, snapshot) {
      stopEncoder();
      await this.write(id, 'draft.json', new TextEncoder().encode(JSON.stringify(snapshot)));
    },
    offlineSync: id => isCloud(id) ? oneDriveSync : null,
    async readBase(id) {
      const { data } = await this.read(id, 'base.json');
      return data === null ? null : JSON.parse(new TextDecoder().decode(data));
    },
    async saveBase(id, base) {
      await this.write(id, 'base.json', new TextEncoder().encode(JSON.stringify(base)));
    },
    syncError: (id, error) => isCloud(id) ? error.message : '',
    async clearDraft(id) {
      if (encoderId === id) stopEncoder();
      files.clearDraft(id);
    },
  };
})();
