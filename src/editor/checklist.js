// Checklist instances live entirely in the document. Templates hold plain text only.
function checklistText(body){
  return body.textContent.replace(/\u200b/g,'').trim();
}

function refreshChecklist(list){
  const bar=list.querySelector(':scope > .cl-head progress');
  if(!bar)return;
  let total=0,done=0;
  for(const row of list.querySelectorAll(':scope > .todo-item')){
    const body=row.querySelector('.todo-text'),box=row.querySelector('input[type=checkbox]');
    if(!body||!box)continue;
    const empty=!checklistText(body);
    row.classList.toggle('cl-empty',empty);
    if(box.disabled!==empty)box.disabled=empty;
    if(empty){
      if(box.checked){
        box.checked=false;
        box.removeAttribute('checked');
        row.classList.remove('checked');
      }
      continue;
    }
    total++;
    if(box.checked)done++;
  }
  if(bar.max!==(total||1))bar.max=total||1;
  if(bar.value!==done)bar.value=done;
  const counter=bar.nextElementSibling,label=done+' / '+total;
  if(counter.textContent!==label)counter.textContent=label;
  list.classList.toggle('cl-complete',total>0&&done===total);
}

function checklistRow(text=''){
  const row=document.createElement('div');
  row.className='todo-item';
  row.innerHTML='<input type="checkbox"><span class="todo-text"></span><button type="button" class="cl-remove" contenteditable="false" aria-label="删除此条目">×</button>';
  const body=row.querySelector('.todo-text');
  body.append(text||document.createElement('br'));
  syncTodoCheckboxState(row);
  row.querySelector('input').setAttribute('aria-label','完成此条目');
  return row;
}

function finishChecklistEdit(list,focus){
  if(list.isConnected)refreshChecklist(list);
  editorHost().focus({preventScroll:true});
  placeCursorInBlock(focus);
  focus.scrollIntoView({block:'nearest'});
  rememberEditorSelection();
  pushUndo();
  save();
}

function insertChecklist(title,items){
  if(editorReadOnly||!editorHost().isContentEditable)return;
  restoreEditorSelection();
  pushUndo();
  const list=document.createElement('div');
  list.className='doc-checklist';
  list.innerHTML='<div class="cl-head" contenteditable="false"><strong></strong><progress aria-label="清单进度" value="0" max="1"></progress><span>0 / 0</span><button type="button" data-cl="template">存为模板</button><button type="button" data-cl="add">＋ 添加</button></div>';
  list.querySelector('strong').textContent=title;
  for(const text of items)list.append(checklistRow(text));
  const block=activeEditorBlockRoot();
  const selection=getSelection();
  if(block&&isEmptyParagraph(block)&&!block.dataset.taskId)block.replaceWith(list);
  else if(block)block.after(list);
  else if(selection.anchorNode===doc)doc.insertBefore(list,doc.childNodes[selection.anchorOffset]||null);
  else doc.append(list);
  if(!list.nextSibling)list.insertAdjacentHTML('afterend','<p><br></p>');
  finishChecklistEdit(list,list.querySelector('.todo-text'));
}

function removeChecklistRow(row,exit=false){
  const list=row.parentElement;
  pushUndo();
  const neighbor=row.nextElementSibling||row.previousElementSibling;
  row.remove();
  let target=neighbor?.querySelector('.todo-text');
  if(!target||exit){
    target=list.nextElementSibling;
    if(!target||!isEmptyParagraph(target)){
      target=document.createElement('p');
      target.append(document.createElement('br'));
      list.after(target);
    }
  }
  if(!list.querySelector('.todo-item'))list.remove();
  finishChecklistEdit(list,target);
}

function handleChecklistKey(event){
  if(editorReadOnly||!editorHost().isContentEditable)return false;
  if(event.target.closest('.doc-checklist button,.doc-checklist input'))return true;
  const sel=getSelection();
  const body=rangeElement(sel.anchorNode)?.closest('.doc-checklist .todo-text');
  if(!body||!body.contains(sel.focusNode))return false;
  const row=body.closest('.todo-item');
  if(event.key==='Enter'){
    event.preventDefault();
    if(!checklistText(body))removeChecklistRow(row,true);
    else{
      pushUndo();
      const next=checklistRow();
      const range=sel.getRangeAt(0);
      range.deleteContents();
      range.setEnd(body,body.childNodes.length);
      const tail=range.extractContents();
      if(checklistText(tail))next.querySelector('.todo-text').replaceChildren(tail);
      if(!body.hasChildNodes())body.append(document.createElement('br'));
      row.after(next);
      finishChecklistEdit(row.parentElement,next.querySelector('.todo-text'));
    }
    return true;
  }
  if(sel.isCollapsed&&(event.key==='Backspace'||event.key==='Delete')){
    const range=sel.getRangeAt(0);
    if(!checklistText(body)){
      event.preventDefault();
      removeChecklistRow(row);
    }else if(clipboardBlockEdge(range,body,event.key==='Backspace'))event.preventDefault();
    return true;
  }
  return false;
}

