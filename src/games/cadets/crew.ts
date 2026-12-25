// Your crew: friends who share a code, their best times and how far they got on the Daily, and recordings of their runs to
// race. Everything here can fail (no signal, no crew) without the game noticing: times wait in the save and go up next time.

import { beats, cleanName, isBoard, isCrewCode, isPlayerId, isPlayerKey, type CrewInfo } from '../../shared/crew.ts';
import { packGhost, unpackGhost, type Ghost } from './core/save.ts';

const KEY = 'cadets:crew';
const WAIT = 6000;

export interface Mate {
  id: string;
  name: string;
  v: number;
  you: boolean;
  ghost: boolean;
}

const made = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'abcdefghijklmnopqrstuvwxyz012345'[b & 31]).join('');

export class Crew {
  code = '';
  name: string;
  info: CrewInfo | null = null;
  private id = made(8);
  private key = made(24);
  private ghosts = new Map<string, Ghost>();
  /** Your own bests, so your line is right even before the server has heard. */
  private own = new Map<string, number>();
  /** Told whenever what's known about the crew has changed. */
  onChange: () => void = () => {};

  constructor(guest: string) {
    this.name = guest === 'player' ? '' : cleanName(guest);
    try {
      const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<'id' | 'key' | 'code' | 'name', unknown>>;
      if (isPlayerId(o.id) && isPlayerKey(o.key)) {
        this.id = o.id;
        this.key = o.key;
        if (isCrewCode(o.code)) this.code = o.code;
        if (typeof o.name === 'string' && o.name) this.name = cleanName(o.name);
      }
    } catch {
      /* a new player, then */
    }
  }
  private keep() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ id: this.id, key: this.key, code: this.code, name: this.name }));
    } catch {
      /* it lasts as long as the page */
    }
  }

  /** The server's answer, or why not, in words. */
  private async ask(path: string, body?: object): Promise<Response> {
    let r: Response;
    try {
      r = await fetch(`/api/crew${path}${path.includes('?') ? '&' : '?'}game=cadets`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: body && { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(WAIT) });
    } catch {
      throw new Error('Couldn’t reach the server. Check your connection and try again.');
    }
    if (r.ok) return r;
    const why = await r.json().then((o: { why?: string }) => o.why, () => '');
    throw Object.assign(new Error(why || 'Something went wrong. Try again in a moment.'), { status: r.status });
  }
  private act(what: string, more: object = {}): Promise<Response> {
    return this.ask(`/${this.code}/${what}`, { id: this.id, key: this.key, name: this.name || 'PILOT', ...more });
  }
  private async took(r: Response) {
    const o = (await r.json()) as CrewInfo;
    if (!o || !Array.isArray(o.members) || typeof o.boards !== 'object') return;
    this.info = o;
    this.onChange();
  }

  async start(): Promise<void> {
    const { code } = (await (await this.ask('', {})).json()) as { code: string };
    await this.join(code);
  }
  async join(raw: string): Promise<void> {
    const code = raw.trim().toUpperCase();
    if (!isCrewCode(code)) throw new Error('Codes are five letters, like KTRWB.');
    const was = this.code;
    this.code = code;
    try {
      await this.took(await this.act('join'));
    } catch (e) {
      this.code = was;
      throw e;
    }
    this.keep();
  }
  async rename(name: string): Promise<void> {
    this.name = name.trim() ? cleanName(name) : '';
    this.keep();
    if (this.code) await this.took(await this.act('join'));
  }
  async leave(): Promise<void> {
    await this.act('leave');
    this.code = '';
    this.info = null;
    this.keep();
    this.onChange();
  }
  async refresh(): Promise<void> {
    if (!this.code) return;
    await this.took(await this.ask(`/${this.code}`));
  }

  /** Puts up anything better than what's on the board. `mine` is every best this browser holds. */
  async post(mine: { board: string; v: number; ghost: Ghost | null }[]): Promise<void> {
    if (!this.code) return;
    for (const m of mine) this.own.set(m.board, m.v);
    this.onChange();
    try {
      if (!this.info) await this.refresh();
      for (const m of mine) {
        const up = this.info?.boards[m.board]?.find((r) => r.id === this.id);
        if (!isBoard(m.board) || !(m.v > 0) || (up && !beats(m.board, m.v, up.v))) continue;
        await this.took(await this.act('score', { board: m.board, v: m.v, ghost: m.ghost ? packGhost(m.ghost) : undefined }));
      }
    } catch {
      /* it's in the save: next time */
    }
  }

  /** A board, best first. */
  board(b: string): Mate[] {
    if (!this.code) return [];
    const names = new Map(this.info?.members.map((m) => [m.id, m.name]));
    const rows = (this.info?.boards[b] ?? []).map((r) => ({ id: r.id, name: names.get(r.id) ?? 'PILOT', v: r.v, you: r.id === this.id, ghost: r.ghost }));
    const own = this.own.get(b);
    const up = rows.find((r) => r.you);
    if (!own || (up && !beats(b, own, up.v))) return rows;
    return [...rows.filter((r) => !r.you), { id: this.id, name: this.name || 'PILOT', v: own, you: true, ghost: false }].sort((x, y) => (beats(b, x.v, y.v) ? -1 : 1));
  }
  isYou(id: string): boolean {
    return id === this.id;
  }
  /** Up to `most` friends to race on a track: the ones just quicker than you first, then the ones just behind. */
  async rivals(track: string, best: number, most: number): Promise<{ name: string; v: number; ghost: Ghost }[]> {
    if (!this.code) return [];
    try {
      await this.refresh();
    } catch {
      /* what we knew will do */
    }
    const all = this.board(track).filter((m) => !m.you && m.ghost);
    const quicker = all.filter((m) => m.v < best).reverse();
    const pick = [...quicker, ...all.filter((m) => m.v >= best)].slice(0, most);
    const got = await Promise.all(pick.map(async (m) => {
      const k = `${track}:${m.id}:${m.v}`;
      let g = this.ghosts.get(k) ?? null;
      if (!g) {
        g = await this.ask(`/${this.code}/ghost?board=${track}&who=${m.id}`).then((r) => r.text()).then(unpackGhost, () => null);
        if (g) this.ghosts.set(k, g);
      }
      return g ? { name: m.name, v: m.v, ghost: g } : null;
    }));
    return got.filter((g) => !!g);
  }
}
