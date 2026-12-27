const openMermaidEditor = (() => {
  const dialog = document.getElementById('mermaidEditor');
  const get = (id) => dialog.querySelector('#mm' + id);
  const source = get('Source'),
    preset = get('Preset'),
    frame = get('Preview');
  const nodePanel = get('Node'),
    status = get('Status');
  const samples = {
    mermaid: `flowchart LR
    A[提出想法] --> B{是否可行？}
    B -->|是| C[开始实施]
    B -->|否| D[调整方案]
    D --> B
    style C fill:#dcfce7,stroke:#22a765,color:#14532d`,
    svg: `<svg xmlns="http://www.w3.org/2000/svg"
     viewBox="0 0 480 280">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#a5c9ed"/>
      <stop offset="1" stop-color="#ffead4"/>
    </linearGradient>
  </defs>
  <rect width="480" height="280" fill="url(#sky)"/>
  <circle cx="328" cy="98" r="48" fill="#fff5cf"/>
  <path fill="#778eb4"
        d="M0 170L120 74 248 174 380 114 480 170V280H0Z"/>
  <path fill="#3e597d"
        d="M0 130Q208 264 480 154V280H0Z"/>
  <path fill="#1c3450"
        d="M0 236Q140 168 480 244V280H0Z"/>
</svg>`,
    markmap: `# 质检系统交付
## 销售
- 确认产线范围
- 敲定交付日期
## 行业
- 定义缺陷类型
- 制定验收标准
## 产品
- 设计复核界面
- 确认报表字段
## 算法
- 标注缺陷样本
- 验证漏检率
## 技术支持
- 接入现场相机
- 培训质检人员`,
    d2: `direction: down
产线相机 -> 缺陷识别服务: 产品照片
生产系统 -> 缺陷识别服务: 产品型号
缺陷识别服务 -> 放行通道: 合格
缺陷识别服务 -> 人工复核台: 可疑
缺陷识别服务 -> 质检记录库: 全部结果
质检记录库.shape: cylinder`,
    'vega-lite': `{
  "title": "质检系统交付工期对比",
  "width": 340,
  "height": 240,
  "data": {
    "values": [
      {"环节":"需求确认", "计划":3, "实际":3},
      {"环节":"样本标注", "计划":5, "实际":8},
      {"环节":"模型验证", "计划":4, "实际":5},
      {"环节":"现场部署", "计划":3, "实际":2},
      {"环节":"客户验收", "计划":2, "实际":2}
    ]
  },
  "transform": [
    {"fold":["计划","实际"], "as":["类型","天数"]}
  ],
  "mark": "bar",
  "encoding": {
    "y": {"field":"环节", "type":"nominal", "sort":null},
    "yOffset": {"field":"类型", "sort":["计划","实际"]},
    "x": {"field":"天数", "type":"quantitative"},
    "color": {"field":"类型", "sort":["计划","实际"]}
  }
}`,
  };
  let token = 0,
    timer,
    loadTimer,
    ready,
    result,
    selected,
    original;

  let format, drafts;
  function showFormat(next) {
    format = next;
    selected = null;
    nodePanel.hidden = true;
    const { name, accept } = diagramFormats[format];
    preset.hidden = format !== 'mermaid';
    get('Import').hidden = format === 'mermaid';
    get('Import').textContent = '打开 ' + (format === 'markmap' ? 'Markdown' : format === 'vega-lite' ? 'JSON' : name) + ' 文件';
    get('File').accept = accept;
    for (const button of get('Formats').children) {
      button.setAttribute('aria-pressed', String(button.dataset.format === format));
    }
    get('Label').textContent = format === 'markmap' ? 'Markdown 大纲' : name + (format === 'vega-lite' ? ' JSON' : ' 源码');
    frame.title = name + ' 实时预览';
    source.value = drafts[format];
    source.scrollTop = 0;
    schedule(0);
  }
  get('Formats').addEventListener('click', (event) => {
    const next = event.target.closest('button')?.dataset.format;
    if (!next || next === format) return;
    drafts[format] = source.value;
    showFormat(next);
  });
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
              format,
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
    if (format !== 'mermaid') {
      const detail = format === 'markmap' ? '点击分支可折叠或展开' : format === 'vega-lite' ? '使用内嵌数据' : diagramFormats[format].label;
      message(detail + ' · ' + result.width + ' × ' + result.height + ' px');
      return;
    }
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
      clearTimeout(loadTimer);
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
    if (format !== 'mermaid' || !result || !('node' in data)) return;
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
  get('Import').onclick = () => get('File').click();
  get('File').onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || format === 'mermaid') return;
    if (file.size > 2_000_000) return message('文件超过 2 MB，请先简化图形。', true);
    const revision = ++token;
    clearTimeout(timer);
    enable(false);
    message('正在读取文件…');
    try {
      const text = await file.text();
      if (revision !== token || !dialog.open) return;
      source.value = text;
      source.scrollTop = 0;
      schedule(0);
    } catch {
      if (revision === token) {
        enable(!!result);
        message('无法读取文件，请重新选择。', true);
      }
    }
  };
  preset.onchange = () => schedule(0);
  get('Close').onclick = () => dialog.close();
  dialog.onclose = () => {
    clearTimeout(timer);
    clearTimeout(loadTimer);
    token++;
    frame.removeAttribute('src');
    drafts = result = original = selected = null;
    editorHost().focus();
  };
  dialog.addEventListener('keydown', (e) => e.stopPropagation());

  function download(url, ext) {
    const a = document.createElement('a');
    a.href = url;
    a.download = (format === 'svg' ? 'Gravilog.' : diagramFormats[format].name + '.') + ext;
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
      if (format !== 'svg') {
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const preview = canvas.toDataURL('image/png');
      if (exporting) return download(preview, 'png');
      if (!editorHost().isContentEditable || (original && !doc.contains(original))) throw Error('原文已切换，请重新打开图表。');
      activeCanvasImage = original;
      dialog.close();
      const scene = { type: format, source: source.value };
      if (format === 'mermaid') scene.size = Number(preset.value);
      saveCanvasResult({ preview, scene });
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
    drafts = { ...samples };
    const initial = diagramLabel(scene) ? scene.type : 'mermaid';
    drafts[initial] = scene?.source ?? drafts[initial];
    showFormat(initial);
    preset.value = String(scene?.size || 16);
    get('Save').textContent = img ? '保存修改' : '插入正文';
    dialog.showModal();
    frame.src = './src/canvas/mermaid/preview.html';
    loadTimer = setTimeout(() => {
      if (!ready) message('预览加载失败，请关闭后重试。', true);
    }, 10000);
  };
})();
