import { anchor, unpack } from './scores.ts';
import practice from './practice.json';
import table from './heat.json';
import rows from './endless.json';
import { puzzles } from './puzzles.ts';
import { fresh, normalize, restore, type Round } from './game.ts';

// The two links and themes are hand-picked. Definitions include adapted WordNet 3.0
// glosses (see wordnet-LICENSE.txt). Store titles rather than indices in saves.
export type Card = {
  name: string;
  answers: string[];
  theme: string;
  category: string;
  links: string[];
  definition: string;
};
const variants: Record<string, string> = {
  mouse: 'mice',
  goose: 'geese',
  tooth: 'teeth',
  foot: 'feet',
  wolf: 'wolves',
  leaf: 'leaves',
  knife: 'knives',
  shelf: 'shelves',
  calf: 'calves',
  sheep: 'sheep',
  deer: 'deer',
  moose: 'moose',
  fish: 'fish',
  ox: 'oxen',
};
function plural(name: string) {
  if (variants[name]) return variants[name];
  if (/[^aeiou]y$/.test(name)) return name.slice(0, -1) + 'ies';
  return name + (/(s|ch|sh|x|z|potato|tomato)$/.test(name) ? 'es' : 's');
}

function catalogue() {
  const reserved = new Set(puzzles.flatMap((p) => p.answers.map(normalize)));
  const cards = new Map<string, Card>();
  let category = '',
    theme = '';
  for (const line of rows) {
    if (line.startsWith('# ')) {
      [category, theme] = line.slice(2).split('|');
      continue;
    }
    const [name, first, second, definition, ...aliases] = line.split('|');
    const answers = [name, ...aliases];
    if (!name.endsWith('s')) answers.push(plural(name));
    else if (
      [
        'jeans',
        'pants',
        'shorts',
        'sunglasses',
        'headphones',
        'oats',
        'lyrics',
        'pajamas',
        'nachos',
      ].includes(name)
    )
      answers.push(name.slice(0, -1));
    if (answers.some((a) => reserved.has(normalize(a)))) continue;
    cards.set(name, { name, answers, theme, category, links: [first, second], definition });
  }
  return cards;
}
export const cards = catalogue();
// Each row contains a first fact, specific associations (strongest first)
// and broader connections. Keep this separate from accepted answers.
const clues: Record<string, string[]> = practice;
const reverse = new Map<string, Set<string>>();
const topics = new Map<string, Set<string>>();
function index(index: Map<string, Set<string>>, name: string, words: string[]) {
  for (const word of words) {
    const key = normalize(word);
    const terms = index.get(key) ?? new Set<string>();
    terms.add(normalize(name));
    index.set(key, terms);
  }
}

// Include even words that are currently reserved for Daily.
for (const [name, [, terms, broad]] of Object.entries(clues)) {
  index(reverse, name, terms.split(' '));
  index(topics, name, broad.split(' '));
}
for (const [title, [, groups]] of Object.entries(table)) {
  const [closest, near, related] = groups as string[][];
  index(reverse, title, [...closest, ...near]);
  index(topics, title, related);
}
const families = new Map<string, string[]>();
for (const card of cards.values()) {
  index(reverse, card.name, card.links);
  const family = families.get(card.category) ?? [];
  family.push(card.name);
  families.set(card.category, family);
}

// Fetch extra temperature matches on first play. Category and link matches
// remain available immediately, even if the optional download fails.
const neighbours = new Map<string, string>();
export function loadMatches(text: string) {
  cached = undefined;
  for (const line of text.trim().split('\n')) {
    const split = line.indexOf('|');
    if (split > 0) neighbours.set(line.slice(0, split), line.slice(split + 1));
  }
}

