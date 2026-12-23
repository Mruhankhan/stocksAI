# Project structure

The repository keeps stable deployment entry points at the root while application implementation is organized by responsibility.

- `frontend/`: the single authoritative browser application, including app shell, features, pages, components, services, libraries, and styles.
- `backend/`: the single authoritative FastAPI application, providers, and quantitative research services.
- `api/`: Vercel deployment entry point.
- `scripts/`: development and QA utilities.
- `tests/`: JavaScript, Python, integration, and browser tests.
- `docs/`: architecture, design, progress, development, and archive documentation.

Root HTML files remain because Vite and existing bookmarks publish `/`, `/terminal.html`, `/backtest.html`, `/portfolio.html`, and `/maritime.html` directly. They are deployment entry points, not a second source tree.
