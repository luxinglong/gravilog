// Only load bundled engines named by the renderer. Never resolve a URL from a diagram.
async function loadEngine(name) {
  const key = 'DiagramEngine_' + name;
  if (!window[key]) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './engines/' + name + '.min.js';
      script.onload = resolve;
      script.onerror = () => reject(Error('本地图表组件加载失败，请重新打开图表。'));
      document.head.append(script);
    });
  }
  return window[key];
}

let d2Engine;
async function renderD2(source) {
  const { D2 } = await loadEngine('d2');
  d2Engine ??= new D2();
  let timer;
  try {
    const svg = await Promise.race([
      d2Engine.renderSVG(source, { pad: 20, noXMLTag: true }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          d2Engine.dispose();
          d2Engine = null;
          reject(Error('D2 绘制超时，请简化图表。'));
        }, 12000);
      }),
    ]);
    // Use local system fonts instead of D2's embedded web fonts in static SVGs.
    return svg.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (style) =>
      style.replace(/@font-face\s*\{[^}]*\}/gi, '').replace('</style>',
        'text{font-family:Arial,"PingFang SC",sans-serif!important}.text-bold{font-weight:bold}</style>'));
  } finally {
    clearTimeout(timer);
  }
}

async function renderVegaLite(source) {
  const deny = () => { throw Error('仅支持内嵌数据，请使用 data.values，移除外部链接或图片。'); };
  const spec = JSON.parse(source, (key, value) => {
    if (key === 'url' || key === 'href' || (key === 'mark' && (value === 'image' || value?.type === 'image'))) deny();
    return value;
  });
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw Error('请输入 Vega-Lite JSON 对象。');
  if (spec.width === 'container') spec.width = 440;
  if (spec.height === 'container') spec.height = 300;
  const { compile, View, parse, expressionInterpreter } = await loadEngine('vegaLite');
  // Interpret Vega expressions without evaluating source as JavaScript.
  const runtime = parse(compile(spec).spec, null, { ast: true });
  const view = new View(runtime, {
    expr: expressionInterpreter,
    renderer: 'none',
    loader: { load: deny, sanitize: deny },
  });
  try {
    return await view.toSVG();
  } finally {
    view.finalize();
  }
}

// Use the Markmap parser with SVG text so exported images remain standalone
// and canvas rasterization never needs a foreignObject or access to a live link.
async function renderMarkmap(source) {
  const { Transformer } = await loadEngine('markmap');
  const parser = new Transformer([]);
  parser.md.set({ html: false });
  const { root } = parser.transform(source);
  const template = document.createElement('template');
  const ctx = document.createElement('canvas').getContext('2d');
  const colors = ['#4374c9', '#11967e', '#cf7b28', '#8862ba', '#c35377'];
  const font = 'Arial, "PingFang SC", sans-serif';
  let count = 0;
  function prepare(node, depth, color) {
    if (++count > 600 || depth > 30) throw Error('大纲层级过深或节点过多，请拆分思维导图。');
    template.innerHTML = node.content;
    template.content.querySelectorAll('img').forEach((el) => el.replaceWith(el.alt));
    const label = template.content.textContent.trim() || (depth ? '…' : '主题');
    const size = depth === 0 ? 21 : depth === 1 ? 17 : 15;
    const weight = depth > 1 ? 400 : 600;
    ctx.font = weight + ' ' + size + 'px ' + font;
    const lines = [''];
    for (const char of label) {
      if (char === '\n' || ctx.measureText(lines.at(-1) + char).width > 230) lines.push('');
      if (char !== '\n') lines[lines.length - 1] += char;
    }
    const width = Math.ceil(Math.max(...lines.map(line => ctx.measureText(line).width))) + 20;
    const children = node.children.map((child, i) => prepare(child, depth + 1, depth ? color : colors[i % colors.length]));
    return { label, lines, size, weight, color, width, children };
  }
  const tree = prepare(root, 0, '#364661');
  function draw(focus) {
    let right = 0;
    function layout(node, x, top) {
      right = Math.max(right, x + node.width);
      const ownHeight = node.lines.length * (node.size + 6) + 17;
      let bottom = top;
      if (!node.folded) {
        for (const child of node.children) bottom = layout(child, x + node.width + 54, bottom);
      }
      bottom = Math.max(bottom, top + ownHeight);
      node.x = x;
      node.y = (top + bottom + ownHeight) / 2 - 11;
      return bottom;
    }
    const height = Math.ceil(layout(tree, 16, 16)) + 16;
    const width = right + 20;
    if (height > 32768) throw Error('思维导图过长，请拆分大纲。');
    function element(tag, attrs, parent) {
      const el = document.createElementNS(svgNamespace, tag);
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
      parent?.append(el);
      return el;
    }
    const svg = element('svg', { width, height, viewBox: '0 0 ' + width + ' ' + height, 'font-family': font });
    let focusTarget;
    function paint(node) {
      const { x, y, width, color, lines, size, weight, children } = node;
      const end = x + width;
      const group = element('g', {}, svg);
      element('path', { d: 'M' + x + ' ' + y + 'H' + end, stroke: color, 'stroke-width': 2 }, group);
      lines.forEach((line, i) => {
        const baseline = y - 7 - (lines.length - i - 1) * (size + 6);
        element('text', { x: x + 9, y: baseline, fill: '#223049', 'font-size': size, 'font-weight': weight }, group).textContent = line;
      });
      if (!children.length) return;
      if (!node.folded) {
        for (const child of children) {
          const d = 'M' + end + ' ' + y + ' C' + (end + 28) + ' ' + y + ' ' + (child.x - 28) + ' ' + child.y + ' ' + child.x + ' ' + child.y;
          element('path', { d, fill: 'none', stroke: child.color, 'stroke-width': 2 }, group);
          paint(child);
        }
      }
      element('circle', { cx: end, cy: y, r: 5, stroke: color, 'stroke-width': 2, fill: node.folded ? color : 'white' }, group);
      group.setAttribute('role', 'button');
      group.setAttribute('aria-label', node.label);
      group.setAttribute('aria-expanded', !node.folded);
      group.setAttribute('tabindex', 0);
      group.setAttribute('cursor', 'pointer');
      if (focus === node) focusTarget = group;
      const toggle = (event) => {
        event.preventDefault();
        event.stopPropagation();
        node.folded = !node.folded;
        draw(event.type === 'keydown' ? node : null);
      };
      group.onclick = toggle;
      group.onkeydown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') toggle(event);
      };
    }
    paint(tree);
    const output = new XMLSerializer().serializeToString(svg);
    svg.style.width = '95vw';
    svg.style.height = '94vh';
    stage.replaceChildren(svg);
    focusTarget?.focus();
    send({ revision, svg: output, width, height });
  }
  draw();
}
