"""Statistical inference helpers for the research engine.

Everything is implemented with the Python standard library only (no numpy /
scipy), so the engine has no extra runtime dependency. All random procedures
take an explicit integer seed and use :class:`random.Random`, so every number
in an experiment can be reproduced bit-for-bit.

Contents
--------
* :func:`bootstrap_ci` - percentile bootstrap confidence intervals.
* :func:`bootstrap_difference_ci` - CI for the difference of two means.
* :func:`permutation_test` - exact-style randomisation test (paired or pooled).
* :func:`probabilistic_sharpe_ratio` / :func:`deflated_sharpe_ratio` -
  Bailey & Lopez de Prado selection-bias corrections.
* :func:`probability_of_backtest_overfitting` - CSCV estimator.

Formulas (documented so results can be audited)
------------------------------------------------
PSR(SR0) = Phi( (SR - SR0) * sqrt(T)
                / sqrt(1 - gamma3*SR + (gamma4 - 1)/4 * SR^2) )

where SR is the *per observation* (not annualised) Sharpe ratio, SR0 the
reference Sharpe, T the number of observations, gamma3 the sample skewness
and gamma4 the non-excess kurtosis. The denominator is the standard
non-normality correction of the sampling variance of the Sharpe estimator
(Johnson, 1978), which is the form used by Bailey & Lopez de Prado for the
Deflated Sharpe Ratio. The identity PSR(SR) = 0.5 for SR = SR0 holds, which
is the sanity check this implementation is unit-tested against.

E[max SR] = sqrt(Var[SR_n]) * [ (1 - g) * Phi^-1(1 - 1/N)
                                 + g * Phi^-1(1 - 1/(N*e)) ]

with g the Euler-Mascheroni constant and N the number of independent trials
(the "selection" dimension). The Deflated Sharpe Ratio is PSR evaluated at
E[max SR].
"""

from __future__ import annotations

import itertools
import math
import random
from statistics import NormalDist

_NORMAL = NormalDist()
EULER_MASCHERONI = 0.5772156649015329

#: Minimum observations below which an inference procedure is not reported.
MIN_OBSERVATIONS_FOR_INFERENCE = 20
#: Minimum observations required by the non-normality corrections.
MIN_OBSERVATIONS_FOR_PSR = 30
#: Minimum number of independent trials required by the DSR.
MIN_TRIALS_FOR_DSR = 2


def normal_cdf(value):
    """Standard normal CDF."""
    return _NORMAL.cdf(value)


def normal_ppf(probability):
    """Standard normal inverse CDF."""
    if probability <= 0 or probability >= 1:
        raise ValueError("probability must be strictly between 0 and 1.")
    return _NORMAL.inv_cdf(probability)


def _resample(values, rng):
    count = len(values)
    return [values[rng.randrange(count)] for _ in range(count)]


