# Karma Ladder

**One letter. One rung.** Climb from a starting word to a target word in as few moves as you can. A new ladder appears at midnight UTC inside a Reddit post.

## How to play

1. Open the daily post. Choose **Play the ladder** for the expanded view or **Play inline** to stay in the post.
2. Type a four- or five-letter word that changes exactly one letter of your current word. Every rung must be in the bundled dictionary. You can undo a rung if you reach a dead end.
3. Reach the target. The fastest time breaks ties between players with the same move count; the first completed ranked attempt is final. Undoing changes your final path length but does not reset the clock.
4. See your UTC streak and the top ten players. Choose **Share result** to review your spoiler-free grid and explicitly post it from your Reddit account in the pinned score thread. Green tiles mark positions that already match the target.

Older puzzles and signed-out sessions are playable as practice. Signed-in players can suggest a matched-length pair via **Suggest a ladder**. The server accepts only dictionary pairs with an optimal path of 2–8 moves, gives accepted pairs the next unclaimed future date within 30 days, and displays the contributor’s Reddit username with the puzzle for up to 90 days after it goes live.

## Development

Requires Node.js 24.18+ and npm.

```sh
npm ci
npm test
npm run type-check
npm run build
npm run preview
```

Visit <http://127.0.0.1:4173/> for the inline layout or <http://127.0.0.1:4173/game.html> for the expanded game. This preview uses a fixed COLD → WARM ladder and an in-memory stand-in for the Reddit APIs. Example solution: COLD → CORD → CARD → WARD → WARM. Restart the preview to reset it; no Reddit account is needed and nothing is posted.

## Reddit playtest

With the registered app name in `devvit.json` and an authorized creator account, run `npm run dev` (optionally pass a test subreddit you moderate). In the test sub, use the moderator menu **Create today's Karma Ladder** to create or open the official dated puzzle post. The generic CLI-created starter post can be played, but only the official daily post has a pinned score thread. The scheduler also creates the dated post every day at 00:00 UTC. Sharing is available only if Reddit permits the app to pin the thread and the user to post the reply.

Curated paths are bundled under `src/server/words.ts`. Breadth-first search on that dictionary determines the shortest path for each pair. Redis is used for timed starts, per-day scores indexed by Reddit username, streaks, and the community queue. User-facing score history is retained for up to 90 UTC days; Reddit comments aren't stored by the game. The game has no external API or analytics integration.
