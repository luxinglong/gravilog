const actionHandlers={
  'toggle-calendar':(event,button)=>{
    event.stopPropagation();
    const focus=event.detail===0||document.activeElement!==editorHost();
    closeProfileMenu();
    if(button.getAttribute('aria-expanded')==='true')closeCalendar();
    else openCalendar(focus);
  },
  'close-calendar':()=>closeCalendar(),
  'calendar-prev':()=>turnCalendarPage(-1),
  'calendar-today':()=>goToday(),
  'toggle-calendar-pin':event=>toggleCalendarPin(event),
  'calendar-next':()=>turnCalendarPage(1),
  'export-file':(_event,el)=>{el.closest('#profileSettings')?.close();exportFile()},
  'import-file':(_event,el)=>{el.closest('#profileSettings')?.close();importFile()},
  'mount-startup-file':()=>mountStartupFile(),
  'choose-and-mount-file':()=>chooseAndMountFile(),
  'resolve-mount-conflict':(_event,el)=>resolveMountConflict(el.dataset.source),
  'load-merge-from':(_event,el)=>loadMergeFrom(el.dataset.source),
  'confirm-merged-conflict':()=>confirmMergedConflict(),
  undo:()=>doUndo(),
  redo:()=>doRedo(),
  'exec-command':(_event,el)=>{
    execCmd(el.dataset.command);
    updateFormatButtons();
  },
  'set-block-format':(_event,el)=>setBlockFormat(el.dataset.format),
  'open-task-center':()=>{ closeProfileMenu(true); openTaskCenter(); },
  'open-profile-settings':()=>openProfileSettings(),
  'show-table-dialog':(_event,el)=>openEditorTableTools(el),
  'pick-image':()=>pickImg(),
  'open-mermaid':()=>openMermaidEditor(),
  'open-canvas':()=>openCanvasEditor(),
  'toggle-highlight-picker':(event,el)=>toggleColorPicker(el,event.detail===0),
  'toggle-text-color-picker':(event,el)=>toggleColorPicker(el,event.detail===0),
  'toggle-dark':()=>toggleDark(),
  'present-selection':()=>presentSelection(),
  'image-align':(_event,el)=>imgAlign(el.dataset.value),
  'image-size':(_event,el)=>imgSize(el.dataset.value),
  'image-copy':()=>copyEditorImage(selImg),
  'image-clear':()=>{clearImageCache();showTaskFeedback('已清理临时图片缓存，正文图片已保留')},
  'image-delete':()=>imgDelete(),
  'edit-canvas':()=>openCanvasEditor(selImg),
  'table-add-row':(_event,el)=>tblAddRow(el.dataset.value),
  'table-add-col':(_event,el)=>tblAddCol(el.dataset.value),
  'table-delete-row':()=>tblDelRow(),
  'table-delete-col':()=>tblDelCol(),
  'table-move-row':(_event,el)=>tblMoveRow(el.dataset.value),
  'table-move-col':(_event,el)=>tblMoveCol(el.dataset.value),
  'table-delete':()=>tblDelTable(),
  'close-image-modal':()=>closeImagePreview(),
  'close-presenter':()=>closePresenter(),
  'set-presenter-tool':(_event,el)=>setPresenterTool(el.dataset.mode),
  'hide-table-dialog':()=>hideTableDlg(),
  'insert-table':()=>insertTable()
};

const changeHandlers={
  'handle-image-input':event=>handleImg(event),
  'handle-import-input':event=>handleImport(event)
};

function bindDeclarativeEvents(root=document){
  root.addEventListener('click',event=>{
    const actionEl=event.target.closest&&event.target.closest('[data-action]');
    if(!actionEl||!root.contains(actionEl))return;
    const handler=actionHandlers[actionEl.dataset.action];
    if(!handler)return;
    handler(event,actionEl);
  },{capture:true});

  root.addEventListener('change',event=>{
    const action=event.target&&event.target.dataset&&event.target.dataset.changeAction;
    const handler=changeHandlers[action];
    if(handler)handler(event,event.target);
  });

  root.addEventListener('keydown',event=>{
    const action=event.target&&event.target.dataset&&event.target.dataset.enterAction;
    if(!action||event.key!=='Enter')return;
    const handler=actionHandlers[action];
    if(handler){
      event.preventDefault();
      handler(event,event.target);
    }
  });
}

bindDeclarativeEvents();

const formatButtons=document.querySelectorAll('#fbar button[data-command]');
function updateFormatButtons(){
  const selection=window.getSelection();
  const inEditor=editorHost().isContentEditable&&selection.anchorNode&&doc.contains(selection.anchorNode)&&doc.contains(selection.focusNode);
  for(const button of formatButtons){
    const pressed=String(Boolean(inEditor)&&document.queryCommandState(button.dataset.command));
    if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);
  }
}
let formatFrame=0;
function queueFormatButtons(){
  if(formatFrame||composingStats)return;
  formatFrame=requestAnimationFrame(()=>{
    formatFrame=0;
    if(!composingStats)updateFormatButtons();
  });
}
document.addEventListener('selectionchange',queueFormatButtons);
doc.addEventListener('input',queueFormatButtons);
doc.addEventListener('compositionend',queueFormatButtons);
