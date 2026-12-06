window.EXCALIDRAW_ASSET_PATH = new URL('./vendor/excalidraw/', location.href).href;
window.gravilogAppearance = { setDark: dark => window.GravilogDevice.setDarkMode(dark) };

(() => {
  const files = window.GravilogDiary;
  const local = { id: 'android-local', name: '本机日记', existing: true };
  let finishSelection;
  window.gravilogFolderSelected = result => {
    const finish = finishSelection;
    finishSelection = null;
    finish?.(result);
  };
  function check(json) {
    const result = JSON.parse(json);
    if (result?.error) throw new Error(result.error);
    return result;
  }
  function encode(data) {
    const chunks = [];
    for (let i = 0; i < data.length; i += 8192) chunks.push(String.fromCharCode(...data.subarray(i, i + 8192)));
    return btoa(chunks.join(''));
  }

  window.desktopDiarySync = {
    async restore() {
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
    async remember(id) {
      const error = files.rememberFolder(id);
      if (error) throw new Error(error);
    },
    async revision(id) { return check(files.readRevision(id)).revision; },
    async read(id, path) {
      const result = check(files.readFile(id, path));
      if (result.data !== null) result.data = Uint8Array.from(atob(result.data), character => character.charCodeAt(0));
      return result;
    },
    async write(id, path, bytes, revision) {
      return check(files.writeFile(id, path, encode(bytes), revision ?? ''));
    },
    async readDraft(id) {
      const { data } = await this.read(id, 'draft.json');
      return data === null ? null : JSON.parse(new TextDecoder().decode(data));
    },
    async saveDraft(id, snapshot) {
      await this.write(id, 'draft.json', new TextEncoder().encode(JSON.stringify(snapshot)));
    },
    async clearDraft(id) { files.clearDraft(id); },
  };
})();
