import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { readFile } from 'node:fs/promises';
import { Hono } from 'hono';
import { DAY_MS, dayKey, normalizeWord, resultGrid, suggestion, validateMove, validatePath } from '../src/server/puzzle.ts';

const app = new Hono();
const puzzle = { day: dayKey(), start: 'cold', target: 'warm', optimal: 4, suggestedBy: 'wordmoth' };
const username = 'preview_climber';
let startedAt;
let result;
let shared = false;
let suggested = false;
const leaders = () => [
  { username: 'wordmoth', steps: 4, elapsedMs: 74_000 },
  { username: 'rung_runner', steps: 5, elapsedMs: 92_000 },
  ...(result ? [{ username, ...result }] : []),
].sort((a, b) => a.steps - b.steps || a.elapsedMs - b.elapsedMs);

app.get('/api/daily', (c) => c.json({
  puzzle, username, ranked: true, startedAt, result, streak: result ? 4 : 3, leaders: leaders(), canShare: !shared,
}));
app.post('/api/start', (c) => c.json({ startedAt: startedAt ??= Date.now() }));
app.post('/api/move', async (c) => {
  const { path, word } = await c.req.json();
  const next = normalizeWord(word);
  const error = validateMove(path.at(-1), next, path);
  return error ? c.json({ error }, 400) : c.json({ word: next });
});
app.post('/api/finish', async (c) => {
  const { path } = await c.req.json();
  if (!startedAt || !validatePath(puzzle, path)) return c.json({ error: 'Invalid ladder.' }, 400);
  result ??= { steps: path.length - 1, elapsedMs: Date.now() - startedAt, grid: resultGrid(path, puzzle.target) };
  return c.json({ result, leaders: leaders(), streak: 4, canShare: !shared });
});
app.post('/api/suggest', async (c) => {
  const { start, target } = await c.req.json();
  if (!suggestion(start, target)) return c.json({ error: 'Use two dictionary words of the same length, 2–8 moves apart.' }, 400);
  if (suggested) return c.json({ error: 'You already suggested a ladder today.' }, 409);
  suggested = true;
  return c.json({ day: dayKey(Date.now() + DAY_MS) });
});
app.post('/api/share', (c) => {
  if (!result || shared) return c.json({ error: 'No shareable result.' }, 409);
  shared = true;
  return c.json({ url: '/preview-comment' });
});
app.get('/preview-comment', (c) => c.text(`Local preview only — no Reddit comment was posted.\n\nu/${username}\n${result?.grid ?? ''}`));

for (const [path, file] of [['/', 'splash.html'], ['/splash.html', 'splash.html'], ['/game.html', 'game.html']]) {
  app.get(path, async (c) => c.html((await readFile(`dist/client/${file}`, 'utf8'))
    .replace('<head>', '<head><meta name="karma-local-preview" content="true">')));
}
app.use('/*', serveStatic({ root: './dist/client' }));
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: Number(process.env.PORT ?? 4173) }, ({ port }) => {
  console.log(`Karma Ladder local preview: http://127.0.0.1:${port}/`);
});
