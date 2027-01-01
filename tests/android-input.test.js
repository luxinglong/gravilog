const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function script(file, start, end) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  if (!start) return source;
  const from = source.indexOf(start), to = source.indexOf(end, from + 1);
  if (from < 0 || to < 0) throw new Error('Missing section in ' + file);
  return source.slice(from, to);
}

function typing() {
  const listeners = {}, timers = new Map(), idle = new Map();
  let next = 0;
  const doc = {
    addEventListener(type, listener) { listeners[type] = listener; },
    matches: () => false,
  };
  const context = vm.createContext({
    doc, window: { addEventListener() {}, requestIdleCallback: true }, document: { addEventListener() {} },
    getSelection: () => ({ isCollapsed: true }), performance: { now: () => 10 },
    setTimeout(fn, delay) { timers.set(++next, { fn, delay }); return next; },
    clearTimeout: id => timers.delete(id),
    requestIdleCallback(fn) { idle.set(++next, fn); return next; },
    cancelIdleCallback: id => idle.delete(id),
    androidEditor: true, blinkEditor: true, syncReady: true, activeTex: null, pastingWriting: false,
    editVersion: 0, saveTimer: null, localSaveTimer: null, undoPending: false,
    LOCAL_SAVE_DELAY: 450, FILE_WRITE_DELAY: 5000, pendingWritingChars: new Map(),
    todayStr: () => 'day', setPendingSync() {}, isDeleteInput: () => false, getCursorCode: () => null,
    usesDesktopDrafts: () => false, renderCal() {}, queueFileWrite() {}, latestFileSnapshot: null,
    autoRenderCheck: vi.fn(), desktopDirectoryAPI: { flushDraftEncoding: vi.fn() },
  });
  context.window.getSelection = context.getSelection;
  vm.runInContext(script('src/editor/editor-richtext.js', 'let activeRenderTimer', '// ===== Toolbar show/hide'), context);
  context.saveLocalDraft = vi.fn(() => (context.latestFileSnapshot = {}));
  return {
    context, idle, timers,
    emit(type, data = '', isComposing = false) {
      listeners[type]({ target: doc, data, inputType: 'insertText', isComposing });
    },
    fire(delay) {
      const [id, timer] = [...timers].find(([, value]) => value.delay === delay);
      timers.delete(id);
      timer.fn();
    },
  };
}

test('Android commits IME text once, leaves composing text alone and retains Markdown triggers', () => {
  const { context, emit, fire, timers, idle } = typing();
  emit('input', 'a');
  fire(450);
  expect(idle.size).toBe(1);
  emit('compositionstart');
  emit('input', 'ni', true);
  fire(3000);
  expect(context.saveLocalDraft).not.toHaveBeenCalled();
  emit('compositionend', '你好');
  expect(context.pendingWritingChars.get('day')).toBe(3);
  expect(idle.size).toBe(0);
  expect([...timers.values()].map(t => t.delay)).not.toContain(0);
  emit('input', ' ');
  fire(0);
  expect(context.autoRenderCheck).toHaveBeenCalledOnce();
  fire(3000);
  expect(context.saveLocalDraft).toHaveBeenCalledOnce();
});

test('continued typing cancels stale idle work, keeps a bounded checkpoint and flushes on pause', () => {
  const { context, timers, emit, idle, fire } = typing();
  for (let i = 0; i < 200; i++) emit('input', '字');
  expect([...timers.values()].map(t => t.delay).sort()).toEqual([3000, 450, 5000]);
  fire(450);
  emit('input', '好');
  expect(idle.size).toBe(0);
  fire(450);
  context.flushEditorDraft();
  expect(idle.size).toBe(0);
  expect(context.saveLocalDraft).toHaveBeenCalledOnce();
  expect(context.desktopDirectoryAPI.flushDraftEncoding).toHaveBeenCalledOnce();
});

