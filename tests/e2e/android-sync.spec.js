const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

test.use({ viewport: { width: 840, height: 900 }, isMobile: true, hasTouch: true });
const origin = 'https://appassets.androidplatform.net/app/';
let stage;
test.beforeAll(() => {
  stage = mkdtempSync(path.join(tmpdir(), 'gravilog-sync-test-'));
  execFileSync(process.execPath, [path.resolve(__dirname, '../../scripts/stage-android-web.mjs'), stage]);
});
test.afterAll(() => rmSync(stage, { recursive: true, force: true }));

test.beforeEach(async ({ page }) => {
  await page.route(origin + '**', route => route.fulfill({ path: path.join(stage, route.request().url().slice(origin.length).split('?')[0]) }));
  await page.addInitScript(() => {
    const folder = { id: 'onedrive-' + 'a'.repeat(64), name: 'OneDrive / test' };
    const encode = obj => btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
    const decode = bytes => JSON.parse(decodeURIComponent(escape(atob(bytes))));
    window.localFile = name => sessionStorage[name] ? decode(sessionStorage[name]) : null;
    window.GravilogDevice = { setDarkMode() {}, windowShortSideDp:()=>window.nativeShortSide || 0 };
    window.GravilogDiary = {
      readFile(id, name) { return JSON.stringify({ data: sessionStorage[name] ?? null }); },
      writeFile(id, name, bytes) {
        if (window.full) return JSON.stringify({ error: '手机空间不足' });
        sessionStorage[name] = bytes;
        return '{}';
      },
      clearDraft() { sessionStorage.removeItem('draft.json'); },
    };
    window.remote = (doc, revision) => {
      sessionStorage.cloud = encode({ doc });
      sessionStorage.rev = revision;
    };
    if (!sessionStorage.cloud) remote('<p>甲</p><p>乙</p>', '1');
    window.writes = [];
    window.GravilogOneDrive = {
      configured: () => true,
      request(tag, op, json) {
        const args = JSON.parse(json);
        queueMicrotask(async () => {
          const send = result => window.gravilogOneDriveResult(tag, JSON.stringify(result));
          if (op === 'restore') return send(folder);
          if (op === 'authorize') {
            window.authorizationRequest = args;
            return send(null);
          }
          if (sessionStorage.offline) return send({ error: '网络不可用' });
          if (op === 'revision') return send({ revision: sessionStorage.rev });
          if (args.path !== 'diary.json') return send({ error: 'unexpected path' });
          if (op === 'read') {
            if (window.holdRead) await new Promise(resolve => window.resumeRead = resolve);
            return send({ data: sessionStorage.cloud, revision: sessionStorage.rev });
          }
          if (op === 'write') {
            if (window.holdWrite) await new Promise(resolve => window.resumeWrite = resolve);
            if (args.revision !== sessionStorage.rev) return send({ changed: true });
            writes.push(decode(args.data).blocks.map(block => block.html).join(''));
            sessionStorage.cloud = args.data;
            sessionStorage.rev = String(+sessionStorage.rev + 1);
            return send({ revision: sessionStorage.rev });
          }
        });
      },
    };
    window.edit = async html => {
      doc.innerHTML = html;
      save();
      await fileWritePromise;
    };
  });
  await page.goto(origin + 'index.html');
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  await expect(page.locator('#phoneSave')).toHaveAccessibleName('已同步到 OneDrive');
});

test('the four-line opening survives folding and system theme changes without replaying on sync', async ({ page }) => {
  const opening = page.locator('#journalOpening');
  const lines = opening.locator('.opening-mark i');
  await expect(opening).toBeVisible();
  await expect(lines).toHaveCount(4);
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable', 'false');
  await lines.evaluateAll(items => {
    window.openingTracks = items.map(line => line.getAnimations()[0]);
    for (const track of openingTracks) {
      track.pause();
      track.currentTime = 675;
    }
    GravilogDevice.systemDark = () => true;
    dispatchEvent(new Event('gravilog-system-appearance'));
  });
  await expect(lines.first()).toHaveCSS('background-color', 'rgb(250, 250, 250)');
  await page.setViewportSize({ width: 360, height: 760 });
  await expect(page.locator('body')).toHaveClass(/phone-cover/);
  await expect(opening).toBeVisible();
  await page.setViewportSize({ width: 840, height: 900 });
  await expect(page.locator('body')).not.toHaveClass(/phone-cover/);
  await expect(opening).toBeVisible();
  expect(await lines.evaluateAll(items => items.every((line, i) => line.getAnimations()[0] === openingTracks[i]))).toBe(true);
  await page.evaluate(() => openingTracks.forEach(track => track.play()));
  await expect(opening).toHaveCount(0);
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable', 'true');
  await expect(page.locator('#doc')).not.toBeFocused();

  await page.locator('#profileTrigger').tap();
  await expect(page.locator('#profileMenu')).toBeVisible();
  await page.evaluate(() => {
    remote('<p>来自电脑</p>', '2');
    window.refresh = gravilogCheckFolder(false);
  });
  await expect(page.locator('#doc')).toHaveText('来自电脑');
  await expect(opening).toHaveCount(0);
  await page.evaluate(() => window.refresh);
  await expect(page.locator('#profileMenu')).toBeVisible();
  await expect(page.locator('#doc')).not.toBeFocused();
});

test('offline restart keeps a durable draft and reconnect pushes it with its original revision', async ({ page }) => {
  await page.evaluate(() => { sessionStorage.offline = '1'; });
  await page.reload();
  await expect(page.locator('#phoneSave')).toHaveText('仅本机');
  await expect(page.locator('#phoneSave')).toHaveAccessibleName(/本机副本/);
  await expect(page.locator('#phoneSave')).toHaveAttribute('data-state', 'warning');
  await page.evaluate(() => edit('<p>断网写作</p>'));
  await expect(page.locator('#phoneSave')).toContainText('待同步');
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable', 'true');
  await page.reload();
  await expect(page.locator('#doc')).toHaveText('断网写作');
  await expect(page.locator('#phoneSave')).toContainText('待同步');
  await page.evaluate(() => {
    sessionStorage.removeItem('offline');
    dispatchEvent(new Event('online'));
  });
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  expect(await page.evaluate(() => [writes, localFile('draft.json'), localFile('base.json').revision]))
    .toEqual([['<p>断网写作</p>'], null, '2']);
});

