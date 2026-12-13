// Run with: node tests/drills.test.mjs
import assert from "node:assert/strict";
import { makeRng, squareColor, knightRoute, attackMap, isKnightStep, fr, distance } from "../js/drills/geometry.js";
import * as K from "../js/drills/knight.js";
import * as Q from "../js/drills/queen.js";
import * as KG from "../js/drills/king.js";

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("ok   -", name); }
  catch (e) { console.log("FAIL -", name); console.log(e); process.exitCode = 1; }
}
const N = 300;

function checkKnight(p, label) {
  const occ = new Set(p.pieces.map((x) => x.square));
  const att = attackMap(p.pieces, occ);
  const blocked = new Set([...occ, ...att.keys()]);
  assert.ok(!blocked.has(p.start), `${label}: start safe`);
  assert.ok(!blocked.has(p.target), `${label}: target safe`);
  const route = knightRoute(p.start, p.target, blocked);
  assert.ok(route, `${label}: route exists`);
  assert.equal(route.length - 1, p.shortest, `${label}: shortest matches`);
  for (let i = 1; i < route.length; i++) assert.ok(isKnightStep(route[i - 1], route[i]));
  const bishops = p.pieces.filter((x) => x.type === "b");
  if (bishops.length === 2) assert.notEqual(squareColor(bishops[0].square), squareColor(bishops[1].square), `${label}: bishops colours`);
  assert.ok(bishops.length <= 2);
  for (const pw of p.pieces.filter((x) => x.type === "p")) assert.ok(fr(pw.square)[1] >= 1 && fr(pw.square)[1] <= 6, `${label}: pawn rank`);
  assert.equal(new Set(p.pieces.map((x) => x.square)).size, p.pieces.length, `${label}: no stacked pieces`);
}

test("run sequence: levels and bosses in the right places", () => {
  const labels = Array.from({ length: 26 }, (_, i) => K.stepLabel(K.stepAt(i)));
  assert.equal(labels[4], "Level 5");
  assert.equal(labels[5], "Boss: The Rook");
  assert.equal(labels[6], "Level 6");
  assert.equal(labels[11], "Boss: Bishop Crossfire");
  assert.equal(labels[17], "Boss: Knightmare");
  assert.equal(labels[18], "Level 16");
  assert.equal(labels[22], "Boss: The Queen");
  assert.equal(labels[23], "Level 20");
  assert.equal(labels[25], "Level 22");
});

test("decks give exactly 4x2 + 1x3 and 3x3 + 2x4", () => {
  for (let s = 0; s < 50; s++) {
    const run = K.createRun(makeRng(s));
    assert.deepEqual([...run.deckA].sort(), [2, 2, 2, 2, 3]);
    assert.deepEqual([...run.deckB].sort(), [3, 3, 3, 4, 4]);
  }
});

test("knight levels follow the piece and move rules", () => {
  const rng = makeRng(7);
  const pawnCounts = [];
  for (const level of [1, 3, 5, 6, 8, 10, 11, 15, 16, 19, 20, 25]) {
    for (let i = 0; i < N; i++) {
      const run = K.createRun(rng);
      const rule = K.moveRule(run, level);
      const p = K.generateLevel(level, rule, rng);
      checkKnight(p, `L${level}`);
      const main = p.pieces.filter((x) => x.type !== "p");
      const types = main.map((x) => x.type).sort().join("");
      pawnCounts.push(p.pieces.length - main.length);
      if (level <= 5) { assert.equal(main.length, 1); assert.ok(["r", "b"].includes(types)); }
      else if (level <= 10) { assert.equal(main.length, 2); assert.ok(main.every((x) => "rb".includes(x.type))); }
      else if (level <= 15) { assert.equal(main.length, 3); assert.ok(main.every((x) => "brn".includes(x.type))); }
      else if (level <= 19) { assert.equal(main.length, 4); assert.ok(types.includes("k") && !types.includes("q")); }
      else { assert.equal(main.length, 5); assert.ok(types.includes("k") && types.includes("q")); }
      for (const t of "brn") assert.ok(main.filter((x) => x.type === t).length <= 2);
      if (rule.exact) assert.equal(p.shortest, rule.exact, `L${level} exact`);
      else assert.ok(p.shortest >= rule.min, `L${level} min`);
    }
  }
  const withPawn = pawnCounts.filter((n) => n > 0).length / pawnCounts.length;
  console.log(`     pawn present in ${(withPawn * 100).toFixed(1)}% of positions (expected about 10%)`);
  assert.ok(withPawn > 0.06 && withPawn < 0.14);
});

