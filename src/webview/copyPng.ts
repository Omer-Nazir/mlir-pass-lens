/** How long to wait for the page to get the keyboard: the browser refuses a copy without it. */
const FOCUS_TIMEOUT_MS = 2000;
const FOCUS_POLL_MS = 20;

/** Puts the picture on the clipboard as a PNG; throws if the browser refuses. */
export async function copyPng(canvas: HTMLCanvasElement): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('the graph is too large for an image.');
  // The menu the copy was chosen from had the keyboard; it comes back a moment later.
  const deadline = Date.now() + FOCUS_TIMEOUT_MS;
  while (!document.hasFocus() && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, FOCUS_POLL_MS));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}
