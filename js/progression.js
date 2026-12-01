// Class progression rules. Pure logic, no DOM.
//
// - A puzzle solved with no wrong move ("first try") adds 1 to the class progress bar.
// - A puzzle with at least one wrong move is a failure, even if the student finds the answer later.
// - Any solved puzzle clears the consecutive-failure counter.
// - MISTAKES_TO_RESET failures in a row: progress bar goes back to 0.
// - MISTAKES_TO_DEMOTE failures in a row: drop one class (class 1 only resets), counter goes back to 0.
// - When progress reaches the threshold for the class, the student is offered a choice:
//   move up, or stay (staying resets the progress bar so they can earn the offer again).
// - Composition puzzles are recorded for the stats but never change class or progress.

import {
  CLASS_COUNT,
  PROMOTION_THRESHOLDS,
  MISTAKES_TO_RESET,
  MISTAKES_TO_DEMOTE,
} from "./config.js";

export function thresholdFor(cls) {
  return PROMOTION_THRESHOLDS[cls - 1] || 0;
}

export function createSession(startClass = 1, mode = "class", now = Date.now()) {
  return {
    mode,
    startedAt: now,
    endedAt: null,
    startClass,
    currentClass: startClass,
    highestClass: startClass,
    progress: 0,
    mistakeStreak: 0,
    solvedStreak: 0,
    bestSolvedStreak: 0,
    results: [],
    classChanges: [], // { at: resultIndex, from, to, reason }
  };
}

/**
 * Record the outcome of one puzzle.
 * result: { key, id, theme, composition, class, failed, totalMs, firstWrongMs, wrongMoves }
 * Returns { event } where event is one of:
 *   null | "reset" | "demote" | "offer-promotion"
 */
export function recordResult(session, result) {
  session.results.push({ ...result });

  if (result.failed) {
    session.solvedStreak = 0;
  } else {
    session.solvedStreak += 1;
    session.bestSolvedStreak = Math.max(session.bestSolvedStreak, session.solvedStreak);
  }

  if (result.composition || session.mode === "composition") return { event: null };

  if (!result.failed) {
    session.mistakeStreak = 0;
    session.progress += 1;
    const needed = thresholdFor(session.currentClass);
    if (session.currentClass < CLASS_COUNT && needed > 0 && session.progress >= needed) {
      return { event: "offer-promotion" };
    }
    return { event: null };
  }

  session.mistakeStreak += 1;

  if (session.mistakeStreak >= MISTAKES_TO_DEMOTE) {
    session.mistakeStreak = 0;
    session.progress = 0;
    if (session.currentClass > 1) {
      const from = session.currentClass;
      session.currentClass -= 1;
      session.classChanges.push({ at: session.results.length, from, to: session.currentClass, reason: "demoted" });
      return { event: "demote" };
    }
    return { event: "reset" };
  }

  if (session.mistakeStreak === MISTAKES_TO_RESET) {
    session.progress = 0;
    return { event: "reset" };
  }

  return { event: null };
}

export function acceptPromotion(session) {
  if (session.currentClass >= CLASS_COUNT) return;
  const from = session.currentClass;
  session.currentClass += 1;
  session.highestClass = Math.max(session.highestClass, session.currentClass);
  session.progress = 0;
  session.mistakeStreak = 0;
  session.classChanges.push({ at: session.results.length, from, to: session.currentClass, reason: "promoted" });
}

export function stayInClass(session) {
  session.progress = 0;
}

export function endSession(session, now = Date.now()) {
  session.endedAt = now;
}