test('independent paragraphs survive a concurrent update and an app restart before retry', async ({ page }) => {
  await page.evaluate(async () => {
    remote('<p>甲</p><p>电脑</p>', '2');
    await edit('<p>手机</p><p>乙</p>');
  });
  await expect(page.locator('#doc')).toHaveText('手机电脑');
  expect(await page.evaluate(() => localFile('draft.json').doc)).toBe('<p>手机</p><p>电脑</p>');
  // The pagehide flush should also fail before the restart.
  await page.evaluate(() => { sessionStorage.offline = '1'; });
  await page.reload();
  await expect(page.locator('#phoneSave')).toContainText('待同步');
  await page.evaluate(() => {
    sessionStorage.removeItem('offline');
    dispatchEvent(new Event('online'));
  });
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  expect(await page.evaluate(() => writes)).toEqual(['<p>手机</p><p>电脑</p>']);
});

test('concurrent edits of one paragraph stop for review and keep both versions', async ({ page }) => {
  await page.evaluate(async () => {
    remote('<p>电脑</p><p>乙</p>', '2');
    await edit('<p>手机</p><p>乙</p>');
  });
  await expect(page.locator('#journalOpening')).toHaveCount(0, { timeout: 1200 });
  await expect(page.locator('#phoneSave')).toHaveText('已暂停');
  await expect(page.locator('#mergeLocal')).toContainText('手机');
  await expect(page.locator('#mergeRemote')).toContainText('电脑');
  expect(await page.evaluate(() => [writes, localFile('draft.json').doc])).toEqual([[], '<p>手机</p><p>乙</p>']);
  await page.locator('#mergeEditor').fill('手机和电脑');
  await page.locator('[data-action="confirm-merged-conflict"]').click();
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  expect(await page.evaluate(() => writes)).toEqual(['<p>手机和电脑</p>']);
});

test('a slow conflict download cannot authorize overwriting a newer remote or local edit', async ({ page }) => {
  await page.evaluate(() => {
    remote('<p>甲</p><p>电脑</p>', '2');
    window.holdRead = true;
    edit('<p>手机</p><p>乙</p>');
  });
  await page.waitForFunction(() => !!window.resumeRead);
  await page.evaluate(async () => {
    doc.innerHTML = '<p>手机继续写</p><p>乙</p>';
    save();
    window.holdRead = false;
    resumeRead();
    await fileWritePromise;
    await gravilogCheckFolder(true);
    await gravilogCheckFolder(true);
  });
  await expect(page.locator('#doc')).toHaveText('手机继续写电脑');
  expect(await page.evaluate(() => writes)).toEqual(['<p>手机继续写</p><p>电脑</p>']);
});

test('a concurrent append is retained and calendar changes are matched by stable id', async ({ page }) => {
  const result = await page.evaluate(() => {
    const original = normalizeSnapshot({ doc: '<p>甲</p>', todos: { '2026-01-01': [{ id: 'a', text: '待办' }] } });
    const local = { ...original, doc: original.doc + '<p>手机</p>', todos: {} };
    const other = { ...original, doc: original.doc + '<p>电脑</p>', todos: { ...original.todos, '2026-01-02': [{ id: 'b', text: '会议' }] } };
    const merged = oneDriveSync.merge(original, local, other);
    other.todos['2026-01-01'] = [{ id: 'a', text: '已改' }];
    return [merged.doc, Object.keys(merged.todos), oneDriveSync.merge(original, local, other)];
  });
  expect(result).toEqual(['<p>甲</p><p>电脑</p><p>手机</p>', ['2026-01-02'], null]);
});

test('a successful older upload cannot clear a newer draft', async ({ page }) => {
  await page.evaluate(() => { window.holdWrite = true; edit('<p>一</p>'); });
  await page.waitForFunction(() => !!window.resumeWrite);
  await expect(page.locator('#phoneSave')).toHaveText('同步中');
  await page.evaluate(async () => {
    doc.innerHTML = '<p>二</p>';
    save();
    await draftTail;
    window.holdWrite = false;
    resumeWrite();
    await fileWritePromise;
  });
  expect(await page.evaluate(() => [writes, localFile('base.json').snapshot.doc, localFile('draft.json')]))
    .toEqual([['<p>一</p>', '<p>二</p>'], '<p>二</p>', null]);
});

test('a reviewed merge can be saved while offline and resumed on a later launch', async ({ page }) => {
  await page.evaluate(async () => {
    remote('<p>云端</p>', '2');
    await edit('<p>手机</p>');
    sessionStorage.offline = '1';
  });
  await page.locator('#mergeEditor').fill('已核对');
  await page.locator('[data-action="confirm-merged-conflict"]').click();
  await expect(page.locator('#phoneSave')).toContainText('待同步');
  await page.reload();
  await expect(page.locator('#doc')).toHaveText('已核对');
  await expect(page.locator('#phoneSave')).toContainText('待同步');
  await page.evaluate(() => {
    sessionStorage.removeItem('offline');
    dispatchEvent(new Event('online'));
  });
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  expect(await page.evaluate(() => writes)).toEqual(['<p>已核对</p>']);
});

test('a new directory cannot inherit permission to overwrite a previously visited diary', async ({ page }) => {
  await page.evaluate(async () => {
    const { id, name } = directoryHandle;
    desktopDiarySync.remember = async () => {};
    directoryHandle = nativeSyncDirectory({ id: 'android-local', name: '本机' });
    rememberLocalSnapshotCache(normalizeSnapshot({ doc: '<p>另一本日记</p>' }));
    await mountNativeLocation({ id, name }, { remember: true, protectLocal: true });
  });
  await expect(page.locator('#mergeLocal')).toContainText('另一本日记');
  await page.reload();
  await expect(page.locator('#mergeRemote')).toContainText('甲');
  await expect(page.locator('#mergeLocal')).toContainText('另一本日记');
  expect(await page.evaluate(() => writes)).toEqual([]);
});

test('failed local storage never acknowledges an upload or discards the live edit', async ({ page }) => {
  await page.evaluate(async () => {
    window.full = true;
    await edit('<p>本机未保存</p>');
  });
  await expect(page.locator('#phoneSave')).toHaveText('未保存');
  await expect(page.locator('#phoneSave')).toHaveAccessibleName(/本机保存失败/);
  await expect(page.locator('#phoneSave')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('#profileAndroidSync + p')).toContainText('请导出备份');
  expect(await page.evaluate(() => writes)).toEqual([]);
  await page.evaluate(async () => {
    window.full = false;
    await gravilogCheckFolder(true);
  });
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  expect(await page.evaluate(() => writes)).toEqual(['<p>本机未保存</p>']);
});

