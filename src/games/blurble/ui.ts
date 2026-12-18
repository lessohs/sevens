import type { GameApi } from '../types.ts';
import detective from './detective.svg';
import { dayNumber, puzzleFor, fresh, play, result, finished, stats, points, type Round } from './game.ts';
import './style.css';

const paths = {
  back: 'M20 12H4m7-7-7 7 7 7',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.1',
  stats: 'M3 20V10h6v10zM9 20V4h6v16zM15 20v-7h6v7z',
  skip: 'm5 6 6 6-6 6m8-12 6 6-6 6',
  spark: 'M9 3Q10 12 17 12 10 13 9 21 8 13 1 12 8 11 9 3ZM19 2v6m-3-3h6m-3 11v5m-2.5-2.5h5',
  bulb: 'M9 17c0-3-4-4-4-9a7 7 0 1 1 14 0c0 5-4 6-4 9zM10 21h4M12 17v-6m-2-2 2 2 2-2',
  close: 'M5 5l14 14M5 19 19 5',
  share: 'M12 15V2m-5 5 5-5 5 5M6 11H3v10h18V11h-3',
};
const icon = (name: keyof typeof paths) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
const key = 'blurble:1';
function read(): Record<number, Round> {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    return Object.fromEntries(
      Object.entries(stored).filter(([, value]) => {
        const r = value as Round;
        return (
          r &&
          typeof r.won === 'boolean' &&
          Array.isArray(r.turns) &&
          r.turns.length <= 10 &&
          r.turns.every((t) => typeof t === 'string')
        );
      }),
    ) as Record<number, Round>;
  } catch {
    return {};
  }
}

