// Knight route drill: generator and run rules. Pure logic, no DOM.
//
// The run:
//   Levels 1-5    one rook or bishop             2-3 moves (deck of 4x2, 1x3)
//   BOSS          The Rook: rook in the centre, corner to opposite corner
//   Levels 6-10   two pieces (rooks/bishops)     3-4 moves (deck of 3x3, 2x4)
//   BOSS          Bishop Crossfire: a bishop on each long diagonal, 5+ moves
//   Levels 11-15  three pieces from B,B,R,R,N,N  exactly 4 moves
//   BOSS          Knightmare: three enemy knights, 5+ moves
//   Levels 16-19  king + three from B,B,R,R,N,N  4+ moves
//   BOSS          The Queen: queen in the centre, rank 1 to a square on rank 8
//   Level 20+     king + queen + three others    4+ moves
// Bishops are always on opposite colours. Ordinary levels may also get pawns:
// 10% chance of one, then 9% of another, 8%... Pawns are on ranks 2-7.
// A miss gives a fresh position on the same level; 2 misses on one level end the run.

import {
  ALL_SQUARES, fr, sq, squareColor, attackMap, knightRoute, knightDistances, pick, shuffle,
} from "./geometry.js";

export const MISSES_TO_END = 2;

export const BOSSES = {
  rook: {
    name: "The Rook",
    intro: "A rook guards the centre of the board. Ride your knight from one corner to the opposite corner without ever landing on its lines.",
  },
  bishops: {
    name: "Bishop Crossfire",
    intro: "Two bishops sit on the long diagonals. Their lines cross the whole board. Find a safe route to the target.",
  },
  knightmare: {
    name: "Knightmare",
    intro: "Three enemy knights! Their jumps are hard to see. Tip: a knight only attacks squares of the opposite colour to its own.",
  },
  queen: {
    name: "The Queen",
    intro: "The queen rules the centre. Start on the first rank and reach the target square on the far side of the board.",
  },
};

/** The run as a sequence of steps. */
export function stepAt(index) {
  const seq = [
    ...[1, 2, 3, 4, 5].map((n) => ({ kind: "level", level: n })),
    { kind: "boss", boss: "rook" },
    ...[6, 7, 8, 9, 10].map((n) => ({ kind: "level", level: n })),
    { kind: "boss", boss: "bishops" },
    ...[11, 12, 13, 14, 15].map((n) => ({ kind: "level", level: n })),
    { kind: "boss", boss: "knightmare" },
    ...[16, 17, 18, 19].map((n) => ({ kind: "level", level: n })),
    { kind: "boss", boss: "queen" },
  ];
  if (index < seq.length) return seq[index];
  return { kind: "level", level: 20 + (index - seq.length) };
}

export function stepLabel(step) {
  return step.kind === "boss" ? `Boss: ${BOSSES[step.boss].name}` : `Level ${step.level}`;
}

// ------------------------------------------------------------------ run state

export function createRun(rng = Math.random) {
  return {
    index: 0,
    misses: 0, // misses on the current step
    over: false,
    deckA: shuffle(rng, [2, 2, 2, 2, 3]), // levels 1-5
    deckB: shuffle(rng, [3, 3, 3, 4, 4]), // levels 6-10
    results: [],
    bossesBeaten: [],
  };
}

/** Move-count rule for a level: { exact } or { min }. */
export function moveRule(run, level) {
  if (level <= 5) return { exact: run.deckA[level - 1] };
  if (level <= 10) return { exact: run.deckB[level - 6] };
  if (level <= 15) return { exact: 4 };
  return { min: 4 };
}

/**
 * Record a finished puzzle.
 * result: { solved, moves, shortest, ms, label }
 * Returns "advance" | "retry" | "over".
 */
export function recordResult(run, result) {
  const step = stepAt(run.index);
  run.results.push({ ...result, step });
  if (result.solved) {
    if (step.kind === "boss") run.bossesBeaten.push(step.boss);
    run.index += 1;
    run.misses = 0;
    return "advance";
  }
  run.misses += 1;
  if (run.misses >= MISSES_TO_END) {
    run.over = true;
    return "over";
  }
  return "retry";
}

/** Highest ordinary level fully cleared in this run (0 if none). */
export function levelsCleared(run) {
  let best = 0;
  for (const r of run.results) if (r.solved && r.step.kind === "level") best = Math.max(best, r.step.level);
  return best;
}

// ------------------------------------------------------------------ generation helpers

const POOL = ["b", "b", "r", "r", "n", "n"];

function pieceTypesFor(level, rng) {
  if (level <= 5) return [pick(rng, ["r", "b"])];
  if (level <= 10) return [pick(rng, ["r", "b"]), pick(rng, ["r", "b"])];
  const three = shuffle(rng, POOL).slice(0, 3);
  if (level <= 15) return three;
  if (level <= 19) return ["k", ...three];
  return ["k", "q", ...three];
}

function pawnCount(rng) {
  let n = 0;
  let chance = 0.1;
  while (chance > 0 && rng() < chance) {
    n += 1;
    chance -= 0.01;
  }
  return n;
}

