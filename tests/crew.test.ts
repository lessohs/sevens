// Crews: friends sharing times by a code. Who may write what, what's kept, and what's thrown away.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CrewBook, Refused, type Store } from '../src/server/crewbook.ts';
import { beats, cleanName, CREW, isCrewCode } from '../src/shared/crew.ts';

function store(): Store & { all: Map<string, unknown> } {
  const all = new Map<string, unknown>();
  return {
    all,
    get: async <T>(k: string) => all.get(k) as T | undefined,
    put: async (k, v) => void all.set(k, structuredClone(v)),
    delete: async (ks) => {
      assert.ok(ks.length <= 128);
      return ks.filter((k) => all.delete(k)).length;
    },
    list: async <T>({ prefix }: { prefix: string }) => new Map([...all].filter(([k]) => k.startsWith(prefix)).sort() as [string, T][]),
  };
}
const p = (n: number, name = `P${n}`) => ({ id: String(n).padStart(8, 'a'), key: String(n).padStart(24, 'k'), name });
const refused = (f: Promise<unknown>) => assert.rejects(f, Refused);

test('times: the best is kept, sorted, and days go by distance', async () => {
  const b = new CrewBook(store(), 'ABCDE');
  assert.equal(await b.create(1), true);
  assert.equal(await b.create(2), false, 'a code is only given out once');
  await b.join(p(1, 'Mara'));
  await b.join(p(2));
  assert.equal(await b.score(p(1), 'skyline', 70, 'ghost-a'), true);
  assert.equal(await b.score(p(1), 'skyline', 71, 'ghost-b'), false);
  assert.equal(await b.ghost('skyline', p(1).id), 'ghost-a');
  await b.score(p(2), 'skyline', 66, undefined);
  await b.score(p(1), 'day-3', 9000, undefined);
  await b.score(p(2), 'day-3', 12000, undefined);
  assert.equal(await b.score(p(2), 'day-3', 11000, undefined), false);
  const i = await b.info();
  assert.deepEqual(i.boards.skyline, [{ id: p(2).id, v: 66, ghost: false }, { id: p(1).id, v: 70, ghost: true }]);
  assert.deepEqual(i.boards['day-3'].map((r) => r.v), [12000, 9000]);
  assert.deepEqual(i.members.map((m) => m.name), ['Mara', 'P2']);
  assert.ok(!JSON.stringify(i).includes(p(1).key), 'keys never leave the server');
  assert.ok(beats('skyline', 1, 2) && beats('day-1', 2, 1));
});

test('a dead heat goes to whoever got there first', async () => {
  const b = new CrewBook(store(), 'ABCDE');
  await b.create(1);
  for (const n of [1, 2, 3]) await b.join(p(n));
  await b.score(p(3), 'skyline', 66, undefined, 100);
  await b.score(p(1), 'skyline', 66, undefined, 300);
  await b.score(p(2), 'skyline', 66, undefined, 200);
  assert.deepEqual((await b.info()).boards.skyline.map((r) => r.id), [p(3).id, p(2).id, p(1).id]);
});

test('nobody can post, rename or leave as somebody else, or without joining', async () => {
  const b = new CrewBook(store(), 'ABCDE');
  await b.create(1);
  await b.join(p(1, 'Mara'));
  const thief = { ...p(1, 'Not Mara'), key: 'x'.repeat(24) };
  await refused(b.join(thief));
  await refused(b.score(thief, 'skyline', 1, undefined));
  await refused(b.leave(thief));
  await refused(b.score(p(9), 'skyline', 60, undefined));
  await b.join(p(1, 'Mara K'));
  assert.equal((await b.info()).members[0].name, 'Mara K');
});

test('rubbish and floods are turned away', async () => {
  const s = store();
  const b = new CrewBook(s, 'ABCDE');
  await b.create(1);
  await b.join(p(0));
  for (const [board, v] of [['a:b', 60], ['', 60], ['UP', 60], ['x'.repeat(33), 60], ['skyline', NaN], ['skyline', -1], ['skyline', Infinity], ['skyline', '60'], ['skyline', 0]] as const) await refused(b.score(p(0), board, v, undefined));
  await refused(b.score(p(0), 'skyline', 60, 'x'.repeat(CREW.blob + 1)));
  await refused(b.score(p(0), 'skyline', 60, { a: 1 }));
  for (let i = 1; i < CREW.members; i++) await b.join(p(i));
  await refused(b.join(p(99)));
  await b.join(p(3, 'still in'));
  // Days roll over; other boards stop at the limit.
  for (let d = 1; d <= 12; d++) await b.score(p(0), `day-${d}`, 100, undefined);
  assert.deepEqual(Object.keys((await b.info()).boards).sort(), Array.from({ length: CREW.days }, (_, i) => `day-${12 - i}`).sort());
  await refused(b.score(p(0), 'day-1', 100, undefined));
  for (let i = 0; i < CREW.boards - CREW.days; i++) await b.score(p(0), `t${i}`, 60, 'g');
  await refused(b.score(p(0), 'one-more', 60, undefined));
  // Leaving takes everything.
  await b.leave(p(0));
  assert.ok(![...s.all.keys()].some((k) => k.includes(p(0).id)));
});

test('names are short and hide nothing; codes are five letters', () => {
  assert.equal(cleanName('  Shota\u202e\n '), 'Shota');
  assert.equal(cleanName('x'.repeat(40)).length, CREW.name);
  assert.equal(cleanName('\u200b'), 'PILOT');
  assert.equal(cleanName(5), 'PILOT');
  assert.ok(isCrewCode('KTRWB') && !isCrewCode('KTRW') && !isCrewCode('KTIOB') && !isCrewCode('ktrwb'));
});