function bridge(mode = 'ok') {
  const writes = [], sent = [];
  const window = {
    GravilogDiary: {
      writeFile(id, name, bytes) {
        if (mode === 'full') return JSON.stringify({ error: '手机空间不足' });
        writes.push([id, name, JSON.parse(Buffer.from(bytes, 'base64').toString('utf8'))]);
        return '{}';
      },
      clearDraft() {},
    },
  };
  class Worker {
    constructor() {
      const self = { postMessage: data => this.onmessage({ data }) };
      this.worker = self;
      const scope = vm.createContext({ importScripts() {}, self, TextEncoder, Uint8Array });
      // Exercise the old WebView FileReaderSync path as well as native Base64.
      scope.Blob = class { constructor(parts) { this.value = parts.join(''); } };
      scope.FileReaderSync = class {
        readAsDataURL(blob) { return 'data:;base64,' + Buffer.from(blob.value).toString('base64'); }
      };
      vm.runInContext(script('src/storage/diary-encoder.js'), scope);
    }
    postMessage(data) {
      sent.push(data.draft);
      if (mode === 'stalled') return;
      if (mode === 'failed') return this.onerror();
      this.worker.onmessage({ data: structuredClone(data) });
    }
    terminate() {}
  }
  const context = vm.createContext({
    location: { href: 'https://appassets.androidplatform.net/app/' }, window, URL, Worker,
    performance, document: { hidden: false }, setTimeout, clearTimeout, TextEncoder, btoa,
    snapshotBlocks: new WeakMap(), draftTail: Promise.resolve(), draftTarget: null,
  });
  vm.runInContext(script('android/web/device.js'), context);
  context.desktopDirectoryAPI = window.desktopDiarySync;
  vm.runInContext(script('src/storage/storage-sync.js', 'let draftBase =', 'async function prepareDiaryClose'), context);
  function write(blocks, id = 'onedrive-A') {
    const snapshot = { doc: blocks.map(block => block.html).join(''), dates: ['day'], stats: { day: 3 } };
    context.snapshotBlocks.set(snapshot, { blocks, doc: snapshot.doc });
    return context.writeDesktopDraft(id, snapshot);
  }
  return { writes, write, sent, context };
}

const image = { html: '<img src="data:image/png;base64,' + 'a'.repeat(66000) + '">' };
const a = { html: '<p>甲</p>' }, b = { html: '<p>乙🌱</p>' };

test('worker splices skip unchanged media and write a complete ordered recovery document', async () => {
  const { write, writes, sent, context } = bridge();
  await write([image, a, b]);
  await write([image, b, b]);
  await write([image, b]);
  await write([image, a, b]);
  expect(sent.slice(1).map(d => d.insert)).toEqual([[b.html], [], [a.html]]);
  expect(writes.map(entry => entry[2].doc)).toEqual([a.html + b.html, b.html + b.html, b.html, a.html + b.html].map(s => image.html + s));
  expect(writes[1][2].stats).toEqual({ day: 3 });
  await context.clearRecoveryDraft('onedrive-A');
  await write([image, b]);
  expect(sent.at(-1).base).toBeNull();
  await write([image, a], 'onedrive-B');
  expect(sent.at(-1).base).toBeNull();
});

test.each(['failed', 'stalled'])('worker %s falls back to the full draft before suspension', async mode => {
  const { write, context, writes } = bridge(mode);
  const saving = write([image, a]);
  if (mode === 'stalled') context.desktopDirectoryAPI.flushDraftEncoding();
  await saving;
  expect(writes).toHaveLength(1);
  expect(writes[0][2].doc).toBe(image.html + a.html);
});

test('an encoding reply never counts as a successful disk write', async () => {
  const { write } = bridge('full');
  await expect(write([image, b])).rejects.toThrow('手机空间不足');
});

