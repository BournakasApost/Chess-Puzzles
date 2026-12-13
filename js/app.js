import { Chessboard, COLOR, INPUT_EVENT_TYPE, FEN } from "../vendor/cm-chessboard/src/Chessboard.js";
import { Markers, MARKER_TYPE } from "../vendor/cm-chessboard/src/extensions/markers/Markers.js";
import { PromotionDialog } from "../vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js";
import { Chess } from "../vendor/chess.js/chess.js";
import { CLASS_COUNT, WRONG_MOVES_BEFORE_REVEAL, MISTAKES_TO_RESET, MISTAKES_TO_DEMOTE, className } from "./config.js";
import { judgeMove, needsPromotion, validatePuzzle, studentColor } from "./puzzle-engine.js";
import { createSession, recordResult, acceptPromotion, stayInClass, thresholdFor } from "./progression.js";
import { computeStats, formatMs } from "./stats.js";
import { bindHardcoreSwitch } from "./hardcore-setting.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------------------------------------------------------------- Lichess analysis
function lichessUrl(fen) {
  const color = fen.split(" ")[1] === "b" ? "black" : "white";
  return `https://lichess.org/analysis/standard/${fen.trim().replace(/ /g, "_")}?color=${color}`;
}

function fenForKey(key) {
  const isComp = key.startsWith("C");
  const id = Number(key.replace(/\D/g, ""));
  const p = (isComp ? data.compositions : data.puzzles).find((x) => x.id === id);
  return p ? p.fen : null;
}

// ---------------------------------------------------------------- state
const data = { puzzles: [], compositions: [], skipped: [], loadErrors: [] };
let session = null;
let board = null;
const queues = new Map();
const lastShown = new Map();
let selectedClass = 1;

let puzzle = null;
let puzzleKey = "";
let idx = 0; // index of the next line move to be played
let game = null;
let wrongMoves = 0;
let firstWrongMs = null;
let finished = true;
let locked = true;
let overlayOpen = false;

const timer = {
  acc: 0,
  last: null,
  reset() { this.acc = 0; this.last = null; },
  start() { if (this.last == null) this.last = performance.now(); },
  pause() { if (this.last != null) { this.acc += performance.now() - this.last; this.last = null; } },
  elapsed() { return this.acc + (this.last != null ? performance.now() - this.last : 0); },
};

// ---------------------------------------------------------------- loading
async function loadData() {
  const files = [
    ["data/puzzles.json", "puzzles", true],
    ["data/compositions.json", "compositions", false],
  ];
  for (const [file, key, requireClass] of files) {
    try {
      const res = await fetch(file, { cache: "no-cache" });
      if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
      const json = await res.json();
      for (const p of json.puzzles || []) {
        const label = `${key === "compositions" ? "C" : "#"}${p.id}`;
        const v = validatePuzzle(p, { requireClass });
        if (v.errors.length) {
          data.skipped.push(label);
          console.warn(`Skipped puzzle ${label}:`, v.errors);
          continue;
        }
        data[key].push(p);
      }
    } catch (e) {
      data.loadErrors.push(String(e.message || e));
      console.error(e);
    }
  }
}

function classCount(c) {
  return data.puzzles.filter((p) => p.class === c).length;
}

// ---------------------------------------------------------------- start screen
function buildStartScreen() {
  const grid = $("class-grid");
  grid.innerHTML = "";
  for (let c = 1; c <= CLASS_COUNT; c++) {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = `${c}<small>${classCount(c)} puzzles</small>`;
    b.setAttribute("aria-label", `Class ${c}, ${classCount(c)} puzzles`);
    if (c === selectedClass) b.classList.add("selected");
    b.addEventListener("click", () => {
      selectedClass = c;
      buildStartScreen();
    });
    grid.appendChild(b);
  }
  $("start-class").disabled = data.puzzles.length === 0;
  $("start-comp").disabled = data.compositions.length === 0;

  const notes = [];
  if (data.loadErrors.length) {
    notes.push(
      "Could not load the puzzle files. If you opened this page straight from a folder, serve it over http instead (for example: python3 -m http.server)."
    );
  }
  if (data.skipped.length) notes.push(`Skipped puzzles with errors: ${data.skipped.join(", ")} (see the browser console).`);
  $("load-note").textContent = notes.join(" ");
}

