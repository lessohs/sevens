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
const families = new Map<string, string[]>();
for (const card of cards.values()) {
  const family = families.get(card.category) ?? [];
  family.push(card.name);
  families.set(card.category, family);
}

// Fetch extra temperature matches on first play. Category and link matches
// remain available immediately, even if the optional download fails.
const neighbours = new Map<string, string>();
export function loadMatches(text: string) {
  for (const line of text.trim().split('\n')) {
    const split = line.indexOf('|');
    if (split > 0) neighbours.set(line.slice(0, split), line.slice(split + 1));
  }
}

export function practiceScores(card: Card) {
  const scores = new Map<string, number>();
  const ranked = neighbours.get(card.name);
  ranked
    ?.split('|')
    .forEach((w, i) =>
      scores.set(normalize(w), i < 8 ? 75 - i : i < 55 ? 63 - Math.floor(i / 2) : 28 - Math.floor(i / 7)),
    );
  for (const word of families.get(card.category)!)
    scores.set(normalize(word), Math.max(48, scores.get(normalize(word)) ?? 0));
  for (const word of card.category.toLowerCase().split(/\W+/)) {
    if (word.length > 3) {
      scores.set(normalize(word), 55);
      scores.set(normalize(word.replace(/s$/, '')), 55);
    }
  }
  scores.set(normalize(card.links[0]), 80);
  scores.set(normalize(card.links[1]), 95);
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
  const pattern = [...word].map((letter, i) => (i % 2 === 1 ? letter : '_')).join(' ');
  return {
    answers: card.answers,
    theme: card.theme,
    hints: [
      'My first connection is “' + first + '”.',
      repeats
        ? 'At least one letter in my name appears twice or more.'
        : 'No letter in my name appears twice.',
      sibling ? 'I share a category with “' + sibling + '”.' : 'My name contains the letter ' + word[1] + '.',
      'Look in this category — ' + card.category.toLowerCase() + '.',
      'My second connection is “' + second + '”.',
      'My name has ' + word.length + ' letters.',
      'My last letter is ' + word.at(-1) + '.',
      'My first letter is ' + word[0] + '.',
      'Fill in the gaps — ' + pattern,
      'The definition — ' + card.definition + '.',
    ],
    source: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(name[0].toUpperCase() + name.slice(1)),
    practiceCard: card,
  };
}
