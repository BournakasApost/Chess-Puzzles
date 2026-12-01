import { Chessboard, COLOR, INPUT_EVENT_TYPE, FEN, POINTER_EVENTS } from "../vendor/cm-chessboard/src/Chessboard.js";
import { Markers } from "../vendor/cm-chessboard/src/extensions/markers/Markers.js";
import { PromotionDialog } from "../vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js";
import { Chess, validateFen } from "../vendor/chess.js/chess.js";
import { validatePuzzle, resolveMove } from "./puzzle-engine.js";
import { CLASS_COUNT } from "./config.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ------------------------------------------------------------------ data store
const store = {
  puzzle: { file: "puzzles.json", url: "data/puzzles.json", note: "", puzzles: [] },
  composition: { file: "compositions.json", url: "data/compositions.json", note: "", puzzles: [] },
};
let dirty = false;
let editingId = null; // id of the puzzle loaded for editing (same type), or null for a new puzzle
let editingType = null;

// ------------------------------------------------------------------ editor state
const st = {
  stage: "setup", // "setup" | "solution"
  fen: null, // locked starting FEN
  line: [],
  alts: {}, // line index -> [SAN, ...]  (the final index becomes "anyOf" on export)
  game: null, // Chess at the end of the line
  viewIdx: null, // null = end of the line, otherwise the position BEFORE line[viewIdx]
  selectedIdx: null,
  altEntry: false,
};
window.__editor = { st, store }; // handy for debugging in the browser console
let selectedPiece; // undefined = none, "" = eraser, "wk".. = piece
let board;
let squareSelectOn = false;
let moveInputOn = false;

// ------------------------------------------------------------------ helpers
function fenAt(idx) {
  const g = new Chess(st.fen);
  for (let i = 0; i < idx; i++) g.move(st.line[i]);
  return g.fen();
}
function replayGame() {
  const g = new Chess(st.fen);
  for (const san of st.line) g.move(san);
  return g;
}
function currentGame() {
  return st.viewIdx == null ? st.game : new Chess(fenAt(st.viewIdx));
}
function finalIdx() {
  return st.line.length % 2 === 1 ? st.line.length - 1 : null;
}
function studentColorOf(fen) {
  return fen.split(" ")[1] === "b" ? COLOR.black : COLOR.white;
}
function nextFreeId(type) {
  return store[type].puzzles.reduce((m, p) => Math.max(m, p.id), 0) + 1;
}
function currentType() {
  return $("type").value;
}
function setMsg(el, kind, text) {
  el.innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : "";
}

// ------------------------------------------------------------------ board
function createBoard() {
  board = new Chessboard($("board"), {
    position: FEN.empty,
    assetsUrl: "./vendor/cm-chessboard/assets/",
    style: { cssClass: "default", showCoordinates: true, pieces: { file: "pieces/standard.svg" }, animationDuration: 200 },
    extensions: [{ class: Markers }, { class: PromotionDialog }],
  });
}

function useSquareSelect() {
  if (moveInputOn) {
    board.disableMoveInput();
    moveInputOn = false;
  }
  if (!squareSelectOn) {
    board.enableSquareSelect(POINTER_EVENTS.pointerdown, onSquare);
    squareSelectOn = true;
  }
}
function useMoveInput() {
  if (squareSelectOn) {
    board.disableSquareSelect(POINTER_EVENTS.pointerdown);
    squareSelectOn = false;
  }
  if (!moveInputOn) {
    board.enableMoveInput(onInput);
    moveInputOn = true;
  }
}

// ------------------------------------------------------------------ stage 1: set up the position
const PALETTE = [
  ["wk", "♔", "White king"], ["wq", "♕", "White queen"], ["wr", "♖", "White rook"], ["wb", "♗", "White bishop"],
  ["wn", "♘", "White knight"], ["wp", "♙", "White pawn"], ["", "✕", "Eraser"],
  ["bk", "♚", "Black king"], ["bq", "♛", "Black queen"], ["br", "♜", "Black rook"], ["bb", "♝", "Black bishop"],
  ["bn", "♞", "Black knight"], ["bp", "♟", "Black pawn"],
];

function buildPalette() {
  const wrap = $("palette");
  wrap.innerHTML = "";
  for (const [code, glyph, label] of PALETTE) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = glyph;
    b.setAttribute("aria-label", label);
    b.dataset.piece = code;
    b.addEventListener("click", () => {
      selectedPiece = selectedPiece === code ? undefined : code;
      for (const x of wrap.children) x.classList.toggle("selected", x.dataset.piece === selectedPiece);
    });
    wrap.appendChild(b);
  }
}

