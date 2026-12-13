import { Chessboard, COLOR, INPUT_EVENT_TYPE, FEN, POINTER_EVENTS } from "../vendor/cm-chessboard/src/Chessboard.js";
import { Markers, MARKER_TYPE } from "../vendor/cm-chessboard/src/extensions/markers/Markers.js";
import { Arrows, ARROW_TYPE } from "../vendor/cm-chessboard/src/extensions/arrows/Arrows.js";
import { placementFen, isKnightStep, knightSteps, pieceLabel, PIECE_NAMES } from "./drills/geometry.js";
import * as K from "./drills/knight.js";
import * as Q from "./drills/queen.js";
import * as KG from "./drills/king.js";
import { formatMs } from "./stats.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ================================================================ board and shared UI
let board = null;
let inputMode = "none"; // "move" | "select" | "none"
let locked = true;
let shownAt = 0;
let active = null; // "knight" | "queen" | "king"

function createBoard() {
  board = new Chessboard($("board"), {
    position: FEN.empty,
    assetsUrl: "./vendor/cm-chessboard/assets/",
    style: { cssClass: "default", showCoordinates: true, pieces: { file: "pieces/standard.svg" }, animationDuration: 220 },
    extensions: [{ class: Markers }, { class: Arrows }],
  });
}

function setInputMode(mode) {
  if (inputMode === "move") board.disableMoveInput();
  if (inputMode === "select") board.disableSquareSelect(POINTER_EVENTS.pointerdown);
  inputMode = mode;
  if (mode === "move") board.enableMoveInput(onMoveInput, COLOR.white);
  if (mode === "select") board.enableSquareSelect(POINTER_EVENTS.pointerdown, onSquareSelect);
}

function clearBoardMarks() {
  board.removeMarkers();
  board.removeArrows();
}

function afterInput() {
  return Promise.resolve(board.state.moveInputProcess);
}

function setFeedback(kind, html) {
  const el = $("feedback");
  el.className = `feedback ${kind || ""}`;
  el.innerHTML = html;
}

function setHeader({ badge, boss = false, left = "", right = "", progress = 0, task = "", extra = "" }) {
  $("badge").textContent = badge;
  $("badge").classList.toggle("boss", boss);
  $("status-left").textContent = left;
  $("status-right").innerHTML = right;
  $("progress-fill").style.width = `${Math.max(0, Math.min(100, progress * 100))}%`;
  $("task").textContent = task;
  $("task-extra").textContent = extra;
}

function showNext(label, handler) {
  const b = $("next-btn");
  b.textContent = label;
  b.onclick = handler;
  b.classList.remove("hidden");
  b.focus({ preventScroll: true });
}
const hideNext = () => $("next-btn").classList.add("hidden");

function openOverlay(html, bind) {
  const ov = $("overlay");
  ov.innerHTML = `<div class="dialog">${html}</div>`;
  ov.classList.remove("hidden");
  bind?.();
}
function closeOverlay() {
  $("overlay").classList.add("hidden");
  $("overlay").innerHTML = "";
}

const statTile = (v, l) => `<div class="stat"><div class="v">${esc(v)}</div><div class="l">${esc(l)}</div></div>`;
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function onMoveInput(e) {
  if (active === "knight") return knightInput(e);
  return false;
}
function onSquareSelect(e) {
  if (active === "queen" && e.square) queenSelect(e.square);
}

// ================================================================ hardcore (blindfold) mode
// The switch on the menu is remembered in this browser. A game keeps the mode it started with.
const HC_KEY = "experimental-hardcore";
let hardcore = false;

function storedHardcore() {
  try {
    return localStorage.getItem(HC_KEY) === "1";
  } catch {
    return false;
  }
}
function storeHardcore(on) {
  try {
    localStorage.setItem(HC_KEY, on ? "1" : "0");
  } catch {
    /* private mode etc.: the switch still works for this visit */
  }
}

const hideBoard = () => $("board-wrap").classList.toggle("blind", hardcore);
const revealBoard = () => $("board-wrap").classList.remove("blind");
const modeTitle = (title) => (hardcore ? `${title} · Hardcore` : title);

