import { canRunAsUser, navigateTo, requestExpandedMode } from '@devvit/web/client';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { Daily, Puzzle, Result } from '../shared/api.ts';
import './style.css';

const inline = document.body.dataset.view === 'inline';
const preview = document.querySelector('meta[name="karma-local-preview"]') !== null;

async function api<T>(route: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/${route}`, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'Something went wrong. Try again.');
  return data;
}

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
const scoreTime = (ms: number) => `${clock(ms)}.${Math.floor(ms / 100) % 10}`;
const displayDay = (day: string) => new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
}).format(new Date(day));
const message = (error: unknown) => error instanceof Error ? error.message : 'Try again.';
const storageKey = ({ puzzle, username }: Daily) => `karma:${puzzle.day}:${puzzle.start}:${puzzle.target}:${username ?? 'practice'}`;

function restore(daily: Daily): string[] {
  try {
    const path: unknown = JSON.parse(sessionStorage.getItem(storageKey(daily)) ?? 'null');
    if (Array.isArray(path) && path[0] === daily.puzzle.start && path.every((word) => typeof word === 'string')) {
      return path;
    }
  } catch { /* Storage is optional in the Reddit webview. */ }
  return [daily.puzzle.start];
}

function Tiles({ word, previous, goal = false }: { word: string; previous?: string; goal?: boolean }) {
  return <span className={`tiles ${goal ? 'goal' : ''}`} aria-label={word.toUpperCase()}>
    {[...word].map((letter, i) => <span aria-hidden="true" className={previous && letter !== previous[i] ? 'changed' : ''} key={i}>{letter}</span>)}
  </span>;
}

function Masthead({ puzzle }: { puzzle?: Puzzle }) {
  return <header className="mast">
    <div className="identity"><span className="mark" aria-hidden="true"><i /><i /><i /></span><span>KARMA <b>LADDER</b></span></div>
    <span className="date"><i /> {puzzle ? displayDay(puzzle.day) : 'Daily'}<span> UTC</span></span>
  </header>;
}

function Credit({ puzzle }: { puzzle: Puzzle }) {
  return puzzle.suggestedBy
    ? <p className="credit"><span aria-hidden="true">✦</span> {puzzle.day === new Date().toISOString().slice(0, 10) ? 'Today’s' : 'This'} ladder by <strong>u/{puzzle.suggestedBy}</strong></p>
    : null;
}

function Welcome({ daily, start, busy }: { daily: Daily; start: () => void; busy: boolean }) {
  const { puzzle } = daily;
  function expand(event: MouseEvent<HTMLButtonElement>) {
    if (preview) window.location.assign('./game.html');
    else requestExpandedMode(event.nativeEvent, 'game');
  }
  return <section className="welcome">
    <div className="hero-copy">
      <p className="eyebrow">// THE DAILY WORD CLIMB</p>
      <h1>One letter.<br /><em>One rung.</em></h1>
      <p>Change one letter at a time. Make a real word at every rung.</p>
    </div>
    <div className="route" aria-label={`Today's route: ${puzzle.start} to ${puzzle.target}`}>
      <div><span className="caption">01 / START</span><Tiles word={puzzle.start} /></div>
      <div className="route-riser" aria-hidden="true"><span /><span /><span /></div>
      <div><span className="caption">02 / TARGET</span><Tiles word={puzzle.target} goal /></div>
    </div>
    <div className="welcome-actions">
      {inline
        ? <><button className="primary" onClick={expand}>{daily.result ? 'View result' : 'Play the ladder'} <span aria-hidden="true">↗</span></button>
          {!daily.result && <button className="quiet" disabled={busy} onClick={start}>Play inline</button>}</>
        : <button className="primary" onClick={start} disabled={busy}>{busy ? 'Starting…' : 'Start climbing'} <span aria-hidden="true">↑</span></button>}
      <span className="target-note">{puzzle.optimal} moves is the shortest path</span>
    </div>
    <Credit puzzle={puzzle} />
  </section>;
}

