import { normalize } from './game.ts';
import { practiceScores, type Card } from './endless.ts';
import table from './heat.json';

const levels = [
  {
    name: 'Freezing',
    icon: '❄️',
    lines: ['My magnifying glass just iced over.', 'Brrr. Try a different direction.'],
  },
  { name: 'Cold', icon: '🧊', lines: ['A faint trail. Keep digging.', 'A distant connection, maybe.'] },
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
  const scores = new Map<string, number>();
  const entry = matches[title];
  if (entry) {
    const [ranked, groups] = entry;
    // Most of the vocabulary is unrelated. Only the nearest neighbours are shipped.
    ranked.split('|').forEach((word, i) => {
      const key = normalize(word);
      if (!scores.has(key))
        scores.set(
          key,
          i < 12 ? 76 - i : i < 200 ? 63 - Math.floor((i - 12) / 6) : 31 - Math.floor((i - 200) / 30),
        );
    });
    groups.forEach((group, i) => group.forEach((word) => scores.set(normalize(word), [95, 80, 50, 20][i])));
  }
  cache.set(title, scores);
  return scores;
}

export function temperature(puzzle: { answers: string[]; practiceCard?: Card }, guess: string) {
  const key = normalize(guess);
  if (puzzle.answers.some((answer) => normalize(answer) === key)) return 100;
  const scores = puzzle.practiceCard ? practiceScores(puzzle.practiceCard) : lookup(puzzle.answers[0]);
  const match = (word: string) =>
    scores.get(word) ?? scores.get(word.replace(/ies$/, 'y')) ?? scores.get(word.replace(/s$/, ''));
  const exact = match(key);
  if (exact !== undefined) return exact;
  // Fall back to meaningful parts of an unseen phrase. A single shared word
  // shouldn't count as a near miss for an otherwise unrelated phrase.
  const tokens = guess.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const parts = tokens.filter((t) => t.length > 2 && !['the', 'and', 'with', 'for'].includes(t));
  const aliases = puzzle.answers.map(normalize);
  const best = Math.max(0, ...parts.map((t) => (aliases.includes(t) ? 88 : (match(t) ?? 0))));
  return Math.round(best * 0.72);
}

export function reaction(score: number, previous?: number, count = 0) {
  const level = score === 100 ? 5 : score >= 90 ? 4 : score >= 65 ? 3 : score >= 32 ? 2 : score > 0 ? 1 : 0;
  const { name, icon, lines } = levels[level];
  const trend =
    previous === undefined || level === 5
      ? ''
      : score > previous
        ? '↑ Warmer'
        : score < previous
          ? '↓ Colder'
          : 'Same heat';
  return { name, icon, trend, level, line: lines[count % lines.length] };
}
