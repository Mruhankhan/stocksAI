# Project structure

The repository keeps stable deployment entry points at the root while application implementation is organized by responsibility.

- `frontend/`: the single authoritative browser application, including app shell, features, pages, components, services, libraries, and styles.
- `backend/`: the single authoritative FastAPI application, providers, and quantitative research services.
- `api/`: Vercel deployment entry point.
- `scripts/`: development and QA utilities.
- `tests/`: JavaScript, Python, integration, and browser tests.
- `docs/`: architecture, design, progress, development, and archive documentation.

The cleanup policy is enforced by `npm run validate:structure`, which rejects files in retired source trees and unexpected loose root application files. The CI workflow runs this check before the production build and JavaScript tests.

Root HTML files remain because Vite and existing bookmarks publish `/`, `/terminal.html`, `/backtest.html`, `/portfolio.html`, and `/maritime.html` directly. They are deployment entry points, not a second source tree.
