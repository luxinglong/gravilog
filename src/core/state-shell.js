const STORAGE_KEY='diary_doc',DATES_KEY='diary_edit_dates',STATS_KEY='diary_daily_stats',TODOS_KEY='diary_calendar_todos',META_KEY='diary_meta',HANDLE_NAME_KEY='diary_file_name',PENDING_SYNC_KEY='diary_pending_sync',LAST_SYNC_KEY='diary_last_synced_snapshot',CONFLICT_BACKUP_KEY='diary_conflict_backup';
const LOCAL_SAVE_DELAY=450;
const FILE_WRITE_DELAY=5000;
let saveTimer=null,localSaveTimer=null;
let fileHandle=null,directoryHandle=null,storageMode='file',selImg=null,fileWritable=false,fileWritePromise=Promise.resolve(),fileWritePending=false,syncReady=false;
let latestFileSnapshot=null,fileRetryTimer=null,mountConflict=null,localSaveErrorShown=false;
const pendingWritingChars=new Map();
let editorSavedRange=null;
let editorReadOnly=false;

const DARK_KEY='diary_dark';
const CAL_PIN_KEY='diary_calendar_pinned';
function initDark(){
  if(localStorage.getItem(DARK_KEY)==='1')document.body.classList.add('dark');
  updateDarkBtn();
}
function toggleDark(){
  document.body.classList.toggle('dark');
  localStorage.setItem(DARK_KEY,document.body.classList.contains('dark')?'1':'0');
  updateDarkBtn();
}
function updateDarkBtn(){
  const btn=document.getElementById('darkBtn');
  const dark=document.body.classList.contains('dark');
  window.gravilogAppearance?.setDark(dark);
  btn.querySelector('span').textContent=dark?'切换浅色':'切换深色';
  const symbol=`./src/assets/symbol-${dark?'dark':'light'}.svg?v=toolbar`;
  document.getElementById('appIcon').href=symbol;
}
initDark();

function updateCalendarShell(){
  const pin=document.getElementById('calPin');
  const panel=document.getElementById('calendarPanel');
  const pinned=document.body.classList.contains('calendar-pinned');
  const open=document.body.classList.contains('calendar-open');
  panel.hidden=!open;
  for(const button of document.querySelectorAll('[data-action="toggle-calendar"]')){
    button.setAttribute('aria-expanded',String(open));
  }
  pin.title=pinned?'取消固定':'固定在右侧';
  pin.setAttribute('aria-label',pin.title);
  pin.setAttribute('aria-pressed',String(pinned));
}
let calendarOpener;
function openCalendar(focus,opener){
  calendarOpener=opener;
  document.body.classList.add('calendar-open');
  updateCalendarShell();
  renderCal();
  if(focus)document.querySelector('#calendarPanel [data-cal-view][aria-pressed="true"]').focus({preventScroll:true});
}
function closeCalendar(restoreFocus=true){
  if(document.body.classList.contains('calendar-pinned')){
    document.body.classList.remove('calendar-pinned');
    localStorage.setItem(CAL_PIN_KEY,'0');
  }
  document.body.classList.remove('calendar-open');
  updateCalendarShell();
  highlightWritingDay();
  if(restoreFocus){
    const target=calendarOpener?.getClientRects().length ? calendarOpener : document.getElementById('profileTrigger');
    target.focus({preventScroll:true});
  }
  calendarOpener=null;
}
function toggleCalendarPin(e){
  if(e)e.stopPropagation();
  const pinned=!document.body.classList.contains('calendar-pinned');
  document.body.classList.toggle('calendar-pinned',pinned);
  localStorage.setItem(CAL_PIN_KEY,pinned?'1':'0');
  updateCalendarShell();
}
function initCalendarShell(){
  if(localStorage.getItem(CAL_PIN_KEY)==='1'){
    document.body.classList.add('calendar-pinned','calendar-open');
  }
  const panel=document.getElementById('calendarPanel');
  if(panel)panel.addEventListener('click',e=>e.stopPropagation());
  for(const button of document.querySelectorAll('[data-action="toggle-calendar"],#calPin')){
    button.addEventListener('mousedown',event=>{
      if(event.button===0&&document.activeElement===editorHost())event.preventDefault();
    });
  }
  document.addEventListener('click',event=>{
    if(event.target.closest?.('#profileTrigger'))return;
    if(document.body.classList.contains('calendar-pinned'))return;
    if(document.body.classList.contains('calendar-open'))closeCalendar(false);
  });
  updateCalendarShell();
}
initCalendarShell();

