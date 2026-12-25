// The site's only server code: online rooms for the games (src/games/<id> calling api.party) and crews (friends sharing
// best times, /api/crew, see crew.ts). Everything else on the site is static files that Cloudflare serves without running this (see run_worker_first in wrangler.jsonc).

import { crewApi, type Crew } from './crew.ts';
import type { Directory } from './directory.ts';
import type { PartyRoom } from './partyroom.ts';
import { isGameId } from '../shared/party.ts';

export { Crew } from './crew.ts';
export { Directory } from './directory.ts';
export { PartyRoom } from './partyroom.ts';

export interface Env {
  PARTY: DurableObjectNamespace<PartyRoom>;
  DIRECTORY: DurableObjectNamespace<Directory>;
  CREW: DurableObjectNamespace<Crew>;
}

/** Sockets must come from this site's own pages (a browser always sends Origin on a WebSocket). */
const sameOrigin = (req: Request, url: URL) => {
  const o = req.headers.get('Origin');
  if (!o) return true;
  try {
    return new URL(o).host === url.host;
  } catch {
    return false;
  }
};

const clientIp = (req: Request) => req.headers.get('CF-Connecting-IP') ?? '';

/** A guest's typed name: short, no control characters (games still show it with textContent only). */
const cleanName = (raw: string | null) => (raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 16).trim() || 'player';

/** Accepts the socket just to tell the client why it can't play. */
function refuse(message: string): Response {
  const { 0: peer, 1: ws } = new WebSocketPair();
  ws.accept();
  ws.send(JSON.stringify({ t: 'error', message }));
  ws.close(1000, 'refused');
  return new Response(null, { status: 101, webSocket: peer });
}

/** Durable Objects are created near whoever first touches them; hint at the host's region so the room is close. */
function regionHint(cf: IncomingRequestCfProperties | undefined): DurableObjectLocationHint | undefined {
  switch (cf?.continent) {
    case 'NA':
      return Number(cf.longitude) < -100 ? 'wnam' : 'enam';
    case 'EU':
      return 'weur';
    case 'AS':
      return 'apac';
    case 'OC':
      return 'oc';
    case 'SA':
      return 'sam';
    case 'AF':
      return 'afr';
  }
}

async function partySocket(req: Request<unknown, IncomingRequestCfProperties>, url: URL, env: Env): Promise<Response> {
  const kind = url.searchParams.get('kind');
  if (!isGameId(kind)) return refuse('Unknown game.');
  const dir = env.DIRECTORY.getByName(`party:${kind}`);
  const join = url.searchParams.get('code')?.toUpperCase();
  let code: string;
  let room: DurableObjectStub<PartyRoom>;
  if (join) {
    if (!(await dir.has(join))) return refuse('No room with that code.');
    code = join;
    room = env.PARTY.getByName(`${kind}:${code}`);
  } else {
    const fresh = await dir.allocate(kind, clientIp(req));
    if (!fresh) return refuse('Too many new rooms from here. Wait a minute and try again.');
    code = fresh;
    room = env.PARTY.getByName(`${kind}:${code}`, { locationHint: regionHint(req.cf) });
  }
  const target = new URL(req.url);
  target.search = new URLSearchParams({ code, kind, name: cleanName(url.searchParams.get('name')), user: '' }).toString();
  return room.fetch(new Request(target, req));
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/parties') {
      const game = url.searchParams.get('game');
      return isGameId(game) ? Response.json(await env.DIRECTORY.getByName(`party:${game}`).listParties()) : Response.json([]);
    }
    if (/^\/api\/crew(\/|$)/.test(url.pathname)) {
      if (req.method !== 'GET' && !sameOrigin(req, url)) return new Response('Bad origin', { status: 403 });
      return crewApi(req, url, env.CREW, clientIp(req));
    }
    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
      if (!sameOrigin(req, url)) return new Response('Bad origin', { status: 403 });
      if (url.searchParams.get('game') === 'party') return partySocket(req, url, env);
      return refuse('Unknown game.');
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
