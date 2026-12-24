// Paints posters off the main thread. One poster costs 100 ms or more, which on
// the page itself shows up as dropped frames while the library scrolls.

import { paintPoster, PW, PH } from './posters';
import { setPixelFamily, type G } from './kit';

export interface FontSource { family: string; src: string; unicodeRange: string }
export type PosterRequest = { type: 'font'; css: string; faces: FontSource[] } | { type: 'paint'; id: string; scale: number };
export interface PosterReply { id: string; blob: Blob | null; error?: string }

interface WorkerScope {
  fonts: FontFaceSet;
  onmessage: ((e: MessageEvent<PosterRequest>) => void) | null;
  postMessage(reply: PosterReply): void;
}
const scope = self as unknown as WorkerScope;

let fontReady: Promise<unknown> = Promise.resolve();

async function paint(id: string, scale: number): Promise<Blob> {
  await fontReady;
  const c = new OffscreenCanvas(PW * scale, PH * scale);
  const g = c.getContext('2d');
  if (!g) throw new Error('no 2d context');
  g.scale(scale, scale);
  paintPoster(id, g as unknown as G);
  const webp = await c.convertToBlob({ type: 'image/webp', quality: 0.86 });
  return webp.type === 'image/webp' ? webp : c.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
}

scope.onmessage = ({ data }) => {
  if (data.type === 'font') {
    setPixelFamily(data.css);
    for (const f of data.faces) scope.fonts.add(new FontFace(f.family, f.src, { unicodeRange: f.unicodeRange }));
    // a missing font costs the lettering, never the poster
    fontReady = Promise.race([scope.fonts.load(`20px ${data.css}`), new Promise(r => setTimeout(r, 1500))]).catch(() => undefined);
    return;
  }
  paint(data.id, data.scale).then(
    blob => scope.postMessage({ id: data.id, blob }),
    (e: unknown) => scope.postMessage({ id: data.id, blob: null, error: String(e) }),
  );
};