function onSquare({ square }) {
  if (!square || selectedPiece === undefined) return;
  board.setPiece(square, selectedPiece === "" ? null : selectedPiece, false);
  refreshSetup();
}

function parsePlacement(placement) {
  return placement.split("/").map((row) => {
    const out = [];
    for (const ch of row) {
      if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) out.push("");
      else out.push(ch);
    }
    return out;
  });
}

function castlingAllowed(placement) {
  const b = parsePlacement(placement);
  const allowed = new Set();
  if (b[7]?.[4] === "K" && b[7]?.[7] === "R") allowed.add("K");
  if (b[7]?.[4] === "K" && b[7]?.[0] === "R") allowed.add("Q");
  if (b[0]?.[4] === "k" && b[0]?.[7] === "r") allowed.add("k");
  if (b[0]?.[4] === "k" && b[0]?.[0] === "r") allowed.add("q");
  return allowed;
}

function buildFenFromControls() {
  const placement = board.getPosition().split(" ")[0];
  const turn = document.querySelector('input[name="turn"]:checked').value;
  const allowed = castlingAllowed(placement);
  let flags = "";
  for (const box of document.querySelectorAll(".castle")) {
    if (box.checked && !allowed.has(box.value)) box.checked = false; // quietly drop impossible rights
  }
  for (const f of ["K", "Q", "k", "q"]) {
    const box = document.querySelector(`.castle[value="${f}"]`);
    if (box.checked) flags += f;
  }
  return `${placement} ${turn} ${flags || "-"} - 0 1`;
}

function checkFen(fen) {
  const v = validateFen(fen);
  if (!v.ok) return v.error;
  try {
    new Chess(fen);
    // the side NOT to move must not be in check
    const parts = fen.split(" ");
    parts[1] = parts[1] === "w" ? "b" : "w";
    parts[3] = "-";
    if (new Chess(parts.join(" ")).isCheck()) return "The side that is not to move is in check, which is not a legal position.";
  } catch (e) {
    return String(e.message || e);
  }
  return null;
}

function refreshSetup() {
  const fen = buildFenFromControls();
  $("fen").value = fen;
  const err = checkFen(fen);
  setMsg($("setup-msg"), err ? "error" : "ok", err ? err : "Position looks fine.");
  return { fen, err };
}

function loadFenIntoControls(fen) {
  const parts = fen.trim().split(/\s+/);
  board.setPosition(fen, false);
  const turn = parts[1] === "b" ? "b" : "w";
  document.querySelector(`input[name="turn"][value="${turn}"]`).checked = true;
  const rights = parts[2] || "-";
  for (const box of document.querySelectorAll(".castle")) box.checked = rights.includes(box.value);
  refreshSetup();
}

// ------------------------------------------------------------------ stage switching
function showStage(stage) {
  st.stage = stage;
  $("setup-panel").classList.toggle("hidden", stage !== "setup");
  $("solution-panel").classList.toggle("hidden", stage !== "solution");
}

function enterSetup() {
  showStage("setup");
  useSquareSelect();
  board.removeMarkers();
  if (st.fen) loadFenIntoControls(st.fen);
  else refreshSetup();
  renderAll();
}

async function enterSolution() {
  showStage("solution");
  useMoveInput();
  st.game = replayGame();
  st.viewIdx = null;
  st.selectedIdx = null;
  st.altEntry = false;
  const color = studentColorOf(st.fen);
  await board.setPosition(st.game.fen(), false);
  if (board.getOrientation() !== color) await board.setOrientation(color, false);
  renderAll();
}

function lockPosition() {
  const { fen, err } = refreshSetup();
  if (err) return;
  if (st.fen !== fen) {
    st.line = [];
    st.alts = {};
  }
  st.fen = fen;
  enterSolution();
}

function editPosition() {
  if (st.line.length && !window.confirm("Changing the position will clear the solution you recorded. Continue?")) return;
  st.line = [];
  st.alts = {};
  enterSetup();
}

