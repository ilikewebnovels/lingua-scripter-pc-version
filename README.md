# Lingua Scripter for Windows

Manage novels, chapters, terminology and characters offline on Windows. AI translation requires a network connection and a provider account.

## Windows x64

**Auto Glossary** (1.3.0): Under Settings → Glossary Adding, turn on Auto Glossary to add new terms that appear at least three times in the original chapter or across the selected batch. Off by default. Manual glossary tools work in either mode. Each chapter and matching term names go to the translation model or your separate glossary model in one extra request before translation. Provider fees may apply. Scans cover places, organizations, techniques, abilities, items, artifacts, titles, ranks and other special terms. Character detection is independent. Existing terms are skipped. Choose or skip conflicting translations for new terms. Additions are saved with the book and included in sync.

[**Download Windows Setup (.exe)**](https://github.com/ilikewebnovels/lingua-scripter-pc-version/releases/latest/download/Lingua-Scripter-Setup-x64.exe)

Run the installer, then open Lingua Scripter from the Start menu or desktop. Setup installs the runtime automatically for your Windows account. No extraction or separate Node installation is required.

**Already using the portable app?** Close it, back up `data`, and choose the existing folder containing `Lingua Scripter.exe` during setup to keep your library. Installing elsewhere starts a separate library. Uninstalling leaves your `data` folder in place.

The app checks for stable updates at startup and every six hours. Click the version under the app title to retry. The updater downloads the ZIP and verifies GitHub's SHA-256 digest. After the ready message, close the app normally and give it a few seconds before reopening. Only the EXE, loader DLL and runtime folder are replaced. Keep the installation folder writable. If replacement fails, check `update-failed.log` and keep any `.lingua-update-*` backup directory.

To publish a Windows update, bump the npm and Cargo versions and lockfiles, then push a matching `vX.Y.Z` tag. GitHub Actions builds and tests the Inno Setup installer, then publishes the setup EXE and updater ZIP.

Launch `Windows/Lingua Scripter.exe` or the desktop shortcut. Keep the adjacent DLL and `runtime` folder. The Windows build uses Rust, WebView2 and SQLite. A bundled Node worker handles translation, exports and book operations over private pipes. No browser server or localhost port is required. Enabling Wi-Fi sync temporarily opens TCP 39471 for the selected book only. Protect the pairing code.

The `Windows/use-project-library.local` marker selects the project's `data` folder. The portable ZIP omits this marker and all personal data. Extract to a writable folder; the portable app uses `data` beside its EXE. Keep this folder when updating. Open one copy per library.

On first launch the Rust worker imports legacy per-project JSON files into `data/lingua.sqlite3` in a transaction. It checks the imported values before commit. Old JSON files stay unchanged as a recovery snapshot. Older versions cannot see new changes. Close the app before copying the entire data folder for backup. Protect it: settings and legacy files may include API keys in plaintext. Covers remain separate image files. WebView preferences can reset when moving from the old web origin. Database rows preserve the original fields as JSON, with indexed project and chapter keys.

## Book sync

Use **Book sync · Android** to exchange `.lingua.json` files or pair with the separate Android reader over a private Wi-Fi network. Back up first and keep both clocks synchronized. Stop Wi-Fi sync to revoke the pairing code.

## Builds and tests

Use Windows x64, Node 24+, Rust stable with a compatible linker, and Microsoft WebView2. Use `npm ci` on a clean checkout only. This development machine keeps local build tools under `node_modules/.lingua-build`, which a clean install removes.

- `npm run desktop:build` builds the Windows EXE and ZIP and runs isolated worker tests.
- `powershell -NoProfile -File desktop/smoke.ps1` opens an extracted copy, checks a sample migration and closes it.
- `npm test` checks the temporary TLS sync session.

## License

MIT License.
