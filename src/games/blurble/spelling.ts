import practice from './practice.json';
import rows from './endless.json';
import { puzzles } from './puzzles.ts';
import matches from './heat.json';
import vocabulary from './vocabulary.json';

export function normalize(value: string) {
  return value
    .trim()
    .normalize('NFD')
    .toLowerCase()
    .replace(/^(?:the|an?)\s+/, '')
    .replace(/[^a-z0-9]/g, '');
}

// Use the same candidate set regardless of the secret answer. Don't turn a
// legitimate guess like "dessert" into "desert" or "bear" into "pear".
const protectedWords = new Set(vocabulary.split(' '));
const candidates = new Map<string, string>();
function add(word: string) {
  const key = normalize(word);
  if (key.length >= 3 && !candidates.has(key)) candidates.set(key, word.toLowerCase());
}
for (const row of rows) {
  if (!row.startsWith('#')) {
    const [name, first, second, , ...aliases] = row.split('|');
    [name, first, second, ...aliases].forEach(add);
  }
}
for (const [, terms] of Object.values(practice)) terms.split(' ').forEach(add);
for (const p of puzzles) p.answers.forEach(add);
for (const [, groups] of Object.values(matches)) (groups as string[][]).flat().forEach(add);

// Bounded Damerau-Levenshtein distance including adjacent transpositions.
function distance(a: string, b: string, limit: number) {
  let prior: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    let min = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prior[j - 2] + 1);
      next.push(d);
      min = Math.min(min, d);
    }
    if (min > limit) return min;
    prior = row;
    row = next;
  }
  return row[b.length];
}

export function correct(raw: string, answers: string[]) {
  const guess = raw.trim();
  const key = normalize(guess);
  if (
    key.length < 4 ||
    key.length > 32 ||
    !/^\p{L}[\p{L}\s'-]*$/u.test(guess) ||
    protectedWords.has(key) ||
    candidates.has(key) ||
    answers.some((a) => normalize(a) === key)
  )
    return guess;
  if (key.endsWith('s') && (candidates.has(key.slice(0, -1)) || protectedWords.has(key.slice(0, -1))))
    return guess;
  let best = key.length >= 8 ? 2 : 1;
  let result = guess;
  for (const [word, display] of candidates) {
    if (Math.abs(word.length - key.length) > best) continue;
    const d = distance(key, word, best);
    if (d > best || (d > 1 && word.length < 8)) continue;
    if (d === best && result !== guess) {
      result = '';
      continue;
    }
    best = d;
    result = display;
  }
  return result || guess;
}
