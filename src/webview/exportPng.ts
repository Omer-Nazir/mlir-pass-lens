import { exportedSize } from './exportSvg';
import { pngScale } from './pngScale';

/**
 * The exported SVG drawn onto a canvas, as a PNG's bytes in base64;
 * undefined if the browser can't draw it.
 */
export async function exportPng(
  svgText: string,
  size: { width: number; height: number },
): Promise<string | undefined> {
  const { width, height } = exportedSize(size);
  const scale = pngScale(width, height);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  try {
    await image.decode();
  } catch {
    return undefined;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/png');
  const comma = url.indexOf(',');
  // A canvas too large to draw gives an empty image: `data:,`.
  return url.startsWith('data:image/png') && comma >= 0 ? url.slice(comma + 1) : undefined;
}