function Standings({ daily, compact = false }: { daily: Daily; compact?: boolean }) {
  if (!daily.leaders.length) return <p>No finishes yet. Set the first score!</p>;
  const leaders = compact ? daily.leaders.slice(0, 3) : daily.leaders;
  return <ol className="board">{leaders.map((row, index) => <li key={row.username} className={row.username === daily.username ? 'your-row' : ''}>
    <span className="rank" aria-label={`Rank ${index + 1}`}>{String(index + 1).padStart(2, '0')}</span>
    <strong>u/{row.username}</strong>
    <span className="board-score"><b>{row.steps}</b> moves <span>· {scoreTime(row.elapsedMs)}</span></span>
  </li>)}</ol>;
}

function ResultGrid({ grid }: { grid: string }) {
  return <div className="result-grid" role="img" aria-label="Spoiler-free grid. Green squares mark letters matching the target.">
    {grid.split('\n').map((line, index) => <div key={index} aria-hidden="true">
      {line === '⋯' ? line : [...line].map((cell, column) =>
        <span key={column} className={cell === '🟩' ? 'match' : ''} />
      )}
    </div>)}
  </div>;
}

function PlayedResult({ daily, result, share, busy, sharedUrl }: {
  daily: Daily; result: Result; share: (event: MouseEvent<HTMLButtonElement>) => void; busy: boolean; sharedUrl?: string;
}) {
  const [confirm, setConfirm] = useState(false);
  const over = result.steps - daily.puzzle.optimal;
  return <section className="result-card" aria-labelledby="result-title" tabIndex={-1}>
    <div className="result-copy">
      <p className="eyebrow">// CLIMB COMPLETE</p>
      <h1 id="result-title">You made it<span>.</span></h1>
      <p className="badge"><span aria-hidden="true">✦</span> {over === 0 ? 'Perfect climb · shortest path' : `+${over} ${over === 1 ? 'move' : 'moves'} over the shortest path`}</p>
      <div className="result-layout">
        <ResultGrid grid={result.grid} />
        <dl className="metrics">
          <div><dt>Moves</dt><dd>{result.steps}<small> / {daily.puzzle.optimal} best</small></dd></div>
          <div><dt>Time</dt><dd>{scoreTime(result.elapsedMs)}</dd></div>
          <div><dt>Streak</dt><dd>{daily.streak}<small> day{daily.streak === 1 ? '' : 's'}</small></dd></div>
        </dl>
      </div>
      {!daily.ranked && !daily.username && <p className="muted">Practice only. Sign in for ranked play.</p>}
      {daily.canShare && (confirm
        ? <div className="share">
          <p>Post this grid as <strong>u/{daily.username}</strong> in the pinned score thread? Your username will be visible.</p>
          <button className="primary" disabled={busy} onClick={share}>{busy ? 'Posting…' : 'Post my score'}</button>
          <button className="quiet" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
        </div>
        : <button className="primary" onClick={() => setConfirm(true)}>Share result <span aria-hidden="true">↗</span></button>)}
      {sharedUrl && <button className="quiet" onClick={() => preview ? window.location.assign(sharedUrl) : navigateTo(sharedUrl)}>View posted score ↗</button>}
      {!sharedUrl && !daily.canShare && daily.ranked && <p className="muted">Scores can only be shared once, from the daily post’s pinned thread.</p>}
    </div>
    <aside className="result-board" aria-labelledby="standings-title">
      <p className="eyebrow">// THE COMMUNITY</p>
      <h2 id="standings-title">Top climbs</h2>
      <Standings daily={daily} compact />
      <p className="muted">Fewest moves first. Fastest time breaks ties.</p>
      <Credit puzzle={daily.puzzle} />
    </aside>
  </section>;
}

