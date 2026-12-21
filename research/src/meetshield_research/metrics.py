"""Small dependency-light metrics for classification and continuous estimates."""

from __future__ import annotations

import math
import random
from collections import defaultdict
from collections.abc import Callable, Sequence
from typing import Any


def _validated_classification_inputs(
    labels: Sequence[int],
    scores: Sequence[float],
    abstained: Sequence[bool] | None,
) -> tuple[list[int], list[float], list[bool]]:
    if not labels or len(labels) != len(scores):
        raise ValueError("Labels and scores must have the same nonzero length.")
    mask = list(abstained) if abstained is not None else [False] * len(labels)
    if len(mask) != len(labels) or any(not isinstance(value, bool) for value in mask):
        raise ValueError("The abstention mask must contain one boolean per sample.")
    checked_labels: list[int] = []
    checked_scores: list[float] = []
    for label, score in zip(labels, scores, strict=True):
        if not isinstance(label, int) or isinstance(label, bool) or label not in (0, 1):
            raise ValueError("Classification labels must be binary integers 0 or 1.")
        numeric_score = float(score)
        if not math.isfinite(numeric_score) or not 0 <= numeric_score <= 1:
            raise ValueError("Classification scores must be finite probabilities in [0, 1].")
        checked_labels.append(label)
        checked_scores.append(numeric_score)
    return checked_labels, checked_scores, mask


def _roc_auc(labels: Sequence[int], scores: Sequence[float]) -> float | None:
    positives = sum(labels)
    negatives = len(labels) - positives
    if not positives or not negatives:
        return None
    ordered = sorted(zip(scores, labels, strict=True))
    rank_sum = 0.0
    index = 0
    while index < len(ordered):
        end = index + 1
        while end < len(ordered) and ordered[end][0] == ordered[index][0]:
            end += 1
        average_rank = ((index + 1) + end) / 2
        rank_sum += average_rank * sum(label for _, label in ordered[index:end])
        index = end
    return (rank_sum - positives * (positives + 1) / 2) / (positives * negatives)


def _average_precision(labels: Sequence[int], scores: Sequence[float]) -> float | None:
    positives = sum(labels)
    if not positives:
        return None
    ordered = sorted(zip(scores, labels, strict=True), reverse=True)
    true_positives = 0
    seen = 0
    average_precision = 0.0
    index = 0
    while index < len(ordered):
        end = index + 1
        while end < len(ordered) and ordered[end][0] == ordered[index][0]:
            end += 1
        group_positives = sum(label for _, label in ordered[index:end])
        true_positives += group_positives
        seen += end - index
        if group_positives:
            average_precision += (group_positives / positives) * (true_positives / seen)
        index = end
    return average_precision


def _equal_error_rate(labels: Sequence[int], scores: Sequence[float]) -> float | None:
    positives = sum(labels)
    negatives = len(labels) - positives
    if not positives or not negatives:
        return None
    thresholds = [math.inf, *sorted(set(scores), reverse=True)]
    best: tuple[float, float] | None = None
    for threshold in thresholds:
        tp = sum(label == 1 and score >= threshold for label, score in zip(labels, scores, strict=True))
        fp = sum(label == 0 and score >= threshold for label, score in zip(labels, scores, strict=True))
        false_positive_rate = fp / negatives
        false_negative_rate = (positives - tp) / positives
        candidate = (abs(false_positive_rate - false_negative_rate), (false_positive_rate + false_negative_rate) / 2)
        if best is None or candidate < best:
            best = candidate
    return best[1] if best is not None else None


def _expected_calibration_error(
    labels: Sequence[int], scores: Sequence[float], bin_count: int
) -> float | None:
    if not labels:
        return None
    bins: list[list[tuple[int, float]]] = [[] for _ in range(bin_count)]
    for label, score in zip(labels, scores, strict=True):
        bins[min(int(score * bin_count), bin_count - 1)].append((label, score))
    total = len(labels)
    return sum(
        len(items) / total
        * abs(sum(score for _, score in items) / len(items) - sum(label for label, _ in items) / len(items))
        for items in bins
        if items
    )


def classification_metrics(
    labels: Sequence[int],
    scores: Sequence[float],
    *,
    threshold: float = 0.5,
    abstained: Sequence[bool] | None = None,
    calibration_bins: int = 10,
) -> dict[str, Any]:
    checked_labels, checked_scores, mask = _validated_classification_inputs(
        labels, scores, abstained
    )
    if not math.isfinite(threshold) or not 0 <= threshold <= 1:
        raise ValueError("Classification threshold must be a finite value in [0, 1].")
    if calibration_bins < 1:
        raise ValueError("Calibration bin count must be at least one.")

    accepted = [
        (label, score)
        for label, score, is_abstained in zip(checked_labels, checked_scores, mask, strict=True)
        if not is_abstained
    ]
    tn = fp = fn = tp = 0
    for label, score in accepted:
        predicted = int(score >= threshold)
        if label == 0 and predicted == 0:
            tn += 1
        elif label == 0:
            fp += 1
        elif predicted == 0:
            fn += 1
        else:
            tp += 1

    total = len(accepted)
    positives = tp + fn
    negatives = tn + fp
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / positives if positives else None
    specificity = tn / negatives if negatives else None
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision is not None and recall is not None and precision + recall
        else (0.0 if precision == 0.0 and recall == 0.0 else None)
    )
    accepted_labels = [label for label, _ in accepted]
    accepted_scores = [score for _, score in accepted]
    brier = (
        sum((score - label) ** 2 for label, score in accepted) / total if total else None
    )

    return {
        "confusion_matrix": {
            "labels": ["GENUINE", "SPOOF"],
            "rows_true_columns_predicted": [[tn, fp], [fn, tp]],
        },
        "sample_count": len(checked_labels),
        "accepted_count": total,
        "abstention_rate": sum(mask) / len(mask),
        "accuracy": (tp + tn) / total if total else None,
        "balanced_accuracy": (
            (recall + specificity) / 2
            if recall is not None and specificity is not None
            else None
        ),
        "precision": precision,
        "recall": recall,
        "specificity": specificity,
        "f1": f1,
        "roc_auc": _roc_auc(accepted_labels, accepted_scores),
        "pr_auc": _average_precision(accepted_labels, accepted_scores),
        "false_positive_rate": fp / negatives if negatives else None,
        "false_negative_rate": fn / positives if positives else None,
        "eer": _equal_error_rate(accepted_labels, accepted_scores),
        "brier_score": brier,
        "expected_calibration_error": _expected_calibration_error(
            accepted_labels, accepted_scores, calibration_bins
        ),
    }


