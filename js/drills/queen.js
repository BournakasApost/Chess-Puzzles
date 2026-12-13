// Queen placement drill. Pure logic, no DOM.
//
// Three target squares are shown. The student picks a square where a queen
// would attack all three. Behind the scenes the generator picks the queen's
// square first, then one target on its file, one on its rank and one on a
// diagonal, all at different distances. White pawns are only blockers: the
// queen cannot stand on them and lines stop at them. One pawn is added for
// every 3 correct answers, up to 5. Any square that sees all three targets is
// correct; positions with more than MAX_SOLUTIONS answers are thrown away.

import { ALL_SQUARES, fr, sq, onBoard, attacksFrom, pick, shuffle } from "./geometry.js";

export const MAX_PAWNS = 5;
export const CORRECT_PER_PAWN = 3;
export const MAX_SOLUTIONS = 6;

export const pawnsFor = (correct) => Math.min(MAX_PAWNS, Math.floor(correct / CORRECT_PER_PAWN));

function line(from, df, dr) {
  const [f, r] = fr(from);
  const out = [];
  let x = f + df;
  let y = r + dr;
  while (onBoard(x, y)) {
    out.push(sq(x, y));
    x += df;
    y += dr;
  }
  return out; // nearest first, so index + 1 is the distance
}

function between(from, to, df, dr) {
  const l = line(from, df, dr);
  return l.slice(0, l.indexOf(to));
}

/** Squares seen by a queen on `square`, with pawns as blockers. */
export function queenSees(square, pawns) {
  return attacksFrom({ square, type: "q", color: "w" }, new Set(pawns));
}

export function solutionsFor(targets, pawns) {
  const blocked = new Set([...targets, ...pawns]);
  return ALL_SQUARES.filter((s) => {
    if (blocked.has(s)) return false;
    const seen = new Set(queenSees(s, pawns));
    return targets.every((t) => seen.has(t));
  });
}

export function generateQueenPuzzle(pawnCount, rng = Math.random) {
  for (let attempt = 0; attempt < 5000; attempt++) {
    const queen = pick(rng, ALL_SQUARES);
    const fileDir = pick(rng, [[0, 1], [0, -1]].filter(([a, b]) => line(queen, a, b).length));
    const rankDir = pick(rng, [[1, 0], [-1, 0]].filter(([a, b]) => line(queen, a, b).length));
    const diagDirs = [[1, 1], [1, -1], [-1, 1], [-1, -1]].filter(([a, b]) => line(queen, a, b).length);
    if (!fileDir || !rankDir || !diagDirs.length) continue;
    const diagDir = pick(rng, diagDirs);

    const dirs = [fileDir, rankDir, diagDir];
    const lines = dirs.map(([a, b]) => line(queen, a, b));
    // pick three different distances
    const dists = lines.map((l) => 1 + Math.floor(rng() * l.length));
    if (new Set(dists).size < 3 || Math.max(...dists) < 3) continue;
    const targets = lines.map((l, i) => l[dists[i] - 1]);

    // pawns: not on the queen's square, the targets or the lines in between, ranks 2-7
    const keepClear = new Set([queen, ...targets]);
    targets.forEach((t, i) => between(queen, t, ...dirs[i]).forEach((s) => keepClear.add(s)));
    const options = shuffle(
      rng,
      ALL_SQUARES.filter((s) => !keepClear.has(s) && fr(s)[1] >= 1 && fr(s)[1] <= 6)
    );
    const pawns = options.slice(0, pawnCount);

    const solutions = solutionsFor(targets, pawns);
    if (!solutions.includes(queen)) continue; // safety net, should not happen
    if (solutions.length > MAX_SOLUTIONS) continue;
    return { queen, targets, pawns, solutions };
  }
  throw new Error("Could not generate a queen puzzle");
}

/** Judge a chosen square: { valid, correct, seen, missed }. valid=false for a pawn or target square. */
export function checkQueenAnswer(puzzle, square) {
  if (puzzle.pawns.includes(square) || puzzle.targets.includes(square)) return { valid: false };
  const seen = new Set(queenSees(square, puzzle.pawns));
  const hit = puzzle.targets.filter((t) => seen.has(t));
  const missed = puzzle.targets.filter((t) => !seen.has(t));
  return { valid: true, correct: missed.length === 0, seen: hit, missed };
}
