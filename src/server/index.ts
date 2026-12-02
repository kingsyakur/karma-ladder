import { serve } from '@hono/node-server';
import { context, createServer, getServerPort, reddit, redis } from '@devvit/web/server';
import { Hono } from 'hono';
import type { Daily, Leader, Puzzle, Result } from '../shared/api.ts';
import { DAY_MS, dayKey, dayNumber, MAX_STEPS, normalizeWord, resultGrid, scheduledPuzzle, suggestion, validateMove, validatePath } from './puzzle.ts';

const app = new Hono();
const retention = 90 * 86_400;
const validDay = /^\d{4}-\d{2}-\d{2}$/;
const keys = {
  puzzles: 'ladders:puzzles',
  credit: (day: string) => `ladders:${day}:credit`,
  attempts: (day: string) => `ladders:${day}:attempts`,
  results: (day: string) => `ladders:${day}:results`,
  scores: (day: string) => `ladders:${day}:scores`,
  shares: (day: string) => `ladders:${day}:shares`,
  suggestions: (day: string) => `ladders:${day}:suggestions`,
  history: (user: string) => `ladders:history:${user}`,
  post: (day: string) => `ladders:${day}:post`,
  thread: (day: string) => `ladders:${day}:thread`,
  ready: (day: string) => `ladders:${day}:thread-ready`,
};

const postDay = () => {
  const day = context.postData?.day;
  return typeof day === 'string' && validDay.test(day) && Number.isFinite(dayNumber(day)) && day <= dayKey()
    ? day
    : dayKey();
};

async function puzzleFor(day: string): Promise<Puzzle> {
  const stored = await redis.hGet(keys.puzzles, day);
  if (!stored) return scheduledPuzzle(day);
  const suggestedBy = await redis.get(keys.credit(day));
  return scheduledPuzzle(day, JSON.parse(stored), suggestedBy);
}

async function leadersFor(day: string): Promise<Leader[]> {
  const members = await redis.zRange(keys.scores(day), 0, 9, { by: 'rank' });
  return members.map(({ member, score }) => ({
    username: member,
    steps: Math.floor(score / DAY_MS),
    elapsedMs: score % DAY_MS,
  }));
}

async function streakFor(user: string): Promise<number> {
  const today = dayNumber(dayKey());
  const entries = await redis.zRange(keys.history(user), today - 89, today, { by: 'score' });
  let expected = today - (entries.at(-1)?.score === today ? 0 : 1);
  let streak = 0;
  for (const entry of entries.reverse()) {
    if (entry.score !== expected--) break;
    streak++;
  }
  return streak;
}

async function recordIndexes(day: string, user: string, result: Result) {
  const history = keys.history(user);
  await Promise.all([
    redis.zAdd(keys.scores(day), { member: user, score: result.steps * DAY_MS + result.elapsedMs }),
    redis.zAdd(history, { member: day, score: dayNumber(day) }),
  ]);
  await Promise.all([
    redis.expire(keys.scores(day), retention),
    redis.expire(history, retention),
    redis.zRemRangeByScore(history, 0, dayNumber(day) - 90),
  ]);
}

app.get('/api/daily', async (c) => {
  const day = postDay();
  const username = context.username;
  const [puzzle, leaders, start, stored, streak, thread, shared, postId] = await Promise.all([
    puzzleFor(day),
    leadersFor(day),
    username ? redis.hGet(keys.attempts(day), username) : undefined,
    username ? redis.hGet(keys.results(day), username) : undefined,
    username ? streakFor(username) : 0,
    redis.get(keys.ready(day)),
    username ? redis.hGet(keys.shares(day), username) : undefined,
    redis.get(keys.post(day)),
  ]);
  return c.json<Daily>({
    puzzle,
    ...(username && { username }),
    ranked: !!username && day === dayKey(),
    ...(start && { startedAt: Number(start) }),
    ...(stored && { result: JSON.parse(stored) }),
    streak,
    leaders,
    canShare: !!(username && thread && !shared && postId === context.postId),
  });
});

