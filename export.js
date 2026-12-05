// Figure downloads for the tract-profile viewer: the brain view beside the profile plot,
// on white. PNG: the brain rendered at `scale` x its on-screen size next to the plot
// rasterised at the same scale. SVG: the plot stays vector, the brain is an embedded PNG.

const SVG_NS = 'http://www.w3.org/2000/svg';
const GAP = 16;   // CSS px between the brain and the plot

const plotSize = svgMarkup => {
  const open = svgMarkup.match(/<svg\b[^>]*>/)?.[0] ?? '';
  const attr = name => Number(open.match(new RegExp(`\\s${name}="([\\d.]+)"`))?.[1]) || 0;
  return { width: attr('width'), height: attr('height') };
};

// Outer SVG: brain image on the left, plot markup nested on the right, both centred vertically.
export function composeSvg({ brainDataUrl, brainWidth, brainHeight, svgMarkup, gap = 0 }) {
  const plot = plotSize(svgMarkup);
  const width = brainWidth + gap + plot.width, height = Math.max(brainHeight, plot.height);
  const brainY = (height - brainHeight) / 2, plotX = brainWidth + gap, plotY = (height - plot.height) / 2;
  const nested = svgMarkup.replace(/^\s*(<\?xml[^>]*>\s*)?<svg\b/, `<svg x="${plotX}" y="${plotY}"`);
  return [
    `<svg xmlns="${SVG_NS}" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    `<image x="0" y="${brainY}" width="${brainWidth}" height="${brainHeight}" preserveAspectRatio="xMidYMid meet" href="${brainDataUrl}" xlink:href="${brainDataUrl}"/>`,
    nested,
    '</svg>',
  ].join('\n');
}

// The brain view as a canvas, rendered at `scale` device pixels per CSS pixel through
// NiiVue's devicePixelRatio, then put back at screen resolution. Returns its CSS size too.
function captureBrain(nv, scale) {
  const canvas = nv.canvas ?? document.getElementById('gl1');
  const previous = nv.devicePixelRatio;
  let image = null, dpr = scale;
  try {
    nv.devicePixelRatio = scale;
    nv.resize();
    image = nv.getCanvasImage();
  } catch (error) {
    console.error('High-resolution capture failed:', error);
  } finally {
    nv.devicePixelRatio = previous;
    nv.resize();
  }
  if (!image) { dpr = nv.effectiveDevicePixelRatio || 1; image = nv.getCanvasImage(); }
  const out = document.createElement('canvas');
  if (image) {
    out.width = image.width; out.height = image.height;
    out.getContext('2d').putImageData(image, 0, 0);
  } else {
    // Last resort: whatever the WebGL canvas holds (may be blank without preserveDrawingBuffer).
    out.width = canvas.width; out.height = canvas.height;
    out.getContext('2d').drawImage(canvas, 0, 0);
  }
  return { canvas: out, width: Math.round(out.width / dpr), height: Math.round(out.height / dpr) };
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not rasterise the plot'));
    img.src = url;
  });
}

function save(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function exportFigure({ nv, svgMarkup, format, scale = 3, filename }) {
  const brain = captureBrain(nv, scale);
  if (format === 'svg') {
    const svg = composeSvg({ brainDataUrl: brain.canvas.toDataURL('image/png'), brainWidth: brain.width, brainHeight: brain.height, svgMarkup, gap: GAP });
    save(new Blob([svg], { type: 'image/svg+xml' }), filename);
    return;
  }
  const plot = plotSize(svgMarkup);
  const width = brain.width + GAP + plot.width, height = Math.max(brain.height, plot.height);
  const out = document.createElement('canvas');
  out.width = Math.round(width * scale); out.height = Math.round(height * scale);
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(brain.canvas, 0, (height - brain.height) / 2 * scale, brain.width * scale, brain.height * scale);
  const plotUrl = URL.createObjectURL(new Blob([svgMarkup], { type: 'image/svg+xml' }));
  try {
    const img = await loadImage(plotUrl);
    ctx.drawImage(img, (brain.width + GAP) * scale, (height - plot.height) / 2 * scale, plot.width * scale, plot.height * scale);
  } finally {
    URL.revokeObjectURL(plotUrl);
  }
  const blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'));
  save(blob, filename);
}
