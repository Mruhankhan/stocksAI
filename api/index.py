"""Vercel entry point for the StocksAI FastAPI backend.

Vercel serves the Vite build as static files and runs this module as a Python
function. ``vercel.json`` rewrites every ``/api/*`` request here; FastAPI then
routes on the original path, so the API contract is identical to local runs.

Vercel functions cannot hold WebSocket connections, so ``/ws/quotes`` is not
available there; the terminal detects that and polls ``/api/summary`` instead.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.server import app  # noqa: E402  (path set up above)

__all__ = ["app"]
