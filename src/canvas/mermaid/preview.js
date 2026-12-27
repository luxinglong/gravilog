// This document runs in an opaque-origin sandbox. Only exchange data with its parent.
const stage = document.querySelector('main');
const send = (data) => parent.postMessage(data, '*');
let revision = 0;

function nodeId(node) {
  return node?.id.match(/^(?:diagram\d+-)?flowchart-(.+)-\d+$/)?.[1];
}

function selectNode(node) {
  stage.querySelector('.selected')?.classList.remove('selected');
  const id = nodeId(node);
  if (!id || !/^[\p{L}\p{N}_-]+$/u.test(id)) return send({ revision, node: null });
  node.classList.add('selected');
  const shape = getComputedStyle(node.querySelector('.label-container,rect,polygon,circle,path') || node);
  const text = getComputedStyle(node.querySelector('text,tspan') || node);
  const ctx = document.createElement('canvas').getContext('2d');
  function hex(value) {
    ctx.fillStyle = '#ffffff';
    ctx.fillStyle = value;
    return ctx.fillStyle;
  }
  send({ revision, node: id, fill: hex(shape.fill), stroke: hex(shape.stroke), color: hex(text.fill) });
}

for (const event of ['click', 'contextmenu']) {
  stage.addEventListener(event, (e) => {
    e.preventDefault();
    selectNode(e.target.closest('g.node'));
  });
}

// Keep pasted XML out of the live document. Export only a standalone,
// static SVG and ask the browser to decode it as an image in the sandbox.
const svgNamespace = 'http://www.w3.org/2000/svg';
const svgElements = new Set(
  ('svg title desc defs g symbol use path rect circle ellipse line polyline polygon ' +
   'text tspan textPath style linearGradient radialGradient stop clipPath mask marker pattern ' +
   'filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix ' +
   'feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR ' +
   'feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting ' +
   'feSpotLight feTile feTurbulence').split(' '),
);

