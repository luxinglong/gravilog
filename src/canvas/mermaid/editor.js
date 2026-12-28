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
     viewBox="0 0 720 450">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#172451"/>
      <stop offset=".5" stop-color="#6269aa"/>
      <stop offset="1" stop-color="#ffa68c"/>
    </linearGradient>
    <linearGradient id="sea" x2="0" y2="1">
      <stop stop-color="#7378ad"/>
      <stop offset="1" stop-color="#142850"/>
    </linearGradient>
    <linearGradient id="light">
      <stop stop-color="#ffeba9" stop-opacity=".94"/>
      <stop offset="1" stop-color="#ffe9c0" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="halo">
      <stop stop-color="#fff2a0"/>
      <stop offset="1" stop-color="#ffd590" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <!-- 暮色与星光 -->
  <rect width="720" height="310" fill="url(#sky)"/>
  <circle cx="538" cy="113" r="86" fill="url(#halo)" opacity=".35"/>
  <circle cx="538" cy="113" r="38" fill="#fff1cf"/>
  <g fill="#fff5cd">
    <circle cx="50" cy="80" r="1.6"/>
    <circle cx="150" cy="38" r="1"/>
    <circle cx="323" cy="62" r="2"/>
    <circle cx="438" cy="137" r="1.6"/>
    <circle cx="647" cy="51" r="1.6"/>
    <circle cx="684" cy="129" r="1.1"/>
    <circle cx="370" cy="174" r="1.4"/>
    <path d="M403 33l2 6 6 2-6 2-2 6-2-6-6-2 6-2Z"/>
    <animate attributeName="opacity"
      values="1;.32;1" dur="2s" repeatCount="indefinite"/>
  </g>
  <path fill="#595d94" d="M0 220L93 248 212 228 317 280 404 250 490 280 625 222 720 204V312H0Z"/>
  <path fill="#414979" d="M0 254L165 242 289 302 419 280 543 293 648 247 720 252V312H0Z"/>

  <!-- 海面与月影 -->
  <rect y="306" width="720" height="144" fill="url(#sea)"/>
  <g fill="none" stroke-linecap="round" stroke-width="3">
    <path stroke="#ffc4ab" d="M520 310h40m-67 6h84m-62 8h38m-82 10h94m-46 10h73m-97 12h46m-20 16h51m-66 13h26">
      <animateTransform attributeName="transform" type="translate"
        values="-6 0;6 0;-6 0" dur="4s" repeatCount="indefinite"/>
    </path>
    <path stroke="#b0b4e0" opacity=".6" d="M302 324h80m-30 16h52m-126 13h19m314-34h81m-57 28h30m-33 25h61M210 390h115m56-8h44"/>
  </g>

  <!-- 随海浪起伏的帆船 -->
  <g transform="translate(402 345)">
    <g>
      <animateTransform attributeName="transform" type="translate"
        values="-22 0;22 0;-22 0" dur="8s" repeatCount="indefinite"/>
      <g>
        <animateTransform attributeName="transform" type="rotate"
          values="-5;5;-5" dur="4s" repeatCount="indefinite"/>
        <path fill="#fff1d3" d="M0-55V-5H-28Z"/>
        <path fill="#ffae92" d="M4-39V-5H23Z"/>
        <path fill="#242e56" d="M-34 0H32L21 9H-24Z"/>
      </g>
    </g>
  </g>

  <!-- 灯塔与旋转光束 -->
  <path fill="url(#light)" d="M173 128L720 34V222Z">
    <animateTransform attributeName="transform" type="rotate"
      values="-12 173 128;18 173 128;-12 173 128"
      calcMode="spline" keyTimes="0;.5;1"
      keySplines=".42 0 .58 1;.42 0 .58 1"
      dur="8s" repeatCount="indefinite"/>
  </path>
  <path fill="#ffe1c0" d="M157 147H189L208 302H138Z"/>
  <path fill="#d76361" d="M153 180H193L197 210H149ZM145 241H201L205 273H141Z"/>
  <path fill="#25305b" opacity=".38" d="M157 147H170L165 302H138Z"/>
  <path fill="#232c50" d="M146 140H200V151H146ZM153 115L173 96 193 115ZM170 84H176V104H170Z"/>
  <rect x="156" y="114" width="34" height="26" fill="#ffdd86" stroke="#293154" stroke-width="5"/>
  <circle cx="173" cy="127" r="46" fill="url(#halo)">
    <animate attributeName="opacity" values="1;.5;1" dur="2s" repeatCount="indefinite"/>
  </circle>
  <path fill="#1a244b" d="M0 285L55 301 105 277 150 293 204 283 240 316 281 330 311 369 0 390Z"/>
  <path fill="#101a3e" d="M0 343L72 312 167 356 233 338 304 393 433 435 537 419 635 428 720 387V450H0Z"/>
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

  const still = `<svg xmlns="http://www.w3.org/2000/svg"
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
</svg>`;
  let format, drafts, frameCallback;
  const player = get('Player');
  function command(action, value) {
    if (result?.duration) frame.contentWindow.postMessage({ token, action, value }, '*');
  }
  function timestamp(t) {
    const ds = Math.floor(t * 10 + 0.00001);
    return Math.floor(ds / 600) + ':' + String(Math.floor(ds / 10) % 60).padStart(2,'0') + '.' + ds % 10;
  }
  function playback({time, playing, loop}) {
    const button = get('Play');
    const label = playing ? '暂停' : '播放';
    button.classList.toggle('playing', playing);
    button.setAttribute('aria-label', label);
    button.title = label;
    get('Loop').setAttribute('aria-pressed', String(loop));
    get('Seek').value = time;
    get('Time').textContent = timestamp(time);
    get('Seek').setAttribute('aria-valuetext', timestamp(time));
  }
  get('Play').onclick = () => command('toggle');
  get('Loop').onclick = () => command('loop');
  get('Restart').onclick = () => command('restart');
  get('Rate').onchange = event => command('rate', Number(event.target.value));
  get('Seek').oninput = event => command('seek', Number(event.target.value));
  get('Example').onclick = () => {
    if (source.value !== samples.svg && source.value !== still) return;
    source.value = source.value === samples.svg ? still : samples.svg;
    source.scrollTop = 0;
    schedule(0);
  };
  function watch(only) {
    dialog.classList.toggle('watch', only);
    get('Title').hidden = !only;
    get('Edit').hidden = !only || editorReadOnly || !editorHost().isContentEditable;
    get('Close').textContent = only ? '关闭' : '取消';
    dialog.setAttribute('aria-label', only ? 'SVG 动画播放' : '图表编辑器');
  }
  get('Edit').onclick = () => {
    if (!editorHost().isContentEditable || editorReadOnly) return;
    watch(false);
    source.focus();
  };
  function currentFrame() {
    return new Promise(resolve => {
      const timer = setTimeout(() => frameCallback?.(null), 4000);
      frameCallback = svg => {
        clearTimeout(timer);
        frameCallback = null;
        resolve(svg);
      };
      command('frame');
    });
  }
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
    frameCallback?.(null);
    player.hidden = true;
    get('Png').textContent = '导出 PNG';
    get('Example').hidden = format !== 'svg' || ![samples.svg, still].includes(source.value);
    get('Example').textContent = source.value === still ? '动画示例' : '静态示例';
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
    if (result.duration) return message('SVG 动画 · ' + result.width + ' × ' + result.height);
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
    if (data.playback && result?.duration) return playback(data.playback);
    if ('frame' in data) return frameCallback?.(data.frame);
    if (data.error) {
      nodePanel.hidden = true;
      message(data.error, true);
      return;
    }
    if (data.svg) {
      result = data;
      if (data.duration) {
        player.hidden = false;
        get('Rate').value = '1';
        get('Seek').max = data.duration;
        get('Duration').textContent = timestamp(data.duration);
        get('Png').textContent = '导出当前帧';
        playback({ time: 0, playing: false, loop: data.loop });
      }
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
    frameCallback?.(null);
    frame.removeAttribute('src');
    drafts = result = original = selected = null;
    editorHost().focus();
  };
  dialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (result?.duration && e.code === 'Space' && !e.target.closest('textarea,select,button,input')) {
      e.preventDefault();
      if (!e.repeat) command('toggle');
    }
  });

  function download(url, ext) {
    const a = document.createElement('a');
    a.href = url;
    a.download = (format === 'svg' ? 'Gravilog.' : diagramFormats[format].name + '.') + ext;
    a.click();
  }
  function svgUrl(svg = result.svg) {
    return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  }
  get('Svg').onclick = () => {
    const url = svgUrl();
    download(url, 'svg');
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  async function rasterize(exporting) {
    const current = result;
    let url;
    enable(false);
    try {
      const svg = current.duration ? await currentFrame() : current.svg;
      if (current !== result || !dialog.open) return;
      if (!svg) throw Error('无法读取动画帧，请重试。');
      url = svgUrl(svg);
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
      if (current.duration) scene.animated = true;
      if (format === 'mermaid') scene.size = Number(preset.value);
      saveCanvasResult({ preview, scene });
    } catch (error) {
      message('生成图片失败。' + error.message, true);
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (current === result) enable(true);
    }
  }
  get('Save').onclick = () => rasterize(false);
  get('Png').onclick = () => rasterize(true);

  return function open(img = null, scene = null, only = false) {
    if ((!only && !editorHost().isContentEditable) || dialog.open) return;
    watch(only);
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