// Keep only the active round. Opening the history scores every guess again.
let cached: { card: Card; scores: Map<string, number> } | undefined;
export function practiceScores(card: Card) {
  if (cached?.card === card) return cached.scores;
  const scores = unpack(neighbours.get(card.name) ?? '');
  for (const word of families.get(card.category)!) {
    const k = normalize(word);
    const evidence = scores.get(k) ?? 0;
    scores.set(k, Math.max(evidence, 40 + Math.round(evidence * 0.6)));
  }
  const [, specific, broad] = clues[card.name];
  function related(word: string, base: number) {
    const key = normalize(word);
    const raw = scores.get(key) ?? 0;
    scores.set(key, Math.max(raw, base + Math.round(raw * 0.12)));
  }

  // Related topics provide weak evidence across categories, e.g. a cow
  // and an elephant are both mammals, even if one belongs in farm animals.
  const shared = new Map<string, number>();
  for (const word of broad.split(' ')) {
    related(word, 40);
    for (const other of topics.get(word) ?? []) shared.set(other, (shared.get(other) ?? 0) + 1);
  }
  for (const [other, count] of shared) related(other, Math.min(38, 10 + 8 * count));
  for (const word of card.category.toLowerCase().split(/\W+/)) {
    if (word.length > 3) {
      related(word, 55);
      related(word.replace(/s$/, ''), 55);
    }
  }
  for (const word of reverse.get(normalize(card.name)) ?? []) related(word, 57);
  specific.split(' ').forEach((word, i) => related(word, [80, 70, 60][Math.min(i, 2)]));
  anchor(scores, card.links[0], 74);
  anchor(scores, card.links[1], 90);
  cached = { card, scores };
  return scores;
}

export type Session = { remaining: string[]; current: string; round: Round; number: number; solved: number };
export function draw(old?: Session): Session {
  let remaining = old?.remaining.slice() ?? [];
  if (!remaining.length) {
    remaining = Array.from(cards.keys());
    for (let i = remaining.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
    }
    if (remaining.at(-1) === old?.current) remaining.reverse();
  }
  return {
    current: remaining.pop()!,
    remaining,
    round: fresh(),
    number: (old?.number ?? 0) + 1,
    solved: (old?.solved ?? 0) + (old?.round.won ? 1 : 0),
  };
}

export function resume(raw: string | null) {
  if (!raw) return draw();
  try {
    const session = JSON.parse(raw);
    const round = restore(session.round);
    if (
      !round ||
      !Array.isArray(session.remaining) ||
      !Number.isSafeInteger(session.number) ||
      !Number.isSafeInteger(session.solved)
    )
      return draw();
    const remaining = Array.from(
      new Set<string>(
        session.remaining.filter((word: string) => cards.has(word) && word !== session.current),
      ),
    );
    const state: Session = {
      round,
      remaining,
      current: session.current,
      number: session.number,
      solved: session.solved,
    };
    return cards.has(session.current) ? state : draw(state);
  } catch {
    return draw();
  }
}

export function endlessPuzzle(name: string) {
  const card = cards.get(name)!;
  const word = name.toUpperCase();
  const family = families.get(card.category)!;
  const related = family.filter(
    (other) =>
      !card.answers.includes(other) &&
      !other.toLowerCase().includes(name.toLowerCase()) &&
      !card.links.includes(other),
  );
  const sibling = related[word.charCodeAt(0) % related.length];
  const repeats = new Set(word).size !== word.length;
  const [first, second] = card.links;
  const [opener, terms] = clues[name];
  const additional = terms
    .split(' ')
    .reverse()
    .find(
      (term) =>
        ![...card.answers, first, second, sibling].some(
          (other) => other && normalize(other) === normalize(term),
        ),
    );
  const pattern = [...word].map((letter, i) => (i % 2 === 1 ? letter : '_')).join(' ');
  return {
    answers: card.answers,
    theme: card.theme,
    hints: [
      opener,
      repeats
        ? 'At least one letter in my name appears twice or more.'
        : 'No letter in my name appears twice.',
      sibling ? 'I share a category with “' + sibling + '”.' : 'My name contains the letter ' + word[1] + '.',
      'Count just A, E, I, O and U in my name and you’ll find ' + (word.match(/[AEIOU]/g)?.length ?? 0) + '.',
      'Look in this category — ' + card.category.toLowerCase() + '.',
      additional ? 'Think of “' + additional + '”.' : 'My last letter is ' + word.at(-1) + '.',
      'My name has ' + word.length + ' letters.',
      'I’m connected to “' + first + '”.',
      'Think “' + second + '”. Fill in the gaps — ' + pattern,
      'The definition — ' + card.definition + '.',
    ],
    source: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(name[0].toUpperCase() + name.slice(1)),
    practiceCard: card,
  };
}
