// Check the real CSS box model on runners with system Chrome. No browser
// download, server or network access is needed for this release smoke test.
const fs = require('node:fs');
const path = require('node:path');
const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';

test.skipIf(!fs.existsSync(chrome))('desktop shelf and footer fit the same window on the first and last pages', async () => {
  const { chromium } = require('@playwright/test');
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    const root = path.resolve(__dirname, '..');
    const loads = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith('/src/assets/shelf-')) loads.push(url.pathname);
      const file = path.resolve(root, '.' + url.pathname);
      if (url.origin !== 'http://127.0.0.1' ||
          !(file === path.join(root, 'index.html') || file.startsWith(path.join(root, 'src') + path.sep))) {
        return route.abort();
      }
      return route.fulfill({ path: file });
    });
    await page.goto('http://127.0.0.1/index.html');
    await page.evaluate(() => {
      unlockEditor();
      doc.replaceChildren();
      for (let i = 0; i < 201; i++) {
        const record = document.createElement('template');
        record.dataset.libraryBook = JSON.stringify({ id: 'b' + i, title: '书卷' + i, state: '想读', format: '纸书' });
        doc.append(record);
      }
      diaryLibrary.load();
    });
    expect(loads).toEqual([]);
    await page.evaluate(() => {
      diaryLibrary.pick();
    });
    const figures = page.locator('#libraryGrid .lib-sculpture');
    const checkFigures = () => figures.evaluateAll(images => Promise.all(images.map(async img => {
      await img.decode();
      const bounds = img.getBoundingClientRect();
      const tier = img.parentElement.getBoundingClientRect();
      if (bounds.top < tier.top - .5 || Math.abs(bounds.bottom - tier.bottom) > .5) {
        throw new Error('Sculpture must fit in the bay and sit on its shelf');
      }
      const books = [...img.parentElement.querySelectorAll('.lib-card')].map(b => b.getBoundingClientRect());
      return [
        img.getAttribute('src'), img.decoding, getComputedStyle(img).filter,
        books.length, books.every(b => b.left >= bounds.right - .5) ? 'right' :
          books.every(b => b.right <= bounds.left + .5) ? 'left' : 'overlap',
      ];
    })));
    const expected = [
      ['./src/assets/shelf-david.webp', 'async', 'none', 2, 'right'],
      ['./src/assets/shelf-damo.webp?v=met-63176', 'async', 'none', 2, 'left'],
    ];
    expect(await checkFigures()).toEqual(expected);
    const measure = () => page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const main = box('#library main'), cabinet = box('.lib-cabinet'), footer = box('.lib-pages');
      return {
        fits: cabinet.top >= main.top && cabinet.bottom <= footer.top && footer.bottom <= main.bottom + 0.5,
        geometry: [cabinet.x, cabinet.y, cabinet.width, cabinet.height, document.querySelectorAll('.lib-tier').length],
        count: document.querySelectorAll('#libraryGrid .lib-open').length,
      };
    });
    const first = await measure();
    expect(first.fits).toBe(true);
    expect(first.count).toBe(200);
    await page.locator('[aria-label="下一页书架"]').click();
    expect(await measure()).toEqual({ ...first, count: 1 });
    expect(await figures.count()).toBe(0);
    await page.locator('#libraryGrid .lib-open').press('PageUp');
    expect(await measure()).toEqual(first);
    expect(await checkFigures()).toEqual(expected);
  } finally {
    await browser.close();
  }
}, 30000);