test('different changes to the same calendar item require an explicit choice', async ({ page }) => {
  await page.evaluate(async () => {
    const event = text => ({ '2026-12-01': [{ id: 'meeting', text }] });
    const file = text => btoa(JSON.stringify({ doc: '<p>day</p>', todos: event(text) }));
    sessionStorage.cloud = file('original');
    sessionStorage.rev = '2';
    await gravilogCheckFolder();
    sessionStorage.cloud = file('cloud change');
    sessionStorage.rev = '3';
    const snapshot = normalizeSnapshot({ doc: '<p>day</p>', todos: event('local change') });
    trySaveLocalSnapshot(snapshot);
    queueFileWrite(snapshot);
    await fileWritePromise;
  });
  const picker = page.locator('#phoneCalendarConflict select');
  await expect(picker).toBeVisible();
  await page.locator('[data-action="confirm-merged-conflict"]').click();
  expect(await page.evaluate(() => writes)).toEqual([]);
  await picker.selectOption('local');
  await page.locator('[data-action="confirm-merged-conflict"]').click();
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  expect(await page.evaluate(() => localFile('cloud').calendar.todos['2026-12-01'][0].text)).toBe('local change');
});

test('bundled registration starts Microsoft authorization without asking for an app ID', async ({ page }) => {
  const prompts = [];
  page.on('dialog', async dialog => {
    prompts.push(dialog.message());
    await dialog.dismiss();
  });
  await page.getByRole('button', { name: '个人菜单' }).tap();
  await page.getByRole('navigation', { name: '个人菜单' }).getByRole('button', { name: '设置' }).tap();
  await page.locator('#phoneLinkOneDrive').tap();
  await expect.poll(() => page.evaluate(() => window.authorizationRequest)).toEqual({});
  expect(prompts).toEqual([]);
});

test('OneDrive picker uses Documents and folder IDs, and never opens an empty folder', async ({ page }) => {
  await page.evaluate(() => {
    const request = GravilogOneDrive.request;
    GravilogOneDrive.request = (tag, op, json) => {
      const args = JSON.parse(json);
      const deliver = result => queueMicrotask(() => gravilogOneDriveResult(tag, JSON.stringify(result)));
      if (op === 'browse') {
        if (args.documents || args.id === 'docs') return deliver({
          id: 'docs', name: 'Documents', drive: 'personal', folders: [{ name: 'gravilog', id: 'journal' }], hasDiary: false,
        });
        if (args.id === 'journal') return deliver({
          id: 'journal', name: 'gravilog', drive: 'personal', folders: [{ name: 'resources', id: 'resources' }], hasDiary: true,
        });
        return deliver({ id: 'root', drive: 'personal', name: 'root', folders: [], hasDiary: false });
      }
      if (op === 'select') {
        window.selected = args;
        return deliver({ id: 'onedrive-' + 'a'.repeat(64), name: 'OneDrive / ' + args.path });
      }
      if (op === 'remember') { window.remembered = args.id; return deliver(null); }
      request(tag, op, json);
    };
    window.openPicker = () => { window.finished = gravilogOneDriveSignIn({}); };
    openPicker();
  });
  const picker = page.getByRole('dialog', { name: '选择日记文件夹' });
  const click = name => picker.getByRole('button', { name, exact: true }).tap();
  const connect = picker.getByRole('button', { name: '连接此文件夹' });
  await expect(connect).toBeDisabled();
  await click('文档');
  await expect(connect).toBeDisabled();
  await click('gravilog');
  await expect(connect).toBeEnabled();
  await expect(picker.getByRole('status')).toContainText('已找到 diary.json');
  await click('上一级');
  await expect(picker.locator('[data-path]')).toHaveText('OneDrive / Documents');
  await click('取消');
  await page.evaluate(() => window.finished);
  expect(await page.evaluate(() => window.selected)).toBeUndefined();
  await page.evaluate(() => openPicker());
  await click('文档');
  await click('gravilog');
  if (process.env.PICKER_PREVIEW) await page.screenshot({ path: process.env.PICKER_PREVIEW });
  await connect.tap();
  await page.evaluate(() => window.finished);
  expect(await page.evaluate(() => selected)).toEqual({ drive: 'personal', id: 'journal', path: 'Documents/gravilog' });
  expect(await page.evaluate(() => remembered)).toBe('onedrive-' + 'a'.repeat(64));
  expect(await page.evaluate(() => writes)).toEqual([]);
});

test('a large OneDrive transfer assembles binary chunks and rejects an interrupted read', async ({ page }) => {
  expect(await page.evaluate(async () => {
    GravilogOneDrive.request = tag => queueMicrotask(() => gravilogOneDriveResult(tag,
      JSON.stringify({ transfer: 'T', length: 5, revision: 'R' })));
    GravilogOneDrive.readChunk = (id, offset) => id === 'T' ? ({ 0: 'AAH/', 3: 'AgM=' }[offset] || '') : '';
    const result = await desktopDiarySync.read(directoryHandle.id, 'diary.json');
    GravilogOneDrive.readChunk = () => '';
    try { await desktopDiarySync.read(directoryHandle.id, 'diary.json'); }
    catch (error) { return [result.revision, Array.from(result.data), error.message]; }
  })).toEqual(['R', [0, 1, 255, 2, 3], 'OneDrive 文件读取中断，请重新打开。']);
});

test('OneDrive applies incoming desktop profile and preserves independent offline changes', async ({page}) => {
  await page.evaluate(async () => {
    const profile = {username:'电脑',usernameAt:10,avatar:'',avatarAt:11};
    sessionStorage.cloud = btoa(unescape(encodeURIComponent(JSON.stringify({doc:'<p>甲</p><p>乙</p>',profile}))));
    sessionStorage.rev = '2';
    await gravilogCheckFolder(true);
  });
  await expect(page.locator('#profileName')).toHaveText('电脑');
  await page.evaluate(() => {
    sessionStorage.offline = '1';
    openProfileSettings();
  });
  await page.locator('#profileUsername').fill('手机');
  await page.locator('#profileNameForm button').click();
  await expect(page.locator('#phoneSave')).toContainText('待同步');
  await page.reload();
  await expect(page.locator('#profileName')).toHaveText('手机');
  await page.evaluate(() => {
    const profile = {username:'电脑',usernameAt:10,avatar:'data:image/png;base64,AAAA',avatarAt:13};
    sessionStorage.cloud = btoa(unescape(encodeURIComponent(JSON.stringify({doc:'<p>甲</p><p>乙</p>',profile}))));
    sessionStorage.rev = '3';
    sessionStorage.removeItem('offline');
    dispatchEvent(new Event('online'));
  });
  await page.waitForFunction(() => localFile('draft.json')?.profile?.avatarAt === 13);
  await page.evaluate(() => gravilogCheckFolder(true));
  await expect(page.locator('#phoneSave')).toContainText('已同步');
  expect(await page.evaluate(() => localFile('cloud').profile)).toMatchObject({ username:'手机',avatarAt:13 });
});