// ------------------------------------------------------------------ stage 2: solution
function onInput(e) {
  switch (e.type) {
    case INPUT_EVENT_TYPE.moveInputStarted: {
      board.removeLegalMovesMarkers();
      if (st.stage !== "solution") return false;
      if (st.viewIdx != null && !st.altEntry) {
        $("solution-hint").textContent = "You are looking at an earlier position. Click “Back to end of line” to keep adding moves.";
        return false;
      }
      const moves = currentGame().moves({ square: e.squareFrom, verbose: true });
      if (!moves.length) return false;
      board.addLegalMovesMarkers(moves);
      return true;
    }
    case INPUT_EVENT_TYPE.validateMoveInput:
      board.removeLegalMovesMarkers();
      return tryMove(e.squareFrom, e.squareTo);
    case INPUT_EVENT_TYPE.moveInputCanceled:
      board.removeLegalMovesMarkers();
      return undefined;
    default:
      return undefined;
  }
}

function syncAfterInput() {
  return Promise.resolve(board.state.moveInputProcess).then(() => showBoard());
}

async function showBoard() {
  const fen = st.viewIdx == null ? st.game.fen() : fenAt(st.viewIdx);
  board.removeMarkers();
  await board.setPosition(fen, true);
}

function tryMove(from, to) {
  if (st.viewIdx != null && !st.altEntry) return false;
  const g = currentGame();
  const candidates = g.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
  if (!candidates.length) return false;
  if (candidates[0].promotion) {
    board.showPromotionDialog(to, g.turn() === "w" ? COLOR.white : COLOR.black, (res) => {
      if (res.type === "pieceSelected") commitMove(from, to, res.piece.charAt(1));
      else syncAfterInput();
    });
    return true;
  }
  commitMove(from, to, undefined);
  return true;
}

function commitMove(from, to, promotion) {
  const g = currentGame();
  const m = g.move({ from, to, promotion });
  if (st.altEntry) {
    addAlternative(st.selectedIdx, m);
  } else {
    st.line.push(m.san);
    st.game = g;
  }
  syncAfterInput();
  renderAll();
}

function addAlternative(idx, move) {
  const before = fenAt(idx);
  const main = resolveMove(before, st.line[idx]);
  const same = main && main.from === move.from && main.to === move.to && (main.promotion || null) === (move.promotion || null);
  const hint = $("solution-hint");
  st.altEntry = false;
  if (same) {
    hint.textContent = `${move.san} is already the main move, so nothing was added.`;
    return;
  }
  const list = (st.alts[idx] ||= []);
  if (list.includes(move.san)) {
    hint.textContent = `${move.san} was already added.`;
    return;
  }
  list.push(move.san);
  hint.textContent = `Added ${move.san}. You can add another, or click “Back to end of line”.`;
}

function undoLast() {
  if (st.altEntry) {
    st.altEntry = false;
    renderAll();
    return;
  }
  if (!st.line.length) return;
  st.line.pop();
  for (const k of Object.keys(st.alts)) if (Number(k) >= st.line.length) delete st.alts[k];
  st.viewIdx = null;
  st.selectedIdx = null;
  st.game = replayGame();
  showBoard();
  renderAll();
}

function clearLine() {
  if (st.line.length && !window.confirm("Clear the whole solution?")) return;
  st.line = [];
  st.alts = {};
  st.viewIdx = null;
  st.selectedIdx = null;
  st.altEntry = false;
  st.game = replayGame();
  showBoard();
  renderAll();
}

function selectMove(idx) {
  st.selectedIdx = idx;
  st.viewIdx = idx;
  st.altEntry = false;
  showBoard();
  renderAll();
}

function backToEnd() {
  st.viewIdx = null;
  st.altEntry = false;
  showBoard();
  renderAll();
}

function startAltEntry() {
  if (st.selectedIdx == null || st.selectedIdx % 2 !== 0) return;
  st.viewIdx = st.selectedIdx;
  st.altEntry = true;
  showBoard();
  renderAll();
}

// ------------------------------------------------------------------ rendering
function renderLine() {
  const list = $("movelist");
  list.innerHTML = st.line.length
    ? st.line
        .map((san, i) => {
          const label = i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san;
          const cls = ["movechip", i % 2 === 0 ? "student" : "", st.selectedIdx === i ? "selected" : ""].join(" ");
          return `<button type="button" class="${cls}" data-idx="${i}">${esc(label)}</button>`;
        })
        .join("")
    : `<span class="muted">No moves yet.</span>`;
  list.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => selectMove(Number(b.dataset.idx))));

  const fi = finalIdx();
  const parts = [];
  for (const k of Object.keys(st.alts).map(Number).sort((a, b) => a - b)) {
    const alts = st.alts[k];
    if (!alts?.length || k >= st.line.length) continue;
    const label =
      k === fi
        ? "Also accepted as the final move"
        : `Good alternatives to move ${k / 2 + 1} (${st.line[k]})`;
    parts.push(
      `<div style="margin:4px 0"><span class="muted">${esc(label)}:</span> ` +
        alts
          .map((san) => `<button type="button" class="movechip" data-rm="${k}|${esc(san)}" aria-label="Remove ${esc(san)}">${esc(san)} ✕</button>`)
          .join(" ") +
        `</div>`
    );
  }
  $("altlist").innerHTML = parts.join("");
  $("altlist").querySelectorAll("[data-rm]").forEach((b) =>
    b.addEventListener("click", () => {
      const [k, san] = b.dataset.rm.split("|");
      st.alts[k] = (st.alts[k] || []).filter((s) => s !== san);
      renderAll();
    })
  );
}

