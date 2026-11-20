"""Accuracy scoring for the mudra models.

The models are YOLO detectors, so for a test image we look at the single most
confident detection and compare its label with the true mudra (image-level,
top-1 accuracy). An image where nothing is detected counts as wrong.

This module is pure Python and has no web or model dependencies, so it can be
unit-tested on its own (see tests/test_evaluation.py).
"""
import math
from collections import Counter

NO_DETECTION = "(no detection)"
TOP_CONFUSIONS = 10
MAX_ERROR_ROWS = 100
CALIBRATION_BINS = 5


def norm_label(label):
    """Compare labels ignoring case, spaces and punctuation ('Kartari Swastika' == 'kartariswastika')."""
    return "".join(ch for ch in str(label).lower() if ch.isalnum())


def _ratio(num, den):
    return num / den if den else None


def _f1(precision, recall):
    if precision is None or recall is None or precision + recall == 0:
        return None
    return 2 * precision * recall / (precision + recall)


def _mean(values):
    return sum(values) / len(values) if values else None


def wilson_interval(correct, total, z=1.96):
    """95% confidence interval for an accuracy measured on `total` images."""
    if not total:
        return None, None
    p = correct / total
    denom = 1 + z * z / total
    centre = (p + z * z / (2 * total)) / denom
    margin = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / denom
    return max(0.0, centre - margin), min(1.0, centre + margin)


def score(records, class_names=None):
    """Score a list of predictions.

    records: dicts with
        file        image name (for the error list)
        true        the true mudra (folder name)
        pred        the model's top label, or None when nothing was detected
        confidence  the model's confidence for `pred` (0-1), or None
    class_names: the model's class names. Folder names are matched to them
        ignoring case/spaces; folders that match no class are reported.
    """
    canon = {norm_label(n): n for n in (class_names or [])}

    def canonical(label):
        return canon.get(norm_label(label), str(label))

    rows = []
    for r in records:
        true = canonical(r["true"])
        pred = canonical(r["pred"]) if r.get("pred") is not None else None
        rows.append({
            "file": r.get("file", ""),
            "true": true,
            "pred": pred,
            "confidence": r.get("confidence") if pred is not None else None,
            "correct": pred is not None and norm_label(pred) == norm_label(true),
        })

    total = len(rows)
    correct = sum(r["correct"] for r in rows)
    detected = [r for r in rows if r["pred"] is not None]
    ci_low, ci_high = wilson_interval(correct, total)

    # ---- per class ----
    true_counts = Counter(r["true"] for r in rows)
    pred_counts = Counter(r["pred"] for r in detected)
    tp_counts = Counter(r["true"] for r in rows if r["correct"])
    classes = []
    for label in sorted(set(true_counts) | set(pred_counts), key=str.lower):
        tp = tp_counts[label]
        precision = _ratio(tp, pred_counts[label])
        recall = _ratio(tp, true_counts[label])
        classes.append({
            "label": label,
            "support": true_counts[label],
            "predicted": pred_counts[label],
            "correct": tp,
            "precision": precision,
            "recall": recall,
            "f1": _f1(precision, recall),
        })

    tested = [c for c in classes if c["support"] > 0]
    macro = lambda key: _mean([c[key] if c[key] is not None else 0.0 for c in tested])

    # ---- confusion matrix (rows: true, columns: predicted + "no detection") ----
    labels = sorted(set(true_counts) | set(pred_counts), key=str.lower)
    columns = labels + [NO_DETECTION]
    index = {name: i for i, name in enumerate(columns)}
    matrix = [[0] * len(columns) for _ in labels]
    row_index = {name: i for i, name in enumerate(labels)}
    for r in rows:
        matrix[row_index[r["true"]]][index[r["pred"] if r["pred"] is not None else NO_DETECTION]] += 1

    mixups = Counter((r["true"], r["pred"] or NO_DETECTION) for r in rows if not r["correct"])
    top_confusions = [{"true": t, "pred": p, "count": n} for (t, p), n in mixups.most_common(TOP_CONFUSIONS)]

    # ---- is the confidence trustworthy? ----
    bins = []
    ece = 0.0
    for i in range(CALIBRATION_BINS):
        lo, hi = i / CALIBRATION_BINS, (i + 1) / CALIBRATION_BINS
        last = i == CALIBRATION_BINS - 1
        inside = [r for r in detected if lo <= r["confidence"] < hi or (last and r["confidence"] == hi)]
        if not inside:
            continue
        acc = sum(r["correct"] for r in inside) / len(inside)
        mean_conf = _mean([r["confidence"] for r in inside])
        ece += len(inside) / len(detected) * abs(acc - mean_conf)
        bins.append({"low": lo, "high": hi, "count": len(inside), "accuracy": acc, "mean_confidence": mean_conf})

    errors = [r for r in rows if not r["correct"]]
    errors.sort(key=lambda r: -(r["confidence"] or 0))   # confident mistakes first
    model_labels = set(canon.values())

    return {
        "total": total,
        "correct": correct,
        "accuracy": _ratio(correct, total),
        "accuracy_ci": [ci_low, ci_high],
        "no_detection": total - len(detected),
        "accuracy_on_detected": _ratio(correct, len(detected)),
        "macro_precision": macro("precision"),
        "macro_recall": macro("recall"),
        "macro_f1": macro("f1"),
        "mean_confidence_correct": _mean([r["confidence"] for r in detected if r["correct"]]),
        "mean_confidence_wrong": _mean([r["confidence"] for r in detected if not r["correct"]]),
        "expected_calibration_error": ece if detected else None,
        "calibration": bins,
        "classes": classes,
        "top_confusions": top_confusions,
        "confusion": {"labels": labels, "columns": columns, "matrix": matrix},
        "errors": errors[:MAX_ERROR_ROWS],
        "unknown_labels": sorted({r["true"] for r in rows if model_labels and r["true"] not in model_labels}, key=str.lower),
        "classes_without_images": sorted(model_labels - set(true_counts), key=str.lower),
    }
