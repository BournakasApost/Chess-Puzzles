// Pure puzzle logic: no DOM, no board. Used by the solver, the editor and the tests.
//
// Puzzle format
// -------------
// {
//   "id": 12,                      // unique number, shown to the student
//   "class": 3,                    // 1-8 (class puzzles only)
//   "theme": "Back-rank mate",     // shown to the student as guidance
//   "fen": "...",                  // position BEFORE the student's first move
//   "line": ["Qh5+", "Kg8", "Qxf7#"],   // main line: student, opponent, student, ...
//   "alternatives": { "0": ["Qxf7+"] }, // good-but-not-the-main-move at student move index
//   "anyOf": ["Qh7#", "Rh8#"],     // extra accepted answers for the FINAL move
//   "order": 3                     // optional: lower numbers are served first within a class
// }
//
// The line always starts and ends with the student's move, so its length is odd.
// Index 0, 2, 4... are the student's moves, 1, 3, 5... are the opponent's replies.

import { Chess, validateFen } from "../vendor/chess.js/chess.js";

/** Turn a SAN move into {from, to, promotion} in the given position, or null if illegal. */
export function resolveMove(fen, san) {
  try {
    const game = new Chess(fen);
    const m = game.move(san);
    return { from: m.from, to: m.to, promotion: m.promotion || null, san: m.san };
  } catch {
    return null;
  }
}

function same(a, b) {
  return !!a && !!b && a.from === b.from && a.to === b.to && (a.promotion || null) === (b.promotion || null);
}

/** FEN reached after playing the first `count` plies of the main line. */
export function fenAfter(puzzle, count) {
  const game = new Chess(puzzle.fen);
  for (let i = 0; i < count; i++) game.move(puzzle.line[i]);
  return game.fen();
}

export function isFinalIndex(puzzle, idx) {
  return idx === puzzle.line.length - 1;
}

/**
 * Judge a student's move at line index `idx` (an even number).
 * Returns one of:
 *   { result: "illegal" }
 *   { result: "main",    move }   - the main-line move (or any accepted final answer that is the main move)
 *   { result: "final",   move }   - an accepted alternative final answer: puzzle solved
 *   { result: "alt",     move }   - a good alternative in the middle of the line: ask for a different move
 *   { result: "wrong",   move }
 */
export function judgeMove(puzzle, idx, from, to, promotion = null) {
  const fen = fenAfter(puzzle, idx);
  const game = new Chess(fen);
  const legal = game
    .moves({ verbose: true })
    .find((m) => m.from === from && m.to === to && (m.promotion || null) === (promotion || null));
  if (!legal) return { result: "illegal" };

  const move = { from: legal.from, to: legal.to, promotion: legal.promotion || null, san: legal.san };
  const main = resolveMove(fen, puzzle.line[idx]);
  if (same(move, main)) return { result: "main", move };

  const alts = (puzzle.alternatives?.[String(idx)] || []).map((s) => resolveMove(fen, s));
  if (isFinalIndex(puzzle, idx)) {
    const finals = [...(puzzle.anyOf || []).map((s) => resolveMove(fen, s)), ...alts];
    if (finals.some((f) => same(move, f))) return { result: "final", move };
    return { result: "wrong", move };
  }
  if (alts.some((a) => same(move, a))) return { result: "alt", move };
  return { result: "wrong", move };
}

/** True if a move from->to is a pawn move to the last rank (needs a promotion choice). */
export function needsPromotion(puzzleOrFen, idx, from, to) {
  const fen = typeof puzzleOrFen === "string" ? puzzleOrFen : fenAfter(puzzleOrFen, idx);
  const game = new Chess(fen);
  return game.moves({ verbose: true }).some((m) => m.from === from && m.to === to && m.promotion);
}

/** Checkmating moves available in a position (SAN list). */
export function matingMoves(fen) {
  const game = new Chess(fen);
  const out = [];
  for (const m of game.moves({ verbose: true })) {
    const g = new Chess(fen);
    g.move(m.san);
    if (g.isCheckmate()) out.push(m.san);
  }
  return out;
}

/**
 * Check a puzzle for data problems.
 * Returns { errors: [...], warnings: [...] }
 */
export function validatePuzzle(p, { requireClass = true } = {}) {
  const errors = [];
  const warnings = [];

  if (!Number.isInteger(p.id) || p.id < 1) errors.push("id must be a whole number, 1 or higher.");
  if (requireClass && !(Number.isInteger(p.class) && p.class >= 1 && p.class <= 8)) {
    errors.push("class must be a whole number from 1 to 8.");
  }
  if (!p.theme || !String(p.theme).trim()) warnings.push("No theme set, students will see no guidance.");

  const fenCheck = validateFen(p.fen || "");
  if (!fenCheck.ok) {
    errors.push(`Invalid FEN: ${fenCheck.error}`);
    return { errors, warnings };
  }
  if (!Array.isArray(p.line) || p.line.length === 0) {
    errors.push("The solution line is empty.");
    return { errors, warnings };
  }
  if (p.line.length % 2 === 0) errors.push("The solution must end on the student's move (odd number of moves).");

  const game = new Chess(p.fen);
  for (let i = 0; i < p.line.length; i++) {
    try {
      game.move(p.line[i]);
    } catch {
      errors.push(`Line move ${i + 1} (${p.line[i]}) is not legal.`);
      return { errors, warnings };
    }
  }

  for (const [k, list] of Object.entries(p.alternatives || {})) {
    const idx = Number(k);
    if (!Number.isInteger(idx) || idx % 2 !== 0 || idx >= p.line.length) {
      errors.push(`Alternatives key "${k}" is not one of the student's move positions.`);
      continue;
    }
    const fen = fenAfter(p, idx);
    for (const san of list) {
      if (!resolveMove(fen, san)) errors.push(`Alternative ${san} at move ${idx + 1} is not legal.`);
    }
  }

  const finalFen = fenAfter(p, p.line.length - 1);
  for (const san of p.anyOf || []) {
    if (!resolveMove(finalFen, san)) errors.push(`Accepted final answer ${san} is not legal.`);
  }

  // Helpful check: the final move mates, but other mating moves exist that are not accepted.
  if (errors.length === 0) {
    const last = new Chess(finalFen);
    last.move(p.line[p.line.length - 1]);
    if (last.isCheckmate()) {
      const accepted = new Set(
        [p.line[p.line.length - 1], ...(p.anyOf || []), ...(p.alternatives?.[String(p.line.length - 1)] || [])]
          .map((s) => resolveMove(finalFen, s))
          .filter(Boolean)
          .map((m) => `${m.from}${m.to}${m.promotion || ""}`)
      );
      const missing = matingMoves(finalFen).filter((san) => {
        const m = resolveMove(finalFen, san);
        return !accepted.has(`${m.from}${m.to}${m.promotion || ""}`);
      });
      if (missing.length) {
        warnings.push(
          `Other checkmating moves exist at the final move and are not accepted: ${missing.join(", ")}. ` +
            `Students who play them will be marked wrong.`
        );
      }
    }
  }
  return { errors, warnings };
}

/** Side to move (the student's colour) from the puzzle's FEN. */
export function studentColor(fen) {
  return fen.split(" ")[1] === "b" ? "b" : "w";
}
