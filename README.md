# Chess puzzles

A static site: no build step, no accounts, nothing saved about students.

- `index.html` is the student page (8 classes, composition mode, end-of-session stats).
- `editor.html` is where you create and edit puzzles by clicking on a board.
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
- To try the site on your own computer, run `python3 -m http.server` in this folder and open http://localhost:8000 (opening the files directly won't work because browsers block loading the JSON).

Libraries (bundled in `vendor/`, MIT licensed): chess.js and cm-chessboard.

## Promotion

When a pawn reaches the last rank, students pick queen, rook, bishop or knight, and only the piece in your solution counts as correct. Record underpromotions in the editor the same way (puzzle #6 is a knight-promotion example). To accept more than one piece, add the other promotion as an alternative.

## Updating the site

The pages load `style.css`, `app.js` and `editor.js` with a version tag (`?v=3`). If you change one of these files later, bump the number in `index.html` and `editor.html` so students' browsers fetch the new version instead of an old cached copy. After uploading, GitHub Pages can take a few minutes to update; `Ctrl+F5` (or `Cmd+Shift+R` on a Mac) forces a fresh load.
