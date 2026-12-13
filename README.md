# Chess puzzles

A static site: no build step, no accounts, nothing saved about students.

- `index.html` is the student page (8 classes, composition mode, end-of-session stats).
- `editor.html` is where you create and edit puzzles by clicking on a board.
- `experimental.html` is the Experimental corner: Knight route, Queen placement and King moves, with positions generated on the fly (logic in `js/drills/`).
- `data/puzzles.json` and `data/compositions.json` hold the puzzles. The puzzles in there are samples, replace them with your own.

## Put it on GitHub Pages

1. Create a repository and upload everything in this folder (keep the folder structure).
2. Repository **Settings → Pages → Build and deployment**: source "Deploy from a branch", branch `main`, folder `/ (root)`.
3. After a minute the site is at `https://<your-user>.github.io/<repo>/`. The editor is at `.../editor.html`.

## Opening the editor

- **Online:** add `/editor.html` to your site address, e.g. `https://<your-user>.github.io/<repo>/editor.html`, Bookmark it.
- **On your own computer:** double-clicking the HTML files does not work, because browsers block these pages when they are opened straight from a folder. Open a terminal in this folder, run `python3 -m http.server`, then visit http://localhost:8000/editor.html.

Students can open the editor too, but it can't change anything on the site: puzzles only go live when you commit the downloaded file to GitHub.

## Adding puzzles

1. Open `editor.html`. It loads the current puzzle files automatically.
2. Set up the position (or paste a FEN), click "Next", and play the solution on the board: student, opponent, student... It must end on the student's move.
3. To accept another move: click a student move in the list, then "Add a good alternative". For the last move this becomes "also accepted as the final move".
4. Set the number, class, and theme, then "Save puzzle to the list".
5. Download `puzzles.json` (or `compositions.json`), replace the file in your repository's `data` folder, and commit.

The Checks box warns you about illegal moves, an unfinished line, and positions with other checkmates you haven't accepted.

## Settings

`js/config.js` has the class thresholds (correct first-try puzzles needed per class), the misses-in-a-row limits for the progress reset and class drop, and the wrong moves allowed before the solution is shown.

## Testing

- `node tests/test.mjs` runs the puzzle, progression and stats logic tests.
- `node tests/drills.test.mjs` generates thousands of Experimental corner positions and checks every rule (piece types, bishop colours, route lengths, bosses, queen target lines, king traps).
- To try the site on your own computer, run `python3 -m http.server` in this folder and open http://localhost:8000 (opening the files directly won't work because browsers block loading the JSON).

Libraries (bundled in `vendor/`, MIT licensed): chess.js and cm-chessboard.

## Promotion

When a pawn reaches the last rank, students pick queen, rook, bishop or knight, and only the piece in your solution counts as correct. Record underpromotions in the editor the same way (puzzle #6 is a knight-promotion example). To accept more than one piece, add the other promotion as an alternative.

## Updating the site

The pages load `style.css`, `app.js` and `editor.js` with a version tag (`?v=6`). If you change one of these files later, bump the number in `index.html`, `editor.html` and `experimental.html` so students' browsers fetch the new version instead of an old cached copy. After uploading, GitHub Pages can take a few minutes to update; `Ctrl+F5` (or `Cmd+Shift+R` on a Mac) forces a fresh load.

## Experimental corner rules

**Knight route.** Levels 1-5: one rook or bishop, 2-3 moves. Boss: The Rook. Levels 6-10: two rooks/bishops, 3-4 moves. Boss: Bishop Crossfire. Levels 11-15: three pieces from B, B, R, R, N, N, 4 moves. Boss: Knightmare. Levels 16-19: a king plus three, 4+ moves. Boss: The Queen. Level 20+: king, queen plus three, 4+ moves. Bishops are always on opposite colours, and pawns appear with a 10% chance, then 9%, 8%... A miss gives a fresh position on the same level, and 2 misses on one level end the run. Rules live in `js/drills/knight.js`.

**Queen placement.** Targets sit on the queen's file, rank and a diagonal at different distances. A pawn is added every 3 correct answers, up to 5. Any square that sees all three targets is accepted.

**King moves.** The level goes up every 3 correct answers (max 6), adding pieces and traps: captures, protected pieces, checks and squares covered through the king.

**Hardcore mode.** A switch in the Experimental corner block on the home page and on the Experimental corner menu (both share one setting, remembered in each browser; logic in `js/hardcore-setting.js`). With it on, the board is hidden and the position is written out instead. Students type the knight's route (any case, with or without spaces, e.g. `c3 e4 f6`) or the queen's square, using the keyboard or the on-screen a-h / 1-8 keypad. The king game still uses the number buttons. Typos (a move that isn't a knight move, landing on a piece, a route that stops short) cost nothing: the student fixes the answer and checks again. Landing on an attacked square or running out of moves counts as a miss, as on the board. There is no peeking: the board appears only after the answer. Summaries are marked "Hardcore".
