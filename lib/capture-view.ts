/**
 * Copies the tree or mindmap as it stands on the page, for an image or a PDF.
 * The copy uses the elements and the CSS of the page itself, so a change to the
 * design reaches the exported files without a second drawing to maintain.
 */

export type Capture = {
  width: number;
  height: number;
  css: string;
  body: HTMLElement;
  /** The pattern behind the view: CSS for one tile, and the side of that tile. */
  ground: { css: string; tile: number };
};

const PADDING = 48;
/** Pictures are stored at this multiple of the size they are shown at. */
const IMAGE_DENSITY = 3;

// Browsers give up, often silently, above these canvas sizes.
const MAX_SIDE = 16_000;
const MAX_AREA = 100_000_000;

export function imageScale(width: number, height: number) {
  const scale = Math.min(2, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)));
  // Quarter steps keep the background tiles on whole pixels. Equal tiles
  // compress to almost nothing; uneven ones made a file of 119 MB.
  return scale >= 0.25 ? Math.floor(scale * 4) / 4 : scale;
}

function readDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function fetchDataUrl(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return readDataUrl(await response.blob());
}

async function smallPicture(url: string, size: number) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  const scale = Math.min(1, size / Math.min(image.naturalWidth, image.naturalHeight));
  if (scale === 1) return fetchDataUrl(url);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext('2d');
  if (!context) return fetchDataUrl(url);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

/** Puts the pictures inside the copy: an SVG image may not load anything. */
async function embedPictures(source: Element, copy: Element, zoom: number) {
  const originals = [...source.querySelectorAll('img')];
  const copies = [...copy.querySelectorAll('img')];
  const largest = new Map<string, number>();
  for (const image of originals) {
    const url = image.currentSrc || image.src;
    const box = image.getBoundingClientRect();
    const size = (Math.max(box.width, box.height) / zoom) * IMAGE_DENSITY;
    largest.set(url, Math.max(largest.get(url) || 1, size));
  }
  const data = new Map(
    await Promise.all(
      [...largest].map(async ([url, size]) => [url, await smallPicture(url, size)] as const),
    ),
  );
  originals.forEach((image, index) => {
    const target = copies[index];
    target.removeAttribute('srcset');
    target.removeAttribute('loading');
    target.src = data.get(image.currentSrc || image.src)!;
  });
}