const doc=document.getElementById('doc');
loadDiaryDocument(localStorage.getItem(STORAGE_KEY));
doc.setAttribute('contenteditable','false');
document.body.classList.add('mounting');
const docWrap=document.getElementById('docWrap');
let gravityRaf=0,gravityMotion=0,gravityDir=1,gravityLast=0,gravityVelocity=0,gravityScrollRaf=0,gravityScrollLast=0;
// Removing the font shorthand also discards intentional bold and italic emphasis.
const TYPOGRAPHY_STYLE_PROPS=['font-family','font-size','font-size-adjust','line-height'];
const INDENT_STYLE_PROPS=['margin-left','padding-left','text-indent'];
function normalizeEditorTypography(root=doc){
  if(!root)return false;
  const elements=[];
  if(root.nodeType===1)elements.push(root);
  elements.push(...root.querySelectorAll('*'));
  let changed=false;
  elements.forEach(el=>{
    if(el.closest&&el.closest('.katex'))return;
    if(el.hasAttribute('style')){
      const before=el.getAttribute('style')||'';
      TYPOGRAPHY_STYLE_PROPS.forEach(prop=>el.style.removeProperty(prop));
      if(!el.closest('ul,ol,pre,code'))INDENT_STYLE_PROPS.forEach(prop=>el.style.removeProperty(prop));
      const after=(el.getAttribute('style')||'').trim();
      if(after)el.setAttribute('style',after);
      else el.removeAttribute('style');
      if((el.getAttribute('style')||'')!==before)changed=true;
    }
    ['face','size'].forEach(attr=>{
      if(el.hasAttribute(attr)){el.removeAttribute(attr);changed=true}
    });
  });
  return changed;
}
function normalizeEditorHTML(html){
  const tpl=document.createElement('template');
  tpl.innerHTML=html||'';
  tpl.content.querySelectorAll('style,link,meta').forEach(el=>el.remove());
  normalizeEditorTypography(tpl.content);
  return tpl.innerHTML;
}
function plainTextFromHTML(html){
  const tpl=document.createElement('template');
  tpl.innerHTML=html||'';
  tpl.content.querySelectorAll('style,script,link,meta').forEach(el=>el.remove());
  return tpl.content.textContent||'';
}
function insertPlainEditorText(text){
  doc.focus();
  document.execCommand('insertText',false,text||'');
  normalizeEditorTypography(doc);
}
normalizeEditorTypography(doc);
function clamp01(n){return Math.max(0,Math.min(1,n))}
function removeDateRailArtifacts(){
  document.querySelectorAll('.date-rail,.date-rail-label').forEach(el=>el.remove());
}
function setGravityVars(){
  const pulse=gravityMotion;
  docWrap.style.setProperty('--gravity-motion',gravityMotion.toFixed(3));
  docWrap.style.setProperty('--gravity-flow',(gravityDir*pulse).toFixed(3));
  docWrap.style.setProperty('--gravity-pulse',pulse.toFixed(3));
}
function updateGravityUI(){
  gravityRaf=0;
  const max=Math.max(1,doc.scrollHeight-doc.clientHeight);
  const depth=clamp01(doc.scrollTop/max);
  docWrap.style.setProperty('--gravity-depth',depth.toFixed(4));
  setGravityVars();
}
function queueGravityUI(){
  if(!gravityRaf)gravityRaf=requestAnimationFrame(updateGravityUI);
}
function decayGravityMotion(now){
  if(!gravityLast)gravityLast=now;
  const dt=Math.min(48,now-gravityLast);
  gravityLast=now;
  gravityMotion*=Math.pow(.82,dt/16);
  if(gravityMotion<.015)gravityMotion=0;
  setGravityVars();
  if(gravityMotion>0)requestAnimationFrame(decayGravityMotion);
  else gravityLast=0;
}
function runGravityScroll(now){
  if(!gravityScrollLast)gravityScrollLast=now;
  const dt=Math.min(48,now-gravityScrollLast);
  gravityScrollLast=now;
  doc.scrollTop+=gravityVelocity*dt/16;
  gravityVelocity*=Math.pow(.91,dt/16);
  if(Math.abs(gravityVelocity)>0.18){
    gravityScrollRaf=requestAnimationFrame(runGravityScroll);
  }else{
    gravityVelocity=0;
    gravityScrollRaf=0;
    gravityScrollLast=0;
  }
}
const macGravity=navigator.platform.startsWith('Mac') && navigator.maxTouchPoints<2
  ? createMacGravity(doc) : null;
