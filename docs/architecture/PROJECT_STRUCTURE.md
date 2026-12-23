# Project structure

The repository keeps stable deployment entry points at the root while application implementation is organized by responsibility.

- `frontend/`: current canonical AUREON client modules during the source-tree migration.
- `src/`: compatibility and legacy import surface retained for existing tests and consumers.
- `backend/`: FastAPI server, provider integrations, and quantitative research services.
- `api/`: Vercel deployment entry point.
- `scripts/`: development and QA utilities.
- `tests/`: JavaScript, Python, integration, and browser tests.
- `docs/`: architecture, design, progress, development, and archive documentation.

Root HTML files remain because Vite and existing bookmarks publish `/`, `/terminal.html`, `/backtest.html`, `/portfolio.html`, and `/maritime.html` directly.
