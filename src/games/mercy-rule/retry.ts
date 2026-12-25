/** Tries a download again after a short wait, so one hiccup in the connection doesn't cost anyone the game. */
export async function retry<T>(get: () => Promise<T>, waits = [400, 1200, 2500]): Promise<T> {
  for (const wait of waits) {
    try { return await get(); } catch { await new Promise((r) => setTimeout(r, wait)); }
  }
  return get();
}

/** The whole file, or an error (a plain `fetch` counts "not found" as a success). */
export const file = (u: string): Promise<ArrayBuffer> => retry(async () => { const r = await fetch(u); if (!r.ok) throw new Error(`Could not load ${u}`); return r.arrayBuffer(); });