function renderControls() {
  const fi = finalIdx();
  const addBtn = $("btn-add-alt");
  const canAlt = st.selectedIdx != null && st.selectedIdx % 2 === 0 && !st.altEntry;
  addBtn.disabled = !canAlt;
  addBtn.textContent =
    st.selectedIdx != null && st.selectedIdx === fi ? "Add another accepted final answer" : "Add a good alternative for this move";
  $("btn-cancel-alt").classList.toggle("hidden", !st.altEntry);
  $("btn-back-end").classList.toggle("hidden", st.viewIdx == null);
  $("btn-undo").disabled = !st.line.length && !st.altEntry;

  const hint = $("solution-hint");
  if (st.altEntry) {
    hint.textContent = `Play the alternative for move ${st.selectedIdx / 2 + 1} on the board.`;
  } else if (st.viewIdx != null) {
    if (!hint.textContent.startsWith("Added") && !hint.textContent.includes("already")) {
      hint.textContent = "Showing the position before the selected move. Select a student move to add alternatives, or go back to the end of the line.";
    }
  } else if (!st.line.length) {
    hint.textContent = "Make the student's first move on the board.";
  } else if (st.line.length % 2 === 1) {
    hint.textContent = "The solution can end here. To continue the line, play the opponent's reply.";
  } else {
    hint.textContent = "Now play the student's next move.";
  }
}

// ------------------------------------------------------------------ puzzle object, checks, saving
function buildPuzzle() {
  const type = currentType();
  const fi = finalIdx();
  const alternatives = {};
  const anyOf = [];
  for (const [k, list] of Object.entries(st.alts)) {
    const i = Number(k);
    if (!list?.length || i >= st.line.length) continue;
    if (i === fi) anyOf.push(...list);
    else alternatives[k] = [...list];
  }
  const p = { id: Number($("pid").value) };
  if (type === "puzzle") p.class = Number($("pclass").value);
  p.theme = $("theme").value.trim();
  p.fen = st.fen;
  p.line = [...st.line];
  if (Object.keys(alternatives).length) p.alternatives = alternatives;
  if (anyOf.length) p.anyOf = anyOf;
  const ord = $("porder").value.trim();
  if (ord !== "" && Number.isFinite(Number(ord))) p.order = Number(ord);
  return p;
}

function refreshChecks() {
  const box = $("messages");
  if (st.stage !== "solution" || !st.fen) {
    box.innerHTML = `<div class="msg warn">Set up the position and record the solution to see checks here.</div>`;
    return;
  }
  const type = currentType();
  const p = buildPuzzle();
  const { errors, warnings } = validatePuzzle(p, { requireClass: type === "puzzle" });
  const extra = [];
  const existing = store[type].puzzles.find((x) => x.id === p.id);
  if (existing && !(editingId === p.id && editingType === type)) {
    extra.push(`Number ${p.id} is already used by “${existing.theme || "untitled"}”. Saving will replace it.`);
  }
  $("id-note").textContent = existing
    ? editingId === p.id && editingType === type
      ? `Editing existing puzzle ${p.id}.`
      : `Number ${p.id} is taken.`
    : "New puzzle.";
  const html =
    errors.map((m) => `<div class="msg error">${esc(m)}</div>`).join("") +
    [...warnings, ...extra].map((m) => `<div class="msg warn">${esc(m)}</div>`).join("") +
    (!errors.length && !warnings.length && !extra.length ? `<div class="msg ok">No problems found.</div>` : "");
  box.innerHTML = html;
}

function renderAll() {
  renderLine();
  renderControls();
  refreshChecks();
}

