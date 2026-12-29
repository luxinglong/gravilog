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
    if (result?.error) throw Object.assign(new Error(result.error), { retryable: result.retryable === true });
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
      try { return await oneDrive(operation, args); }
      catch (error) {
        if (!error.retryable || attempt >= 2 || performance.now() - start >= 16000 ||
            document.hidden || !navigator.onLine) throw error;
        await new Promise(resolve => setTimeout(resolve, attempt ? 1000 : 300));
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

  window.desktopDiarySync = {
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
    async revision(id) {
      const result = isCloud(id) ? await readCloud('revision', { id }) : check(files.readRevision(id));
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
    async clearDraft(id) { files.clearDraft(id); },
  };
})();