const TYPE_ORDER = ["k", "q", "r", "b", "n", "p"];
const cap = (w) => w[0].toUpperCase() + w.slice(1);
// "Rooks d4, f6 · Bishop c3"
function describePieces(pieces) {
  if (!pieces.length) return "none";
  return TYPE_ORDER.filter((t) => pieces.some((p) => p.type === t))
    .map((t) => {
      const squares = pieces.filter((p) => p.type === t).map((p) => p.square).sort();
      return `${cap(PIECE_NAMES[t])}${squares.length > 1 ? "s" : ""} ${squares.join(", ")}`;
    })
    .map(esc)
    .join('<span class="sep">·</span>');
}
function setPositionText(rows) {
  const el = $("position-text");
  el.innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("");
  el.classList.toggle("hidden", !hardcore);
}

// Squares typed in any case, with or without separators: "e4 c5", "E4,C5", "e4c5", "Nc3 Ne4".
function parseSquares(text) {
  const compact = text.toLowerCase().replace(/[\s,;.\-–—>→]+/g, "");
  if (!compact) return { squares: [] };
  if (!/^(?:[nq]?[a-h][1-8])+$/.test(compact)) return { squares: [], error: true };
  return { squares: compact.match(/[a-h][1-8]/g) };
}

let typedHandler = null;
let typedPreview = null;

function buildKeypad() {
  const pad = $("keypad");
  if (pad.childElementCount) return;
  const add = (label, fn, cls = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener("click", fn);
    pad.appendChild(b);
  };
  const input = $("typed");
  const type = (ch) => {
    let v = input.value;
    // Start a new square with a space so the answer stays readable: "c3 e4".
    if (/[a-h]/.test(ch) && /[1-8]$/.test(v)) v += " ";
    input.value = v + ch;
    input.dispatchEvent(new Event("input"));
  };
  for (const f of "abcdefgh") add(f, () => type(f));
  for (const r of "12345678") add(r, () => type(r));
  add("⌫ Delete", () => {
    input.value = input.value.replace(/\s*.$/, "");
    input.dispatchEvent(new Event("input"));
  }, "wide");
  add("Clear", () => {
    input.value = "";
    input.dispatchEvent(new Event("input"));
  }, "wide");
  input.addEventListener("input", () => {
    if (typedPreview) $("typed-preview").innerHTML = typedPreview(parseSquares(input.value));
  });
  $("type-answer").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!locked && typedHandler) typedHandler(parseSquares(input.value));
  });
}

function showTyping({ placeholder, onSubmit, preview }) {
  buildKeypad();
  typedHandler = onSubmit;
  typedPreview = preview;
  const input = $("typed");
  input.value = "";
  input.placeholder = placeholder;
  $("typed-preview").innerHTML = preview({ squares: [] });
  $("type-answer").classList.remove("hidden");
  setTypingEnabled(true);
  // Only jump into the box with a real keyboard; on phones the on-screen keypad is quicker.
  if (matchMedia("(pointer: fine)").matches) input.focus({ preventScroll: true });
}
function setTypingEnabled(on) {
  for (const el of $("type-answer").querySelectorAll("input, button")) el.disabled = !on;
}
const hideTyping = () => $("type-answer").classList.add("hidden");

// ================================================================ routing
function route() {
  closeOverlay();
  const name = location.hash.replace("#", "");
  if (!["knight", "queen", "king"].includes(name)) {
    active = null;
    if (board) setInputMode("none");
    $("drill").classList.add("hidden");
    $("menu").classList.remove("hidden");
    document.title = "Experimental Corner";
    return;
  }
  $("menu").classList.add("hidden");
  $("drill").classList.remove("hidden");
  if (!board) createBoard();
  active = name;
  hardcore = $("hardcore-toggle").checked;
  $("drill").classList.toggle("hardcore", hardcore);
  $("answer-grid").classList.add("hidden");
  $("explain").classList.add("hidden");
  $("position-text").classList.add("hidden");
  hideTyping();
  hideBoard();
  hideNext();
  $("end-btn").onclick = () => ({ knight: knightSummary, queen: queenSummary, king: kingSummary })[name](false);
  ({ knight: startKnight, queen: startQueen, king: startKing })[name]();
}

