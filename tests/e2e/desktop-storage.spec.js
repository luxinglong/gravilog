const { test, expect } = require('@playwright/test');

async function openDesktop(page) {
  // Storage tests start typing as soon as the journal is ready.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    window.disk = { doc: '<p>start</p>' };
    window.revision = 1;
    window.writes = [];
    window.desktopDiarySync = {
      desktopDrafts: true,
      restore: async () => ({ id: 'test', name: 'test' }),
      readDraft: async () => JSON.parse(sessionStorage.getItem('draft')),
      saveDraft: async (_, draft) => sessionStorage.setItem('draft', JSON.stringify(draft)),
      clearDraft: async () => sessionStorage.removeItem('draft'),
      read: async () => ({ data: new TextEncoder().encode(JSON.stringify(disk)), revision }),
      write: async (_, file, bytes, expected) => {
        if (window.pauseWrite)
          await new Promise((resolve) => {
            window.resumeWrite = resolve;
          });
        if (revision !== expected) return { changed: true };
        window.disk = JSON.parse(new TextDecoder().decode(bytes));
        writes.push(disk.blocks[0].html);
        return { revision: ++window.revision };
      },
    };
  });
  await page.goto('/index.html');
  await page.waitForFunction(() => syncReady && !document.getElementById("journalOpening"));
}

test('a merged conflict supersedes the failed write even after unlocking', async ({ page }) => {
  await openDesktop(page);
  await page.evaluate(async () => {
    disk.doc = '<p>remote</p>';
    revision++;
    doc.innerHTML = '<p>local</p>';
    save();
    await fileWritePromise;
  });
  await page.locator('#mergeEditor').fill('merged');
  await page.locator('[data-action="confirm-merged-conflict"]').click();
  await page.waitForFunction(() => syncReady && !fileWritePending);
  expect(await page.evaluate(() => writes)).toEqual(['<p>merged</p>']);
  expect(await page.evaluate(() => sessionStorage.getItem('draft'))).toBeNull();
});

async function pauseSave(page) {
  await page.evaluate(() => {
    window.pauseWrite = true;
    doc.innerHTML = '<p>A</p>';
    getSelection().collapse(doc.firstChild.firstChild, 1);
    save();
  });
  await page.waitForFunction(() => !!window.resumeWrite);
}
test('an earlier write cannot acknowledge newer input, and close waits for disk', async ({ page }) => {
  await openDesktop(page);
  const status = page.locator('#storStatus');
  await expect(status).toHaveText('已保存');
  await pauseSave(page);
  await expect(status).toHaveText('保存中');
  await page.keyboard.insertText('B');
  expect(
    await page.evaluate(async () => {
      resumeWrite();
      await fileWritePromise;
      return hasPendingSync();
    }),
  ).toBe(true);
  await expect(status).toHaveText('保存中');
  await page.evaluate(() => {
    window.resumeWrite = null;
    window.finished = false;
    window.closing = prepareDiaryClose().then((ok) => (window.finished = ok));
  });
  await page.waitForFunction(() => !!window.resumeWrite);
  expect(await page.evaluate(() => window.finished)).toBe(false);
  expect(
    await page.evaluate(async () => {
      resumeWrite();
      return [await closing, hasPendingSync(), writes.length, writes.at(-1).includes('B')];
    }),
  ).toEqual([true, false, 2, true]);
  await expect(status).toHaveText('已保存');
});

test('a conflict while typing preserves the last keystroke and cancels stale timers', async ({ page }) => {
  await openDesktop(page);
  await pauseSave(page);
  await page.keyboard.insertText('B');
  await page.evaluate(async () => {
    window.pauseWrite = false;
    revision++;
    resumeWrite();
    await fileWritePromise;
  });
  await expect(page.locator('#mergeEditor')).toHaveText('AB');
  expect(await page.evaluate(() => JSON.parse(sessionStorage.draft).doc)).toContain('B');
  await page.locator('[data-action="resolve-mount-conflict"][data-source="remote"]').click();
  await page.waitForFunction(() => syncReady);
  expect(await page.evaluate(() => [!!saveTimer, !!localSaveTimer, !!latestFileSnapshot, writes.length])).toEqual([
    false,
    false,
    false,
    0,
  ]);
});