function Extras({ daily, heading }: { daily: Daily; heading: string }) {
  const [tab, setTab] = useState<'board' | 'suggest'>();
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setWorking(true);
    setNotice('');
    try {
      const { day } = await api<{ day: string }>('suggest', { start: values.get('start'), target: values.get('target') });
      setNotice(`Queued for ${displayDay(day)} (UTC). Thanks for making the next climb!`);
      form.reset();
    } catch (error) {
      setNotice(message(error));
    } finally {
      setWorking(false);
    }
  }
  return <section className="extras" aria-label="Community">
    <div className="extras-nav">
      <button aria-expanded={tab === 'board'} onClick={() => setTab(tab === 'board' ? undefined : 'board')}>{heading}</button>
      <button aria-expanded={tab === 'suggest'} onClick={() => setTab(tab === 'suggest' ? undefined : 'suggest')}>Suggest a ladder</button>
    </div>
    {tab === 'board' && <div className="extras-body">
      <p>Fewest moves first, then fastest time.</p>
      <Standings daily={daily} />
    </div>}
    {tab === 'suggest' && <div className="extras-body">
      <p>Pick two four- or five-letter words of the same length. We check that they are 2–8 moves apart.</p>
      <p>If your ladder goes live, your Reddit username appears next to it.</p>
      {daily.username ? <form className="suggest" onSubmit={submit}>
        <label>Start <input name="start" required minLength={4} maxLength={5} pattern="[A-Za-z]{4,5}" /></label>
        <label>Target <input name="target" required minLength={4} maxLength={5} pattern="[A-Za-z]{4,5}" /></label>
        <button type="submit" className="primary" disabled={working}>{working ? 'Checking…' : 'Queue ladder'}</button>
      </form> : <p>Sign in to suggest a ladder.</p>}
      <p role="status">{notice}</p>
    </div>}
  </section>;
}