// ================================================================ KNIGHT ROUTE
let ks = null;
const bestLevelThisVisit = { normal: 0, hardcore: 0 };
const bestKey = () => (hardcore ? "hardcore" : "normal");

function startKnight() {
  document.title = modeTitle("Knight route");
  setInputMode(hardcore ? "none" : "move");
  ks = { run: K.createRun(), puzzle: null, pos: null, moves: 0, solvedTimes: [], perfect: 0, solved: 0, misses: 0, longest: 0 };
  loadKnight(true);
}

function hearts() {
  const left = K.MISSES_TO_END - ks.run.misses;
  return `<span class="hearts" aria-label="${left} tries left">${"♥".repeat(left)}<span class="lost">${"♥".repeat(K.MISSES_TO_END - left)}</span></span>`;
}

function knightHeader() {
  const p = ks.puzzle;
  setHeader({
    badge: K.stepLabel(p.step),
    boss: p.step.kind === "boss",
    left: `Moves: ${ks.moves} / ${p.moveLimit} max`,
    right: hearts(),
    progress: ks.moves / p.moveLimit,
    task: hardcore ? `Reach ${p.target}` : "Reach the circled square",
    extra: `Shortest route: ${plural(p.shortest, "move")}`,
  });
}

async function loadKnight(withIntro) {
  locked = true;
  hideNext();
  ks.puzzle = K.nextPuzzle(ks.run);
  const p = ks.puzzle;
  ks.pos = p.start;
  ks.moves = 0;
  clearBoardMarks();
  await board.setPosition(placementFen([...p.pieces, { square: p.start, type: "n", color: "w" }]), false);
  board.addMarker(MARKER_TYPE.circlePrimary, p.target);
  knightHeader();
  hideBoard();
  if (hardcore) {
    setPositionText([
      ["Your knight", esc(p.start)],
      ["Target", esc(p.target)],
      ["Enemy (Black)", describePieces(p.pieces)],
    ]);
    showTyping({
      placeholder: `Squares after ${p.start}, e.g. ${knightSteps(p.start)[0]} …`,
      onSubmit: knightTyped,
      preview: knightPreview,
    });
    setFeedback("", `Type the squares your knight visits after <strong>${esc(p.start)}</strong>, ending on <strong>${esc(p.target)}</strong>. Don't land on a square that an enemy piece attacks.`);
  } else {
    setFeedback("", "Move your knight to the circled square. Don't land on a square that an enemy piece attacks.");
  }

  const begin = () => {
    closeOverlay();
    shownAt = performance.now();
    locked = false;
  };
  if (withIntro && p.step.kind === "boss") {
    const boss = K.BOSSES[p.step.boss];
    openOverlay(
      `<p class="boss-tag">Boss level</p><h2>${esc(boss.name)}</h2><p>${esc(boss.intro)}</p>
       <div class="actions"><button id="ov-go" class="primary">I'm ready</button></div>`,
      () => {
        $("ov-go").addEventListener("click", begin);
        $("ov-go").focus();
      }
    );
  } else begin();
}

