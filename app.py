import base64
import json
import os
import tempfile
from io import BytesIO

import cv2
import numpy as np
import pandas as pd
from flask import Flask, jsonify, redirect, render_template, request, url_for
from flask_cors import CORS
from PIL import Image
from werkzeug.utils import secure_filename

from evaluation import score as score_predictions
from model import MudraModel

# ---------------- CONFIG ----------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_DIR = os.path.join(BASE_DIR, "models")
DATA_DIR = os.path.join(BASE_DIR, "data")
UPLOAD_DIR = os.path.join(BASE_DIR, "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Detections below this confidence (0-1) are discarded. Tune it from the
# precision-recall curve of your validation run; override with MUDRA_CONF.
CONF_THRESHOLD = float(os.environ.get("MUDRA_CONF", "0.25"))

MAX_UPLOAD_MB = 200
ALLOWED_VIDEO_EXT = {".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v"}
MAX_VIDEO_SAMPLES = 300      # at ~1 sampled frame per second
PREDICT_MAX_SIDE = 720       # longest side sent to the model (aspect ratio kept)
THUMB_MAX_SIDE = 240         # longest side of thumbnails returned for video
MAX_EVAL_BATCH = 200         # test images accepted per /api/evaluate/predict request

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_MB * 1024 * 1024
# The pages are served by this app, so only local origins need API access.
CORS(app, resources={r"/api/*": {"origins": [r"http://127\.0\.0\.1:\d+", r"http://localhost:\d+"]}})

# ---------------- MODELS ----------------
# Canonical key -> weights file.
MODEL_FILES = {
    "Bharatnatyam": "Bharatnatyam.pt",
    "Kathak": "Kathak.pt",
    "kuchipudi": "kuchipudi.pt",
    "Satriya": "Satriya.pt",
}
# Accepted spellings (lower-case) -> canonical key.
DANCE_ALIASES = {
    "bharatanatyam": "Bharatnatyam",
    "bharatnatyam": "Bharatnatyam",
    "kathak": "Kathak",
    "kuchipudi": "kuchipudi",
    "satriya": "Satriya",
    "sattriya": "Satriya",
}


def load_models():
    loaded = {}
    for key, filename in MODEL_FILES.items():
        path = os.path.join(MODEL_DIR, filename)
        if not os.path.exists(path):
            print(f"Missing model file for {key}: {path}")
            continue
        try:
            loaded[key] = MudraModel(path)
            print("Loaded model:", key)
        except Exception as exc:  # keep the app up, but say why this model failed
            print(f"Failed to load model {key}: {exc!r}")
    return loaded


models = load_models()


def resolve_model(dance):
    """Return (model, None) or (None, error_response)."""
    key = DANCE_ALIASES.get(str(dance).strip().lower())
    if key is None:
        return None, error(f"unknown dance form '{dance}'", 400)
    model = models.get(key)
    if model is None:
        return None, error(f"model for '{dance}' is not loaded on the server", 503)
    return model, None


# ---------------- ARCHIVE (mudra library) ----------------
ARCHIVE_XLSX_PATH = os.path.join(DATA_DIR, "mudra_library.xlsx")
ARCHIVE_JSON_PATH = os.path.join(DATA_DIR, "mudra_library.json")

# Spellings found in the data -> display name used by the archive page.
ARCHIVE_DANCE_NAMES = {
    "bharatanatyam": "Bharatanatyam",
    "bharatnatyam": "Bharatanatyam",
    "kathak": "Kathak",
    "kuchipudi": "Kuchipudi",
    "satriya": "Sattriya",
    "sattriya": "Sattriya",
}


def read_archive_excel():
    """Read the Excel file into a list of {Dance, Mudra, Meaning[, Image]} rows."""
    if not os.path.exists(ARCHIVE_XLSX_PATH):
        print("Archive Excel file not found:", ARCHIVE_XLSX_PATH)
        return []
    try:
        df = pd.read_excel(ARCHIVE_XLSX_PATH).fillna("")
    except Exception as exc:
        print("Could not read archive Excel file:", exc)
        return []

    df.columns = df.columns.str.strip().str.title()
    missing = {"Dance", "Mudra", "Meaning"} - set(df.columns)
    if missing:
        print("Archive Excel file is missing columns:", sorted(missing))
        return []

    keep = [c for c in ("Dance", "Mudra", "Meaning", "Image") if c in df.columns]
    rows = []
    for rec in df[keep].to_dict(orient="records"):
        rec = {k: str(v).strip() for k, v in rec.items()}
        if not rec["Mudra"]:
            continue
        rec["Dance"] = ARCHIVE_DANCE_NAMES.get(rec["Dance"].lower(), rec["Dance"])
        rows.append(rec)
    return rows


def load_archive():
    """Load the archive from Excel and refresh the JSON copy.

    The JSON is only rewritten when the Excel file produced rows, so a missing or
    broken Excel file can never erase the last good JSON.
    """
    rows = read_archive_excel()
    if rows:
        with open(ARCHIVE_JSON_PATH, "w", encoding="utf-8") as f:
            json.dump(rows, f, indent=2, ensure_ascii=False)
        return rows

    if os.path.exists(ARCHIVE_JSON_PATH):
        print("Using the existing", ARCHIVE_JSON_PATH)
        with open(ARCHIVE_JSON_PATH, encoding="utf-8") as f:
            return json.load(f)
    return []


archive = load_archive()


# ---------------- HELPERS ----------------
def error(message, status):
    return jsonify({"error": message}), status


def decode_data_url(data_url):
    """Turn a 'data:image/...;base64,XXXX' string into a BGR OpenCV image."""
    _, encoded = data_url.split(",", 1)
    img = Image.open(BytesIO(base64.b64decode(encoded))).convert("RGB")
    return cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)


