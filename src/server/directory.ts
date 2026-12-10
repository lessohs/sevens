import { DurableObject } from 'cloudflare:workers';
import type { PartyInfo } from '../shared/party.ts';
import { Limiter } from './limiter.ts';

/** A room that hasn't reported for this long is dead (rooms re-announce every 30 s). */
const EXPIRE_MS = 90_000;

type Entry = PartyInfo & { at: number };

/**
 * The open rooms of one game (one instance per game: 'party:<game id>'): hands out 4-letter codes, answers
 * "list" and "does this code exist". Each room is its own PartyRoom and reports here when its roster changes.
 */
export class Directory extends DurableObject {
  /** New codes per address: each reserves a code and wakes a room, so a script can't host thousands. */
  private hosts = new Limiter(10, 1 / 6);

  private async live(): Promise<Entry[]> {
    const all = await this.ctx.storage.list<Entry>();
    const now = Date.now();
    const alive: Entry[] = [];
    for (const [key, e] of all) {
      if (now - e.at > EXPIRE_MS) void this.ctx.storage.delete(key);
      else alive.push(e);
    }
    return alive;
  }

  /** Picks an unused code and reserves it. Null: `ip` is hosting too often. */
  async allocate(game: string, ip = ''): Promise<string | null> {
    if (!this.hosts.take(ip)) return null;
    const taken = new Set((await this.live()).map((e) => e.code));
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O, easy to read out loud
    let code: string;
    do {
      code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
    } while (taken.has(code));
    await this.reportParty({ code, game, host: '?', players: 0, max: 0, open: true });
    return code;
  }

  async reportParty(info: PartyInfo): Promise<void> {
    await this.ctx.storage.put(info.code, { ...info, at: Date.now() } satisfies Entry);
  }

  /** Rooms with someone in them (fresh reservations stay hidden). */
  async listParties(): Promise<PartyInfo[]> {
    return (await this.live()).filter((e) => e.players > 0).map(({ at: _at, ...info }) => info);
  }

  async remove(code: string): Promise<void> {
    await this.ctx.storage.delete(code);
  }

  async has(code: string): Promise<boolean> {
    return (await this.live()).some((e) => e.code === code);
  }
}
