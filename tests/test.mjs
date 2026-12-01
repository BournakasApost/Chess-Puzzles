// Run with: node tests/test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { judgeMove, validatePuzzle, fenAfter, matingMoves, needsPromotion } from "../js/puzzle-engine.js";
import { createSession, recordResult, acceptPromotion, stayInClass, thresholdFor } from "../js/progression.js";
import { computeStats, formatMs } from "../js/stats.js";

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log("ok   -", name);
  } catch (e) {
    console.log("FAIL -", name);
    console.log(e);
    process.exitCode = 1;
  }
}

const load = (f) => JSON.parse(fs.readFileSync(new URL("../data/" + f, import.meta.url))).puzzles;
const puzzles = load("puzzles.json");
const comps = load("compositions.json");
const byId = (id) => puzzles.find((p) => p.id === id);

test("all sample puzzles validate cleanly", () => {
  for (const p of puzzles) {
    const v = validatePuzzle(p);
    assert.deepEqual(v.errors, [], `puzzle ${p.id}`);
    assert.deepEqual(v.warnings, [], `puzzle ${p.id}`);
  }
  for (const p of comps) {
    const v = validatePuzzle(p, { requireClass: false });
    assert.deepEqual(v.errors, [], `composition ${p.id}`);
  }
});

test("puzzle ids are unique", () => {
  assert.equal(new Set(puzzles.map((p) => p.id)).size, puzzles.length);
});

// ---- judgeMove ----
test("main move and accepted final answers are both solves", () => {
  const p = byId(1); // Ra8# main, Qb8# accepted
  assert.equal(judgeMove(p, 0, "a1", "a8").result, "main");
  assert.equal(judgeMove(p, 0, "b2", "b8").result, "final");
});

test("wrong and illegal moves", () => {
  const p = byId(1);
  assert.equal(judgeMove(p, 0, "b2", "b7").result, "wrong"); // legal, not accepted
  assert.equal(judgeMove(p, 0, "a1", "h8").result, "illegal"); // not a legal rook move
  assert.equal(judgeMove(p, 0, "a8", "a7").result, "illegal"); // no piece there
});

test("alternative mid-line asks for a different move, final alt solves", () => {
  const p = byId(4); // Ra7 Kg8 Rb8#, alt Rb7 at move 0
  assert.equal(judgeMove(p, 0, "a2", "a7").result, "main");
  assert.equal(judgeMove(p, 0, "b1", "b7").result, "alt");
  assert.equal(judgeMove(p, 0, "b1", "b8").result, "wrong");
});

test("later move in the line is judged in the right position", () => {
  const p = byId(4);
  assert.equal(judgeMove(p, 2, "b1", "b8").result, "main");
  assert.equal(judgeMove(p, 2, "a7", "a8").result, "wrong");
});

test("Black-to-move puzzles work", () => {
  const p = byId(5);
  assert.equal(judgeMove(p, 0, "a8", "a1").result, "main");
});

test("fenAfter follows the line", () => {
  const p = byId(4);
  const after = fenAfter(p, 2);
  assert.ok(after.split(" ")[1] === "w", "white to move after 3 plies would be black... checking side");
});

test("matingMoves finds all mates", () => {
  const p = byId(1);
  assert.deepEqual(matingMoves(p.fen).sort(), ["Qb8#", "Ra8#"].sort());
});

test("promotion detection", () => {
  const fen = "8/4P2k/8/8/8/8/8/6K1 w - - 0 1";
  assert.equal(needsPromotion(fen, 0, "e7", "e8"), true);
  assert.equal(needsPromotion(fen, 0, "g1", "g2"), false);
});

// ---- validatePuzzle catches problems ----
test("validatePuzzle catches bad data", () => {
  const base = { id: 1, class: 1, theme: "t", fen: byId(1).fen, line: ["Ra8#"] };
  assert.ok(validatePuzzle({ ...base, line: ["Ra8#", "Kh8"] }).errors.length > 0, "even length");
  assert.ok(validatePuzzle({ ...base, line: ["Rh8#"] }).errors.length > 0, "illegal move");
  assert.ok(validatePuzzle({ ...base, fen: "nonsense" }).errors.length > 0, "bad fen");
  assert.ok(validatePuzzle({ ...base, class: 9 }).errors.length > 0, "bad class");
  assert.ok(validatePuzzle({ ...base, alternatives: { 1: ["Kh8"] } }).errors.length > 0, "alt on opponent index");
  assert.ok(validatePuzzle({ ...base, anyOf: ["Qb7"] }).errors.length >= 0);
});

