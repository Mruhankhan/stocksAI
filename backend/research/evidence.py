"""Conservative synthesis of an experiment's statistical evidence.

Individual statistics answer narrow questions and can disagree: a long-only
equity strategy in a rising market easily has a Probabilistic/Deflated Sharpe
Ratio near 1 (its Sharpe is clearly above *zero*) while doing worse than
buying and holding, or no better than entering at random. This module grades
each check against an explicit, documented threshold and combines them into
one label that is deliberately hard to earn.

The engine never states that a strategy *has* an edge. The strongest label,
``consistent-with-edge``, means every core check passed on this sample; it
is not proof (one instrument, one period, no point-in-time universe).

Labels
------
``insufficient-data``     a sample-size requirement failed, so the tests
                          have too little power to say anything.
``incomplete``            one or more core analyses were not requested.
``no-reliable-edge``      at least one core check failed.
``consistent-with-edge``  all core checks passed (still not proof).

Core checks (all must pass): walk-forward out-of-sample Sharpe > 0 with at
least half the folds profitable; deflated Sharpe >= 0.95; PBO <= 0.5;
random-entry null p-value <= 0.05; cost-stress worst case still profitable.
Benchmark, cross-asset and cross-period checks are reported as supporting
evidence and never upgrade the label on their own.
"""

DSR_THRESHOLD = 0.95
PBO_THRESHOLD = 0.5
NULL_P_THRESHOLD = 0.05
PERMUTATION_P_THRESHOLD = 0.05
WALK_FORWARD_POSITIVE_RATIO = 0.5

CORE = ("walkForward", "deflatedSharpe", "overfitting", "randomEntryNull", "costStress")


def _check(name, status, value, threshold, detail):
    return {"check": name, "status": status, "value": value, "threshold": threshold, "detail": detail}


def _not_run(name, threshold, why="analysis not requested"):
    return _check(name, "not-run", None, threshold, why)


def _walk_forward(results):
    block = results.get("walkForward")
    threshold = f"OOS Sharpe > 0 and >= {WALK_FORWARD_POSITIVE_RATIO:.0%} of folds profitable"
    if not block:
        return _not_run("walkForward", threshold)
    aggregate = block.get("aggregate") or {}
    oos = (aggregate.get("outOfSampleMetrics") or {}).get("sharpe")
    ratio = aggregate.get("positiveFoldRatio")
    if oos is None or ratio is None:
        return _check("walkForward", "unsupported", None, threshold, "no evaluable walk-forward folds")
    passed = oos > 0 and ratio >= WALK_FORWARD_POSITIVE_RATIO
    return _check("walkForward", "pass" if passed else "fail", {"oosSharpe": oos, "positiveFoldRatio": ratio}, threshold,
                  f"stitched out-of-sample Sharpe {oos:.2f}; {ratio:.0%} of {aggregate.get('evaluatedFolds')} folds profitable")


def _statistic(results, key, field):
    block = (results.get("statistics") or {}).get(key)
    if not block:
        return None, None
    return block.get(field), block


def _deflated(results):
    threshold = f">= {DSR_THRESHOLD}"
    if "statistics" not in results:
        return _not_run("deflatedSharpe", threshold)
    value, block = _statistic(results, "deflatedSharpeRatio", "deflatedSharpeRatio")
    if block is None or not block.get("supported"):
        return _check("deflatedSharpe", "unsupported", None, threshold, (block or {}).get("reason") or "needs a parameter grid")
    return _check("deflatedSharpe", "pass" if value >= DSR_THRESHOLD else "fail", value, threshold,
                  f"probability the Sharpe exceeds the best of {block.get('nTrials')} trials by luck; tests Sharpe > 0 after "
                  "selection, not outperformance of a benchmark")


def _overfitting(results):
    threshold = f"<= {PBO_THRESHOLD}"
    if "statistics" not in results:
        return _not_run("overfitting", threshold)
    value, block = _statistic(results, "probabilityOfBacktestOverfitting", "pbo")
    if block is None or not block.get("supported") or value is None:
        return _check("overfitting", "unsupported", None, threshold, (block or {}).get("reason") or "needs a parameter grid")
    return _check("overfitting", "pass" if value <= PBO_THRESHOLD else "fail", value, threshold,
                  "probability that the in-sample best parameter set ranks below the median out of sample (CSCV)")


def _null(results):
    threshold = f"p <= {NULL_P_THRESHOLD}"
    block = results.get("nullStrategy")
    if not block:
        return _not_run("randomEntryNull", threshold)
    if not block.get("supported") or block.get("pValue") is None:
        return _check("randomEntryNull", "unsupported", None, threshold, block.get("reason") or "too few trades")
    value = block["pValue"]
    return _check("randomEntryNull", "pass" if value <= NULL_P_THRESHOLD else "fail", value, threshold,
                  f"share of {block.get('iterations')} random-entry strategies with the same holding periods that "
                  "matched or beat the observed mean trade return")