def limit_side(img, max_side):
    """Shrink so the longest side is at most max_side, keeping the aspect ratio."""
    h, w = img.shape[:2]
    if max(h, w) <= max_side:
        return img
    scale = max_side / max(h, w)
    return cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)


def predict_from_json(field):
    """Shared handler for /api/image and /api/live (JSON body with `dance` and `field`)."""
    data = request.get_json(silent=True) or {}
    dance, payload = data.get("dance"), data.get(field)
    if not dance or not payload:
        return error(f"'dance' and '{field}' are required", 400)

    model, err = resolve_model(dance)
    if err:
        return err

    try:
        img = decode_data_url(payload)
    except Exception:
        return error(f"'{field}' is not a valid base64 image", 400)

    return jsonify(model.predict_image(img, conf=CONF_THRESHOLD))


# ---------------- PAGES ----------------
@app.route("/")
@app.route("/detection")
def detect_page():
    return render_template("detection.html")


@app.route("/archive")
def archive_page():
    return render_template("archive.html")


@app.route("/library")
def library_redirect():
    # Older name for the archive page; keep old links working.
    return redirect(url_for("archive_page"))


@app.route("/evaluate")
def evaluate_page():
    return render_template("evaluate.html", conf_threshold=CONF_THRESHOLD)


@app.route("/jitsi")
def jitsi_page():
    return render_template("jitsi.html")


@app.route("/about")
def about_page():
    return render_template("about.html")


# ---------------- API ----------------
@app.route("/api/archive")
def archive_api():
    return jsonify(archive)


@app.route("/api/live", methods=["POST"])
def live_camera_predict():
    return predict_from_json("frame")


@app.route("/api/image", methods=["POST"])
def image_predict():
    return predict_from_json("image")


