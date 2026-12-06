"""Real-time webcam face tracking with background audio transcription."""
from __future__ import annotations

import json
import os
import queue
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Callable

import cv2
import numpy as np
from dotenv import load_dotenv

from database import FaceDatabase
from logger import SessionLogger, utc_now
from insightface_component.encoder import InsightFaceEncoder
from voice.audio_worker import AudioWorker
from yolo_component.tracker import YoloFaceDetector, YoloPersonTracker

TRACK_GAP_FRAMES = 30


def env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


def new_session_id() -> str:
    """Return a timestamp session ID that cannot overwrite a prior session."""
    base = "SESS_" + datetime.now().strftime("%Y%m%d_%H%M%S")
    candidate = base
    suffix = 1
    while (Path("logs") / f"{candidate}_temp.jsonl").exists() or (Path("snapshots") / candidate).exists():
        candidate = f"{base}_{suffix:02d}"
        suffix += 1
    return candidate


def main() -> None:
    run_capture(show_window=True)


def run_capture(*, session_id: str | None = None, stop_event: threading.Event | None = None,
                on_event: Callable[[dict], None] | None = None,
                on_status: Callable[[str], None] | None = None,
                registration_requests: queue.Queue | None = None,
                show_window: bool = True,
                frame_queue: queue.Queue[bytes | np.ndarray | None] | None = None,
                audio_queue: queue.Queue[np.ndarray | None] | None = None,
                audio_sample_rate: int = 16_000) -> Path:
    """Run one capture session; API callers supply stop and callback hooks."""
    load_dotenv()
    session_id = session_id or new_session_id()
    stop_event = stop_event or threading.Event()
    start_time = utc_now()
    snapshot_dir = Path("snapshots") / session_id
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    logger = SessionLogger(session_id, start_time)
    database = FaceDatabase(os.getenv("FACE_DB", "faces.sqlite3"))
    threshold = env_float("FACE_MATCH_THRESHOLD", 0.50)
    camera_index = int(os.getenv("CAMERA_INDEX", "0"))
    audio_events: queue.Queue[str] = queue.Queue()
    audio_recording = Path("audio") / f"{session_id}.wav"
    audio_worker: AudioWorker | None = None
    cap: cv2.VideoCapture | None = None
    frame_number = 0
    entry_events = 0
    track_state: dict[int, dict] = {}
    stranger_ids: dict[int, str] = {}
    session_registered_faces: dict[str, dict] = {}
    session_strangers: dict[str, dict] = {}
    transcript_parts: list[str] = []
    next_stranger_number = 1
    next_fallback_track_id = -1
    last_frame: np.ndarray | None = None
    pending_registrations: list[dict] = []
    last_snapshot_frame = -1

    def set_status(status: str) -> None:
        if on_status is not None:
            try:
                on_status(status)
            except Exception as exc:
                print(f"Session status callback failed: {exc}")

    def log_event(frame: np.ndarray | None, *, registered_faces: list[dict], strangers: list[dict],
                  transcript: str | None, take_snapshot: bool = False,
                  remove_stranger_ids: list[str] | None = None) -> None:
        nonlocal last_snapshot_frame

        for temp_face_id in remove_stranger_ids or []:
            session_strangers.pop(temp_face_id, None)
        for face in registered_faces:
            face_id = str(face.get("face_id", "")).strip()
            if face_id:
                session_registered_faces[face_id] = face
        for stranger in strangers:
            temp_face_id = str(stranger.get("temp_face_id", "")).strip()
            if temp_face_id:
                session_strangers[temp_face_id] = stranger
        if transcript and transcript.strip():
            transcript_parts.append(transcript.strip())

        capture_now = take_snapshot and frame is not None and frame_number != last_snapshot_frame

        def snapshot_factory(snapshot_id: str) -> str:
            if frame is None:
                raise RuntimeError("Cannot capture a snapshot before the first video frame.")
            destination = snapshot_dir / f"{snapshot_id}.jpg"
            if not cv2.imwrite(str(destination), frame):
                raise OSError(f"Could not write snapshot {destination}")
            return destination.as_posix()

        all_registered_faces = list(session_registered_faces.values())
        all_strangers = list(session_strangers.values())
        full_transcript = " ".join(transcript_parts) or None
        event_summary = describe(all_registered_faces, all_strangers, full_transcript)
        event = logger.update_event(
            timestamp=start_time,
            snapshot_factory=snapshot_factory if capture_now else None,
            registered_faces=all_registered_faces,
            strangers=all_strangers,
            audio_transcript=full_transcript,
            event_summary=event_summary,
        )
        if capture_now:
            last_snapshot_frame = frame_number
        if on_event is not None:
            try:
                on_event(event)
            except Exception as exc:
                print(f"Session event callback failed: {exc}")

    def current_people(visible: dict[int, dict]) -> tuple[list[dict], list[dict]]:
        registered: list[dict] = []
        strangers: list[dict] = []
        for track_id, item in visible.items():
            identity = item["identity"]
            if "face_id" in identity:
                registered.append({
                    "face_id": identity["face_id"],
                    "name": identity["name"],
                    "relationship": identity["relationship"],
                    "confidence": round(float(identity["similarity"]), 4),
                    "bounding_box": item["bbox"],
                })
            else:
                strangers.append({
                    "temp_face_id": item["temp_face_id"],
                    "bounding_box": item["bbox"],
                })
        return registered, strangers

    def describe(registered: list[dict], strangers: list[dict], transcript: str | None = None) -> str:
        present = [
            f"{person['name']} ({person['relationship']})" if person["relationship"] else person["name"]
            for person in registered
        ]
        present.extend(person["temp_face_id"] for person in strangers)
        who = ", ".join(present) if present else "no identifiable faces"
        speech = f' Speech captured: "{transcript}"' if transcript else ""
        return f"Present: {who}.{speech}"

    def drain_audio(visible: dict[int, dict], frame: np.ndarray) -> None:
        while True:
            try:
                transcript = audio_events.get_nowait()
            except queue.Empty:
                break
            registered, strangers = current_people(visible)
            log_event(frame, registered_faces=registered, strangers=strangers,
                      transcript=transcript)

    def process_registration_requests(visible: dict[int, dict], frame: np.ndarray) -> None:
        if registration_requests is not None:
            while True:
                try:
                    pending_registrations.append(registration_requests.get_nowait())
                except queue.Empty:
                    break
        now = time.monotonic()
        for request in list(pending_registrations):
            if now >= request["deadline"]:
                request["error"] = "That stranger is no longer visible. Select a currently visible stranger and try again."
                request["done"].set()
                pending_registrations.remove(request)
                continue
            candidate = next((item for item in visible.values()
                              if item.get("temp_face_id") == request["temp_face_id"]
                              and "face_id" not in item["identity"]), None)
            if candidate is None:
                continue
            try:
                previous_temp_face_id = candidate.get("temp_face_id")
                saved = database.register(request["name"], request["relationship"], candidate["embedding"])
                candidate["identity"] = saved | {"similarity": 1.0}
                candidate["temp_face_id"] = None
                registered = [{
                    "face_id": saved["face_id"], "name": saved["name"],
                    "relationship": saved["relationship"], "confidence": 1.0,
                    "bounding_box": candidate["bbox"],
                }]
                log_event(frame, registered_faces=registered, strangers=[], transcript=None,
                          remove_stranger_ids=[previous_temp_face_id] if previous_temp_face_id else None)
                request["result"] = saved
                print(f"Registered {saved['face_id']}: {saved['name']}")
            except Exception as exc:
                request["error"] = str(exc)
            finally:
                request["done"].set()
                pending_registrations.remove(request)

    try:
        # Stage one tracks people; stage two searches each original-resolution
        # person crop for a face before InsightFace computes its embedding.
        detector = YoloPersonTracker()
        face_detector = YoloFaceDetector()
        face_encoder = InsightFaceEncoder()

        if frame_queue is None or audio_queue is not None:
            audio_worker = AudioWorker(
                audio_events.put,
                record_path=audio_recording,
            )
            try:
                audio_worker.prepare(
                    external_input_rate=audio_sample_rate if audio_queue is not None else None
                )
            except Exception as exc:
                print(f"Audio unavailable; continuing video capture: {exc}")
                audio_worker = None

        if frame_queue is None:
            cap = cv2.VideoCapture(camera_index)
            if not cap.isOpened():
                raise RuntimeError(f"Could not open webcam index {camera_index}")

        if audio_worker is not None:
            try:
                if audio_queue is not None:
                    audio_worker.start_external(audio_queue, input_rate=audio_sample_rate)
                else:
                    audio_worker.start()
            except Exception as exc:
                print(f"Audio unavailable; continuing video capture: {exc}")
                audio_worker = None

        # Start the session clock once the camera and microphone are ready.
        start_time = utc_now()
        logger.start_time = start_time
        log_event(None, registered_faces=[], strangers=[], transcript=None)

        if show_window:
            print(f"Session {session_id}. Press r to register the selected stranger; q to stop.")
        else:
            if frame_queue is not None:
                print(f"Session {session_id} is receiving browser media through the API.")
            else:
                print(f"Session {session_id} is running in API mode; control it from the frontend.")
        print("Voice transcripts are logged. Face registration is available from the keyboard or API.")
        set_status("running" if not stop_event.is_set() else "stopping")
        while not stop_event.is_set():
            if frame_queue is None:
                ok, frame = cap.read()
                if not ok:
                    print("Webcam frame unavailable; stopping.")
                    break
            else:
                try:
                    encoded_frame = frame_queue.get(timeout=0.2)
                except queue.Empty:
                    continue
                if encoded_frame is None:
                    break
                if isinstance(encoded_frame, np.ndarray):
                    frame = encoded_frame
                else:
                    frame = cv2.imdecode(
                        np.frombuffer(encoded_frame, dtype=np.uint8), cv2.IMREAD_COLOR
                    )
                if frame is None:
                    continue
            last_frame = frame.copy()
            frame_number += 1
            result = detector.track(frame)
            visible: dict[int, dict] = {}
            boxes = result.boxes
            used_track_ids: set[int] = set()
            person_regions: list[tuple[list[int], int, np.ndarray]] = []

            if boxes is not None:
                for box in boxes:
                    px1, py1, px2, py2 = map(int, box.xyxy[0].tolist())
                    px1, py1 = max(0, px1), max(0, py1)
                    px2, py2 = min(frame.shape[1], px2), min(frame.shape[0], py2)
                    person_bbox = [px1, py1, px2, py2]
                    person_crop = frame[py1:py2, px1:px2]
                    if person_crop.size == 0:
                        continue

                    raw_id = box.id
                    if raw_id is not None:
                        track_id = int(raw_id.item())
                    else:
                        # Match occasional untracked boxes against the previous person box.
                        possible = [
                            (other_id, _iou(person_bbox, state["track_bbox"]))
                            for other_id, state in track_state.items()
                            if frame_number - state["last_seen"] <= TRACK_GAP_FRAMES
                            and other_id not in used_track_ids
                        ]
                        best_id, overlap = max(possible, key=lambda pair: pair[1], default=(None, 0.0))
                        if best_id is not None and overlap >= 0.30:
                            track_id = best_id
                        else:
                            track_id = next_fallback_track_id
                            next_fallback_track_id -= 1

                    person_regions.append((person_bbox, track_id, person_crop))
                    used_track_ids.add(track_id)

            # Batch face inference per frame. The crop retains its source pixels;
            # upscaling can help a detector use those pixels but cannot add detail.
            local_face_boxes = face_detector.detect_largest_faces(
                [region[2] for region in person_regions]
            )
            for (person_bbox, track_id, _person_crop), local_face in zip(person_regions, local_face_boxes):
                if local_face is None:
                    continue
                px1, py1, _px2, _py2 = person_bbox
                fx1, fy1, fx2, fy2 = local_face
                x1 = max(0, px1 + int(fx1))
                y1 = max(0, py1 + int(fy1))
                x2 = min(frame.shape[1], px1 + int(fx2))
                y2 = min(frame.shape[0], py1 + int(fy2))
                if x2 <= x1 or y2 <= y1:
                    continue

                # Add a small margin for InsightFace alignment. Keep the event box
                # aligned with the face detector's unpadded coordinates.
                margin_x = max(2, int((x2 - x1) * 0.20))
                margin_y = max(2, int((y2 - y1) * 0.20))
                ex1, ey1 = max(0, x1 - margin_x), max(0, y1 - margin_y)
                ex2 = min(frame.shape[1], x2 + margin_x)
                ey2 = min(frame.shape[0], y2 + margin_y)
                embedding = face_encoder.encode_largest_face(frame[ey1:ey2, ex1:ex2])
                if embedding is None:
                    continue

                match = database.match(embedding, threshold)
                if match:
                    identity = match
                    color = (50, 210, 80)
                    label = f"{match['face_id']} {match['name']} ({match['relationship']})"
                else:
                    if track_id not in stranger_ids:
                        stranger_ids[track_id] = f"STRANGER_{next_stranger_number:02d}"
                        next_stranger_number += 1
                    identity = {"label": "stranger", "similarity": 0.0}
                    color = (0, 0, 255)
                    label = stranger_ids[track_id]

                face_bbox = [x1, y1, x2, y2]
                visible[track_id] = {
                    "identity": identity,
                    "temp_face_id": stranger_ids.get(track_id),
                    "embedding": embedding,
                    "bbox": face_bbox,
                    "track_bbox": person_bbox,
                }
                cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
                cv2.putText(frame, label, (x1, max(20, y1 - 8)),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.55, color, 2)

            process_registration_requests(visible, frame)

            new_session_person = False
            for track_id, item in visible.items():
                previous = track_state.get(track_id)
                newly_entered = previous is None or frame_number - previous["last_seen"] > TRACK_GAP_FRAMES
                track_state[track_id] = {
                    "last_seen": frame_number,
                    "bbox": item["bbox"],
                    "track_bbox": item["track_bbox"],
                }
                if newly_entered:
                    entry_events += 1
                    identity = item["identity"]
                    if "face_id" in identity:
                        person = {
                            "face_id": identity["face_id"], "name": identity["name"],
                            "relationship": identity["relationship"],
                            "confidence": round(float(identity["similarity"]), 4),
                            "bounding_box": item["bbox"],
                        }
                        registered = [person]
                        strangers = []
                        if person["face_id"] not in session_registered_faces:
                            new_session_person = True
                    else:
                        registered = []
                        stranger = {"temp_face_id": item["temp_face_id"], "bounding_box": item["bbox"]}
                        strangers = [stranger]
                        if stranger["temp_face_id"] not in session_strangers:
                            new_session_person = True

            if new_session_person:
                registered, strangers = current_people(visible)
                # Save one full-frame snapshot only when a face identity is first
                # observed during this session. Audio and room changes do not snapshot.
                log_event(frame, registered_faces=registered, strangers=strangers,
                          transcript=None, take_snapshot=True)

            drain_audio(visible, frame)
            if show_window:
                cv2.imshow("Visual Memory Capture", frame)
                key = cv2.waitKey(1) & 0xFF
            else:
                key = 255
            if key == ord("r"):
                strangers_now = [(tid, item) for tid, item in visible.items()
                                 if "face_id" not in item["identity"]]
                if not strangers_now:
                    print("No visible stranger face to register.")
                    continue
                track_id, candidate = strangers_now[-1]
                cv2.destroyWindow("Visual Memory Capture")
                name = input("Name: ").strip()
                relationship = input("Relationship: ").strip()
                if name and relationship:
                    previous_temp_face_id = candidate.get("temp_face_id")
                    saved = database.register(name, relationship, candidate["embedding"])
                    stranger_ids.pop(track_id, None)
                    registered = [{
                        "face_id": saved["face_id"], "name": saved["name"],
                        "relationship": saved["relationship"], "confidence": 1.0,
                        "bounding_box": candidate["bbox"],
                    }]
                    log_event(frame, registered_faces=registered, strangers=[], transcript=None,
                              remove_stranger_ids=[previous_temp_face_id] if previous_temp_face_id else None)
                    print(f"Registered {saved['face_id']}: {saved['name']}")
                else:
                    print("Registration cancelled; both fields are required.")
            elif key == ord("q"):
                break
    except KeyboardInterrupt:
        print("Interrupted; stopping capture.")
    finally:
        set_status("stopping")
        capture_end_time = utc_now()
        if cap is not None:
            cap.release()
        if show_window:
            cv2.destroyAllWindows()
        if audio_worker is not None:
            audio_worker.stop()
        if last_frame is not None:
            # Flush any final transcript emitted while the audio worker was stopping.
            drain_audio({}, last_frame)
        for request in pending_registrations:
            request["error"] = "Capture session stopped before registration completed."
            request["done"].set()
        if registration_requests is not None:
            while True:
                try:
                    request = registration_requests.get_nowait()
                except queue.Empty:
                    break
                request["error"] = "Capture session stopped before registration completed."
                request["done"].set()
        try:
            recording_path = (
                audio_recording.as_posix()
                if audio_worker is not None and audio_worker.recording_available
                else None
            )
            final_path = logger.finalize(
                capture_end_time,
                audio_recording=recording_path,
            )
            print(f"Session log saved to {final_path}")
            if on_event is not None:
                try:
                    final_data = json.loads(final_path.read_text(encoding="utf-8"))
                    final_events = final_data.get("events", [])
                    if final_events:
                        on_event(final_events[0])
                except Exception as exc:
                    print(f"Could not publish final session event: {exc}")
        except Exception as exc:
            print(f"Could not finalize session log: {exc}")
        print(f"Captured {frame_number} frames and {entry_events} person-entry events.")
        print("Face embeddings and snapshots are sensitive biometric data; obtain consent and protect them.")
    return logger.final_path


def _iou(a: list[int], b: list[int]) -> float:
    left, top = max(a[0], b[0]), max(a[1], b[1])
    right, bottom = min(a[2], b[2]), min(a[3], b[3])
    intersection = max(0, right - left) * max(0, bottom - top)
    area_a = max(0, a[2] - a[0]) * max(0, a[3] - a[1])
    area_b = max(0, b[2] - b[0]) * max(0, b[3] - b[1])
    union = area_a + area_b - intersection
    return intersection / union if union else 0.0


if __name__ == "__main__":
    main()
