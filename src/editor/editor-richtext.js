
bindTexEditor();
const CODE_LANGS=[
  ['plaintext','Text'],['python','Python'],['javascript','JavaScript'],['typescript','TypeScript'],
  ['java','Java'],['cpp','C++'],['csharp','C#'],['go','Go'],['rust','Rust'],['bash','Bash'],
  ['sql','SQL'],['json','JSON'],['yaml','YAML'],['xml','XML'],['html','HTML'],['css','CSS'],['markdown','Markdown']
];
function normalizeCodeLang(lang){
  const key=String(lang||'plaintext').toLowerCase().replace(/^language-/,'');
  const aliases={plain:'plaintext',text:'plaintext',txt:'plaintext',js:'javascript',ts:'typescript',sh:'bash',shell:'bash',c:'cpp','c++':'cpp','c#':'csharp',md:'markdown'};
  const val=aliases[key]||key;
  return CODE_LANGS.some(([id])=>id===val)?val:'plaintext';
}
function codeLangOptions(active){
  const lang=normalizeCodeLang(active);
  return CODE_LANGS.map(([id,label])=>'<option value="'+id+'"'+(id===lang?' selected':'')+'>'+label+'</option>').join('');
}
function createCodeBlock(lang){
  const active=normalizeCodeLang(lang);
  const pre=document.createElement('pre');
  const code=document.createElement('code');
  code.className='language-'+active;
  code.setAttribute('contenteditable','true');
  code.setAttribute('spellcheck','false');
  code.appendChild(document.createElement('br'));
  pre.appendChild(code);
  const sel=document.createElement('select');
  sel.className='code-lang';
  sel.setAttribute('aria-label','代码语言');
  sel.setAttribute('contenteditable','false');
  sel.innerHTML=codeLangOptions(active);
  pre.appendChild(sel);
  const dots=document.createElement('span');
  dots.className='code-dots';
  dots.setAttribute('contenteditable','false');
  dots.textContent='···';
  pre.appendChild(dots);
  appendCodeDeleteButton(pre);
  return pre;
}
function getCodeLang(code){
  const cls=Array.from(code.classList).find(c=>c.startsWith('language-'));
  return normalizeCodeLang(cls||'plaintext');
}
function syncCodeSelect(select,lang){
  const active=normalizeCodeLang(lang);
  select.value=active;
  Array.from(select.options).forEach(opt=>{
    if(opt.value===active)opt.setAttribute('selected','selected');
    else opt.removeAttribute('selected');
  });
}
function ensureCodeBlock(pre){
  const code=pre.querySelector(':scope > code:not(.code-highlight-layer)');
  if(!code)return;
  code.setAttribute('contenteditable','true');
  code.setAttribute('spellcheck','false');
  const active=getCodeLang(code);
  ensureCodeHighlightLayer(pre);
  let select=pre.querySelector('select.code-lang');
  const oldLabel=pre.querySelector('span.code-lang');
  if(!select){
    select=document.createElement('select');
    select.className='code-lang';
    select.setAttribute('contenteditable','false');
    const oldLang=oldLabel?oldLabel.textContent:active;
    select.innerHTML=codeLangOptions(oldLang);
    if(oldLabel)oldLabel.replaceWith(select);else pre.appendChild(select);
  }
  select.setAttribute('aria-label','代码语言');
  syncCodeSelect(select,active);
  if(!pre.querySelector('.code-dots')){
    const dots=document.createElement('span');
    dots.className='code-dots';
    dots.setAttribute('contenteditable','false');
    dots.textContent='···';
    pre.appendChild(dots);
  }
  appendCodeDeleteButton(pre);
}
function ensureCodeHighlightLayer(pre){
  let layer=pre.querySelector(':scope > .code-highlight-layer');
  if(!layer){
    layer=document.createElement('div');
    layer.className='code-highlight-layer hljs';
    layer.setAttribute('contenteditable','false');
    layer.setAttribute('aria-hidden','true');
    pre.appendChild(layer);
  }
  const code=pre.querySelector(':scope > code:not(.code-highlight-layer)');
  if(code&&layer.previousElementSibling!==code)code.after(layer);
  return layer;
}
function appendCodeDeleteButton(pre){
  pre.querySelectorAll('.code-delete').forEach(btn=>btn.remove());
  return;
  if(pre.querySelector('.code-delete'))return;
  const btn=document.createElement('button');
  btn.type='button';
  btn.className='code-delete';
  btn.setAttribute('contenteditable','false');
  btn.title='删除代码块';
  btn.setAttribute('aria-label','删除代码块');
  btn.textContent='×';
  pre.appendChild(btn);
}
function placeCursorInCode(code,offset){
  code.focus();
  const sel=window.getSelection();
  const range=document.createRange();
  if(!code.textContent){
    range.setStart(code,0);
  }else{
    const walker=document.createTreeWalker(code,NodeFilter.SHOW_TEXT,null);
    let pos=0,placed=false;
    while(walker.nextNode()){
      const node=walker.currentNode;
      if(pos+node.length>=offset){
        range.setStart(node,Math.max(0,offset-pos));
        placed=true;
        break;
      }
      pos+=node.length;
    }
    if(!placed)range.selectNodeContents(code);
  }
  range.collapse(true);
  sel.removeAllRanges();sel.addRange(range);
}
function rehighlightCode(code,keepCursor){
  renderCodeHighlight(code,keepCursor);
}
function getCursorOffsetInCode(code){
  const s=window.getSelection();if(!s.rangeCount)return null;
  const range=s.getRangeAt(0);
  if(!code.contains(range.startContainer))return null;
  const preRange=document.createRange();
  preRange.selectNodeContents(code);
  preRange.setEnd(range.startContainer,range.startOffset);
  return preRange.toString().length;
}
let codeHighlightTimer=null,codeComposing=false;
function plainTextFromCode(code){
  return code?code.textContent||'':'';
}
function highlightedCodeHTML(code,text){
  const lang=getCodeLang(code);
  if(lang==='plaintext')return escHTML(text);
  if(lang==='python')return highlightPythonCode(text);
  if(typeof hljs==='undefined')return escHTML(text);
  try{
    if(hljs.getLanguage&&hljs.getLanguage(lang)){
      return hljs.highlight(text,{language:lang,ignoreIllegals:true}).value;
    }
    return hljs.highlightAuto(text).value;
  }catch(e){
    return escHTML(text);
  }
}
function highlightPythonCode(text){
  const src=String(text||'');
  const keywords=new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'.split(' '));
  const builtins=new Set('abs all any bool bytes callable chr classmethod dict dir enumerate filter float format frozenset getattr hasattr hash help id input int isinstance issubclass iter len list map max min next object open ord pow print property range repr reversed round set setattr slice sorted staticmethod str sum super tuple type vars zip'.split(' '));
  let out='',i=0;
  const add=(s,cls)=>{out+=cls?'<span class="'+cls+'">'+escHTML(s)+'</span>':escHTML(s)};
  while(i<src.length){
    const rest=src.slice(i);
    const triple=rest.match(/^(?:[rRuUbBfF]{0,2})("""|''')/);
    if(triple){
      const quote=triple[1],start=i,endIdx=src.indexOf(quote,i+triple[0].length);
      i=endIdx>=0?endIdx+quote.length:src.length;
      add(src.slice(start,i),'hljs-string');
      continue;
    }
    const str=rest.match(/^(?:[rRuUbBfF]{0,2})("|')/);
    if(str){
      const quote=str[1],start=i;
      i+=str[0].length;
      while(i<src.length){
        if(src[i]==='\\'){i+=2;continue}
        const ch=src[i++];
        if(ch===quote)break;
        if(ch==='\n')break;
      }
      add(src.slice(start,i),'hljs-string');
      continue;
    }
    const comment=rest.match(/^#[^\n]*/);
    if(comment){add(comment[0],'hljs-comment');i+=comment[0].length;continue}
    const deco=rest.match(/^@[A-Za-z_][\w.]*/);
    if(deco){add(deco[0],'hljs-meta');i+=deco[0].length;continue}
    const num=rest.match(/^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?j?)/);
    if(num){add(num[0],'hljs-number');i+=num[0].length;continue}
    const word=rest.match(/^[A-Za-z_]\w*/);
    if(word){
      const value=word[0];
      if(keywords.has(value))add(value,'hljs-keyword');
      else if(builtins.has(value))add(value,'hljs-built_in');
      else add(value);
      i+=value.length;
      continue;
    }
    add(src[i]);
    i++;
  }
  return out;
}
const pendingCodeLayers=new WeakMap();
function updateCodeHighlightLayer(code,text){
  const pre=code&&code.closest&&code.closest('pre');
  if(!pre)return;
  const layer=ensureCodeHighlightLayer(pre);
  clearTimeout(pendingCodeLayers.get(code));
  if(androidEditor||(blinkEditor&&text.length>=4096)){
    // Show the editable text immediately. A stale mirror would hide the
    // characters being typed until the tokenizer and layout both finished.
    if(layer.firstChild)layer.replaceChildren();
    pendingCodeLayers.set(code,setTimeout(()=>{
      pendingCodeLayers.delete(code);
      if(!doc.contains(code)||!pre.classList.contains('code-editing')||composingStats)return;
      layer.innerHTML=highlightedCodeHTML(code,plainTextFromCode(code))||' ';
    },150));
    return;
  }
  layer.innerHTML=highlightedCodeHTML(code,text)||' ';
}
function renderCodeHighlight(code,keepCursor){
  if(!code)return;
  const offset=keepCursor?getCursorOffsetInCode(code):null;
  const text=plainTextFromCode(code);
  if(document.activeElement===code){
    renderCodePlainText(code,text,keepCursor?offset:null);
    return;
  }
  const pre=code.closest&&code.closest('pre');
  if(pre)pre.classList.remove('code-editing');
  code.innerHTML=highlightedCodeHTML(code,text);
  code.classList.add('hljs');
  code.setAttribute('data-highlighted','yes');
  if(!text)code.appendChild(document.createElement('br'));
  if(keepCursor&&offset!==null)placeCursorInCode(code,offset);
}
function renderCodePlainText(code,text,offset){
  if(!code)return;
  clearTimeout(codeHighlightTimer);
  code.textContent=text;
  code.classList.remove('hljs');
  code.removeAttribute('data-highlighted');
  const pre=code.closest&&code.closest('pre');
  if(pre)pre.classList.add('code-editing');
  updateCodeHighlightLayer(code,text);
  if(!text)code.appendChild(document.createElement('br'));
  if(offset!==null&&offset!==undefined)placeCursorInCode(code,offset);
}
function setCodeTextPlain(code,text,start,end,backward){
  if(!code)return;
  clearTimeout(codeHighlightTimer);
  code.textContent=text;
  code.classList.remove('hljs');
  code.removeAttribute('data-highlighted');
  const pre=code.closest&&code.closest('pre');
  if(pre)pre.classList.add('code-editing');
  updateCodeHighlightLayer(code,text);
  if(!text)code.appendChild(document.createElement('br'));
  selectRangeInCode(code,start,end,backward);
}
function scheduleCodeHighlight(code,delay=120){
  if(!code||codeComposing)return;
  clearTimeout(codeHighlightTimer);
  codeHighlightTimer=setTimeout(()=>{
    if(doc.contains(code)&&document.activeElement!==code)renderCodeHighlight(code,false);
  },delay);
}

doc.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&event.altKey&&!event.shiftKey&&event.code==='KeyF'&&!event.isComposing){
    event.preventDefault();
    if(!event.repeat)toggleFoldSelection();
  }
},true);

function editorBlockRootFromNode(node){
  let el=node&&node.nodeType===1?node:node&&node.parentElement;
  while(el&&!editorBlockParent(el)){
    if(editorBlockParent(el.parentElement))return el;
    el=el.parentElement;
  }
  return null;
}
function activeEditorBlockRoot(){
  const sel=window.getSelection();
  if(!sel||!sel.rangeCount)return null;
  return editorBlockRootFromNode(sel.anchorNode);
}
function renderDecorations(root){
  const formulas=root.matches(EDITOR_TEX_SELECTOR)?[root]:root.querySelectorAll(EDITOR_TEX_SELECTOR);
  formulas.forEach(el=>{if(!el.matches(TEX_EDITING))renderEditorTex(el)});
  const pres=root.matches&&root.matches('pre')?[root]:Array.from(root.querySelectorAll('pre'));
  pres.forEach(pre=>{
    ensureCodeBlock(pre);
    const code=pre.querySelector(':scope > code:not(.code-highlight-layer)');
    if(code&&!code.classList.contains('hljs'))rehighlightCode(code,false);
  });
}
function renderEditorBlock(root,defer=false){
  if(!root)return;
  normalizeEditorTypography(root);
  syncTodoCheckboxState(root);
  if(root.matches(".doc-checklist"))refreshChecklist(root);
  root.querySelectorAll(".doc-checklist").forEach(refreshChecklist);
  if(!defer)renderDecorations(root);
  root.querySelectorAll('span[style*="background-color"]').forEach(s=>{
    if(!s.classList.contains('hl'))s.classList.add('hl');
  });
  root.querySelectorAll('a[href]').forEach(a=>{
    const href=normalizeLinkHref(a.getAttribute('href'));
    if(href){
      a.setAttribute('href',href);
      a.target='_blank';
      a.rel='noopener noreferrer';
    }else{
      a.removeAttribute('href');
    }
  });
}
function renderActiveEditorBlock(){
  if(getCursorCode())return;
  renderEditorBlock(activeEditorBlockRoot());
}
// Keep searchable text and canonical markup available throughout the document.
// Only build expensive highlight/KaTeX trees close to the viewport. The
// observer never substitutes a placeholder into an undo or export snapshot.
let deferredRendering;
function renderAllContent(){
  deferredRendering?.disconnect();
  deferredRendering=null;
  repairListWrappers();
  normalizeEditorTypography(doc);
  if(!doc.firstElementChild)return renderEditorBlock(doc);
  const longJournal=typeof directoryHandle!=='undefined' && directoryHandle?.journal &&
    (isEditorGroup(doc.firstElementChild)||doc.childElementCount>=EDIT_WINDOW_MIN) && typeof IntersectionObserver!=='undefined';
  if(!longJournal){
    for(const root of Array.from(diaryBlocks()))if(root.nodeType===1)renderEditorBlock(root);
    return;
  }
  const observer=new IntersectionObserver(entries=>{
    if(observer!==deferredRendering)return;
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting)continue;
      observer.unobserve(target);
      if(doc.contains(target))renderDecorations(target);
    }
  },{root:doc,rootMargin:'1000px 0px'});
  deferredRendering=observer;
  // Most days are plain paragraphs. One selector scan avoids running a set of
  // independent tree walks per paragraph, including on low-end phones.
  const roots=new Set();
  for(const match of doc.querySelectorAll('.todo-item,.doc-checklist,pre,span[style*="background-color"],a[href],'+EDITOR_TEX_SELECTOR)){
    let root=match;
    while(!editorBlockParent(root.parentNode))root=root.parentNode;
    roots.add(root);
  }
  for(const root of roots){
    const lazy=root.matches('pre,'+EDITOR_TEX_SELECTOR)||root.querySelector('pre,'+EDITOR_TEX_SELECTOR);
    renderEditorBlock(root,!!lazy);
    if(lazy)observer.observe(root);
  }
}
// Deferred KaTeX loads before DOMContentLoaded.
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',renderAllContent,{once:true});
else renderAllContent();
function foldBlockFromNode(node){
  return editorBlockParent(node?.parentNode)&&node.nodeType===Node.TEXT_NODE?node:editorBlockRootFromNode(node);
}
function isFoldedBlock(block){
  return !!block?.classList?.contains('folded-block');
}
function atFoldBlockEdge(block,node,offset,start){
  const edge=document.createRange();
  edge.selectNodeContents(block);
  if(start)edge.setEnd(node,offset);
  else edge.setStart(node,offset);
  return !edge.toString().replace(/\u200b/g,'')&&!edge.cloneContents().querySelector('br,img,input,hr,pre,table,.tex,.tex-display');
}
function selectionFoldBlocks(range){
  if(!range||!doc.contains(range.commonAncestorContainer))return [];
  const first=foldBlockFromNode(range.startContainer);
  if(range.collapsed){
    if(first)return [first];
    if(!editorBlockParent(range.startContainer))return [];
    const children=range.startContainer.childNodes;
    let previous=children[range.startOffset-1],next=children[range.startOffset];
    if(isEditorGroup(previous))previous=previous.lastChild;
    if(isEditorGroup(next))next=next.firstChild;
    const block=isFoldedBlock(previous)?previous:(next||previous);
    return block?[block]:[];
  }
  const last=foldBlockFromNode(range.endContainer);
  return Array.from(diaryBlocks()).filter(block=>{
    if(block.nodeType!==Node.ELEMENT_NODE&&!(block.nodeType===Node.TEXT_NODE&&block.textContent.trim()))return false;
    if(!range.intersectsNode(block))return false;
    if(first===last)return true;
    if(block===first&&atFoldBlockEdge(block,range.startContainer,range.startOffset,false))return false;
    return block!==last||!atFoldBlockEdge(block,range.endContainer,range.endOffset,true);
  });
}
function foldedContents(block){
  return Array.from((block.querySelector(':scope > .fold-content')||block).childNodes);
}
function wrapFoldBlocks(blocks){
  const box=document.createElement('div');
  box.className='folded-block';
  box.dataset.folded='1';
  box.contentEditable='false';
  box.tabIndex=0;
  box.setAttribute('role','button');
  box.setAttribute('aria-label','展开隐藏内容');
  const content=document.createElement('div');
  content.className='fold-content';
  box.appendChild(content);
  blocks[0].before(box);
  for(const block of blocks){
    if(isFoldedBlock(block)){
      content.append(...foldedContents(block));
      block.remove();
    }else if(block.nodeType===Node.TEXT_NODE){
      const paragraph=document.createElement('p');
      paragraph.append(block);
      content.append(paragraph);
    }else{
      content.append(block);
    }
  }
  return box;
}
function unwrapFoldBlock(block){
  const restored=foldedContents(block);
  block.replaceWith(...restored);
  return restored.find(node=>node.nodeType===Node.ELEMENT_NODE)||restored[0];
}
function setBlocksFolded(blocks,folded){
  if(editorReadOnly||!editorHost().isContentEditable)return;
  const valid=blocks.filter(block=>editorBlockParent(block.parentNode)&&(folded||isFoldedBlock(block)));
  if(!valid.length)return;
  pushUndo();
  const target=folded?wrapFoldBlocks(valid):valid.map(unwrapFoldBlock).find(Boolean);
  // Keep the caret outside the hidden content so the next keystroke still edits the note.
  doc.focus({preventScroll:true});
  if(target){
    const range=document.createRange();
    if(folded)range.setStartAfter(target);
    else range.selectNodeContents(target);
    range.collapse(false);
    const selection=window.getSelection();
    selection.removeAllRanges();selection.addRange(range);
  }
  rememberEditorSelection();
  pushUndo();
  save();
}
function toggleFoldSelection(){
  expandEditor();
  const selection=window.getSelection();
  const current=selection.rangeCount?selection.getRangeAt(0):null;
  const range=current&&doc.contains(current.commonAncestorContainer)?current:editorSavedRange;
  const blocks=selectionFoldBlocks(range);
  setBlocksFolded(blocks,!blocks.every(isFoldedBlock));
}

// ===== Auto-save =====
let activeRenderTimer=null;
function scheduleActiveRender(structureChanged=false){
  clearTimeout(activeRenderTimer);
  activeRenderTimer=setTimeout(()=>{
    if(composingStats)return;
    autoRenderCheck();
    // Typing in a long list must not re-typeset every formula in its other items.
    if(structureChanged)renderActiveEditorBlock();
  },0);
}
function commitKeyboardEdit(){
  pushUndo();
  // Keep the undo boundary, but batch disk writes with the surrounding typing.
  if(androidEditor||usesDesktopDrafts())scheduleEditorSave();
  else save();
}
function scheduleEditorSave(){
  undoPending=true;
  scheduleLocalDraftSave();
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>{saveTimer=null;queueFileWrite(latestFileSnapshot)},FILE_WRITE_DELAY);
}
doc.addEventListener('input',e=>{
  // Only compositionend commits an IME candidate.
  if(e.isComposing||composingStats||e.target.matches('.todo-item input[type=checkbox]'))return;
  trackDailyWriting(e);
  scheduleEditorSave();
  const activeCode=getCursorCode();
  if(activeTex&&texSelection(activeTex.el))return;
  if(activeCode){
    const text=androidEditor&&!isDeleteInput(e)?null:plainTextFromCode(activeCode);
    if(isDeleteInput(e)&&!text)restoreFenceFromCodeBlock(activeCode);
    else updateCodeHighlightLayer(activeCode,text);
    return;
  }
  if(isDeleteInput(e)){
    const block=activeEditorBlockRoot();
    if(isHeadingBlock(block)&&!(block.textContent||'').trim()){
      restoreHeadingMarkdown(block);
      return;
    }
  }
  if(!pastingWriting && e.inputType?.startsWith('insert') && /[)）]$/.test(e.data||''))renderPendingMarkdownLink();
  // Native splits only move existing content. Rebuilding the enclosing list
  // would re-render formulas and code in every unrelated item on Enter.
  const plain=e.inputType==='insertText'||e.inputType==='insertReplacementText'||
    e.inputType==='insertParagraph'||e.inputType==='insertLineBreak'||isDeleteInput(e);
  if(blinkEditor && (e.inputType==='insertText'||e.inputType==='insertReplacementText') && e.data && !/[\s$`*]$/.test(e.data))return;
  scheduleActiveRender(!plain);
});
doc.addEventListener('click',e=>{
  if(editorReadOnly)return;
  const folded=e.target&&e.target.closest&&e.target.closest('.folded-block');
  if(folded&&doc.contains(folded)&&!getDocSelectionRange()){
    e.preventDefault();
    setBlocksFolded([folded],false);
  }
});
doc.addEventListener('blur',flushEditorDraft);
doc.addEventListener('keydown',function(e){
  if(e.isComposing||composingStats)return;
  // Character insertion needs no block, checklist or formula dispatch.
  if(androidEditor&&e.key==='Unidentified')return;
  if(blinkEditor&&!activeTex&&e.key.length===1&&e.key!==' '&&e.key!=='#')return;
  if(isFoldedBlock(e.target)&&(e.key==='Enter'||e.key===' ')){
    e.preventDefault();
    setBlocksFolded([e.target],false);
    return;
  }
  if((e.key===' '||e.key==='Enter')&&!e.ctrlKey&&!e.altKey&&!e.metaKey)renderPendingMarkdownLink();
  if(blinkEditor && e.key==='Enter' && !activeTex && getSelection().isCollapsed){
    const node=getSelection().anchorNode;
    const block=rangeElement(node)?.closest('p');
    // Let Chromium split plain paragraphs natively. Keep the code fence
    // shortcut and all nested structures on the full command path.
    if(block && editorBlockParent(block.parentNode) && !block.hasAttribute('data-task-id') &&
       !(node.nodeType===Node.TEXT_NODE && node.data.startsWith('```')))return;
  }
  if(handleChecklistKey(e))return;
  if(handleTexKeydown(e))return;
  if(handleTableNavigation(e))return;
  if(e.key==='Tab'&&finishTexWithTab(e))return;
  if(e.key==='Enter'&&handleCodeEnter(e))return;
  if((e.key==='Backspace'||e.key==='Delete')&&handleEmptyCodeBlockExit(e))return;
  if((e.key==='#'||e.key==='Backspace'||e.key==='Delete')&&handleHeadingMarkerKey(e))return;
  if(e.key==='Enter'&&!e.shiftKey&&handleHeadingEnter(e))return;
  if(['Backspace','Delete','Enter'].includes(e.key)&&handleListBoundary(e,e.key))return;
  if(e.key==='Enter'){handleMdEnter(e)}
  if(e.key==='Tab'){handleTab(e)}
});
let idleDraft=null;
function cancelLocalCapture(){
  clearTimeout(localSaveTimer);
  if(idleDraft!==null)cancelIdleCallback(idleDraft);
  idleDraft=null;
}
function afterTypingPause(){
  if(composingStats)return;
  if(!androidEditor||!window.requestIdleCallback){captureLocalDraft();return}
  // Give a pending WebView paint priority. The independent 3s deadline
  // still protects continuous typing, even if there is no idle frame.
  idleDraft=requestIdleCallback(captureLocalDraft,{timeout:80});
}
function cancelDraftTimers(){
  clearTimeout(saveTimer);
  cancelLocalCapture();
  clearTimeout(maxDraftTimer);
  clearTimeout(activeRenderTimer);
  saveTimer=localSaveTimer=maxDraftTimer=null;
  draftDeadline=0;
}
function flushEditorDraft(){
  if(androidEditor)desktopDirectoryAPI?.flushDraftEncoding?.();
  if(!syncReady||(!saveTimer&&!localSaveTimer&&!latestFileSnapshot))return;
  if(latestFileSnapshot&&!localSaveTimer&&!undoPending){
    cancelDraftTimers();
    queueFileWrite(latestFileSnapshot);
  }else save();
}
window.addEventListener('beforeunload',flushEditorDraft);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushEditorDraft()});

function restoreCursorInCode(code,offset){
  placeCursorInCode(code,offset);
}

function syncTodoCheckboxState(root=doc){
  if(!root||!root.querySelectorAll)return;
  const items=root.matches?.('.todo-item')?[root]:root.querySelectorAll('.todo-item');
  items.forEach(item=>{
    const cb=item.querySelector('input[type="checkbox"]');
    if(!cb)return;
    if(!cb.closest('.todo-hit')){
      const hit=document.createElement('label');
      hit.className='todo-hit';
      hit.contentEditable='false';
      cb.before(hit);
      hit.append(cb);
      cb.setAttribute('aria-label','完成待办');
    }
    const checked=!!(cb.checked||cb.hasAttribute('checked')||item.classList.contains('checked'));
    cb.checked=checked;
    cb.toggleAttribute('checked',checked);
    item.classList.toggle('checked',checked);
  });
}

function save(){
  cancelDraftTimers();
  const snapshot=saveLocalDraft(true);
  renderCal();
  queueFileWrite(snapshot);
}
let maxDraftTimer=null,draftDeadline=0;
function captureLocalDraft(){
  // A timer from the preceding word can expire while the IME is still open.
  // Leave it pending for compositionend to re-arm, or for an explicit flush.
  if(composingStats)return;
  cancelLocalCapture();
  clearTimeout(maxDraftTimer);
  localSaveTimer=maxDraftTimer=null;
  draftDeadline=0;
  const snapshot=saveLocalDraft(true,{normalize:false});
  if(usesDesktopDrafts())persistDesktopDraft(snapshot);
  renderCal({writingOnly:true});
}
function scheduleLocalDraftSave(){
  editVersion++;
  setPendingSync(true);
  cancelLocalCapture();
  localSaveTimer=setTimeout(afterTypingPause,LOCAL_SAVE_DELAY);
  // Preserve the maximum wait across successive IME composition sessions.
  if(!draftDeadline)draftDeadline=performance.now()+3000;
  if(!maxDraftTimer)maxDraftTimer=setTimeout(()=>{
    maxDraftTimer=null;
    captureLocalDraft();
  },Math.max(0,draftDeadline-performance.now()));
}
function saveLocalDraft(pending,options={}){
  markDate();
  flushDailyWriting();
  if(options.normalize!==false)normalizeEditorTypography(doc);
  // Checkbox commands and checklist construction already mirror checked
  // into markup. Keep the full repair pass for explicit saves and imports.
  if(!androidEditor||options.normalize!==false)syncTodoCheckboxState(doc);
  // Explicit saves often follow pushUndo(). Recheck mutations without adding
  // another history entry so these saves can reuse the same media blocks.
  let history=null;
  if(!composingStats){
    if(undoPending)history=pushUndo();
    else if(androidEditor||usesDesktopDrafts())history=captureSnapshot(undoStack.at(-1),{assignIds:false});
  }
  if(!history)refreshTaskSources();
  // Leave large image strings shared until a full export or sync actually
  // needs contiguous text. Incremental recovery consumes the blocks directly.
  const body=history&&usesDesktopDrafts()&&desktopDirectoryAPI?.saveDraftBlocks
    ?history.reduce((text,block)=>text+block.html,'')
    :history?snapshotHTML(history):editorSnapshotHTML();
  const snapshot={doc:body,dates:getDates(),stats:getStats(),todos:getTodos(),profile:diaryProfile.current(),savedAt:new Date().toISOString()};
  if(history)rememberSnapshotBlocks(snapshot,history);
  const cacheFailedBefore=cacheWriteFailed;
  trySaveLocalSnapshot(snapshot);
  if(cacheWriteFailed!==cacheFailedBefore)updateStorStatus(fileWritable);
  if(cacheWriteFailed&&!usesDesktopDrafts()&&!localSaveErrorShown){
    localSaveErrorShown=true;
    alert('本地缓存空间不足，当前修改尚未保存在本机。请等待文件写入完成或导出备份。');
  }
  if(pending)setPendingSync(true);
  latestFileSnapshot=snapshot;
  return snapshot;
}
function markDate(){const d=getDates();const t=todayStr();if(!d.includes(t)){d.push(t);saveDates(d)}}
let replacedChars=0,composingStats=false;
function writtenChars(text){return (text||'').replace(/[\s\u200b]+/g,'').length}
function resetWritingBaseline(){replacedChars=0;composingStats=false}
function selectedWritingChars(){
  const selection=window.getSelection();
  return selection.isCollapsed?0:writtenChars(selection.toString());
}
doc.addEventListener('beforeinput',event=>{
  if(composingStats||event.isComposing)return;
  // Android keyboards may dispatch beforeinput without a corresponding keydown.
  const key = {deleteContentBackward:'Backspace', deleteContentForward:'Delete', insertParagraph:'Enter'}[event.inputType];
  if(key && handleListBoundary(event,key))return;
  replacedChars=event.inputType.startsWith('insert')?selectedWritingChars():0;
});
doc.addEventListener('compositionstart',()=>{
  clearTimeout(activeRenderTimer);
  composingStats=true;
  replacedChars=selectedWritingChars();
});
doc.addEventListener('compositionend',event=>{
  composingStats=false;
  trackDailyWriting(event);
  scheduleEditorSave();
  if(/[)）]$/.test(event.data||''))renderPendingMarkdownLink();
  const code=getCursorCode();
  if(code)updateCodeHighlightLayer(code,androidEditor?null:plainTextFromCode(code));
  else if(!blinkEditor||!event.data||/[\s$`*]$/.test(event.data))scheduleActiveRender();
});
function trackDailyWriting(event){
  if(event.isComposing||composingStats)return;
  const incoming=event.data??event.dataTransfer?.getData('text/plain');
  const delta=writtenChars(incoming)-replacedChars;
  replacedChars=0;
  if(delta>0){
    const date=todayStr();
    pendingWritingChars.set(date,(pendingWritingChars.get(date)||0)+delta);
  }
}
function flushDailyWriting(){
  if(!pendingWritingChars.size)return;
  const stats=getStats();
  for(const [date,chars] of pendingWritingChars)stats[date]=(stats[date]||0)+chars;
  saveStats(stats);
  pendingWritingChars.clear();
}

// ===== Toolbar show/hide =====
doc.addEventListener('focus',()=>document.getElementById('fbar').classList.add('show'));
doc.addEventListener('blur',()=>setTimeout(()=>{
  if(document.getElementById('imgBar').classList.contains('show'))return;
  if(!document.activeElement||!document.activeElement.closest('.fbar,.ctx-bar,.td-dlg')){
    hideCtxBars();
  }
},200));

// ===== Auto-render: LaTeX + Inline Markdown + Block Shortcuts =====
function isAtMarkdownBlockStart(node,offset=0){
  const block=getCursorBlock()||node.parentElement.closest('td,th')||doc;
  const prefix=document.createRange();
  prefix.selectNodeContents(block);
  prefix.setEnd(node,offset);
  return !prefix.toString().replace(/\u200b/g,'')&&!prefix.cloneContents().querySelector('img,br,table,hr,.tex,.tex-display');
}

function autoRenderCheck(){
  const s=window.getSelection();
  if(!s.rangeCount||!s.isCollapsed||document.activeElement!==editorHost())return;
  let n=s.anchorNode;
  if(!n)return;

  // If inside a code block, skip
  if(n.parentElement?.closest('.doc-checklist,pre,code,[contenteditable="false"],.tex-editing'))return;

  // Get the text node
  if(n.nodeType!==3)return;

  const t=n.textContent;
  const off=s.anchorOffset;
  if(off<=0||!/[\s$`*]/.test(t[off-1]))return;
  const before=t.substring(0,off);

  // === Block-level shortcuts ===
  // Skip inline rendering if this looks like a code block fence in progress
  if(/```/.test(before))return;

  // Heading: # ~ ######
  const hm=before.match(/^(#{1,6})\s+$/);
  if(hm&&isAtMarkdownBlockStart(n)){const rest=n.textContent.substring(hm[0].length);n.textContent=rest||'​';document.execCommand('formatBlock',false,'h'+hm[1].length);return}

  // Todo: - [ ] or - [x] (must check before unordered list)
  const tm=before.match(/^- \[([ xX])\]\s+$/);
  const block=getCursorBlock();
  const li=block?.matches('li')&&block;
  const marker=li?before.match(/^\[([ xX])\]\s+$/):tm;
  if(marker&&isAtMarkdownBlockStart(n)&&!block?.dataset.taskId&&!block?.matches('.folded-block,.todo-item')){
    const item=document.createElement('div');
    item.className='todo-item';
    item.innerHTML='<input type="checkbox"><span class="todo-text"></span>';
    const body=item.lastElementChild;
    item.firstElementChild.checked=marker[1]!==' ';
    n.deleteData(0,off);
    if(li){
      const list=li.parentElement;
      const tail=listTail(list);
      while(li.nextSibling)tail.append(li.nextSibling);
      list.after(item);
      if(tail.children.length)item.after(tail);
      li.remove();
      if(!list.children.length)list.remove();
    }else if(block)block.replaceWith(item);
    else n.replaceWith(item);
    if(block)body.append(...block.childNodes);
    else body.append(n);
    if(!body.textContent&&!body.querySelector('img,br'))body.append(document.createElement('br'));
    syncTodoCheckboxState(item);
    placeCursorInBlock(body);
    return;
  }

  // Unordered list: - or * (alone on line)
  if(/^[-*]\s+$/.test(before)&&isAtMarkdownBlockStart(n)){insertList('ul',{markerNode:n,markerLength:before.length});return}

  // Ordered list: 1. (alone on line)
  if(/^\d+\.\s+$/.test(before)&&isAtMarkdownBlockStart(n)){insertList('ol',{markerNode:n,markerLength:before.length});return}

  // Blockquote: >
  if(/^>\s+$/.test(before)&&isAtMarkdownBlockStart(n)){const rest=n.textContent.substring(before.length);n.textContent=rest||'​';document.execCommand('formatBlock',false,'blockquote');return}

  // === Inline rendering ===
  // 1. Display math: $$...$$
  const dmIdx=before.lastIndexOf('$$');
  if(dmIdx>0){
    const openIdx=before.lastIndexOf('$$',dmIdx-1);
    if(openIdx>=0&&openIdx<dmIdx-1){
      const latex=before.substring(openIdx+2,dmIdx);
      const trailing=before.substring(dmIdx+2);
      if(latex.length>0&&!latex.includes('$$')&&trailing.trim()===''){
        doRenderLatex(n,openIdx,dmIdx+2,latex,true);
        return;
      }
    }
  }

  // 2. Inline math: $...$
  if(before.endsWith('$')&&before.length>1){
    let closeIdx=before.length-1;
    if(closeIdx>0&&before[closeIdx-1]==='$')return;
    let openIdx=-1;
    for(let i=closeIdx-1;i>=0;i--){
      if(before[i]==='$'){
        if(i>0&&before[i-1]==='$')continue;
        if(i+1<=closeIdx&&before[i+1]==='$')continue;
        openIdx=i;break;
      }
    }
    if(openIdx>=0&&closeIdx>openIdx+1){
      if(openIdx>0&&before[openIdx-1]==='$')return;
      const latex=before.substring(openIdx+1,closeIdx);
      if(latex.length>0&&!latex.includes('$')){
        doRenderLatex(n,openIdx,off,latex,false);
        return;
      }
    }
  }

  // 3. Inline code: `...`
  const cm=before.match(/`([^`]+)`$/);
  if(cm){const start=off-cm[0].length;doReplaceInline(n,start,off,cm[1],'code');return}

  // 4. Bold: **...**
  const bm=before.match(/\*\*([^*]+)\*\*$/);
  if(bm){const start=off-bm[0].length;doReplaceInline(n,start,off,bm[1],'b');return}

  // 5. Italic: *...* (not **)
  const im=before.match(/(?:^|[^*])\*([^*]+)\*$/);
  if(im){
    let openPos=-1;
    for(let i=before.length-2;i>=0;i--){
      if(before[i]==='*'&&(i===0||before[i-1]!=='*')&&(before[i+1]!=='*')){
        openPos=i;break;
      }
    }
    if(openPos>=0){
      const txt=before.substring(openPos+1,before.length-1);
      if(txt.length>0&&!txt.includes('*')){
        doReplaceInline(n,openPos,off,txt,'i');return;
      }
    }
  }
}

function finishTexWithTab(e){
  if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing)return false;
  const selection=window.getSelection();
  const node=selection.anchorNode;
  if(!selection.isCollapsed||node?.nodeType!==Node.TEXT_NODE||
      !doc.contains(node)||node.parentElement.closest('pre,code,[contenteditable="false"]'))return false;
  const end=selection.anchorOffset;
  const match=node.data.slice(0,end).match(/(^|[^$\\])(\${1,2})((?:\\.|[^$\\\r\n])+)$/);
  if(!match||!match[3].trim())return false;
  e.preventDefault();
  doRenderLatex(node,end-match[2].length-match[3].length,end,match[3],match[2]==='$$');
  return true;
}

function doRenderLatex(node,start,end,latex,display){
  const before=node.textContent.substring(0,start);
  const after=node.textContent.substring(end);
  const parent=node.parentNode;
  if(!parent)return;

  const bf=document.createTextNode(before);
  const af=document.createTextNode(after||'​');
  const el=createEditorTex(latex,display);

  parent.insertBefore(bf,node);
  parent.insertBefore(el,node);
  parent.insertBefore(af,node);
  parent.removeChild(node);

  renderEditorTex(el);

  // Cursor into the after-text node so user can keep typing / press Enter
  const sel=window.getSelection();const range=document.createRange();
  range.setStart(af,after?0:1);range.collapse(true);sel.removeAllRanges();sel.addRange(range);
  commitKeyboardEdit();
}

function doReplaceInline(node,start,end,text,tag){
  const before=node.textContent.substring(0,start);
  const after=node.textContent.substring(end);
  const parent=node.parentNode;
  if(!parent)return;

  const bf=document.createTextNode(before);
  const af=document.createTextNode(after||'​');
  const el=document.createElement(tag);
  el.textContent=text;

  parent.insertBefore(bf,node);
  parent.insertBefore(el,node);
  parent.insertBefore(af,node);
  parent.removeChild(node);

  const sel=window.getSelection();const range=document.createRange();
  range.setStart(af,after?after.length:1);range.collapse(true);sel.removeAllRanges();sel.addRange(range);
  commitKeyboardEdit();
}

function normalizeLinkHref(raw){
  const href=(raw||'').trim();
  if(!href||/[\u0000-\u001f\u007f\s]/.test(href))return '';
  const lower=href.toLowerCase();
  if(/^(javascript|data|vbscript):/.test(lower))return '';
  if(/^(https?:|mailto:|tel:)/i.test(href))return href;
  if(/^(#|\/|\.\/|\.\.\/)/.test(href))return href;
  return 'https://'+href;
}

// Walk only adjacent inline text. Dates, formatting and IME commits can split
// one Markdown token across several nodes, even when it looks continuous.
function adjacentLinkText(node, forward) {
  const inline = el => el?.matches?.('span,b,strong,em,i,u,s,del,mark,sub,sup,font') &&
    !el.matches('.tex,.tex-display,.katex,[contenteditable="false"]');
  const sibling = forward ? 'nextSibling' : 'previousSibling';
  while (!node[sibling]) {
    if (!inline(node.parentElement)) return null;
    node = node.parentElement;
  }
  node = node[sibling];
  while (inline(node)) {
    const child = forward ? node.firstChild : node.lastChild;
    if (!child) return null;
    node = child;
  }
  return node.nodeType === Node.TEXT_NODE ? node : null;
}

function markdownLinkParts(text) {
  if (!/[)）]$/.test(text)) return null;
  // Find the matching opening parenthesis, not the first ')' in a URL.
  let depth = 1, open = text.length - 1;
  while (open > 0 && depth) {
    const ch = text[--open];
    if (ch === ')' || ch === '）') depth++;
    if (ch === '(' || ch === '（') depth--;
  }
  if (depth) return null;
  const end = text[open - 1] === '\\' ? open - 2 : open - 1;
  const bracket = {']':'[','】':'【','］':'［'}[text[end]];
  if (!bracket) return null;
  const start = text.lastIndexOf(bracket, end - 1);
  if (start < 0 || /[!\\]/.test(text[start - 1] || '')) return null;
  const label = text.slice(start + 1, end);
  const raw = text.slice(open + 1, -1).trim();
  if (!label.trim() || /[\r\n\]】］]/.test(label) || /[\r\n]/.test(text.slice(open))) return null;
  const href = normalizeLinkHref(raw);
  return href ? {start, end, raw, href} : null;
}

function renderPendingMarkdownLink(pasted = false) {
  const selection = getSelection();
  let node = selection.anchorNode, offset = selection.anchorOffset;
  if (!selection.isCollapsed || !node || !editorHost().isContentEditable ||
      !editorHost().contains(node) || composingStats) return false;
  if (node.nodeType === Node.ELEMENT_NODE) {
    node = node.childNodes[offset - 1];
    while (node?.lastChild) node = node.lastChild;
    offset = node?.length;
  }
  if (node?.nodeType !== Node.TEXT_NODE ||
      node.parentElement.closest('pre,code,a,.tex,.tex-display,.katex,.doc-checklist,[contenteditable="false"]')) return false;
  // A pasted URL can end just before an existing closing delimiter.
  const closes = ch => ch === ')' || ch === '）';
  if (pasted) {
    const next = offset === node.length ? adjacentLinkText(node, true) : node;
    const index = next === node ? offset : 0;
    if (next && closes(next.data[index]) && !markdownLinkParts(node.data.slice(0, offset))) {
      node = next;
      offset = index + 1;
    }
  }
  if (!closes(node.data[offset - 1])) return false;

  const runs = [];
  let text = '';
  for (let part = node; part && text.length < 16384; part = adjacentLinkText(part, false)) {
    const end = part === node ? offset : part.length;
    const start = Math.max(0, end - (16384 - text.length));
    text = part.data.slice(start, end) + text;
    runs.push({part, start, length: end - start});
    if (start) break;
  }
  const match = markdownLinkParts(text);
  if (!match) return false;
  runs.reverse();
  function point(index) {
    for (const run of runs) {
      if (index < run.length) return [run.part, run.start + index];
      index -= run.length;
    }
    return [node, offset];
  }

  const label = document.createRange();
  // Clone through both brackets so a label wholly inside one bold or
  // dated span keeps that wrapper even when the delimiters are outside it.
  label.setStart(...point(match.start));
  const [last, end] = point(match.end);
  label.setEnd(last, end + 1);
  const link = document.createElement('a');
  link.setAttribute('href', match.href);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.title = match.raw;
  link.append(label.cloneContents());
  const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
  const first = walker.nextNode();
  let final = first;
  while (walker.nextNode()) final = walker.currentNode;
  final.deleteData(final.length - 1, 1);
  first.deleteData(0, 1);

  const source = document.createRange();
  source.setStart(...point(match.start));
  source.setEnd(node, offset);
  pushUndo();
  source.deleteContents();
  source.insertNode(link);
  // Keep the next keystroke out of the anchor, including at end of line.
  const after = document.createTextNode('\u200b');
  link.after(after);
  selection.collapse(after, 1);
  rememberEditorSelection();
  commitKeyboardEdit();
  return true;
}

// ===== Markdown shortcuts =====

function getCursorBlock(){
  const s=window.getSelection();if(!s.rangeCount)return null;
  let n=s.anchorNode;
  while(n&&n!==doc){
    if(n.nodeType===1&&['P','DIV','H1','H2','H3','H4','H5','H6','LI','BLOCKQUOTE'].includes(n.nodeName))return n;
    n=n.parentNode;
  }
  return null;
}

function isHeadingBlock(block){
  return !!(block&&/^H[1-6]$/.test(block.nodeName));
}

function setBlockFormat(format){
  if(!['p','h1','h2','h3','blockquote'].includes(format))return;
  const range=editorClipboardRange();
  if(!range||!editorHost().isContentEditable)return;
  const protectedBlocks='pre,table,.todo-item,.doc-checklist,.folded-block,.tex-editing,[data-task-id]';
  if(rangeElement(range.startContainer).closest(protectedBlocks)||
     (!range.collapsed&&range.cloneContents().querySelector(protectedBlocks))){
    showTaskFeedback('请在普通段落中切换样式');
    return;
  }
  pushUndo();
  document.execCommand('formatBlock',false,format);
  rememberEditorSelection();
  pushUndo();
  save();
}

function handleHeadingEnter(e){
  const heading=getCursorBlock();
  if(!isHeadingBlock(heading))return false;
  e.preventDefault();
  const sel=window.getSelection();
  const withinHeading=heading.contains(sel.anchorNode);
  const hasContent=heading.textContent.replace(/\u200b/g,'').trim()||heading.querySelector('img,.tex,.tex-display');
  const p=document.createElement('p');
  if(withinHeading&&sel.isCollapsed&&hasContent&&isAtMarkdownBlockStart(sel.anchorNode,sel.anchorOffset)){
    p.appendChild(document.createElement('br'));
    heading.before(p);
  }else{
    const tail=document.createRange();
    tail.selectNodeContents(heading);
    if(withinHeading)tail.setStart(sel.anchorNode,sel.anchorOffset);
    else tail.collapse(false);
    p.appendChild(tail.extractContents());
    if(!heading.textContent&&!heading.querySelector('br,img,.tex,.tex-display'))heading.replaceChildren(document.createElement('br'));
    if(isEmptyParagraph(p)&&!p.querySelector('br'))p.replaceChildren(document.createElement('br'));
    heading.after(p);
  }
  placeCursorInBlock(p);
  commitKeyboardEdit();
  return true;
}
function headingLevel(block){
  return isHeadingBlock(block)?parseInt(block.nodeName.slice(1),10):0;
}
function replaceHeadingLevel(heading,level){
  const next=document.createElement('h'+Math.max(1,Math.min(6,level)));
  while(heading.firstChild)next.appendChild(heading.firstChild);
  heading.replaceWith(next);
  return next;
}
function cursorOffsetInBlock(block){
  const sel=window.getSelection();
  if(!sel||!sel.rangeCount||!block.contains(sel.anchorNode))return 0;
  return textOffsetInElement(block,sel.anchorNode,sel.anchorOffset);
}
function restoreHeadingMarkdown(heading){
  if(!isHeadingBlock(heading)||!heading.parentNode)return false;
  const level=headingLevel(heading)||1;
  const p=document.createElement('p');
  p.append('#'.repeat(level)+' ');
  if(heading.textContent.replace(/\u200b/g,'')||heading.querySelector('img,.tex,.tex-display'))p.append(...heading.childNodes);
  heading.replaceWith(p);
  setCursorInText(p,p.textContent.length);
  commitKeyboardEdit();
  return true;
}
function handleHeadingMarkerKey(e){
  const heading=getCursorBlock();
  if(!isHeadingBlock(heading))return false;
  const offset=cursorOffsetInBlock(heading);
  const text=(heading.textContent||'').replace(/\u200b/g,'');
  if((e.key==='Backspace'||e.key==='Delete')&&!text.trim()){
    e.preventDefault();
    return restoreHeadingMarkdown(heading);
  }
  if(offset!==0)return false;
  const level=headingLevel(heading);
  if(e.key==='#'){
    if(level>=6)return false;
    e.preventDefault();
    const next=replaceHeadingLevel(heading,level+1);
    setCursorInText(next,0);
    commitKeyboardEdit();
    return true;
  }
  if(e.key==='Backspace'){
    e.preventDefault();
    if(level>1){
      const next=replaceHeadingLevel(heading,level-1);
      setCursorInText(next,0);
      commitKeyboardEdit();
      return true;
    }
    return restoreHeadingMarkdown(heading);
  }
  return false;
}

function setCursorInText(el,offset){
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,null);
  let pos=0,last=null;
  while(walker.nextNode()){
    const node=walker.currentNode;
    last=node;
    const next=pos+node.length;
    if(next>=offset){
      const range=document.createRange();
      range.setStart(node,Math.max(0,offset-pos));
      range.collapse(true);
      const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
      return;
    }
    pos=next;
  }
  const range=document.createRange();
  if(last)range.setStart(last,last.length);
  else range.setStart(el,0);
  range.collapse(true);
  const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
}

function textOffsetInElement(el,node,offset){
  const range=document.createRange();
  range.selectNodeContents(el);
  try{range.setEnd(node,offset)}catch(e){return el.textContent.length}
  return range.toString().length;
}

function ensureEditableLine(){
  const p=document.createElement('p');
  p.appendChild(document.createElement('br'));
  doc.appendChild(p);
  const range=document.createRange();
  range.setStart(p,0);range.collapse(true);
  const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
  return p;
}

function placeCursorInBlock(block){
  const range=document.createRange();
  range.setStart(block,0);
  range.collapse(true);
  const sel=window.getSelection();
  sel.removeAllRanges();sel.addRange(range);
}

function listTail(list) {
  const tail = list.cloneNode(false);
  tail.removeAttribute('id');
  tail.removeAttribute('data-block-id');
  return tail;
}

// Split every enclosing list at the exit point. The right halves follow the
// new paragraph from innermost to outermost, in their original reading order.
function replaceListRow(row, blocks) {
  let node = row;
  const output = [...blocks];
  let remove = true;
  while (node.parentElement?.matches('li,ul,ol')) {
    const parent = node.parentElement;
    const tail = parent.matches('li') ? document.createDocumentFragment() : listTail(parent);
    while (node.nextSibling) tail.append(node.nextSibling);
    if (tail.children.length || tail.textContent.trim()) output.push(tail);
    if (remove) node.remove();
    node = parent;
    remove = !node.children.length && !node.textContent.trim();
  }
  node.after(...output);
  if (remove) node.remove();
}

function emptyListContent(node) {
  const content = 'ul,ol,img,hr,table,pre,svg,video,audio,input,.tex,.tex-display,[contenteditable="false"],[data-task-id]';
  return !node.matches?.(content) && !node.querySelector?.(content) && !/[^\s\u200b]/.test(node.textContent);
}

// Earlier versions could leave an empty bullet around a sublist and append
// normal paragraphs inside it. Only lift an unlabelled, same-kind wrapper.
function emptyListOwner(li) {
  if (!li.matches('ul > li') || li.hasAttribute('data-task-id') ||
      li.closest('.doc-checklist,.folded-block,pre,.katex')) return null;
  const nested = li.querySelector(':scope > ul');
  if (!nested?.querySelector(':scope > li')) return null;
  for (let n = li.firstChild; n !== nested; n = n.nextSibling) {
    if (!emptyListContent(n)) return null;
  }
  return nested;
}

function promoteListChildren(li, nested) {
  const first = nested.querySelector(':scope > li');
  li.before(...nested.childNodes);
  const trailing = document.createDocumentFragment();
  while (nested.nextSibling) trailing.append(nested.nextSibling);
  if (trailing.children.length || trailing.textContent.trim()) replaceListRow(li, [trailing]);
  else li.remove();
  return first;
}

function repairListWrappers() {
  // Work inside out so multiple empty levels collapse in one pass.
  for (const nested of [...doc.querySelectorAll('ul > li > ul')].reverse()) {
    const li = nested.parentElement;
    if (li && emptyListOwner(li) === nested) promoteListChildren(li, nested);
  }
  // Browser-generated legacy lists could also contain paragraphs directly.
  for (const p of doc.querySelectorAll(':is(ul,ol) > p')) {
    if (p.parentElement?.matches('ul,ol')) replaceListRow(p, [p]);
  }
}

function unwrapListItem(li) {
  pushUndo();
  const blocks = [];
  let paragraph;
  for (const child of [...li.childNodes]) {
    if (child.matches?.('p,div,h1,h2,h3,h4,h5,h6,blockquote,ul,ol,table,pre,hr')) {
      blocks.push(child);
      paragraph = null;
    } else {
      if (!paragraph) {
        paragraph = document.createElement('p');
        blocks.push(paragraph);
      }
      paragraph.append(child);
    }
  }
  if (!blocks.length || blocks[0].matches('ul,ol')) blocks.unshift(document.createElement('p'));
  const first = blocks[0];
  if (first.matches('p,div') && emptyListContent(first)) first.replaceChildren(document.createElement('br'));
  if (li.dataset.taskId) first.dataset.taskId = li.dataset.taskId;
  replaceListRow(li, blocks);
  finishListEdit(first);
}

function finishListEdit(block) {
  placeCursorInBlock(block);
  rememberEditorSelection();
  commitKeyboardEdit();
}

function handleListBoundary(event, key) {
  if (event.defaultPrevented || !event.cancelable || !editorHost().isContentEditable ||
      event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
  const range = editorClipboardRange();
  if (!range?.collapsed) return false;
  const el = rangeElement(range.startContainer);
  const li = el?.closest('li');
  if (!li?.parentElement?.matches('ul,ol') || !li.isContentEditable ||
      el.closest('pre,table,.doc-checklist,.todo-item,.tex-editing')) return false;

  // Ordinary typing and deletion within a line stay native.
  if (range.startContainer.nodeType === Node.TEXT_NODE && range.startOffset &&
      /[^\s\u200b]/.test(range.startContainer.data.slice(0, range.startOffset))) return false;
  const back = key === 'Backspace';
  const atStart = key !== 'Enter' && atFoldBlockEdge(li, range.startContainer, range.startOffset, true);
  const nested = atStart && emptyListOwner(li);
  if (nested) {
    event.preventDefault();
    pushUndo();
    finishListEdit(promoteListChildren(li, nested));
    return true;
  }
  // A paragraph after a named sublist may be intentional. Lift it only
  // when the writer explicitly backspaces at the paragraph boundary.
  const paragraph = el.closest('p,div');
  if (back && paragraph?.parentElement === li && paragraph.previousElementSibling?.matches('ul,ol') &&
      atFoldBlockEdge(paragraph, range.startContainer, range.startOffset, true)) {
    event.preventDefault();
    pushUndo();
    replaceListRow(paragraph, [paragraph]);
    finishListEdit(paragraph);
    return true;
  }
  if (!(back && atStart) && !emptyListContent(li)) return false;
  event.preventDefault();
  const list = li.parentElement;
  if (back && list.parentElement.matches('li,ul,ol')) {
    const siblings = [...list.children];
    const following = siblings.slice(siblings.indexOf(li) + 1);
    outdentListItems(list, [li], following);
    finishListEdit(li);
  } else unwrapListItem(li);
  return true;
}

function insertList(kind,opts){
  doc.focus();
  const tag=kind==='ol'?'ol':'ul';
  const sel=window.getSelection();
  if(!sel.rangeCount)return;
  let block=getCursorBlock();
  if(!block)block=ensureEditableLine();

  if(block.nodeName==='LI'){
    if(block.parentNode&&block.parentNode.nodeName.toLowerCase()===tag)unwrapListItem(block);
    else document.execCommand(tag==='ol'?'insertOrderedList':'insertUnorderedList');
    return;
  }

  const anchor=sel.anchorNode;
  const anchorOffset=sel.anchorOffset;
  const markerNode=opts&&opts.markerNode;
  const markerLength=opts&&opts.markerLength||0;
  let cursorOffset=0;
  if(markerNode&&block.contains(markerNode)){
    const start=textOffsetInElement(block,markerNode,0);
    const before=markerNode.textContent.slice(0,markerLength);
    const after=markerNode.textContent.slice(markerLength);
    markerNode.textContent=after;
    cursorOffset=start;
  }else if(block.contains(anchor)){
    cursorOffset=textOffsetInElement(block,anchor,anchorOffset);
  }

  const list=document.createElement(tag);
  const li=document.createElement('li');
  if(block.dataset.taskId)li.dataset.taskId=block.dataset.taskId;
  while(block.firstChild)li.appendChild(block.firstChild);
  if(!li.textContent.trim()&&!li.querySelector('img,table,pre,.tex,.tex-display'))li.innerHTML='<br>';
  list.appendChild(li);
  block.replaceWith(list);
  setCursorInText(li,cursorOffset);
  commitKeyboardEdit();
}

function getCursorCode(){
  const s=window.getSelection();if(!s.rangeCount)return null;
  let n=s.anchorNode;
  if(!n)return null;
  if(n.nodeType===3)n=n.parentElement;
  return n&&n.closest?n.closest('pre code'):null;
}

function getTextOffsetInCode(code,node,offset){
  if(node.nodeType===Node.TEXT_NODE&&node===code.firstChild)return offset;
  const range=document.createRange();
  range.selectNodeContents(code);
  range.setEnd(node,offset);
  return range.toString().length;
}

function getSelectionOffsetsInCode(code){
  const s=window.getSelection();if(!s.rangeCount)return null;
  if(!code.contains(s.anchorNode)||!code.contains(s.focusNode))return null;
  const a=getTextOffsetInCode(code,s.anchorNode,s.anchorOffset);
  const f=s.isCollapsed?a:getTextOffsetInCode(code,s.focusNode,s.focusOffset);
  return {start:Math.min(a,f),end:Math.max(a,f),backward:a>f};
}

function getCodePointAtOffset(code,offset){
  const walker=document.createTreeWalker(code,NodeFilter.SHOW_TEXT,null);
  let pos=0,last=null;
  while(walker.nextNode()){
    const node=walker.currentNode;
    last=node;
    if(pos+node.length>=offset)return {node,offset:Math.max(0,offset-pos)};
    pos+=node.length;
  }
  if(last)return {node:last,offset:last.length};
  return {node:code,offset:0};
}

function selectRangeInCode(code,start,end,backward){
  code.focus();
  const sel=window.getSelection();
  const range=document.createRange();
  const a=getCodePointAtOffset(code,start);
  const b=getCodePointAtOffset(code,end);
  range.setStart(a.node,a.offset);
  range.setEnd(b.node,b.offset);
  sel.removeAllRanges();
  if(backward&&sel.extend){
    const endRange=document.createRange();
    endRange.setStart(b.node,b.offset);
    endRange.collapse(true);
    sel.addRange(endRange);
    sel.extend(a.node,a.offset);
  }else{
    sel.addRange(range);
  }
}
function normalizeCodePasteText(text){
  return String(text||'').replace(/\r\n?/g,'\n');
}
function insertTextInCode(code,text){
  const sel=getSelectionOffsetsInCode(code);if(!sel)return false;
  const insert=normalizeCodePasteText(text);
  const current=code.textContent||'';
  const next=current.slice(0,sel.start)+insert+current.slice(sel.end);
  const pos=sel.start+insert.length;
  setCodeTextPlain(code,next,pos,pos,false);
  return true;
}
function isDeleteInput(e){
  return !!(e&&typeof e.inputType==='string'&&e.inputType.startsWith('delete'));
}
function codeFenceTextFor(code){
  const lang=getCodeLang(code);
  return lang&&lang!=='plaintext'?'```'+lang:'```';
}
function isEmptyParagraph(el){
  return !!(el&&el.nodeName==='P'&&!(el.textContent||'').trim()&&!el.querySelector('img,table,pre,.tex,.tex-display'));
}
function restoreFenceFromCodeBlock(code){
  if(!code)return false;
  const pre=code.closest&&code.closest('pre');
  if(!pre||!pre.parentNode)return false;
  const text=codeFenceTextFor(code);
  const p=document.createElement('p');
  p.textContent=text;
  const next=pre.nextElementSibling;
  pre.replaceWith(p);
  if(isEmptyParagraph(next))next.remove();
  placeCursorInBlock(p);
  setCursorInText(p,text.length);
  commitKeyboardEdit();
  return true;
}
function handleEmptyCodeBlockExit(e){
  const code=getCursorCode();
  if(!code)return false;
  if(plainTextFromCode(code)!=='')return false;
  e.preventDefault();
  return restoreFenceFromCodeBlock(code);
}

function handleMdEnter(e){
  // Code block: ``` or ```python — triggered by Enter
  const s=window.getSelection();if(s.rangeCount){
    const n=s.anchorNode;
    if(n&&n.nodeType===3){
      const t=n.textContent;const off=s.anchorOffset;
      const before=t.substring(0,off);
      const clm=before.match(/^```(\w+)$/);
      if((clm||/^```$/.test(before))&&isAtMarkdownBlockStart(n)){
        e.preventDefault();
        const block=getCursorBlock();
        const lang=clm?clm[1]:'plaintext';
        const pre=createCodeBlock(lang);
        const code=pre.querySelector(':scope > code:not(.code-highlight-layer)');
        if(block){block.replaceWith(pre);}else{n.textContent='';doc.insertBefore(pre,null);}
        const p=document.createElement('p');p.appendChild(document.createElement('br'));
        pre.after(p);
        placeCursorInCode(code,0);
        commitKeyboardEdit();return;
      }
    }
  }

  const blk=getCursorBlock();if(!blk)return;
  // Continue todo
  if(blk.classList&&blk.classList.contains('todo-item')){
    e.preventDefault();
    // Empty todo → exit todo mode
    if(blk.textContent.trim()===''){
      const p=document.createElement('p');p.innerHTML='<br>';
      blk.after(p);blk.remove();
      const range=document.createRange();range.setStart(p,0);range.collapse(true);
      const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
      commitKeyboardEdit();return;
    }
    const newItem=document.createElement('div');
    newItem.className='todo-item';
    newItem.innerHTML='<input type="checkbox"><span class="todo-text"><br></span>';
    syncTodoCheckboxState(newItem);
    blk.after(newItem);
    // Move cursor into new todo text
    const textSpan=newItem.querySelector('.todo-text');
    const range=document.createRange();
    range.setStart(textSpan,0);range.collapse(true);
    const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
    commitKeyboardEdit();
  }
}

function handleTab(e){
  if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||!editorHost().isContentEditable)return;
  const code=getCursorCode();
  if(code){
    e.preventDefault();
    e.shiftKey?outdentCodeSelection(code):indentCodeSelection(code);
    scheduleEditorSave();
    return;
  }
  changeListLevel(e);
  // Keep a text Tab inside the editor, without overwriting a selection.
  if(e.defaultPrevented||e.target!==editorHost())return;
  const selection=window.getSelection();
  if(!doc.contains(selection.focusNode))return;
  e.preventDefault();
  if(!e.shiftKey&&selection.isCollapsed)document.execCommand('insertText',false,'  ');
}

function changeListLevel(event) {
  const selection = window.getSelection();
  if (!selection.rangeCount) return;
  const range = selection.getRangeAt(0).cloneRange();
  const backwards = selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset;
  // The browser can leave an endpoint on the list itself after a paste or
  // when selecting whole rows. Anchor inside the moved items before reparenting.
  const collapsed = range.collapsed;
  if (range.startContainer.matches?.('ul,ol')) {
    const list = range.startContainer;
    const next = list.childNodes[range.startOffset];
    const item = next?.nodeType === Node.TEXT_NODE ? next.nextElementSibling : next;
    if (collapsed && range.startOffset > 0) {
      const previous = list.childNodes[range.startOffset - 1];
      const row = previous.nodeType === Node.TEXT_NODE ? previous.previousElementSibling : previous;
      if (row?.matches('li')) range.setStart(row, row.childNodes.length);
    } else if (item?.matches('li')) range.setStart(item, 0);
    if (collapsed) range.collapse(true);
  }
  if (!collapsed && range.endContainer.matches?.('ul,ol')) {
    const previous = range.endContainer.childNodes[range.endOffset - 1];
    const row = previous?.nodeType === Node.TEXT_NODE ? previous.previousElementSibling : previous;
    if (row?.matches('li')) range.setEnd(row, row.childNodes.length);
  }
  const first = rangeElement(range.startContainer)?.closest('li');
  let last = rangeElement(range.endContainer)?.closest('li');
  const list = first?.parentElement;
  if (!list?.matches('ul,ol') || !doc.contains(list)) return;
  event.preventDefault();
  if (last?.parentElement !== list) return;
  if (first !== last && atFoldBlockEdge(last, range.endContainer, range.endOffset, true) && last.previousElementSibling?.matches('li')) {
    last = last.previousElementSibling;
    range.setEnd(last, last.childNodes.length);
  }
  const siblings = Array.from(list.children);
  const end = siblings.indexOf(last) + 1;
  const items = siblings.slice(siblings.indexOf(first), end);
  if (!items.every(item => item.matches('li'))) return;

  const { startContainer, startOffset, endContainer, endOffset } = range;
  if (event.shiftKey) {
    if (!outdentListItems(list, items, siblings.slice(end))) return;
  } else if (!indentListItems(list, items)) return;
  if (backwards) selection.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset);
  else selection.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset);
  rememberEditorSelection();
  commitKeyboardEdit();
}

function indentListItems(list, items) {
  let previous = items[0].previousElementSibling;
  const legacyLists = [];
  // Older browser commands sometimes stored sublists beside their parent item.
  while (previous?.matches('ul,ol')) {
    legacyLists.unshift(previous);
    previous = previous.previousElementSibling;
  }
  if (!previous?.matches('li')) return false;

  pushUndo();
  previous.append(...legacyLists);
  let nested = previous.lastElementChild;
  if (nested?.tagName !== list.tagName) {
    nested = document.createElement(list.tagName);
    previous.append(nested);
  }
  nested.append(...items);
  return true;
}

function outdentListItems(list, items, following) {
  const owner = list.parentElement.matches('li') ? list.parentElement : list;
  const outer = owner.parentElement;
  if (!outer?.matches('ul,ol')) return false;

  pushUndo();
  owner.after(...items);
  if (following.length) {
    // Keep later siblings after the moved items in reading order.
    const tail = list.firstElementChild === following[0] ? list : listTail(list);
    if (tail !== list) tail.append(...following);
    items.at(-1).append(tail);
  } else if (!list.firstElementChild) {
    list.remove();
  }
  return true;
}

function getCellTextStart(cell){
  const walker=document.createTreeWalker(cell,NodeFilter.SHOW_TEXT,null);
  const node=walker.nextNode();
  if(node)return {node,offset:0};
  return {node:cell,offset:0};
}

function placeCursorInTableCell(cell){
  if(!cell)return;
  activeTableCell=cell;
  const pos=getCellTextStart(cell);
  doc.focus({preventScroll:true});
  window.getSelection().collapse(pos.node,pos.offset);
  rememberEditorSelection();
  cell.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
}

function handleTableNavigation(e){
  // Let the editing engine handle text, wrapped lines, Shift and IME selection.
  if(e.key!=='Tab'||e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||!doc.isContentEditable)return false;
  const cell=rangeElement(window.getSelection().focusNode)?.closest('td,th');
  if(!cell||!doc.contains(cell)||getCursorCode())return false;
  const table=cell.closest('table');
  const cells=Array.from(table.rows).flatMap(row=>Array.from(row.cells));
  const index=cells.indexOf(cell);
  if(index<0)return false;
  e.preventDefault();
  const next=cells[index+(e.shiftKey?-1:1)];
  if(next)placeCursorInTableCell(next);
  else{
    // Exit into adjacent text if present, never wrap to the other end.
    const sibling=e.shiftKey?table.previousElementSibling:table.nextElementSibling;
    if(sibling?.matches('p,h1,h2,h3,h4,h5,h6,blockquote,div')&&sibling.isContentEditable){
      const range=document.createRange();
      range.selectNodeContents(sibling);
      range.collapse(!e.shiftKey);
      window.getSelection().collapse(range.startContainer,range.startOffset);
      activeTableCell=null;
      rememberEditorSelection();
      sibling.scrollIntoView({block:'nearest'});
    }
  }
  return true;
}

function handleCodeEnter(e){
  const code=getCursorCode();
  if(!code)return false;
  const sel=getSelectionOffsetsInCode(code);
  if(!sel)return false;
  e.preventDefault();
  const text=code.textContent||'';
  const lineStart=text.lastIndexOf('\n',Math.max(0,sel.start-1))+1;
  const linePrefix=text.slice(lineStart,sel.start);
  const indent=(linePrefix.match(/^[\t ]*/)||[''])[0];
  const insert='\n'+indent;
  const next=text.slice(0,sel.start)+insert+text.slice(sel.end);
  const nextOffset=sel.start+insert.length;
  setCodeTextPlain(code,next,nextOffset,nextOffset,false);
  scheduleEditorSave();
  return true;
}

function indentCodeSelection(code){
  const sel=getSelectionOffsetsInCode(code);if(!sel)return;
  const tab='    ';
  const text=code.textContent||'';
  if(sel.start===sel.end){
    const next=text.slice(0,sel.start)+tab+text.slice(sel.end);
    const nextOffset=sel.start+tab.length;
    setCodeTextPlain(code,next,nextOffset,nextOffset,false);
    return;
  }
  const lineStart=text.lastIndexOf('\n',Math.max(0,sel.start-1))+1;
  const lineEnd=sel.end>sel.start&&text[sel.end-1]==='\n'?sel.end-1:sel.end;
  const before=text.slice(0,lineStart);
  const target=text.slice(lineStart,lineEnd);
  const after=text.slice(lineEnd);
  const lineCount=target.split('\n').length;
  const next=before+target.replace(/^/gm,tab)+after;
  setCodeTextPlain(code,next,sel.start+tab.length,sel.end+lineCount*tab.length,sel.backward);
}

function outdentCodeSelection(code){
  const sel=getSelectionOffsetsInCode(code);if(!sel)return;
  const text=code.textContent||'';
  const lineStart=text.lastIndexOf('\n',Math.max(0,sel.start-1))+1;
  const lineEnd=sel.end>sel.start&&text[sel.end-1]==='\n'?sel.end-1:sel.end;
  const before=text.slice(0,lineStart);
  const target=text.slice(lineStart,lineEnd);
  const after=text.slice(lineEnd);
  let removedBeforeStart=0,removedTotal=0,pos=lineStart;
  const nextTarget=target.split('\n').map(line=>{
    let rm=0;
    if(line.startsWith('\t'))rm=1;
    else if(line.startsWith('    '))rm=4;
    else if(line.startsWith('  '))rm=2;
    else if(line.startsWith(' '))rm=1;
    if(pos<sel.start)removedBeforeStart+=Math.min(rm,sel.start-pos);
    removedTotal+=rm;
    pos+=line.length+1;
    return line.slice(rm);
  }).join('\n');
  const next=before+nextTarget+after;
  const nextStart=Math.max(lineStart,sel.start-removedBeforeStart);
  const nextEnd=Math.max(nextStart,sel.end-removedTotal);
  setCodeTextPlain(code,next,nextStart,nextEnd,sel.backward);
}

// ===== Click handlers =====
function deleteCodeBlock(pre){
  if(!pre)return;
  let target=pre.nextElementSibling;
  if(!target||target.nodeName!=='P'){
    target=document.createElement('p');
    target.appendChild(document.createElement('br'));
    pre.parentNode.insertBefore(target,pre.nextSibling);
  }
  pre.remove();
  placeCursorInBlock(target);
  pushUndo();
  save();
}

doc.addEventListener('click',function(e){
  hideCtxBars();

  const del=e.target.closest&&e.target.closest('.code-delete');
  if(!editorReadOnly&&del&&doc.contains(del)){
    e.preventDefault();
    e.stopPropagation();
    deleteCodeBlock(del.closest('pre'));
    return;
  }

  // A drag ending over a link or formula must not activate it and lose the selection.
  if(getDocSelectionRange()&&e.target.closest('a[href],.tex,.tex-display')){
    e.preventDefault();
    return;
  }
  const formula=e.target.closest(EDITOR_TEX_SELECTOR);
  if(formula&&beginTexEdit(formula)){
    e.preventDefault();
    return;
  }

  const link=e.target.closest&&e.target.closest('a[href]');
  if(link&&doc.contains(link)){
    e.preventDefault();
    const href=normalizeLinkHref(link.getAttribute('href'));
    if(href)window.open(href,link.target||'_blank','noopener');
    return;
  }

  if(e.target.matches('img[data-canvas-scene][alt="SVG 动画"]')){
    const img=e.target,scene=decodeCanvasScene(img.dataset.canvasScene);
    if(scene?.type==='svg'&&scene.animated){
      clearTimeout(svgWatchTimer);
      if(e.detail===2&&!editorReadOnly)return openCanvasEditor(img);
      svgWatchTimer=setTimeout(()=>{
        if(doc.contains(img)&&img.isConnected&&!document.querySelector('dialog[open]'))openMermaidEditor(img,scene,true);
      },260);
      return;
    }
  }

  if(editorReadOnly){
    if(e.target.closest('.todo-item input[type="checkbox"]'))e.preventDefault();
    if(e.target.tagName==='IMG'){
      document.getElementById('imgModalSrc').src=e.target.src;
      document.getElementById('imgModal').classList.add('show');
    }
    return;
  }

  // Image
  if(e.target.tagName==='IMG'){
    if(e.detail===2 && diagramLabel(decodeCanvasScene(e.target.dataset.canvasScene))) return openCanvasEditor(e.target);
    if(e.detail===2){document.getElementById('imgModalSrc').src=e.target.src;document.getElementById('imgModal').classList.add('show')}
    return;
  }
  doc.querySelectorAll('img.sel-img').forEach(i=>i.classList.remove('sel-img'));selImg=null;

  const cb=e.target.closest('.todo-item input[type="checkbox"]');
  if(cb&&!cb.disabled)commitTodoCheck(cb,cb.checked);
});

function commitTodoCheck(box,checked){
  box.checked=checked;
  box.toggleAttribute('checked',checked);
  box.closest('.todo-item').classList.toggle('checked',checked);
  const list=box.closest('.doc-checklist');
  if(list)refreshChecklist(list);
  pushUndo();
  save();
}

// Editable hosts can be reparented during a mouse press. Do not depend on
// Chromium forwarding a label click after that change.
function todoBoxAt(target){
  const hit=target.closest?.('.todo-hit,.todo-item input[type=checkbox]');
  return hit?.matches('input')?hit:hit?.querySelector('input[type=checkbox]');
}
let pressedTodo=null,handledTodo=null;
window.addEventListener('pointerdown',event=>{
  pressedTodo=handledTodo=null;
  if(event.button!==0||event.pointerType!=='mouse'||!doc.contains(event.target))return;
  const box=todoBoxAt(event.target);
  if(!box||box.disabled||editorReadOnly)return;
  pressedTodo={box,id:event.pointerId};
  pushUndo();
},true);
window.addEventListener('pointerup',event=>{
  const press=pressedTodo;
  pressedTodo=null;
  if(!press||event.pointerId!==press.id||event.button!==0||editorReadOnly)return;
  const box=press.box;
  if(box.disabled||!doc.contains(box)||todoBoxAt(event.target)!==box)return;
  handledTodo=box;
  commitTodoCheck(box,!box.checked);
},true);
window.addEventListener('pointercancel',()=>{pressedTodo=handledTodo=null},true);
window.addEventListener('blur',()=>{pressedTodo=handledTodo=null});
doc.addEventListener('click',event=>{
  // Cancel the native second toggle. Keyboard and assistive clicks have detail 0.
  if(!event.detail||!handledTodo||todoBoxAt(event.target)!==handledTodo)return;
  handledTodo=null;
  event.preventDefault();
  event.stopImmediatePropagation();
},true);
doc.addEventListener('focusin',function(e){
  const td=e.target&&e.target.closest&&e.target.closest('td,th');
  if(td&&doc.contains(td))activeTableCell=td;
});
let editorContextSelection = null;
doc.addEventListener('pointerdown', event => {
  const range = event.button === 2 || (event.button === 0 && event.ctrlKey) ? getDocSelectionRange() : null;
  editorContextSelection = range?.cloneRange() || null;
});
doc.addEventListener('contextmenu', async event => {
  const menu = window.gravilogEditorMenu;
  const captured = editorContextSelection;
  editorContextSelection = null;
  if(event.target.matches('img')&&!event.defaultPrevented){
    event.preventDefault();
    hideCtxBars();
    selImg=event.target;
    showImgBar(selImg,event.clientX,event.clientY);
    return;
  }
  if (!menu || event.defaultPrevented || event.pointerType === 'touch' || event.target.closest('select')) return;
  event.preventDefault();
  hideCtxBars();

  const selection = window.getSelection();
  const targetBox = event.target.getBoundingClientRect();
  const x = event.clientX || targetBox.left;
  const y = event.clientY || targetBox.bottom;
  const point = event.clientX || event.clientY ? rangeFromPoint(x, y) : null;
  const pointed = point?.startContainer || selection.anchorNode;
  const clicked = foldBlockFromNode(event.target) || foldBlockFromNode(pointed);
  const range = captured && (!point || captured.comparePoint(point.startContainer, point.startOffset) === 0)
    ? captured : getDocSelectionRange();
  const selected = range && (!point || range.comparePoint(point.startContainer, point.startOffset) === 0);
  const selectedBlocks = selected ? selectionFoldBlocks(range) : [];
  const blocks = selectedBlocks.includes(clicked) ? selectedBlocks : clicked ? [clicked] : [];
  const cell = event.target.closest('td,th');
  const table = cell && blocks.length < 2;
  const editable = editorHost().isContentEditable && !editorReadOnly;
  const taskBlock = taskBlockFromNode(pointed) || taskBlockFromNode(event.target);
  const taskBlocks = taskBlocksFromRange(selected ? range : null, taskBlock);
  const task = editorTaskAction(taskBlocks);

  if (editable && document.activeElement !== doc && !doc.contains(document.activeElement)) doc.focus({ preventScroll: true });
  const caret = selected ? range : point;
  if (caret && doc.contains(caret.commonAncestorContainer)) {
    selection.removeAllRanges();
    selection.addRange(caret);
  }
  rememberEditorSelection();

  try {
    const choice = await menu.show({
      x, y, editable, selected: Boolean(selected), table: Boolean(table),
      fold: blocks.length && !table ? (blocks.every(isFoldedBlock) ? 'expand' : 'hide') : '',
      task, book: editable && blocks.length === 1 && diaryLibrary.hasBooks(),
    });
    if (choice === 'book' && editable) diaryLibrary.pick(blocks[0]);
    if (choice === 'task' && task) captureEditorTasks(taskBlocks);
    if (!editorHost().isContentEditable || editorReadOnly) return;
    if (choice === 'hide' || choice === 'expand') setBlocksFolded(blocks, choice === 'hide');
    if (choice?.startsWith('table-') && table && doc.contains(cell)) {
      activeTableCell = cell;
      placeCursorInTableCell(cell);
      const [action, value] = choice.split(':');
      actionHandlers[action]?.(null, { dataset: { value } });
    }
  } catch (error) {
    console.error('无法打开编辑菜单', error);
  }
});
document.addEventListener('click',function(e){
  const menu=document.getElementById('tblBar');
  if(menu&&(menu.contains(e.target)||e.target.closest('[data-action="show-table-dialog"]')))return;
  if(e.target.closest&&e.target.closest('td,th'))return;
  if(menu)menu.classList.remove('show');
});
doc.addEventListener('change',function(e){
  if(!e.target.classList.contains('code-lang'))return;
  const pre=e.target.closest('pre');
  const code=pre&&pre.querySelector(':scope > code:not(.code-highlight-layer)');
  if(!code)return;
  const lang=normalizeCodeLang(e.target.value);
  code.className='language-'+lang;
  syncCodeSelect(e.target,lang);
  if(document.activeElement!==code)rehighlightCode(code,false);
  save();
});
doc.addEventListener('focusin',function(e){
  const code=e.target&&e.target.closest&&e.target.closest('pre code');
  if(!code||!doc.contains(code))return;
  renderCodePlainText(code,plainTextFromCode(code),getCursorOffsetInCode(code));
});
doc.addEventListener('focusout',function(e){
  const code=e.target&&e.target.closest&&e.target.closest('pre code');
  if(code&&doc.contains(code))setTimeout(()=>{
    if(document.activeElement!==code)rehighlightCode(code,false);
  },0);
});
doc.addEventListener('compositionstart',e=>{
  if(e.target&&e.target.closest&&e.target.closest('pre code'))codeComposing=true;
  if(blinkEditor)getCursorCode()?.closest('pre')?.querySelector('.code-highlight-layer')?.replaceChildren();
});
doc.addEventListener('compositionend',e=>{
  const code=e.target&&e.target.closest&&e.target.closest('pre code');
  codeComposing=false;
  if(code&&doc.contains(code)&&document.activeElement!==code)scheduleCodeHighlight(code,0);
});

// ===== Image toolbar =====
let svgWatchTimer;
document.addEventListener('pointerdown',()=>clearTimeout(svgWatchTimer),true);
function closeImagePreview(){
  document.getElementById('imgModal').classList.remove('show');
  document.getElementById('imgModalSrc').removeAttribute('src');
}
function clearImageCache(){
  clearExtractedImageCache();
  closeImagePreview();
  if(editorClipboard?.html.includes('<img'))editorClipboard=null;
  hideCtxBars();
  selImg=null;
}
async function copyEditorImage(img){
  if(!img)return;
  const canvas=document.createElement('canvas');
  try{
    await img.decode();
    canvas.width=img.naturalWidth;
    canvas.height=img.naturalHeight;
    canvas.getContext('2d').drawImage(img,0,0);
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!png)throw new Error('PNG encoding failed');
    await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);
    editorClipboard=null;
    hideCtxBars();
    showTaskFeedback('图片已复制');
  }catch(error){
    showTaskFeedback('无法复制图片，请检查图片来源和剪贴板权限');
  }finally{canvas.width=canvas.height=0}
}
function syncImageOptions(img){
  for(const button of document.querySelectorAll('#imgBar [data-value]')){
    const selected=button.dataset.action==='image-align'
      ?img.classList.contains('align-'+button.dataset.value):img.style.width===button.dataset.value;
    button.setAttribute('aria-pressed',String(selected));
  }
}
function showImgBar(img,x,y){
  syncImageOptions(img);
  const bar=document.getElementById('imgBar'),r=img.getBoundingClientRect();
  bar.classList.toggle('has-canvas',!!img.getAttribute('data-canvas-id'));
  bar.classList.toggle('preview-only',editorReadOnly||!editorHost().isContentEditable);
  bar.classList.add('show');
  bar.style.top=Math.max(4,Math.min(y??r.top,innerHeight-bar.offsetHeight-6))+'px';
  bar.style.left=Math.max(4,Math.min(x??r.left,innerWidth-bar.offsetWidth-6))+'px';
}
document.addEventListener('pointerdown',event=>{
  if(!event.target.closest('#imgBar')&&document.getElementById('imgBar').classList.contains('show')){
    hideCtxBars();selImg=null;
  }
},true);
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){hideCtxBars();closeImagePreview();selImg=null}
});
// Chromium autoscrolls even on horizontal drags within the first or last
// visible line. Release the guard as soon as the user drags out to scroll.
function guardEdgeDrag(event){
  const {top,bottom}=doc.getBoundingClientRect();
  const y=event.clientY;
  if(y-top>24&&bottom-y>24)return;
  doc.classList.add('selecting-edge');
  const gesture=new AbortController();
  const options={capture:true,signal:gesture.signal};
  function release(){
    doc.classList.remove('selecting-edge');
    gesture.abort();
  }
  window.addEventListener('pointermove',move=>{
    if(move.clientY<top||move.clientY>bottom||Math.abs(move.clientY-y)>16)release();
  },options);
  for(const type of ['pointerup','pointercancel','wheel','dragstart']){
    window.addEventListener(type,release,{...options,passive:true});
  }
  window.addEventListener('blur',release,{signal:gesture.signal});
}
doc.addEventListener('mousedown',event=>{
  if(event.button===0&&!event.sourceCapabilities?.firesTouchEvents&&
      !event.target.closest('input,button,select,img,.todo-hit'))guardEdgeDrag(event);
  // Chromium otherwise drags the previous selection when a new drag starts inside it.
  if(event.button===0&&event.detail===1&&!event.sourceCapabilities?.firesTouchEvents&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&
     !event.target.closest('img,button,input,select,[contenteditable=false]:not(#doc)')){
    const selected=getDocSelectionRange();
    if(selected&&Array.from(selected.getClientRects()).some(rect=>
      event.clientX>=rect.left&&event.clientX<=rect.right&&event.clientY>=rect.top&&event.clientY<=rect.bottom)){
      window.getSelection().removeAllRanges();
    }
  }
  if(event.target.closest('.todo-hit,.todo-item input[type=checkbox]')){
    event.preventDefault();
    if(!pressedTodo&&!editorReadOnly)pushUndo();
  }
});
function imgAlign(a){if(!selImg)return;selImg.classList.remove('align-left','align-center','align-right');selImg.classList.add('align-'+a);syncImageOptions(selImg);pushUndo();save()}
function imgSize(pct){if(!selImg)return;selImg.style.width=pct;selImg.style.maxWidth=pct;syncImageOptions(selImg);pushUndo();save()}
function imgDelete(){if(!selImg)return;pushUndo();selImg.remove();selImg=null;closeImagePreview();hideCtxBars();pushUndo();save()}

// ===== Table context menu =====
let activeTableCell=null;
function openEditorTableTools(button){
  if(window.gravilogEditorMenu){showTableDlg();return}
  const anchor=window.getSelection().anchorNode;
  const cell=(anchor?.nodeType===Node.ELEMENT_NODE?anchor:anchor?.parentElement)?.closest('td,th');
  if(!cell||!doc.contains(cell)){showTableDlg();return}
  activeTableCell=cell;
  const rect=button.getBoundingClientRect();
  showTblMenu(rect.left,rect.bottom+5);
}
function showTblMenu(x,y){
  const bar=document.getElementById('tblBar');
  bar.classList.add('show');
  const left=Math.max(6,Math.min(x,innerWidth-bar.offsetWidth-6));
  const openLeft=left+bar.offsetWidth+146>innerWidth;
  bar.classList.toggle('open-left',openLeft);
  bar.style.left=(openLeft?Math.max(146,left):left)+'px';
  bar.style.top=Math.max(6,Math.min(y,innerHeight-226))+'px';
}
function getCursorTd({allowInactive=true}={}){
  const s=window.getSelection();
  if(s.rangeCount&&doc.contains(s.anchorNode)){
    let n=s.anchorNode;
    while(n&&n!==doc){if(n.tagName==='TD'||n.tagName==='TH')return n;n=n.parentNode}
  }
  return allowInactive&&activeTableCell&&doc.contains(activeTableCell)?activeTableCell:null;
}
function tblAddRow(pos){
  const td=getCursorTd();if(!td)return;const tr=td.parentNode;const section=tr.parentNode;
  const newRow=document.createElement('tr');
  for(let i=0;i<tr.children.length;i++){const c=document.createElement(tr.children[i].tagName);c.innerHTML='<br>';newRow.appendChild(c)}
  if(pos==='before')section.insertBefore(newRow,tr);else section.insertBefore(newRow,tr.nextSibling);
  placeCursorInTableCell(newRow.cells[Math.min(td.cellIndex,newRow.cells.length-1)]);
  hideCtxBars();pushUndo();save();
}
function tblAddCol(pos){
  const td=getCursorTd();if(!td)return;const tbl=td.closest('table');
  if(!tbl)return;
  const idx=td.cellIndex;
  Array.from(tbl.rows).forEach(row=>{
    const cells=Array.from(row.cells);
    const ref=cells[Math.min(idx,cells.length-1)];
    const c=document.createElement(row.parentElement&&row.parentElement.tagName==='THEAD'?'th':'td');
    c.innerHTML='<br>';
    if(!ref)row.appendChild(c);
    else if(pos==='before')row.insertBefore(c,ref);
    else row.insertBefore(c,ref.nextSibling);
  });
  placeCursorInTableCell(td);
  hideCtxBars();pushUndo();save();
}
function tblDelRow(){
  const td=getCursorTd();if(!td)return;const tr=td.parentNode;const tbl=td.closest('table');
  if(!tbl||tbl.rows.length<=1)return;
  const rows=Array.from(tbl.rows);
  const index=rows.indexOf(tr);
  const next=rows[index+1]||rows[index-1];
  tr.remove();
  if(next)placeCursorInTableCell(next.cells[Math.min(td.cellIndex,next.cells.length-1)]);
  hideCtxBars();pushUndo();save();
}
function tblDelCol(){
  const td=getCursorTd();if(!td)return;const tbl=td.closest('table');
  if(!tbl)return;
  const idx=td.cellIndex;
  const rows=Array.from(tbl.rows);
  const maxCols=Math.max(...rows.map(row=>row.cells.length));
  if(maxCols<=1)return;
  let nextCell=null;
  for(const row of rows){
    if(row.cells[idx+1]){nextCell=row.cells[idx+1];break}
    if(row.cells[idx-1]){nextCell=row.cells[idx-1];break}
  }
  rows.forEach(row=>{if(row.cells[idx])row.cells[idx].remove()});
  if(nextCell&&doc.contains(nextCell))placeCursorInTableCell(nextCell);
  hideCtxBars();pushUndo();save();
}
function tblMoveRow(dir){
  const td=getCursorTd();if(!td)return;const tr=td.parentNode;const section=tr.parentNode;
  if(dir==='up'){
    const prev=tr.previousElementSibling;
    if(!prev)return;
    section.insertBefore(tr,prev);
  }else{
    const next=tr.nextElementSibling;
    if(!next)return;
    section.insertBefore(next,tr);
  }
  placeCursorInTableCell(td);hideCtxBars();pushUndo();save();
}
function tblMoveCol(dir){
  const td=getCursorTd();if(!td)return;const tbl=td.closest('table');
  if(!tbl)return;
  const idx=td.cellIndex;
  if(dir==='left'&&idx<=0)return;
  const rows=Array.from(tbl.rows);
  const maxCols=Math.max(...rows.map(row=>row.cells.length));
  if(dir==='right'&&idx>=maxCols-1)return;
  rows.forEach(row=>{
    const cell=row.cells[idx];
    if(!cell)return;
    if(dir==='left'&&row.cells[idx-1])row.insertBefore(cell,row.cells[idx-1]);
    if(dir==='right')row.insertBefore(cell,row.cells[idx+2]||null);
  });
  placeCursorInTableCell(td);hideCtxBars();pushUndo();save();
}
function tblDelTable(){const td=getCursorTd();if(!td)return;const tbl=td.closest('table');if(tbl)tbl.remove();hideCtxBars();pushUndo();save()}

function hideCtxBars(){document.getElementById('imgBar').classList.remove('show');document.getElementById('tblBar').classList.remove('show')}

// ===== Editor Commands =====
function execCmd(c,v){restoreEditorSelection();document.execCommand(c,false,v||null);rememberEditorSelection();save()}
