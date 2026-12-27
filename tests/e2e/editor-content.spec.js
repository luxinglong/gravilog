const {test,expect}=require('@playwright/test');

async function loadEditor(page,html){
  await page.goto('/index.html');
  const doc=page.locator('#doc');
  await doc.evaluate((el,html)=>{
    window.unlockEditor();
    el.innerHTML=html;
    window.renderAllContent();
    window.resetUndoHistory();
    el.focus();
    getSelection().collapse(el.firstChild,0);
  },html);
  return doc;
}

test('todo hit area toggles strike and restores the text',async({page})=>{
  const doc=await loadEditor(page,'<div class="todo-item"><input type="checkbox"><span class="todo-text">检查</span></div>');
  await doc.locator('.todo-hit').click({position:{x:2,y:3}});
  await expect(doc.locator('.todo-text')).toHaveCSS('text-decoration-line','line-through');
  await doc.getByRole('checkbox').click();
  await expect(doc.locator('.todo-text')).toHaveCSS('text-decoration-line','none');
  await expect(doc.getByRole('checkbox')).not.toBeChecked();
});

test('image menu opens on right click, copies PNG and clears preview without deleting image',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  const doc=await loadEditor(page,'<p><img width="60" height="60"></p>');
  const img=doc.locator('img');
  await img.evaluate(el=>el.src=document.createElement('canvas').toDataURL());
  await img.click();
  await expect(page.locator('#imgBar')).toBeHidden();
  await img.click({button:'right'});
  await page.locator('[data-action=image-copy]').click();
  await expect.poll(()=>page.evaluate(async()=> (await navigator.clipboard.read())[0]?.types)).toContain('image/png');
  await img.dblclick();
  await page.locator('#imgModal').click();
  await img.click({button:'right'});
  await page.locator('[data-action=image-clear]').click();
  await expect(img).toBeVisible();
  await expect(page.locator('#imgModalSrc')).not.toHaveAttribute('src',/.+/);
});

for(const [type,data] of [
  ['text/plain','|项目|数量|\n|---|---:|\n|A\\|B|2|'],
  ['text/html','<table onclick="bad()"><tr><th>项目</th><th>数量</th></tr><tr><td>A|B</td><td><b>2</b><script>bad()</script></td></tr></table>']
]){
  test('pastes editable '+type+' table',async({page})=>{
    const doc=await loadEditor(page,'<p><br></p>');
    await doc.evaluate((el,[type,data])=>{
      const clipboardData=new DataTransfer();
      clipboardData.setData(type,data);
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
    },[type,data]);
    await expect(doc.locator('table thead th')).toHaveText(['项目','数量']);
    await expect(doc.locator('th').first()).toHaveCSS('font-weight','700');
    await expect(doc.locator('td').first()).toHaveCSS('font-size','14px');
    await expect(doc.locator('table td')).toHaveText(['A|B','2']);
    await expect(doc.locator('script,[onclick]')).toHaveCount(0);
    await doc.locator('td').last().click();
    await page.keyboard.insertText('3');
    await expect(doc.locator('td').last()).toContainText('3');
  });
}

test('inline checklist accepts Enter, persists, undoes checks and saves a reusable template',async({page})=>{
  const doc=await loadEditor(page,'<p><br></p>');
  const open=page.locator('#checklistTrigger');
  await open.click();
  await page.locator('[data-cl=blank]').click();
  await page.keyboard.insertText('确定范围');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('准备材料');
  const list=doc.locator('.doc-checklist').first();
  const check=list.locator('input').first();
  await check.check();
  await expect(list.locator('.cl-head span')).toHaveText('1 / 2');
  await page.evaluate(()=>window.doUndo());
  await expect(list.locator('progress')).toHaveJSProperty('value',0);
  await page.evaluate(()=>window.doRedo());
  await expect(check).toBeChecked();
  await doc.evaluate(el=>{
    const snapshot=window.editorSnapshotHTML();
    window.loadDiaryDocument(snapshot);
    window.renderAllContent();
  });
  await expect(list.locator('.cl-head span')).toHaveText('1 / 2');
  await list.locator('[data-cl=template]').click();
  await page.locator('#checklistForm input').fill('准备工作');
  await expect(page.locator('#checklistForm textarea')).toHaveValue('确定范围\n准备材料');
  await page.locator('#checklistForm [type=submit]').click();
  await open.click();
  await page.locator('[data-cl=use]').click();
  await expect(doc.locator('.doc-checklist')).toHaveCount(2);
  await expect(doc.locator('.doc-checklist input:checked')).toHaveCount(1);
  await expect(doc.locator('[data-task-id]')).toHaveCount(0);
});

