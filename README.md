# MudraSense

**MudraSense** is a Flask-based web application and API for recognizing classical Indian hand gestures (mudras) from images, video, or live camera frames using **Ultralytics YOLO models**. The project provides a small web UI, endpoints for image/video/live-frame prediction, and a mudra library (Excel/JSON) used by the UI.

---

## Key Features

* Run a local web app with simple UI pages for:
  * Detection
  * Library browsing
  * Leaderboard
  * About

* Predict mudras from:
  * Single images
  * Uploaded videos (frame-sampled)
  * Live camera frames sent as base64

* Uses Ultralytics YOLO models (`.pt`) wrapped by a small `MudraModel` helper in `model.py`.

* Mudra reference data stored in:
  * `data/mudra_library.xlsx`
  * `data/mudra_library.json`

---

## Repository Structure

```text
mudrasense
├─ README.md
├─ app.py
├─ data
│  ├─ leaderboard.json
│  ├─ mudra_library.json
│  └─ mudra_library.xlsx
├─ model.py
├─ models
│  ├─ Bharatnatyam.pt
│  ├─ Kathak.pt
│  ├─ Satriya.pt
│  └─ kuchipudi.pt
├─ requirement.txt
├─ static
│  ├─ css
│  │  └─ style.css
│  ├─ images
│  │  └─ logo.png
│  └─ js
│     ├─ detection.js
│     ├─ leaderboard.js
│     ├─ library.js
│     └─ nav.js
└─ templates
   ├─ about.html
   ├─ base.html
   ├─ detection.html
   ├─ jitsi.html
   ├─ leaderboard.html
   └─ library.html
```

### Important Directories & Files

* [`app.py`](/mudrasense/app.py) — Flask application and API endpoints.
* [`model.py`](/mudrasense/model.py) — Thin wrapper around Ultralytics YOLO for loading models and predicting.
* [`data/`](/mudrasense/data) — Mudra library files (XLSX / JSON) and other data assets.
* [`models/`](/mudrasense/models) — Place trained `.pt` model files here. Example keys used in the app:
  * `Bharatnatyam.pt`
  * `Kathak.pt`
  * `kuchipudi.pt`
  * `Satriya.pt`
* [`templates/`](/mudrasense/templates) — HTML templates used by the web UI.
* [`static/`](/mudrasense/static) — JS/CSS static assets.
* [`uploads/`](/mudrasense/uploads) — Temporary uploads (created at runtime).
* [`requirement.txt`](/requirement.txt) — Python dependencies.

---

## Prerequisites

* **Python 3.8+**
  Recommend **Python 3.10+**.
* A **GPU-equipped machine** is recommended if using large YOLO models, but CPU-only works for small/experimental models.
* The following Python packages are required and listed in [`requirement.txt`](/mudrasense/requirement.txt):
  * Flask
  * flask-cors
  * Pillow
  * numpy
  * opencv-python-headless
  * pandas
  * ultralytics
  * torch
  * torchvision
  * openpyxl

---

## Quickstart (Local)

### 1. Clone the repository and change to the project directory

```bash
cd /path/to/mudrasense
```

### 2. (Optional) Create and activate a virtual environment

**macOS / Linux**

```bash
python -m venv venv
source venv/bin/activate
```

**Windows (PowerShell)**

```powershell
python -m venv venv
venv\Scripts\activate
```

### 3. Install dependencies

```bash
pip install -r requirement.txt
```

### 4. Add your trained YOLO model files

Add your trained YOLO model files to [`models/`](/mudrasense/models).

The default names referenced in the app are:
* `Bharatnatyam.pt`
* `Kathak.pt`
* `kuchipudi.pt`
* `Satriya.pt`

> **Note:** If a model is missing, the app will still start, but that dance key will be unavailable for predictions.

### 5. (Optional) Prepare the mudra library

The app attempts to load `data/mudra_library.xlsx` and export `data/mudra_library.json`.
If you have an Excel file with the following columns, place it at `data/mudra_library.xlsx`:
* `Dance`
* `Mudra`
* `Meaning`
The app will generate `data/mudra_library.json` at startup.

### 6. Run the web app locally

```bash
python app.py
```

The Flask development server listens by default on:

```text
127.0.0.1:5001
```

See [`app.py`](/mudrasense/app.py) for configuration details.

---

## Using the API

### `POST /api/image`

Predict mudras from a single image.

**Request body:**

```json
{
  "dance": "Kathak",
  "image": "data:image/jpeg;base64,..."
}
```

**Returns:** a list of detection objects:

```text
{
  label,
  confidence,
  bbox
}
```

---

### `POST /api/live`

Predict mudras from a live camera frame.

**Request body:**

```json
{
  "dance": "Kathak",
  "frame": "data:image/jpeg;base64,..."
}
```

Used by the live camera UI; same response format as `/api/image`.

---

### `POST /api/video`

Predict mudras from an uploaded video.

**Form upload:**

* `file` — video file
* `dance` — form field, e.g. `"Kathak"`

**Returns:** sampled frame predictions with timestamps and base64 thumbnails.

---

## Web UI Pages

| Route               | Description                                     |
| ------------------- | ----------------------------------------------- |
| `/` or `/detection` | Main detection UI (live camera / image uploads) |
| `/library`          | View mudra library entries                      |
| `/leaderboard`      | Leaderboard view (if implemented)               |
| `/about`            | About page                                      |

---

## Data Format Notes

The YOLO wrapper returns detections as a list of objects with:
* **`label`** — string
* **`confidence`** — float
* **`bbox`** — list in the format `[x1, y1, x2, y2]`

---

## Troubleshooting

### Missing Models

The app prints `Missing:` messages for any models it cannot load.
Place the correct `.pt` files in:

```text
models/
```

### Excel Load Issues

The app expects the mudra library Excel file to contain the following columns:
* `Dance`
* `Mudra`
* `Meaning`

Column names are normalized when reading.

### Ultralytics / Torch Errors

Ensure that `torch` and `ultralytics` are installed and compatible with your Python and CUDA versions.
For CPU-only usage, install the CPU builds of `torch` or let pip resolve a CPU wheel.

---

## Development Notes

### Model Wrapper

[`model.py`](/mudrasense/model.py) provides a small API around YOLO.

```text
predict_image(img)
```

returns a list of detections.

### Image & Video Processing

* The app uses `cv2` for image/video handling.
* `PIL` is used for base64 → image conversion.

### Temporary Uploads

Uploads are stored temporarily under:

```text
uploads/
```

and removed after video processing.

---

## Contributing

Fork the repo and open a PR.
Please include tests for new functionality where practical.

---

## License

No license file is included in this repository.
Add a `LICENSE` file if you want to make it open-source and choose a license.

---

## Acknowledgements

Built using:
* **Ultralytics YOLO**
* **Flask**