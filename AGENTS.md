# Repository organization

- Start with `MASTER_KEY.md` (the single master file); `START_HERE.md` is the quick map, folder purposes are documented in `docs/PROJECT_DIRECTORY_GUIDE.md`, file responsibilities in `docs/FILE_REFERENCE.md`, and runtime connections in `docs/ARCHITECTURE.md`.
- QA artifacts (screenshots, logs, caches under `captures/`, `qa-output/`, `test-results/`, `docs/tutorial-screenshots/`, `.tools/`, `.hallmark/`) are git-ignored; never commit them.
- Keep all browser application source under `frontend/`; do not recreate `src/`.
- Keep backend Python code under `backend/` and deployment handlers under `api/`.
- Put developer utilities under `scripts/` and automated tests under `tests/`.
- Put architecture, progress, design, and handoff documents under `docs/`.
- Do not add loose application files, temporary scripts, logs, test outputs, or cache files to the repository root.
- Preserve the existing root HTML entry points while Vite and Vercel continue to use them for stable public URLs.
- Run `npm run validate:structure` before committing structural changes.
- Treat `frontend/` and `backend/` as the only authoritative application source trees; never recreate `src/`, root `providers/`, root `research/`, or root `styles/`.
- Before deleting code, trace static and dynamic imports, HTML entry points, runtime routes, tests, scripts, and deployment configuration; retain uncertain files and document them.
- Do not commit build output, caches, logs, bytecode, temporary QA artifacts, or generated screenshots.
- Keep dependency changes narrowly scoped: remove only packages with verified zero consumers and regenerate the lockfile with npm rather than editing it manually.

# Commit ownership & AI attribution

- Primary author, code owner, and maintainer: Muhammad Khan (`@Mruhankhan`).
- AI coding agents act as development assistants only — do not claim independent authorship or repository ownership.
- Do not add `Co-authored-by:` / `Co-Authored-By:` trailers, `Generated with ...` footers, or bot attribution lines for `@claude`, `@Copilot`, or other AI tools in commit messages, PR descriptions, or documentation.
- Keep commit `Author` and `Committer` attributed to Muhammad Khan (`@Mruhankhan`), and ensure changes are reviewed by the maintainer before publishing.
