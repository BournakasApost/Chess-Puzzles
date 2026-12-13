// Board geometry shared by the experimental drills. Pure functions, no DOM.
// Squares are strings like "e4". Pieces are { square, type, color }:
// type is one of k q r b n p, color is "w" or "b".

export const FILES = "abcdefgh";
export const sq = (f, r) => FILES[f] + (r + 1);
export const fr = (s) => [FILES.indexOf(s[0]), Number(s[1]) - 1];
export const onBoard = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8;
export const ALL_SQUARES = Array.from({ length: 64 }, (_, i) => sq(i % 8, Math.floor(i / 8)));

/** "dark" or "light". a1 is dark. */
export const squareColor = (s) => {
  const [f, r] = fr(s);
  return (f + r) % 2 === 0 ? "dark" : "light";
};

/** Chebyshev distance (king steps). */
export const distance = (a, b) => {
  const [af, ar] = fr(a);
  const [bf, br] = fr(b);
  return Math.max(Math.abs(af - bf), Math.abs(ar - br));
};

const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const KING = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

function steps(s, list) {
  const [f, r] = fr(s);
  return list.filter(([df, dr]) => onBoard(f + df, r + dr)).map(([df, dr]) => sq(f + df, r + dr));
}

export const knightSteps = (s) => steps(s, KNIGHT);
export const kingSteps = (s) => steps(s, KING);
export const isKnightStep = (a, b) => knightSteps(a).includes(b);

function rays(s, dirs, occupied) {
  const [f, r] = fr(s);
  const out = [];
  for (const [df, dr] of dirs) {
    let x = f + df;
    let y = r + dr;
    while (onBoard(x, y)) {
      const t = sq(x, y);
      out.push(t);
      if (occupied.has(t)) break;
      x += df;
      y += dr;
    }
  }
  return out;
}

/** Squares a piece attacks. `occupied` is a Set of squares that block lines. */
export function attacksFrom(piece, occupied) {
  const s = piece.square;
  switch (piece.type) {
    case "n":
      return knightSteps(s);
    case "k":
      return kingSteps(s);
    case "r":
      return rays(s, ROOK_DIRS, occupied);
    case "b":
      return rays(s, BISHOP_DIRS, occupied);
    case "q":
      return rays(s, [...ROOK_DIRS, ...BISHOP_DIRS], occupied);
    case "p": {
      const [f, r] = fr(s);
      const dr = piece.color === "w" ? 1 : -1;
      return [[-1, dr], [1, dr]].filter(([a, b]) => onBoard(f + a, r + b)).map(([a, b]) => sq(f + a, r + b));
    }
    default:
      return [];
  }
}

/** Map of square -> list of attacking pieces, for the given pieces. */
export function attackMap(pieces, occupied) {
  const map = new Map();
  for (const p of pieces) {
    for (const t of attacksFrom(p, occupied)) {
      if (!map.has(t)) map.set(t, []);
      map.get(t).push(p);
    }
  }
  return map;
}

/** Shortest knight route from start to target avoiding `blocked`. Returns squares incl. start, or null. */
export function knightRoute(start, target, blocked) {
  const prev = new Map([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const u = queue.shift();
    if (u === target) {
      const path = [];
      for (let x = u; x; x = prev.get(x)) path.unshift(x);
      return path;
    }
    for (const n of knightSteps(u)) {
      if (!blocked.has(n) && !prev.has(n)) {
        prev.set(n, u);
        queue.push(n);
      }
    }
  }
  return null;
}

/** Knight distances from start to every reachable square avoiding `blocked`. */
export function knightDistances(start, blocked) {
  const dist = new Map([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const u = queue.shift();
    for (const n of knightSteps(u)) {
      if (!blocked.has(n) && !dist.has(n)) {
        dist.set(n, dist.get(u) + 1);
        queue.push(n);
      }
    }
  }
  return dist;
}

/** Seeded random generator (for tests); falls back to Math.random. */
export function makeRng(seed) {
  if (seed == null) return Math.random;
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = (rng, list) => list[Math.floor(rng() * list.length)];

export function shuffle(rng, list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Build a FEN placement for cm-chessboard from piece objects. */
export function placementFen(pieces) {
  const at = new Map(pieces.map((p) => [p.square, p]));
  const rows = [];
  for (let r = 7; r >= 0; r--) {
    let row = "";
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = at.get(sq(f, r));
      if (!p) {
        empty++;
        continue;
      }
      if (empty) {
        row += empty;
        empty = 0;
      }
      row += p.color === "w" ? p.type.toUpperCase() : p.type;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join("/") + " w - - 0 1";
}

export const PIECE_NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
export const pieceLabel = (p) => `${PIECE_NAMES[p.type]} on ${p.square}`;
