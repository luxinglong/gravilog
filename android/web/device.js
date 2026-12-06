window.EXCALIDRAW_ASSET_PATH = new URL('./vendor/excalidraw/', location.href).href;
window.gravilogAppearance = { setDark: dark => window.GravilogDevice.setDarkMode(dark) };

(() => {
  const files = window.GravilogDiary;
  const local = { id: 'android-local', name: '本机日记', existing: true };
  function check(json) {
    const result = JSON.parse(json);
    if (result.error) throw new Error(result.error);
    return result;
  }
  function encode(data) {
    const chunks = [];
    for (let i = 0; i < data.length; i += 8192) chunks.push(String.fromCharCode(...data.subarray(i, i + 8192)));
    return btoa(chunks.join(''));
  }

  window.desktopDiarySync = {
    async restore() {
      const error = files.initialize();
      if (error) throw new Error(error);
      return local;
    },
    async choose() { return this.restore(); },
    async remember() {},
    async read(_id, path) {
      const result = check(files.readFile(path));
      if (result.data !== null) result.data = Uint8Array.from(atob(result.data), character => character.charCodeAt(0));
      return result;
    },
    async write(_id, path, bytes, revision) {
      return check(files.writeFile(path, encode(bytes), revision ?? ''));
    },
    async readDraft(id) {
      const { data } = await this.read(id, 'draft.json');
      return data === null ? null : JSON.parse(new TextDecoder().decode(data));
    },
    async saveDraft(id, snapshot) {
      await this.write(id, 'draft.json', new TextEncoder().encode(JSON.stringify(snapshot)));
    },
    async clearDraft() { files.clearDraft(); },
  };
})();
