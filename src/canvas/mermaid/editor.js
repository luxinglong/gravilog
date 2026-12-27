const openMermaidEditor = (() => {
  const dialog = document.getElementById('mermaidEditor');
  const get = (id) => dialog.querySelector('#mm' + id);
  const source = get('Source'),
    preset = get('Preset'),
    frame = get('Preview');
  const nodePanel = get('Node'),
    status = get('Status');
  const sample = `flowchart LR
    A[提出想法] --> B{是否可行？}
    B -->|是| C[开始实施]
    B -->|否| D[调整方案]
    D --> B
    style C fill:#dcfce7,stroke:#22a765,color:#14532d`;
  let token = 0,
    timer,
    ready,
    result,
    selected,
    original;

  const palette = document.createElement('div');
  palette.className = 'mm-palette';
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', '常用配色');
  palette.textContent = '常用色';
  nodePanel.querySelector('strong').after(palette);
  const swatches = [
    ['蓝色', '#dbeafe', '#4285df', '#1e4080'],
    ['青色', '#ccfbf1', '#169c91', '#115e59'],
    ['绿色', '#dcfce7', '#22a765', '#14532d'],
    ['黄色', '#fef3c7', '#d59a13', '#854d0e'],
    ['橙色', '#ffedd5', '#ed8835', '#913812'],
    ['红色', '#fee2e2', '#e35b62', '#991b1b'],
    ['紫色', '#ede9fe', '#9166df', '#542593'],
    ['灰色', '#f1f5f9', '#8694a8', '#334155'],
  ].map(([name, fill, stroke, color]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = name + ' · 同时设置填充、边框和文字';
    button.setAttribute('aria-label', name);
    button.style.backgroundColor = fill;
    button.style.borderColor = stroke;
    button.style.color = color;
    const colors = { fill, stroke, color };
    button.onclick = () => updateStyle(colors);
    palette.append(button);
    return { button, colors };
  });

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle('error', error);
  }
  function enable(enabled) {
    for (const key of ['Save', 'Svg', 'Png']) get(key).disabled = !enabled;
  }
  function schedule(delay = 250) {
    token++;
    clearTimeout(timer);
    result = null;
    enable(false);
    if (!selected) {
      nodePanel.hidden = true;
      message('正在绘制…');
    }
    if (ready)
      timer = setTimeout(
        () =>
          frame.contentWindow.postMessage(
            {
              token,
              source: source.value,
              size: Number(preset.value),
              selected,
            },
            '*',
          ),
        delay,
      );
  }
  function hint() {
    message(result.flow ? '点击或右键选择流程图节点，调整颜色和字号。' : '预览已更新');
  }
  function styleLine() {
    return source.value
      .split('\n')
      .findLast((line) => line.trim().startsWith('style ' + selected + ' ') && !/;\s*\S|%%/.test(line));
  }
  window.addEventListener('message', (event) => {
    if (!dialog.open || event.source !== frame.contentWindow) return;
    const data = event.data;
    if (data?.ready) {
      ready = true;
      schedule(0);
      return;
    }
    if (data?.revision !== token) return;
    if (data.error) {
      nodePanel.hidden = true;
      message(data.error, true);
      return;
    }
    if (data.svg) {
      result = data;
      enable(true);
      if (!selected) hint();
      return;
    }
    if (!result || !('node' in data)) return;
    selected = data.node;
    nodePanel.hidden = !selected;
    if (!selected) {
      hint();
      return;
    }
    message('');
    nodePanel.querySelector('strong').textContent = '节点 ' + selected;
    for (const { button, colors } of swatches) {
      const matches = Object.entries(colors).every(([key, value]) => data[key] === value);
      button.setAttribute('aria-pressed', String(matches));
    }
    for (const input of nodePanel.querySelectorAll('[data-property]')) {
      const key = input.dataset.property;
      input.value = key === 'font-size' ? styleLine()?.match(/font-size:\s*(\d+px)/)?.[1] || '' : data[key];
    }
  });

  function updateStyle(changes = {}) {
    if (!selected || !result) return;
    const lines = source.value.split('\n');
    const line = styleLine();
    const prefix = 'style ' + selected + ' ';
    const index = line ? lines.lastIndexOf(line) : lines.length;
    const props = (line || '').trim().slice(prefix.length).replace(/;$/, '');
    const entries = props
      .split(/,(?![^()]*\))/)
      .filter((item) => item && !Object.hasOwn(changes, item.split(':')[0].trim()));
    for (const [key, value] of Object.entries(changes)) {
      if (value) entries.push(key + ':' + value);
    }
    if (!Object.keys(changes).length || !entries.length) lines.splice(index, 1);
    else lines[index] = '    ' + prefix + entries.join(',');
    source.value = lines.join('\n');
    schedule(0);
  }
  nodePanel.addEventListener('change', (e) => updateStyle({ [e.target.dataset.property]: e.target.value }));
  get('Reset').onclick = () => updateStyle();
  source.oninput = () => {
    selected = null;
    schedule();
  };
  preset.onchange = () => schedule(0);
  get('Close').onclick = () => dialog.close();
  dialog.onclose = () => {
    clearTimeout(timer);
    token++;
    frame.removeAttribute('src');
    result = original = selected = null;
    editorHost().focus();
  };
  dialog.addEventListener('keydown', (e) => e.stopPropagation());

  function download(url, ext) {
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Mermaid.' + ext;
    a.click();
  }
  function svgUrl() {
    return URL.createObjectURL(new Blob([result.svg], { type: 'image/svg+xml;charset=utf-8' }));
  }
  get('Svg').onclick = () => {
    const url = svgUrl();
    download(url, 'svg');
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  async function rasterize(exporting) {
    const current = result;
    const url = svgUrl();
    enable(false);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (current !== result || !dialog.open) return;
      const canvas = document.createElement('canvas');
      const longest = Math.max(current.width, current.height);
      const scale = exporting ? 3840 / longest : Math.min(2, 3072 / longest);
      canvas.width = Math.ceil(current.width * scale);
      canvas.height = Math.ceil(current.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const preview = canvas.toDataURL('image/png');
      if (exporting) return download(preview, 'png');
      if (!editorHost().isContentEditable || (original && !doc.contains(original))) throw Error('原文已切换，请重新打开图表。');
      activeCanvasImage = original;
      dialog.close();
      saveCanvasResult({ preview, scene: { type: 'mermaid', source: source.value, size: Number(preset.value) } });
    } catch (error) {
      message('生成图片失败。' + error.message, true);
    } finally {
      URL.revokeObjectURL(url);
      if (current === result) enable(true);
    }
  }
  get('Save').onclick = () => rasterize(false);
  get('Png').onclick = () => rasterize(true);

  return function open(img = null, scene = null) {
    if (!editorHost().isContentEditable || dialog.open) return;
    if (location.protocol === 'file:') {
      alert('请通过 Gravilog 客户端或项目启动脚本打开日记，浏览器直接打开本地 HTML 时无法加载隔离预览。');
      return;
    }
    closeToolbarPicker();
    hideCtxBars();
    rememberEditorSelection();
    original = img;
    selected = null;
    ready = false;
    source.value = scene?.source ?? sample;
    preset.value = String(scene?.size || 16);
    get('Save').textContent = img ? '保存修改' : '插入正文';
    dialog.showModal();
    schedule();
    frame.src = './src/canvas/mermaid/preview.html';
    timer = setTimeout(() => {
      if (!ready) message('预览加载失败，请关闭后重试。', true);
    }, 10000);
  };
})();