function startSession(mode) {
  session = createSession(mode === "class" ? selectedClass : 1, mode);
  queues.clear();
  lastShown.clear();
  $("start").classList.add("hidden");
  $("play").classList.remove("hidden");
  $("comp-picker").classList.toggle("hidden", mode !== "composition");
  if (mode === "composition") buildCompositionPicker();
  if (!board) createBoard();
  updateHeader();
  nextPuzzle();
}

function backToStart() {
  closeOverlay();
  timer.pause();
  session = null;
  puzzle = null;
  finished = true;
  locked = true;
  $("play").classList.add("hidden");
  $("start").classList.remove("hidden");
  buildStartScreen();
}

// ---------------------------------------------------------------- board
function createBoard() {
  board = new Chessboard($("board"), {
    position: FEN.empty,
    assetsUrl: "./vendor/cm-chessboard/assets/",
    style: {
      cssClass: "default",
      showCoordinates: true,
      pieces: { file: "pieces/standard.svg" },
      animationDuration: 250,
    },
    extensions: [{ class: Markers, props: { autoMarkers: MARKER_TYPE.frame } }, { class: PromotionDialog }],
  });
  board.enableMoveInput(onInput);
}

function onInput(event) {
  switch (event.type) {
    case INPUT_EVENT_TYPE.moveInputStarted: {
      board.removeLegalMovesMarkers();
      if (locked || finished || !game) return false;
      const moves = game.moves({ square: event.squareFrom, verbose: true });
      if (!moves.length) return false;
      board.addLegalMovesMarkers(moves);
      return true;
    }
    case INPUT_EVENT_TYPE.validateMoveInput: {
      board.removeLegalMovesMarkers();
      if (locked || finished) return false;
      return attemptMove(event.squareFrom, event.squareTo);
    }
    case INPUT_EVENT_TYPE.moveInputCanceled:
      board.removeLegalMovesMarkers();
      return undefined;
    default:
      return undefined;
  }
}

function syncBoard() {
  return Promise.resolve(board.state.moveInputProcess).then(() => board.setPosition(game.fen(), true));
}

// ---------------------------------------------------------------- picking puzzles
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildQueue(pool, lastId) {
  const ordered = pool.filter((p) => Number.isFinite(p.order)).sort((a, b) => a.order - b.order);
  const rest = shuffle(pool.filter((p) => !Number.isFinite(p.order)));
  const q = [...ordered, ...rest];
  if (q.length > 1 && q[0].id === lastId) q.push(q.shift());
  return q;
}

function nearestClassWithPuzzles(c) {
  for (let d = 0; d < CLASS_COUNT; d++) {
    if (c - d >= 1 && classCount(c - d) > 0) return c - d;
    if (c + d <= CLASS_COUNT && classCount(c + d) > 0) return c + d;
  }
  return null;
}

let fallbackNote = "";

function pickNext() {
  fallbackNote = "";
  let key;
  let pool;
  if (session.mode === "composition") {
    key = "comp";
    pool = data.compositions;
  } else {
    const cls = nearestClassWithPuzzles(session.currentClass);
    if (cls == null) return null;
    if (cls !== session.currentClass) {
      fallbackNote = `There are no puzzles in Class ${session.currentClass} yet, so here is one from Class ${cls}.`;
    }
    key = `c${cls}`;
    pool = data.puzzles.filter((p) => p.class === cls);
  }
  let q = queues.get(key);
  if (!q || !q.length) {
    q = buildQueue(pool, lastShown.get(key));
    queues.set(key, q);
  }
  const p = q.shift();
  lastShown.set(key, p.id);
  return p;
}

function nextPuzzle() {
  $("next-btn").classList.add("hidden");
  $("analyze-btn").classList.add("hidden");
  const p = pickNext();
  if (!p) {
    setFeedback("info", "There are no puzzles available yet.");
    return;
  }
  showPuzzle(p);
}

// ---------------------------------------------------------------- showing a puzzle
function setFeedback(kind, html) {
  const el = $("feedback");
  el.className = `feedback ${kind || ""}`;
  el.innerHTML = html;
}