export function mount(root: HTMLElement, api: GameApi) {
  const page = document.createElement('div');
  page.className = 'blurble';
  root.append(page);
  const history = read();
  let day = dayNumber(new Date());
  let round = history[day] ?? fresh();
  let saved = true;
  page.innerHTML = `
 <div class="sky" aria-hidden="true"></div>
 <header>
 <button class="back" aria-label="Back to Arcade">${icon('back')}<span>Arcade</span></button>
 <div class="tools"><button aria-label="Statistics">${icon('stats')}</button><button aria-label="How to play">${icon('help')}</button></div>
 </header>
 <section>
 <h1 aria-label="Blurble">${[...'Blurble'].map((l) => '<span>' + l + '</span>').join('')}</h1>
 <div class="date"></div>
 <div class="theme"><div class="label">${icon('spark')} Theme riddle</div><h2></h2><img alt="" src="${detective}"></div>
 <div class="play"></div>
 <div class="warning"></div>
 </section>
 <dialog aria-labelledby="blurble-title"></dialog>`;
  const get = <T extends HTMLElement = HTMLElement>(s: string) => page.querySelector<T>(s)!;
  const panel = get('.play');
  const dialog = get<HTMLDialogElement>('dialog');
  get('.back').onclick = () => api.exit();
  function modal(title: string, content: string) {
    dialog.innerHTML = `<button aria-label="Close">${icon('close')}</button><h2 id="blurble-title">${title}</h2>${content}`;
    dialog.querySelector('button')!.onclick = () => dialog.close();
    dialog.showModal();
  }
  get('.tools button').onclick = () => {
    modal(
      'Your stats',
      `<div class="numbers">${Object.entries(stats(history, day))
        .map(([label, value]) => `<div><strong>${value}</strong>${label}</div>`)
        .join('')}</div><p>Streak counts consecutive days solved. Scores are saved in this browser.</p>`,
    );
  };
  get('.tools button:last-child').onclick = () =>
    modal(
      'How to play',
      `
 <p>Find today’s mystery noun. It could be a thing, a place or a living creature. The answer can be more than one word.</p>
 <p>The theme riddle and first hint are free. Each miss or skip reveals a clearer hint. You get one guess per hint.</p>
 <p>Solve on Hint 1 for <b>100 points</b>. Each new hint costs 10 points. Hint 10 is your last shot.</p>
 <p>🟪 Miss · ⬜ Skip · 🟩 Solved</p><p>A new puzzle arrives at local midnight.</p>`,
    );
  function escape(e: KeyboardEvent) {
    if (dialog.open && e.key === 'Escape') {
      e.stopImmediatePropagation();
      e.preventDefault();
      dialog.close();
    }
  }
  window.addEventListener('keydown', escape, true);

  function turn(guess: string | null) {
    if (resetDay()) return;
    const next = play(round, day, guess);
    if (typeof next === 'string') {
      get('.feedback').textContent = next;
      return;
    }
    round = history[day] = next;
    try {
      localStorage.setItem(key, JSON.stringify({ ...read(), [day]: round }));
    } catch {
      saved = false;
    }
    render();
    if (!finished(round)) {
      get('.feedback').textContent =
        guess === null ? 'Skipped. Here’s your next hint.' : 'Not quite! Try this hint.';
      if (guess !== null) get('input').focus();
    }
  }
  function clue(i: number) {
    return `<div class="clue"><b>${String(i + 1).padStart(2, '0')}</b><div>${puzzleFor(day).hints[i]}<small data-turn="${i}"></small></div></div>`;
  }
  function render() {
    const p = puzzleFor(day);
    const done = finished(round);
    const n = round.turns.length;
    get('.date').textContent =
      'Daily #' +
      day +
      '  •  ' +
      new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    get('.theme h2').textContent = p.theme;
    get('.warning').textContent = saved ? '' : 'Storage unavailable. Progress lasts until you leave.';
    if (done) {
      panel.innerHTML = `<div class="end" role="status">${round.won ? '<div class="burst" aria-hidden="true">' + Array.from({ length: 16 }, (_, i) => '<i style="--angle:' + i * 22.5 + 'deg"></i>').join('') + '</div>' : ''}<div class="label">${round.won ? 'Solved in ' + n + '/10 · ' + points(round) + ' points' : 'Out of hints · 0 points'}</div>
 <h2>${p.answers[0]}</h2>
 <div class="grid">${result(day, round).split('\n')[1]}</div>
 <button class="primary">${icon('share')} Share result</button>
 <div class="feedback" role="status"></div>
 <div>Next puzzle in <time></time></div></div>
 <details><summary>All hints & guesses</summary>${p.hints.map((_, i) => clue(i)).join('')}</details>
 <a href="${p.source}" target="_blank" rel="noopener noreferrer">Explore ${p.answers[0]} on Wikipedia</a>`;
      countdown();
      get('.primary').onclick = async () => {
        const text = result(day, round) + '\n' + location.origin + '/play/blurble';
        const feedback = get('.feedback');
        try {
          if (navigator.share) {
            await navigator.share({ text });
            return;
          }
          await navigator.clipboard.writeText(text);
          feedback.textContent = 'Result copied!';
        } catch (error) {
          if ((error as Error).name === 'AbortError') return;
          const box = document.createElement('textarea');
          box.readOnly = true;
          box.value = text;
          box.setAttribute('aria-label', 'Copy your result');
          feedback.replaceChildren(box);
          box.select();
        }
      };
    } else {
      panel.innerHTML = `<div class="progress">
 <div class="label">${icon('bulb')} Hint ${n + 1} <span>/ 10</span></div>
 <div class="meter" aria-hidden="true">${p.hints.map((_, i) => `<i class="${i <= n ? 'lit' : ''}"></i>`).join('')}</div>
 <strong>${100 - 10 * n} pts</strong></div>
 <div role="status">${clue(n)}</div>
 <form><input autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Your guess" placeholder="Type your guess…" maxlength="70" enterkeyhint="go">
 <button class="primary">Guess ${icon('arrow')}</button></form>
 <div class="below">${n < 9 ? `<button class="skip">Skip hint ${icon('skip')}</button>` : '<strong>Last guess!</strong>'}
 <div class="feedback" role="status"></div></div>
 ${n ? `<details open><summary>Previous hints (${n})</summary>${round.turns.map((_, i) => clue(n - i - 1)).join('')}</details>` : ''}`;
      get('form').onsubmit = (e) => {
        e.preventDefault();
        turn(get<HTMLInputElement>('input').value);
      };
      if (n < 9) get('.skip').onclick = () => turn(null);
    }
    round.turns.forEach((guess, i) => {
      const el = get(`[data-turn="${i}"]`);
      el.textContent = guess ? (round.won && i === n - 1 ? 'Solved · ' : 'Miss · ') + guess : 'Skipped';
    });
  }
  function resetDay() {
    const today = dayNumber(new Date());
    if (today === day) return false;
    day = today;
    round = history[day] ?? fresh();
    dialog.close();
    page.scrollTop = 0;
    render();
    return true;
  }
  function countdown() {
    if (!finished(round)) return;
    const now = new Date();
    const s = Math.ceil((new Date(now).setHours(24, 0, 0, 0) - now.getTime()) / 1000);
    get('time').textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map((v) => String(v).padStart(2, '0'))
      .join(':');
  }
  function onStorage(e: StorageEvent) {
    if (e.key !== key) return;
    const latest = read();
    Object.assign(history, latest);
    const update = latest[day];
    if (update && update.turns.length >= round.turns.length && !finished(round)) {
      round = update;
      render();
    }
  }
  window.addEventListener('storage', onStorage);
  render();
  const timer = setInterval(() => {
    if (!resetDay()) countdown();
  }, 1000);
  return () => {
    clearInterval(timer);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('keydown', escape, true);
    page.remove();
  };
}