function knightInput(e) {
  switch (e.type) {
    case INPUT_EVENT_TYPE.moveInputStarted: {
      board.removeLegalMovesMarkers();
      if (locked || e.squareFrom !== ks.pos) return false;
      const occupied = new Set(ks.puzzle.pieces.map((x) => x.square));
      board.addLegalMovesMarkers(knightSteps(ks.pos).filter((s) => !occupied.has(s)).map((to) => ({ to })));
      return true;
    }
    case INPUT_EVENT_TYPE.validateMoveInput: {
      board.removeLegalMovesMarkers();
      if (locked) return false;
      const j = K.judgeKnightMove(ks.puzzle, e.squareFrom, e.squareTo, isKnightStep);
      if (j.result === "illegal") return false;
      if (j.result === "occupied") {
        setFeedback("info", "<strong>No captures in this game.</strong> Find a way around the piece.");
        return false;
      }
      const from = ks.pos;
      ks.moves += 1;
      ks.pos = e.squareTo;
      if (j.result === "attacked") {
        locked = true;
        afterInput().then(() => knightMiss({ square: e.squareTo, attackers: j.attackers }));
        return true;
      }
      if (j.result === "target") {
        locked = true;
        afterInput().then(knightSolved);
        return true;
      }
      board.addMarker(MARKER_TYPE.dot, from);
      knightHeader();
      if (ks.moves >= ks.puzzle.moveLimit) {
        locked = true;
        afterInput().then(() => knightMiss({ outOfMoves: true }));
      } else {
        setFeedback("", `Safe! ${ks.moves === 1 ? "Keep going." : `${plural(ks.moves, "move")} so far.`}`);
      }
      return true;
    }
    case INPUT_EVENT_TYPE.moveInputCanceled:
      board.removeLegalMovesMarkers();
      return undefined;
    default:
      return undefined;
  }
}

function knightPreview({ squares, error }) {
  if (error) return "Type squares like <strong>c3 e4 f6</strong>.";
  if (!squares.length) return "&nbsp;";
  const p = ks.puzzle;
  const route = squares[0] === p.start ? squares : [p.start, ...squares];
  const n = route.length - 1;
  return `${route.map(esc).join(" → ")} <span>(${plural(n, "move")})</span>`;
}

// Hardcore: judge a typed route square by square, exactly as if it were played on the board.
// Typos (not a knight move, landing on a piece, stopping short) cost nothing; fix and check again.
async function knightTyped({ squares, error }) {
  const p = ks.puzzle;
  if (error || !squares.length) {
    setFeedback("info", "Type the squares your knight visits, for example <strong>c3 e4 f6</strong>.");
    return;
  }
  const route = squares[0] === p.start ? squares.slice(1) : squares;
  if (!route.length) {
    setFeedback("info", `Your knight is already on ${esc(p.start)}. Type the squares it moves to next.`);
    return;
  }
  const path = [p.start];
  let outcome = null;
  for (const to of route) {
    const from = path[path.length - 1];
    const j = K.judgeKnightMove(p, from, to, isKnightStep);
    if (j.result === "illegal") {
      setFeedback("info", `<strong>${esc(from)} to ${esc(to)} isn't a knight move.</strong> Fix your route and check again.`);
      return;
    }
    if (j.result === "occupied") {
      setFeedback("info", `<strong>There's a piece on ${esc(to)},</strong> and there are no captures in this game. Fix your route and check again.`);
      return;
    }
    path.push(to);
    if (j.result === "attacked") {
      outcome = { kind: "miss", square: to, attackers: j.attackers };
      break;
    }
    if (j.result === "target") {
      outcome = { kind: "solved" };
      break;
    }
    if (path.length - 1 >= p.moveLimit) {
      outcome = { kind: "miss", outOfMoves: true };
      break;
    }
  }
  if (!outcome) {
    const last = path[path.length - 1];
    setFeedback("info", `Your route stops on ${esc(last)}, not on ${esc(p.target)}. Finish the route and check again.`);
    return;
  }

  // Reveal the board with the route the student typed.
  locked = true;
  setTypingEnabled(false);
  ks.moves = path.length - 1;
  ks.pos = path[path.length - 1];
  const reachedTarget = outcome.kind === "solved";  // the target circle is already on the hidden board
  await board.setPosition(placementFen([...p.pieces, { square: ks.pos, type: "n", color: "w" }]), false);
  for (let i = 1; i < path.length; i++) board.addArrow(ARROW_TYPE.info, path[i - 1], path[i]);
  revealBoard();
  hideTyping();
  if (reachedTarget) knightSolved();
  else knightMiss(outcome);
}

function nextStepLabel() {
  const s = K.stepAt(ks.run.index);
  return s.kind === "boss" ? `Next: Boss level!` : `Next: Level ${s.level}`;
}