function savePuzzle() {
  const type = currentType();
  if (st.stage !== "solution") return setMsg($("save-msg"), "error", "Finish the position and solution first.");
  const p = buildPuzzle();
  const { errors } = validatePuzzle(p, { requireClass: type === "puzzle" });
  if (errors.length) return setMsg($("save-msg"), "error", "Fix the errors above before saving.");
  const list = store[type].puzzles;
  const i = list.findIndex((x) => x.id === p.id);
  if (i >= 0) list[i] = p;
  else list.push(p);
  list.sort((a, b) => a.id - b.id);
  editingId = p.id;
  editingType = type;
  setDirty(true);
  rebuildExisting();
  rebuildThemes();
  setMsg($("save-msg"), "ok", `Saved ${type === "puzzle" ? "puzzle #" : "composition C"}${p.id}. Remember to download the file.`);
  refreshChecks();
}

async function copyJson() {
  if (st.stage !== "solution") return setMsg($("save-msg"), "error", "Finish the position and solution first.");
  const text = JSON.stringify(buildPuzzle(), null, 2);
  try {
    await navigator.clipboard.writeText(text);
    setMsg($("save-msg"), "ok", "Copied to the clipboard.");
  } catch {
    window.prompt("Copy this JSON:", text);
  }
}

// ------------------------------------------------------------------ loading / editing existing puzzles
function rebuildExisting() {
  const sel = $("existing");
  const type = currentType();
  sel.innerHTML = `<option value="">Choose a puzzle…</option>`;
  for (const p of store[type].puzzles) {
    const o = document.createElement("option");
    o.value = String(p.id);
    const prefix = type === "puzzle" ? `#${p.id} · Class ${p.class}` : `C${p.id}`;
    o.textContent = `${prefix} · ${p.theme || "untitled"}`;
    sel.appendChild(o);
  }
  if (editingId != null && editingType === type) sel.value = String(editingId);
}

function rebuildThemes() {
  const themes = new Set();
  for (const t of Object.values(store)) for (const p of t.puzzles) if (p.theme) themes.add(p.theme);
  $("themes").innerHTML = [...themes].map((t) => `<option value="${esc(t)}"></option>`).join("");
}

function loadPuzzle(p, type) {
  $("type").value = type;
  onTypeChange(true);
  $("pid").value = p.id;
  if (type === "puzzle") $("pclass").value = String(p.class);
  $("porder").value = p.order ?? "";
  $("theme").value = p.theme || "";
  st.fen = p.fen;
  st.line = [...p.line];
  st.alts = {};
  for (const [k, list] of Object.entries(p.alternatives || {})) st.alts[k] = [...list];
  const fi = p.line.length - 1;
  if (p.anyOf?.length) st.alts[fi] = [...(st.alts[fi] || []), ...p.anyOf];
  editingId = p.id;
  editingType = type;
  setMsg($("save-msg"), "", "");
  loadFenIntoControls(p.fen); // keeps stage-1 controls in sync for later edits
  enterSolution();
}

function newPuzzle() {
  const type = currentType();
  editingId = null;
  editingType = null;
  st.fen = null;
  st.line = [];
  st.alts = {};
  st.viewIdx = null;
  st.selectedIdx = null;
  st.altEntry = false;
  $("pid").value = nextFreeId(type);
  $("theme").value = "";
  $("porder").value = "";
  $("existing").value = "";
  setMsg($("save-msg"), "", "");
  board.setPosition(FEN.empty, false);
  for (const box of document.querySelectorAll(".castle")) box.checked = false;
  document.querySelector('input[name="turn"][value="w"]').checked = true;
  enterSetup();
}

function onTypeChange(fromLoad = false) {
  const type = currentType();
  $("class-wrap").classList.toggle("hidden", type !== "puzzle");
  rebuildExisting();
  if (!fromLoad) {
    editingId = null;
    editingType = null;
    $("pid").value = nextFreeId(type);
  }
  refreshChecks();
}

// ------------------------------------------------------------------ files
function setDirty(v) {
  dirty = v;
  $("dirty").classList.toggle("hidden", !v);
}