const unquote = (value: string) => value.trim().replace(/^["']|["']$/g, '');

function usedFonts(source: Element) {
  const used = new Set<string>();
  for (const element of source.querySelectorAll('*')) {
    used.add(unquote(getComputedStyle(element).fontFamily.split(',')[0]));
  }
  return used;
}

/**
 * The rules that apply to the copy. Screen-size conditions are settled here,
 * because inside the exported file they would be asked of the file's size.
 */
function matchingRules(sheets: Iterable<CSSStyleSheet>, shell: Element, fonts: Set<string>) {
  const applies = (selector: string) => {
    // querySelector never finds a pseudo-element, so look for its owner.
    const owner = selector.replace(/::[\w-]+(?:\([^)]*\))?/g, '').replace(/(^|[\s,>+~])(?=,|$)/g, '$1*');
    try {
      return shell.matches(owner) || Boolean(shell.querySelector(owner));
    } catch {
      return true;
    }
  };
  const collect = (rules: CSSRuleList, base: string): string =>
    [...rules]
      .map((rule) => {
        const absolute = (text: string) =>
          text.replace(/url\((["']?)(?!data:|#)([^"')]+)\1\)/g, (_, __, url: string) =>
            `url("${new URL(url, base).href}")`,
          );
        if (rule instanceof CSSMediaRule) {
          return window.matchMedia(rule.conditionText).matches ? collect(rule.cssRules, base) : '';
        }
        if (rule instanceof CSSSupportsRule) {
          return CSS.supports(rule.conditionText) ? collect(rule.cssRules, base) : '';
        }
        if (rule instanceof CSSStyleRule) {
          return rule.selectorText.includes(':root') || applies(rule.selectorText)
            ? absolute(rule.cssText)
            : '';
        }
        if (rule instanceof CSSFontFaceRule) {
          // Every weight: a style of 650 picks the nearest file, not its own.
          return fonts.has(unquote(rule.style.getPropertyValue('font-family')))
            ? absolute(rule.cssText)
            : '';
        }
        if (rule instanceof CSSKeyframesRule) return '';
        if ('cssRules' in rule && 'name' in rule) {
          return `@layer ${String(rule.name)}{${collect(rule.cssRules as CSSRuleList, base)}}`;
        }
        return rule.cssText;
      })
      .join('\n');
  return [...sheets]
    .map((sheet) => collect(sheet.cssRules, sheet.href || document.baseURI))
    .join('\n');
}

async function embedUrls(css: string) {
  const urls = new Set([...css.matchAll(/url\("(https?:[^"]+|blob:[^"]+)"\)/g)].map((match) => match[1]));
  const data = new Map(
    await Promise.all([...urls].map(async (url) => [url, await fetchDataUrl(url)] as const)),
  );
  return css.replace(/url\("((?:https?|blob):[^"]+)"\)/g, (_, url: string) => `url("${data.get(url)}")`);
}

/** `canvas` is the element that holds either the tree or the mindmap. */
export async function captureView(canvas: HTMLElement): Promise<Capture> {
  const tree = canvas.querySelector<HTMLElement>('.react-flow__viewport');
  const source = tree || canvas.querySelector<HTMLElement>('.mindmap-tree');
  if (!source) throw new Error('Nothing to export');
  await document.fonts.ready;

  const origin = source.getBoundingClientRect();
  const zoom = tree ? new DOMMatrix(getComputedStyle(tree).transform).a : 1;
  const boxes = [...source.querySelectorAll(tree ? '.react-flow__node' : '.mindmap-row')].map((node) =>
    node.getBoundingClientRect(),
  );
  if (!boxes.length) throw new Error('Nothing to export');
  const left = (Math.min(...boxes.map((box) => box.left)) - origin.left) / zoom;
  const top = (Math.min(...boxes.map((box) => box.top)) - origin.top) / zoom;
  const right = (Math.max(...boxes.map((box) => box.right)) - origin.left) / zoom;
  const bottom = (Math.max(...boxes.map((box) => box.bottom)) - origin.top) / zoom;
  const width = Math.ceil(right - left + PADDING * 2);
  const height = Math.ceil(bottom - top + PADDING * 2);

  const copy = source.cloneNode(true) as HTMLElement;
  await embedPictures(source, copy, zoom);
  copy.style.position = 'absolute';
  copy.style.left = '0';
  copy.style.top = '0';
  copy.style.margin = '0';
  copy.style.setProperty('--tree-zoom', '1');
  copy.style.transformOrigin = '0 0';
  copy.style.transform = `translate(${PADDING - left}px, ${PADDING - top}px)`;
  if (!tree) {
    copy.style.width = `${source.offsetWidth}px`;
    copy.style.minWidth = '0';
    copy.style.boxSizing = 'border-box';
  }

  // Empty copies of the parents keep every selector and inherited value true
  // without taking part in the layout.
  let shell = copy;
  for (let parent = source.parentElement; parent; parent = parent.parentElement) {
    const outer = document.createElement(parent.tagName);
    for (const { name, value } of parent.attributes) {
      if (/^(?:class|id|style|lang|dir|data-.*)$/.test(name)) outer.setAttribute(name, value);
    }
    outer.style.setProperty('display', 'contents', 'important');
    outer.appendChild(shell);
    shell = outer;
  }
  const page = document.createElement('div');
  page.style.cssText = `position:relative;overflow:hidden;width:${width}px;height:${height}px;`;
  const look = getComputedStyle(canvas);
  const tile = Math.round(parseFloat(look.backgroundSize.split(',').at(-1)!)) || 600;
  const ground = {
    css: `background-color:${look.backgroundColor};background-image:${await embedUrls(look.backgroundImage)};background-size:${look.backgroundSize};background-repeat:${look.backgroundRepeat}`,
    tile,
  };
  const grid = canvas.querySelector('.react-flow__background');
  const dot = grid?.querySelector('circle');
  if (tree && grid && dot) {
    const dots = document.createElement('div');
    dots.style.cssText = `position:absolute;inset:0;opacity:${getComputedStyle(grid).opacity};background:radial-gradient(circle, ${getComputedStyle(dot).fill} 0.4px, transparent 0.8px) 0 0/28px 28px`;
    page.appendChild(dots);
  }
  page.appendChild(shell);

  const rules = matchingRules(document.styleSheets, shell, usedFonts(source));
  const css = `${await embedUrls(rules)}\n*,*::before,*::after{animation:none!important;transition:none!important}`;
  return { width, height, css, body: page, ground };
}

async function rasterize(element: HTMLElement, width: number, height: number, scale: number) {
  const markup = new XMLSerializer().serializeToString(element);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width * scale)}" height="${Math.round(height * scale)}" viewBox="0 0 ${width} ${height}"><foreignObject width="${width}" height="${height}">${markup}</foreignObject></svg>`;
  const image = new Image();
  // A blob: address would make the canvas refuse to hand the picture back.
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  return image;
}

function blankCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  return { canvas, context };
}

/**
 * Rounds the faint pattern to steps of 6 of 255, which the eye cannot tell
 * apart but which makes the file several times smaller.
 */
function flatten(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D) {
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const base = [...pixels.data.slice(0, 4)];
  pixels.data.forEach((value, index) => {
    const start = base[index % 4];
    pixels.data[index] = start + Math.round((value - start) / 6) * 6;
  });
  context.putImageData(pixels, 0, 0);
}

export async function captureToPng({ width, height, css, body, ground }: Capture) {
  const scale = imageScale(width, height);
  const { canvas, context } = blankCanvas(width * scale, height * scale);

  const square = document.createElement('div');
  square.style.cssText = `width:${ground.tile}px;height:${ground.tile}px;${ground.css}`;
  const tile = blankCanvas(ground.tile * scale, ground.tile * scale);
  tile.context.drawImage(await rasterize(square, ground.tile, ground.tile, scale), 0, 0);
  flatten(tile.canvas, tile.context);
  context.fillStyle = context.createPattern(tile.canvas, 'repeat')!;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const style = document.createElement('style');
  style.textContent = css;
  const holder = document.createElement('div');
  holder.appendChild(style);
  holder.appendChild(body.cloneNode(true));
  context.drawImage(await rasterize(holder, width, height, scale), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Image too large');
  return blob;
}

/** PDF readers stop at 5080 mm a side. */
const MAX_PAGE_MM = 3000;

export async function printCapture({ width, height, css, body, ground }: Capture) {
  const zoom = Math.min(1, MAX_PAGE_MM / ((Math.max(width, height) * 25.4) / 96));
  const mm = (pixels: number) => Math.ceil((pixels * zoom * 25.4) / 96) + 1;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;border:0;visibility:hidden`;
  frame.srcdoc = '<!doctype html><title>Cây gia phả</title>';
  await new Promise((resolve) => {
    frame.addEventListener('load', resolve, { once: true });
    document.body.appendChild(frame);
  });
  const target = frame.contentWindow!;
  const page = frame.contentDocument!;
  const style = page.createElement('style');
  style.textContent = `${css}
@page{size:${mm(width)}mm ${mm(height)}mm;margin:0}
html,body{margin:0!important;padding:0!important;min-height:0!important;height:auto!important;background:none!important}
/* Some PDF readers draw soft shadows as grey boxes. */
*,*::before,*::after{box-shadow:none!important;filter:none!important;text-shadow:none!important}
*{print-color-adjust:exact!important;-webkit-print-color-adjust:exact!important}`;
  page.head.appendChild(style);
  const content = page.importNode(body, true);
  content.style.cssText += ground.css;
  content.style.setProperty('zoom', String(zoom));
  page.body.appendChild(content);
  await page.fonts.ready;
  await Promise.all([...page.images].map((image) => image.decode().catch(() => undefined)));
  target.addEventListener('afterprint', () => frame.remove());
  target.focus();
  target.print();
}