function checkPaint(value) {
  // Only references to definitions in this same drawing are supported.
  const local = value.replace(/url\(\s*(['"]?)#[\w.:-]+\1\s*\)/gi, '');
  if (/url\s*\(|@|\\|\/\*|image-set\s*\(/i.test(local)) throw Error('SVG 样式仅支持图内引用，请移除外部资源。');
}

function parseStaticSvg(source) {
  if (!source.trim()) throw Error('请输入 SVG 源码。');
  if (source.length > 2_000_000) throw Error('SVG 源码过大，请先简化图形。');
  if (/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/i.test(source)) throw Error('请移除 SVG 文档声明、实体或外部样式表。');
  const parser = new DOMParser();
  let xml = parser.parseFromString(source.trim(), 'image/svg+xml');
  const error = xml.querySelector('parsererror');
  if (error) {
    const location = error.textContent.match(/line (\d+) at column (\d+)/);
    const where = location ? '（第 ' + location[1] + ' 行，第 ' + location[2] + ' 列）' : '';
    throw Error('SVG 格式错误' + where + '，请检查标签和属性。');
  }
  // Fragments copied from HTML often omit the default XML namespace.
  if (xml.documentElement.localName === 'svg' && !xml.documentElement.namespaceURI) {
    xml.documentElement.setAttribute('xmlns', svgNamespace);
    xml = parser.parseFromString(new XMLSerializer().serializeToString(xml.documentElement), 'image/svg+xml');
  }
  const root = xml.documentElement;
  if (root.localName !== 'svg' || root.namespaceURI !== svgNamespace) {
    throw Error('请粘贴完整的 <svg>…</svg> 源码。');
  }
  const elements = xml.querySelectorAll('*');
  if (elements.length > 20000) throw Error('SVG 元素过多，请先简化图形。');
  for (const el of elements) {
    if (el.namespaceURI !== svgNamespace || !svgElements.has(el.localName)) {
      throw Error('仅支持静态 SVG，请移除 <' + el.localName + '> 元素。');
    }
    if (el.localName === 'style') checkPaint(el.textContent);
    for (const attr of el.attributes) {
      const key = attr.localName.toLowerCase();
      if (/^on/.test(key) || key === 'base' || key === 'src' ||
          (key === 'href' && !/^#[\w.:-]+$/.test(attr.value))) {
        throw Error('SVG 不支持事件、脚本和外部资源，请移除 ' + attr.name + ' 属性。');
      }
      if (key === 'style' || /url|\\|\/\*/i.test(attr.value)) checkPaint(attr.value);
    }
  }

  const box = root.viewBox.baseVal;
  const hasBox = root.hasAttribute('viewBox');
  if (hasBox && !(box.width > 0 && box.height > 0)) throw Error('viewBox 的宽度和高度必须大于零。');
  function length(key) {
    const value = root.getAttribute(key);
    if (value === null || value.endsWith('%') || value === 'auto') return null;
    const pixels = root[key].baseVal.value;
    if (!(pixels > 0)) throw Error('请为 SVG 设置有效的宽度和高度。');
    return pixels;
  }
  let width = length('width'), height = length('height');
  if (hasBox) {
    width ??= height ? (height * box.width) / box.height : box.width;
    height ??= (width * box.height) / box.width;
  }
  width = Math.ceil(width ?? 300);
  height = Math.ceil(height ?? 150);
  if (Math.max(width, height) > 32768) throw Error('SVG 尺寸过大，请缩小宽度或高度。');
  root.setAttribute('width', width);
  root.setAttribute('height', height);
  return { svg: new XMLSerializer().serializeToString(root), width, height };
}

async function previewSvg(source) {
  const result = parseStaticSvg(source);
  const image = new Image();
  image.alt = 'SVG 实时预览';
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(result.svg);
  await image.decode();
  stage.replaceChildren(image);
  send({ revision, ...result });
}

async function render({ source, size, token, selected, format }) {
  revision = token;
  stage.replaceChildren();
  try {
    if (format === 'svg') return await previewSvg(source);
    if (format !== 'mermaid') {
      if (!source.trim()) throw Error('请输入图表源码。');
      if (source.length > 2_000_000) throw Error('源码超过 2 MB，请先简化图表。');
      if (format === 'markmap') return await renderMarkmap(source);
      if (format === 'd2') return await previewSvg(await renderD2(source));
      if (format === 'vega-lite') return await previewSvg(await renderVegaLite(source));
      throw Error('不支持此图表格式。');
    }
    if (!window.mermaid) throw Error('本地 Mermaid 组件加载失败。');
    if (!source.trim()) throw Error('请输入 Mermaid 源码。');
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      theme: 'base',
      htmlLabels: false,
      secure: ['securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'htmlLabels', 'flowchart', 'themeCSS'],
      themeVariables: {
        fontFamily: 'Arial, sans-serif',
        fontSize: size + 'px',
        primaryColor: '#f1effc',
        primaryTextColor: '#26233c',
        primaryBorderColor: '#8271bb',
        lineColor: '#68627f',
      },
      flowchart: { htmlLabels: false, useMaxWidth: false, curve: 'basis' },
      sequence: { actorFontSize: size, messageFontSize: size, noteFontSize: size },
    });
    const { svg } = await mermaid.render('diagram' + token, source, stage);
    stage.innerHTML = svg;
    const el = stage.querySelector('svg');
    const { width, height } = el.viewBox.baseVal;
    if (!width || !height) throw Error('无法确定图表尺寸。');
    el.style.maxWidth = '';
    el.setAttribute('width', Math.ceil(width));
    el.setAttribute('height', Math.ceil(height));
    el.querySelectorAll('a').forEach((a) => a.replaceWith(...a.childNodes));
    const output = new XMLSerializer().serializeToString(el);
    el.style.width = '95vw';
    el.style.height = '94vh';
    const nodes = [...el.querySelectorAll('g.node')].filter(nodeId);
    send({ revision, svg: output, width, height, flow: !!nodes.length });
    if (selected) selectNode(nodes.find((n) => nodeId(n) === selected));
  } catch (error) {
    stage.replaceChildren();
    send({ revision, error: String(error.message || error).slice(0, 600) });
  }
}

let queue = Promise.resolve();
window.addEventListener('message', (e) => {
  if (e.source !== parent || typeof e.data?.source !== 'string') return;
  queue = queue.then(() => render(e.data));
});
send({ ready: true });