test('the first Android paint and a slow restore never show directory controls', async ({ page }) => {
  await page.evaluate(() => sessionStorage.removeItem('base.json'));
  await page.addInitScript(() => { window.holdRead = true; });
  let startBoot;
  const waitForBoot = new Promise(resolve => { startBoot = resolve; });
  await page.route('**/src/core/boot.js*', async route => {
    await waitForBoot;
    await route.fallback();
  });
  await page.reload({ waitUntil: 'commit' });
  const startup = page.locator('#journalOpening');
  const gate = page.locator('#mountGate');
  try {
    // Pause the parser at the boot script to expose the pre-JavaScript UI.
    await page.locator('#mountPrimary').waitFor({ state: 'attached' });
    await expect(startup).toHaveCount(0);
    await expect(gate).toBeHidden();
    await expect(page.locator('.phone-header')).toBeHidden();
  } finally {
    startBoot();
  }
  await page.waitForFunction(() => !!window.resumeRead);
  await expect(startup).toBeVisible();
  await expect(gate).toBeHidden();
  await page.evaluate(() => window.resumeRead());
  await expect(page.locator('#doc')).toBeVisible();
  await expect(page.locator('#doc')).toHaveText('甲乙');
  await expect(gate).toBeHidden();
  await expect(startup).toBeHidden();
});

test('failed Android restore reveals the directory recovery actions', async ({ page }) => {
  await page.evaluate(() => {
    sessionStorage.removeItem('base.json');
    sessionStorage.offline = '1';
  });
  await page.reload();
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  await expect(page.locator('#mountMsg')).toContainText('网络不可用');
  await expect(page.locator('#phoneRelinkFolder')).toBeVisible();
  await expect(page.locator('#phoneRelinkOneDrive')).toBeVisible();
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable', 'false');
});

test('a delayed resume refresh keeps the diary in view without a directory prompt', async ({ page }) => {
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  await page.evaluate(() => {
    remote('<p>更新后</p>', '2');
    const read = desktopDiarySync.readDraft.bind(desktopDiarySync);
    desktopDiarySync.readDraft = async id => {
      await new Promise(resolve => { window.continueRefresh = resolve; });
      return read(id);
    };
    window.refreshDone = gravilogCheckFolder(false);
  });
  await page.waitForFunction(() => !!window.continueRefresh);
  await expect(page.locator('#mountGate')).toBeHidden();
  await expect(page.locator('#doc')).toBeVisible();
  await expect(page.locator('#doc')).toHaveText('甲乙');
  await page.evaluate(() => { window.continueRefresh(); return window.refreshDone; });
  await expect(page.locator('#doc')).toHaveText('更新后');
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable', 'true');
});

async function syncFromSettings(page) {
  await page.getByRole('button', { name: '个人菜单' }).tap();
  await page.getByRole('navigation', { name: '个人菜单' }).getByRole('button', { name: '设置' }).tap();
  await page.getByRole('button', { name: '立即同步' }).tap();
}

async function holdRevision(page) {
  await page.evaluate(() => {
    const revision = desktopDiarySync.revision.bind(desktopDiarySync);
    window.checks = 0;
    desktopDiarySync.revision = async id => {
      checks++;
      await new Promise(resolve => { window.resumeRevision = resolve; });
      return revision(id);
    };
  });
}

test('manual sync shows continuous progress through revision, download and apply without a restart', async ({ page }) => {
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  const status = page.locator('#phoneSave');
  const indicator = page.locator('.phone-heading[data-syncing]');
  await holdRevision(page);
  await page.evaluate(() => {
    remote('<p>另一台设备的更新</p>', '2');
    window.holdRead = true;
    const draft = desktopDiarySync.readDraft.bind(desktopDiarySync);
    desktopDiarySync.readDraft = async id => {
      await new Promise(resolve => { window.applyUpdate = resolve; });
      return draft(id);
    };
  });
  await syncFromSettings(page);
  await expect(status).toHaveText('检查中');
  await expect(indicator).toBeVisible();
  await page.evaluate(() => {
    window.lines = document.getAnimations().filter(a => a.animationName === 'phone-sync-line');
    gravilogCheckFolder(true);
    resumeRevision();
  });
  await expect(status).toHaveText('下载中');
  expect(await page.evaluate(() => checks)).toBe(1);
  await page.waitForFunction(() => !!window.resumeRead);
  expect(await page.evaluate(() => window.lines.length)).toBe(4);
  await page.waitForFunction(() => window.lines.every(a => a.currentTime > 2450));
  expect(await page.evaluate(() => window.lines.every(a => a.playState === 'running'))).toBe(true);
  await page.evaluate(() => resumeRead());
  await expect(status).toHaveText('更新中');
  await page.waitForFunction(() => !!window.applyUpdate);
  expect(await page.evaluate(() => window.lines.every(a => document.getAnimations().includes(a)))).toBe(true);
  await page.evaluate(() => applyUpdate());
  await expect(status).toHaveText('日记已更新');
  await expect(indicator).toHaveCount(0);
  expect(await page.evaluate(() => document.getAnimations().some(a => a.animationName === 'phone-sync-line'))).toBe(false);
  await expect(page.locator('#doc')).toHaveText('另一台设备的更新');
  await expect(status).toHaveText('已同步');
});

