// ===== Watercolor Highlight =====
const hlColors=[
  {name:'黄色',bg:'rgba(255,235,59,0.35)',mark:'#e2b83a'},
  {name:'绿色',bg:'rgba(76,175,80,0.3)',mark:'#4caf50'},
  {name:'蓝色',bg:'rgba(33,150,243,0.3)',mark:'#2196f3'},
  {name:'粉色',bg:'rgba(233,30,99,0.25)',mark:'#e91e63'},
  {name:'橙色',bg:'rgba(255,152,0,0.3)',mark:'#ff9800'},
  {name:'紫色',bg:'rgba(156,39,176,0.25)',mark:'#9c27b0'},
  {name:'青色',bg:'rgba(0,188,212,0.3)',mark:'#00bcd4'}
];
const textColors=[
  {name:'黑色',color:'#111111'},
  {name:'灰色',color:'#6b7280'},
  {name:'红色',color:'#dc2626'},
  {name:'橙色',color:'#ea580c'},
  {name:'绿色',color:'#16a34a'},
  {name:'蓝色',color:'#2563eb'},
  {name:'紫色',color:'#7c3aed'}
];
let activeToolbarPicker=null;

function initColorGrid(id, colors, apply) {
  const grid=document.getElementById(id);
  colors.forEach((color,index)=>{
    const button=document.createElement('button');
    button.type='button';
    button.className='color-dot';
    button.style.background=color.bg||color.color;
    button.title=color.name;
    button.setAttribute('aria-label',color.name);
    button.setAttribute('aria-pressed',String(index===0));
    button.addEventListener('click',()=>apply(index));
    grid.append(button);
  });
  return grid;
}
const highlightGrid=initColorGrid('hlColors',hlColors,applyHlColor);
initColorGrid('textColors',textColors,applyTextColorValue);
const clearHighlight=document.createElement('button');
clearHighlight.type='button';
clearHighlight.className='color-remove';
clearHighlight.title='清除高亮';
clearHighlight.setAttribute('aria-label','清除高亮');
clearHighlight.textContent='×';
clearHighlight.addEventListener('click',removeHighlight);
highlightGrid.append(clearHighlight);

function closeToolbarPicker() {
  if(!activeToolbarPicker)return;
  const {anchor,picker}=activeToolbarPicker;
  anchor.setAttribute('aria-expanded','false');
  picker.classList.remove('show');
  activeToolbarPicker=null;
}
function toggleToolbarPicker(anchor,keyboard) {
  if(!editorHost().isContentEditable)return;
  if(activeToolbarPicker?.anchor===anchor){closeToolbarPicker();return}
  const range=(editorClipboardRange()||editorSavedRange)?.cloneRange();
  closeToolbarPicker();
  const picker=document.getElementById(anchor.getAttribute('aria-controls'));
  if(picker.id==='blockPicker'){
    const current=rangeElement(range?.startContainer)?.closest('h1,h2,h3,blockquote')?.localName||'p';
    for(const option of picker.querySelectorAll('[data-format]')){
      option.setAttribute('aria-pressed',String(option.dataset.format===current));
    }
  }
  activeToolbarPicker={anchor,picker,range};
  anchor.setAttribute('aria-expanded','true');
  picker.classList.add('show');
  const rect=anchor.getBoundingClientRect();
  const width=picker.offsetWidth;
  const height=picker.offsetHeight;
  const below=rect.bottom+6;
  const left=rect.left+(rect.width-width)/2;
  picker.style.left=Math.max(8,Math.min(left,innerWidth-width-8))+'px';
  picker.style.top=(below+height<=innerHeight-8?below:Math.max(8,rect.top-height-6))+'px';
  if(keyboard)picker.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
}
function restorePickerSelection() {
  editorHost().focus({preventScroll:true});
  const range=activeToolbarPicker?.range;
  if(!range||!doc.contains(range.commonAncestorContainer))return;
  const selection=window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}
