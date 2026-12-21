import { normalize } from './spelling.ts';

// Each bucket is a similarity score followed by the words with that score.
// Keep the strongest spelling variant. Human associations take precedence.
export function unpack(ranked: string) {
  const result = new Map<string, number>();
  for (const bucket of ranked.split('|')) {
    const [score, list] = bucket.split(':');
    if (!list) continue;
    for (const word of list.split(',')) {
      const key = normalize(word);
      if (!result.has(key)) result.set(key, Number(score));
    }
  }
  return result;
}

export function anchor(scores: Map<string, number>, word: string, base: number) {
  const key = normalize(word);
  const evidence = scores.get(key) ?? 0;
  scores.set(key, Math.min(99, base + Math.round(evidence / 10)));
}