function knightSolved() {
  const p = ks.puzzle;
  const ms = performance.now() - shownAt;
  const wasBoss = p.step.kind === "boss";
  K.recordResult(ks.run, { solved: true, moves: ks.moves, shortest: p.shortest, ms });
  ks.solved += 1;
  ks.solvedTimes.push(ms);
  ks.longest = Math.max(ks.longest, p.shortest);
  const perfect = ks.moves === p.shortest;
  if (perfect) ks.perfect += 1;
  bestLevelThisVisit[bestKey()] = Math.max(bestLevelThisVisit[bestKey()], K.levelsCleared(ks.run));
  knightHeader();
  const head = wasBoss ? `<strong>Boss beaten: ${esc(K.BOSSES[p.step.boss].name)}!</strong> ` : "";
  setFeedback(
    "good",
    head +
      (perfect
        ? "<strong>Perfect!</strong> You found the shortest route."
        : `<strong>Made it!</strong> ${plural(ks.moves, "move")}. The shortest route was ${plural(p.shortest, "move")}.`)
  );
  showNext(nextStepLabel(), () => loadKnight(true));
}

async function knightMiss({ square, attackers, outOfMoves }) {
  const p = ks.puzzle;
  const ms = performance.now() - shownAt;
  const outcome = K.recordResult(ks.run, { solved: false, moves: ks.moves, shortest: p.shortest, ms });
  ks.misses += 1;
  knightHeader();

  let msg;
  if (outOfMoves) {
    msg = `<strong>Out of moves.</strong> You can use up to ${p.moveLimit}.`;
  } else {
    board.addMarker(MARKER_TYPE.circleDangerFilled, square);
    for (const a of attackers) {
      board.addMarker(MARKER_TYPE.frameDanger, a.square);
      board.addArrow(ARROW_TYPE.danger, a.square, square);
    }
    msg = `<strong>Ouch!</strong> ${esc(square)} is attacked by the ${attackers.map((a) => esc(pieceLabel(a))).join(" and the ")}.`;
  }
  setFeedback("bad", msg);
  await sleep(1400);

  // Show a safe route from the start.
  board.removeArrows();
  board.removeMarkers(MARKER_TYPE.dot);
  board.removeMarkers(MARKER_TYPE.circleDangerFilled);
  await board.setPosition(placementFen([...p.pieces, { square: p.start, type: "n", color: "w" }]), true);
  for (let i = 1; i < p.route.length; i++) board.addArrow(ARROW_TYPE.success, p.route[i - 1], p.route[i]);
  const routeText = p.route.map(esc).join(" → ");
  if (outcome === "over") {
    setFeedback("bad", `${msg}<br>A safe route was ${routeText}.<br><strong>That's 2 misses on this level, so the run is over.</strong>`);
    showNext("See your results", () => knightSummary(true));
  } else {
    setFeedback("bad", `${msg}<br>A safe route was ${routeText}.<br>You have one more try at this level, with a new position.`);
    showNext("Try a new position", () => loadKnight(false));
  }
}