const blockPicker=document.getElementById('blockPicker');
blockPicker.addEventListener('click',event=>{
  const option=event.target.closest('button[data-format]');
  if(!option||!editorHost().isContentEditable||activeToolbarPicker?.picker!==blockPicker)return;
  restorePickerSelection();
  closeToolbarPicker();
  setBlockFormat(option.dataset.format);
});
blockPicker.addEventListener('keydown',event=>{
  const delta={ArrowUp:-1,ArrowDown:1}[event.key];
  if(!delta)return;
  event.preventDefault();
  const options=Array.from(blockPicker.querySelectorAll('button'));
  options[(options.indexOf(event.target)+delta+options.length)%options.length].focus();
});
function updateColorDots(index,mark) {
  const {anchor,picker}=activeToolbarPicker;
  anchor.style.setProperty('--mark-color',mark);
  picker.querySelectorAll('.color-dot').forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
}
function applyHlColor(index) {
  if(!activeToolbarPicker||!editorHost().isContentEditable)return;
  const color=hlColors[index];
  updateColorDots(index,color.mark);
  restorePickerSelection();
  document.execCommand('hiliteColor',false,color.bg);
  doc.querySelectorAll('span[style*="background-color"]').forEach(span=>span.classList.add('hl'));
  closeToolbarPicker();
  pushUndo();save();
}
function removeHighlight() {
  if(!activeToolbarPicker||!editorHost().isContentEditable)return;
  restorePickerSelection();
  const selection=window.getSelection();
  if(selection.isCollapsed){
    const span=selection.anchorNode?.parentElement?.closest('span.hl');
    if(span)span.replaceWith(...span.childNodes);
  }else{
    document.execCommand('hiliteColor',false,'transparent');
  }
  closeToolbarPicker();
  pushUndo();save();
}
function applyTextColorValue(index) {
  if(!activeToolbarPicker||!editorHost().isContentEditable)return;
  const color=textColors[index].color;
  updateColorDots(index,color);
  restorePickerSelection();
  document.execCommand('foreColor',false,color);
  closeToolbarPicker();
  pushUndo();save();
}
document.addEventListener('pointerdown',event=>{
  if(!activeToolbarPicker)return;
  const {anchor,picker}=activeToolbarPicker;
  if(!picker.contains(event.target)&&!anchor.contains(event.target))closeToolbarPicker();
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!activeToolbarPicker)return;
  const {anchor}=activeToolbarPicker;
  closeToolbarPicker();
  anchor.focus({preventScroll:true});
});
const editorToolbar=document.getElementById('fbar');
editorToolbar.addEventListener('scroll',closeToolbarPicker,{passive:true});
editorToolbar.addEventListener('wheel',event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.deltaX||editorToolbar.scrollWidth<=editorToolbar.clientWidth)return;
  event.preventDefault();
  editorToolbar.scrollLeft+=event.deltaY*(event.deltaMode===1?16:1);
},{passive:false});
window.addEventListener('resize',closeToolbarPicker);

const tableDialog=document.getElementById('tdDlg');
let tableRange=null;
function showTableDlg(){
  if(!editorHost().isContentEditable)return;
  tableRange=(editorClipboardRange()||editorSavedRange)?.cloneRange();
  tableDialog.showModal();
  tableDialog.querySelector('#tRows').select();
}
function hideTableDlg(){
  if(!tableDialog.open)return;
  tableDialog.close();
  if(editorHost().isContentEditable&&tableRange&&doc.contains(tableRange.commonAncestorContainer)){
    editorSavedRange=tableRange;
    restoreEditorSelection();
  }
  tableRange=null;
}
tableDialog.addEventListener('cancel',event=>{
  event.preventDefault();
  hideTableDlg();
});
tableDialog.addEventListener('submit',event=>{
  event.preventDefault();
  if(!editorHost().isContentEditable)return;
  const rows=tableDialog.querySelector('#tRows').valueAsNumber;
  const cols=tableDialog.querySelector('#tCols').valueAsNumber;
  const headers=Array.from({length:cols},(_,i)=>'<th>标题'+(i+1)+'</th>').join('');
  const row='<tr>'+'<td><br></td>'.repeat(cols)+'</tr>';
  const html='<table><thead><tr>'+headers+'</tr></thead><tbody>'+row.repeat(rows-1)+'</tbody></table><p><br></p>';
  hideTableDlg();
  if(!editorClipboardRange())editorHost().focus();
  document.execCommand('insertHTML',false,html);
  pushUndo();
  rememberEditorSelection();
  save();
});
function pickImg(){rememberEditorSelection();document.getElementById('imgPicker').click()}
function insertTodo(){restoreEditorSelection();document.execCommand('insertHTML',false,'<div class="todo-item"><input type="checkbox"><span class="todo-text">待办事项</span></div>');pushUndo();rememberEditorSelection();save()}
function insertCodeBlock(){
  restoreEditorSelection();
  const pre=createCodeBlock('plaintext');
  const code=pre.querySelector(':scope > code:not(.code-highlight-layer)');
  const sel=window.getSelection();
  if(sel.rangeCount&&doc.contains(sel.anchorNode)){
    const range=sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(pre);
  }else{
    doc.appendChild(pre);
  }
  const p=document.createElement('p');
  p.appendChild(document.createElement('br'));
  pre.parentNode.insertBefore(p,pre.nextSibling);
  placeCursorInCode(code,0);
  rememberEditorSelection();
  pushUndo();save();
}

