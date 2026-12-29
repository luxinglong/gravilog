// Shared by Android and desktop. A caller must first establish a common base.
const journalMerge = (() => {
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
    // Several disjoint edits can span each other. Only merge by identity
    // when each unique, stable paragraph ID is present in the same order.
    if (before.length === local.length && before.length === remote.length) {
      const id = html => /^<p\b[^>]*?\sdata-block-id="([\w-]+)"/i.exec(html)?.[1];
      const ids = before.map(id);
      if (new Set(ids).size === ids.length && ids.every((key, i) =>
          key && id(local[i]) === key && id(remote[i]) === key) &&
          ![...local,...remote].some(html => /data-(?:task|canvas)-id/i.test(html))) {
        const result = [];
        for (let i = 0; i < before.length; i++) {
          if (local[i] !== before[i] && remote[i] !== before[i] && local[i] !== remote[i]) return null;
          result.push(local[i] === before[i] ? remote[i] : local[i]);
        }
        return result.join('');
      }
    }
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

  function merge(original, local, remote) {
    if (!snapshotsDiffer(local, remote) || !snapshotsDiffer(original, local)) return remote;
    if (!snapshotsDiffer(original, remote)) return local;
    const doc = mergeBody(original.doc, local.doc, remote.doc);
    const todos = mergeCalendar(original.todos, local.todos, remote.todos);
    if (doc === null || !todos) return null;
    return { doc, todos, profile: mergeProfiles(local.profile, remote.profile), dates: mergeDates(local, remote), stats: mergeStats(local, remote), savedAt: new Date().toISOString() };
  }

  return { merge, mergeCalendar };
})();
