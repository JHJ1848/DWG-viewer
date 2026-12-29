import {drawingView} from './projection';

const paint = [
  'color', 'display', 'visibility', 'opacity', 'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap',
  'stroke-linejoin', 'font-family', 'font-size', 'font-weight', 'text-anchor',
  'dominant-baseline', 'paint-order', 'vector-effect',
];

/** Preserve the live SVG as vectors. Only the local drawing layer is copied, never app chrome. */
function printOverlay(original: SVGSVGElement, rect: DOMRect, sheet: HTMLElement) {
  const box = original.getBoundingClientRect();
  if (!box.width || !box.height || getComputedStyle(original).visibility === 'hidden') return;
  const svg = original.cloneNode(true) as SVGSVGElement;
  const sources = original.querySelectorAll<SVGElement>('*');
  const copies = svg.querySelectorAll<SVGElement>('*');
  for (const node of [svg, ...copies]) {
    for (const attribute of Array.from(node.attributes)) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith('on') || name.endsWith('href') ||
          /url\(\s*["']?(?!#)[^"')]+\)/i.test(attribute.value)) node.removeAttribute(attribute.name);
    }
  }
  copies.forEach((copy, i) => {
    if (copy.closest('[data-no-print],foreignObject,script,image,style,use,a,animate,animateTransform,set')) {
      copy.remove();
      return;
    }
    const computed = getComputedStyle(sources[i]);
    for (const key of paint) {
      const value = computed.getPropertyValue(key);
      if (!value || value.includes('url(') && !/^url\(["']?#[\w:-]+["']?\)$/.test(value)) continue;
      copy.style.setProperty(key, value);
    }
  });
  if (!svg.hasAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  svg.style.cssText = `position:absolute;left:${100*(box.left-rect.left)/rect.width}%;
    top:${100*(box.top-rect.top)/rect.height}%;width:${100*box.width/rect.width}%;height:${100*box.height/rect.height}%;`;
  sheet.appendChild(svg);
}

/** Print the visible drawing without capturing controls, credentials or any other window. */
export async function printView(guard?: () => void): Promise<void> {
  const viewport = document.querySelector<HTMLElement>('[data-testid="mlightcad-viewport"]');
  const view = drawingView();
  const canvas = view.renderer.domElement;
  if (!viewport?.contains(canvas) || !canvas.width || !canvas.height) throw new Error('NO_VISIBLE_VIEWPORT');
  const layout = view.activeLayoutView;
  if (!await view.waitUntilIdle(15000)) throw new Error('DOCUMENT_BUSY');
  guard?.();
  if (!viewport.isConnected || drawingView() !== view || view.activeLayoutView !== layout) {
    throw new Error('DOCUMENT_CHANGED');
  }
  const rect = viewport.getBoundingClientRect(), box = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height || !box.width || !box.height) throw new Error('NO_VISIBLE_VIEWPORT');
  const frame = document.createElement('iframe');
  frame.title = 'CAD';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-200vw;top:0;width:100vw;height:100vh;border:none;pointer-events:none';
  document.body.appendChild(frame);
  const cleanup = () => frame.remove();
  try {
    const target = frame.contentDocument, win = frame.contentWindow;
    if (!target || !win) throw new Error('PRINT_UNAVAILABLE');
    const page = target.createElement('style');
    page.textContent = `
      @page {size:${rect.width >= rect.height ? 'landscape' : 'portrait'};margin:8mm}
      html,body {margin:0;width:100%;height:100%;overflow:hidden;print-color-adjust:exact}
      body {display:grid;place-items:center;background:white}
      main {position:relative;width:min(100vw,${100*rect.width/rect.height}vh);aspect-ratio:${rect.width}/${rect.height};
            overflow:hidden;background:#000}
    `;
    target.head.appendChild(page);
    const sheet = target.createElement('main');
    target.body.appendChild(sheet);
    const image = target.createElement('canvas');
    image.width = canvas.width;
    image.height = canvas.height;
    image.style.cssText = `position:absolute;left:${100*(box.left-rect.left)/rect.width}%;
      top:${100*(box.top-rect.top)/rect.height}%;width:${100*box.width/rect.width}%;height:${100*box.height/rect.height}%`;
    const context = image.getContext('2d');
    if (!context || view.renderer.internalRenderer.getContext().isContextLost()) throw new Error('PRINT_UNAVAILABLE');
    try {
      // WebGL drawing buffers are commonly discarded between paints. Copy synchronously after render.
      view.renderer.clear();
      if (layout.viewportCount) layout.render(view.cadScene);
      else layout.renderObject(view.internalScene);
      context.drawImage(canvas, 0, 0);
    } finally {
      view.isDirty = true;
    }
    sheet.appendChild(image);
    document.querySelectorAll<SVGSVGElement>('svg[data-cad-overlay]:not([data-no-print])')
      .forEach(svg => printOverlay(svg, rect, sheet));
    await target.fonts.ready;
    guard?.();
    if (!viewport.isConnected || drawingView() !== view || view.activeLayoutView !== layout) {
      throw new Error('DOCUMENT_CHANGED');
    }
    win.addEventListener('afterprint', cleanup, {once:true});
    win.print();
    // Some hosts omit afterprint on cancellation.
    if (frame.isConnected) window.setTimeout(cleanup, 60_000);
  } catch (error) {
    cleanup();
    throw error;
  }
}
