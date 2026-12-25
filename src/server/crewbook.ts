// The rules of a crew's board, with storage passed in so they can be tested without Cloudflare.

import { beats, cleanName, CREW, dayBoard, isBoard, isPlayerId, isPlayerKey, type CrewInfo, type Player } from '../shared/crew.ts';

/** The slice of Durable Object storage it needs. */
export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, v: T): Promise<void>;
  delete(key: string[]): Promise<number>;
  list<T>(o: { prefix: string }): Promise<Map<string, T>>;
}
interface Member {
  key: string;
  name: string;
}
interface Score {
  v: number;
  ghost: boolean;
  /** When it was set (missing on the oldest). */
  at?: number;
}

/** Why something was refused, in words a player can be shown. */
export class Refused extends Error {}

export class CrewBook {
  constructor(private store: Store, private code: string) {}

  async exists(): Promise<boolean> {
    return !!(await this.store.get<number>('born'));
  }
  async create(now: number): Promise<boolean> {
    if (await this.exists()) return false;
    await this.store.put('born', now);
    return true;
  }

  async info(): Promise<CrewInfo> {
    const members = [...(await this.store.list<Member>({ prefix: 'm:' }))].map(([k, m]) => ({ id: k.slice(2), name: m.name }));
    const boards: CrewInfo['boards'] = {};
    const when = new Map<string, number>();
    for (const [k, s] of await this.store.list<Score>({ prefix: 's:' })) {
      const [, board, id] = k.split(':');
      (boards[board] ??= []).push({ id, v: s.v, ghost: s.ghost });
      when.set(`${board}:${id}`, s.at ?? 0);
    }
    // A dead heat goes to whoever got there first.
    for (const b of Object.keys(boards)) boards[b].sort((x, y) => (beats(b, x.v, y.v) ? -1 : beats(b, y.v, x.v) ? 1 : when.get(`${b}:${x.id}`)! - when.get(`${b}:${y.id}`)!));
    return { code: this.code, members, boards };
  }

  /** Joins, or comes back under a new name. The first to use an id owns it: its key has to match ever after. */
  async join(p: Partial<Player>): Promise<void> {
    if (!isPlayerId(p.id) || !isPlayerKey(p.key)) throw new Refused('That didn’t look right.');
    const old = await this.store.get<Member>(`m:${p.id}`);
    if (old && old.key !== p.key) throw new Refused('That’s somebody else.');
    if (!old && (await this.store.list({ prefix: 'm:' })).size >= CREW.members) throw new Refused('That crew is full.');
    await this.store.put<Member>(`m:${p.id}`, { key: p.key, name: cleanName(p.name) });
  }
  private async known(p: Partial<Player>): Promise<string> {
    const m = isPlayerId(p.id) ? await this.store.get<Member>(`m:${p.id}`) : undefined;
    if (!m || m.key !== p.key) throw new Refused('You’re not in this crew.');
    return p.id!;
  }

  /** Keeps it if it beats what they had. */
  async score(p: Partial<Player>, board: unknown, v: unknown, blob: unknown, now = Date.now()): Promise<boolean> {
    const id = await this.known(p);
    if (!isBoard(board) || typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1e8) throw new Refused('That didn’t look right.');
    if (blob !== undefined && (typeof blob !== 'string' || blob.length > CREW.blob)) throw new Refused('That recording is too big.');
    const key = `s:${board}:${id}`;
    const old = await this.store.get<Score>(key);
    if (old && !beats(board, v, old.v)) return false;
    if (!old) await this.room(board);
    if (blob) await this.store.put(`g:${board}:${id}`, blob);
    else if (old?.ghost) await this.store.delete([`g:${board}:${id}`]);
    await this.store.put<Score>(key, { v, ghost: !!blob, at: now });
    return true;
  }
  /** Old days make way for new ones; anything else past the limit is refused. */
  private async room(board: string) {
    const all = [...(await this.store.list({ prefix: 's:' })).keys()];
    const boards = new Set(all.map((k) => k.split(':')[1]));
    boards.add(board);
    const days = [...boards].filter((b) => !Number.isNaN(dayBoard(b))).sort((a, b) => dayBoard(b) - dayBoard(a));
    const old = new Set(days.slice(CREW.days));
    if (old.has(board)) throw new Refused('That day is over.');
    const gone = all.filter((k) => old.has(k.split(':')[1]));
    if (gone.length) await this.store.delete(gone);
    if (boards.size - old.size > CREW.boards) throw new Refused('That crew’s board is full.');
  }

  async ghost(board: unknown, id: unknown): Promise<string | null> {
    return isBoard(board) && isPlayerId(id) ? ((await this.store.get<string>(`g:${board}:${id}`)) ?? null) : null;
  }

  /** Leaves, and takes every time they set with them. */
  async leave(p: Partial<Player>): Promise<void> {
    const id = await this.known(p);
    const keys = [`m:${id}`];
    for (const prefix of ['s:', 'g:']) for (const k of (await this.store.list({ prefix })).keys()) if (k.endsWith(`:${id}`)) keys.push(k);
    // Storage deletes at most 128 at a time.
    for (let i = 0; i < keys.length; i += 128) await this.store.delete(keys.slice(i, i + 128));
  }
}
