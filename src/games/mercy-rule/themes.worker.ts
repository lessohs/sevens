// Makes the fighters' music somewhere it can't make the picture stutter.
import type { FighterId } from './roster.ts';
import { loopLength, theme } from './themes.ts';

self.onmessage = (e: MessageEvent<{ id: FighterId; sr: number }>) => {
  const out = new Float32Array(loopLength(e.data.sr));
  for (const job of theme(e.data.id, e.data.sr, out)) job();
  (self as unknown as Worker).postMessage({ id: e.data.id, out }, [out.buffer]);
};
