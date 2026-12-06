"""InsightFace buffalo_l initialization and face embedding extraction."""
from __future__ import annotations

import os

import numpy as np
from insightface.app import FaceAnalysis


class InsightFaceEncoder:
    def __init__(self, model_name: str = "buffalo_l", det_size: tuple[int, int] = (640, 640)) -> None:
        self.app = FaceAnalysis(name=model_name,
                                providers=["CUDAExecutionProvider", "CPUExecutionProvider"])
        self.app.prepare(ctx_id=-1 if os.getenv("INSIGHTFACE_CPU", "0") == "1" else 0,
                         det_size=det_size)

    def encode_largest_face(self, image: np.ndarray) -> np.ndarray | None:
        """Return the largest detected face's normalized embedding, or None."""
        faces = self.app.get(image)
        if not faces:
            return None
        face = max(faces, key=lambda item: float((item.bbox[2] - item.bbox[0]) *
                                                  (item.bbox[3] - item.bbox[1])))
        embedding = np.asarray(face.embedding, dtype=np.float32).reshape(-1)
        norm = float(np.linalg.norm(embedding))
        if norm <= 1e-12 or not np.isfinite(embedding).all():
            return None
        return embedding / norm