function handleEditorWheel(e){
  // Preserve native sideways scrolling for wide tables, formulas and code.
  if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
  if(macGravity)return macGravity.wheel(e);
  if(e.ctrlKey)return;
  e.preventDefault();
  const abs=Math.min(1200,Math.abs(e.deltaY));
  const sign=e.deltaY>=0?1:-1;
  const normalized=abs/120;
  const nonlinear=abs*.22+Math.pow(normalized,2.35)*115;
  const impulse=clamp01(nonlinear/620);
  if(impulse<=0)return;
  gravityDir=sign;
  gravityVelocity+=sign*nonlinear*.18;
  gravityVelocity=Math.max(-170,Math.min(170,gravityVelocity));
  gravityMotion=clamp01(gravityMotion+impulse*1.25);
  setGravityVars();
  if(!gravityLast)requestAnimationFrame(decayGravityMotion);
  if(!gravityScrollRaf)gravityScrollRaf=requestAnimationFrame(runGravityScroll);
}
docWrap.addEventListener('wheel',handleEditorWheel,{passive:false});
doc.addEventListener('scroll',queueGravityUI,{passive:true});
window.addEventListener('resize',queueGravityUI);
removeDateRailArtifacts();
queueGravityUI();

// ===== Undo / Redo =====
// Snapshots retain shared blocks, never a second joined copy of the document.
// Count UTF-16 payloads and reference arrays conservatively. Keep the current
// state and one undo even when a single imported block exceeds the budget.
const MAX_UNDO=80,UNDO_BYTES=32*1024*1024;
let undoStack=[],redoStack=[],undoPaused=false,historyBytes=0,undoPending=false;
const historyBlocks=new WeakMap();
function invalidateBlocks(records){
  for(const record of records){
    if(editorBlockParent(record.target)){
      for(const node of record.addedNodes)historyBlocks.delete(node);
      continue;
    }
    let block=record.target;
    while(block.parentNode&&!editorBlockParent(block.parentNode))block=block.parentNode;
    historyBlocks.delete(block);
  }
}
const historyObserver=new MutationObserver(invalidateBlocks);
historyObserver.observe(doc,{subtree:true,childList:true,characterData:true,attributes:true});
function undoEscapeHTML(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
function ensureEditorBlockId(el){
  if(!el.dataset.blockId)el.dataset.blockId='blk_'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  return el.dataset.blockId;
}
function sharedBlock(html,prior){
  return prior?.html===html?prior:{html,refs:0};
}
function captureSnapshot(previous,{assignIds=true}={}){
  refreshTaskSources();
  invalidateBlocks(historyObserver.takeRecords());
  const blocks=[];
  for(const node of diaryBlocks()){
    let block=historyBlocks.get(node);
    if(!block){
      if(assignIds&&node.nodeType===1)ensureEditorBlockId(node);
      const html=node.nodeType===1?editorSnapshotElement(node).outerHTML:undoEscapeHTML(node.textContent);
      block=sharedBlock(html,previous?.[blocks.length]);
      if(node.nodeType!==1||node.dataset.blockId)historyBlocks.set(node,block);
    }
    blocks.push(block);
  }
  // Assigning missing block IDs above was synchronous and is already reflected
  // in the cached HTML. Do not invalidate those blocks on the next keystroke.
  historyObserver.takeRecords();
  // refreshTaskSources already copied live titles and notes into the store.
  blocks.push(sharedBlock(appendTaskMetadata(diaryLibrary.metadata(),taskStore),previous?.at(-1)));
  return blocks;
}
function snapshotHTML(snapshot){return snapshot.map(block=>block.html).join('')}
function accountHistory(blocks,change){
  historyBytes+=change*blocks.length*8;
  for(const block of blocks){
    block.refs+=change;
    if(block.refs===(change>0?1:0))historyBytes+=change*(64+block.html.length*2);
  }
}
function trimHistory(){
  while(undoStack.length>MAX_UNDO||(historyBytes>UNDO_BYTES&&undoStack.length>2)){
    accountHistory(undoStack.shift(),-1);
  }
}
function pushUndo(){
  if(undoPaused)return;
  undoPending=false;
  const previous=undoStack.at(-1);
  const blocks=captureSnapshot(previous);
  if(previous?.length===blocks.length&&blocks.every((block,i)=>block===previous[i]))return previous;
  for(const snapshot of redoStack)accountHistory(snapshot,-1);
  redoStack=[];
  accountHistory(blocks,1);
  undoStack.push(blocks);
  trimHistory();
  updateUndoRedoBtns();
  return blocks;
}
function doUndo(){
  if(undoPending)pushUndo();
  if(undoStack.length<=1)return;
  redoStack.push(undoStack.pop());
  restoreUndoSnapshot();
}
function doRedo(){
  if(undoPending)pushUndo();
  if(!redoStack.length)return;
  undoStack.push(redoStack.pop());
  restoreUndoSnapshot();
}
function restoreUndoSnapshot(){
  const index=undoStack.length-1;
  undoPaused=true;
  try{
    const previous=undoStack[index];
    loadDiaryDocument(snapshotHTML(previous),{fromHistory:true});
    resetWritingBaseline();
    renderAllContent();
    const restored=captureSnapshot(previous);
    accountHistory(previous,-1);
    accountHistory(restored,1);
    undoStack[index]=restored;
    trimHistory();
  }finally{undoPaused=false}
  save();updateUndoRedoBtns();
}
function updateUndoRedoBtns(){
  document.getElementById('undoBtn').disabled=undoStack.length<=1;
  document.getElementById('redoBtn').disabled=redoStack.length===0;
}
function resetUndoHistory(){
  for(const snapshot of [...undoStack,...redoStack])accountHistory(snapshot,-1);
  undoStack=[];
  redoStack=[];
  const initial=pushUndo();
  if(usesDesktopDrafts()&&initial&&window.requestIdleCallback){
    // Prepare existing images between frames after opening a diary. Stop if
    // editing starts or a different document replaces this history.
    let index=0;
    requestIdleCallback(function prepareMedia(deadline){
      if(undoStack.at(-1)!==initial||undoPending||composingStats)return;
      while(index<initial.length&&deadline.timeRemaining()>5){
        const block=initial[index++];
        if(/<img\b/i.test(block.html))extractHistoryBlock(block,'');
      }
      if(index<initial.length)requestIdleCallback(prepareMedia);
    });
  }
}
pushUndo();
// Keyboard shortcuts
doc.addEventListener('keydown',function(e){
  if(e.isComposing)return;
  if((e.ctrlKey||e.metaKey)&&e.key==='z'&&!e.shiftKey){e.preventDefault();doUndo();return}
  if((e.ctrlKey||e.metaKey)&&(e.key==='y'||(e.key==='z'&&e.shiftKey))){e.preventDefault();doRedo();return}
});
