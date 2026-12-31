// Run npm run serve, then node scripts/benchmark-windows-input.cjs [url ...].
// Each origin gets a fresh, offline Chromium context and a synthetic desktop diary.
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');

const urls = process.argv.slice(2);
if (!urls.length) urls.push('http://127.0.0.1:8765');
const repeats = Number(process.env.INPUT_SAMPLES || 20);
const sizes = (process.env.INPUT_BLOCKS || '100,2000,10000').split(',').map(Number);

function percentile(rows, key, p) {
  const sorted = rows.map((row) => row[key]).sort((a, b) => a - b);
  return +sorted[Math.ceil(sorted.length * p) - 1].toFixed(2);
}

async function measure(browser, url, count, position) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === new URL(url).origin) return route.continue();
    return route.abort();
  });
  await page.addInitScript(() => {
    window.gravilogWindows = { versionInfo: async () => ({ version: 'test', notes: [] }) };
    window.desktopDiarySync = {
      desktopDrafts: true,
      restore: async () => null,
      saveDraft: async () => {},
      clearDraft: async () => {},
    };
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(new URL('/index.html', url).href);
  await page.evaluate(() => typeof journalStartup !== 'undefined' ? journalStartup : null);
  await page.addStyleTag({ url: '/scripts/windows/titlebar.css' });
  await page.addScriptTag({ url: '/scripts/windows/settings.js' });
  await page.evaluate(
    ({ count, position }) => {
      unlockEditor();
      directoryHandle = { id: 'benchmark', nativeSync: true };
      storageMode = 'directory';
      const paragraph =
        '<p><span data-written-on="' +
        todayStr() +
        '">今天的日记，写了一些文字用于复现长文输入和回车卡顿的情况。更多内容需要同时跟踪。</span></p>';
      loadDiaryDocument(paragraph.repeat(count));
      renderAllContent();
      resetUndoHistory();
      doc.focus();
      const target = doc.querySelectorAll('p')[position === 'middle' ? Math.floor(count / 2) : count - 1];
      target.scrollIntoView({ block: 'center' });
      getSelection().collapse(target.firstChild.firstChild, target.textContent.length);
      window.samples = [];
      let pending;
      window.addEventListener(
        'keydown',
        (event) => {
          pending = { key: event.key, start: performance.now(), queued: performance.now() - event.timeStamp };
        },
        true,
      );
      window.addEventListener('input', () => {
        if (!pending) return;
        const row = pending;
        pending = null;
        row.edit = performance.now() - row.start;
        samples.push(row);
        // This is a frame opportunity, not a hardware display timestamp.
        requestAnimationFrame(() => {
          row.frame = performance.now() - row.start;
        });
      });
    },
    { count, position },
  );
  const client = await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  const cpu = async () =>
    (await client.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const rounds = 5;
  const burst = 'typing';
  for (let i = 0; i < rounds; i++) {
    await page.waitForTimeout(550); // pause across the recovery draft deadline
    await page.keyboard.press('a');
    await page.keyboard.type(burst);
  }
  await page.waitForTimeout(100);
  const start = await cpu();
  for (let i = 0; i < repeats; i++) {
    await page.keyboard.press('x');
    await page.waitForTimeout(24);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(24);
  }
  const cpuPerPair = (((await cpu()) - start) * 1000) / repeats;
  const ime = [];
  for (let i = 0; i < 10; i++) {
    const row = {};
    for (const text of ['n', 'ni', 'niha', 'nihao', '你好']) {
      await page.waitForTimeout(24);
      const begin = performance.now();
      if (text === '你好') await client.send('Input.insertText', { text });
      else
        await client.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
      row[text] = performance.now() - begin;
    }
    ime.push(row);
  }
  await page.waitForTimeout(100);
  const result = await page.evaluate(() => {
    const text = doc.textContent;
    const box = getCursorBlock().getBoundingClientRect();
    const bounds = doc.getBoundingClientRect();
    return {
      samples,
      paragraphs: doc.querySelectorAll('p').length,
      text: text.replace(/[^a-z]/g, ''),
      committed: getCursorBlock().textContent,
      visible: box.bottom >= bounds.top && box.top <= bounds.bottom,
    };
  });
  await page.close();
  assert.deepEqual(errors, []);
  assert.equal(result.paragraphs, count + repeats);
  assert.equal(result.text, ('a' + burst).repeat(rounds) + 'x'.repeat(repeats));
  assert.equal(result.committed, '你好'.repeat(ime.length));
  assert.equal(result.visible, true);
  assert.equal(result.samples.length, result.text.length + repeats);
  const stats = {};
  for (const [label, keys] of Object.entries({ resume: 'a', burst, typing: 'x', enter: 'Enter' })) {
    const rows = result.samples.filter((s) => (label === 'burst' ? burst.includes(s.key) : s.key === keys));
    stats[label] = {
      n: rows.length,
      editP50: percentile(rows, 'edit', 0.5),
      editP95: percentile(rows, 'edit', 0.95),
      queueP95: percentile(rows, 'queued', 0.95),
      frameP50: percentile(rows, 'frame', 0.5),
      frameP95: percentile(rows, 'frame', 0.95),
    };
  }
  // IME includes the automation protocol round trip, unlike in-page editP50.
  const imeRoundtripP50 = Object.fromEntries(Object.keys(ime[0]).map((k) => [k, percentile(ime, k, 0.5)]));
  console.log(JSON.stringify({ url, count, position, cpuPerPair: +cpuPerPair.toFixed(2), ...stats, imeRoundtripP50 }));
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE_PATH });
  try {
    for (const size of sizes) {
      for (const position of size > 100 ? ['middle', 'end'] : ['end']) {
        for (const url of urls) await measure(browser, url, size, position);
      }
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