app.post('/api/start', async (c) => {
  const day = postDay();
  const now = Date.now();
  if (day !== dayKey(now)) return c.json({ error: 'This ladder is archived.' }, 409);
  const username = context.username;
  if (!username) return c.json({ error: 'Sign in to start a ranked attempt.' }, 401);
  const key = keys.attempts(day);
  if (await redis.hSetNX(key, username, String(now))) {
    await redis.expire(key, retention);
    return c.json({ startedAt: now });
  }
  const startedAt = Number(await redis.hGet(key, username));
  return c.json({ startedAt });
});

app.post('/api/move', async (c) => {
  const input = await c.req.json<{ path?: unknown; word?: unknown }>().catch(() => null);
  const path = input?.path;
  const word = normalizeWord(input?.word);
  const puzzle = await puzzleFor(postDay());
  if (!Array.isArray(path) || path.length < 1 || path.length > MAX_STEPS || path[0] !== puzzle.start
    || path.some((step: unknown) => typeof step !== 'string')) {
    return c.json({ error: 'This ladder is invalid or reached its move limit.' }, 400);
  }
  const error = validateMove(path.at(-1), word, path);
  return error ? c.json({ error }, 400) : c.json({ word });
});

app.post('/api/finish', async (c) => {
  const day = postDay();
  const now = Date.now();
  if (day !== dayKey(now)) return c.json({ error: 'The daily board has closed.' }, 409);
  const username = context.username;
  if (!username) return c.json({ error: 'Sign in to save a ranked result.' }, 401);
  const input = await c.req.json<{ path?: unknown }>().catch(() => null);
  const puzzle = await puzzleFor(day);
  const path = input?.path;
  if (!validatePath(puzzle, path)) return c.json({ error: 'Invalid ladder.' }, 400);
  const startedAt = Number(await redis.hGet(keys.attempts(day), username));
  if (!Number.isFinite(startedAt) || startedAt > now) return c.json({ error: 'Start an attempt first.' }, 409);
  const key = keys.results(day);
  const proposed: Result = {
    steps: path.length - 1,
    elapsedMs: Math.min(DAY_MS - 1, now - startedAt),
    grid: resultGrid(path, puzzle.target),
  };
  const added = await redis.hSetNX(key, username, JSON.stringify(proposed));
  const result: Result = added ? proposed : JSON.parse((await redis.hGet(key, username))!);
  await Promise.all([recordIndexes(day, username, result), redis.expire(key, retention)]);
  const [leaders, streak, thread, shared, postId] = await Promise.all([
    leadersFor(day), streakFor(username), redis.get(keys.ready(day)),
    redis.hGet(keys.shares(day), username), redis.get(keys.post(day)),
  ]);
  return c.json({ result, leaders, streak, canShare: !!(thread && !shared && postId === context.postId) });
});

app.post('/api/suggest', async (c) => {
  const username = context.username;
  if (!username) return c.json({ error: 'Sign in to suggest a ladder.' }, 401);
  const input = await c.req.json<{ start?: unknown; target?: unknown }>().catch(() => null);
  const pair = suggestion(input?.start, input?.target);
  if (!pair) return c.json({ error: 'Use two dictionary words of the same length, 2–8 moves apart.' }, 400);
  const today = dayKey();
  const used = keys.suggestions(today);
  if (!(await redis.hSetNX(used, username, '1'))) {
    return c.json({ error: 'You already suggested a ladder today.' }, 409);
  }
  await redis.expire(used, 2 * 86_400);
  for (let offset = 1; offset <= 30; offset++) {
    const day = dayKey((dayNumber(today) + offset) * DAY_MS);
    if (day <= dayKey()) continue;
    if (await redis.hSetNX(keys.puzzles, day, JSON.stringify(pair))) {
      const expiration = new Date((dayNumber(day) + 90) * DAY_MS);
      await redis.set(keys.credit(day), username, { expiration });
      return c.json({ day });
    }
  }
  await redis.hDel(used, [username]);
  return c.json({ error: 'The next 30 days are full. Try again tomorrow.' }, 409);
});