test('desktop recovery survives reload without localStorage capacity', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key === 'diary_doc') throw new DOMException('full', 'QuotaExceededError');
      return set.call(this, key, value);
    };
  });
  await openDesktop(page);
  await page.keyboard.insertText('恢复草稿');
  await page.waitForFunction(() => sessionStorage.draft, null, { timeout: 3000 });
  // Simulate termination before the linked directory has acknowledged the write.
  await page.evaluate(() => (window.pauseWrite = true));
  await page.reload();
  await expect(page.locator('#mergeEditor')).toContainText('恢复草稿');
});

test('when both storage locations fail closing is blocked and retry keeps the live draft', async ({ page }) => {
  page.on('dialog', (dialog) => dialog.dismiss());
  await openDesktop(page);
  await page.evaluate(() => {
    desktopDiarySync.saveDraft = async () => {
      throw new Error('local quota');
    };
    desktopDiarySync.write = async () => {
      throw new Error('offline');
    };
  });
  await page.keyboard.insertText('仍在内存');
  await expect(page.locator('#storStatus')).toHaveText('未保存');
  expect(await page.evaluate(() => prepareDiaryClose())).toBe(false);
  await page.locator('#mountPrimary').click();
  await expect(page.locator('#mergeEditor')).toContainText('仍在内存');
});

test('large conflict comparisons bound memory and preserve matching sections', async ({ page }) => {
  await openDesktop(page);
  expect(
    await page.evaluate(() => {
      const items = Array.from({ length: 12000 }, (_, i) => ({ text: String(i) }));
      const other = [...items];
      other[4] = { text: 'one' };
      other[11996] = { text: 'two' };
      const matches = matchedBlockIndexes(items, other);
      return [matches.size, matches.has(4), matches.has(11996), matches.has(7000)];
    }),
  ).toEqual([11998, false, false, true]);
});

test('new saves reach recovery even while the previous directory write is blocked', async ({ page }) => {
  await openDesktop(page);
  await pauseSave(page);
  await page.keyboard.insertText('B');
  await page.evaluate(() => flushEditorDraft());
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.draft).doc)).toContain('B');
  expect(
    await page.evaluate(async () => {
      window.pauseWrite = false;
      resumeWrite();
      await fileWritePromise;
      return [writes.length, writes.at(-1).includes('B'), hasPendingSync(), sessionStorage.getItem('draft')];
    }),
  ).toEqual([2, true, false, null]);
});

test('a stale web cache cannot overwrite the file after a quota failure and successful sync', async ({ page }) => {
  await page.goto('/index.html');
  expect(
    await page.evaluate(async () => {
      unlockEditor();
      saveLocalSnapshot({ doc: '<p>old</p>' });
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'diary_doc') throw new DOMException('quota', 'QuotaExceededError');
        return set.call(this, key, value);
      };
      const draft = trySaveLocalSnapshot({ doc: '<p>new</p>' });
      const retained = localStorage.diary_doc;
      let disk;
      fileHandle = {
        createWritable: async () => ({
          write: async (data) => {
            disk = JSON.parse(data);
          },
          close: async () => {},
        }),
      };
      fileWritable = true;
      queueFileWrite(draft);
      await fileWritePromise;
      localSnapshotCache = null;
      return [retained, decideMountSnapshot(getLocalSnapshot(), migrateSnapshot(disk)).action];
    }),
  ).toEqual(['<p>old</p>', 'remote']);
});

test('a large desktop diary writes every paragraph and reloads without runtime wrappers', async ({ page }) => {
  await openDesktop(page);
  await page.evaluate(() => {
    loadDiaryDocument(Array.from({length: 420}, (_, i) => '<p>段落' + i + '</p>').join(''));
    resetUndoHistory();
    doc.focus();
    getSelection().collapse(doc.children[280].firstChild, 5);
  });
  await page.waitForFunction(() => !!editWindow);
  await page.keyboard.insertText('已保存');
  await page.waitForFunction(() => sessionStorage.getItem('draft')?.includes('已保存'));
  const saved = await page.evaluate(async () => {
    const recovery = JSON.parse(sessionStorage.getItem('draft')).doc;
    flushEditorDraft();
    await fileWritePromise;
    const written = JSON.stringify(disk);
    await mountNativeLocation(directoryHandle);
    return [disk.blocks.length, recovery.includes('diary-edit-window'), written.includes('diary-edit-window'),
      doc.querySelectorAll('p')[280].textContent, doc.querySelectorAll('p')[419].textContent, hasPendingSync()];
  });
  expect(saved).toEqual([420, false, false, '段落280已保存', '段落419', false]);
});

