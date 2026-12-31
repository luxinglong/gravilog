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

function captureEditorTasks(blocks) {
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
    placeCursorInBlock(pending[0]);
    rememberEditorSelection();
    showTaskFeedback(pending.length === 1 ? '已加入待办' : '已加入 ' + pending.length + ' 项待办');
  }
}

const taskSelectionAction = document.getElementById('taskSelectionAction');
let taskSelectionFrame = 0;

function updateTaskSelectionAction() {
  const range = editorClipboardRange();
  const selected = syncReady && !document.getElementById('taskCenter').open &&
    range && !range.collapsed && range.toString().trim();
  const action = selected ? editorTaskAction(taskBlocksFromRange(range)) : '';
  taskSelectionAction.hidden = !action;
  if (!action) return;
  const bounds = range.getBoundingClientRect();
  const editorBounds = doc.getBoundingClientRect();
  const viewport = window.visualViewport;
  const bottom = (viewport?.offsetTop || 0) + (viewport?.height || window.innerHeight);
  if (bounds.bottom < editorBounds.top || bounds.top > Math.min(bottom, editorBounds.bottom)) {
    taskSelectionAction.hidden = true;
    return;
  }
  taskSelectionAction.textContent = action === 'open' ? '打开任务' : '加入任务';
  const width = taskSelectionAction.offsetWidth;
  const height = taskSelectionAction.offsetHeight;
  const left = Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8));
  const top = bounds.bottom + height + 16 <= bottom ? bounds.bottom + 8 : bounds.top - height - 8;
  taskSelectionAction.style.left = left + 'px';
  taskSelectionAction.style.top = Math.max((viewport?.offsetTop || 0) + 8, top) + 'px';
}

function queueTaskSelectionAction() {
  if (taskSelectionFrame || (taskSelectionAction.hidden && getSelection().isCollapsed)) return;
  taskSelectionFrame = requestAnimationFrame(() => {
    taskSelectionFrame = 0;
    updateTaskSelectionAction();
  });
}

taskSelectionAction.addEventListener('pointerdown', event => event.preventDefault());
taskSelectionAction.addEventListener('click', () => {
  const range = editorClipboardRange();
  if (!range || range.collapsed) return;
  taskSelectionAction.hidden = true;
  captureEditorTasks(taskBlocksFromRange(range));
});
document.addEventListener('selectionchange', queueTaskSelectionAction);
document.addEventListener('gravilog:tasks', queueTaskSelectionAction);
doc.addEventListener('scroll', queueTaskSelectionAction, { passive: true });
window.addEventListener('resize', queueTaskSelectionAction);
window.visualViewport?.addEventListener('resize', queueTaskSelectionAction);