/** Place piece types on random squares, keeping bishops on opposite colours. */
function placePieces(types, rng, taken = new Set()) {
  const pieces = [];
  const used = new Set(taken);
  let bishopColor = null;
  for (const type of types) {
    let options = ALL_SQUARES.filter((s) => !used.has(s));
    if (type === "p") options = options.filter((s) => fr(s)[1] >= 1 && fr(s)[1] <= 6);
    if (type === "b" && bishopColor) options = options.filter((s) => squareColor(s) !== bishopColor);
    const s = pick(rng, options);
    if (type === "b") bishopColor = squareColor(s);
    used.add(s);
    pieces.push({ square: s, type, color: "b" });
  }
  return pieces;
}

function analyse(pieces) {
  const occupied = new Set(pieces.map((p) => p.square));
  const attacks = attackMap(pieces, occupied);
  const blocked = new Set([...occupied, ...attacks.keys()]);
  const safe = ALL_SQUARES.filter((s) => !blocked.has(s));
  return { occupied, attacks, blocked, safe };
}

function finish(pieces, start, target, blocked, extra) {
  const route = knightRoute(start, target, blocked);
  return {
    pieces,
    start,
    target,
    route,
    shortest: route.length - 1,
    moveLimit: route.length - 1 + 4,
    ...extra,
  };
}

/**
 * Pick start and target in an analysed position.
 * rule: { exact } or { min }. starts/targets optionally restrict the choice.
 */
function chooseEnds(an, rule, rng, { starts, targets } = {}) {
  const startOptions = shuffle(rng, starts ? starts.filter((s) => an.safe.includes(s)) : an.safe);
  for (const start of startOptions.slice(0, 8)) {
    const dist = knightDistances(start, an.blocked);
    const pool = (targets || an.safe).filter((t) => {
      if (t === start || !dist.has(t) || an.blocked.has(t)) return false;
      const d = dist.get(t);
      return rule.exact ? d === rule.exact : d >= rule.min;
    });
    if (pool.length) return { start, target: pick(rng, pool) };
  }
  return null;
}

// ------------------------------------------------------------------ generators

export function generateLevel(level, rule, rng = Math.random) {
  for (let attempt = 0; attempt < 2000; attempt++) {
    const types = pieceTypesFor(level, rng);
    const pawns = Array(pawnCount(rng)).fill("p");
    const pieces = placePieces([...types, ...pawns], rng);
    const an = analyse(pieces);
    const ends = chooseEnds(an, rule, rng);
    if (ends) return finish(pieces, ends.start, ends.target, an.blocked, { rule });
  }
  throw new Error(`Could not generate a position for level ${level}`);
}

export function generateBoss(boss, rng = Math.random) {
  const centre = ["d4", "e4", "d5", "e5"];
  for (let attempt = 0; attempt < 2000; attempt++) {
    if (boss === "rook") {
      const pieces = [{ square: pick(rng, centre), type: "r", color: "b" }];
      const an = analyse(pieces);
      const [start, target] = pick(rng, [["a1", "h8"], ["h8", "a1"], ["a8", "h1"], ["h1", "a8"]]);
      return finish(pieces, start, target, an.blocked, { rule: { exact: 6 } });
    }
    if (boss === "bishops") {
      const d1 = Array.from({ length: 8 }, (_, i) => sq(i, i));
      const d2 = Array.from({ length: 8 }, (_, i) => sq(i, 7 - i));
      const pieces = [
        { square: pick(rng, d1), type: "b", color: "b" },
        { square: pick(rng, d2), type: "b", color: "b" },
      ];
      const an = analyse(pieces);
      const ends = chooseEnds(an, { min: 5 }, rng);
      if (ends) return finish(pieces, ends.start, ends.target, an.blocked, { rule: { min: 5 } });
    }
    if (boss === "knightmare") {
      const pieces = placePieces(["n", "n", "n"], rng);
      const an = analyse(pieces);
      const ends = chooseEnds(an, { min: 5 }, rng);
      if (ends) return finish(pieces, ends.start, ends.target, an.blocked, { rule: { min: 5 } });
    }
    if (boss === "queen") {
      const pieces = [{ square: pick(rng, centre), type: "q", color: "b" }];
      const an = analyse(pieces);
      const rank1 = ALL_SQUARES.filter((s) => s[1] === "1");
      const rank8 = ALL_SQUARES.filter((s) => s[1] === "8");
      const ends = chooseEnds(an, { min: 1 }, rng, { starts: rank1, targets: rank8 });
      if (ends) return finish(pieces, ends.start, ends.target, an.blocked, { rule: { min: 4 } });
    }
  }
  throw new Error(`Could not generate boss ${boss}`);
}

/** Puzzle for the run's current step. */
export function nextPuzzle(run, rng = Math.random) {
  const step = stepAt(run.index);
  const puzzle =
    step.kind === "boss" ? generateBoss(step.boss, rng) : generateLevel(step.level, moveRule(run, step.level), rng);
  return { ...puzzle, step };
}

// ------------------------------------------------------------------ judging a move

/**
 * Judge a knight move during play.
 * Returns { result: "illegal" | "occupied" | "attacked" | "target" | "ok", attackers }
 */
export function judgeKnightMove(puzzle, from, to, isKnightStep) {
  if (!isKnightStep(from, to)) return { result: "illegal" };
  const occupied = new Set(puzzle.pieces.map((p) => p.square));
  if (occupied.has(to)) return { result: "occupied" };
  const attacks = attackMap(puzzle.pieces, occupied);
  if (attacks.has(to)) return { result: "attacked", attackers: attacks.get(to) };
  if (to === puzzle.target) return { result: "target" };
  return { result: "ok" };
}
