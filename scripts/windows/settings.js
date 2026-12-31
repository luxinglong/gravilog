(() => {
  if (!window.gravilogWindows) return;

  document.body.classList.add('windows-client');
  const header = document.createElement('header');
  header.className = 'windows-titlebar';
  header.innerHTML = `<div class="windows-titlebar-content">
    <div class="windows-brand"><img src="./gravilog.png" alt="" draggable="false"><span>Gravilog</span></div>
  </div>`;
  document.body.prepend(header);
})();

// Opt-in local diagnostics for differences between Windows input methods,
// renderers and display drivers. Keep only durations, never keys or text.
(() => {
  if (!window.gravilogWindows) return;
  const editor = document.getElementById('doc');
  const title = document.querySelector('.windows-titlebar-content');
  let stop;
  document.addEventListener('keydown', event => {
    if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey ||
        event.key !== 'F12' || event.repeat || event.isComposing) return;
    event.preventDefault();
    if (stop) {
      stop();
      stop = null;
      return;
    }
    const note = document.createElement('span');
    note.className = 'windows-input-status';
    note.textContent = '正在测量输入延迟 · Ctrl + Shift + F12 查看结果';
    title.append(note);
    const session = new AbortController();
    const options = { capture: true, signal: session.signal };
    const queue = [], typing = [], enter = [], composing = [];
    let slow = 0, longest = 0;
    const add = (list, duration) => {
      if (list.length === 200) list.shift();
      list.push(Math.max(0, duration));
    };
    editor.addEventListener('keydown', e => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      if (e.key.length !== 1 && e.key !== 'Enter') return;
      add(queue, performance.now() - e.timeStamp);
    }, options);
    editor.addEventListener('beforeinput', e => {
      const list = e.isComposing ? composing :
        ['insertParagraph', 'insertLineBreak'].includes(e.inputType) ? enter :
        e.inputType === 'insertText' ? typing : null;
      if (!list) return;
      const start = performance.now();
      requestAnimationFrame(() => add(list, performance.now() - start));
    }, options);
    let observer;
    if (PerformanceObserver.supportedEntryTypes.includes('event')) {
      observer = new PerformanceObserver(entries => {
        for (const e of entries.getEntries()) {
          if (e.name !== 'keydown' || !editor.contains(e.target)) continue;
          longest = Math.max(longest, e.duration);
          if (e.duration >= 48) slow++;
        }
      });
      observer.observe({ type: 'event', durationThreshold: 16 });
    }
    stop = () => {
      session.abort();
      observer?.disconnect();
      note.remove();
      const row = (name, list) => {
        if (!list.length) return name + '　暂无样本';
        list.sort((a, b) => a - b);
        const p = n => list[Math.ceil(list.length * n) - 1].toFixed(1);
        return name + '　' + list.length + ' 次　中位 ' + p(.5) + '　P95 ' + p(.95);
      };
      const report = [
        'Windows 输入耗时 · Beta 2（毫秒）', '',
        row('按键排队', queue), row('打字', typing), row('回车', enter), row('输入法组字', composing),
        ...(observer ? ['较慢按键（≥48 毫秒）　' + slow + ' 次' + (longest ? '　最慢 ' + longest : '')] : []),
        '', '各项最多保留最近 200 次。打字、回车和组字统计从编辑开始到下一帧回调的时间，未包含屏幕刷新。'
      ];
      window.alert(report.join('\n'));
    };
  }, true);
})();