async function showPuzzle(p) {
  puzzle = p;
  const isComp = session.mode === "composition";
  puzzleKey = isComp ? `C${p.id}` : `#${p.id}`;
  game = new Chess(p.fen);
  idx = 0;
  wrongMoves = 0;
  firstWrongMs = null;
  finished = false;
  locked = true;

  $("puzzle-num").textContent = isComp ? `Composition ${puzzleKey}` : `Puzzle ${puzzleKey}`;
  $("puzzle-theme").textContent = p.theme || "";
  $("next-btn").classList.add("hidden");
  $("analyze-btn").classList.add("hidden");
  if (isComp) $("comp-select").value = String(p.id);

  board.removeMarkers();
  const color = studentColor(p.fen) === "w" ? COLOR.white : COLOR.black;
  await board.setPosition(p.fen, false);
  if (board.getOrientation() !== color) await board.setOrientation(color, false);

  const side = color === COLOR.white ? "White" : "Black";
  setFeedback("", `<strong>${side} to move.</strong> Find the best move.` + (fallbackNote ? `<br><span class="muted">${esc(fallbackNote)}</span>` : ""));
  timer.reset();
  timer.start();
  locked = false;
}

function updateHeader() {
  if (!session) return;
  const isComp = session.mode === "composition";
  $("class-badge").textContent = isComp ? "Composition" : className(session.currentClass);
  const bar = $("progress-fill").parentElement;
  bar.classList.toggle("hidden", isComp);
  if (isComp) {
    $("progress-text").textContent = `Done this session: ${session.results.length}`;
    $("streak-text").textContent = "";
    return;
  }
  const c = session.currentClass;
  if (c >= CLASS_COUNT) {
    $("progress-text").textContent = "Top class";
    $("progress-fill").style.width = "100%";
  } else {
    const need = thresholdFor(c);
    $("progress-text").textContent = `${session.progress} / ${need} to Class ${c + 1}`;
    $("progress-fill").style.width = `${Math.min(100, (session.progress / need) * 100)}%`;
  }
  $("streak-text").textContent = session.mistakeStreak > 0 ? `Misses in a row: ${session.mistakeStreak}` : "";
}

// ---------------------------------------------------------------- moves
function attemptMove(from, to) {
  if (needsPromotion(puzzle, idx, from, to)) {
    const colorName = studentColor(puzzle.fen) === "w" ? COLOR.white : COLOR.black;
    board.showPromotionDialog(to, colorName, (res) => {
      if (res.type === "pieceSelected") {
        const accepted = processMove(from, to, res.piece.charAt(1));
        if (!accepted) syncBoard();
      } else {
        syncBoard();
      }
    });
    return true; // the pawn waits on the last rank until a piece is chosen
  }
  return processMove(from, to, null);
}

/** Returns true if the move should stay on the board. */
function processMove(from, to, promotion) {
  const j = judgeMove(puzzle, idx, from, to, promotion);

  if (j.result === "illegal") return false;

  if (j.result === "alt") {
    setFeedback("info", "<strong>That's a good move too</strong>, but I'm looking for a different one. Try again.");
    return false;
  }

  if (j.result === "wrong") {
    registerWrong();
    return false;
  }

  // main or final: the move is accepted
  game.move({ from: j.move.from, to: j.move.to, promotion: j.move.promotion || undefined });
  idx += 1;

  if (idx >= puzzle.line.length) {
    syncBoard().then(() => solved());
    return true;
  }

  locked = true;
  setFeedback("good", "<strong>Correct!</strong> Keep going.");
  syncBoard()
    .then(() => sleep(350))
    .then(async () => {
      game.move(puzzle.line[idx]);
      idx += 1;
      await board.setPosition(game.fen(), true);
      locked = false;
    });
  return true;
}

function registerWrong() {
  wrongMoves += 1;
  if (wrongMoves === 1) firstWrongMs = timer.elapsed();
  if (wrongMoves >= WRONG_MOVES_BEFORE_REVEAL) {
    locked = true;
    Promise.resolve(board.state.moveInputProcess).then(() => revealSolution());
    return;
  }
  setFeedback("bad", "<strong>Not quite.</strong> Have another look and try again. <span class=\"muted\">(This puzzle will count as a miss.)</span>");
}

