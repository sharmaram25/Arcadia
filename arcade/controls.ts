// The catalog lists controls as keyboard/mouse keys. This translates them for
// a player holding a gamepad, so the prompts always match their hands.
import type { GameMeta } from './catalog';

export type Device = 'keys' | 'pad';

const PAD: Record<string, string> = {
  Arrows: 'D-pad', '←→': '◀ ▶', '↑': '▲', '↓': '▼', '↑↓': '▲ ▼',
  Space: 'A', X: 'B', C: 'B', Shift: 'B', 'Arrows+Space': 'D-pad + A',
};

/** [input, action] rows for a device. Empty means the cabinet can't be played with it. */
export function controlsFor(meta: Pick<GameMeta, 'keys'>, device: Device): [string, string][] {
  if (device === 'keys') return meta.keys;
  return meta.keys.flatMap(([keys, action]): [string, string][] => {
    const names = [...new Set(keys.split(' / ').map(k => PAD[k]).filter(Boolean))];
    return names.length ? [[names.join(' / '), action === 'Keyboard' ? 'Play' : action]] : [];
  });
}
