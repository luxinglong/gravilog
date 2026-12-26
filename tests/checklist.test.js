const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

function setup(){
  const nodes={};
  const node=()=>({addEventListener(){},querySelector(){return node()}});
  const context=vm.createContext({doc:node(),document:{getElementById(id){return nodes[id]??=node()}}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/editor/checklist.js'),'utf8'),context);
  return context;
}

test('a template contains clean plain lines and never a completion state',()=>{
  const {checklistTemplate}=setup();
  expect(checklistTemplate(' 出差 ',' 订票\r\n  \r\n准备材料\n<复核> ')).toEqual({
    title:'出差',items:['订票','准备材料','<复核>']
  });
});

test('progress ignores empty rows, is reversible, and only updates its own checklist',()=>{
  const {refreshChecklist}=setup();
  const makeList=()=>{
    const bar={max:1,value:0,nextElementSibling:{}};
    const rows=['A','B','\u200b'].map(textContent=>{
      const box={checked:false,disabled:false,removeAttribute(){}};
      const body={textContent};
      return {box,body,querySelector:s=>s==='.todo-text'?body:box,classList:{toggle(){},remove(){}}};
    });
    return {bar,rows,querySelector:()=>bar,querySelectorAll:()=>rows,classList:{toggle(){}}};
  };
  const a=makeList(),b=makeList();
  refreshChecklist(a);
  refreshChecklist(b);
  expect(a.bar.max).toBe(2);
  expect(a.rows[2].box.disabled).toBe(true);
  a.rows[0].box.checked=true;
  refreshChecklist(a);
  expect(a.bar.nextElementSibling.textContent).toBe('1 / 2');
  expect(b.bar.value).toBe(0);
  a.rows[1].box.checked=true;
  refreshChecklist(a);
  expect(a.bar.value).toBe(2);
  a.rows[0].box.checked=false;
  a.rows[2].body.textContent='C';
  refreshChecklist(a);
  expect(a.bar.nextElementSibling.textContent).toBe('1 / 3');
  a.rows[1].body.textContent='';
  refreshChecklist(a);
  expect(a.bar.nextElementSibling.textContent).toBe('0 / 2');
  expect(a.rows[1].box.checked).toBe(false);
});

test('template create, reopen, rename, insert and confirmed delete use the local store',()=>{
  const nodes={},storage=new Map(),inserted=[];
  function node(){
    return {
      dataset:{},children:[],fields:{},
      addEventListener(name,fn){this[name]=fn},
      querySelector(){return node()},
      replaceChildren(){this.children=[]},
      append(child){this.children.push(child)},
      get firstChild(){return this.children[0]??={}},
      showModal(){},focus(){},
      get elements(){return {namedItem:key=>this.fields[key]??=node()}}
    };
  }
  const context=vm.createContext({
    document:{getElementById:id=>nodes[id]??=node(),createElement:node},
    editorHost:()=>({isContentEditable:true}),doc:{...node(),isContentEditable:true},editorReadOnly:false,rememberEditorSelection(){},
    localStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)},
    FormData:class{constructor(form){this.get=k=>form.fields[k].value}}
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/editor/checklist.js'),'utf8'),context);
  context.insertChecklist=(title,items)=>inserted.push({title,items});
  const {checklistTrigger:trigger,checklistDialog:dialog,checklistForm:form,checklistTemplates:entries}=nodes;
  const click=(cl,button={dataset:{cl},parentElement:{dataset:{index:'0'}}})=>{
    dialog.click({target:{closest:()=>button}});
    return button;
  };
  trigger.click();
  click('new');
  form.fields.title.value='出差';
  form.fields.items.value='订票\n准备材料';
  form.submit({preventDefault(){}});
  trigger.click();
  click('use');
  trigger.click();
  click('edit');
  expect(form.fields.items.value).toBe('订票\n准备材料');
  form.fields.title.value='出发前';
  form.fields.items.value='订票\n收拾行李\n准备材料';
  form.submit({preventDefault(){}});
  trigger.click();
  expect(entries.children[0].firstChild.textContent).toBe('出发前 · 3 项');
  const remove=click('delete');
  expect(entries.children.length).toBe(1);
  click('delete',remove);
  trigger.click();
  expect(entries.children.length).toBe(0);
  expect(inserted).toEqual([{title:'出差',items:['订票','准备材料']}]);
});

test('## sections track only their nonempty tasks and keep the global total',()=>{
  const {checklistTemplate,checklistTaskCount,refreshChecklist}=setup();
  const {items}=checklistTemplate('BP','准备\n## 复盘\n成果\n##趋势\n调研\n分析');
  expect(checklistTaskCount(items)).toBe(4);
  expect(checklistTaskCount(['## 标题','### 普通行'])).toBe(1);
  const bar={nextElementSibling:{},parentElement:{insertAdjacentHTML(){}}};
  const rows=items.map(textContent=>{
    const count={},box=textContent.startsWith('##')?null:{checked:true};
    return {count,box,classList:{toggle(){}},querySelector:s=>s==='.todo-text'?{textContent}:s==='.cl-count'?count:box};
  });
  const list={querySelector:s=>s.endsWith('progress')?bar:null,querySelectorAll:()=>rows,classList:{toggle(){}}};
  rows[4].box.checked=false;
  refreshChecklist(list);
  expect(rows[1].count.textContent).toBe('1/1');
  expect(rows[3].count.textContent).toBe('1/2');
  expect(bar.nextElementSibling.textContent).toBe('3 / 4');
  rows.splice(3,1);
  refreshChecklist(list);
  expect(rows[1].count.textContent).toBe('2/3');
});
