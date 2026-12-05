"""FastAPI router for the research engine.

Endpoints (all under ``/api/research``)
--------------------------------------
``GET  /capabilities``          engine version, analyses, assumptions, limits
``GET  /schema``                request/response contract summary
``GET  /history``               real historical candles + provenance
``POST /experiment``            run a research experiment, return the record
``GET  /experiments``           list stored experiment records
``GET  /experiments/{id}``      fetch one stored record
``POST /reproduce``             re-run a stored experiment and compare hashes

The router never touches the frontend bundle: the browser consumes these
endpoints through the documented JSON contract.
"""

from __future__ import annotations

import os

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from . import ENGINE_NAME, ENGINE_VERSION, EXECUTION_MODEL
from .contracts import ANALYSES, ExperimentRequest, HistoryRequest, ReproduceRequest
from .data import HistoricalDataError, HistoricalDataService
from .experiment import ExperimentStore, run_experiment
from .sensitivity import SUPPORTED_STATISTICS
from .strategy import ResearchInputError

router = APIRouter(prefix="/api/research", tags=["research"])


def _app_store(request: Request) -> dict:
    return request.app.state.store


def get_service(request: Request) -> HistoricalDataService:
    """Historical data service bound to the app store (shares the HTTP session)."""
    store = _app_store(request)
    service = store.get("research_service")
    if service is None:
        service = HistoricalDataService(store)
        store["research_service"] = service
    return service


def get_experiments(request: Request) -> ExperimentStore:
    """Experiment store (in memory, optionally persisted to disk)."""
    store = _app_store(request)
    experiments = store.get("research_experiments")
    if experiments is None:
        directory = os.getenv("STOCKSAI_RESEARCH_STORE") or None
        experiments = ExperimentStore(directory=directory)
        store["research_experiments"] = experiments
    return experiments


@router.get("/capabilities")
async def capabilities():
    """Describe what the research engine can and cannot do."""
    return {
        "engine": {
            "name": ENGINE_NAME,
            "version": ENGINE_VERSION,
            "executionModel": EXECUTION_MODEL,
        },
        "endpoints": [
            {"method": "GET", "path": "/api/research/capabilities", "purpose": "Engine capabilities, assumptions and limitations."},
            {"method": "GET", "path": "/api/research/schema", "purpose": "Request/response contract of the experiment endpoint."},
            {"method": "GET", "path": "/api/research/history", "purpose": "Real historical daily candles with provenance."},
            {"method": "POST", "path": "/api/research/experiment", "purpose": "Run a research experiment and return a reproducible record."},
            {"method": "GET", "path": "/api/research/experiments", "purpose": "List stored experiment records."},
            {"method": "GET", "path": "/api/research/experiments/{experimentId}", "purpose": "Fetch one stored experiment record."},
            {"method": "POST", "path": "/api/research/reproduce", "purpose": "Re-run a stored experiment and compare the result hashes."},
        ],
        "analyses": list(ANALYSES),
        "selectionStatistics": list(SUPPORTED_STATISTICS),
        "data": {
            "interval": "1D",
            "sources": ["yahoo", "massive (key)", "nasdaq", "stooq (key)"],
            "adjustment": "Yahoo/Massive/Stooq: adjusted OHLC; Nasdaq fallback: not dividend adjusted (recorded in provenance.adjusted)",
            "syntheticData": False,
            "note": "Real provider candles only. If every provider fails the request fails; no prices are ever generated.",
        },
        "assumptions": [
            "Signals use candle closes only and fill at the next candle's open.",
            "Protective exits fill intrabar at their level; a gap fills at the open (worse price).",
            "If a candle touches both the stop and the target, the stop fills first.",
            "Time series are never shuffled; randomisation only happens inside the labelled null simulations.",
            "Segments and walk-forward folds are contiguous and strictly chronological.",
            "Segments are evaluated independently with fresh capital and indicator state.",
        ],
        "limitations": [
            "Long-only, single instrument, fractional shares.",
            "No shorting, leverage, borrow cost or order-book model.",
            "Survivorship bias can be reported but not removed without point-in-time universe data.",
            "Bootstrap intervals assume independent observations; a block bootstrap is reported next to them.",
            "Deflated Sharpe Ratio and Probability of Backtest Overfitting are only produced when the sample and the number of trials support them.",
        ],
        "limits": {
            "maxSymbolsPerExperiment": 8,
            "maxGridCells": 64,
            "maxMonteCarloIterations": 20000,
        },
    }