test("bosses", () => {
  const rng = makeRng(11);
  for (let i = 0; i < N; i++) {
    const r = K.generateBoss("rook", rng);
    checkKnight(r, "rook");
    assert.ok(["d4", "e4", "d5", "e5"].includes(r.pieces[0].square));
    assert.ok(["a1", "h1", "a8", "h8"].includes(r.start) && distance(r.start, r.target) === 7);
    assert.equal(r.shortest, 6);
    const b = K.generateBoss("bishops", rng);
    checkKnight(b, "bishops");
    const [b1, b2] = b.pieces.map((x) => fr(x.square));
    assert.ok(b1[0] === b1[1] && b2[0] === 7 - b2[1]);
    assert.ok(b.shortest >= 5);
    const n = K.generateBoss("knightmare", rng);
    checkKnight(n, "knightmare");
    assert.ok(n.pieces.length === 3 && n.pieces.every((x) => x.type === "n"));
    assert.ok(n.shortest >= 5);
    const q = K.generateBoss("queen", rng);
    checkKnight(q, "queen");
    assert.ok(["d4", "e4", "d5", "e5"].includes(q.pieces[0].square));
    assert.equal(q.start[1], "1"); assert.equal(q.target[1], "8");
    assert.ok(q.shortest >= 4);
  }
});

test("run: miss retries, two misses on one step end it, success resets", () => {
  const run = K.createRun(makeRng(1));
  assert.equal(K.recordResult(run, { solved: false }), "retry");
  assert.equal(K.recordResult(run, { solved: true, moves: 2, shortest: 2 }), "advance");
  assert.equal(run.index, 1);
  assert.equal(K.recordResult(run, { solved: false }), "retry");
  assert.equal(K.recordResult(run, { solved: false }), "over");
  assert.ok(run.over);
  assert.equal(K.levelsCleared(run), 1);
});

test("judging knight moves", () => {
  const p = { pieces: [{ square: "d4", type: "r", color: "b" }], start: "b1", target: "c6" };
  assert.equal(K.judgeKnightMove(p, "b1", "b2", isKnightStep).result, "illegal");
  assert.equal(K.judgeKnightMove(p, "b1", "d2", isKnightStep).result, "attacked");
  assert.equal(K.judgeKnightMove(p, "b1", "a3", isKnightStep).result, "ok");
  const p2 = { pieces: [{ square: "c3", type: "r", color: "b" }], start: "b1", target: "c6" };
  assert.equal(K.judgeKnightMove(p2, "b1", "c3", isKnightStep).result, "occupied");
});

test("queen puzzles: target geometry, pawns, solutions", () => {
  const rng = makeRng(3);
  const sizes = [];
  for (let pawns = 0; pawns <= 5; pawns++) {
    for (let i = 0; i < N; i++) {
      const p = Q.generateQueenPuzzle(pawns, rng);
      assert.equal(p.pawns.length, pawns);
      const [qf, qr] = fr(p.queen);
      const [t1, t2, t3] = p.targets.map(fr);
      assert.ok(t1[0] === qf && t1[1] !== qr, "file target");
      assert.ok(t2[1] === qr && t2[0] !== qf, "rank target");
      assert.ok(Math.abs(t3[0] - qf) === Math.abs(t3[1] - qr) && t3[0] !== qf, "diagonal target");
      const d = p.targets.map((t) => distance(p.queen, t));
      assert.equal(new Set(d).size, 3, "different distances");
      assert.ok(p.solutions.includes(p.queen) && p.solutions.length <= Q.MAX_SOLUTIONS);
      assert.deepEqual(Q.solutionsFor(p.targets, p.pawns), p.solutions);
      for (const pw of p.pawns) assert.ok(fr(pw)[1] >= 1 && fr(pw)[1] <= 6);
      assert.ok(Q.checkQueenAnswer(p, p.queen).correct);
      sizes.push(p.solutions.length);
    }
  }
  const avg = sizes.reduce((a, b) => a + b, 0) / sizes.length;
  console.log(`     average number of correct squares: ${avg.toFixed(2)}`);
  assert.equal(Q.pawnsFor(0), 0); assert.equal(Q.pawnsFor(3), 1); assert.equal(Q.pawnsFor(99), 5);
});

