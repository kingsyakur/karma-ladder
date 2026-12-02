import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyPuzzle, dayKey, scheduledPuzzle, shortestPath, suggestion, validateMove, validatePath, resultGrid } from './puzzle.ts';
import { ladders } from './words.ts';

test('all bundled paths are valid and UTC selection rotates deterministically', () => {
  for (const path of ladders) {
    const start = path[0];
    const target = path.at(-1)!;
    const optimal = shortestPath(start, target)!.length - 1;
    assert.ok(validatePath({ day: '2026-12-02', start, target, optimal }, path), path.join(' '));
    assert.ok(optimal > 1 && optimal < 9, path.join(' '));
  }
  assert.equal(dayKey(Date.parse('2026-12-02T23:59:59Z')), '2026-12-02');
  assert.equal(dayKey(Date.parse('2026-12-03T00:00:00Z')), '2026-12-03');
  assert.deepEqual(dailyPuzzle('2026-12-02'), dailyPuzzle('2026-12-02'));
  assert.notDeepEqual(dailyPuzzle('2026-12-02').start, dailyPuzzle('2026-12-03').start);
});

test('rejects wrong lengths, multi-letter moves, unknown words, cycles and incomplete ladders', () => {
  const puzzle = { day: '2026-12-02', start: 'cold', target: 'warm', optimal: 4 };
  const path = ['cold', 'cord', 'card', 'ward', 'warm'];
  assert.ok(validatePath(puzzle, path));
  assert.match(validateMove('cold', 'col', [])!, /one letter/);
  assert.match(validateMove('cold', 'warm', [])!, /one letter/);
  assert.match(validateMove('cold', 'xold', [])!, /dictionary/);
  assert.match(validateMove('cord', 'cold', path.slice(0, 2))!, /already used/);
  assert.ok(!validatePath(puzzle, path.slice(0, -1)));
  assert.ok(!validatePath(puzzle, ['cold', 'cord', 'cold', ...path.slice(1)]));
  assert.ok(!validatePath(puzzle, ['cold', 1234, 'warm']));
});

test('suggestions are normalized and require a nontrivial solvable path', () => {
  assert.deepEqual(suggestion(' COLD ', 'WARM'), { start: 'cold', target: 'warm', optimal: 4 });
  assert.equal(suggestion('cold', 'cold'), undefined);
  assert.equal(suggestion('cold', 'cord'), undefined);
  assert.equal(suggestion('cold', 'xxxxx'), undefined);
  assert.equal(suggestion('cold', 'plant'), undefined);
  assert.equal(resultGrid(['cold', 'cord', 'word'], 'word'), '⬛🟩⬛🟩\n⬛🟩🟩🟩\n🟩🟩🟩🟩');
});

test('scheduled contributions keep their puzzle after username credit expires', () => {
  const day = '2026-12-03';
  const pair = suggestion('cold', 'warm')!;
  assert.deepEqual(scheduledPuzzle(day, pair, 'wordmoth'), { ...pair, day, suggestedBy: 'wordmoth' });
  assert.deepEqual(scheduledPuzzle(day, pair), { ...pair, day });
  assert.deepEqual(scheduledPuzzle(day), dailyPuzzle(day));
});
