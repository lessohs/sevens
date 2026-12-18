import { puzzles } from './puzzles.ts';

export type Round = { guesses: string[]; hints: number; won: boolean; revealed: boolean };
export const fresh = (): Round => ({ guesses: [], hints: 1, won: false, revealed: false });
export const finished = (round: Round) => round.won || round.revealed;
export const points = (round: Round) => (round.won ? (11 - round.hints) * 10 : 0);

// Preserve streaks, scores and active hints from the original one-guess-per-hint game.
export function restore(value: unknown): Round | undefined {
  if (!value || typeof value !== 'object') return;
  const r = value as Partial<Round> & { turns?: unknown };
  const list = r.guesses ?? r.turns;
  if (typeof r.won !== 'boolean' || !Array.isArray(list) || !list.every((g) => typeof g === 'string')) return;
  if (r.guesses === undefined) {
    if (list.length > 10) return;
    return {
      guesses: list.filter(Boolean),
      hints: Math.min(10, Math.max(1, list.length + (r.won ? 0 : 1))),
      won: r.won,
      revealed: !r.won && list.length === 10,
    };
  }
  if (
    typeof r.revealed !== 'boolean' ||
    typeof r.hints !== 'number' ||
    !Number.isInteger(r.hints) ||
    r.hints < 1 ||
    r.hints > 10
  )
    return;
  return { guesses: list, hints: r.hints, won: r.won, revealed: r.revealed };
}
export const dayNumber = (date: Date) =>
  1 + (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(2026, 11, 18)) / 86400000;
export const puzzleFor = (day: number) =>
  puzzles[(((day - 1) % puzzles.length) + puzzles.length) % puzzles.length];

export function normalize(value: string) {
  return value
    .trim()
    .normalize('NFD')
    .toLowerCase()
    .replace(/^(?:the|an?)\s+/, '')
    .replace(/[^a-z0-9]/g, '');
}

// Only explicit hint requests (null) spend points.
export function play(
  round: Round,
  day: number | { answers: string[] },
  guess: string | null,
): Round | string {
  if (finished(round)) return 'This puzzle is finished.';
  if (guess === null)
    return round.hints === 10 ? 'All hints are open. Keep guessing!' : { ...round, hints: round.hints + 1 };
  const key = normalize(guess);
  if (!key) return 'Type a guess first.';
  if (round.guesses.some((g) => normalize(g) === key)) return 'You already tried that one.';
  return {
    ...round,
    guesses: [...round.guesses, guess.trim()],
    won: (typeof day === 'number' ? puzzleFor(day) : day).answers.some((a) => normalize(a) === key),
  };
}

export function reveal(round: Round) {
  return round.hints === 10 && !finished(round) ? { ...round, revealed: true } : round;
}

export function result(day: number, round: Round) {
  const count = round.guesses.length;
  return [
    'Blurble #' + day + ' · ' + (round.won ? round.hints : 'X') + '/10 hints',
    '⬜'.repeat(round.hints - 1) + (round.won ? '🟩' : '🟪') + '⬛'.repeat(10 - round.hints),
    points(round) + ' pts · ' + count + (count === 1 ? ' guess' : ' guesses') + ' · Can you beat me?',
  ].join('\n');
}

export function stats(history: Record<number, Round>, today: number) {
  const games = Object.values(history).filter(finished);
  const wins = games.filter((g) => g.won);
  let d = history[today]?.won || (history[today] && finished(history[today])) ? today : today - 1;
  let streak = 0;
  while (history[d--]?.won) streak++;
  return {
    Played: games.length,
    Wins: wins.length,
    Streak: streak,
    'Avg pts': Math.round(games.reduce((sum, g) => sum + points(g), 0) / (games.length || 1)),
  };
}

// Shuffle the original book into 32 slots and keep new additions exclusive to Daily.
// Swap only blocked slots, so the rest keep their numbers when the date changes.
// Progress belongs to the puzzle ID, never its temporary slot.
export function practiceIds(today: number) {
  const reserved = new Set([today, today + 1, today + 2].map(puzzleFor));
  const available = (id: number) => !reserved.has(puzzleFor(id));
  const substitutes = [1, 2, 3].filter(available);
  return Array.from({ length: 32 }, (_, i) => {
    const id = 4 + ((i * 13 + 7) % 32);
    return available(id) ? id : substitutes.shift()!;
  });
}

export function nextPractice(ids: number[], progress: Record<number, Round>, current?: number) {
  const start = current === undefined ? 0 : ids.indexOf(current) + 1;
  const order = ids.slice(start).concat(ids.slice(0, start));
  return order.find((id) => !progress[id] || !finished(progress[id])) ?? order[0];
}
