import type { Puzzle } from '../shared/api.ts';
import { ladders, words } from './words.ts';

export const DAY_MS = 86_400_000;
export const MAX_STEPS = 32;
export const dayKey = (time = Date.now()) => new Date(time).toISOString().slice(0, 10);
export const dayNumber = (day: string) => Date.parse(day) / DAY_MS;
export const normalizeWord = (value: unknown) =>
  typeof value === 'string' ? value.trim().toLowerCase() : '';

export function differsByOne(a: string, b: string): boolean {
  return a.length === b.length && [...a].filter((letter, i) => letter !== b[i]).length === 1;
}

export function shortestPath(start: string, target: string): string[] | undefined {
  if (start.length !== target.length || !words.has(start) || !words.has(target)) return;
  const parents = new Map<string, string>([[start, '']]);
  const queue = [start];
  for (const current of queue) {
    if (current === target) {
      const path = [];
      for (let word = target; word; word = parents.get(word) ?? '') path.push(word);
      return path.reverse();
    }
    for (let i = 0; i < current.length; i++) {
      for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
        const next = current.slice(0, i) + letter + current.slice(i + 1);
        if (!words.has(next) || parents.has(next)) continue;
        parents.set(next, current);
        queue.push(next);
      }
    }
  }
}

const curated = ladders.map((path) => {
  const start = path[0];
  const target = path[path.length - 1];
  return { start, target, optimal: shortestPath(start, target)!.length - 1 };
});

export function dailyPuzzle(day: string): Puzzle {
  const index = ((dayNumber(day) % curated.length) + curated.length) % curated.length;
  return { day, ...curated[index] };
}

export function scheduledPuzzle(
  day: string,
  pair?: Pick<Puzzle, 'start' | 'target' | 'optimal'>,
  suggestedBy?: string
): Puzzle {
  if (!pair) return dailyPuzzle(day);
  return { ...pair, day, ...(suggestedBy && { suggestedBy }) };
}

export function validateMove(previous: string, next: string, path: readonly string[]): string | undefined {
  if (!differsByOne(previous, next)) return 'Change exactly one letter.';
  if (!words.has(next)) return 'That word isn’t in our dictionary.';
  if (path.includes(next)) return 'You’ve already used that word. Undo to try another branch.';
}

export function validatePath(puzzle: Puzzle, path: unknown): path is string[] {
  return (
    Array.isArray(path) &&
    path.length >= 2 &&
    path.length <= MAX_STEPS + 1 &&
    path[0] === puzzle.start &&
    path.at(-1) === puzzle.target &&
    path.slice(1).every((next, i) =>
      typeof next === 'string' && !validateMove(path[i], next, path.slice(0, i + 1))
    )
  );
}

export function suggestion(startInput: unknown, targetInput: unknown) {
  const start = normalizeWord(startInput);
  const target = normalizeWord(targetInput);
  const path = shortestPath(start, target);
  const optimal = (path?.length ?? 0) - 1;
  if (optimal < 2 || optimal > 8) return;
  return { start, target, optimal };
}

export function resultGrid(path: readonly string[], target: string): string {
  const rows = path.map((word) =>
    [...word].map((letter, i) => (letter === target[i] ? '🟩' : '⬛')).join('')
  );
  return rows.length > 9 ? [...rows.slice(0, 4), '⋯', ...rows.slice(-5)].join('\n') : rows.join('\n');
}
