"""YOLO26 person tracking and batched face detection for the two-stage pipeline."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from ultralytics import YOLO


def _resolve_weights(value: str, *, project_root: Path, must_exist: bool) -> str:
    """Resolve local paths while allowing Ultralytics model aliases to auto-download."""
    candidate = Path(value).expanduser()
    if candidate.is_absolute():
        if not candidate.is_file():
            raise FileNotFoundError(f"YOLO weights not found: {candidate}")
        return str(candidate)

    local_path = project_root / candidate
    if local_path.is_file():
        return str(local_path)

    # Official YOLO26 checkpoints are downloaded automatically on first use.
    if not must_exist and value in {f"yolo26{scale}.pt" for scale in "nsmlx"}:
        return value
    if must_exist:
        raise FileNotFoundError(
            f"YOLO face weights not found: {local_path}. Train the face model using "
            "training/train_yolo_face_detector.ipynb, then set YOLO_FACE_WEIGHTS."
        )
    raise FileNotFoundError(f"YOLO person weights not found: {local_path}")


class YoloPersonTracker:
    """Track people with the pretrained YOLO26 COCO person class and ByteTrack."""

    def __init__(self, weights: str | None = None) -> None:
        project_root = Path(__file__).resolve().parents[1]
        configured = weights or os.getenv("YOLO_PERSON_WEIGHTS", "yolo26n.pt")
        model_path = _resolve_weights(configured, project_root=project_root, must_exist=False)
        self.model = YOLO(model_path)
        self.device = os.getenv("YOLO_DEVICE", "auto").strip() or "auto"
        self.person_class_id = int(os.getenv("YOLO_PERSON_CLASS_ID", "0"))
        print(f"YOLO26 person tracker loaded from {model_path} (device: {self.device})")

    def track(self, frame: Any) -> Any:
        """Return person detections with persistent ByteTrack IDs."""
        options: dict[str, Any] = {"classes": [self.person_class_id]}
        if self.device.lower() != "auto":
            options["device"] = self.device
        return self.model.track(
            frame, persist=True, tracker="bytetrack.yaml", verbose=False, **options
        )[0]


class YoloFaceDetector:
    """Run a custom YOLO26 face model on a batch of person-region crops."""

    def __init__(self, weights: str | None = None) -> None:
        project_root = Path(__file__).resolve().parents[1]
        configured = (
            weights or os.getenv("YOLO_FACE_WEIGHTS") or os.getenv("YOLO_WEIGHTS") or "face26n.pt"
        )
        model_path = _resolve_weights(configured, project_root=project_root, must_exist=True)
        self.model = YOLO(model_path)
        self.device = os.getenv("YOLO_DEVICE", "auto").strip() or "auto"
        self.image_size = int(os.getenv("YOLO_FACE_IMGSZ", "960"))
        self.confidence = float(os.getenv("YOLO_FACE_CONF", "0.15"))
        print(f"YOLO26 face detector loaded from {model_path} (imgsz={self.image_size})")

    def detect_largest_faces(self, person_crops: list[Any]) -> list[list[float] | None]:
        """Return one largest local face box per crop, keeping crop order."""
        if not person_crops:
            return []
        options: dict[str, Any] = {
            "imgsz": self.image_size,
            "conf": self.confidence,
            "verbose": False,
        }
        if self.device.lower() != "auto":
            options["device"] = self.device
        results = self.model.predict(source=person_crops, **options)
        boxes: list[list[float] | None] = []
        for result in results:
            detections = result.boxes
            if detections is None or len(detections) == 0:
                boxes.append(None)
                continue
            xyxy = detections.xyxy.cpu().numpy()
            areas = (xyxy[:, 2] - xyxy[:, 0]) * (xyxy[:, 3] - xyxy[:, 1])
            largest = xyxy[int(areas.argmax())]
            boxes.append([float(value) for value in largest])
        # Defend against an unexpected result count so the caller can safely zip.
        boxes.extend([None] * (len(person_crops) - len(boxes)))
        return boxes[:len(person_crops)]
