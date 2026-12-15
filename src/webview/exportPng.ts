import { exportedSize } from './exportSvg';
import { pngScale } from './pngScale';

/** The exported SVG drawn onto a canvas; throws if the browser can't draw it. */
export async function drawPng(
  svgText: string,
  size: { width: number; height: number },
): Promise<HTMLCanvasElement> {
  const { width, height } = exportedSize(size);
  const scale = pngScale(width, height);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas to draw on.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The picture as a PNG's bytes in base64. */
export function pngBase64(canvas: HTMLCanvasElement): string {
  const url = canvas.toDataURL('image/png');
  const comma = url.indexOf(',');
  // A canvas too large to draw gives an empty image: `data:,`.
  if (!url.startsWith('data:image/png') || comma < 0)
    throw new Error('the graph is too large for an image.');
  return url.slice(comma + 1);
}
