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

const { svgNamespace, parseSvg } = svgSource;

async function previewSvg(source, allowMotion = false) {
  const { result, animation } = parseSvg(source, allowMotion);
  if (animation) return svgAnimation.mount(animation, result);
  const image = new Image();
  image.alt = 'SVG 实时预览';
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(result.svg);
  await image.decode();
  stage.replaceChildren(image);
  send({ revision, ...result });
}

async function render({ source, size, token, selected, format }) {
  svgAnimation.stop();
  revision = token;
  stage.replaceChildren();
  try {
    if (format === 'svg') return await previewSvg(source, true);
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
  if (e.source !== parent || !e.data) return;
  if (e.data.action && e.data.token === revision) return svgAnimation.control(e.data.action, e.data.value);
  if (typeof e.data.source !== 'string') return;
  queue = queue.then(() => render(e.data));
});
send({ ready: true });
