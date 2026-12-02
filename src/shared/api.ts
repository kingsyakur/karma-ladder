export type Puzzle = { day: string; start: string; target: string; optimal: number; suggestedBy?: string };
export type Result = { steps: number; elapsedMs: number; grid: string };
export type Leader = Pick<Result, 'steps' | 'elapsedMs'> & { username: string };
export type Daily = {
  puzzle: Puzzle;
  username?: string;
  ranked: boolean;
  startedAt?: number;
  result?: Result;
  streak: number;
  leaders: Leader[];
  canShare: boolean;
};