test("queen answers: pawn/target squares invalid, wrong squares report misses", () => {
  const p = { queen: "d4", targets: ["d7", "g4", "b2"], pawns: ["f6"], solutions: ["d4"] };
  assert.equal(Q.checkQueenAnswer(p, "f6").valid, false);
  assert.equal(Q.checkQueenAnswer(p, "d7").valid, false);
  const r = Q.checkQueenAnswer(p, "d2");
  assert.ok(r.valid && !r.correct && r.missed.length > 0);
});

test("king analysis: classic traps", () => {
  // Rook gives check along the e-file: e3 is covered through the king; d4/f4 attacked? no.
  const a = KG.analyseKing([
    { square: "e4", type: "k", color: "w" }, { square: "a8", type: "k", color: "b" },
    { square: "e8", type: "r", color: "b" },
  ]);
  assert.ok(a.inCheck);
  const e3 = a.squares.find((s) => s.square === "e3");
  assert.equal(e3.kind, "xray");
  assert.equal(a.count, 6);
  // Protected piece next to the king cannot be taken; unprotected one can.
  const b = KG.analyseKing([
    { square: "e4", type: "k", color: "w" }, { square: "a8", type: "k", color: "b" },
    { square: "e5", type: "n", color: "b" }, { square: "e7", type: "r", color: "b" },
    { square: "d3", type: "p", color: "w" },
  ]);
  assert.equal(b.squares.find((s) => s.square === "e5").kind, "protected");
  assert.equal(b.squares.find((s) => s.square === "d3").kind, "own");
  const c = KG.analyseKing([
    { square: "e4", type: "k", color: "w" }, { square: "a8", type: "k", color: "b" },
    { square: "e5", type: "n", color: "b" },
  ]);
  assert.equal(c.squares.find((s) => s.square === "e5").kind, "capture");
  // Pawn attacks diagonally downward
  const d = KG.analyseKing([
    { square: "e4", type: "k", color: "w" }, { square: "a8", type: "k", color: "b" },
    { square: "e6", type: "p", color: "b" },
  ]);
  assert.equal(d.squares.find((s) => s.square === "d5").legal, false);
  assert.equal(d.squares.find((s) => s.square === "e5").legal, true);
});

test("king puzzles meet their level features", () => {
  const rng = makeRng(5);
  const counts = {};
  for (let level = 1; level <= 6; level++) {
    for (let i = 0; i < 120; i++) {
      const p = KG.generateKingPuzzle(level, rng);
      const kinds = new Set(p.squares.map((s) => s.kind));
      if (level >= 3) assert.ok(kinds.has("capture") || kinds.has("protected"));
      if (level >= 4) assert.ok(p.inCheck || kinds.has("xray"));
      if (level >= 5) assert.ok(kinds.has("protected"));
      const bk = p.pieces.find((x) => x.type === "k" && x.color === "b").square;
      assert.ok(distance(bk, p.whiteKing) >= 2);
      counts[p.count] = (counts[p.count] || 0) + 1;
    }
  }
  console.log("     answer spread:", JSON.stringify(counts));
});

test("generation is fast enough", () => {
  const rng = makeRng(9);
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) K.generateLevel(20, { min: 4 }, rng);
  for (let i = 0; i < 200; i++) K.generateBoss("knightmare", rng);
  for (let i = 0; i < 200; i++) Q.generateQueenPuzzle(5, rng);
  for (let i = 0; i < 200; i++) KG.generateKingPuzzle(6, rng);
  const each = (performance.now() - t0) / 800;
  console.log(`     ${each.toFixed(2)} ms per puzzle on average`);
  assert.ok(each < 50);
});

console.log(`\n${passed} drill tests passed${process.exitCode ? ", some FAILED" : ""}.`);
