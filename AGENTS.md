# Repository organization

- Keep all browser application source under `frontend/`; do not recreate `src/`.
- Keep backend Python code under `backend/` and deployment handlers under `api/`.
- Put developer utilities under `scripts/` and automated tests under `tests/`.
- Put architecture, progress, design, and handoff documents under `docs/`.
- Do not add loose application files, temporary scripts, logs, test outputs, or cache files to the repository root.
- Preserve the existing root HTML entry points while Vite and Vercel continue to use them for stable public URLs.
- Run `npm run validate:structure` before committing structural changes.
