import { DurableObject } from 'cloudflare:workers';
import { isCrewCode, LETTERS, CREW, type CrewInfo, type Player } from '../shared/crew.ts';
import { isGameId } from '../shared/party.ts';
import { CrewBook, Refused } from './crewbook.ts';
import { Limiter } from './limiter.ts';

type Reply<T> = { ok: true; v: T } | { ok: false; why: string };

/** One crew (one instance per 'cadets:ABCDE'): who's in it, their best on each board, and recordings to race. */
export class Crew extends DurableObject {
  private posts = new Limiter(30, 0.5);
  private starts = new Limiter(5, 1 / 60);
  private looks = new Limiter(60, 1);

  private book(code: string) {
    return new CrewBook(this.ctx.storage, code);
  }
  /** Refusals are answers, not crashes. */
  private async say<T>(code: string, f: (b: CrewBook) => Promise<T>): Promise<Reply<T>> {
    const b = this.book(code);
    if (!(await b.exists())) return { ok: false, why: 'No crew with that code.' };
    try {
      return { ok: true, v: await f(b) };
    } catch (e) {
      if (e instanceof Refused) return { ok: false, why: e.message };
      throw e;
    }
  }

  /** Asked of one shared instance: may this address start another crew, or go on looking codes up? */
  async allow(ip: string, what: 'start' | 'look'): Promise<boolean> {
    return (what === 'start' ? this.starts : this.looks).take(ip);
  }
  async create(code: string): Promise<boolean> {
    return this.book(code).create(Date.now());
  }
  async info(code: string): Promise<Reply<CrewInfo>> {
    return this.say(code, (b) => b.info());
  }
  async ghost(code: string, board: string | null, who: string | null): Promise<Reply<string | null>> {
    return this.say(code, (b) => b.ghost(board, who));
  }
  async act(code: string, what: string, p: Partial<Player> & { board?: unknown; v?: unknown; ghost?: unknown }): Promise<Reply<CrewInfo | null>> {
    if (!this.posts.take(String(p.id).slice(0, 16))) return { ok: false, why: 'Slow down a moment, then try again.' };
    return this.say(code, async (b) => {
      if (what === 'join') await b.join(p);
      else if (what === 'score') await b.score(p, p.board, p.v, p.ghost);
      else if (what === 'leave') return b.leave(p).then(() => null);
      else throw new Refused('Unknown request.');
      return b.info();
    });
  }
}

const no = (why: string, status: number) => Response.json({ why }, { status, headers: { 'Cache-Control': 'no-store' } });
const yes = (v: unknown) => Response.json(v, { headers: { 'Cache-Control': 'no-store' } });

/**
 * POST /api/crew?game=cadets                      start one: { code }
 * GET  /api/crew/ABCDE?game=cadets                who's in it and every board
 * GET  /api/crew/ABCDE/ghost?game=&board=&who=    a recording, as text
 * POST /api/crew/ABCDE/join|score|leave?game=     { id, key, name, board, v, ghost }
 */
export async function crewApi(req: Request, url: URL, crews: DurableObjectNamespace<Crew>, ip: string): Promise<Response> {
  const game = url.searchParams.get('game');
  if (!isGameId(game)) return no('Unknown game.', 400);
  const [, , , code, what = ''] = url.pathname.split('/');
  if (!code) {
    if (req.method !== 'POST') return no('Not found.', 404);
    if (!(await crews.getByName('limits').allow(ip, 'start'))) return no('That’s a lot of new crews. Wait a minute and try again.', 429);
    for (let i = 0; i < 6; i++) {
      const fresh = [...crypto.getRandomValues(new Uint32Array(CREW.code))].map((n) => LETTERS[n % LETTERS.length]).join('');
      if (await crews.getByName(`${game}:${fresh}`).create(fresh)) return yes({ code: fresh });
    }
    return no('Couldn’t start a crew. Try again.', 503);
  }
  if (!isCrewCode(code)) return no('No crew with that code.', 404);
  const crew = crews.getByName(`${game}:${code}`);
  if (req.method === 'GET') {
    // Guessing codes gets slow quickly.
    if (!(await crews.getByName('limits').allow(ip, 'look'))) return no('Slow down a moment, then try again.', 429);
    if (what === 'ghost') {
      const g = await crew.ghost(code, url.searchParams.get('board'), url.searchParams.get('who'));
      return g.ok && g.v ? new Response(g.v, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } }) : no('No recording.', 404);
    }
    if (what) return no('Not found.', 404);
    const r = await crew.info(code);
    return r.ok ? yes(r.v) : no(r.why, 404);
  }
  if (req.method !== 'POST') return no('Not found.', 404);
  const text = await req.text();
  if (text.length > CREW.blob + 2000) return no('That’s too big.', 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!body || typeof body !== 'object') return no('That didn’t look right.', 400);
  const r = await crew.act(code, what, body as Partial<Player>);
  return r.ok ? yes(r.v ?? {}) : no(r.why, 400);
}
