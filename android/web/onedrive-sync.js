// The base is the fully hydrated document for exactly one OneDrive revision.
// Never infer a common ancestor from device clocks or from the global WebView cache.
const oneDriveSync = (() => {
  let base = null;
  let failure = '';
  let attempts = 0;
  let checking = false;

  function succeeded() {
    failure = '';
    attempts = 0;
    checking = false;
    updateStorStatus(fileWritable);
  }

  function failed(error) {
    checking = false;
    failure = error.message || '暂时无法连接 OneDrive。';
    updateStorStatus(fileWritable);
  }

  async function accept(handle, snapshot) {
    if (!handle.revision) throw new Error('缺少 OneDrive 文件版本。');
    const next = { id: handle.id, revision: handle.revision, snapshot: normalizeSnapshot(snapshot) };
    await desktopDirectoryAPI.saveBase(handle.id, next);
    base = next;
    succeeded();
  }

  async function forgetBase(id) {
    if (base?.id === id) base = null;
    await desktopDirectoryAPI.saveBase(id, null);
  }

  async function restore(handle, draft) {
    const cached = await desktopDirectoryAPI.readBase(handle.id);
    if (!cached || cached.id !== handle.id || !cached.revision || typeof cached.snapshot?.doc !== 'string') return false;
    base = cached;
    const pending = draft && snapshotsDiffer(draft, cached.snapshot);
    directoryHandle = nativeSyncDirectory(handle, cached.revision);
    fileWritable = true;
    checking = true;
    displayMountedSnapshot(pending ? draft : cached.snapshot);
    if (!pending) {
      if (draft) await clearRecoveryDraft(handle.id);
      rememberSyncedSnapshot(cached.snapshot);
    }
    setPendingSync(!!pending);
    unlockEditor();
    if (pending) queueFileWrite(draft);
    else setTimeout(() => window.gravilogCheckFolder(), 0);
    return true;
  }

  function cachedCanvases(id) {
    if (base?.id !== id || !base.snapshot.doc.includes('data-canvas-scene')) return null;
    return snapshotToV2(base.snapshot).assets;
  }

  function blocks(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const values = Array.from(tpl.content.childNodes, node => node.outerHTML);
    // Don't silently drop free text, comments or markup changed by the parser.
    return values.join('') === html ? values : null;
  }

  // Represent each side by one conservative changed range. Multiple edits
  // spanning the other side's work require review rather than a guessed diff.
  function change(before, after) {
    let start = 0, end = before.length, tail = after.length;
    while (start < end && start < tail && before[start] === after[start]) start++;
    while (start < end && start < tail && before[end - 1] === after[tail - 1]) { end--; tail--; }
    const insert = after.slice(start, tail);
    // A move or a repeated boundary makes the affected paragraph ambiguous.
    const originals = new Set(before);
    if (insert.some(value => originals.has(value))) return null;
    const kept = new Set([...before.slice(0, start), ...before.slice(end)]);
    if (before.slice(start, end).some(value => kept.has(value))) return null;
    return { start, end, insert };
  }

  function mergeBody(original, left, right) {
    if (left === right || right === original) return left;
    if (left === original) return right;
    const [before, local, remote] = [original, left, right].map(blocks);
    if (!before || !local || !remote) return null;
    const a = change(before, local), b = change(before, remote);
    if (!a || !b) return null;
    // Templates hold task/library state, and canvas IDs must remain unique.
    if ([...a.insert, ...b.insert].some(html => /<template\b|data-(?:canvas|task)-id/i.test(html))) return null;
    if (a.start === before.length && b.start === before.length) {
      const added = [...b.insert, ...a.insert];
      if (new Set(added).size !== added.length || !added.every(html => /^<p[ >]/i.test(html))) return null;
      return original + added.join('');
    }
    const [first, second] = a.start < b.start ? [a, b] : [b, a];
    if (first.start === second.start || first.end > second.start) return null;
    return [...before.slice(0, first.start), ...first.insert, ...before.slice(first.end, second.start),
      ...second.insert, ...before.slice(second.end)].join('');
  }

  function mergeCalendar(original, left, right, resolve) {
    const index = todos => {
      const entries = Object.entries(todos).flatMap(([date, items]) => items.map(item => [item.id, { date, item }]));
      const result = new Map(entries);
      return result.size === entries.length ? result : null;
    };
    const [old, local, remote] = [original, left, right].map(index);
    if (!old || !local || !remote) return null;
    const result = {};
    for (const id of new Set([...old.keys(), ...local.keys(), ...remote.keys()])) {
      const previous = JSON.stringify(old.get(id));
      const a = JSON.stringify(local.get(id)), b = JSON.stringify(remote.get(id));
      let entry = a === previous ? remote.get(id) : local.get(id);
      if (a !== b && a !== previous && b !== previous) {
        if (!resolve) return null;
        entry = resolve(id, local.get(id), remote.get(id));
      }
      if (entry) (result[entry.date] ??= []).push(entry.item);
    }
    return result;
  }

  // If the same event changed on both devices, let the user choose the
  // conflicting entry. Preserve unrelated calendar edits on either side.
  function reviewCalendar(handle, local, remote) {
    document.getElementById('phoneCalendarConflict')?.remove();
    if (base?.id !== handle.id) return null;
    const panel = document.createElement('fieldset');
    panel.id = 'phoneCalendarConflict';
    const legend = document.createElement('legend');
    legend.textContent = '请选择冲突日程要保留的版本';
    panel.append(legend);
    const choices = new Map();
    const describe = entry => {
      if (!entry) return '已删除';
      const { date, item } = entry;
      const time = [Math.floor(item.start / 60), item.start % 60].map(n => String(n).padStart(2, '0')).join(':');
      return date + ' ' + time + ' · ' + item.duration + ' 分钟 · ' + item.category + ' · ' + item.text;
    };
    const preview = mergeCalendar(base.snapshot.todos, local.todos, remote.todos, (id, a, b) => {
      const select = document.createElement('select');
      select.setAttribute('aria-label', '冲突日程 ' + (choices.size + 1));
      select.add(new Option('请选择日程版本', ''));
      select.add(new Option('手机 · ' + describe(a), 'local'));
      select.add(new Option('云端 · ' + describe(b), 'remote'));
      panel.append(select);
      choices.set(id, select);
    });
    if (!preview) return null;
    if (choices.size) document.getElementById('mergeView').prepend(panel);
    const original = base.snapshot.todos;
    return () => {
      for (const select of choices.values()) {
        if (!select.value) { select.focus(); return null; }
      }
      return mergeCalendar(original, local.todos, remote.todos,
        (id, a, b) => choices.get(id).value === 'local' ? a : b);
    };
  }

  function merge(original, local, remote) {
    if (!snapshotsDiffer(local, remote) || !snapshotsDiffer(original, local)) return remote;
    if (!snapshotsDiffer(original, remote)) return local;
    const doc = mergeBody(original.doc, local.doc, remote.doc);
    const todos = mergeCalendar(original.todos, local.todos, remote.todos);
    if (doc === null || !todos) return null;
    return { doc, todos, profile: mergeProfiles(local.profile, remote.profile), dates: mergeDates(local, remote), stats: mergeStats(local, remote), savedAt: new Date().toISOString() };
  }

  async function reconcile(handle, local) {
    // Read into a separate handle. A failed download or intervening keystroke
    // must never give an old draft permission to overwrite a new revision.
    const candidate = nativeSyncDirectory(handle);
    const remote = await readSnapshotFromDirectoryHandle(candidate, { requireDiary: true });
    if (handle !== directoryHandle || !syncReady || composingStats || latestFileSnapshot || localSaveTimer ||
        saveTimer || draftTarget !== local) return false;
    const merged = base?.id === handle.id && base.revision === handle.revision
      ? merge(base.snapshot, local, remote) : null;
    directoryHandle = candidate;
    if (!merged) {
      showMountConflict(local, remote);
      return false;
    }
    if (!snapshotsDiffer(merged, remote)) {
      lockEditorForSync();
      try {
        await applyMountedSnapshot(remote, false);
        unlockEditor();
        return true;
      } catch (error) {
        showMountConflict(local, remote);
        throw error;
      }
    }
    // Only advance the base after the combined draft is durable. A later
    // retry must include both sides even if the app closes before upload.
    if (snapshotsDiffer(merged, local)) displayMountedSnapshot(merged);
    await stageResolution(candidate, merged, remote);
    return false; // Retry the pending write with backoff and the new revision.
  }

  async function stageResolution(candidate, merged, remote) {
    latestFileSnapshot = merged;
    await persistDesktopDraft(merged);
    if (unsavedRecovery) throw new Error('未能保存合并草稿，请导出备份。');
    await accept(candidate, remote);
  }

  return {
    accept, cachedCanvases, forgetBase, restore, reconcile, stageResolution, reviewCalendar, failed, succeeded, merge,
    retryDelay: () => Math.min(120000, 3000 * 2 ** Math.min(6, attempts++)),
    get failure() { return failure; },
    get checking() { return checking; },
  };
})();
