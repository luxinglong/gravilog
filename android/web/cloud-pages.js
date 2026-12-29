// OneDrive reading view. Nothing from a partial read is mounted into #doc,
// included in editor history, or passed to the draft/backup/commit pipeline.
(() => {
  const imagePattern = /^data:image\/(png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/i;
  function render({html, images, nonce}, pause) {
    // Rebuild a small display-only vocabulary from an inert template. Never
    // attach handlers, links, external images or editor widgets from a page.
    const input = document.createElement('template');
    input.innerHTML = html;
    const output = document.createDocumentFragment();
    const tags = new Set('p div h1 h2 h3 h4 h5 h6 ul ol li b strong em i u s mark blockquote br hr pre code table tbody thead tr th td sub sup'.split(' '));
    function copy(node, parent, depth) {
      if (node.nodeType === Node.TEXT_NODE) {
        parent.append(node.data);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches('script,style,template,select,button,iframe,svg,object,.code-highlight-layer,[hidden]')) return;
      if (node.matches('img')) {
        const link = nonce && node.dataset.pageImage === nonce && images[Number(node.dataset.index)];
        if (link) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'page-image';
          button.textContent = '查看图片 · ' + Math.ceil(link.size / 1024) + ' KB';
          button.onclick = async () => {
            pause(true);
            button.disabled = true;
            button.textContent = '正在加载图片…';
            try {
              const src = await link.load();
              if (!imagePattern.test(src || '')) throw new Error();
              if (!button.isConnected) return;
              const img = document.createElement('img');
              img.alt = '日记图片';
              img.src = src;
              button.replaceWith(img);
            } catch {
              button.disabled = false;
              button.textContent = '重试加载图片或完整打开';
            }
          };
          parent.append(button);
          return;
        }
        const src = node.getAttribute('src') || '';
        if (imagePattern.test(src)) {
          const image = document.createElement('img');
          image.alt = node.alt || '图片';
          image.src = src;
          parent.append(image);
        } else parent.append('〔图片〕');
        return;
      }
      if (node.matches('[data-tex]')) { parent.append(node.dataset.tex); return; }
      if (node.matches('input[type=checkbox]')) { parent.append(node.hasAttribute('checked') ? '☑ ' : '☐ '); return; }
      if (depth > 64) { parent.append(node.textContent); return; }
      if (tags.has(node.localName)) {
        const element = document.createElement(node.localName);
        parent.append(element);
        parent = element;
      }
      for (const child of node.childNodes) copy(child, parent, depth + 1);
    }
    for (const node of input.content.childNodes) copy(node, output, 0);
    return output;
  }

  window.openJournalPages = async (source, complete) => {
    const {pages, page, savedAt} = source;
    if (!pages.length) throw new Error('这份日记还没有可浏览的正文。');
    const dialog = document.createElement('dialog');
    dialog.id = 'cloudPages';
    dialog.setAttribute('aria-label', '按需阅读 OneDrive 日记');
    dialog.innerHTML = `
      <header><button type="button" data-close aria-label="返回">返回</button>
        <strong>云端只读</strong><span data-date></span></header>
      <nav><button type="button" data-prev>上一页</button>
        <select aria-label="选择日记页"></select>
        <button type="button" data-next>下一页</button></nav>
      <article tabindex="0"></article>
      <footer><span role="status"></span><button type="button" data-retry hidden>重试</button>
        <button type="button" data-mode></button></footer>`;
    const find = selector => dialog.querySelector(selector);
    const article = find('article'), select = find('select'), status = find('[role=status]');
    const previous = find('[data-prev]'), next = find('[data-next]');
    const mode = find('[data-mode]'), retry = find('[data-retry]');
    const date = new Date(savedAt);
    if (Number.isFinite(+date)) find('[data-date]').textContent = date.toLocaleDateString();
    let current = 0, latest = '';
    const labels = pages.map(({month}, i) => {
      const dated = month && month !== 'undated';
      if (dated && month >= latest) { latest = month; current = i; }
      return (dated ? month + ' · ' : '') + (i+1) + ' / ' + pages.length;
    });
    const jump = new Set([0,pages.length-1]);
    // Bound the native picker size even for years of small individual images.
    pages.forEach(({month}, i) => {
      if (pages.length <= 240 || i % 64 === 0 || month !== pages[i-1]?.month) jump.add(i);
    });
    let paused = !complete || editorReadOnly, notify, busy = false, failed = false;
    let progress = '', displayError = '', finalizing = false;
    const paint = () => {
      previous.disabled = finalizing || busy || current === 0;
      next.disabled = finalizing || busy || current === pages.length-1;
      select.disabled = finalizing || busy;
      retry.hidden = !failed;
      mode.hidden = !complete;
      mode.disabled = finalizing || busy;
      mode.textContent = paused ? '完整打开' : '按需阅读';
      status.textContent = displayError || (busy ? '正在读取本页…' : paused ? '按需阅读 · 仅加载选中的页' : progress);
    };
    function pause(value) {
      paused = value;
      if (!paused) notify?.();
      paint();
    }
    async function load(number) {
      if (busy || !pages[number]) return;
      busy = true;
      current = number;
      failed = false;
      displayError = '';
      select.replaceChildren();
      for (const i of Array.from(new Set([...jump,current])).sort((a,b)=>a-b)) {
        select.add(new Option(labels[i], String(i), false, current === i));
      }
      article.replaceChildren();
      paint();
      try {
        const result = await page(number);
        if (!dialog.open) return;
        article.replaceChildren(result.notice || render(result, pause));
        if (!article.childNodes.length) article.textContent = '这一页没有可预览的正文。';
        article.scrollTop = 0;
      } catch (error) {
        failed = true;
        displayError = error.message || '本页读取中断，请重试。';
        pause(true);
      } finally {
        busy = false;
        paint();
      }
    }
    const browse = n => { pause(true); void load(n); };
    previous.onclick = () => browse(current - 1);
    next.onclick = () => browse(current + 1);
    select.onchange = () => browse(Number(select.value));
    retry.onclick = () => browse(current);
    mode.onclick = () => pause(!paused);
    find('[data-close]').onclick = () => dialog.close();
    dialog.onclose = () => notify?.();
    dialog.addEventListener('keydown', event => event.stopPropagation());
    document.body.append(dialog);
    async function checkpoint(done,total) {
      progress = done === total ? '正在核对云端版本…' : '正在完整加载 · ' + done + ' / ' + total;
      paint();
      while (paused && dialog.open) await new Promise(resolve => { notify = resolve; });
      if (!dialog.open) throw new DOMException('已退出按需阅读。', 'AbortError');
      if (done === total) { finalizing = true; paint(); }
    }
    try {
      dialog.showModal();
      await load(current);
      if (!complete) {
        if (dialog.open) await new Promise(resolve => { notify = resolve; });
        return;
      }
      const snapshot = await complete(checkpoint);
      if (!dialog.open) throw new DOMException('已退出按需阅读。', 'AbortError');
      return snapshot;
    } finally {
      dialog.close();
      dialog.remove();
    }
  };
})();