function checklistTemplate(title,lines){
  return {title:title.trim(),items:lines.split(/\r?\n/).map(line=>line.trim()).filter(Boolean)};
}

const checklistTemplates=(()=>{
  const key='gravilog.checklist.templates.v1';
  const dialog=document.getElementById('checklistDialog');
  const picker=document.getElementById('checklistPicker');
  const form=document.getElementById('checklistForm');
  const heading=document.getElementById('checklistHeading');
  const alert=dialog.querySelector('[role=alert]');
  const entries=document.getElementById('checklistTemplates');
  let templates=[],editing=-1,source=null;

  function showPicker(){
    form.hidden=true;
    picker.hidden=false;
    heading.textContent='进度清单';
    alert.textContent='';
    entries.replaceChildren();
    if(!templates.length)entries.textContent='还没有模板。可以新建，也可以从正文清单保存。';
    templates.forEach(({title,items},index)=>{
      const row=document.createElement('div');
      row.className='cl-line';
      row.dataset.index=index;
      row.innerHTML='<button type="button" data-cl="use"></button><button type="button" data-cl="edit">编辑</button><button type="button" data-cl="delete">删除</button>';
      row.firstChild.textContent=title+' · '+items.length+' 项';
      row.firstChild.title=items.join('\n');
      entries.append(row);
    });
  }

  function editTemplate(index=-1,draft=templates[index]){
    editing=index;
    picker.hidden=true;
    form.hidden=false;
    heading.textContent=index<0?'新建模板':'编辑模板';
    form.elements.namedItem('title').value=draft?.title||'';
    form.elements.namedItem('items').value=draft?.items.join('\n')||'';
    alert.textContent='';
    form.elements.namedItem('title').focus();
  }

  function open(list=null){
    if(editorReadOnly||!editorHost().isContentEditable)return;
    rememberEditorSelection();
    source=list;
    try{
      templates=JSON.parse(localStorage.getItem(key)||'[]');
      if(!Array.isArray(templates)||!templates.every(t=>typeof t?.title==='string'&&Array.isArray(t.items)&&t.items.length&&t.items.every(i=>typeof i==='string')))throw Error();
    }catch{
      templates=[];
      showPicker();
      picker.querySelector('[data-cl=new]').disabled=true;
      alert.textContent='无法读取本机模板，原数据已保留。仍可插入空白清单。';
      dialog.showModal();
      return;
    }
    picker.querySelector('[data-cl=new]').disabled=false;
    showPicker();
    dialog.showModal();
    if(list)editTemplate(-1,{title:list.querySelector('.cl-head strong').textContent,
      items:Array.from(list.querySelectorAll('.todo-text'),checklistText).filter(Boolean)});
  }

  function store(next){
    try{localStorage.setItem(key,JSON.stringify(next))}
    catch{alert.textContent='本机存储不可用，模板未保存。';return false}
    templates=next;
    showPicker();
    return true;
  }

  dialog.addEventListener('click',event=>{
    const button=event.target.closest('button[data-cl]');
    if(!button)return;
    const index=Number(button.parentElement.dataset.index);
    const entry=templates[index];
    switch(button.dataset.cl){
      case 'close':dialog.close();break;
      case 'back':if(source)dialog.close();else showPicker();break;
      case 'blank':dialog.close();insertChecklist('清单',['']);break;
      case 'use':dialog.close();insertChecklist(entry.title,entry.items);break;
      case 'new':editTemplate();break;
      case 'edit':editTemplate(index);break;
      case 'delete':
        if(button.dataset.confirm)store(templates.filter((_,i)=>i!==index));
        else{button.dataset.confirm='yes';button.textContent='确认删除'}
        break;
    }
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const data=new FormData(form);
    const entry=checklistTemplate(data.get('title'),data.get('items'));
    if(!entry.title||!entry.items.length){alert.textContent='请填写模板名称和至少一个条目。';return}
    if(templates.some((t,i)=>i!==editing&&t.title===entry.title)){alert.textContent='该模板名称已存在，请换一个名称。';return}
    const next=templates.slice();
    if(editing<0)next.unshift(entry);
    else next[editing]=entry;
    if(store(next)&&source){dialog.close();showTaskFeedback('清单模板已保存')}
  });
  dialog.addEventListener('close',()=>{source=null});
  document.getElementById('checklistTrigger').addEventListener('click',()=>open());
  return {open};
})();

doc.addEventListener('input',()=>{
  const list=activeEditorBlockRoot();
  if(list?.matches('.doc-checklist'))refreshChecklist(list);
});
doc.addEventListener('click',event=>{
  const button=event.target.closest('.doc-checklist button');
  if(!button||editorReadOnly||!editorHost().isContentEditable)return;
  const list=button.closest('.doc-checklist');
  if(button.matches('.cl-remove'))removeChecklistRow(button.closest('.todo-item'));
  else if(button.dataset.cl==='template')checklistTemplates.open(list);
  else if(button.dataset.cl==='add'){
    pushUndo();
    const row=checklistRow();
    list.append(row);
    finishChecklistEdit(list,row.querySelector('.todo-text'));
  }
});