@router.get("/schema")
async def schema():
    """Machine readable summary of the experiment request contract."""
    return {
        "experiment": {
            "method": "POST",
            "path": "/api/research/experiment",
            "contentType": "application/json",
            "fields": {
                "symbols": {"type": "string[]", "required": False, "default": ["AAPL"], "maxItems": 8},
                "interval": {"type": "string", "required": False, "default": "1D", "enum": ["1D"]},
                "start": {"type": "string|null", "required": False, "format": "ISO-8601"},
                "end": {"type": "string|null", "required": False, "format": "ISO-8601"},
                "asOf": {"type": "string|null", "required": False, "format": "ISO-8601", "note": "Point-in-time cut; bars after this moment are never used."},
                "benchmarkSymbol": {"type": "string|null", "required": False, "default": "SPY"},
                "seed": {"type": "integer", "required": False, "default": 20260404},
                "analyses": {"type": "string[]", "required": False, "default": list(ANALYSES), "enum": list(ANALYSES)},
                "strategy": {
                    "type": "object",
                    "fields": {
                        "fast": {"type": "integer", "default": 9},
                        "slow": {"type": "integer", "default": 21},
                        "stopLoss": {"type": "number|null", "default": 0.08},
                        "takeProfit": {"type": "number|null", "default": 0.16},
                        "positionSize": {"type": "number", "default": 0.95},
                        "initialCapital": {"type": "number", "default": 10000},
                        "annualization": {"type": "integer", "default": 252},
                        "riskFreeRate": {"type": "number", "default": 0},
                        "confidenceLevel": {"type": "number", "default": 0.95},
                    },
                },
                "costs": {
                    "type": "object",
                    "fields": {
                        "feeBps": {"type": "number", "default": 5},
                        "spreadBps": {"type": "number", "default": 0, "note": "Full quoted spread; half is charged on each side."},
                        "slippageBps": {"type": "number", "default": 2},
                        "participationRate": {"type": "number|null", "default": None, "note": "Maximum fraction of a bar's volume that may be traded."},
                        "partialFillBars": {"type": "integer", "default": 1, "note": "Bars an order may fill over when the participation cap binds."},
                    },
                },
                "split": {
                    "type": "object",
                    "fields": {
                        "inSample": {"type": "number", "default": 0.6},
                        "validation": {"type": "number", "default": 0.2},
                        "outOfSample": {"type": "number", "default": 0.2},
                    },
                },
                "walkForward": {
                    "type": "object",
                    "fields": {
                        "trainBars": {"type": "integer", "default": 252},
                        "testBars": {"type": "integer", "default": 63},
                        "step": {"type": "integer|null", "default": None},
                        "anchored": {"type": "boolean", "default": False},
                    },
                },
                "grid": {
                    "type": "object",
                    "fields": {
                        "fastValues": {"type": "integer[]", "default": [5, 8, 9, 12]},
                        "slowValues": {"type": "integer[]", "default": [18, 21, 26, 30]},
                        "stopLossValues": {"type": "number[]|null", "default": None},
                        "takeProfitValues": {"type": "number[]|null", "default": None},
                        "statistic": {"type": "string", "default": "sharpe", "enum": list(SUPPORTED_STATISTICS)},
                    },
                },
                "monteCarlo": {
                    "type": "object",
                    "fields": {
                        "iterations": {"type": "integer", "default": 2000},
                        "nullIterations": {"type": "integer", "default": 1000},
                        "blockSize": {"type": "integer", "default": 5},
                    },
                },
                "stress": {
                    "type": "object",
                    "fields": {
                        "scenarios": {"type": "string[]|null", "default": None},
                        "custom": {"type": "object[]|null", "default": None},
                    },
                },
                "regimes": {
                    "type": "object",
                    "fields": {"lookback": {"type": "integer", "default": 20}},
                },
            },
        },
        "response": {
            "fields": {
                "experimentId": {"type": "string"},
                "createdAt": {"type": "string"},
                "engine": {"type": "object"},
                "request": {"type": "object", "note": "Normalised request; re-post it to reproduce the run."},
                "seed": {"type": "integer"},
                "data": {"type": "object", "note": "Per-symbol provenance including the content hash."},
                "results": {"type": "object", "note": "One block per requested analysis."},
                "sampleQuality": {"type": "object[]"},
                "warnings": {"type": "string[]"},
                "limitations": {"type": "string[]"},
                "resultHash": {"type": "string"},
            }
        },
    }