function App() {
  const [daily, setDaily] = useState<Daily>();
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [path, setPath] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [startAt, setStartAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [practiceResult, setPracticeResult] = useState<Result>();
  const [sharedUrl, setSharedUrl] = useState<string>();
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    api<Daily>('daily').then((data) => {
      if (!active) return;
      setDaily(data);
      setPath(restore(data));
    }).catch((cause) => { if (active) setLoadError(message(cause)); });
    return () => { active = false; };
  }, [reload]);

  const result = daily?.result ?? practiceResult;
  useEffect(() => {
    if (playing && result) document.querySelector<HTMLElement>('.result-card')?.focus();
  }, [playing, result]);

  useEffect(() => {
    if (!playing || result) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [playing, result]);

  function updatePath(next: string[]) {
    setPath(next);
    if (!daily) return;
    try {
      sessionStorage.setItem(storageKey(daily), JSON.stringify(next));
    } catch { /* Continue if storage is unavailable. */ }
  }

  async function start() {
    if (!daily || busy) return;
    setBusy(true);
    setError('');
    try {
      const { startedAt } = daily.ranked ? await api<{ startedAt: number }>('start', {}) : { startedAt: Date.now() };
      setStartAt(startedAt);
      setNow(Date.now());
      setPlaying(true);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function finish(next: string[]) {
    if (!daily) return;
    if (daily.ranked) {
      const data = await api<Pick<Daily, 'result' | 'leaders' | 'streak' | 'canShare'>>('finish', { path: next });
      setDaily({ ...daily, ...data });
    } else {
      setPracticeResult({
        steps: next.length - 1,
        elapsedMs: Date.now() - startAt,
        grid: next.slice(-9).map((word) =>
          [...word].map((letter, i) => letter === daily.puzzle.target[i] ? '🟩' : '⬛').join('')
        ).join('\n'),
      });
    }
  }

  async function move(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!daily || busy) return;
    setBusy(true);
    setError('');
    try {
      if (path.at(-1) === daily.puzzle.target) {
        await finish(path);
      } else {
        const { word } = await api<{ word: string }>('move', { path, word: input });
        const next = [...path, word];
        updatePath(next);
        setInput('');
        if (word === daily.puzzle.target) await finish(next);
      }
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
      field.current?.focus();
    }
  }

  async function share(event: MouseEvent<HTMLButtonElement>) {
    if (!daily || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!preview && !(await canRunAsUser(event.nativeEvent))) {
        throw new Error('Reddit permission is needed to post as you. No score was shared.');
      }
      const { url } = await api<{ url: string }>('share', {});
      setDaily({ ...daily, canShare: false });
      setSharedUrl(url);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return <main className="shell">
    <Masthead puzzle={daily?.puzzle} />
    {!daily && <div className="loading" role="status">
      {loadError ? <><p>Couldn’t load today’s ladder.</p><button className="primary" onClick={() => { setLoadError(''); setReload(reload + 1); }}>Try again</button></> : 'Finding today’s ladder…'}
    </div>}
    {daily && <>
      {result && !(!playing && inline)
        ? <PlayedResult daily={daily} result={result} share={share} busy={busy} sharedUrl={sharedUrl} />
        : !playing
          ? <><Welcome daily={daily} start={start} busy={busy} />
            {!inline && <div className="example"><span>EXAMPLE</span> B<span className="example-letter">I</span>KE <span aria-hidden="true">→</span> B<span className="example-letter">A</span>KE <small>Swap a letter without moving the others.</small></div>}
          </>
          : <section className="play" aria-labelledby="play-title">
            <div className="play-head">
              <div><p className="eyebrow">// THE ASCENT</p><h1 id="play-title">Climb to <em>{daily.puzzle.target.toUpperCase()}</em></h1></div>
              <div className="time" aria-label="Elapsed time">{clock(Math.max(0, now - startAt))}</div>
            </div>
            <div className="play-meta">
              <span><strong>{path.length - 1}</strong> {path.length === 2 ? 'move' : 'moves'} · {daily.puzzle.optimal} best</span>
              <Credit puzzle={daily.puzzle} />
            </div>
            <span className="sr-only" role="status">Current word: {path.at(-1)}. Moves: {path.length - 1}.</span>
            <div className="rungs" aria-label="Ladder so far">
              {path.map((word, index) => <div className="rung" key={word}>
                <span className="rung-index">{String(index).padStart(2, '0')}</span>
                <Tiles word={word} previous={path[index - 1]} goal={word === daily.puzzle.target} />
                {index === path.length - 1 && <span className="rung-label">CURRENT</span>}
              </div>)}
            </div>
            <form onSubmit={move} className="move">
              {path.at(-1) === daily.puzzle.target
                ? <button className="primary" disabled={busy}>Save result</button>
                : <>
                  <label htmlFor="next-word">Change one letter</label>
                  <div>
                    <input ref={field} id="next-word" placeholder={path.at(-1)?.toUpperCase()} value={input}
                      onChange={(event) => setInput(event.target.value)} autoComplete="off" autoCorrect="off"
                      spellCheck={false} required maxLength={daily.puzzle.start.length}
                      minLength={daily.puzzle.start.length} pattern="[A-Za-z]{4,5}" />
                    <button className="primary" type="submit" disabled={busy}>Add rung ↑</button>
                  </div>
                  <button type="button" className="quiet undo" disabled={path.length <= 1 || busy}
                    onClick={() => { updatePath(path.slice(0, -1)); setInput(''); setError(''); field.current?.focus(); }}>↶ Undo last rung</button>
                </>}
            </form>
            {!daily.ranked && <p className="muted">Practice climb · not ranked</p>}
          </section>}
      {error && <p className="error" role="alert">{error}</p>}
      {(!playing || result) && (!inline || playing) && <Extras daily={daily} heading={result ? 'Full leaderboard' : 'Leaderboard'} />}
    </>}
    <footer><span>NEW LADDER AT 00:00 UTC</span><span aria-hidden="true">▰ ▰ ▰</span></footer>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
