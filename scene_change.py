"""Lightweight OpenCV scene-change detection for room-level snapshot events."""
from __future__ import annotations

import os
import time
from typing import Sequence

import cv2
import numpy as np


class SceneChangeDetector:
    """Detect persistent changes outside people without requiring a trained model.

    Frames are reduced to a small grayscale image. Candidate changes must persist
    for several frames; person boxes are masked in both the previous and current
    positions so normal movement does not create room-change events.
    """

    def __init__(self) -> None:
        self.width = 320
        self.height = 180
        self.pixel_delta = int(os.getenv("SCENE_CHANGE_PIXEL_DELTA", "28"))
        self.changed_fraction = float(os.getenv("SCENE_CHANGE_FRACTION", "0.10"))
        self.confirm_frames = max(1, int(os.getenv("SCENE_CHANGE_CONFIRM_FRAMES", "3")))
        self.cooldown_seconds = max(0.0, float(os.getenv("SCENE_CHANGE_COOLDOWN", "10")))
        self.reference: np.ndarray | None = None
        self.previous_boxes: list[list[int]] = []
        self.previous_shape: tuple[int, int] | None = None
        self.candidate_frames = 0
        self.last_event_at = float("-inf")

    def update(self, frame: np.ndarray, person_boxes: Sequence[Sequence[int]]) -> bool:
        """Return true once a persistent environment change should be snapshotted."""
        height, width = frame.shape[:2]
        shape = (height, width)
        gray = cv2.cvtColor(
            cv2.resize(frame, (self.width, self.height), interpolation=cv2.INTER_AREA),
            cv2.COLOR_BGR2GRAY,
        )
        gray = cv2.GaussianBlur(gray, (5, 5), 0)
        current_boxes = [list(map(int, box)) for box in person_boxes]

        if self.reference is None or shape != self.previous_shape:
            self.reference = gray.copy()
            self.previous_shape = shape
            self.previous_boxes = current_boxes
            self.candidate_frames = 0
            return False

        valid = np.full((self.height, self.width), 255, dtype=np.uint8)
        # Mask both positions so a moving person does not look like a scene edit.
        for box in (*self.previous_boxes, *current_boxes):
            x1, y1, x2, y2 = box
            sx1 = max(0, int(x1 * self.width / width))
            sy1 = max(0, int(y1 * self.height / height))
            sx2 = min(self.width, int(x2 * self.width / width))
            sy2 = min(self.height, int(y2 * self.height / height))
            if sx2 > sx1 and sy2 > sy1:
                cv2.rectangle(valid, (sx1, sy1), (sx2, sy2), 0, thickness=-1)

        difference = cv2.absdiff(self.reference, gray)
        changed = (difference > self.pixel_delta) & (valid > 0)
        valid_pixels = int(cv2.countNonZero(valid))
        fraction = float(np.count_nonzero(changed) / valid_pixels) if valid_pixels else 0.0

        if fraction >= self.changed_fraction:
            self.candidate_frames += 1
        else:
            self.candidate_frames = 0
            # Slowly follow small camera noise/exposure drift while keeping true
            # persistent changes visible against the reference.
            blend = cv2.addWeighted(self.reference, 0.98, gray, 0.02, 0)
            self.reference[valid > 0] = blend[valid > 0]

        self.previous_boxes = current_boxes
        now = time.monotonic()
        if self.candidate_frames < self.confirm_frames or now - self.last_event_at < self.cooldown_seconds:
            return False

        self.reference[valid > 0] = gray[valid > 0]
        self.candidate_frames = 0
        self.last_event_at = now
        return True
