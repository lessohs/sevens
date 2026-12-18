import { puzzles } from './puzzles.ts';

export type Round = { turns: string[]; won: boolean };
export const fresh = (): Round => ({ turns: [], won: false });
export const finished = (round: Round) => round.won || round.turns.length === 10;
export const points = (round: Round) => (round.won ? (11 - round.turns.length) * 10 : 0);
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

// null is an intentional skip. Invalid submissions don't use up a clue.
export function play(round: Round, day: number, guess: string | null): Round | string {
  if (finished(round)) return 'Already played today.';
  const key = normalize(guess ?? '');
  if (guess !== null) {
    if (!key) return 'Type a guess or skip this hint.';
    if (round.turns.some((t) => normalize(t) === key)) return 'You already tried that one.';
  } else if (round.turns.length === 9) return 'Take one last guess!';
  return {
    turns: [...round.turns, guess?.trim() ?? ''],
    won: puzzleFor(day).answers.some((answer) => normalize(answer) === key),
  };
}

export function result(day: number, round: Round) {
  const n = round.turns.length;
  return [
    'Blurble #' + day + ' · ' + (round.won ? n : 'X') + '/10',
    round.turns.map((turn, i) => (round.won && i === n - 1 ? '🟩' : turn ? '🟪' : '⬜')).join('') +
      '⬛'.repeat(10 - n),
    points(round) + ' pts · Can you beat me?',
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