test('a pull at the top starts one sync, regular scrolling and short or cancelled pulls do not', async ({ page }) => {
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  const status = page.locator('#phoneSave');
  const doc = page.locator('#doc');
  await holdRevision(page);
  await doc.evaluate(el => { el.innerHTML = '<p>第一段</p>'.repeat(120); el.scrollTop = 240; });
  const touch = await page.context().newCDPSession(page);
  const box = await doc.boundingBox();
  const send = (type, dy = 0, dx = 0) => touch.send('Input.dispatchTouchEvent', {
    type, touchPoints: ['touchStart', 'touchMove'].includes(type) ? [{ x: box.x + 120 + dx, y: box.y + 120 + dy }] : [],
  });
  await send('touchStart');
  await send('touchMove', 95);
  await send('touchEnd');
  await doc.evaluate(el => { el.scrollTop = 0; });
  await send('touchStart');
  await send('touchMove', 32);
  await send('touchEnd');
  await send('touchStart');
  await send('touchMove', 80, 145);
  await send('touchEnd');
  await send('touchStart');
  await send('touchMove', 100);
  await expect(status).toHaveText('松开同步');
  await send('touchCancel');
  await expect(status).toHaveText('已同步');
  expect(await page.evaluate(() => checks)).toBe(0);
  await send('touchStart');
  await send('touchMove', 25);
  await expect(status).toHaveText('下拉同步');
  await send('touchMove', 100);
  await expect(status).toHaveText('松开同步');
  await send('touchEnd');
  await expect(status).toHaveText('检查中');
  await expect(page.locator('.phone-heading[data-syncing]')).toBeVisible();
  expect(await page.evaluate(() => checks)).toBe(1);
  await page.evaluate(() => resumeRevision());
  await expect(status).toHaveText('已是最新');
  await expect(page.locator('.phone-heading[data-syncing]')).toHaveCount(0);
});

test('manual retry uploads pending edits and stops animation on both failure and success', async ({ page }) => {
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  const status = page.locator('#phoneSave');
  const indicator = page.locator('.phone-heading[data-syncing]');
  await page.evaluate(async () => {
    sessionStorage.offline = '1';
    await edit('<p>手机离线写作</p>');
  });
  await syncFromSettings(page);
  await expect(status).toContainText('待同步');
  await expect(indicator).toHaveCount(0);
  await page.evaluate(() => {
    sessionStorage.removeItem('offline');
    window.holdWrite = true;
  });
  await syncFromSettings(page);
  await expect(status).toHaveText('同步中');
  await expect(indicator).toBeVisible();
  await page.waitForFunction(() => !!window.resumeWrite);
  await page.evaluate(() => resumeWrite());
  await expect(status).toHaveText('同步完成');
  await expect(indicator).toHaveCount(0);
  expect(await page.evaluate(() => writes)).toEqual(['<p>手机离线写作</p>']);
});

test('a short OneDrive outage keeps progress active and recovers without a second tap', async ({ page }) => {
  await page.evaluate(() => {
    const send = GravilogOneDrive.request;
    window.revisions = 0;
    window.retryFlags = [];
    GravilogOneDrive.request = (tag, op, json) => {
      if (op === 'revision') retryFlags.push(!!JSON.parse(json).retry);
      if (op === 'revision' && ++revisions <= 2) {
        gravilogOneDriveResult(tag, JSON.stringify({ error: '连接中断', retryable: true }));
      } else send(tag, op, json);
    };
    remote('<p>重试成功</p>', '2');
    gravilogCheckFolder();
  });
  const indicator = page.locator('.phone-heading[data-syncing]');
  await expect.poll(() => page.evaluate(() => revisions)).toBe(2);
  await expect(indicator).toBeVisible();
  await expect(page.locator('#phoneSave')).toHaveText('检查中');
  await expect(page.locator('#doc')).toContainText('重试成功');
  await expect(indicator).toHaveCount(0);
  expect(await page.evaluate(() => revisions)).toBe(3);
  expect(await page.evaluate(() => retryFlags)).toEqual([false, true, true]);
});

test('an authorization failure is shown immediately without repeating the request', async ({ page }) => {
  const attempts = await page.evaluate(async () => {
    let total = 0;
    GravilogOneDrive.request = tag => {
      total++;
      gravilogOneDriveResult(tag, JSON.stringify({ error: '请重新连接 OneDrive' }));
    };
    await gravilogCheckFolder();
    return total;
  });
  expect(attempts).toBe(1);
  await expect(page.locator('#phoneSave')).toHaveAccessibleName(/本机副本.*请重新连接 OneDrive/);
});

test('rechecks after returning before a late remote upload has landed', async ({ page }) => {
  await page.evaluate(async () => {
    await gravilogCheckFolder();
    remote('<p>刚上传的内容</p>', '2');
  });
  await expect(page.locator('#doc')).toContainText('刚上传的内容', { timeout: 4500 });
});

test('only matching canvas pairs from the same OneDrive base avoid repeat downloads', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const data = 'data:image/png;base64,AQID';
    const scene = { elements: [] };
    const doc = Array.from({ length: 12 }, (_, i) =>
      '<img data-canvas-id="c' + i + '" data-canvas-scene="' + schemaEncodeCanvasScene(scene) + '" src="' + data + '">'
    ).join('');
    await oneDriveSync.accept(directoryHandle, { doc });
    const remote = snapshotToV2({ doc });
    for (const [id, asset] of Object.entries(remote.assets)) {
      const folder = await directoryHandle.canvasResourceFolder(id, asset);
      asset.preview = 'resources/' + folder + '/preview.png';
      asset.scene = 'resources/' + folder + '/scene.excalidraw.json';
      delete asset.data;
    }
    const reads = [];
    desktopDiarySync.read = async (id, path) => {
      reads.push(path);
      return { data: path.endsWith('.png') ? new Uint8Array([1,2,3]) : new TextEncoder().encode('{"elements":[]}') };
    };
    const run = async handle => {
      reads.length = 0;
      const hydrated = await hydrateDirectorySnapshotAssets(remote, handle, true);
      if (!Object.values(hydrated.assets).every(a => a.data === data && a.scene.elements.length === 0)) throw Error('missing canvas');
      return reads.length;
    };
    const cold = await run(nativeSyncDirectory({ id: 'onedrive-other' }));
    const warm = await run(directoryHandle);
    remote.assets.c0.scene = 'resources/changed/scene.excalidraw.json';
    const changed = await run(directoryHandle);
    return { cold, warm, changed };
  });
  expect(result).toEqual({ cold: 24, warm: 0, changed: 2 });
});

