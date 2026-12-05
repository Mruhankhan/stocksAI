"""Chronological splitting and walk-forward fold construction.

Every split in this module is *contiguous and forward in time*. Time series
are never shuffled: the only place randomness is allowed is inside the
explicitly labelled null-strategy simulations (see ``research.montecarlo``).
"""

from __future__ import annotations

from .strategy import ResearchInputError

#: Recommended minimum number of bars per segment before its statistics are
#: treated as meaningful.
RECOMMENDED_MINIMUM_BARS = 60


def segment(candles, start_index, end_index):
    """Build a time-range descriptor for ``candles[start_index:end_index]``."""
    subset = candles[start_index:end_index]
    return {
        "startIndex": start_index,
        "endIndex": end_index - 1,
        "bars": len(subset),
        "startTime": subset[0]["time"] if subset else None,
        "endTime": subset[-1]["time"] if subset else None,
        "candles": subset,
    }


def chronological_splits(candles, in_sample=0.6, validation=0.2, out_of_sample=0.2):
    """Split a series into contiguous in-sample / validation / out-of-sample parts.

    The three fractions must add up to 1. The split points are computed on
    bar counts (not dates) so that every segment contains the same number of
    observations, which keeps the statistical power of the three parts
    comparable.
    """
    for name, value in (
        ("inSample", in_sample),
        ("validation", validation),
        ("outOfSample", out_of_sample),
    ):
        if not isinstance(value, (int, float)) or value <= 0 or value >= 1:
            raise ResearchInputError(f"{name} fraction must be greater than 0 and less than 1.")
    total = in_sample + validation + out_of_sample
    if abs(total - 1) > 1e-6:
        raise ResearchInputError("The in-sample, validation and out-of-sample fractions must sum to 1.")

    count = len(candles)
    in_sample_end = int(round(count * in_sample))
    validation_end = in_sample_end + int(round(count * validation))
    segments = [
        {"name": "in_sample", **segment(candles, 0, in_sample_end)},
        {"name": "validation", **segment(candles, in_sample_end, validation_end)},
        {"name": "out_of_sample", **segment(candles, validation_end, count)},
    ]
    warnings = []
    for item in segments:
        if item["bars"] < RECOMMENDED_MINIMUM_BARS:
            warnings.append(
                f"The {item['name'].replace('_', ' ')} segment has only {item['bars']} bars "
                f"(recommended minimum: {RECOMMENDED_MINIMUM_BARS}); its statistics are weak."
            )
    return {"segments": segments, "warnings": warnings, "fractions": {"inSample": in_sample, "validation": validation, "outOfSample": out_of_sample}}


def walk_forward_folds(candles, train_bars, test_bars, step=None, anchored=False):
    """Build rolling or anchored walk-forward folds.

    * rolling: the training window slides forward by ``step`` bars.
    * anchored: the training window always starts at the first bar and grows,
      so the fold always sees the full history up to its training end.

    Training and test windows never overlap and every test window starts
    strictly after the training window it follows.
    """
    if not isinstance(train_bars, int) or train_bars < 2:
        raise ResearchInputError("trainBars must be an integer of at least 2.")
    if not isinstance(test_bars, int) or test_bars < 1:
        raise ResearchInputError("testBars must be a positive integer.")
    step = step if step is not None else test_bars
    if not isinstance(step, int) or step < 1:
        raise ResearchInputError("step must be a positive integer.")

    count = len(candles)
    folds = []
    train_end = train_bars
    while train_end + test_bars <= count:
        train_start = 0 if anchored else train_end - train_bars
        folds.append(
            {
                "index": len(folds),
                "mode": "anchored" if anchored else "rolling",
                "train": segment(candles, train_start, train_end),
                "test": segment(candles, train_end, train_end + test_bars),
            }
        )
        train_end += step
    warnings = []
    if not folds:
        warnings.append(
            f"No walk-forward fold fits in {count} bars with {train_bars} training and "
            f"{test_bars} test bars; the training or test window is too long for the sample."
        )
    return {"folds": folds, "warnings": warnings, "config": {"trainBars": train_bars, "testBars": test_bars, "step": step, "anchored": anchored}}