function fileToEditorImage(f){
  return new Promise((resolve,reject)=>{
    const r=new FileReader();
    r.onerror=()=>reject(r.error);
    r.onload=ev=>{
      const data=ev.target.result;
      if(!/^data:image\//.test(data)||/^data:image\/gif/i.test(data)||data.length<900000){resolve(data);return}
      const img=new Image();
      img.onload=()=>{
        const max=1600,scale=Math.min(1,max/Math.max(img.width,img.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(img.width*scale));
        canvas.height=Math.max(1,Math.round(img.height*scale));
        const ctx=canvas.getContext('2d');
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        resolve(canvas.toDataURL('image/jpeg',0.86));
      };
      img.onerror=()=>resolve(data);
      img.src=data;
    };
    r.readAsDataURL(f);
  });
}
async function insertImageFile(f){
  if(!f)return;
  try{
    const src=await fileToEditorImage(f);
    restoreEditorSelection();
    document.execCommand('insertHTML',false,'<img src="'+src+'">');
    pushUndo();rememberEditorSelection();save();
  }catch(e){
    console.error('插入图片失败',e);
    alert('图片插入失败，请重试或换一张较小的图片。');
  }
}
function handleImg(e){const f=e.target.files[0];if(!f)return;insertImageFile(f);e.target.value=''}
let lastCodePasteAt=0,lastCodePasteText='';
function handleCodePaste(inCode,text){
  const normalized=normalizeCodePasteText(text);
  if(!normalized)return false;
  const now=Date.now();
  if(lastCodePasteText===normalized&&now-lastCodePasteAt<180)return true;
  lastCodePasteAt=now;
  lastCodePasteText=normalized;
  insertTextInCode(inCode,normalized);
  pushUndo();save();
  return true;
}
const EDITOR_CLIPBOARD_TYPE='application/x-gravilog-editor-selection';
const EDITOR_CLIPBOARD_BLOCKS='p,div,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,pre,table,hr';
let editorClipboard=null;

function editorClipboardRange(){
  const selection=window.getSelection();
  if(!selection||!selection.rangeCount)return null;
  const range=selection.getRangeAt(0);
  return doc.contains(range.commonAncestorContainer)?range:null;
}

function clipboardBlockEdge(range,block,start){
  const edge=document.createRange();
  edge.selectNodeContents(block);
  if(start)edge.setEnd(range.startContainer,range.startOffset);
  else edge.setStart(range.endContainer,range.endOffset);
  const fragment=edge.cloneContents();
  fragment.querySelectorAll('.code-highlight-layer,'+TASK_SOURCE_UI).forEach(layer=>layer.remove());
  return !fragment.textContent&&!fragment.querySelector('br,img,input,hr,.tex,.tex-display');
}

function writeEditorClipboard(e){
  if(e.defaultPrevented||!e.clipboardData||!editorHost().isContentEditable)return;
  const range=editorClipboardRange();
  if(!range||range.collapsed)return;

  const contents=document.createElement('div');
  contents.append(range.cloneContents());
  let ancestor=range.commonAncestorContainer;
  if(ancestor.nodeType!==Node.ELEMENT_NODE)ancestor=ancestor.parentElement;
  const taskRow=ancestor.closest('li[data-task-id]');
  const wholeTask=taskRow&&clipboardBlockEdge(range,taskRow,true)&&clipboardBlockEdge(range,taskRow,false);
  const block=editorBlockRootFromNode(ancestor);
  while(ancestor&&ancestor!==doc&&ancestor!==block&&!ancestor.matches('p,div,li,td,th,pre')){
    const wrapper=ancestor.cloneNode(false);
    wrapper.append(...contents.childNodes);
    contents.append(wrapper);
    ancestor=ancestor.parentElement;
  }
  if(wholeTask){
    const item=taskRow.cloneNode(false);
    const list=taskRow.parentElement.cloneNode(false);
    item.append(...contents.childNodes);
    list.append(item);
    contents.append(list);
  }else if(block&&block.matches(EDITOR_CLIPBOARD_BLOCKS)&&
      ((clipboardBlockEdge(range,block,true)&&clipboardBlockEdge(range,block,false))||
       (ancestor===block&&range.commonAncestorContainer===block&&block.matches('ul,ol')))){
    const wrapper=block.cloneNode(false);
    wrapper.append(...contents.childNodes);
    contents.append(wrapper);
  }
  contents.querySelectorAll('.code-highlight-layer,'+TASK_SOURCE_UI).forEach(layer=>layer.remove());
  if(e.type!=='cut')contents.querySelectorAll(TASK_SOURCE).forEach(block=>block.removeAttribute('data-task-id'));
  const token=crypto.getRandomValues(new Uint32Array(4)).join('-');
  editorClipboard={token,html:editorSnapshotElement(contents).innerHTML};
  e.clipboardData.setData(EDITOR_CLIPBOARD_TYPE,token);
  e.clipboardData.setData('text/html',editorClipboard.html);
  e.clipboardData.setData('text/plain',window.getSelection().toString());
  e.preventDefault();
  if(e.type==='cut'){
    pushUndo();
    const cut=range.cloneRange();
    const first=editorBlockRootFromNode(cut.startContainer);
    const last=editorBlockRootFromNode(cut.endContainer);
    if(wholeTask)cut.selectNode(taskRow.parentElement.children.length===1?taskRow.parentElement:taskRow);
    else{
      if(first&&clipboardBlockEdge(cut,first,true))cut.setStartBefore(first);
      if(last&&clipboardBlockEdge(cut,last,false))cut.setEndAfter(last);
    }
    if(wholeTask||(cut.startContainer===doc&&cut.endContainer===doc)){
      // Deleting complete siblings avoids leaving an empty heading or list for the typing handlers to rewrite.
      cut.deleteContents();
      const selection=window.getSelection();
      selection.removeAllRanges();
      selection.addRange(cut);
    }else{
      document.execCommand('delete');
    }
    pushUndo();
    rememberEditorSelection();
    save();
  }
}

function pasteEditorSelection(range){
  const template=document.createElement('template');
  template.innerHTML=editorClipboard.html;
  const fragment=template.content;
  fragment.querySelectorAll('[data-block-id]').forEach(el=>el.removeAttribute('data-block-id'));
  const taskSources=taskSourceBlocks();
  fragment.querySelectorAll(TASK_SOURCE).forEach(block=>{
    if(taskSources.has(block.dataset.taskId))block.removeAttribute('data-task-id');
  });
  const canvasIds=new Set(Array.from(doc.querySelectorAll('img[data-canvas-id]'),img=>img.dataset.canvasId));
  fragment.querySelectorAll('img[data-canvas-id]').forEach(img=>{
    if(canvasIds.has(img.dataset.canvasId))img.dataset.canvasId=canvasId();
    canvasIds.add(img.dataset.canvasId);
  });
  pushUndo();
  const block=editorBlockRootFromNode(range.startContainer);
  // At a block boundary, insert sibling blocks so Chromium does not merge the first one into the destination.
  if(range.collapsed&&fragment.querySelector(EDITOR_CLIPBOARD_BLOCKS)&&
      (range.startContainer===doc||(block&&clipboardBlockEdge(range,block,true)))){
    if(block)range.setStartBefore(block);
    const last=fragment.lastChild;
    range.insertNode(fragment);
    if(last)range.setStartAfter(last);
    range.collapse(true);
    const selection=window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }else{
    document.execCommand('insertHTML',false,template.innerHTML);
  }
  renderAllContent();
  pushUndo();
  rememberEditorSelection();
  save();
}

// Build fresh nodes. Clipboard markup, styles and event attributes stay inert.
function clipboardTableHTML(html,text){
  const out=document.createElement('div');
  const addLine=value=>{
    const p=document.createElement('p');
    p.textContent=value;
    if(!value)p.append(document.createElement('br'));
    out.append(p);
  };
  const source=/<table[\s>]/i.test(html)?html:/^\s*<table[\s>]/i.test(text)?text:'';
  if(source){
    const template=document.createElement('template');
    template.innerHTML=source;
    template.content.querySelectorAll('script,style,noscript,iframe,object,template').forEach(el=>el.remove());
    template.content.querySelectorAll('br').forEach(el=>el.replaceWith('\n'));
    function visit(node){
      if(node.nodeName==='TABLE'&&node.rows?.length){
        const table=document.createElement('table');
        for(const row of node.rows){
          const heading=row.parentElement.localName==='thead'||
            (row.rowIndex===0&&row.cells.length>0&&Array.from(row.cells).every(cell=>cell.localName==='th'));
          const section=heading?table.createTHead():table.tBodies[0]||table.createTBody();
          const tr=section.insertRow();
          for(const cell of row.cells){
            const dest=document.createElement(heading?'th':cell.localName);
            if(cell.colSpan>1)dest.colSpan=cell.colSpan;
            if(cell.rowSpan>1)dest.rowSpan=cell.rowSpan;
            const value=cell.textContent.trim();
            value.split('\n').forEach((line,i)=>{
              if(i||!value)dest.append(document.createElement('br'));
              dest.append(line);
            });
            tr.append(dest);
          }
        }
        out.append(table);
      }else if(node.querySelector?.('table'))node.childNodes.forEach(visit);
      else if(node.nodeType!==8&&node.textContent.trim())addLine(node.textContent.trim());
    }
    visit(template.content);
  }else{
    if(!text.includes('|')||!text.includes('-'))return '';
    const lines=text.replace(/\r\n?/g,'\n').trim().split('\n');
    const cells=line=>line.trim().replace(/^\||(?<!\\)\|$/g,'').split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,'|'));
    let start=0;
    for(let i=0;i+1<lines.length;i++){
      if(!lines[i].includes('|')||!lines[i+1].includes('|'))continue;
      const labels=cells(lines[i]),dividers=cells(lines[i+1]);
      if(labels.length!==dividers.length||!dividers.every(x=>/^:?-+:?$/.test(x)))continue;
      lines.slice(start,i).forEach(addLine);
      const table=document.createElement('table');
      function addRow(values,heading){
        const row=(heading?table.createTHead():table.tBodies[0]||table.createTBody()).insertRow();
        dividers.forEach((align,j)=>{
          const cell=document.createElement(heading?'th':'td');
          cell.textContent=values[j]||'';
          if(!cell.textContent)cell.append(document.createElement('br'));
          if(align.endsWith(':'))cell.style.textAlign=align.startsWith(':')?'center':'right';
          row.append(cell);
        });
      }
      addRow(labels,true);
      i++;
      while(lines[i+1]?.includes('|')&&cells(lines[i+1]).length<=labels.length)addRow(cells(lines[++i]),false);
      out.append(table);
      start=i+1;
    }
    if(!start)return '';
    lines.slice(start).forEach(addLine);
  }
  if(!out.querySelector('td,th'))return '';
  if(out.lastElementChild.matches('table'))addLine('');
  return out.innerHTML;
}