async function revealSolution() {
  setFeedback("bad", "<strong>Not this time.</strong> Here is the solution:");
  board.removeMarkers();
  await sleep(500);
  while (idx < puzzle.line.length) {
    const mv = game.move(puzzle.line[idx]);
    if (idx % 2 === 0) {
      board.addMarker(MARKER_TYPE.framePrimary, mv.from);
      board.addMarker(MARKER_TYPE.framePrimary, mv.to);
    }
    idx += 1;
    await board.setPosition(game.fen(), true);
    await sleep(700);
  }
  finishPuzzle(true, "<strong>Not this time.</strong> The solution is shown on the board.");
}

function solved() {
  if (wrongMoves === 0) {
    finishPuzzle(false, "<strong>Solved!</strong> Nicely done.");
  } else {
    finishPuzzle(true, "<strong>You found it</strong>, but you needed another try, so this one counts as a miss.");
  }
}

// ---------------------------------------------------------------- finishing and progression
function finishPuzzle(failed, message) {
  timer.pause();
  finished = true;
  locked = true;
  const result = {
    key: puzzleKey,
    id: puzzle.id,
    theme: puzzle.theme || "",
    composition: session.mode === "composition",
    class: puzzle.class ?? null,
    failed,
    totalMs: timer.elapsed(),
    firstWrongMs,
    wrongMoves,
  };
  const { event } = recordResult(session, result);

  let extra = "";
  if (event === "reset") {
    extra =
      session.mistakeStreak === 0
        ? `<br><span class="muted">${MISTAKES_TO_DEMOTE} misses in a row: your progress for this class is back to 0.</span>`
        : `<br><span class="muted">${MISTAKES_TO_RESET} misses in a row: your progress for this class is back to 0.</span>`;
  }
  setFeedback(failed ? "bad" : "good", message + extra);
  updateHeader();
  $("next-btn").classList.remove("hidden");
  $("analyze-btn").href = lichessUrl(puzzle.fen);
  $("analyze-btn").classList.remove("hidden");
  $("next-btn").focus({ preventScroll: true });

  if (event === "offer-promotion") setTimeout(showPromotionOffer, 700);
  if (event === "demote") setTimeout(showDemoteDialog, 700);
}

function showPromotionOffer() {
  const c = session.currentClass;
  openOverlay(
    `<h2>Well done!</h2>
     <p>You've solved ${session.progress} puzzles in ${esc(className(c))}. Would you like to move up to Class ${c + 1}, or stay here and keep practising?</p>
     <div class="actions">
       <button id="ov-up" class="primary">Move up to Class ${c + 1}</button>
       <button id="ov-stay">Stay in Class ${c}</button>
     </div>`,
    () => {
      $("ov-up").addEventListener("click", () => {
        acceptPromotion(session);
        queues.delete(`c${session.currentClass}`);
        updateHeader();
        closeOverlay();
      });
      $("ov-stay").addEventListener("click", () => {
        stayInClass(session);
        updateHeader();
        closeOverlay();
      });
      $("ov-up").focus();
    }
  );
}

function showDemoteDialog() {
  const c = session.currentClass;
  openOverlay(
    `<h2>Let's take a step back</h2>
     <p>That was ${MISTAKES_TO_DEMOTE} misses in a row, so you're moving down to ${esc(className(c))}. Build up from here, you'll be back soon.</p>
     <div class="actions"><button id="ov-ok" class="primary">OK</button></div>`,
    () => {
      $("ov-ok").addEventListener("click", () => {
        queues.delete(`c${session.currentClass}`);
        updateHeader();
        closeOverlay();
      });
      $("ov-ok").focus();
    }
  );
}

// ---------------------------------------------------------------- composition picker
function buildCompositionPicker() {
  const sel = $("comp-select");
  sel.innerHTML = "";
  for (const p of data.compositions) {
    const o = document.createElement("option");
    o.value = String(p.id);
    o.textContent = `C${p.id} · ${p.theme || "Composition"}`;
    sel.appendChild(o);
  }
}

// ---------------------------------------------------------------- overlay + stats
function openOverlay(html, bind) {
  overlayOpen = true;
  const ov = $("overlay");
  ov.innerHTML = `<div class="dialog">${html}</div>`;
  ov.classList.remove("hidden");
  timer.pause();
  bind?.();
}

function closeOverlay() {
  overlayOpen = false;
  $("overlay").classList.add("hidden");
  $("overlay").innerHTML = "";
  if (puzzle && !finished && !document.hidden) timer.start();
}