test('Android snapshot reuses untouched sections and invalidates both ends of a move', () => {
  const doc = {};
  let reads = 0;
  const section = () => ({
    nodeName: 'SECTION', classList: { contains: name => name === 'editor-group' }, parentNode: doc,
    get firstChild() { reads++; return this.childNodes[0] || null; },
  });
  const first = section(), second = section();
  doc.firstElementChild = doc.firstChild = first;
  first.nextSibling = second;
  const paragraph = text => ({ nodeType: 1, dataset: { blockId: text }, outerHTML: '<p>' + text + '</p>' });
  const left = paragraph('一'), right = paragraph('二');
  const context = vm.createContext({
    androidEditor: true, doc, invalidateTaskSnapshot() {}, taskSnapshotHTML: () => '',
    diaryLibrary: { metadata: () => '' }, editorSnapshotElement: node => node,
    MutationObserver: class { observe() {} takeRecords() { return []; } },
  });
  vm.runInContext([
    script('src/editor/edit-window.js'),
    script('src/core/state-shell.js', 'function isEditorGroup', 'function flattenEditorGroups'),
    script('src/core/state-shell.js', 'const historyBlocks', 'function accountHistory'),
  ].join('\n'), context);
  function replace(group, ...nodes) {
    group.childNodes = nodes;
    nodes.forEach((node, i) => Object.assign(node, { parentNode: group, nextSibling: nodes[i + 1] }));
    context.invalidateBlocks([{ type: 'childList', target: group, addedNodes: nodes }]);
  }
  replace(first, left);
  replace(second, right);
  const initial = context.captureSnapshot();
  reads = 0;
  left.outerHTML = '<p>改写</p>';
  context.invalidateBlocks([{ type: 'characterData', target: { parentNode: left } }]);
  const next = context.captureSnapshot(initial);
  expect(reads).toBe(1);
  expect(next[1]).toBe(initial[1]);
  expect(context.snapshotHTML(initial)).toBe('<p>一</p><p>二</p>');
  expect(context.snapshotHTML(next)).toBe('<p>改写</p><p>二</p>');
  replace(first);
  replace(second, right, left);
  expect(context.snapshotHTML(context.captureSnapshot(next))).toBe('<p>二</p><p>改写</p>');
});

test('soft keyboard edits at an internal section edge keep both adjacent paragraphs editable', () => {
  const doc = { isContentEditable: true };
  const host = {
    nodeName: 'SECTION', classList: { contains: name => name === 'editor-group' },
    parentNode: doc, previousSibling: {}, nextSibling: {},
  };
  doc.firstElementChild = host;
  const block = { parentNode: host, isContentEditable: true, matches: () => true, closest: () => null };
  const selection = { isCollapsed: true, anchorNode: { parentNode: block }, anchorOffset: 0 };
  doc.contains = () => true;
  const context = vm.createContext({
    doc, document: { activeElement: doc }, getSelection: () => selection, editorBlockRootFromNode: () => block,
    androidEditor: true, blinkEditor: true, syncReady: true, editorReadOnly: false, composingStats: false, activeTex: null,
  });
  vm.runInContext(script('src/editor/edit-window.js') + script('src/core/state-shell.js', 'function isEditorGroup', 'function flattenEditorGroups'), context);
  context.moveEditorFocus = vi.fn();
  block.nextSibling = {};
  context.narrowEditor();
  block.nextSibling = null;
  block.previousSibling = {};
  context.narrowEditor();
  block.nextSibling = {};
  context.composingStats = true;
  context.narrowEditor();
  expect(context.moveEditorFocus).not.toHaveBeenCalled();
  context.composingStats = false;
  context.narrowEditor();
  expect(context.moveEditorFocus).toHaveBeenCalledOnce();
});

test('repeated paragraph splits, joins, selection replacement and undo keep exact recovery contents', async () => {
  const { write, writes } = bridge();
  let blocks = [image, ...Array.from({ length: 128 }, (_, i) => ({ html: '<p>第' + i + '段</p>' }))];
  const history = [];
  for (let i = 0; i < 80; i++) {
    if (i % 5 === 4) {
      blocks = history.pop();
    } else {
      history.push(blocks);
      blocks = blocks.slice();
      const start = 1 + (i * 31) % (blocks.length - 3);
      const inserted = Array.from({ length: 1 + i % 3 }, (_, j) => ({ html: '<p>拼音🌱' + i + '-' + j + '</p>' }));
      blocks.splice(start, (i * 7) % 4, ...inserted);
    }
    await write(blocks);
    expect(writes.at(-1)[2].doc).toBe(blocks.map(b => b.html).join(''));
  }
});