function knightSummary(runOver) {
  locked = true;
  const run = ks.run;
  const cleared = K.levelsCleared(run);
  const best = (bestLevelThisVisit[bestKey()] = Math.max(bestLevelThisVisit[bestKey()], cleared));
  const reached = K.stepLabel(K.stepAt(run.index));
  const facts = [];
  facts.push(runOver ? `The run ended at ${reached}.` : `You stopped at ${reached}.`);
  if (run.bossesBeaten.length) facts.push(`Bosses beaten: ${run.bossesBeaten.map((b) => K.BOSSES[b].name).join(", ")}.`);
  if (ks.longest) facts.push(`Longest route solved: ${plural(ks.longest, "move")}.`);
  if (ks.misses) facts.push(`Misses: ${ks.misses}.`);
  facts.push(`Best this visit${hardcore ? " (hardcore)" : ""}: ${best ? `level ${best} cleared` : "no levels cleared yet"}.`);

  openOverlay(
    `<h2>${modeTitle(runOver ? "Run over" : "Run summary")}</h2>
     <div class="stat-grid">
       ${statTile(String(cleared), "Levels cleared")}
       ${statTile(String(ks.solved), "Puzzles solved")}
       ${statTile(ks.solved ? `${ks.perfect} / ${ks.solved}` : "–", "Shortest routes found")}
       ${statTile(formatMs(avg(ks.solvedTimes)), "Average time per solve")}
     </div>
     <ul class="fun-list">${facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
     <div class="actions">
       ${runOver ? "" : `<button id="ov-keep">Keep going</button>`}
       <button id="ov-again" class="primary">New run</button>
       <button id="ov-menu">Other games</button>
     </div>`,
    () => {
      $("ov-again").addEventListener("click", () => {
        closeOverlay();
        startKnight();
      });
      $("ov-menu").addEventListener("click", () => (location.hash = ""));
      if (!runOver) {
        $("ov-keep").addEventListener("click", () => {
          closeOverlay();
          locked = !$("next-btn").classList.contains("hidden");
        });
      }
      $("ov-again").focus();
    }
  );
}

// ================================================================ simple sessions (queen, king)
function newSession() {
  return { correct: 0, done: 0, streak: 0, bestStreak: 0, times: [], peak: 0 };
}
function recordSimple(s, correct) {
  s.done += 1;
  s.times.push(performance.now() - shownAt);
  if (correct) {
    s.correct += 1;
    s.streak += 1;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
  } else s.streak = 0;
}
function simpleSummary(s, title, peakLabel, onKeep) {
  locked = true;
  const tiles = s.done
    ? [
        statTile(String(s.done), "Puzzles done"),
        statTile(`${Math.round((s.correct / s.done) * 100)}%`, `Correct (${s.correct} of ${s.done})`),
        statTile(formatMs(avg(s.times)), "Average time"),
        statTile(String(s.bestStreak), "Best streak"),
      ]
    : [];
  openOverlay(
    `<h2>${esc(modeTitle(title))}</h2>
     ${s.done ? `<div class="stat-grid">${tiles.join("")}</div><ul class="fun-list"><li>${esc(peakLabel)}</li></ul>` : "<p>You haven't answered any puzzles yet.</p>"}
     <div class="actions">
       <button id="ov-keep" class="primary">Keep going</button>
       <button id="ov-menu">Other games</button>
     </div>`,
    () => {
      $("ov-keep").addEventListener("click", () => {
        closeOverlay();
        onKeep();
      });
      $("ov-menu").addEventListener("click", () => (location.hash = ""));
      $("ov-keep").focus();
    }
  );
}

// ================================================================ QUEEN PLACEMENT
let qs = null;

function startQueen() {
  document.title = modeTitle("Queen placement");
  setInputMode(hardcore ? "none" : "select");
  qs = { ...newSession(), puzzle: null, answered: false };
  loadQueen();
}

function queenHeader() {
  const pawns = Q.pawnsFor(qs.correct);
  const toNext = Q.CORRECT_PER_PAWN - (qs.correct % Q.CORRECT_PER_PAWN);
  setHeader({
    badge: "Queen placement",
    left: `Pawns: ${pawns} / ${Q.MAX_PAWNS}`,
    right: pawns < Q.MAX_PAWNS ? `Next pawn in ${toNext}` : "All pawns in play",
    progress: pawns >= Q.MAX_PAWNS ? 1 : (qs.correct % Q.CORRECT_PER_PAWN) / Q.CORRECT_PER_PAWN,
    task: "Where should the queen go?",
    extra: `Correct: ${qs.correct}`,
  });
}

