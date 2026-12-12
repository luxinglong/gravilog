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
  document.getElementById('mountLogo').src=symbol;
}
initDark();

function updateMiniDate(){
  const el=document.getElementById('miniDate');
  if(!el)return;
  const now=new Date();
  el.textContent=String(now.getMonth()+1).padStart(2,'0')+'.'+String(now.getDate()).padStart(2,'0');
}
function updateCalendarShell(){
  const trigger=document.getElementById('calTrigger'),pin=document.getElementById('calPin');
  const panel=document.getElementById('calendarPanel');
  const pinned=document.body.classList.contains('calendar-pinned');
  const open=document.body.classList.contains('calendar-open');
  panel.hidden=!open;
  trigger.setAttribute('aria-expanded',String(open));
  pin.title=pinned?'取消固定':'固定在右侧';
  pin.setAttribute('aria-label',pin.title);
  pin.setAttribute('aria-pressed',String(pinned));
}
function openCalendar(focus){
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
  if(restoreFocus)document.getElementById('calTrigger').focus();
}
function toggleCalendarPin(e){
  if(e)e.stopPropagation();
  const pinned=!document.body.classList.contains('calendar-pinned');
  document.body.classList.toggle('calendar-pinned',pinned);
  localStorage.setItem(CAL_PIN_KEY,pinned?'1':'0');
  updateCalendarShell();
}
function initCalendarShell(){
  updateMiniDate();
  if(localStorage.getItem(CAL_PIN_KEY)==='1'){
    document.body.classList.add('calendar-pinned','calendar-open');
  }
  const panel=document.getElementById('calendarPanel');
  if(panel)panel.addEventListener('click',e=>e.stopPropagation());
  for(const button of [document.getElementById('calTrigger'),document.getElementById('calPin')]){
    button.addEventListener('mousedown',event=>{
      if(event.button===0&&document.activeElement===doc)event.preventDefault();
    });
  }
  document.addEventListener('click',()=>{
    if(document.body.classList.contains('calendar-pinned'))return;
    if(document.body.classList.contains('calendar-open'))closeCalendar(false);
  });
  setInterval(updateMiniDate,60000);
  updateCalendarShell();
}
initCalendarShell();

const doc=document.getElementById('doc');
loadDiaryDocument(localStorage.getItem(STORAGE_KEY));
doc.setAttribute('contenteditable','false');
document.body.classList.add('mounting');
const docWrap=document.getElementById('docWrap');
let lastWritingLen=0;
let gravityRaf=0,gravityMotion=0,gravityDir=1,gravityLast=0,gravityVelocity=0,gravityScrollRaf=0,gravityScrollLast=0;
const TYPOGRAPHY_STYLE_PROPS=['font','font-family','font-size','line-height'];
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
  removeDateRailArtifacts();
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
function handleEditorWheel(e){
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
const MAX_UNDO=80;
let undoStack=[],redoStack=[],undoPaused=false;
function undoEscapeHTML(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
function ensureEditorBlockId(el){
  if(!el.dataset.blockId)el.dataset.blockId='blk_'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  return el.dataset.blockId;
}
function captureSnapshot(){
  refreshTaskSources();
  const blocks=Array.from(doc.childNodes).filter(node=>node.nodeType!==3||node.textContent.trim()).map((node,index)=>{
    if(node.nodeType===1)return {id:ensureEditorBlockId(node),html:editorSnapshotElement(node).outerHTML};
    return {id:'text_'+index,html:undoEscapeHTML(node.textContent||'')};
  });
  return {blocks,html:diaryHTMLWithTasks(blocks.map(block=>block.html).join(''))};
}
function snapshotHTML(snapshot){return typeof snapshot==='string'?snapshot:snapshot&&snapshot.html||''}
function pushUndo(){
  if(undoPaused)return;
  const snap=captureSnapshot();
  if(undoStack.length>0&&snapshotHTML(undoStack[undoStack.length-1])===snap.html)return;
  undoStack.push(snap);
  if(undoStack.length>MAX_UNDO)undoStack.shift();
  redoStack=[];
  updateUndoRedoBtns();
}
function doUndo(){
  if(undoStack.length<=1)return;
  redoStack.push(undoStack.pop());
  restoreUndoSnapshot();
}
function doRedo(){
  if(!redoStack.length)return;
  undoStack.push(redoStack.pop());
  restoreUndoSnapshot();
}
function restoreUndoSnapshot(){
  const index=undoStack.length-1;
  undoPaused=true;
  loadDiaryDocument(snapshotHTML(undoStack[index]),{fromHistory:true});
  resetWritingBaseline();
  renderAllContent();
  undoStack[index]=captureSnapshot();
  undoPaused=false;
  save();updateUndoRedoBtns();
}
function updateUndoRedoBtns(){
  document.getElementById('undoBtn').disabled=undoStack.length<=1;
  document.getElementById('redoBtn').disabled=redoStack.length===0;
}
function resetUndoHistory(){
  clearTimeout(undoTimer);
  undoPaused=true;
  undoStack=[];
  redoStack=[];
  undoPaused=false;
  pushUndo();
}
// Capture initial state
pushUndo();
// Push snapshot on input and after save-triggering actions
doc.addEventListener('input',()=>{clearTimeout(undoTimer);undoTimer=setTimeout(pushUndo,400)});
let undoTimer=null;
// Keyboard shortcuts
doc.addEventListener('keydown',function(e){
  if((e.ctrlKey||e.metaKey)&&e.key==='z'&&!e.shiftKey){e.preventDefault();doUndo();return}
  if((e.ctrlKey||e.metaKey)&&(e.key==='y'||(e.key==='z'&&e.shiftKey))){e.preventDefault();doRedo();return}
});