function statTile(value, label) {
  return `<div class="stat"><div class="v">${esc(value)}</div><div class="l">${esc(label)}</div></div>`;
}

function showStats() {
  const st = computeStats(session);
  const isComp = session.mode === "composition";

  if (st.attempted === 0) {
    openOverlay(
      `<h2>Session summary</h2><p>You haven't finished any puzzles yet.</p>
       <div class="actions"><button id="ov-keep" class="primary">Keep going</button><button id="ov-new">Start over</button></div>`,
      bindStatsButtons
    );
    return;
  }

  const tiles = [
    statTile(String(st.attempted), "Puzzles done"),
    statTile(`${st.percentCorrect}%`, `Correct first try (${st.correct} of ${st.attempted})`),
    statTile(formatMs(st.avgTimeBeforeWrongMs), "Average time before a wrong move"),
    statTile(formatMs(st.avgSolveTimeMs), "Average time on a first-try solve"),
  ];

  const facts = [];
  if (!isComp) {
    let journey = `Started in Class ${st.startClass}, now in Class ${st.endClass}.`;
    const ups = st.classChanges.filter((c) => c.reason === "promoted").length;
    if (ups) journey += ` Moved up ${ups} ${ups === 1 ? "time" : "times"}.`;
    facts.push(journey);
  }
  if (st.fastest) facts.push(`Fastest solve: ${st.fastest.key} in ${formatMs(st.fastest.ms)}.`);
  if (st.longest && st.attempted > 1) facts.push(`Longest think: ${st.longest.key} took ${formatMs(st.longest.ms)}.`);
  if (st.bestSolvedStreak >= 2) facts.push(`Best streak: ${st.bestSolvedStreak} first-try solves in a row.`);
  if (st.mostMissed) facts.push(`Trickiest theme: ${st.mostMissed.theme} (${st.mostMissed.failed} missed).`);
  if (st.nailed.length) facts.push(`Themes you nailed: ${st.nailed.join(", ")}.`);
  if (st.solvedPerMinute != null && st.correct > 0) facts.push(`Pace: ${st.solvedPerMinute} first-try solves per minute of puzzle time.`);
  facts.push(`Session length: ${formatMs(st.totalSessionMs)}.`);

  const missed = st.failedList.length
    ? `<h2>Puzzles to look at again</h2>
       <ul class="fail-list">${st.failedList
         .map(
           (f) =>
{
             const fen = fenForKey(f.key);
             const link = fen
               ? ` <a href="${esc(lichessUrl(fen))}" target="_blank" rel="noopener">Analyze &#8599;</a>`
               : "";
             return `<li><span><strong>${esc(f.key)}</strong> <span class="t">${esc(f.theme || "")}</span></span><span class="t">${formatMs(f.totalMs)}${link}</span></li>`;
           }
         )
         .join("")}</ul>`
    : `<p><strong>No misses this session. Excellent!</strong></p>`;

  openOverlay(
    `<h2>Session summary</h2>
     <div class="stat-grid">${tiles.join("")}</div>
     <ul class="fun-list">${facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
     ${missed}
     <div class="actions"><button id="ov-keep" class="primary">Keep going</button><button id="ov-new">New session</button></div>`,
    bindStatsButtons
  );
}

function bindStatsButtons() {
  $("ov-keep").addEventListener("click", closeOverlay);
  $("ov-new").addEventListener("click", backToStart);
  $("ov-keep").focus();
}

// ---------------------------------------------------------------- wiring
document.addEventListener("visibilitychange", () => {
  if (!puzzle || finished || overlayOpen) return;
  if (document.hidden) timer.pause();
  else timer.start();
});

$("start-class").addEventListener("click", () => startSession("class"));
$("start-comp").addEventListener("click", () => startSession("composition"));
$("next-btn").addEventListener("click", nextPuzzle);
$("end-btn").addEventListener("click", showStats);
$("comp-select").addEventListener("change", (e) => {
  const p = data.compositions.find((x) => String(x.id) === e.target.value);
  if (p) showPuzzle(p);
});

bindHardcoreSwitch(document.getElementById("hardcore-toggle"));

(async () => {
  await loadData();
  buildStartScreen();
})();
