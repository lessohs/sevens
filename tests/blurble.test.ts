import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reaction, temperature } from '../src/games/blurble/temperature.ts';
import table from '../src/games/blurble/heat.json';
import { puzzles } from '../src/games/blurble/puzzles.ts';
import {
  dayNumber,
  restore,
  reveal,
  practiceIds,
  nextPractice,
  fresh,
  finished,
  play,
  points,
  result,
  stats,
  puzzleFor,
  normalize,
  type Round,
} from '../src/games/blurble/game.ts';

function move(round: Round, guess: string | null, day = 1) {
  const next = play(round, day, guess);
  assert.notEqual(typeof next, 'string');
  return next as Round;
}

test('each daily puzzle has ten different hints, one theme, a source and working aliases', () => {
  const names = new Set<string>();
  for (const [i, p] of puzzles.entries()) {
    assert.equal(puzzleFor(i + 1), p);
    assert.ok(p.theme);
    assert.equal(p.hints.length, 10);
    assert.equal(new Set(p.hints).size, 10);
    assert.match(p.source, /^https:\/\/en.wikipedia.org\/wiki\//);
    const name = normalize(p.answers[0]);
    assert.ok(!names.has(name));
    names.add(name);
    for (const hint of [p.theme, ...p.hints]) {
      assert.ok(hint.trim());
      assert.ok(!normalize(hint).includes(name), hint);
    }
    for (const answer of p.answers) {
      assert.ok(normalize(answer));
      assert.equal(points(move(fresh(), answer, i + 1)), 100);
    }
  }
});
test('same local calendar date, same puzzle until midnight including year and daylight changes', () => {
  assert.equal(dayNumber(new Date(2026, 11, 18, 23, 59)), 1);
  for (const date of [new Date(2026, 11, 31), new Date(2027, 2, 14), new Date(2027, 10, 7)]) {
    const next = new Date(date);
    next.setDate(date.getDate() + 1);
    assert.equal(dayNumber(next), dayNumber(date) + 1);
  }
  assert.equal(puzzleFor(puzzles.length + 1), puzzleFor(1));
});
test('empty or duplicate guesses cannot burn hints, formatting is forgiving', () => {
  const first = move(fresh(), 'Pizza');
  for (const word of ['', '   ', '...', 'the pizza!', 'PIZZA'])
    assert.equal(typeof play(first, 1, word), 'string');
  const win = move(first, ' THE Pop-Corn!');
  assert.equal(points(win), 100);
  assert.ok(finished(win));
  assert.equal(typeof play(win, 1, 'more'), 'string');
});
test('each hint allows five distinct guesses, even after a reload', () => {
  let round = fresh();
  for (let hint = 1; hint <= 10; hint++) {
    assert.equal(round.guessesLeft, 5);
    for (let i = 1; i <= 5; i++) {
      const guess = 'miss' + hint + '-' + i;
      round = move(round, guess);
      assert.equal(round.guessesLeft, 5 - i);
      assert.equal(round.hints, hint);
      assert.deepEqual(restore(JSON.parse(JSON.stringify(round))), round);
      assert.equal(finished(round), hint === 10 && i === 5);
    }
    assert.equal(typeof play(round, 1, 'popcorn'), 'string');
    if (hint < 10) round = move(round, null);
  }
  assert.equal(round.revealed, true);
  assert.equal(points(round), 0);
  assert.match(result(1, round), /50 guesses/);
  assert.equal(stats({ 1: round }, 1).Played, 1);
});
test('early hints reset the allowance and rejected guesses are free in every mode', () => {
  for (const puzzle of [puzzleFor(1), puzzleFor(practiceIds(1)[0]), endlessPuzzle('elephant')]) {
    const first = play(fresh(), puzzle, 'steka');
    assert.ok(typeof first !== 'string');
    assert.equal(first.guessesLeft, 4);
    for (const guess of ['', '!', 'steak', 'steka'])
      assert.equal(typeof play(first, puzzle, guess), 'string');
    assert.equal(first.guessesLeft, 4);
    const next = play(first, puzzle, null);
    assert.ok(typeof next !== 'string');
    assert.equal(next.guessesLeft, 5);
    assert.equal(typeof play(next, puzzle, 'steak'), 'string');
    const win = play(next, puzzle, puzzle.answers[0]);
    assert.ok(typeof win !== 'string' && win.won);
    assert.equal(points(win), 90);
  }
});
test('saves from unlimited play keep their guesses and get five attempts on the current hint', () => {
  const old = {
    hints: 3,
    guesses: ['one', 'two', 'three', 'four', 'five', 'six'],
    won: false,
    revealed: false,
  };
  assert.deepEqual(restore(old), { ...old, guessesLeft: 5 });
  for (const guessesLeft of [-1, 6, 2.5]) assert.equal(restore({ ...old, guessesLeft }), undefined);
});
test('a fifth guess can win on the last hint and shares never include guesses or solutions', () => {
  let round = move(fresh(), 'secret');
  for (let i = 0; i < 9; i++) round = move(round, null);
  assert.equal(typeof play(round, 1, null), 'string');
  for (let i = 0; i < 4; i++) round = move(round, 'miss' + i);
  assert.equal(finished(round), false);
  const loss = reveal(round);
  const win = move(round, 'popcron');
  assert.equal(win.guessesLeft, 0);
  assert.equal(win.revealed, false);
  assert.ok(finished(loss));
  assert.equal(points(loss), 0);
  assert.equal(points(win), 10);
  assert.match(result(1, loss), /X\/10/);
  assert.match(result(1, win), /⬜{9}🟩/u);
  assert.doesNotMatch(result(1, win), /secret|popcorn/i);
});
test('unfinished games do not interrupt streaks until the day ends', () => {
  const win = move(fresh(), 'Popcorn');
  const history = { 1: win, 2: win, 3: move(fresh(), null) };
  assert.deepEqual(stats(history, 3), { Played: 2, Wins: 2, Streak: 2, 'Avg pts': 100 });
  assert.equal(stats(history, 4).Streak, 0);
  assert.equal(stats({ ...history, 3: reveal({ ...fresh(), hints: 10 }) }, 3).Streak, 0);
});

test('32 practice puzzles never include today or the next two days, even across wraparound', () => {
  for (let day = 0; day <= puzzles.length * 2; day++) {
    const ids = practiceIds(day);
    assert.equal(ids.length, 32);
    assert.equal(new Set(ids).size, 32);
    for (const id of ids) {
      assert.ok(id >= 1 && id <= 35);
      for (let offset = 0; offset < 3; offset++) assert.notEqual(puzzleFor(id), puzzleFor(day + offset));
      assert.equal(move(fresh(), puzzleFor(id).answers[0], id).won, true);
    }
  }
});
test('practice resumes an unfinished puzzle, skips finished games and wraps after the last', () => {
  const ids = practiceIds(1);
  const progress: Record<number, Round> = {};
  for (const id of ids) {
    assert.equal(nextPractice(ids, progress), id);
    progress[id] = move(fresh(), null, id);
    assert.equal(nextPractice(ids, progress), id);
    progress[id] = move(progress[id], puzzleFor(id).answers[0], id);
  }
  assert.equal(nextPractice(ids, progress, ids[31]), ids[0]);
  delete progress[ids[1]];
  assert.equal(nextPractice(ids, progress, ids[15]), ids[1]);
});

test('temperature follows meaning and compares with the previous guess', () => {
  let previous: number | undefined;
  for (const [i, guess] of [
    'mountain',
    'steak',
    'strawberry',
    'rice',
    'potato chips',
    'cinema',
    'corn',
    'pop corn',
  ].entries()) {
    const score = temperature(puzzleFor(1), guess);
    const feedback = reaction(score, previous);
    assert.equal(feedback.level, i, guess);
    if (i && i < 7) assert.match(feedback.trend, /Warmer/);
    previous = score;
  }
  assert.match(reaction(0, 50).trend, /Colder/);
  assert.match(reaction(50, 50).trend, /Same/);
  assert.equal(temperature(puzzleFor(1), 'cinemas'), temperature(puzzleFor(1), 'cinema'));
  assert.ok(temperature(puzzleFor(9), 'bird') > temperature(puzzleFor(9), 'fire'));
  assert.equal(temperature(puzzleFor(1), 'flibbertigibbetsxyz'), 0);
});
test('all puzzles have semantic matches, and aliases always win', () => {
  for (const p of puzzles) {
    assert.ok(Object.hasOwn(table, p.answers[0]), p.answers[0]);
    for (const guess of p.answers) assert.equal(temperature(p, guess), 100);
  }
});
test('old saved games retain active hints, wins, losses and points', () => {
  assert.deepEqual(restore({ turns: ['', 'test'], won: false }), { ...fresh(), guesses: ['test'], hints: 3 });
  const win = restore({ turns: ['test', '', 'popcorn'], won: true })!;
  assert.equal(points(win), 80);
  assert.ok(finished(restore({ turns: Array(10).fill('x'), won: false })!));
  assert.equal(restore({ guesses: ['hello'], won: false, hints: 11, revealed: false }), undefined);
  assert.deepEqual(restore(win), win);
  assert.deepEqual(reveal(fresh()), fresh());
});

import { readFileSync } from 'node:fs';
import { cards, draw, endlessPuzzle, resume, loadMatches } from '../src/games/blurble/endless.ts';

test('Endless gives each noun a turn, including after a reload and across a reshuffle', () => {
  assert.ok(cards.size >= 1000);
  let session = draw();
  const seen = new Set<string>();
  for (let i = 0; i < cards.size; i++) {
    assert.ok(!seen.has(session.current));
    seen.add(session.current);
    if (i === 20) {
      session.round = move(fresh(), 'hello');
      assert.deepEqual(resume(JSON.stringify(session)), session);
    }
    const previous = session;
    session = draw(previous);
    assert.notEqual(previous.current, session.current);
  }
  assert.equal(session.remaining.length, cards.size - 1);
  assert.equal(resume('bad json').number, 1);
});

test('every Endless noun has ten different clues, no answer leaks and working temperature matches', () => {
  const text = readFileSync(new URL('../src/games/blurble/neighbours.txt', import.meta.url), 'utf8');
  loadMatches(text);
  const names = new Set(
    text
      .trim()
      .split('\n')
      .map((line) => line.split('|')[0]),
  );
  const reserved = new Set(puzzles.flatMap((p) => p.answers.map(normalize)));
  const firstHints = new Set<string>();
  for (const [name, card] of cards) {
    const p = endlessPuzzle(name);
    assert.ok(names.has(name), name);
    assert.ok(!firstHints.has(p.hints[0]), name);
    firstHints.add(p.hints[0]);
    assert.match(p.hints[8], /Fill in/);
    assert.match(p.hints[9], /definition/);
    assert.equal(new Set(p.hints).size, 10, name);
    assert.equal(p.hints.length, 10);
    for (const answer of p.answers) {
      assert.ok(!reserved.has(normalize(answer)), name);
      for (const h of [p.theme, ...p.hints]) {
        assert.ok(h && !h.includes('undefined'));
        assert.ok(!new RegExp('\\b' + answer + '\\b', 'i').test(h), name + ' ' + h);
      }
      assert.equal(temperature(p, answer), 100);
      const win = play(fresh(), p, answer);
      assert.ok(typeof win !== 'string' && win.won);
    }
    assert.equal(reaction(temperature(p, card.links[0])).level, 5, name);
    assert.equal(reaction(temperature(p, card.links[1])).level, 6, name);
  }
});

test('typos use the corrected guess for wins, heat, duplicates and history without spending points', () => {
  for (const typo of ['popcron', 'popcrn', 'poppcorn']) {
    const win = move(fresh(), typo);
    assert.equal(points(win), 100);
    assert.deepEqual(win.guesses, ['popcorn']);
  }
  const first = move(fresh(), 'steka');
  assert.deepEqual(first.guesses, ['steak']);
  assert.equal(first.hints, 1);
  assert.equal(reaction(temperature(puzzleFor(1), first.guesses[0])).name, 'Cold');
  assert.equal(typeof play(first, 1, 'steak'), 'string');
  const practice = play(fresh(), endlessPuzzle('elephant'), 'elphant');
  assert.ok(typeof practice !== 'string' && practice.won);
  assert.ok(move(fresh(), 'octupus', 3).won);
});
test('valid words, short words and ambiguous guesses stay distinct', () => {
  for (const [name, guess] of [
    ['desert', 'dessert'],
    ['pear', 'bear'],
    ['cat', 'bat'],
    ['elephant', 'caat'],
    ['elephant', 'test'],
  ]) {
    const r = play(fresh(), endlessPuzzle(name), guess);
    assert.ok(typeof r !== 'string' && !r.won, guess);
    assert.deepEqual(r.guesses, [guess]);
  }
});
test('heat distinguishes different strengths of the same connection and trends within levels', () => {
  const p = puzzleFor(1);
  assert.ok(temperature(p, 'corn') > temperature(p, 'cornbread'));
  assert.ok(temperature(p, 'cornbread') > temperature(p, 'steak'));
  assert.equal(reaction(temperature(p, 'corn on the cob')).name, 'Burning');
  assert.equal(reaction(temperature(p, 'kettle corn')).name, 'Burning');
  assert.equal(reaction(temperature(p, 'movie theatre')).name, 'Hot');
  assert.match(reaction(79, 78).trend, /Warmer/);
  assert.match(reaction(78, 79).trend, /Colder/);
});

test('Practice weighs distinctive parts, shared categories and indirect associations differently', () => {
  const p = endlessPuzzle('elephant');
  assert.ok(temperature(p, 'tusks') > temperature(p, 'mammal'));
  assert.ok(temperature(p, 'ivory') > temperature(p, 'cow'));
  assert.ok(temperature(p, 'cow') > temperature(p, 'laptop'));
  assert.equal(reaction(temperature(p, 'trunk')).name, 'Burning');
  assert.ok(temperature(endlessPuzzle('apple'), 'pie') >= 55);
  assert.ok(temperature(endlessPuzzle('pie'), 'apple') >= 55);
});
