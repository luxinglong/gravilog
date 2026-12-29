// node tests/android/weak-network.cjs previous.apk current.apk
// Exercise the shipped WebView code on identical fixtures. The transport is
// simulated, including metadata, signed GET, validation probes and bandwidth.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const origin = 'https://appassets.androidplatform.net/app/';
const delay = n => new Promise(resolve=>setTimeout(resolve,n));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rtt = 90, rate = 512 * 1024;
const stages = fs.mkdtempSync(path.join(os.tmpdir(),'gravilog-network-'));

async function trial(browser,stage,cloud,generate) {
  const page = await browser.newPage({viewport:{width:390,height:840},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  let version=0, start=0, requests=0, transferred=0, pendingPoll=false;
  await page.route('**/*',route=>route.request().url().startsWith(origin)
    ? route.fulfill({path:path.join(stage,'assets/web',route.request().url().slice(origin.length).split('?')[0])})
    : route.abort());
  await page.exposeFunction('mock',async(op,args)=>{
    if(op==='restore')return {id:'onedrive-'+'b'.repeat(64),name:'Simulation'};
    if(op==='revision'){
      pendingPoll=args.revision!==String(version);
      await delay(rtt);
      return {revision:String(version)};
    }
    if (args.path==='diary.json') {
      if(!start)start=performance.now();
      const data=cloud[version]['diary.json'];
      transferred+=data.length;
      await delay((pendingPoll?2:3)*rtt+1000*data.length/rate);
      pendingPoll=false;
      return {data:data.toString('base64'),revision:String(version)};
    }
    if(op!=='parts' && op!=='read')throw Error('Unexpected operation '+op);
    const names=op==='parts'?args.refs.map(ref=>'parts/'+ref.hash+'.json'):[args.path];
    const parts=names.map(name=>cloud[version][name]);
    const size=parts.reduce((n,x)=>n+x.length,0);
    transferred+=size;
    requests+=names.length;
    await delay(2*rtt+1000*size/rate);
    const replies=parts.map(data=>({data:data.toString('base64')}));
    return op==='parts'?{parts:replies}:replies[0];
  });
  await page.addInitScript(()=>{
    localStorage.setItem('diary_phone_reading','1');
    window.GravilogDevice={setDarkMode(){},isFoldable:()=>false};
    window.GravilogDiary={
      readFile:(_,name)=>JSON.stringify({data:sessionStorage[name]||null}),
      writeFile(_,name,data){sessionStorage[name]=data;return '{}'},
      clearDraft(){sessionStorage.removeItem('draft.json')}
    };
    window.GravilogOneDrive={
      configured:()=>true,supportsPartBatch:()=>true,
      async request(tag,op,args){gravilogOneDriveResult(tag,JSON.stringify(await mock(op,JSON.parse(args))))}
    };
  });
  await page.goto(origin+'index.html');
  const first=page.locator('#cloudPages article,#doc').filter({hasText:'虚拟样本'}).first();
  await first.waitFor({state:'visible'});
  const preview={ms:Math.round(performance.now()-start),requests,transferred};
  const mode=page.locator('#cloudPages [data-mode]');
  if(await mode.count())await mode.click();
  await page.waitForFunction(()=>syncReady&&!document.getElementById('journalOpening'));
  const full={ms:Math.round(performance.now()-start),requests,transferred};
  assert.equal(await page.locator('#doc p').count(),36);
  if(generate){
    const updates=await page.evaluate(async()=>{
      const writer=nativeSyncDirectory(directoryHandle,directoryHandle.revision);
      writer.journal=directoryHandle.journal;
      writer.offlineSync=null;
      const write=desktopDiarySync.write;
      let output;
      const results=[];
      desktopDiarySync.write=async(_,name,bytes)=>{
        output[name]=bytes.toBase64();
        return {revision:'fake'};
      };
      try{
        const snapshot={...directoryHandle.journalBase};
        for(const count of [1,24]){
          output={};
          for(let i=0;i<count;i++)snapshot.doc=snapshot.doc.replace('原稿'+(count===1 ? 35 : i)+'。','更新'+count+'第'+i+'。');
          await journalStore.publish(writer,snapshot);
          results.push(output);
        }
      }finally{desktopDiarySync.write=write}
      return results;
    });
    for(const update of updates){
      const files={...cloud.at(-1)};
      for(const [name,data] of Object.entries(update))files[name]=Buffer.from(data,'base64');
      cloud.push(files);
    }
  }
  const sync=[];
  for(version=1;version<=2;version++){
    requests=transferred=0;
    start=performance.now();
    await page.evaluate(()=>gravilogCheckFolder());
    sync.push({ms:Math.round(performance.now()-start),requests,transferred});
    assert.equal(await page.evaluate(()=>directoryHandle.revision),String(version));
    const text=await page.locator('#doc').textContent();
    assert(text.includes('更新1第0。'));
    if(version===2)assert.equal(text.match(/更新24第/g).length,24);
  }
  await page.close();
  return {preview,full,single:sync[0],many:sync[1]};
}

(async()=>{
  const browser=await chromium.launch();
  try{
    const [before,after]=process.argv.slice(2);
    for(const [name,file] of Object.entries({before,after})){
      execFileSync('unzip',['-q',file,'assets/web/*','-d',path.join(stages,name)]);
    }
    const root={format:'gravilog-journal',version:3,journal:'a'.repeat(32),savedAt:'2026-05-01T00:00:00Z',parents:[],parts:[],pages:[]};
    const files={};
    function add(part){
      const bytes=Buffer.from(JSON.stringify(part)),key=hash(bytes);
      root.parts.push({hash:key,size:bytes.length});
      files['parts/'+key+'.json']=bytes;
    }
    for(let i=0;i<36;i++){
      const month=(2023+Math.floor(i/12))+'-'+String(1+i%12).padStart(2,'0');
      root.pages.push(month);
      const sentences=Array.from({length:80},(_,j)=>'虚拟样本'+i+'，今天完成第'+j+'项记录。').join('');
      add({kind:'body',month,value:'<p data-block-id="p'+i+'" data-written-on="'+month+'-01">原稿'+i+'。'+sentences+'</p>'});
    }
    add({kind:'calendar',value:{}});
    add({kind:'writing',value:{dates:[],stats:{}}});
    add({kind:'profile',value:null});
    root.checksum=hash(JSON.stringify(root));
    files['diary.json']=Buffer.from(JSON.stringify(root));
    const cloud=[files];
    for(const name of ['after','before','before','after','after','before']){
      console.log(name,JSON.stringify(await trial(browser,path.join(stages,name),cloud,cloud.length===1)));
    }
  }finally{
    await browser.close();
    fs.rmSync(stages,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1});