async function loadQueen() {
  locked = true;
  hideNext();
  qs.answered = false;
  const pawns = Q.pawnsFor(qs.correct);
  qs.puzzle = Q.generateQueenPuzzle(pawns);
  qs.peak = Math.max(qs.peak, pawns);
  clearBoardMarks();
  await board.setPosition(placementFen(qs.puzzle.pawns.map((s) => ({ square: s, type: "p", color: "w" }))), false);
  for (const t of qs.puzzle.targets) board.addMarker(MARKER_TYPE.circlePrimary, t);
  queenHeader();
  hideBoard();
  if (hardcore) {
    setPositionText([
      ["Targets", [...qs.puzzle.targets].sort().map(esc).join(", ")],
      ["Pawns (blockers)", qs.puzzle.pawns.length ? [...qs.puzzle.pawns].sort().map(esc).join(", ") : "none"],
    ]);
    showTyping({ placeholder: "Queen square, e.g. d4", onSubmit: queenTyped, preview: queenPreview });
    setFeedback("", "Type the square where a queen would attack <strong>all three</strong> targets. Pawns block the queen's lines.");
  } else {
    setFeedback("", "Tap the square where a queen would attack <strong>all three</strong> circled squares. Pawns block the queen's lines.");
  }
  shownAt = performance.now();
  locked = false;
}

function queenPreview({ squares, error }) {
  if (error || squares.length > 1) return "Type one square, like <strong>d4</strong>.";
  return squares.length ? `Queen on <strong>${esc(squares[0])}</strong>` : "&nbsp;";
}

function queenTyped({ squares, error }) {
  if (error || squares.length !== 1) {
    setFeedback("info", "Type <strong>one</strong> square, for example <strong>d4</strong>.");
    return;
  }
  if (!Q.checkQueenAnswer(qs.puzzle, squares[0]).valid) {
    setFeedback("info", `${esc(squares[0])} isn't free. Pick an <strong>empty</strong> square, not a pawn or a target.`);
    return;
  }
  revealBoard();
  hideTyping();
  queenSelect(squares[0]);
}

function queenSelect(square) {
  if (locked || qs.answered) return;
  const p = qs.puzzle;
  const r = Q.checkQueenAnswer(p, square);
  if (!r.valid) {
    setFeedback("info", "Pick an <strong>empty</strong> square, not a pawn or a circled square.");
    return;
  }
  locked = true;
  qs.answered = true;
  const pawnsBefore = Q.pawnsFor(qs.correct);
  recordSimple(qs, r.correct);
  board.setPiece(square, "wq", true);
  for (const t of r.seen) board.addArrow(ARROW_TYPE.success, square, t);
  for (const t of r.missed) board.addMarker(MARKER_TYPE.circleDanger, t);
  const others = p.solutions.filter((s) => s !== square);
  let msg;
  if (r.correct) {
    others.forEach((s) => board.addMarker(MARKER_TYPE.framePrimary, s));
    msg = `<strong>Correct!</strong> The queen on ${esc(square)} attacks all three.`;
    if (others.length) msg += `<br>Also correct: ${others.map(esc).join(", ")} (outlined).`;
    if (Q.pawnsFor(qs.correct) > pawnsBefore) msg += `<br><strong>A new pawn joins the board!</strong>`;
  } else {
    p.solutions.forEach((s) => board.addMarker(MARKER_TYPE.framePrimary, s));
    msg = `<strong>Not quite.</strong> From ${esc(square)} the queen doesn't reach ${r.missed.map(esc).join(" or ")}.`;
    msg += `<br>${p.solutions.length === 1 ? "The answer was" : "Answers"}: ${p.solutions.map(esc).join(", ")} (outlined).`;
  }
  setFeedback(r.correct ? "good" : "bad", msg);
  queenHeader();
  showNext("Next puzzle", loadQueen);
}

function queenSummary() {
  simpleSummary(qs, "Queen placement", `Most pawns reached: ${qs.peak} of ${Q.MAX_PAWNS}.`, () => {
    locked = qs.answered;
  });
}

// ================================================================ KING MOVES
let gs = null;

function startKing() {
  document.title = modeTitle("King moves");
  setInputMode("none");
  gs = { ...newSession(), puzzle: null, answered: false };
  buildAnswerGrid();
  loadKing();
}

function buildAnswerGrid() {
  const grid = $("answer-grid");
  grid.innerHTML = "";
  for (let n = 0; n <= 8; n++) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = String(n);
    b.dataset.n = String(n);
    b.addEventListener("click", () => kingAnswer(n));
    grid.appendChild(b);
  }
}

