// Crews: a handful of friends sharing one board per event, found by a code. What the browser and the server both need to
// know. Nobody signs in: a player is a public id and a secret key their browser made up, so nobody can post as them.

export const CREW = { code: 5, members: 30, boards: 40, days: 7, name: 16, blob: 60_000 } as const;

/** No I or O: easy to read out loud. */
export const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const isCrewCode = (v: unknown): v is string => typeof v === 'string' && v.length === CREW.code && [...v].every((c) => LETTERS.includes(c));
export const isPlayerId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{8}$/.test(v);
export const isPlayerKey = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{24}$/.test(v);
export const isBoard = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9-]{1,32}$/.test(v);
/** `day-12` boards are distances (more is better, and only the last few days are kept); every other board is a time. */
export const dayBoard = (b: string): number => (/^day-\d{1,6}$/.test(b) ? Number(b.slice(4)) : NaN);
export const beats = (board: string, a: number, b: number) => (Number.isNaN(dayBoard(board)) ? a < b : a > b);
/** Short, and nothing in it that isn't meant to be seen. (Shown with textContent only.) */
export const cleanName = (v: unknown) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').trim().slice(0, CREW.name).trim() || 'PILOT';

export interface CrewRow {
  id: string;
  v: number;
  /** There's a recording of it to race. */
  ghost: boolean;
}
export interface CrewInfo {
  code: string;
  members: { id: string; name: string }[];
  /** Best first. */
  boards: Record<string, CrewRow[]>;
}
export interface Player {
  id: string;
  key: string;
  name: string;
}