function pasteEditorContent(e,clipboard){
  if(e.defaultPrevented||!clipboard)return;
  const inCode=getCursorCode()||e.target.closest?.('pre code:not(.code-highlight-layer)');
  const html=clipboard.getData('text/html')||'';
  const text=clipboard.getData('text/plain')||plainTextFromHTML(html);
  const range=editorClipboardRange();
  if(activeTex&&texSelection(activeTex.el)){
    e.preventDefault();
    if(text)document.execCommand('insertText',false,text.replace(/\r\n?|\n/g,' '));
    return;
  }
  if(!inCode&&range&&pasteChecklistLines(e,range,text))return;
  if(!inCode&&range&&editorClipboard&&clipboard.getData(EDITOR_CLIPBOARD_TYPE)===editorClipboard.token){
    e.preventDefault();
    pasteEditorSelection(range);
  }else if(inCode){
    e.preventDefault();
    handleCodePaste(inCode,text);
  }else{
    const table=clipboardTableHTML(html,text);
    if(!table&&!text)return;
    e.preventDefault();
    if(table){
      pushUndo();
      document.execCommand('insertHTML',false,table);
      rememberEditorSelection();
    }else insertDatedPaste(text);
    pushUndo();save();
  }
}

doc.addEventListener('copy',writeEditorClipboard);
doc.addEventListener('cut',writeEditorClipboard);
doc.addEventListener('beforeinput',function(e){
  if(e.inputType==='insertFromPaste')pasteEditorContent(e,e.dataTransfer);
});
doc.addEventListener('paste',function(e){
  if(e.defaultPrevented||!e.clipboardData)return;
  if(/<table[\s>]/i.test(e.clipboardData.getData('text/html'))){
    pasteEditorContent(e,e.clipboardData);
    if(e.defaultPrevented)return;
  }
  const items=e.clipboardData.items;
  for(let i=0;i<items.length;i++){
    if(items[i].kind==='file'&&items[i].type.startsWith('image/')){
      e.preventDefault();insertImageFile(items[i].getAsFile());return;
    }
  }
  pasteEditorContent(e,e.clipboardData);
  if(e.defaultPrevented)return;
  // Paste text into code block → highlight handled by input event listener
  const td=e.target.closest&&e.target.closest('td,th');
  if(!td&&!e.target.closest('pre code'))setTimeout(()=>{doc.querySelectorAll('pre').forEach(pre=>{ensureCodeBlock(pre);const code=pre.querySelector(':scope > code:not(.code-highlight-layer)');if(document.activeElement!==code)rehighlightCode(code,false)})},100);
});

function escAttr(s){return String(s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
function escHTML(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