def _pearson(left: Sequence[float], right: Sequence[float]) -> float | None:
    if len(left) < 2:
        return None
    left_mean = sum(left) / len(left)
    right_mean = sum(right) / len(right)
    left_centered = [value - left_mean for value in left]
    right_centered = [value - right_mean for value in right]
    left_ss = sum(value * value for value in left_centered)
    right_ss = sum(value * value for value in right_centered)
    denominator = math.sqrt(left_ss * right_ss)
    if denominator == 0:
        return None
    return sum(x * y for x, y in zip(left_centered, right_centered, strict=True)) / denominator


def continuous_metrics(
    references: Sequence[float],
    estimates: Sequence[float | None],
) -> dict[str, float | int | None]:
    if not references or len(references) != len(estimates):
        raise ValueError("References and estimates must have the same nonzero length.")
    checked_references = [float(value) for value in references]
    if any(not math.isfinite(value) for value in checked_references):
        raise ValueError("Reference measurements must be finite.")
    valid_pairs: list[tuple[float, float]] = []
    for reference, estimate in zip(checked_references, estimates, strict=True):
        if estimate is None:
            continue
        numeric_estimate = float(estimate)
        if not math.isfinite(numeric_estimate):
            raise ValueError("A provided estimate must be finite; use None for abstention.")
        valid_pairs.append((reference, numeric_estimate))

    total = len(checked_references)
    count = len(valid_pairs)
    errors = [estimate - reference for reference, estimate in valid_pairs]
    absolute_errors = [abs(error) for error in errors]
    bias = sum(errors) / count if count else None
    standard_deviation = (
        math.sqrt(sum((error - bias) ** 2 for error in errors) / (count - 1))
        if count > 1 and bias is not None
        else None
    )
    limits = (
        (bias - 1.96 * standard_deviation, bias + 1.96 * standard_deviation)
        if bias is not None and standard_deviation is not None
        else (None, None)
    )
    return {
        "sample_count": total,
        "valid_estimate_count": count,
        "valid_estimate_coverage": count / total,
        "abstention_rate": (total - count) / total,
        "mae": sum(absolute_errors) / count if count else None,
        "rmse": math.sqrt(sum(error * error for error in errors) / count) if count else None,
        "bias": bias,
        "pearson_correlation": (
            _pearson(
                [reference for reference, _ in valid_pairs],
                [estimate for _, estimate in valid_pairs],
            )
            if count > 1
            else None
        ),
        "bland_altman_lower_limit": limits[0],
        "bland_altman_upper_limit": limits[1],
    }


def grouped_bootstrap_interval(
    values: Sequence[float],
    group_ids: Sequence[str],
    statistic: Callable[[Sequence[float]], float],
    *,
    confidence_level: float = 0.95,
    resamples: int = 1000,
    seed: int = 0,
) -> dict[str, float | int]:
    if not values or len(values) != len(group_ids):
        raise ValueError("Values and group IDs must have the same nonzero length.")
    if not 0 < confidence_level < 1 or resamples < 1:
        raise ValueError("Confidence level or bootstrap resample count is invalid.")
    checked_values = [float(value) for value in values]
    if any(not math.isfinite(value) for value in checked_values):
        raise ValueError("Bootstrap values must be finite.")
    grouped: dict[str, list[float]] = defaultdict(list)
    for group_id, value in zip(group_ids, checked_values, strict=True):
        if not group_id:
            raise ValueError("Bootstrap grouping IDs must be nonempty.")
        grouped[group_id].append(value)
    groups = sorted(grouped)
    if len(groups) < 2:
        raise ValueError("At least two independent groups are required for grouped bootstrap.")

    estimate = float(statistic(checked_values))
    if not math.isfinite(estimate):
        raise ValueError("Bootstrap statistic must return a finite estimate.")
    rng = random.Random(seed)
    samples: list[float] = []
    for _ in range(resamples):
        selected_groups = [rng.choice(groups) for _ in groups]
        sampled_values = [value for group in selected_groups for value in grouped[group]]
        result = float(statistic(sampled_values))
        if math.isfinite(result):
            samples.append(result)
    if not samples:
        raise ValueError("All grouped bootstrap resamples produced invalid statistics.")
    samples.sort()
    alpha = (1 - confidence_level) / 2
    return {
        "estimate": estimate,
        "lower": _quantile(samples, alpha),
        "upper": _quantile(samples, 1 - alpha),
        "confidence_level": confidence_level,
        "resamples": len(samples),
        "independent_group_count": len(groups),
        "seed": seed,
    }


def _quantile(sorted_values: Sequence[float], probability: float) -> float:
    position = probability * (len(sorted_values) - 1)
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return sorted_values[lower]
    weight = position - lower
    return sorted_values[lower] * (1 - weight) + sorted_values[upper] * weight


__all__ = [
    "classification_metrics",
    "continuous_metrics",
    "grouped_bootstrap_interval",
]