@router.get("/history")
async def history(request: Request, symbol: str = "AAPL", start: str | None = None, end: str | None = None, asOf: str | None = None, maxBars: int = 5000, includeCandles: bool = True):
    """Real historical daily candles plus their provenance."""
    try:
        query = HistoryRequest(
            symbol=symbol,
            start=start,
            end=end,
            asOf=asOf,
            maxBars=maxBars,
            includeCandles=includeCandles,
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))
    service = get_service(request)
    try:
        series = await service.fetch_daily(
            query.symbol,
            start=query.start_date,
            end=query.end_date,
            as_of=query.as_of,
            max_bars=query.maxBars,
        )
    except HistoricalDataError as error:
        raise HTTPException(status_code=404 if error.not_found else 502, detail=str(error))
    return JSONResponse(series.to_payload(include_candles=query.includeCandles))


@router.post("/experiment")
async def experiment(request: Request, payload: ExperimentRequest):
    """Run a research experiment and return the reproducible record."""
    service = get_service(request)
    store = get_experiments(request)
    try:
        record = await run_experiment(payload, service, store=store)
    except (ResearchInputError, ValueError) as error:
        raise HTTPException(status_code=400, detail=str(error))
    except HistoricalDataError as error:
        raise HTTPException(status_code=404 if error.not_found else 502, detail=str(error))
    return JSONResponse(record)


@router.get("/experiments")
async def experiments(request: Request):
    """List the stored experiment records."""
    return JSONResponse({"experiments": get_experiments(request).list()})


@router.get("/experiments/{experiment_id}")
async def experiment_by_id(request: Request, experiment_id: str):
    """Fetch one stored experiment record."""
    record = get_experiments(request).get(experiment_id)
    if record is None:
        raise HTTPException(status_code=404, detail=f"Unknown experiment '{experiment_id}'.")
    return JSONResponse(record)


@router.post("/reproduce")
async def reproduce(request: Request, payload: ReproduceRequest):
    """Re-run a stored experiment and compare the result hashes."""
    store = get_experiments(request)
    record = store.get(payload.experimentId)
    if record is None:
        raise HTTPException(status_code=404, detail=f"Unknown experiment '{payload.experimentId}'.")
    service = get_service(request)
    stored_request = record.get("reproduction", {}).get("request") or record.get("request")
    try:
        replay = ExperimentRequest.model_validate(stored_request)
        rerun = await run_experiment(replay, service, store=None)
    except (ResearchInputError, ValueError) as error:
        raise HTTPException(status_code=400, detail=f"Could not reproduce the experiment: {error}")
    except HistoricalDataError as error:
        raise HTTPException(status_code=502, detail=str(error))
    original_hashes = {
        symbol: info.get("contentHash")
        for symbol, info in (record.get("data", {}).get("provenance") or {}).items()
    }
    replay_hashes = {
        symbol: info.get("contentHash")
        for symbol, info in (rerun.get("data", {}).get("provenance") or {}).items()
    }
    data_matches = original_hashes == replay_hashes
    return JSONResponse(
        {
            "experimentId": record["experimentId"],
            "originalResultHash": record.get("resultHash"),
            "reproducedResultHash": rerun.get("resultHash"),
            "resultMatches": record.get("resultHash") == rerun.get("resultHash"),
            "dataMatches": data_matches,
            "originalDataHashes": original_hashes,
            "reproducedDataHashes": replay_hashes,
            "note": (
                "The result hash only matches when the provider data is unchanged. A changed data hash "
                "means the market data moved (new bars or a provider revision), not that the engine "
                "is non-deterministic."
            ),
        }
    )
