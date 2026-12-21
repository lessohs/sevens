import type { GameApi } from '../types.ts';
import detective from './detective.svg';
import {
  dayNumber,
  guessesPerHint,
  practiceIds,
  nextPractice,
  puzzleFor,
  fresh,
  restore,
  reveal,
  play,
  result,
  finished,
  stats,
  points,
  type Round,
} from './game.ts';
import { temperature, reaction, levels } from './temperature.ts';
import { cards, draw, endlessPuzzle, loadMatches, resume, type Session } from './endless.ts';
import neighbourUrl from './neighbours.txt?url';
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
const endlessKey = 'blurble:endless:1';
const endlessId = -1;
const practiceKey = 'blurble:practice:1';
function read(storageKey = key): Record<number, Round> {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    const rounds: Record<number, Round> = {};
    for (const [id, data] of Object.entries(stored)) {
      const restored = restore(data);
      if (restored && Number.isInteger(Number(id))) rounds[Number(id)] = restored;
    }
    return rounds;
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
  const practice = read(practiceKey);
  let ids = practiceIds(day);
  let selected: number | undefined;
  let lastPractice: number | undefined;
  let round = history[day] ?? fresh();
  let saved = true;
  let session: Session;
  const abort = new AbortController();
  function persistSession() {
    try {
      localStorage.setItem(endlessKey, JSON.stringify(session));
    } catch {
      saved = false;
    }
  }
  function startEndless() {
    if (!session) {
      try {
        session = resume(localStorage.getItem(endlessKey));
      } catch {
        session = draw();
        saved = false;
      }
      persistSession();
      fetch(neighbourUrl, { signal: abort.signal })
        .then((response) => (response.ok ? response.text() : ''))
        .then(loadMatches)
        .catch(() => {}); // Built-in associations work offline.
    }
    select(endlessId);
  }
  function advance() {
    session = draw(session);
    persistSession();
    select(endlessId);
  }
  function activePuzzle() {
    return selected === endlessId ? endlessPuzzle(session.current) : puzzleFor(selected ?? day);
  }
  page.innerHTML = `
 <div class="sky" aria-hidden="true"></div>
 <header>
 <button class="back" aria-label="Back to Arcade">${icon('back')}<span>Arcade</span></button>
 <div class="tools"><button aria-label="Statistics">${icon('stats')}</button><button aria-label="How to play">${icon('help')}</button></div>
 </header>
 <section>
 <h1 aria-label="Blurble">${[...'Blurble'].map((l) => '<span>' + l + '</span>').join('')}</h1>
 <nav aria-label="Game mode"><button class="daily">Daily</button><button class="practice">Practice</button></nav>
 <div class="date"></div>
 <div class="theme"><div class="label">${icon('spark')} Theme riddle</div><h2></h2><img alt="" src="${detective}"><span class="mood" aria-hidden="true"></span></div>
 <div class="play"></div>
 <div class="warning"></div>
 </section>
 <dialog aria-labelledby="blurble-title"></dialog>`;
  const get = <T extends HTMLElement = HTMLElement>(s: string) => page.querySelector<T>(s)!;
  const panel = get('.play');
  const dialog = get<HTMLDialogElement>('dialog');
  function select(id?: number) {
    dialog.close();
    selected = id;
    if (id !== undefined) lastPractice = id;
    round = id === endlessId ? session.round : ((id === undefined ? history[day] : practice[id]) ?? fresh());
    page.scrollTop = 0;
    render();
  }
  function picker() {
    const count = ids.filter((id) => practice[id]?.won).length;
    modal(
      'Practice',
      `<button class="infinite">∞ ${session ? 'Resume' : 'Play'} Endless</button>
      <div class="pool">${cards.size.toLocaleString('en-US')} nouns · shuffled without repeats</div>
      <p class="classic">Classic · ${count} of ${ids.length} solved</p>
      <div class="slots">${ids
        .map((id, i) => {
          const r = practice[id];
          const state =
            !r || (!r.guesses.length && r.hints === 1)
              ? 'New'
              : r.won
                ? 'Solved'
                : finished(r)
                  ? 'Missed'
                  : 'Started';
          return `<button class="${state}" aria-label="Puzzle ${i + 1}, ${state}" aria-current="${selected === id}">${i + 1}</button>`;
        })
        .join('')}</div><div class="legend"><span>Started</span><span>Solved</span><span>Missed</span></div>`,
    );
    get('.infinite').onclick = startEndless;
    dialog
      .querySelectorAll<HTMLButtonElement>('.slots button')
      .forEach((button, i) => (button.onclick = () => select(ids[i])));
  }
  get('.daily').onclick = () => {
    if (selected !== undefined) select();
  };
  get('.practice').onclick = () => {
    if (selected !== undefined) picker();
    else if (lastPractice !== undefined) select(lastPractice);
    else startEndless();
  };
  get('.back').onclick = () => api.exit();
  function modal(title: string, content: string) {
    dialog.innerHTML = `<button aria-label="Close">${icon('close')}</button><h2 id="blurble-title">${title}</h2>${content}`;
    dialog.querySelector('button')!.onclick = () => dialog.close();
    dialog.showModal();
  }
  get('.tools button').onclick = () => {
    modal(
      'Daily stats',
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
 <p>You get <b>${guessesPerHint} guesses per hint</b>. Blank or repeated guesses don’t count. Open the next hint whenever you like. Unused guesses don’t carry over.</p><p>The detective estimates how related your guess is to the answer and compares it with your last guess. Unfamiliar words can read as freezing.</p>
 <p>❄️ Freezing · 🧊 Cold · 🌬️ Cool · 🌤️ Mild · ☀️ Warm · 🔥 Hot · 🌋 Burning</p><p>The number shows closeness out of 100. Clear typos are corrected when you submit. Short or ambiguous guesses stay as typed.</p><p>Start at <b>100 points</b>. Only asking for another hint costs 10 points. On Hint 10, running out of guesses or revealing the answer ends the game with zero points.</p>
 <p>⬜ Hint used · 🟩 Solved · 🟪 Revealed</p><p>Daily changes at local midnight. Practice shuffles ${cards.size.toLocaleString('en-US')} Endless nouns before repeating. Expect associations, definitions and letter clues. Tap the round number to return to any Classic puzzle. Practice never affects your streak.</p>`,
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
    const next = play(round, activePuzzle(), guess);
    if (typeof next === 'string') {
      get('.feedback').textContent = next;
      return;
    }
    save(next);
    render();
    if (guess !== null && next.guesses.at(-1) !== guess.trim()) {
      get('.correction').textContent =
        'Autocorrected “' + guess.trim() + '” to “' + next.guesses.at(-1) + '”.';
    }
    if (!finished(round) && guess !== null) get(round.guessesLeft ? 'input' : '.skip').focus();
  }
  function save(next: Round) {
    if (selected === endlessId) {
      round = session.round = next;
      persistSession();
      return;
    }
    const storageKey = selected === undefined ? key : practiceKey;
    const progress = selected === undefined ? history : practice;
    const id = selected ?? day;
    round = progress[id] = next;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...read(storageKey), [id]: round }));
    } catch {
      saved = false;
    }
  }
  function clue(i: number) {
    return `<div class="clue"><b>${String(i + 1).padStart(2, '0')}</b><div>${activePuzzle().hints[i]}</div></div>`;
  }
  function render() {
    const p = activePuzzle();
    const done = finished(round);
    const n = round.hints - 1;
    const count = round.guesses.length;
    const latest = round.guesses.at(-1);
    const score = latest ? temperature(p, latest) : undefined;
    const previous = count > 1 ? temperature(p, round.guesses[count - 2]) : undefined;
    const mood = score === undefined || round.revealed ? undefined : reaction(score, previous, count - 1);
    page.dataset.heat = mood?.name ?? '';
    get('.mood').textContent = mood?.icon ?? '';
    const log = count ? `<details class="log"><summary>Guesses (${count})</summary><ol></ol></details>` : '';

    const training = selected !== undefined;
    get('.daily').setAttribute('aria-pressed', String(!training));
    get('.practice').setAttribute('aria-pressed', String(training));
    const endless = selected === endlessId;
    if (selected !== undefined) {
      const label = endless
        ? '∞ Endless #' + session.number + ' · Classic 32'
        : 'Classic ' + (ids.indexOf(selected) + 1) + ' · More practice';
      get('.date').innerHTML = `<button class="pick">${label} ▾</button>`;
      get('.pick').onclick = picker;
    } else
      get('.date').textContent =
        'Daily #' +
        day +
        '  •  ' +
        new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    get('.theme h2').textContent = p.theme;
    get('.theme .label').innerHTML = icon('spark') + (endless ? 'Theme' : 'Theme riddle');
    get('.warning').textContent = saved ? '' : 'Storage unavailable. Progress lasts until you leave.';
    if (done) {
      panel.innerHTML = `<div class="end" role="status">${round.won ? '<div class="burst" aria-hidden="true">' + Array.from({ length: 16 }, (_, i) => '<i style="--angle:' + i * 22.5 + 'deg"></i>').join('') + '</div>' : ''}<div class="label">${round.won ? 'Case closed! Hint ' + round.hints + ' · ' + points(round) + ' points' : round.guessesLeft ? 'Answer revealed · 0 points' : 'Out of guesses · 0 points'}</div>
 <h2>${p.answers[0]}</h2><div class="correction" role="status"></div>
 ${endless ? `<div class="solved">${session.solved + Number(round.won)} solved in Endless</div>` : ''}
 <div class="grid">${result(day, round).split('\n')[1]}</div>
 ${
   training
     ? `<button class="primary">Next puzzle ${icon('arrow')}</button>${endless ? '' : '<button class="again">Play again</button>'}`
     : `<button class="primary">${icon('share')} Share result</button>
 <div class="feedback" role="status"></div>
 <div>Next puzzle in <time></time></div>`
 }</div>
 ${log}<details><summary>All hints</summary>${p.hints.map((_, i) => clue(i)).join('')}</details>
 <a href="${p.source}" target="_blank" rel="noopener noreferrer">Explore ${p.answers[0]} on Wikipedia</a>`;
      if (training) {
        get('.primary').onclick = endless ? advance : () => select(nextPractice(ids, practice, selected));
        if (!endless)
          get('.again').onclick = () => {
            save(fresh());
            select(selected);
          };
      } else {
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
      }
    } else {
      const left = round.guessesLeft;
      const counter = left
        ? left + (left === 1 ? ' guess left' : ' guesses left')
        : 'No guesses left on this hint';
      panel.innerHTML = `<div class="progress">
 <div class="label">${icon('bulb')} Hint ${n + 1} <span>/ 10</span></div>
 <div class="meter" aria-hidden="true">${p.hints.map((_, i) => `<i class="${i <= n ? 'lit' : ''}"></i>`).join('')}</div>
 <strong>${100 - 10 * n} pts</strong></div>
 <div role="status">${clue(n)}</div>
 <div class="reading" role="status">${
   mood
     ? `
 <div class="heathead"><strong>${mood.icon} ${mood.name} · ${score}</strong><span class="tried"></span><b>${mood.trend}</b></div>
 <div class="scale" aria-hidden="true">${levels
   .slice(0, -1)
   .map((_, i) => `<i class="${mood.level >= i ? 'on' : ''}"></i>`)
   .join('')}</div>
 <div class="remark">${mood.line}</div>`
     : 'I’ll tell you if you’re getting warmer!'
 }</div>
 <div class="correction" role="status"></div>
 <div class="attempts" role="status" data-low="${left <= 1}">
 <span aria-hidden="true">${Array.from({ length: guessesPerHint }, (_, i) => `<i class="${i < left ? 'available' : ''}"></i>`).join('')}</span>${counter}
 </div>
 ${
   left
     ? `<form><input autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Your guess" placeholder="Type your guess…" maxlength="70" enterkeyhint="go">
 <button class="primary">Guess ${icon('arrow')}</button></form>`
     : ''
 }
 <div class="feedback" role="status"></div>
 <div class="below">${n < 9 ? `<button class="skip${left ? '' : ' primary'}">Next hint · −10 pts ${icon('skip')}</button>` : '<button class="giveup">Reveal answer · 0 pts</button>'}${endless ? '<button class="pass">Skip noun »</button>' : ''}</div>
 ${log}
 ${
   n
     ? `<details open><summary>Previous hints (${n})</summary>${p.hints
         .slice(0, n)
         .map((_, i) => clue(n - i - 1))
         .join('')}</details>`
     : ''
 }`;
      if (endless) get('.pass').onclick = advance;
      if (latest) get('.tried').textContent = latest;
      if (left)
        get('form').onsubmit = (e) => {
          e.preventDefault();
          turn(get<HTMLInputElement>('input').value);
        };
      if (n < 9) get('.skip').onclick = () => turn(null);
      else
        get('.giveup').onclick = () => {
          modal(
            'Reveal answer?',
            '<p>You still have a chance to earn 10 points. Revealing ends this puzzle with zero points.</p><button class="confirm">Reveal answer</button>',
          );
          get('.confirm').onclick = () => {
            dialog.close();
            save(reveal(round));
            render();
          };
        };
    }
    if (count) {
      const details = get<HTMLDetailsElement>('.log');
      details.ontoggle = () => {
        const list = details.querySelector('ol')!;
        if (!details.open || list.childElementCount) return;
        for (const guess of [...round.guesses].reverse()) {
          const entry = document.createElement('li');
          const value = temperature(p, guess);
          const heat = reaction(value);
          entry.textContent = heat.icon + ' ' + heat.name + ' ' + value + ' · ' + guess;
          list.append(entry);
        }
      };
    }
  }
  function resetDay() {
    const today = dayNumber(new Date());
    if (today === day) return false;
    day = today;
    ids = practiceIds(day);
    if (selected === endlessId) return false;
    if (lastPractice !== undefined && lastPractice !== endlessId && !ids.includes(lastPractice))
      lastPractice = undefined;
    select(selected === undefined ? undefined : (lastPractice ?? nextPractice(ids, practice)));
    return true;
  }
  function countdown() {
    if (selected !== undefined || !finished(round)) return;
    const now = new Date();
    const s = Math.ceil((new Date(now).setHours(24, 0, 0, 0) - now.getTime()) / 1000);
    get('time').textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map((v) => String(v).padStart(2, '0'))
      .join(':');
  }
  function onStorage(e: StorageEvent) {
    if (e.key === endlessKey && e.newValue && session) {
      session = resume(e.newValue);
      if (selected === endlessId) {
        round = session.round;
        render();
      }
      return;
    }
    if (e.key !== key && e.key !== practiceKey) return;
    const latest = read(e.key);
    Object.assign(e.key === key ? history : practice, latest);
    if ((selected === undefined) !== (e.key === key)) return;
    const update = latest[selected ?? day];
    if (
      update &&
      (selected !== undefined ||
        (update.guesses.length + update.hints >= round.guesses.length + round.hints && !finished(round)))
    ) {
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
    abort.abort();
    clearInterval(timer);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('keydown', escape, true);
    page.remove();
  };
}
