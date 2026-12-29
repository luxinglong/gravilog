const { test, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { tmpdir } = require('node:os');
const origin = 'https://appassets.androidplatform.net/app/';
let stage;

test.use({viewport:{width:390,height:850},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
test.beforeAll(()=>{
  stage=mkdtempSync(path.join(tmpdir(),'gravilog-pages-'));
  execFileSync(process.execPath,[path.resolve('scripts/stage-android-web.mjs'),stage]);
});
test.afterAll(()=>rmSync(stage,{recursive:true,force:true}));

function fixture({count,legacy,split}){
  const hash = data => createHash('sha256').update(data).digest('hex');
  const files={};
  const root={format:'gravilog-journal',version:3,journal:'d'.repeat(32),savedAt:'2026-05-10T05:30:00Z',parents:[],parts:[],pages:[]};
  const add=section=>{
    const bytes=Buffer.from(JSON.stringify(section));
    const id=hash(bytes);
    files[id]=bytes.toString('base64');
    root.parts.push({hash:id,size:bytes.length});
  };
  for(let i=0;i<count;i++){
    const month=(2020+Math.floor(i/12))+'-'+String(1+i%12).padStart(2,'0');
    const text='<p data-block-id="p'+i+'" data-written-on="'+month+'-01">日记第'+i+'页</p>';
    add({kind:'body',month,value:text});
    root.pages.push(month);
  }
  if(split){
    add({kind:'body',month:'2026-02',value:'<p>跨页'});
    add({kind:'body',month:'2026-02',value:'完整</p><script>window.injected=1</script><img src="https://example.invalid/i">'});
    root.pages.push('2026-02','+');
  }
  add({kind:'calendar',value:{}});
  add({kind:'writing',value:{dates:[],stats:{}}});
  add({kind:'profile',value:null});
  if(legacy)delete root.pages;
  root.checksum=hash(JSON.stringify(root));
  return {files,root};
}

async function open(page,options={}){
  const config={count:24,reading:true,delay:0,...options};
  await page.route(origin+'**',route=>route.fulfill({path:path.join(stage,route.request().url().slice(origin.length).split('?')[0])}));
  await page.addInitScript(({files,root,config})=>{
    const folder={id:'onedrive-'+'a'.repeat(64),name:'云盘测试'};
    if (config.reading) localStorage.setItem('diary_phone_reading','1');
    window.GravilogDevice={setDarkMode(){},isFoldable:()=>false};
    window.requests=[];
    window.calls=[];
    window.rev='r1';
    window.writes=[];
    window.times={start:performance.now()};
    window.GravilogDiary={
      readFile(_,name){return JSON.stringify({data:sessionStorage[name]||null});},
      writeFile(_,name,data){sessionStorage[name]=data;return '{}';},
      clearDraft(){sessionStorage.removeItem('draft.json')},
    };
    const parts=root.parts.map(ref=>ref.hash);
    const encode=obj=>btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
    window.GravilogOneDrive={
      configured:()=>true,supportsPartBatch:()=>!config.serial,
      request(tag,operation,json){
        const args=JSON.parse(json);
        calls.push(operation);
        const reply=result=>setTimeout(()=>window.gravilogOneDriveResult(tag,JSON.stringify(result)),operation==='restore'?0:config.delay);
        if(operation==='restore')return reply(folder);
        if(operation==='revision')return reply({revision:rev});
        if(operation==='write'){writes.push(args.path);return reply({error:'禁止写入'});}
        if(args.path==='diary.json'){
          times.root=performance.now();
          return reply({data:encode(root),revision:rev});
        }
        const get=hash=>{
          const n=parts.indexOf(hash);
          requests.push(n);
          if(n===config.fail && requests.filter(i=>i===n).length===1)
            return {error:'传输中断',retryable:true,retryAfterMs:config.throttle||0};
          if(n===config.broken)return {data:btoa('wrong')};
          return {data:files[hash]};
        };
        if(operation==='parts')return reply({parts:args.refs.map(ref=>get(ref.hash))});
        if(operation==='read')return reply(get(args.path.slice(6,-5)));
        return reply({error:'未知操作'});
      }
    };
  },{...fixture(config),config});
  await page.goto(origin+'index.html');
}

test('cold reading fetches one page, supports month jump and never saves a partial snapshot',async({page})=>{
  await open(page);
  const reader=page.locator('#cloudPages');
  await expect(reader.locator('article')).toHaveText('日记第23页');
  expect(await page.evaluate(()=>[requests,!!sessionStorage['base.json'],syncReady,doc.isContentEditable,writes]))
    .toEqual([[23],false,false,false,[]]);
  await reader.locator('select').selectOption('3');
  await expect(reader.locator('article')).toHaveText('日记第3页');
  await reader.locator('[data-next]').click();
  await expect(reader.locator('article')).toHaveText('日记第4页');
  await reader.locator('[data-prev]').click();
  await expect(reader.locator('article')).toHaveText('日记第3页');
  expect(await page.evaluate(()=>requests)).toEqual([23,3,4]);
  await reader.locator('[data-mode]').click();
  await expect(reader).toHaveCount(0);
  await expect(page.locator('#doc p')).toHaveCount(24);
  expect(await page.evaluate(()=>[requests.length,!!sessionStorage['base.json'],syncReady,writes])).toEqual([27,true,true,[]]);
  await page.evaluate(()=>openProfileSettings());
  await page.locator('#phoneBrowsePages').click();
  await expect(reader.locator('article')).toHaveText('日记第23页');
  await reader.locator('[data-close]').click();
  await expect(reader).toHaveCount(0);
  expect(await page.evaluate(()=>[requests.length,syncReady,writes])).toEqual([27,true,[]]);
});

test('old v3 indexes work by page and a changed cloud root blocks adoption of stale pages',async({page})=>{
  await open(page,{legacy:true});
  await expect(page.locator('#cloudPages article')).toHaveText('日记第0页');
  await page.evaluate(()=>{rev='r2'});
  await page.locator('#cloudPages [data-mode]').click();
  await expect(page.locator('#cloudPages')).toHaveCount(0);
  await expect(page.locator('#mountMsg')).toContainText('不完整');
  expect(await page.evaluate(()=>[syncReady,doc.isContentEditable,!!sessionStorage['base.json'],writes])).toEqual([false,false,false,[]]);
});

test('split HTML is assembled only for its page and inert previews cannot run scripts',async({page})=>{
  await open(page,{split:true});
  await expect(page.locator('#cloudPages article')).toHaveText('跨页完整〔图片〕');
  expect(await page.evaluate(()=>[requests,!!window.injected])).toEqual([[24,25],false]);
  await page.evaluate(()=>gravilogBack());
  await expect(page.locator('#cloudPages')).toHaveCount(0);
  expect(await page.evaluate(()=>[syncReady,writes,!!sessionStorage['base.json']])).toEqual([false,[],false]);
});

test('editing mode auto-completes and retries only the interrupted part',async({page})=>{
  await open(page,{reading:false,fail:2});
  await expect(page.locator('#doc p')).toHaveCount(24);
  const result=await page.evaluate(()=>({total:requests.length,retried:requests.filter(n=>n===2).length,
    batches:calls.filter(c=>c==='parts').length,ready:syncReady}));
  expect(result).toMatchObject({total:28,retried:2,ready:true});
  expect(result.batches).toBeLessThan(11);
});

test('a corrupt part cannot advance the offline base or authorize editing',async({page})=>{
  await open(page,{reading:false,broken:3});
  await expect(page.locator('#mountMsg')).toContainText('不完整');
  expect(await page.evaluate(()=>[syncReady,doc.isContentEditable,!!sessionStorage['base.json'],writes]))
    .toEqual([false,false,false,[]]);
});

test('server cooldown prevents an immediate retry and preserves the successful downloads',async({page})=>{
  await open(page,{reading:false,fail:2,throttle:6000});
  await expect(page.locator('#mountMsg')).toContainText('传输中断');
  expect(await page.evaluate(()=>[requests.slice().sort((a,b)=>a-b),writes,!!sessionStorage['base.json']]))
    .toEqual([[0,1,2,3,23],[],false]);
});

test('a pending draft bypasses page preview and receives the ordinary full conflict flow',async({page})=>{
  await page.addInitScript(()=>{
    sessionStorage['draft.json']=btoa(JSON.stringify({doc:'<p>offline draft</p>'}));
  });
  await open(page);
  await expect(page.locator('#mergeLocal')).toContainText('offline draft');
  await expect(page.locator('#mergeRemote')).toContainText('日记第23页');
  await expect(page.locator('#cloudPages')).toHaveCount(0);
  expect(await page.evaluate(()=>[!!sessionStorage['draft.json'],writes])).toEqual([true,[]]);
});

test('tapping read on demand stops the initial transfer between bounded windows',async({page})=>{
  await open(page,{reading:false,delay:100,count:48});
  const reader=page.locator('#cloudPages');
  await expect(reader.locator('article')).toHaveText('日记第47页');
  await reader.locator('[data-mode]').click();
  await expect(reader.locator('[data-mode]')).toHaveText('完整打开');
  await page.waitForTimeout(250);
  const stopped=await page.evaluate(()=>requests.length);
  expect(stopped).toBeLessThan(25);
  await page.waitForTimeout(250);
  expect(await page.evaluate(()=>requests.length)).toBe(stopped);
  await reader.locator('[data-mode]').click();
  await expect(page.locator('#doc p')).toHaveCount(48);
  expect(await page.evaluate(()=>[requests.length,syncReady,writes])).toEqual([51,true,[]]);
});