@app.route("/api/video", methods=["POST"])
def video_predict():
    file = request.files.get("file")
    dance = request.form.get("dance")
    if file is None or not file.filename or not dance:
        return error("a video file and a dance form are required", 400)

    model, err = resolve_model(dance)
    if err:
        return err

    # Never use the client's filename as a path: pick our own temporary file and
    # keep only a vetted extension.
    suffix = os.path.splitext(secure_filename(file.filename))[1].lower()
    if suffix not in ALLOWED_VIDEO_EXT:
        return error("unsupported video type; use mp4, mov, avi, mkv, webm or m4v", 400)

    fd, save_path = tempfile.mkstemp(suffix=suffix, dir=UPLOAD_DIR)
    os.close(fd)
    cap = None
    try:
        file.save(save_path)
        cap = cv2.VideoCapture(save_path)
        if not cap.isOpened():
            return error("could not read the video file", 400)

        fps = cap.get(cv2.CAP_PROP_FPS) or 25
        step = max(1, round(fps))  # about one sampled frame per second
        results = []
        frame_no = 0

        while len(results) < MAX_VIDEO_SAMPLES:
            if frame_no % step:
                if not cap.grab():     # skip a frame without decoding it
                    break
                frame_no += 1
                continue

            ok, frame = cap.read()
            if not ok:
                break

            detections = model.predict_image(limit_side(frame, PREDICT_MAX_SIDE), conf=CONF_THRESHOLD)
            _, buf = cv2.imencode(".jpg", limit_side(frame, THUMB_MAX_SIDE))
            results.append({
                "time": round(frame_no / fps, 2),
                "frame": "data:image/jpeg;base64," + base64.b64encode(buf).decode("ascii"),
                "mudra": detections[0] if detections else None,
            })
            frame_no += 1

        return jsonify(results)
    finally:
        if cap is not None:
            cap.release()
        if os.path.exists(save_path):
            os.remove(save_path)


# ---------------- API: ACCURACY EVALUATION ----------------
def parse_conf(value):
    """Confidence threshold from a request field, falling back to the app default."""
    try:
        return min(max(float(value), 0.0), 1.0)
    except (TypeError, ValueError):
        return CONF_THRESHOLD


@app.route("/api/evaluate/predict", methods=["POST"])
def evaluate_predict():
    """Run the chosen model on a batch of labelled test images.

    Form fields: dance, conf (optional), files[] (images) and labels[] (the true
    mudra of each image, in the same order). Returns the top prediction per image;
    the browser collects the batches and sends them to /api/evaluate/score.
    """
    files = request.files.getlist("files")
    labels = request.form.getlist("labels")
    if not files or len(files) != len(labels):
        return error("send the same number of 'files' and 'labels'", 400)
    if len(files) > MAX_EVAL_BATCH:
        return error(f"at most {MAX_EVAL_BATCH} images per request", 400)

    model, err = resolve_model(request.form.get("dance"))
    if err:
        return err
    conf = parse_conf(request.form.get("conf"))

    results, skipped = [], 0
    for file, true_label in zip(files, labels):
        try:
            img = cv2.cvtColor(np.array(Image.open(file.stream).convert("RGB")), cv2.COLOR_RGB2BGR)
        except Exception:
            skipped += 1
            continue
        detections = model.predict_image(limit_side(img, PREDICT_MAX_SIDE), conf=conf)
        top = detections[0] if detections else None
        results.append({
            "file": os.path.basename(file.filename or ""),
            "true": true_label,
            "pred": top["label"] if top else None,
            "confidence": top["confidence"] if top else None,
        })
    return jsonify({"results": results, "skipped": skipped, "classes": model.class_names})


@app.route("/api/evaluate/score", methods=["POST"])
def evaluate_score():
    """Turn collected predictions into accuracy, precision/recall, confusion and calibration."""
    data = request.get_json(silent=True) or {}
    records = data.get("records")
    if not isinstance(records, list):
        return error("'records' must be a list", 400)

    model, err = resolve_model(data.get("dance"))
    if err:
        return err
    try:
        report = score_predictions(records, class_names=model.class_names)
    except (KeyError, TypeError):
        return error("each record needs 'true', 'pred' and 'confidence'", 400)
    return jsonify(report)


@app.errorhandler(413)
def too_large(_):
    return error(f"upload is larger than {MAX_UPLOAD_MB} MB", 413)


# ---------------- RUN ----------------
if __name__ == "__main__":
    # Set FLASK_DEBUG=1 for development; the debugger must never be exposed publicly.
    app.run(host="127.0.0.1", port=5001, debug=os.environ.get("FLASK_DEBUG") == "1")