def _stress(results):
    threshold = "worst-case scenario total return > 0"
    block = results.get("stress")
    if not block:
        return _not_run("costStress", threshold)
    scenarios = block.get("scenarios") or []
    returns = [((item.get("metrics") or {}).get("totalReturn"), item.get("name")) for item in scenarios]
    returns = [(value, name) for value, name in returns if value is not None]
    if not returns:
        return _check("costStress", "unsupported", None, threshold, "no scenario produced metrics")
    worst, name = min(returns)
    return _check("costStress", "pass" if worst > 0 else "fail", worst, threshold, f"worst scenario: {name}")


def _benchmark(results):
    threshold = f"permutation p <= {PERMUTATION_P_THRESHOLD} and positive excess return"
    if "statistics" not in results and "benchmark" not in results:
        return _not_run("benchmark", threshold)
    permutation = (results.get("statistics") or {}).get("permutationTest") or {}
    excess = (results.get("benchmark") or {}).get("excessTotalReturn")
    p_value = permutation.get("pValue")
    if p_value is None or excess is None:
        return _check("benchmark", "unsupported", None, threshold, "benchmark comparison unavailable")
    passed = p_value <= PERMUTATION_P_THRESHOLD and excess > 0
    return _check("benchmark", "pass" if passed else "fail", {"pValue": p_value, "excessTotalReturn": excess}, threshold,
                  "difference in mean periodic return versus the benchmark")


def _cross_asset(results):
    threshold = "Sharpe > 0 on a majority of assets"
    block = results.get("crossAsset")
    if not block:
        return _not_run("crossAsset", threshold)
    sharpes = [((item.get("metrics") or {}).get("sharpe")) for item in block.get("assets") or [] if item.get("supported")]
    sharpes = [value for value in sharpes if value is not None]
    if len(sharpes) < 2:
        return _check("crossAsset", "unsupported", None, threshold, "fewer than two assets evaluated")
    share = sum(1 for value in sharpes if value > 0) / len(sharpes)
    return _check("crossAsset", "pass" if share > 0.5 else "fail", share, threshold, f"{len(sharpes)} assets")


def _cross_period(results):
    threshold = "Sharpe > 0 in a majority of periods"
    block = results.get("crossPeriod")
    if not block:
        return _not_run("crossPeriod", threshold)
    share = (block.get("aggregate") or {}).get("positivePeriodFraction")
    if share is None:
        return _check("crossPeriod", "unsupported", None, threshold, "no evaluable periods")
    return _check("crossPeriod", "pass" if share > 0.5 else "fail", share, threshold,
                  f"{(block.get('aggregate') or {}).get('evaluated')} calendar periods")


def assess_evidence(results, sample_quality):
    """Return the evidence block embedded in every experiment record."""
    checks = [
        _walk_forward(results), _deflated(results), _overfitting(results), _null(results), _stress(results),
        _benchmark(results), _cross_asset(results), _cross_period(results),
    ]
    by_name = {item["check"]: item for item in checks}
    insufficient = [item for item in (sample_quality or []) if not item.get("sufficient", True)]
    core = [by_name[name] for name in CORE]
    if insufficient:
        label = "insufficient-data"
    elif any(item["status"] == "fail" for item in core):
        label = "no-reliable-edge"
    elif any(item["status"] in {"not-run", "unsupported"} for item in core):
        label = "incomplete"
    else:
        label = "consistent-with-edge"
    explanations = {
        "insufficient-data": "At least one sample-size requirement failed; the statistics have too little power to support any conclusion.",
        "incomplete": "Core analyses were not run or could not be evaluated, so no conclusion is drawn.",
        "no-reliable-edge": "At least one core check failed. The results do not support a claim that the strategy has an edge.",
        "consistent-with-edge": (
            "Every core check passed on this sample. This is consistent with an edge but is NOT proof: it covers "
            "the tested instruments and period only and cannot remove survivorship bias."
        ),
    }
    return {
        "label": label,
        "explanation": explanations[label],
        "coreChecks": list(CORE),
        "checks": checks,
        "failedChecks": [item["check"] for item in checks if item["status"] == "fail"],
        "insufficientSamples": [item.get("label") for item in insufficient],
        "provesEdge": False,
        "policy": "Thresholds are fixed in backend/research/evidence.py; a strategy is never reported as having a proven edge.",
    }
