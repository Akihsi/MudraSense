from ultralytics import YOLO

class MudraModel:
    def __init__(self, path):
        self.model = YOLO(path)
        self.model.fuse = lambda *args, **kwargs: self.model  # disable buggy fuse

    def predict_image(self, img):
        res = self.model.predict(img, verbose=False)[0]

        detections = []
        for box in res.boxes:
            detections.append({
                "label": res.names[int(box.cls)],
                "confidence": float(box.conf),
                "bbox": box.xyxy.tolist()[0]
            })
        return detections
