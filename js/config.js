// Everything you are likely to want to tweak lives here.

export const CLASS_COUNT = 8;

// Correct (first-try) puzzles needed to be offered a move up from each class.
// Index 0 is class 1. Class 8 is the top class, so its entry is unused.
export const PROMOTION_THRESHOLDS = [5, 6, 8, 10, 12, 15, 18, 0];

// Consecutive failed puzzles that reset the progress bar of the current class.
export const MISTAKES_TO_RESET = 3;

// Consecutive failed puzzles that drop the student down a class.
export const MISTAKES_TO_DEMOTE = 5;

// Wrong moves allowed on one puzzle before the solution is shown.
// 1st wrong move: "try again". 2nd wrong move: reveal the answer.
export const WRONG_MOVES_BEFORE_REVEAL = 2;

export const CLASS_NAMES = {
  1: "Beginner",
  2: "Class 2",
  3: "Class 3",
  4: "Class 4",
  5: "Class 5",
  6: "Class 6",
  7: "Class 7",
  8: "Class 8",
};

export function className(n) {
  return n === 1 ? "Class 1 · Beginner" : `Class ${n}`;
}