test('after three interrupted checks the phone catches up without an online event', async ({ page }) => {
  const times = await page.evaluate(async () => {
    const send = GravilogOneDrive.request;
    let attempts = 0;
    GravilogOneDrive.request = (tag, op, json) => {
      if (op === 'revision' && ++attempts <= 3) {
        return gravilogOneDriveResult(tag, JSON.stringify({ error: '连接中断', retryable: true }));
      }
      send(tag, op, json);
    };
    remote('<p>电脑已上传</p>', '2');
    const start = performance.now();
    await gravilogCheckFolder();
    const failed = performance.now();
    const status = document.getElementById('phoneSave');
    const offline = status.textContent;
    await new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (status.textContent !== '已同步' || doc.textContent !== '电脑已上传') return;
        observer.disconnect();
        resolve();
      });
      observer.observe(status, { childList: true });
    });
    const done = performance.now();
    return { attempts, offline, total: Math.round(done - start), recovery: Math.round(done - failed) };
  });
  console.log('Interrupted OneDrive checks (ms)', times);
  expect(times.offline).toBe('仅本机');
  expect(times.attempts).toBe(4);
  expect(times.recovery).toBeLessThan(3000);
});

test('a route change checks the current revision and does not duplicate a pending read', async ({ page }) => {
  await page.evaluate(() => {
    const send = GravilogOneDrive.request;
    window.probes = [];
    GravilogOneDrive.request = (tag, op, json) => {
      if (op === 'revision') probes.push(JSON.parse(json).revision);
      send(tag, op, json);
    };
    window.holdRead = true;
    remote('<p>网络切换后的版本</p>', '2');
    gravilogNetworkChanged();
  });
  await page.waitForFunction(() => !!window.resumeRead);
  await page.evaluate(async () => {
    gravilogNetworkChanged();
    resumeRead();
    await gravilogCheckFolder();
    await gravilogCheckFolder();
  });
  await expect(page.locator('#doc')).toHaveText('网络切换后的版本');
  expect(await page.evaluate(() => probes)).toEqual(['1', '2']);
});

test('a long Retry-After suppresses short retries and preserves the offline base', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(async () => {
    const send = GravilogOneDrive.request;
    window.probes = 0;
    GravilogOneDrive.request = (tag, op, json) => {
      if (op === 'revision' && ++probes === 1) {
        return gravilogOneDriveResult(tag, JSON.stringify({ error: '请求受限', retryable: true, retryAfterMs: 15000 }));
      }
      send(tag, op, json);
    };
    remote('<p>限流结束</p>', '2');
    await gravilogCheckFolder();
  });
  await page.clock.fastForward(14000);
  expect(await page.evaluate(() => [probes, localFile('base.json').revision])).toEqual([1, '1']);
  await page.clock.fastForward(1100);
  await expect(page.locator('#doc')).toHaveText('限流结束');
  expect(await page.evaluate(() => probes)).toBe(2);
});

for(const sqlite of [false,true])test('a 2.0 cloud diary reuses verified parts after restart and uploads only changes, SQLite '+sqlite, async ({page}) => {
  if(sqlite)await page.addInitScript(()=>{
    window.cacheHits=0;
    Object.assign(GravilogDiary,{
      cachedPart(scope,hash){
        const data=sessionStorage['db:'+scope+':'+hash];
        if(data)cacheHits++;
        return data||'';
      },
      cachePart(scope,hash,data){
        sessionStorage['db:'+scope+':'+hash]=data;
        return true;
      },
      retainParts(id,journal,json){
        const keep=JSON.parse(json).map(hash=>'db:'+id+':'+journal+':'+hash);
        for(const key of Object.keys(sessionStorage)){
          if(key.startsWith('db:'+id+':')&&!keep.includes(key))sessionStorage.removeItem(key);
        }
      }
    });
  });
  await page.addInitScript(() => {
    const send = GravilogOneDrive.request;
    window.partReads = [];
    window.partWrites = [];
    GravilogOneDrive.request = (tag, op, json) => {
      const {path, data} = JSON.parse(json);
      const reply = value => queueMicrotask(() => gravilogOneDriveResult(tag, JSON.stringify(value)));
      if (sessionStorage.offline) return send(tag, op, json);
      if (path?.startsWith('parts/')) {
        if (op==='write') {
          partWrites.push(path);
          sessionStorage[path]=data;
          return reply({});
        }
        partReads.push(path);
        return reply({data:sessionStorage[path] ?? null});
      }
      if (op==='write' && path==='diary.json') {
        sessionStorage.cloud=data;
        sessionStorage.rev=String(+sessionStorage.rev+1);
        return reply({revision:sessionStorage.rev});
      }
      send(tag,op,json);
    };
  });
  await page.reload();
  await page.waitForFunction(()=>syncReady);
  await page.evaluate(async () => {
    const snapshot=normalizeSnapshot({doc:'<p data-block-id="a" data-written-on="2026-01-01">一</p><p data-block-id="b" data-written-on="2026-02-01">二</p>'});
    // Simulate an independent desktop publishing a migrated directory.
    const target=nativeSyncDirectory(directoryHandle, null);
    target.offlineSync=null;
    const revision = desktopDiarySync.revision;
    desktopDiarySync.revision = async () => null; // New desktop directory has no index yet.
    try { await journalStore.publish(target,snapshot,{migrate:true}); }
    finally { desktopDiarySync.revision = revision; }
    sessionStorage.removeItem('base.json');
  });
  await page.reload();
  await expect(page.locator('#doc')).toHaveText('一二');
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  expect(await page.evaluate(()=>partReads.length)).toBe(5);
  await page.evaluate(()=>{sessionStorage.offline='1';});
  await page.reload();
  await expect(page.locator('#phoneSave')).toHaveText('仅本机');
  await page.evaluate(async()=>{
    await edit('<p data-block-id="a" data-written-on="2026-01-01">一</p><p data-block-id="b" data-written-on="2026-02-01">修改</p>');
  });
  await expect(page.locator('#phoneSave')).toHaveText('待同步');
  await page.reload();
  await expect(page.locator('#doc')).toHaveText('一修改');
  await expect(page.locator('#phoneSave')).toHaveText('待同步');
  await page.evaluate(()=>{delete sessionStorage.offline; dispatchEvent(new Event('online'));});
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  const result=await page.evaluate(async()=>{
    const snapshot=await readSnapshotFromDirectoryHandle(nativeSyncDirectory(directoryHandle),{requireDiary:true});
    return {written:partWrites.length,reads:partReads.length,doc:snapshot.doc,
      format:localFile('cloud').format,draft:localFile('draft.json')};
  });
  expect(result).toMatchObject({format:'gravilog-journal',draft:null,reads:0});
  expect(result.doc).toContain('修改');
  expect(result.written).toBeGreaterThan(0);
  expect(result.written).toBeLessThanOrEqual(2);
  if(sqlite){
    const cache=await page.evaluate(async()=>{
      const keys=Object.keys(sessionStorage).filter(k=>k.startsWith('db:'));
      const hitCount=cacheHits;
      sessionStorage[keys[0]]=btoa('corrupt');
      const fresh=nativeSyncDirectory({id:directoryHandle.id,name:'cold'});
      const copy=await readSnapshotFromDirectoryHandle(fresh);
      return {count:keys.length,hits:cacheHits-hitCount,reads:partReads.length,same:copy.doc===directoryHandle.journalBase.doc};
    });
    expect(cache.hits).toBeGreaterThan(0);
    expect(cache).toMatchObject({count:5,reads:1,same:true});
  }
});

