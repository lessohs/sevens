import { normalize } from './spelling.ts';
import { unpack, anchor } from './scores.ts';
import { practiceScores, type Card } from './endless.ts';
import table from './heat.json';

export const levels = [
  {
    name: 'Freezing',
    icon: '❄️',
    lines: ['My magnifying glass just iced over.', 'Brrr. Try a different direction.'],
  },
  { name: 'Cold', icon: '🧊', lines: ['A faint trail. Keep digging.', 'A distant connection, maybe.'] },
  { name: 'Cool', icon: '🌬️', lines: ['Something faint in the distance.', 'There’s a little overlap here.'] },
  { name: 'Mild', icon: '🌤️', lines: ['I can see a connection.', 'Some common ground here.'] },
  { name: 'Warm', icon: '☀️', lines: ['Now we’ve got a lead!', 'Something about that fits.'] },
  { name: 'Hot', icon: '🔥', lines: ['You’re onto something big!', 'That’s a very close connection.'] },
  { name: 'Burning', icon: '🌋', lines: ['So close I can feel it!', 'One tiny leap, detective!'] },
  { name: 'Solved', icon: '🎉', lines: ['Case closed!'] },
];

type Entry = [string, string[][]];
const matches = table as unknown as Record<string, Entry>;
const cache = new Map<string, Map<string, number>>();

function lookup(title: string) {
  const known = cache.get(title);
  if (known) return known;
  const [ranked, groups] = matches[title] ?? ['', []];
  const scores = unpack(ranked);
  groups.forEach((group, i) => group.forEach((word) => anchor(scores, word, [90, 74, 56, 13][i])));
  cache.set(title, scores);
  return scores;
}

export function temperature(puzzle: { answers: string[]; practiceCard?: Card }, guess: string) {
  const key = normalize(guess);
  if (puzzle.answers.some((answer) => normalize(answer) === key)) return 100;
  const scores = puzzle.practiceCard ? practiceScores(puzzle.practiceCard) : lookup(puzzle.answers[0]);
  const match = (word: string) =>
    scores.get(word) ??
    scores.get(word.replace(/ies$/, 'y')) ??
    scores.get(word.replace(/s$/, '')) ??
    scores.get(word.replace(/es$/, ''));
  const exact = match(key);
  if (exact !== undefined) return exact;
  // Fall back to meaningful parts of an unseen phrase. A single shared word
  // shouldn't count as a near miss for an otherwise unrelated phrase.
  const tokens = guess.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const parts = tokens.filter((t) => t.length > 2 && !['the', 'and', 'with', 'for'].includes(t));
  const aliases = puzzle.answers.map(normalize);
  const evidence = parts.map((t) => (aliases.includes(t) ? 94 : (match(t) ?? 0))).sort((a, b) => b - a);
  if (!evidence.length) return 0;
  // Preserve compound ideas, but don't let a list of unrelated guesses score high.
  if (evidence.length === 1) return evidence[0];
  const [best, second] = evidence;
  return Math.min(98, Math.round((best * 0.82 + second * 0.3) * Math.min(1, 3 / evidence.length)));
}

export function reaction(score: number, previous?: number, count = 0) {
  const level = [10, 25, 40, 55, 70, 88, 100].filter((min) => score >= min).length;
  const { name, icon, lines } = levels[level];
  const trend =
    previous === undefined || score === 100
      ? ''
      : score > previous
        ? '↑ Warmer'
        : score < previous
          ? '↓ Colder'
          : 'Same heat';
  return { name, icon, trend, level, line: lines[count % lines.length] };
}