test('template edits survive reload and deleting a template keeps inserted entries',async({page})=>{
  const doc=await loadEditor(page,'<p>正文</p>');
  const open=page.locator('#checklistTrigger');
  await open.click();
  await page.locator('[data-cl=new]').click();
  const form=page.locator('#checklistForm');
  await form.locator('input').fill('发布');
  await form.locator('textarea').fill('测试\n签名');
  await form.locator('[type=submit]').click();
  await page.locator('[data-cl=edit]').click();
  await form.locator('input').fill('上线');
  await form.locator('textarea').fill('测试\n发布\n验收');
  await form.locator('[type=submit]').click();
  await page.reload();
  await page.evaluate(()=>window.unlockEditor());
  await open.click();
  await page.getByRole('button',{name:'上线 · 3 项'}).click();
  await open.click();
  await page.locator('[data-cl=delete]').click();
  await page.locator('[data-cl=delete]').click();
  await expect(page.locator('[data-cl=use]')).toHaveCount(0);
  await page.locator('[data-cl=close]').click();
  await expect(doc.locator('.doc-checklist .todo-text')).toHaveText(['测试','发布','验收']);
});

test('checklist actions appear on hover without shifting the heading or progress',async({page})=>{
  const doc=await loadEditor(page,'<p><br></p>');
  await page.locator('#checklistTrigger').click();
  await page.locator('[data-cl=blank]').click();
  const list=doc.locator('.doc-checklist');
  const actions=list.locator('.cl-head button');
  await page.mouse.move(2,2);
  for(const button of await actions.all())await expect(button).toHaveCSS('opacity','0');
  const before=await list.locator('progress').boundingBox();
  await list.hover();
  for(const button of await actions.all())await expect(button).toHaveCSS('opacity','1');
  expect(await list.locator('progress').boundingBox()).toEqual(before);
  await page.mouse.move(2,2);
  await expect(actions.first()).toHaveCSS('opacity','0');
  await actions.first().focus();
  await expect(actions.last()).toHaveCSS('opacity','1');
});

test('grouped checklists accept typed headings, multiline paste, reload, reset and template export',async({page})=>{
  const doc=await loadEditor(page,'<p><br></p>');
  await page.locator('#checklistTrigger').click();
  await page.locator('[data-cl=blank]').click();
  await page.keyboard.type('## ');
  await page.keyboard.insertText('复盘');
  await page.keyboard.press('Enter');
  await doc.evaluate(el=>{
    const clipboardData=new DataTransfer();
    clipboardData.setData('text/plain','目标\n差距\n## 规划\n举措');
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  });
  const list=doc.locator('.doc-checklist');
  await expect(list.locator('.cl-section .todo-text')).toHaveText(['复盘','规划']);
  await expect(list.locator('input')).toHaveCount(3);
  await list.locator('input').first().check();
  await list.locator('input').last().check();
  await doc.evaluate(()=>{
    window.loadDiaryDocument(window.editorSnapshotHTML());
    window.renderAllContent();
  });
  await expect(list.locator('.cl-count')).toHaveText(['1/2','1/1']);
  await expect(list.locator('.cl-head span')).toHaveText('2 / 3');
  await list.locator('[data-cl=reset]').click();
  await expect(list.locator('.cl-count')).toHaveText(['0/2','0/1']);
  await list.hover();
  await list.locator('[data-cl=template]').click();
  await expect(page.locator('#checklistForm textarea')).toHaveValue('## 复盘\n目标\n差距\n## 规划\n举措');
});

test('mouse release toggles once even when the editable host drops click',async({page})=>{
  const doc=await loadEditor(page,'<div class="todo-item"><input type="checkbox"><span class="todo-text">检查</span></div>');
  const box=doc.getByRole('checkbox');
  await box.evaluate(el=>{
    for(const type of ['pointerdown','pointerup'])
      el.dispatchEvent(new PointerEvent(type,{pointerType:'mouse',pointerId:1,bubbles:true,button:0}));
  });
  await expect(box).toBeChecked();
  await expect(doc.locator('.todo-item')).toHaveClass(/checked/);
  await box.click();
  await expect(box).not.toBeChecked();
  await doc.locator('.todo-hit').click({position:{x:2,y:4}});
  await expect(box).toBeChecked();
  await box.focus();
  await page.keyboard.press('Space');
  await expect(box).not.toBeChecked();
});