function kingHeader() {
  const level = KG.levelFor(gs.correct);
  setHeader({
    badge: `King moves · Level ${level}`,
    left: level < KG.MAX_LEVEL ? `Next level in ${KG.CORRECT_PER_LEVEL - (gs.correct % KG.CORRECT_PER_LEVEL)}` : "Top level",
    right: `Correct: ${gs.correct}`,
    progress: level >= KG.MAX_LEVEL ? 1 : (gs.correct % KG.CORRECT_PER_LEVEL) / KG.CORRECT_PER_LEVEL,
    task: "How many squares can your king move to?",
    extra: "White to move",
  });
}

async function loadKing() {
  locked = true;
  hideNext();
  gs.answered = false;
  const level = KG.levelFor(gs.correct);
  gs.peak = Math.max(gs.peak, level);
  gs.puzzle = KG.generateKingPuzzle(level);
  clearBoardMarks();
  await board.setPosition(placementFen(gs.puzzle.pieces), false);
  kingHeader();
  hideBoard();
  setPositionText([
    ["Your pieces (White)", describePieces(gs.puzzle.pieces.filter((x) => x.color === "w"))],
    ["Enemy (Black)", describePieces(gs.puzzle.pieces.filter((x) => x.color === "b"))],
  ]);
  setFeedback("", `Your king is on <strong>${esc(gs.puzzle.whiteKing)}</strong>. Count the squares it can legally move to, including captures.`);
  $("explain").classList.add("hidden");
  $("answer-grid").classList.remove("hidden");
  for (const b of $("answer-grid").children) {
    b.disabled = false;
    b.className = "";
  }
  shownAt = performance.now();
  locked = false;
}

function kingAnswer(n) {
  if (locked || gs.answered) return;
  locked = true;
  gs.answered = true;
  const p = gs.puzzle;
  const correct = n === p.count;
  const levelBefore = KG.levelFor(gs.correct);
  recordSimple(gs, correct);
  for (const b of $("answer-grid").children) {
    b.disabled = true;
    const v = Number(b.dataset.n);
    if (v === p.count) b.classList.add("right");
    else if (v === n) b.classList.add("wrong");
  }
  for (const s of p.squares) board.addMarker(s.legal ? MARKER_TYPE.circlePrimary : MARKER_TYPE.circleDanger, s.square);
  revealBoard();

  let msg = correct
    ? `<strong>Correct!</strong> Your king has ${plural(p.count, "square")}.`
    : `<strong>Not quite.</strong> Your king has ${plural(p.count, "square")}, not ${n}.`;
  if (p.inCheck) msg += " Your king is in check!";
  if (correct && KG.levelFor(gs.correct) > levelBefore) msg += `<br><strong>Level up!</strong>`;
  setFeedback(correct ? "good" : "bad", msg);

  const order = (s) => (s.legal ? 0 : 1);
  $("explain").innerHTML = [...p.squares]
    .sort((a, b) => order(a) - order(b) || a.square.localeCompare(b.square))
    .map(
      (s) =>
        `<li class="${s.legal ? "ok" : "no"}"><span class="mark">${s.legal ? "✓" : "✗"}</span><strong>${esc(s.square)}</strong>: ${esc(s.reason)}</li>`
    )
    .join("");
  $("explain").classList.remove("hidden");
  kingHeader();
  showNext("Next position", loadKing);
}

function kingSummary() {
  simpleSummary(gs, "King moves", `Highest level reached: ${gs.peak} of ${KG.MAX_LEVEL}.`, () => {
    locked = gs.answered;
  });
}

// ================================================================ start
$("hardcore-toggle").checked = storedHardcore();
$("hardcore-toggle").addEventListener("change", (e) => storeHardcore(e.target.checked));
window.addEventListener("hashchange", route);
route();

// Read-only handle for automated tests and debugging in the browser console.
window.__drills = { get knight() { return ks; }, get queen() { return qs; }, get king() { return gs; }, get hardcore() { return hardcore; } };