def bootstrap_ci(
    values,
    statistic=None,
    iterations=2000,
    confidence=0.95,
    seed=0,
    minimum=MIN_OBSERVATIONS_FOR_INFERENCE,
):
    """Percentile bootstrap confidence interval for a statistic.

    ``statistic`` receives the resampled list and returns a float. The
    default is the mean. The interval is reported as the empirical
    ``alpha/2`` and ``1-alpha/2`` quantiles of the bootstrap distribution
    (Efron & Tibshirani, percentile method).
    """
    from .metrics import quantile

    values = list(values)
    if statistic is None:
        statistic = lambda sample: sum(sample) / len(sample)  # noqa: E731
    if len(values) < minimum:
        return {
            "supported": False,
            "point": statistic(values) if values else None,
            "lower": None,
            "upper": None,
            "confidence": confidence,
            "iterations": 0,
            "method": "percentile-bootstrap",
            "reason": f"{len(values)} observation(s) available, {minimum} required for a bootstrap interval.",
        }
    rng = random.Random(seed)
    replicates = []
    for _ in range(iterations):
        try:
            replicates.append(float(statistic(_resample(values, rng))))
        except (ZeroDivisionError, ValueError):
            continue
    if len(replicates) < max(50, iterations // 10):
        return {
            "supported": False,
            "point": statistic(values),
            "lower": None,
            "upper": None,
            "confidence": confidence,
            "iterations": len(replicates),
            "method": "percentile-bootstrap",
            "reason": "Too few bootstrap replicates could be computed.",
        }
    alpha = (1 - confidence) / 2
    return {
        "supported": True,
        "point": statistic(values),
        "lower": quantile(replicates, alpha),
        "upper": quantile(replicates, 1 - alpha),
        "confidence": confidence,
        "iterations": len(replicates),
        "method": "percentile-bootstrap",
        "reason": None,
    }


def bootstrap_difference_ci(
    first,
    second,
    iterations=2000,
    confidence=0.95,
    seed=0,
    minimum=MIN_OBSERVATIONS_FOR_INFERENCE,
):
    """CI for ``mean(first) - mean(second)`` via independent resampling."""
    from .metrics import quantile

    first = list(first)
    second = list(second)
    if len(first) < minimum or len(second) < minimum:
        return {
            "supported": False,
            "point": None,
            "lower": None,
            "upper": None,
            "confidence": confidence,
            "iterations": 0,
            "method": "percentile-bootstrap-difference",
            "reason": (
                f"{len(first)}/{len(second)} observation(s) available, {minimum} required "
                "for a bootstrap interval."
            ),
        }
    rng = random.Random(seed)
    replicates = []
    for _ in range(iterations):
        left = _resample(first, rng)
        right = _resample(second, rng)
        replicates.append(sum(left) / len(left) - sum(right) / len(right))
    alpha = (1 - confidence) / 2
    observed = sum(first) / len(first) - sum(second) / len(second)
    return {
        "supported": True,
        "point": observed,
        "lower": quantile(replicates, alpha),
        "upper": quantile(replicates, 1 - alpha),
        "confidence": confidence,
        "iterations": len(replicates),
        "method": "percentile-bootstrap-difference",
        "reason": None,
    }


def permutation_test(
    first,
    second,
    iterations=5000,
    seed=0,
    paired=False,
    alternative="two-sided",
    minimum=MIN_OBSERVATIONS_FOR_INFERENCE,
):
    """Randomisation test for a difference in means.

    ``paired=True`` flips the sign of the per-observation differences (a sign
    flip test, valid for paired samples). ``paired=False`` shuffles the
    pooled observations and re-splits them (valid for independent samples).
    """
    first = list(first)
    second = list(second)
    if paired and len(first) != len(second):
        raise ValueError("paired permutation test requires samples of equal length.")
    if len(first) < minimum or len(second) < minimum:
        return {
            "supported": False,
            "pValue": None,
            "observedDifference": None,
            "iterations": 0,
            "method": "paired-sign-flip" if paired else "pooled-label-shuffle",
            "reason": (
                f"{len(first)}/{len(second)} observation(s) available, {minimum} required "
                "for a permutation test."
            ),
        }
    rng = random.Random(seed)
    if paired:
        differences = [left - right for left, right in zip(first, second)]
        observed = sum(differences) / len(differences)
        extreme = 0
        for _ in range(iterations):
            flipped = [value if rng.random() < 0.5 else -value for value in differences]
            replicate = sum(flipped) / len(flipped)
            if alternative == "greater":
                extreme += 1 if replicate >= observed else 0
            elif alternative == "less":
                extreme += 1 if replicate <= observed else 0
            else:
                extreme += 1 if abs(replicate) >= abs(observed) else 0
    else:
        pooled = first + second
        observed = sum(first) / len(first) - sum(second) / len(second)
        extreme = 0
        for _ in range(iterations):
            shuffled = list(pooled)
            rng.shuffle(shuffled)
            left = shuffled[: len(first)]
            right = shuffled[len(first) :]
            replicate = sum(left) / len(left) - sum(right) / len(right)
            if alternative == "greater":
                extreme += 1 if replicate >= observed else 0
            elif alternative == "less":
                extreme += 1 if replicate <= observed else 0
            else:
                extreme += 1 if abs(replicate) >= abs(observed) else 0
    p_value = (extreme + 1) / (iterations + 1)
    return {
        "supported": True,
        "pValue": p_value,
        "observedDifference": observed,
        "iterations": iterations,
        "method": "paired-sign-flip" if paired else "pooled-label-shuffle",
        "reason": None,
    }


def probabilistic_sharpe_ratio(sharpe, benchmark_sharpe, n_observations, skewness, kurtosis):
    """PSR of the observed Sharpe against a reference Sharpe (per observation).

    ``sharpe`` and ``benchmark_sharpe`` are *per observation* (not annualised)
    Sharpe ratios and ``n_observations`` is the number of observations used to
    estimate them.
    """
    if n_observations < 2:
        raise ValueError("At least two observations are required.")
    numerator = (sharpe - benchmark_sharpe) * math.sqrt(n_observations)
    denominator_squared = 1 - skewness * sharpe + ((kurtosis - 1) / 4) * sharpe ** 2
    denominator = math.sqrt(max(1e-12, denominator_squared))
    return normal_cdf(numerator / denominator)


def expected_max_sharpe(n_trials, sharpe_std_dev, gamma=EULER_MASCHERONI):
    """Expected maximum Sharpe ratio across ``n_trials`` independent trials."""
    if n_trials < MIN_TRIALS_FOR_DSR:
        return 0.0
    term_one = (1 - gamma) * normal_ppf(1 - 1 / n_trials)
    term_two = gamma * normal_ppf(1 - 1 / (n_trials * math.e))
    return sharpe_std_dev * (term_one + term_two)


def deflated_sharpe_ratio(
    observed_sharpe,
    n_observations,
    n_trials,
    sharpe_std_dev,
    skewness,
    kurtosis,
    annualization=252,
):
    """Deflated Sharpe Ratio (Bailey & Lopez de Prado, 2014).

    ``observed_sharpe`` may be annualised; it is converted to a per-observation
    Sharpe internally. ``sharpe_std_dev`` is the standard deviation of the
    Sharpe ratio across the trials that were explored (also per observation).
    """
    if n_observations < MIN_OBSERVATIONS_FOR_PSR:
        return {
            "supported": False,
            "deflatedSharpeRatio": None,
            "expectedMaxSharpe": None,
            "probabilisticSharpeRatio": None,
            "unadjustedPSR": None,
            "reason": (
                f"{n_observations} observation(s) available, {MIN_OBSERVATIONS_FOR_PSR} required "
                "for the non-normality correction."
            ),
        }
    if n_trials < MIN_TRIALS_FOR_DSR:
        return {
            "supported": False,
            "deflatedSharpeRatio": None,
            "expectedMaxSharpe": None,
            "probabilisticSharpeRatio": None,
            "unadjustedPSR": None,
            "reason": (
                f"{n_trials} trial(s) available, {MIN_TRIALS_FOR_DSR} required to deflate the "
                "selection bias."
            ),
        }
    periodic_sharpe = observed_sharpe / math.sqrt(annualization)
    reference = expected_max_sharpe(n_trials, sharpe_std_dev)
    psr = probabilistic_sharpe_ratio(periodic_sharpe, reference, n_observations, skewness, kurtosis)
    unadjusted = probabilistic_sharpe_ratio(periodic_sharpe, 0.0, n_observations, skewness, kurtosis)
    return {
        "supported": True,
        "deflatedSharpeRatio": psr,
        "expectedMaxSharpe": reference,
        "expectedMaxSharpeAnnualized": reference * math.sqrt(annualization),
        "probabilisticSharpeRatio": psr,
        "unadjustedPSR": unadjusted,
        "observedSharpe": observed_sharpe,
        "observedPeriodicSharpe": periodic_sharpe,
        "nObservations": n_observations,
        "nTrials": n_trials,
        "sharpeStdDev": sharpe_std_dev,
        "skewness": skewness,
        "kurtosis": kurtosis,
        "formula": (
            "PSR(SR0) = Phi(((SR-SR0)*sqrt(T)) / sqrt(1 - g3*SR + (g4-1)/4*SR^2)); "
            "DSR = PSR(E[max SR])"
        ),
        "reason": None,
    }


def probability_of_backtest_overfitting(matrix, blocks=8):
    """Combinatorially Symmetric Cross-Validation estimator of the PBO.

    ``matrix`` is a list of rows (time-ordered observations) and columns
    (candidate strategies) holding a performance value per observation (for
    example the periodic return of each strategy). For every combination of
    ``blocks/2`` in-sample blocks the best in-sample strategy is selected and
    its out-of-sample rank is measured. The PBO is the fraction of splits in
    which the in-sample winner lands in the bottom half out of sample.
    """
    rows = [list(row) for row in matrix]
    n_observations = len(rows)
    n_strategies = len(rows[0]) if rows else 0
    if n_strategies < 2:
        return {
            "supported": False,
            "pbo": None,
            "medianOosRank": None,
            "logits": [],
            "splits": 0,
            "reason": "At least two candidate strategies are required for the CSCV estimator.",
        }
    if blocks % 2 != 0 or blocks < 4:
        return {
            "supported": False,
            "pbo": None,
            "medianOosRank": None,
            "logits": [],
            "splits": 0,
            "reason": "The number of blocks must be even and at least 4.",
        }
    if n_observations < blocks * 2:
        return {
            "supported": False,
            "pbo": None,
            "medianOosRank": None,
            "logits": [],
            "splits": 0,
            "reason": (
                f"{n_observations} observation(s) available, {blocks * 2} required for "
                f"{blocks} blocks."
            ),
        }

    block_size = n_observations // blocks
    block_rows = [list(range(index * block_size, (index + 1) * block_size)) for index in range(blocks)]
    logits = []
    ranks = []
    for combination in itertools.combinations(range(blocks), blocks // 2):
        in_sample_rows = [row for block in combination for row in block_rows[block]]
        in_sample_set = set(in_sample_rows)
        out_sample_rows = [row for row in range(n_observations) if row not in in_sample_set]
        in_sample_scores = [
            sum(rows[row][strategy] for row in in_sample_rows) / len(in_sample_rows)
            for strategy in range(n_strategies)
        ]
        best = max(range(n_strategies), key=lambda strategy: (in_sample_scores[strategy], -strategy))
        out_sample_scores = [
            sum(rows[row][strategy] for row in out_sample_rows) / len(out_sample_rows)
            for strategy in range(n_strategies)
        ]
        winner_score = out_sample_scores[best]
        rank = sum(1 for score in out_sample_scores if score < winner_score) / n_strategies
        ranks.append(rank)
        if rank <= 0:
            logits.append(float("-inf"))
        elif rank >= 1:
            logits.append(float("inf"))
        else:
            logits.append(math.log(rank / (1 - rank)))
    negative = sum(1 for logit in logits if logit <= 0)
    finite = sorted(logit for logit in logits if logit != float("-inf") and logit != float("inf"))
    median_logit = finite[len(finite) // 2] if finite else None
    return {
        "supported": True,
        "pbo": negative / len(logits),
        "medianOosRank": sorted(ranks)[len(ranks) // 2],
        "medianLogit": median_logit,
        "logits": logits,
        "splits": len(logits),
        "blocks": blocks,
        "candidates": n_strategies,
        "observations": n_observations,
        "method": "CSCV (combinatorially symmetric cross-validation)",
        "reason": None,
    }
