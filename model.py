import threading

from ultralytics import YOLO


class MudraModel:
    """Thin wrapper around an Ultralytics YOLO model."""

    def __init__(self, path):
        self.model = YOLO(path)
        self.model.fuse = lambda *args, **kwargs: self.model  # disable buggy fuse
        # Flask's server is threaded; serialise calls so one model is never
        # used by two requests at once.
        self._lock = threading.Lock()

    @property
    def class_names(self):
        """The mudra names this model was trained on."""
        names = self.model.names
        return list(names.values()) if isinstance(names, dict) else list(names)

    def predict_image(self, img, conf=0.25):
        """Return detections for a BGR image, most confident first.

        Each detection is {"label": str, "confidence": float (0-1), "bbox": [x1, y1, x2, y2]}.
        Boxes below `conf` are dropped. Confidence is the model's own estimate for
        that prediction; it is not a measured accuracy.
        """
        with self._lock:
            res = self.model.predict(img, conf=conf, verbose=False)[0]

        detections = [
            {
                "label": res.names[int(box.cls)],
                "confidence": float(box.conf),
                "bbox": box.xyxy.tolist()[0],
            }
            for box in res.boxes
        ]
        detections.sort(key=lambda d: d["confidence"], reverse=True)
        return detections