test('the packaged Android cabinet displays both sculptures offline without changing books', async ({page}) => {
  const original = await page.evaluate(() => {
    for (let i = 0; i < 48; i++) {
      const row = document.createElement('template');
      row.dataset.libraryBook = JSON.stringify({
        id: 'android-' + i, title: '书卷' + i, state: i % 2 ? '想读' : '已读', format: '纸书',
      });
      doc.append(row);
    }
    diaryLibrary.load();
    return diaryLibrary.metadata();
  });
  await page.route('**/*', route => route.request().url().startsWith(origin) ? route.fallback() : route.abort());
  await page.locator('#profileTrigger').tap();
  await page.locator('#libraryTrigger').tap();
  const bust = page.getByAltText('米开朗基罗《大卫》大理石胸像');
  await expect(bust).toBeVisible();
  expect(await bust.evaluate(async img => {
    await img.decode();
    return img.currentSrc;
  })).toBe(origin + 'src/assets/shelf-david.webp');
  const damo = page.getByAltText('明晚期德化窑白瓷达摩坐像，大都会艺术博物馆藏（63.176）');
  await expect(damo).toBeVisible();
  expect(await damo.evaluate(async img => {
    await img.decode();
    return img.currentSrc;
  })).toBe(origin + 'src/assets/shelf-damo.webp?v=met-63176');
  await expect(page.locator('#libraryGrid .lib-open')).toHaveCount(48);
  await page.locator('#libraryMenuToggle').tap();
  await expect(page.locator('#libraryMenu')).toBeVisible();
  expect(await page.evaluate(() => window.gravilogBack())).toBe(true);
  await expect(page.locator('#libraryMenu')).toBeHidden();
  await expect(bust).toBeVisible();
  expect(await page.evaluate(() => diaryLibrary.metadata())).toBe(original);
  expect(await page.evaluate(() => writes.length)).toBe(0);
});

test('the unfolded cabinet pages by room and keeps the current book across resizes', async ({page}) => {
  const original = await page.evaluate(() => {
    for (let i = 0; i < 184; i++) {
      const row = document.createElement('template');
      row.dataset.libraryBook = JSON.stringify({
        id: 'fold-' + i, title: '书卷' + i, state: i === 143 ? '在读' : '想读', format: '纸书',
      });
      doc.append(row);
    }
    diaryLibrary.load();
    diaryLibrary.pick();
    return diaryLibrary.metadata();
  });
  const cabinet = page.locator('#libraryGrid .lib-cabinet');
  const current = page.locator('#libraryGrid .lib-card:has([aria-current=true])');
  const pager = page.getByRole('navigation', {name: '书架翻页'});
  await expect(cabinet).toHaveAttribute('data-columns', '3');
  await expect(current).toHaveAttribute('data-id', 'fold-143');
  await expect(pager).toHaveText('1 / 4 页');
  const last = await cabinet.locator('.lib-card').last().getAttribute('data-id');
  await pager.getByRole('button', {name: '下一页书架'}).tap();
  await expect(pager).toHaveText('2 / 4 页');
  await expect(current).toHaveAttribute('data-id', await cabinet.locator('.lib-card').first().getAttribute('data-id'));
  await page.locator('#libraryFocus').getByRole('button', {name: '上一本'}).tap();
  await expect(pager).toHaveText('1 / 4 页');
  await expect(current).toHaveAttribute('data-id', last);
  await expect(page.locator('#library')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  for (const [width,height] of [[748,782],[840,900],[600,600]]) {
    await page.setViewportSize({width,height});
    await expect.poll(() => page.evaluate(() => {
      const bounds = selector => document.querySelector(selector).getBoundingClientRect();
      const wrap = bounds('.lib-wrap'), shelf = bounds('.lib-cabinet');
      return wrap.left >= innerWidth * .04 && innerWidth - wrap.right >= innerWidth * .04 &&
        shelf.left - bounds('#libraryTools').right > innerWidth * .024 &&
        bounds('#libraryFocus').left - shelf.right > innerWidth * .024 &&
        document.querySelector('.lib-cabinet').dataset.columns === '3' &&
        [...document.querySelectorAll('.lib-tier')].every(tier => {
          const box = tier.getBoundingClientRect();
          return Math.abs(box.width - box.height) < .1;
        });
    })).toBe(true);
    await expect(pager).toBeInViewport({ratio: 1});
    await expect(current).toHaveAttribute('data-id', last);
  }
  await expect(cabinet).toHaveAttribute('data-columns', '3');
  await expect(current).toHaveAttribute('data-id', last);
  await expect(pager).toBeInViewport({ratio: 1});
  expect(await page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const main = document.querySelector('#library main');
    const center = box('.lib-cabinet');
    return box('#libraryTools').right <= center.left && center.right <= box('#libraryFocus').left &&
      main.scrollWidth <= main.clientWidth + 1;
  })).toBe(true);
  await page.locator('#libraryTabs [data-state="在读"]').tap();
  await expect(current).toHaveAttribute('data-id', 'fold-143');
  await expect(pager).toBeHidden();
  await expect(page.locator('#libraryGrid .lib-card:not(.lib-dim)')).toHaveCount(1);
  expect(await page.evaluate(() => diaryLibrary.metadata())).toBe(original);
  expect(await page.evaluate(() => writes.length)).toBe(0);
});

