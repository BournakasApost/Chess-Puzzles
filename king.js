// King moves drill. Pure logic, no DOM.
//
// A position is generated and the student answers how many squares the white
// king can move to. Afterwards each neighbouring square is explained.
// Difficulty rises one level every 3 correct answers (max level 6):
//   1: one black piece           2: two black pieces
//   3: + one of your own pieces, and a black piece next to your king
//   4: three black pieces, and your king is in check or a square is covered
//      "through" your king
//   5: + a black piece next to your king that is protected
//   6: four black pieces and two of your own

import { ALL_SQUARES, fr, distance, kingSteps, attacksFrom, pick, PIECE_NAMES } from "./geometry.js";

export const CORRECT_PER_LEVEL = 3;
export const MAX_LEVEL = 6;
export const levelFor = (correct) => Math.min(MAX_LEVEL, 1 + Math.floor(correct / CORRECT_PER_LEVEL));

const SETUP = {
  1: { black: 1, white: 0 },
  2: { black: 2, white: 0 },
  3: { black: 2, white: 1 },
  4: { black: 3, white: 1 },
  5: { black: 3, white: 2 },
  6: { black: 4, white: 2 },
};

function randomType(rng, allowQueen) {
  return pick(rng, allowQueen ? ["q", "r", "r", "b", "b", "n", "n", "p", "p"] : ["r", "r", "b", "b", "n", "n", "p", "p"]);
}

function freeSquare(rng, used, type) {
  let options = ALL_SQUARES.filter((s) => !used.has(s));
  if (type === "p") options = options.filter((s) => fr(s)[1] >= 1 && fr(s)[1] <= 6);
  return pick(rng, options);
}

/** Black pieces attacking `square` with the white king lifted off the board. */
function attackersOf(square, pieces, whiteKing, withKing) {
  const occupied = new Set(pieces.map((p) => p.square));
  if (!withKing) occupied.delete(whiteKing);
  return pieces.filter(
    (p) => p.color === "b" && p.square !== square && attacksFrom(p, occupied).includes(square)
  );
}

const name = (p) => `${PIECE_NAMES[p.type]} on ${p.square}`;

/** Work out every neighbouring square of the white king. */
export function analyseKing(pieces) {
  const wk = pieces.find((p) => p.type === "k" && p.color === "w").square;
  const at = new Map(pieces.map((p) => [p.square, p]));
  const squares = kingSteps(wk).map((s) => {
    const occupant = at.get(s);
    if (occupant && occupant.color === "w") {
      return { square: s, legal: false, kind: "own", reason: `your own ${PIECE_NAMES[occupant.type]} is there` };
    }
    const attackers = attackersOf(s, pieces, wk, false);
    if (!attackers.length) {
      return occupant
        ? { square: s, legal: true, kind: "capture", reason: `you can take the unprotected ${PIECE_NAMES[occupant.type]}` }
        : { square: s, legal: true, kind: "free", reason: "safe" };
    }
    const direct = attackersOf(s, pieces, wk, true);
    const xray = attackers.filter((a) => !direct.includes(a));
    let reason;
    if (occupant) reason = `the ${PIECE_NAMES[occupant.type]} is protected by the ${attackers.map(name).join(" and the ")}`;
    else if (xray.length && !direct.length) reason = `covered by the ${xray.map(name).join(" and the ")} through your king`;
    else reason = `attacked by the ${attackers.map(name).join(" and the ")}`;
    return { square: s, legal: false, kind: occupant ? "protected" : xray.length && !direct.length ? "xray" : "attacked", reason };
  });
  const inCheck = attackersOf(wk, pieces, wk, true).length > 0;
  return { whiteKing: wk, squares, count: squares.filter((x) => x.legal).length, inCheck };
}

function hasFeatures(level, a) {
  const kinds = new Set(a.squares.map((s) => s.kind));
  const adjacentBlack = kinds.has("capture") || kinds.has("protected");
  if (level >= 3 && !adjacentBlack) return false;
  if (level >= 4 && !(a.inCheck || kinds.has("xray"))) return false;
  if (level >= 5 && !kinds.has("protected")) return false;
  return true;
}

export function generateKingPuzzle(level, rng = Math.random) {
  const setup = SETUP[level];
  for (let attempt = 0; attempt < 20000; attempt++) {
    const used = new Set();
    const wk = pick(rng, ALL_SQUARES);
    used.add(wk);
    const bkOptions = ALL_SQUARES.filter((s) => distance(s, wk) >= 2);
    const bk = pick(rng, bkOptions);
    used.add(bk);
    const pieces = [
      { square: wk, type: "k", color: "w" },
      { square: bk, type: "k", color: "b" },
    ];
    for (let i = 0; i < setup.black; i++) {
      const type = randomType(rng, i === 0 && level >= 2);
      const s = freeSquare(rng, used, type);
      used.add(s);
      pieces.push({ square: s, type, color: "b" });
    }
    for (let i = 0; i < setup.white; i++) {
      const type = randomType(rng, false);
      const s = freeSquare(rng, used, type);
      used.add(s);
      pieces.push({ square: s, type, color: "w" });
    }
    // White is to move, so the black king must not be in check.
    const occ = new Set(pieces.map((p) => p.square));
    if (pieces.some((p) => p.color === "w" && attacksFrom(p, occ).includes(bk))) continue;
    const a = analyseKing(pieces);
    if (!hasFeatures(level, a)) continue;
    // Low levels: keep the king near the action, avoid trivial "8".
    if (level <= 2 && a.count === 8) continue;
    return { pieces, ...a };
  }
  throw new Error(`Could not generate a king puzzle for level ${level}`);
}