function serialize(entry) {
  const obj = {};
  if (entry.note) obj._note = entry.note;
  obj.puzzles = [...entry.puzzles].sort((a, b) => a.id - b.id);
  let s = JSON.stringify(obj, null, 2);
  // keep short string arrays on one line so the file stays readable in GitHub diffs
  s = s.replace(/\[\s*((?:"(?:[^"\\]|\\.)*"\s*,?\s*)+)\]/g, (m, inner) => "[" + inner.replace(/\s*,\s*/g, ", ").trim() + "]");
  return s + "\n";
}

function download(filename, text) {
  const blob = new Blob([text], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function downloadType(type) {
  download(store[type].file, serialize(store[type]));
  // the dirty flag stays on until both files are handled; only clear it when nothing else is unsaved
  setDirty(false);
}

async function loadStoreFromUrl(type) {
  try {
    const res = await fetch(store[type].url, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    store[type].note = json._note || "";
    store[type].puzzles = json.puzzles || [];
    return true;
  } catch (e) {
    $("file-msg").textContent = `Could not load ${store[type].url} (${e.message}). Use the file pickers below instead.`;
    return false;
  }
}

function loadStoreFromFile(type, file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const json = JSON.parse(reader.result);
      store[type].note = Array.isArray(json) ? "" : json._note || "";
      store[type].puzzles = Array.isArray(json) ? json : json.puzzles || [];
      $("file-msg").textContent = `Loaded ${store[type].puzzles.length} puzzles from ${file.name}.`;
      if (currentType() === type) {
        if (editingId == null) $("pid").value = nextFreeId(type);
        rebuildExisting();
      }
      rebuildThemes();
      refreshChecks();
    } catch (e) {
      $("file-msg").textContent = `That file could not be read: ${e.message}`;
    }
  };
  reader.readAsText(file);
}

// ------------------------------------------------------------------ wiring
function init() {
  buildPalette();
  const cls = $("pclass");
  for (let c = 1; c <= CLASS_COUNT; c++) cls.insertAdjacentHTML("beforeend", `<option value="${c}">Class ${c}</option>`);
  createBoard();

  $("btn-start-pos").addEventListener("click", () => {
    loadFenIntoControls(FEN.start + " w KQkq - 0 1");
  });
  $("btn-clear").addEventListener("click", () => {
    board.setPosition(FEN.empty, false);
    for (const box of document.querySelectorAll(".castle")) box.checked = false;
    refreshSetup();
  });
  $("btn-flip").addEventListener("click", () => board.setOrientation(board.getOrientation() === COLOR.white ? COLOR.black : COLOR.white, false));
  document.querySelectorAll('input[name="turn"], .castle').forEach((el) => el.addEventListener("change", refreshSetup));
  $("btn-load-fen").addEventListener("click", () => {
    const fen = $("fen").value.trim();
    const v = validateFen(fen);
    if (!v.ok) return setMsg($("setup-msg"), "error", v.error);
    loadFenIntoControls(fen);
  });
  $("btn-lock").addEventListener("click", lockPosition);
  $("btn-edit-pos").addEventListener("click", editPosition);

  $("btn-undo").addEventListener("click", undoLast);
  $("btn-clear-line").addEventListener("click", clearLine);
  $("btn-back-end").addEventListener("click", backToEnd);
  $("btn-add-alt").addEventListener("click", startAltEntry);
  $("btn-cancel-alt").addEventListener("click", () => {
    st.altEntry = false;
    showBoard();
    renderAll();
  });

  $("type").addEventListener("change", () => onTypeChange(false));
  $("existing").addEventListener("change", (e) => {
    const type = currentType();
    const p = store[type].puzzles.find((x) => String(x.id) === e.target.value);
    if (p) loadPuzzle(p, type);
  });
  $("btn-new").addEventListener("click", newPuzzle);
  for (const id of ["pid", "pclass", "porder", "theme"]) $(id).addEventListener("input", refreshChecks);
  $("btn-save").addEventListener("click", savePuzzle);
  $("btn-copy").addEventListener("click", copyJson);
  $("btn-dl-puzzles").addEventListener("click", () => downloadType("puzzle"));
  $("btn-dl-comps").addEventListener("click", () => downloadType("composition"));
  $("file-puzzles").addEventListener("change", (e) => e.target.files[0] && loadStoreFromFile("puzzle", e.target.files[0]));
  $("file-comps").addEventListener("change", (e) => e.target.files[0] && loadStoreFromFile("composition", e.target.files[0]));
  window.addEventListener("beforeunload", (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

(async () => {
  init();
  await Promise.all([loadStoreFromUrl("puzzle"), loadStoreFromUrl("composition")]);
  $("pid").value = nextFreeId("puzzle");
  $("class-wrap").classList.remove("hidden");
  rebuildExisting();
  rebuildThemes();
  enterSetup();
  // start from the standard starting position as a convenient default
  loadFenIntoControls(FEN.start + " w KQkq - 0 1");
})();
