function isRootUnorderedItem(block) {
  return block?.matches('ul > li') && !block.parentElement.parentElement?.closest('ul,ol,li');
}

function taskBlockFromNode(node) {
  const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  if (!element || element.closest('table,pre,.folded-block,.todo-item')) return null;
  const block = element.closest('li') || element.closest('p[data-task-id]');
  return block && doc.contains(block) && (isRootUnorderedItem(block) || block.dataset.taskId) ? block : null;
}

function taskBlocksFromRange(range, clicked = null) {
  if (range && !doc.contains(range.commonAncestorContainer)) range = null;
  if (!range || range.collapsed) {
    const block = clicked || taskBlockFromNode(range?.startContainer);
    return block && taskBlockTitle(block) ? [block] : [];
  }
  const first = taskBlockFromNode(range.startContainer);
  const last = taskBlockFromNode(range.endContainer);
  const candidates = Array.from(doc.querySelectorAll('ul > li,' + TASK_SOURCE)).filter(block => {
    if (!range.intersectsNode(block) || taskBlockFromNode(block) !== block || !taskBlockTitle(block)) return false;
    const text = taskBlockTextRange(block);
    if (range.comparePoint(text.endContainer, text.endOffset) < 0 ||
        range.comparePoint(text.startContainer, text.startOffset) > 0) return false;
    if (first !== last && block === first && atFoldBlockEdge(block, range.startContainer, range.startOffset, false)) return false;
    return first === last || block !== last || !atFoldBlockEdge(block, range.endContainer, range.endOffset, true);
  });
  if (clicked && !candidates.includes(clicked)) return taskBlockTitle(clicked) ? [clicked] : [];
  return candidates;
}

function editorTaskAction(blocks) {
  const known = new Set(taskStore.tasks.map(task => task.id));
  if (taskCanEdit() && blocks.some(block => isRootUnorderedItem(block) && !known.has(block.dataset.taskId))) return 'capture';
  return blocks.some(block => known.has(block.dataset.taskId)) ? 'open' : '';
}

function captureEditorTasks(blocks = taskBlocksFromRange(editorClipboardRange() || editorSavedRange)) {
  const valid = blocks.filter(block => doc.contains(block) && taskBlockTitle(block));
  const action = editorTaskAction(valid);
  if (action === 'open') {
    const source = valid.find(block => taskStore.tasks.some(task => task.id === block.dataset.taskId));
    openTaskCenter(source.dataset.taskId);
    return;
  }
  if (!taskCanEdit()) return;
  if (action !== 'capture') {
    showTaskFeedback('请选中无序列表的一级条目');
    return;
  }
  const known = new Set(taskStore.tasks.map(task => task.id));
  const pending = valid.filter(block => isRootUnorderedItem(block) && !known.has(block.dataset.taskId));
  if (changeTasks(() => {
    const created = pending.map(block => {
      const task = createTask(taskBlockTitle(block));
      block.dataset.taskId = task.id;
      return task;
    });
    taskStore.tasks.unshift(...created);
  })) {
    doc.focus({ preventScroll: true });
    const title = pending[0].querySelector('.task-source-title');
    if (title) placeCursorInBlock(title);
    rememberEditorSelection();
    showTaskFeedback(pending.length === 1 ? '已加入任务收集箱' : '已加入 ' + pending.length + ' 项任务');
  }
}

doc.addEventListener('keydown', event => {
  if (event.target.closest('.task-source-check')) event.stopImmediatePropagation();
});
doc.addEventListener('click', event => {
  const button = event.target.closest('.task-source-check');
  if (!button || !taskCanEdit()) return;
  const task = taskStore.tasks.find(item => item.id === button.closest(TASK_SOURCE)?.dataset.taskId);
  if (!task) return;
  changeTasks(() => setTaskStatus(task, task.status === 'done' ? task.statusBeforeDone || 'ready' : 'done'));
});
document.addEventListener('gravilog:tasks', () => {
  for (const button of doc.querySelectorAll('.task-source-check')) button.disabled = !taskCanEdit();
});