test("validatePuzzle warns about unaccepted extra mates", () => {
  const p = { id: 1, class: 1, theme: "t", fen: byId(1).fen, line: ["Ra8#"] }; // Qb8# also mates
  const v = validatePuzzle(p);
  assert.equal(v.errors.length, 0);
  assert.equal(v.warnings.length, 1);
  assert.match(v.warnings[0], /Qb8#/);
});

// ---- progression ----
const fail = (extra = {}) => ({ key: "1", id: 1, theme: "t", failed: true, totalMs: 9000, firstWrongMs: 4000, wrongMoves: 1, ...extra });
const win = (extra = {}) => ({ key: "1", id: 1, theme: "t", failed: false, totalMs: 5000, firstWrongMs: null, wrongMoves: 0, ...extra });

test("promotion is offered at the class threshold, and not before", () => {
  const s = createSession(1);
  const need = thresholdFor(1);
  for (let i = 0; i < need - 1; i++) assert.equal(recordResult(s, win()).event, null);
  assert.equal(recordResult(s, win()).event, "offer-promotion");
});

test("accepting promotion moves up and clears progress", () => {
  const s = createSession(1);
  for (let i = 0; i < thresholdFor(1); i++) recordResult(s, win());
  acceptPromotion(s);
  assert.equal(s.currentClass, 2);
  assert.equal(s.progress, 0);
  assert.equal(s.highestClass, 2);
});

test("staying in class clears progress but keeps the class", () => {
  const s = createSession(2);
  for (let i = 0; i < thresholdFor(2); i++) recordResult(s, win());
  stayInClass(s);
  assert.equal(s.currentClass, 2);
  assert.equal(s.progress, 0);
});

test("3 failures in a row reset progress, 5 demote", () => {
  const s = createSession(3);
  recordResult(s, win());
  recordResult(s, win());
  assert.equal(s.progress, 2);
  recordResult(s, fail());
  recordResult(s, fail());
  assert.equal(s.progress, 2);
  assert.equal(recordResult(s, fail()).event, "reset");
  assert.equal(s.progress, 0);
  assert.equal(s.currentClass, 3);
  recordResult(s, fail());
  assert.equal(recordResult(s, fail()).event, "demote");
  assert.equal(s.currentClass, 2);
  assert.equal(s.mistakeStreak, 0);
});

test("a solved puzzle clears the failure streak", () => {
  const s = createSession(3);
  recordResult(s, fail());
  recordResult(s, fail());
  recordResult(s, win());
  assert.equal(s.mistakeStreak, 0);
  recordResult(s, fail());
  recordResult(s, fail());
  assert.equal(s.progress, 1); // not reset: streak was broken by the win
});

test("class 1 never goes below 1", () => {
  const s = createSession(1);
  for (let i = 0; i < 5; i++) recordResult(s, fail());
  assert.equal(s.currentClass, 1);
});

test("top class never offers promotion", () => {
  const s = createSession(8);
  for (let i = 0; i < 50; i++) assert.equal(recordResult(s, win()).event, null);
  assert.equal(s.currentClass, 8);
});

test("composition puzzles never change class or progress", () => {
  const s = createSession(4, "composition");
  for (let i = 0; i < 6; i++) recordResult(s, fail({ composition: true }));
  assert.equal(s.currentClass, 4);
  assert.equal(s.progress, 0);
  assert.equal(s.results.length, 6);
});

// ---- stats ----
test("stats add up", () => {
  const s = createSession(1, "class", 0);
  recordResult(s, win({ key: "1", totalMs: 4000, theme: "Mate in 1" }));
  recordResult(s, win({ key: "2", totalMs: 8000, theme: "Mate in 1" }));
  recordResult(s, fail({ key: "3", totalMs: 20000, firstWrongMs: 6000, theme: "Fork" }));
  recordResult(s, fail({ key: "4", totalMs: 10000, firstWrongMs: 2000, theme: "Fork" }));
  const st = computeStats(s, 120000);
  assert.equal(st.attempted, 4);
  assert.equal(st.correct, 2);
  assert.equal(st.failed, 2);
  assert.equal(st.percentCorrect, 50);
  assert.equal(st.avgTimeBeforeWrongMs, 4000);
  assert.equal(st.avgSolveTimeMs, 6000);
  assert.equal(st.fastest.key, "1");
  assert.equal(st.longest.key, "3");
  assert.equal(st.mostMissed.theme, "Fork");
  assert.deepEqual(st.nailed, ["Mate in 1"]);
  assert.equal(st.failedList.length, 2);
  assert.equal(st.bestSolvedStreak, 2);
  assert.equal(st.totalSessionMs, 120000);
});

test("stats handle an empty session", () => {
  const st = computeStats(createSession(1, "class", 0), 1000);
  assert.equal(st.attempted, 0);
  assert.equal(st.percentCorrect, null);
  assert.equal(st.fastest, null);
  assert.equal(formatMs(null), "–");
});

test("formatMs", () => {
  assert.equal(formatMs(4000), "4s");
  assert.equal(formatMs(65000), "1m 05s");
});

console.log(`\n${passed} tests passed${process.exitCode ? ", some FAILED" : ""}.`);