test('IME candidates stay out of timed drafts and committed text reaches disk on close', async ({ page }) => {
  await openDesktop(page);
  await page.keyboard.insertText('前文');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
  await page.evaluate(async () => {
    captureLocalDraft(); // Simulate the deadline for the preceding word.
    await draftTail;
  });
  expect(await page.evaluate(() => sessionStorage.getItem('draft'))).toBeNull();
  await cdp.send('Input.insertText', { text: '你' });
  await expect.poll(() => page.evaluate(() => sessionStorage.draft)).toContain('前文你');
  expect(await page.evaluate(() => prepareDiaryClose())).toBe(true);
  expect(await page.evaluate(() => [writes.length, disk.stats.dailyChars[todayStr()]])).toEqual([1, 3]);
  expect(await page.evaluate(() => writes[0])).toContain('前文你');
});

test('finishing a slow write does not force a timed recovery checkpoint into the directory', async ({ page }) => {
  await openDesktop(page);
  await pauseSave(page);
  await page.keyboard.insertText('B');
  expect(await page.evaluate(async () => {
    captureLocalDraft();
    await draftTail;
    window.pauseWrite = false;
    resumeWrite();
    await fileWritePromise;
    return [writes.length, hasPendingSync(), JSON.parse(sessionStorage.draft).doc.includes('B')];
  })).toEqual([1, true, true]);
  expect(await page.evaluate(() => prepareDiaryClose())).toBe(true);
  expect(await page.evaluate(() => writes.at(-1))).toContain('B');
});

test('keyboard formatting shares a directory write and the worker records the matching baseline', async ({ page }) => {
  await openDesktop(page);
  const workers = [];
  page.on('worker', worker => workers.push(worker.url()));
  await page.evaluate(() => {
    doc.innerHTML = '<h2>标题</h2>';
    getSelection().collapse(doc.firstChild.firstChild, 2);
  });
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('正文');
  expect(await page.evaluate(() => [fileWritePending, !!saveTimer, writes.length])).toEqual([false, true, 0]);
  expect(await page.evaluate(() => prepareDiaryClose())).toBe(true);
  expect(workers.filter(url => url.endsWith('/diary-encoder.js'))).toHaveLength(1);
  expect(await page.evaluate(() => [
    writes.length, disk.blocks.at(-1).html.includes('正文'),
    getLastSyncedSnapshot().fingerprint === snapshotSyncFingerprint(getLocalSnapshot()),
  ])).toEqual([1, true, true]);
});

test('an unavailable background encoder falls back to a complete directory save', async ({ page }) => {
  await openDesktop(page);
  await page.evaluate(() => {
    window.Worker = class { constructor() { throw new Error('worker disabled'); } };
  });
  await page.keyboard.insertText('保留');
  expect(await page.evaluate(() => prepareDiaryClose())).toBe(true);
  expect(await page.evaluate(() => writes.at(-1))).toContain('保留');
  expect(await page.evaluate(() => getLastSyncedSnapshot().fingerprint === snapshotSyncFingerprint(getLocalSnapshot()))).toBe(true);
});

test('profile-only changes survive a desktop write and refresh without editing diary text', async ({ page }) => {
  await openDesktop(page);
  await page.evaluate(() => openProfileSettings());
  await page.locator('#profileUsername').fill('春天');
  await page.locator('#profileNameForm button').click();
  await page.waitForFunction(() => !fileWritePending && disk.profile?.username === '春天');
  expect(await page.evaluate(() => [disk.stats.editDates, disk.blocks[0].html])).toEqual([[], '<p>start</p>']);
  await page.locator('#profileAvatarFile').setInputFiles({
    name:'avatar.png',mimeType:'image/png',
    buffer: await page.locator('#profileSettings .profile-face').screenshot(),
  });
  await page.waitForFunction(() => !!disk.profile.avatar && !fileWritePending);
  await page.locator('.profile-settings-close').click();
  await page.evaluate(() => {
    disk.profile.username = '夏天';
    disk.profile.usernameAt++;
    revision++;
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('#profileName')).toHaveText('夏天');
  await page.evaluate(() => openProfileSettings());
  await page.locator('#profileAvatarRemove').click();
  await page.waitForFunction(() => !fileWritePending && disk.profile.avatar === '');
  expect(await page.evaluate(() => [disk.profile.username, disk.blocks[0].html, mountConflict])).toEqual(['夏天','<p>start</p>',null]);
});