test('unfolding with stale WebView screen dimensions restores settings, editing and book creation', async ({page}) => {
  await page.setViewportSize({width:360,height:780});
  await page.addInitScript(()=>{
    // The WebView can keep the outer display size for the entire activity.
    Object.defineProperties(screen,{width:{get:()=>360},height:{get:()=>780}});
  });
  await page.reload();
  const mode=page.locator('#phoneReadingMode');
  const profile=page.locator('#profileTrigger');
  const storage=page.locator('#profileStorage');
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  await expect(mode).toBeDisabled();
  await profile.tap();
  await page.locator('#profileMenu [data-action="open-profile-settings"]').tap();
  await expect(storage).toBeHidden();
  // A rotated cover and the inner display with an IME can have identical
  // viewport sizes. In that case only the native bounds signal changes.
  await page.setViewportSize({width:840,height:370});
  await expect(mode).toBeDisabled();
  await page.evaluate(()=>{
    window.nativeShortSide=840;
    window.dispatchEvent(new Event('gravilog-window-changed'));
  });
  await expect(storage).toBeVisible();
  await page.setViewportSize({width:840,height:880});
  await page.getByRole('button',{name:'关闭设置'}).tap();
  await expect(mode).toBeEnabled();
  await mode.tap();
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable','false');
  await mode.tap();
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable','true');
  await page.setViewportSize({width:840,height:370}); // software keyboard
  await expect(mode).toBeEnabled();
  await profile.tap();
  // Some WebViews report the editor behind a modal as non-editable.
  await page.evaluate(()=>Object.defineProperty(doc,'isContentEditable',{
    configurable:true,get(){return !document.querySelector('#library[open]') && this.contentEditable==='true'}
  }));
  await page.locator('#libraryTrigger').tap();
  await page.locator('#libraryMenuToggle').tap();
  await expect(page.locator('#libraryAdd')).toBeEnabled();
  await page.locator('#libraryAdd').tap();
  await page.locator('#libraryDetail').getByLabel('书名',{exact:true}).fill('从外屏到内屏');
  await page.locator('#libraryDetail button[type=submit]').tap();
  await expect(page.locator('#libraryDetail')).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>writes.length)).toBe(1);
  await page.reload();
  await expect(page.locator('#phoneSave')).toHaveText('已同步');
  await expect.poll(()=>page.evaluate(()=>diaryLibrary.metadata().includes('从外屏到内屏'))).toBe(true);
});

test('book creation asks before leaving reading mode and respects back, cancel and sync locks',async ({page})=>{
  const mode=page.locator('#phoneReadingMode');
  await mode.tap();
  await page.locator('#profileTrigger').tap();
  await page.locator('#libraryTrigger').tap();
  await page.locator('#libraryMenuToggle').tap();
  const add=page.locator('#libraryAdd');
  await add.tap();
  await expect(page.locator('#libraryConfirm')).toBeVisible();
  await page.locator('#libraryCancel').tap();
  await expect(mode).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#libraryDetail')).toBeHidden();
  await page.locator('#libraryMenuToggle').tap();
  await add.tap();
  await page.locator('#libraryAccept').tap();
  await expect(mode).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#libraryDetail')).toBeVisible();
  await page.evaluate(()=>window.gravilogBack());
  await expect(page.locator('#libraryDetail')).toBeHidden();
  await expect(page.locator('#library')).toBeVisible();
  await page.evaluate(()=>lockEditorForSync());
  await expect(add).toBeDisabled();
  await expect(page.locator('#libraryMenuToggle')).toBeHidden();
  await page.evaluate(()=>unlockEditor());
  await expect(add).toBeEnabled();
  await expect(page.locator('#libraryMenuToggle')).toBeVisible();
  await page.evaluate(()=>window.gravilogBack());
  await expect(page.locator('#library')).toBeHidden();
  expect(await page.evaluate(()=>writes.length)).toBe(0);
});

test('fold and unfold recover from stale screen size without dropping the reading preference',async({page})=>{
  await page.evaluate(()=>{
    Object.defineProperties(screen,{width:{get:()=>360},height:{get:()=>780}});
  });
  const mode=page.locator('#phoneReadingMode');
  await mode.tap();
  await page.setViewportSize({width:360,height:780});
  await expect(mode).toBeDisabled();
  await page.setViewportSize({width:840,height:880});
  await expect(mode).toBeEnabled();
  await expect(mode).toHaveAttribute('aria-pressed','true');
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='diary_phone_reading')throw new DOMException('quota','QuotaExceededError');
      write.call(this,key,value);
    };
  });
  await mode.tap();
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable','true');
  await page.setViewportSize({width:360,height:780});
  await expect(mode).toBeDisabled();
  await page.setViewportSize({width:840,height:880});
  await expect(mode).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable','true');
  expect(await page.evaluate(()=>writes.length)).toBe(0);
});

test('Android long diary keeps the IME host stable, saves committed text and restores undo', async ({ page }) => {
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  await page.evaluate(() => {
    const html = Array.from({ length: 1200 }, (_, i) => '<p>长日记第' + i + '段内容</p>').join('');
    displayMountedSnapshot({ doc: html });
    const block = doc.querySelectorAll('p')[530];
    window.originalBlock = block;
    block.scrollIntoView({ block: 'center' });
    doc.focus({ preventScroll: true });
    getSelection().collapse(block.firstChild, block.textContent.length);
    block.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
  });
  await page.waitForFunction(() => isEditorGroup(editWindow));
  await page.evaluate(() => {
    window.originalHost = editorHost();
    window.moved = 0;
    new MutationObserver(() => moved++).observe(originalHost, { childList: true });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'nihao', selectionStart: 5, selectionEnd: 5 });
  expect(await page.evaluate(() => {
    captureLocalDraft();
    return [editorHost() === originalHost, localFile('draft.json')?.doc.includes('nihao') ?? false];
  })).toEqual([true, false]);
  await cdp.send('Input.insertText', { text: '你好' });
  await page.keyboard.insertText('🌱');
  await page.waitForFunction(() => localFile('draft.json')?.doc.includes('你好🌱'));
  expect(await page.evaluate(() => {
    const saved = localFile('draft.json').doc;
    return [originalBlock.parentNode === originalHost, document.activeElement === originalHost,
      moved, saved === editorSnapshotHTML(), saved.includes('editor-group')];
  })).toEqual([true, true, 0, true, false]);
  expect(await page.evaluate(() => {
    doUndo();
    const before = doc.querySelectorAll('p')[530].textContent;
    doRedo();
    return [before, doc.querySelectorAll('p')[530].textContent];
  })).toEqual(['长日记第530段内容', '长日记第530段内容你好🌱']);
});
