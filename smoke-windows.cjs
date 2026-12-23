const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');

async function smoke() {
  const temp = process.env.RUNNER_TEMP;
  const profile = fs.mkdtempSync(path.join(temp, 'profile-'));
  const root = fs.realpathSync(fs.mkdtempSync(path.join(temp, 'diary-')));
  const { dev, ino } = fs.statSync(root);
  const file = path.join(root, 'diary.json');
  fs.writeFileSync(file, JSON.stringify({ doc: '<p>Text</p>'.repeat(500) }));
  fs.writeFileSync(path.join(profile,'sync-directory.json'), JSON.stringify({ root, dev, ino }));
  const app = spawn(path.join(temp,'Gravilog','Gravilog.exe'), [
    '--user-data-dir=' + profile, '--remote-debugging-port=0', '--disable-gpu',
  ], {stdio:'inherit'});
  try {
    const active = path.join(profile,'DevToolsActivePort');
    for (let i=0; i<150 && !fs.existsSync(active); i++) await delay(200);
    const port = parseInt(fs.readFileSync(active,'utf8'), 10);
    const browser = await chromium.connectOverCDP('http://127.0.0.1:'+port);
    const context = browser.contexts()[0];
    const page = context.pages()[0] || await context.waitForEvent('page',{timeout:15000});
    page.on('pageerror', e=>console.error(e.message));
    page.on('console', m=>{if (m.type()==='warning')console.log(m.text().slice(0,180))});
    await page.waitForFunction(()=>window.location.href==='gravilog://app/index.html' && typeof syncReady!=='undefined' && syncReady,null,{timeout:20000});
    assert.equal(await page.evaluate(async ()=>(await gravilogWindows.versionInfo()).version),'0.2.20');
    await page.evaluate(()=>{
      doc.focus();
      getSelection().collapse(doc.lastChild.firstChild,4);
    });
    await page.waitForFunction(()=>!!editWindow,null,{timeout:10000});
    const cdp=await context.newCDPSession(page);
    await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
    await delay(550);
    await cdp.send('Input.insertText',{text:'中文输入'});
    await page.waitForFunction(()=>!!latestFileSnapshot && latestFileSnapshot.doc.includes('中文输入'),null,{timeout:10000});
    const encoder=page.waitForEvent('worker',{predicate:w=>w.url().endsWith('/diary-encoder.js'),timeout:15000});
    await Promise.all([encoder,page.evaluate(()=>flushEditorDraft())]);
    assert.equal(await page.evaluate(async()=>{await fileWritePromise;return !hasPendingSync() && getLastSyncedSnapshot().fingerprint===snapshotSyncFingerprint(getLocalSnapshot())}),true);
    const saved=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(saved.blocks.length,500);
    assert.match(saved.blocks.at(-1).html,/中文输入/);
    assert.equal(await page.evaluate(()=>prepareDiaryClose()),true);
    await browser.close();
    console.log('Verified installed 0.2.20, IME, 500 blocks, worker, native save, fingerprint and close.');
  } finally {app.kill();}
}
smoke().catch(e=>{console.error(e);process.exit(1)});
