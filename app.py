from flask import Flask, render_template, request, jsonify, send_from_directory
from flask_cors import CORS
import os
import base64
from io import BytesIO
from PIL import Image
import numpy as np
import cv2
from model import MudraModel
import pandas as pd
import json

app = Flask(__name__)
CORS(app)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_DIR = os.path.join(BASE_DIR, 'models')
DATA_DIR = os.path.join(BASE_DIR, 'data')
UPLOAD_DIR = os.path.join(BASE_DIR, 'uploads')
os.makedirs(UPLOAD_DIR, exist_ok=True)

MODEL_MAP = {
    'Bharatnatyam': os.path.join(MODEL_DIR, 'Bharatnatyam.pt'),
    'Kathak': os.path.join(MODEL_DIR, 'Kathak.pt'),
    'kuchipudi': os.path.join(MODEL_DIR, 'kuchipudi.pt'),
    'Satriya': os.path.join(MODEL_DIR, 'Satriya.pt'),
}
# Helper to match lowercased incoming names to exact MODEL_MAP keys
DANCE_KEY_MAP = {
    'bharatanatyam': 'Bharatnatyam',
    'bharatnatyam': 'Bharatnatyam',
    'kathak': 'Kathak',
    'kuchipudi': 'kuchipudi',
    'satriya': 'Satriya',
    'sattriya': 'Satriya'
}

def get_model(dance_name):
    if not dance_name:
        return None
    # Map to canonical key or fallback to raw string
    key = DANCE_KEY_MAP.get(str(dance_name).strip().lower(), dance_name)
    return models.get(key)

models = {}
for key, path in MODEL_MAP.items():
    try:
        models[key] = MudraModel(path)
        print("Loaded model:", key)
    except:
        models[key] = None
        print("Missing:", key)

# ---------------- LIBRARY ----------------
LIB_JSON_PATH = os.path.join(DATA_DIR, 'mudra_library.json')
LIB_XLSX_PATH = os.path.join(DATA_DIR, 'mudra_library.xlsx')

def load_library():
    if not os.path.exists(LIB_XLSX_PATH):
        print("❌ Excel file missing:", LIB_XLSX_PATH)
        return []

    try:
        df = pd.read_excel(LIB_XLSX_PATH)

        # Clean column names
        df.columns = df.columns.str.strip().str.title()

        print("Loaded columns:", df.columns)

        required = {"Dance", "Mudra", "Meaning"}
        if not required.issubset(df.columns):
            print("❌ Missing required columns:", df.columns)
            return []

        return df.to_dict(orient="records")

    except Exception as e:
        print("❌ Error loading Excel:", e)
        return []


lib = load_library()
with open(LIB_JSON_PATH, "w") as f:
    json.dump(lib, f, indent=2)

if not os.path.exists(LIB_JSON_PATH):
    with open(LIB_JSON_PATH, "w") as f:
        json.dump(load_library(), f, indent=2)

with open(LIB_JSON_PATH) as f:
    mudra_library = json.load(f)


def resize(img):
    h, w = img.shape[:2]
    if max(h, w) > 720:
        scale = 720 / max(h, w)
        img = cv2.resize(img, (int(w * scale), int(h * scale)))
    return img


# ---------------- PAGES ----------------
@app.route("/")
@app.route("/detection")
def detect_page():
    return render_template("detection.html")

@app.route("/library")
def library_page():
    return render_template("library.html")

@app.route("/leaderboard")
def leaderboard_page():
    return render_template("leaderboard.html")

@app.route("/jitsi")
def jitsi_page():
    return render_template("jitsi.html")

@app.route("/about")
def about_page():
    return render_template("about.html")


# ---------------- API: LIVE CAMERA ----------------
@app.route("/api/live", methods=["POST"])
def live_camera_predict():
    data = request.get_json() or {}
    frame_b64 = data.get("frame")
    dance = data.get("dance")

    if not frame_b64 or not dance:
        return jsonify([])

    model = get_model(dance)
    if model is None:
        print(f"❌ Model missing for incoming request key: '{dance}'")
        return jsonify([])

    try:
        header, encoded = frame_b64.split(",", 1)
        img = Image.open(BytesIO(base64.b64decode(encoded))).convert("RGB")
        img_np = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)

        result = model.predict_image(img_np)
        return jsonify(result)
    except Exception as e:
        print("❌ Error processing live frame:", e)
        return jsonify([])


# ---------------- API: IMAGE ----------------
@app.route("/api/image", methods=["POST"])
def image_predict():
    data = request.get_json() or {}
    dance = data.get("dance")
    img_b64 = data.get("image")

    if not img_b64 or not dance:
        return jsonify([])

    model = get_model(dance)
    if model is None:
        print(f"❌ Model missing for incoming request key: '{dance}'")
        return jsonify([])

    try:
        header, encoded = img_b64.split(",", 1)
        img = Image.open(BytesIO(base64.b64decode(encoded))).convert("RGB")
        img_np = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)

        result = model.predict_image(img_np)
        return jsonify(result)
    except Exception as e:
        print("❌ Error processing image upload:", e)
        return jsonify([])


# ---------------- API: VIDEO ----------------
@app.route("/api/video", methods=["POST"])
def video_predict():
    file = request.files.get("file")
    dance = request.form.get("dance")

    if file is None or dance is None:
        return jsonify({"error": "missing video or dance type"}), 400

    model = get_model(dance)
    if model is None:
        return jsonify({"error": f"model missing for key '{dance}'"}), 400

    # Save temporary file
    save_path = os.path.join(UPLOAD_DIR, file.filename)
    file.save(save_path)

    cap = cv2.VideoCapture(save_path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25

    stride = max(1, int(fps // 1))   # 1 frame per second
    frame_no = 0
    results = []

    while True:
        ret, frame = cap.read()
        if not ret:
            break

        if frame_no % stride == 0:
            frame_small = cv2.resize(frame, (320, 320))
            detections = model.predict_image(frame_small)

            if len(detections):
                top = detections[0]
                mudra_name = top["label"]
                mudra_img_path = f"/mudras/{mudra_name}.jpg"
            else:
                top = None
                mudra_img_path = None

            _, buf = cv2.imencode(".jpg", frame_small)
            frame_b64 = base64.b64encode(buf).decode("utf-8")

            results.append({
                "time": frame_no / fps,
                "frame": "data:image/jpeg;base64," + frame_b64,
                "mudra": top,
                "mudra_image": mudra_img_path
            })

        frame_no += 1

    cap.release()
    os.remove(save_path)

    return jsonify(results)



# ---------------- STATIC ----------------
@app.route("/static/<path:path>")
def static_files(path):
    return send_from_directory("static", path)

@app.route("/mudras/<path:path>")
def mudra_files(path):
    return send_from_directory("mudras", path)


# ---------------- RUN ----------------
if __name__ == "__main__":
    app.run(host='127.0.0.1', port=5001, debug=True)
