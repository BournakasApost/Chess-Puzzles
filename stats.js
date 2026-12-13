// End-of-session statistics. Pure functions over the session object from progression.js.

export function formatMs(ms) {
  if (ms == null || Number.isNaN(ms)) return "–";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${m}m ${String(rest).padStart(2, "0")}s`;
}

function avg(values) {
  const v = values.filter((x) => typeof x === "number");
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export function computeStats(session, now = Date.now()) {
  const results = session.results;
  const attempted = results.length;
  const failedResults = results.filter((r) => r.failed);
  const correctResults = results.filter((r) => !r.failed);
  const failed = failedResults.length;
  const correct = correctResults.length;
  const percentCorrect = attempted ? Math.round((correct / attempted) * 100) : null;

  const avgTimeBeforeWrongMs = avg(failedResults.map((r) => r.firstWrongMs));
  const avgSolveTimeMs = avg(correctResults.map((r) => r.totalMs));

  const failedList = failedResults.map((r) => ({
    key: r.key,
    theme: r.theme,
    totalMs: r.totalMs,
    firstWrongMs: r.firstWrongMs,
    wrongMoves: r.wrongMoves,
  }));

  const fastest = correctResults.length
    ? correctResults.reduce((a, b) => (b.totalMs < a.totalMs ? b : a))
    : null;
  const longest = results.length ? results.reduce((a, b) => (b.totalMs > a.totalMs ? b : a)) : null;

  // Theme breakdown
  const byTheme = new Map();
  for (const r of results) {
    const t = r.theme || "No theme";
    const e = byTheme.get(t) || { theme: t, attempted: 0, correct: 0, failed: 0 };
    e.attempted += 1;
    if (r.failed) e.failed += 1;
    else e.correct += 1;
    byTheme.set(t, e);
  }
  const themes = [...byTheme.values()];
  const mostMissed = themes
    .filter((t) => t.failed > 0)
    .sort((a, b) => b.failed - a.failed || b.attempted - a.attempted)[0] || null;
  const nailed = themes.filter((t) => t.attempted >= 2 && t.failed === 0).map((t) => t.theme);

  const endTime = session.endedAt ?? now;
  const totalSessionMs = Math.max(0, endTime - session.startedAt);
  const puzzleTimeMs = results.reduce((a, r) => a + (r.totalMs || 0), 0);
  const minutes = puzzleTimeMs / 60000;
  const solvedPerMinute = minutes > 0 ? Math.round((correct / minutes) * 10) / 10 : null;

  return {
    attempted,
    correct,
    failed,
    percentCorrect,
    avgTimeBeforeWrongMs,
    avgSolveTimeMs,
    failedList,
    fastest: fastest ? { key: fastest.key, theme: fastest.theme, ms: fastest.totalMs } : null,
    longest: longest ? { key: longest.key, theme: longest.theme, ms: longest.totalMs } : null,
    bestSolvedStreak: session.bestSolvedStreak,
    mostMissed,
    nailed,
    totalSessionMs,
    puzzleTimeMs,
    solvedPerMinute,
    startClass: session.startClass,
    endClass: session.currentClass,
    highestClass: session.highestClass,
    classChanges: session.classChanges,
    wrongMovesTotal: results.reduce((a, r) => a + (r.wrongMoves || 0), 0),
    mode: session.mode,
  };
}