app.post('/api/share', async (c) => {
  const username = context.username;
  const day = postDay();
  if (!username) return c.json({ error: 'Sign in to share your result.' }, 401);
  const [stored, thread, postId] = await Promise.all([
    redis.hGet(keys.results(day), username), redis.get(keys.ready(day)), redis.get(keys.post(day)),
  ]);
  if (!stored || !thread?.startsWith('t1_') || postId !== context.postId) {
    return c.json({ error: 'Score sharing is unavailable on this post.' }, 409);
  }
  const shared = keys.shares(day);
  if (!(await redis.hSetNX(shared, username, '1'))) {
    return c.json({ error: 'You already shared this ladder.' }, 409);
  }
  await redis.expire(shared, retention);
  const result: Result = JSON.parse(stored);
  try {
    const comment = await reddit.submitComment({
      id: thread as `t1_${string}`,
      text: `Karma Ladder · ${day} · ${result.steps} moves\n\n${result.grid.replaceAll('\n', '  \n')}`,
      runAs: 'USER',
    });
    return c.json({ url: `https://www.reddit.com${comment.permalink}` });
  } catch {
    await redis.hDel(shared, [username]);
    return c.json({ error: 'Reddit couldn’t post your comment. No score was shared.' }, 502);
  }
});

async function ensureDailyPost(day: string): Promise<string | undefined> {
  const key = keys.post(day);
  const lock = `${key}:lock`;
  const marker = crypto.randomUUID();
  await redis.set(lock, marker, { nx: true, expiration: new Date(Date.now() + 45_000) });
  if (await redis.get(lock) !== marker) return redis.get(key);
  try {
    let postId = await redis.get(key);
    if (!postId) {
      const puzzle = await puzzleFor(day);
      const post = await reddit.submitCustomPost({
        subredditName: context.subredditName,
        title: `Karma Ladder · ${day} · ${puzzle.start.toUpperCase()} → ${puzzle.target.toUpperCase()}`,
        postData: { day },
        textFallback: { text: 'Open this post in the current Reddit app or website to play Karma Ladder.' },
        runAs: 'APP',
      });
      postId = post.id;
      await redis.set(key, postId);
      console.info(`Daily ladder: https://www.reddit.com/r/${context.subredditName}/comments/${postId.slice(3)}/`);
    }
    if (!(await redis.get(keys.ready(day)))) {
      const threadKey = keys.thread(day);
      let commentId = await redis.get(threadKey);
      if (!commentId?.startsWith('t1_')) {
        const comment = await reddit.submitComment({
          id: postId as `t3_${string}`,
          text: 'How did you climb today’s ladder? Share spoiler-free scores here. Save full solutions for a spoiler-tagged reply.',
          runAs: 'APP',
        });
        commentId = comment.id;
        await redis.set(threadKey, commentId);
      }
      const comment = await reddit.getCommentById(commentId as `t1_${string}`);
      await comment.distinguish(true);
      await redis.set(keys.ready(day), commentId);
    }
    return postId;
  } finally {
    await redis.del(lock);
  }
}

app.on('POST', ['/internal/scheduler/daily', '/internal/triggers/install'], async (c) => {
  await ensureDailyPost(dayKey());
  return c.json({ status: 'success' });
});

app.post('/internal/menu/today', async (c) => {
  const day = dayKey();
  try {
    const postId = await ensureDailyPost(day);
    return c.json(postId
      ? { navigateTo: `https://www.reddit.com/r/${context.subredditName}/comments/${postId.slice(3)}/` }
      : { showToast: 'Today’s ladder is being created. Try again in a moment.' });
  } catch {
    const postId = await redis.get(keys.post(day));
    if (postId) {
      return c.json({
        navigateTo: `https://www.reddit.com/r/${context.subredditName}/comments/${postId.slice(3)}/`,
        showToast: 'The puzzle is live, but Reddit couldn’t pin its score thread.',
      });
    }
    return c.json({ showToast: 'Could not create today’s ladder. Try again.' });
  }
});

serve({ fetch: app.fetch, createServer, port: getServerPort() });
