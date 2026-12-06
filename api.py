"""FastAPI bridge for the React Vision dashboard."""
from __future__ import annotations

import asyncio
import json
import os
import queue
import re
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from database import FaceDatabase
from logger import utc_now
from main import new_session_id, run_capture

load_dotenv()


def _origins() -> list[str]:
    raw = os.getenv("FRONTEND_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    return [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]


def _websocket_origin_allowed(websocket: WebSocket) -> bool:
    origin = websocket.headers.get("origin")
    if not origin:
        return True  # Non-browser clients do not send Origin.
    allowed = _origins()
    return "*" in allowed or origin.rstrip("/") in allowed


app = FastAPI(title="Visual Memory Capture API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)

SESSION_ID_PATTERN = re.compile(r"^SESS_[A-Za-z0-9_-]{1,80}$")
SNAPSHOT_ID_PATTERN = re.compile(r"^EVT_[0-9]{3,}(?:_[0-9]{4,})?$")


@dataclass
class SessionState:
    session_id: str
    started_at: str
    status: str = "starting"
    ended_at: str | None = None
    duration_seconds: float | None = None
    summary: str | None = None
    audio_recording: str | None = None
    final_path: Path | None = None
    error: str | None = None
    stop_event: threading.Event = field(default_factory=threading.Event)
    registration_requests: queue.Queue = field(default_factory=queue.Queue)
    events: list[dict[str, Any]] = field(default_factory=list)
    event_lock: threading.Lock = field(default_factory=threading.Lock)
    subscribers: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = field(default_factory=list)
    frame_queue: queue.Queue = field(default_factory=lambda: queue.Queue(maxsize=2))
    audio_queue: queue.Queue = field(default_factory=lambda: queue.Queue(maxsize=2048))
    ready_event: threading.Event = field(default_factory=threading.Event)
    media_attached_event: threading.Event = field(default_factory=threading.Event)
    media_attached: bool = False
    dropped_audio_blocks: int = 0
    thread: threading.Thread | None = None


class SessionManager:
    def __init__(self) -> None:
        self._states: dict[str, SessionState] = {}
        self._guard = threading.RLock()

    def start(self) -> SessionState:
        with self._guard:
            active = next((state for state in self._states.values()
                           if state.status in {"starting", "running", "stopping"}), None)
            if active:
                raise HTTPException(409, f"Capture session {active.session_id} is already {active.status}.")

            state = SessionState(session_id=new_session_id(), started_at=utc_now())
            self._states[state.session_id] = state

            def on_event(event: dict) -> None:
                with state.event_lock:
                    event_id = event.get("event_id")
                    existing_index = next(
                        (index for index, item in enumerate(state.events)
                         if item.get("event_id") == event_id),
                        None,
                    )
                    if existing_index is None:
                        state.events.append(event)
                    else:
                        state.events[existing_index] = event
                    subscribers = list(state.subscribers)
                for loop, subscriber in subscribers:
                    try:
                        loop.call_soon_threadsafe(self._put_latest, subscriber, event)
                    except RuntimeError:
                        pass

            def on_status(status: str) -> None:
                state.status = status
                if status == "running":
                    state.started_at = utc_now()
                    state.ready_event.set()
                if status in {"running", "stopping", "stopped", "failed"}:
                    self._notify_status(state)

            def run() -> None:
                try:
                    state.final_path = run_capture(
                        session_id=state.session_id,
                        stop_event=state.stop_event,
                        on_event=on_event,
                        on_status=on_status,
                        registration_requests=state.registration_requests,
                        show_window=False,
                        frame_queue=state.frame_queue,
                        audio_queue=state.audio_queue,
                        audio_sample_rate=16_000,
                    )
                    state.status = "stopped"
                    if state.final_path and state.final_path.is_file():
                        try:
                            final = json.loads(state.final_path.read_text(encoding="utf-8"))
                            state.summary = final.get("session_summary")
                            state.audio_recording = final.get("audio_recording")
                            state.started_at = final.get("start_time", state.started_at)
                            state.ended_at = final.get("end_time", state.ended_at)
                            state.duration_seconds = final.get("duration_seconds")
                        except (OSError, json.JSONDecodeError):
                            pass
                except Exception as exc:
                    state.error = str(exc)
                    state.status = "failed"
                    print(f"Capture session {state.session_id} failed: {exc}")
                finally:
                    state.ready_event.set()
                    if state.ended_at is None:
                        state.ended_at = utc_now()
                    self._notify_status(state)

            state.thread = threading.Thread(target=run, name=f"capture-{state.session_id}", daemon=True)
            state.thread.start()

            def expire_unattached_session() -> None:
                if state.media_attached_event.wait(60.0):
                    return
                if state.status in {"starting", "running"}:
                    state.error = "No browser media stream connected within 60 seconds."
                    state.status = "stopping"
                    state.stop_event.set()
                    self._notify_status(state)

            threading.Thread(
                target=expire_unattached_session,
                name=f"media-watchdog-{state.session_id}",
                daemon=True,
            ).start()
            return state

    @staticmethod
    def _put_latest(subscriber: asyncio.Queue, message: dict) -> None:
        if subscriber.full():
            try:
                subscriber.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            subscriber.put_nowait(message)
        except asyncio.QueueFull:
            pass

    def _notify_status(self, state: SessionState) -> None:
        message = {
            "session_id": state.session_id,
            "status": state.status,
            "started_at": state.started_at,
            "ended_at": state.ended_at,
            "duration_seconds": state.duration_seconds,
            "summary": state.summary,
            "session_summary": state.summary,
            "final_summary": state.summary,
            "audio_recording": state.audio_recording,
            "event_count": len(state.events),
            "dropped_audio_blocks": state.dropped_audio_blocks,
            "error": state.error,
        }
        with state.event_lock:
            subscribers = list(state.subscribers)
        for loop, subscriber in subscribers:
            try:
                loop.call_soon_threadsafe(self._put_latest, subscriber, message)
            except RuntimeError:
                pass

    def get(self, session_id: str) -> SessionState:
        if not SESSION_ID_PATTERN.fullmatch(session_id):
            raise HTTPException(400, "Invalid session ID.")
        with self._guard:
            state = self._states.get(session_id)
            if state:
                return state
            state = self._load_from_disk(session_id)
            if state is None:
                raise HTTPException(404, "Session not found.")
            self._states[session_id] = state
            return state

    @staticmethod
    def _load_from_disk(session_id: str) -> SessionState | None:
        final_path = Path("logs") / f"{session_id}_final.json"
        temp_path = Path("logs") / f"{session_id}_temp.jsonl"
        state = None
        if final_path.is_file():
            try:
                final = json.loads(final_path.read_text(encoding="utf-8"))
                state = SessionState(session_id=session_id, started_at=final.get("start_time", ""),
                                     status="stopped", ended_at=final.get("end_time"),
                                     duration_seconds=final.get("duration_seconds"),
                                     summary=final.get("session_summary"),
                                     audio_recording=final.get("audio_recording"), final_path=final_path,
                                     events=final.get("events", []))
            except (OSError, json.JSONDecodeError):
                pass
        elif temp_path.is_file():
            try:
                events = []
                for line in temp_path.read_text(encoding="utf-8").splitlines():
                    try:
                        events.append(json.loads(line))
                    except json.JSONDecodeError:
                        continue
                state = SessionState(session_id=session_id, started_at="", status="stopped", events=events)
            except OSError:
                pass
        return state

    @staticmethod
    def public(state: SessionState) -> dict[str, Any]:
        registered: dict[str, dict] = {}
        strangers: dict[str, dict] = {}
        with state.event_lock:
            events = list(state.events)
        for event in events:
            for person in event.get("registered_faces", []):
                if isinstance(person, dict) and person.get("face_id"):
                    registered[person["face_id"]] = person
            for person in event.get("strangers", []):
                if isinstance(person, dict) and person.get("temp_face_id"):
                    strangers[person["temp_face_id"]] = person
        return {
            "session_id": state.session_id,
            "status": state.status,
            "started_at": state.started_at,
            "ended_at": state.ended_at,
            "duration_seconds": state.duration_seconds,
            "event_count": len(events),
            "dropped_audio_blocks": state.dropped_audio_blocks,
            "summary": state.summary,
            "final_summary": state.summary,
            "session_summary": state.summary,
            "audio_recording": state.audio_recording,
            "registered_people": list(registered.values()),
            "strangers": list(strangers.values()),
            "error": state.error,
        }

    def events_after(self, state: SessionState, after: str | None) -> list[dict]:
        with state.event_lock:
            events = list(state.events)
        # A live capture has one session-wide EVT_001 record that is updated in
        # place. Return its latest version even when the client already saw EVT_001.
        if len(events) == 1 and events[0].get("event_id") == "EVT_001":
            return events
        if not after:
            return events
        for index, event in enumerate(events):
            if event.get("event_id") == after:
                return events[index + 1:]
        return events

    @staticmethod
    def subscribe(state: SessionState) -> tuple[asyncio.AbstractEventLoop, asyncio.Queue]:
        subscriber = (asyncio.get_running_loop(), asyncio.Queue(maxsize=100))
        with state.event_lock:
            state.subscribers.append(subscriber)
        return subscriber

    @staticmethod
    def unsubscribe(state: SessionState, subscriber: tuple[asyncio.AbstractEventLoop, asyncio.Queue]) -> None:
        with state.event_lock:
            if subscriber in state.subscribers:
                state.subscribers.remove(subscriber)

    def register(self, payload: "RegisterFaceRequest") -> dict:
        state = next((item for item in self._states.values()
                      if item.status == "running"), None)
        if state is None:
            raise HTTPException(409, "No active capture session. Start capture before registering a face.")
        request = {
            "temp_face_id": payload.temp_face_id.strip(),
            "name": payload.name.strip(),
            "relationship": payload.relationship.strip(),
            "deadline": time.monotonic() + 12.0,
            "done": threading.Event(),
        }
        state.registration_requests.put(request)
        if not request["done"].wait(timeout=14.0):
            raise HTTPException(504, "Timed out while waiting for the selected face to be visible.")
        if request.get("error"):
            raise HTTPException(404, request["error"])
        saved = request.get("result")
        if not saved:
            raise HTTPException(500, "Face registration did not complete.")
        return saved


manager = SessionManager()


@app.on_event("shutdown")
async def stop_capture_on_api_shutdown() -> None:
    with manager._guard:
        active = [state for state in manager._states.values()
                  if state.status in {"starting", "running", "stopping"}]
    for state in active:
        state.stop_event.set()
        state.status = "stopping"
    for state in active:
        if state.thread is not None and state.thread.is_alive():
            await asyncio.to_thread(state.thread.join, 45.0)


class RegisterFaceRequest(BaseModel):
    temp_face_id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=120)
    relationship: str = Field(min_length=1, max_length=120)


@app.get("/api/health")
def health() -> dict:
    gpu: dict[str, Any] = {}
    try:
        import torch
        gpu["pytorch_cuda_available"] = bool(torch.cuda.is_available())
        if torch.cuda.is_available():
            gpu["pytorch_device"] = torch.cuda.get_device_name(0)
    except Exception as exc:
        gpu["pytorch_error"] = str(exc)
    try:
        import onnxruntime as ort
        gpu["onnxruntime_providers"] = ort.get_available_providers()
    except Exception as exc:
        gpu["onnxruntime_error"] = str(exc)
    try:
        import ctranslate2
        gpu["faster_whisper_cuda_devices"] = ctranslate2.get_cuda_device_count()
    except Exception as exc:
        gpu["faster_whisper_cuda_error"] = str(exc)
    return {"status": "ok", "gpu": gpu}


@app.post("/api/sessions")
def start_session() -> dict:
    state = manager.start()
    return manager.public(state)


@app.get("/api/sessions")
def list_sessions() -> dict:
    with manager._guard:
        states = list(manager._states.values())
    return {"sessions": [manager.public(state) for state in states]}


@app.get("/api/sessions/{session_id}")
def get_session(session_id: str) -> dict:
    return manager.public(manager.get(session_id))


@app.delete("/api/sessions/{session_id}")
async def stop_session(session_id: str) -> dict:
    state = manager.get(session_id)
    if state.status in {"starting", "running"}:
        state.status = "stopping"
        state.stop_event.set()
    if state.thread is not None and state.thread.is_alive():
        # Return promptly; the frontend polls while the WAV is being transcribed.
        await asyncio.to_thread(state.thread.join, 5.0)
    if state.thread is not None and state.thread.is_alive():
        state.status = "stopping"
    return manager.public(state)


@app.get("/api/sessions/{session_id}/events")
def get_events(session_id: str, after: str | None = None) -> dict:
    state = manager.get(session_id)
    return {"events": manager.events_after(state, after)}


@app.websocket("/api/sessions/{session_id}/events")
async def stream_events(websocket: WebSocket, session_id: str, after: str | None = None) -> None:
    if not _websocket_origin_allowed(websocket):
        await websocket.close(code=4403, reason="Frontend origin is not allowed.")
        return
    try:
        state = manager.get(session_id)
    except HTTPException as exc:
        await websocket.close(code=4404, reason=str(exc.detail))
        return

    await websocket.accept()
    subscriber = manager.subscribe(state)
    try:
        for event in manager.events_after(state, after):
            await websocket.send_json(event)
        if state.status in {"stopped", "failed"}:
            await websocket.send_json(manager.public(state))
            return
        while True:
            try:
                message = await asyncio.wait_for(subscriber[1].get(), timeout=20.0)
            except asyncio.TimeoutError:
                await websocket.send_json({"type": "heartbeat"})
                continue
            await websocket.send_json(message)
            if message.get("status") in {"stopped", "failed"}:
                break
    except WebSocketDisconnect:
        pass
    finally:
        manager.unsubscribe(state, subscriber)


@app.websocket("/api/sessions/{session_id}/media")
async def stream_browser_media(websocket: WebSocket, session_id: str) -> None:
    """Receive JPEG frames and 16 kHz PCM audio from the user's browser."""
    if not _websocket_origin_allowed(websocket):
        await websocket.close(code=4403, reason="Frontend origin is not allowed.")
        return
    try:
        state = manager.get(session_id)
    except HTTPException as exc:
        await websocket.close(code=4404, reason=str(exc.detail))
        return

    await websocket.accept()
    attached = False
    try:
        with state.event_lock:
            already_attached = state.media_attached
            accepting_media = state.status in {"starting", "running"}
            if not already_attached and accepting_media:
                state.media_attached = True
                state.media_attached_event.set()
                attached = True
        if already_attached:
            await websocket.close(code=4409, reason="A media stream is already connected.")
            return
        if not accepting_media:
            await websocket.close(code=4409, reason="Session is not accepting media.")
            return

        start_message = await websocket.receive_json()
        if (
            not isinstance(start_message, dict)
            or start_message.get("type") != "start"
            or start_message.get("audio_sample_rate") != 16_000
            or start_message.get("audio_format") != "pcm_s16le"
        ):
            await websocket.send_json({
                "type": "error",
                "message": "Media stream must start with 16 kHz mono pcm_s16le audio.",
            })
            await websocket.close(code=4400, reason="Unsupported media format.")
            return

        ready = await asyncio.to_thread(state.ready_event.wait, 180.0)
        if not ready or state.status != "running":
            await websocket.send_json({
                "type": "error",
                "message": state.error or "The GPU backend did not become ready in time.",
            })
            await websocket.close(code=1011, reason="Capture backend failed to start.")
            return

        await websocket.send_json({"type": "ready", "session_id": session_id})
        while not state.stop_event.is_set():
            message = await websocket.receive_json()
            if not isinstance(message, dict):
                continue
            media_type = message.get("type")
            if media_type == "end":
                break
            if media_type not in {"video", "audio"}:
                continue

            payload = await websocket.receive_bytes()
            if media_type == "video":
                if not payload or len(payload) > 4_000_000:
                    continue
                try:
                    state.frame_queue.put_nowait(payload)
                except queue.Full:
                    try:
                        state.frame_queue.get_nowait()
                    except queue.Empty:
                        pass
                    try:
                        state.frame_queue.put_nowait(payload)
                    except queue.Full:
                        pass
            else:
                if not payload or len(payload) > 128_000 or len(payload) % 2:
                    continue
                block = np.frombuffer(payload, dtype="<i2").astype(np.float32) / 32768.0
                try:
                    state.audio_queue.put_nowait(block)
                except queue.Full:
                    state.dropped_audio_blocks += 1
    except WebSocketDisconnect:
        pass
    except (ValueError, RuntimeError) as exc:
        print(f"Browser media stream for {session_id} ended with an error: {exc}")
    finally:
        if attached:
            with state.event_lock:
                state.media_attached = False
            if state.status in {"starting", "running"}:
                state.status = "stopping"
                state.stop_event.set()
                manager._notify_status(state)


@app.get("/api/sessions/{session_id}/snapshots/{snapshot_id}")
def get_snapshot(session_id: str, snapshot_id: str) -> FileResponse:
    manager.get(session_id)
    if not SNAPSHOT_ID_PATTERN.fullmatch(snapshot_id):
        raise HTTPException(400, "Invalid snapshot ID.")
    snapshots_root = Path("snapshots").resolve()
    snapshot_path = (snapshots_root / session_id / f"{snapshot_id}.jpg").resolve()
    if snapshots_root not in snapshot_path.parents or not snapshot_path.is_file():
        raise HTTPException(404, "Snapshot not found.")
    return FileResponse(snapshot_path, media_type="image/jpeg", filename=f"{snapshot_id}.jpg",
                        headers={"Cache-Control": "no-store, max-age=0"})


@app.get("/api/sessions/{session_id}/audio")
def get_session_audio(session_id: str) -> FileResponse:
    state = manager.get(session_id)
    if state.status not in {"stopped", "failed"}:
        raise HTTPException(409, "Session audio is available after capture stops.")
    if not state.audio_recording:
        raise HTTPException(404, "Session audio recording not found.")
    audio_root = Path("audio").resolve()
    audio_path = (audio_root / f"{session_id}.wav").resolve()
    if audio_root not in audio_path.parents or not audio_path.is_file():
        raise HTTPException(404, "Session audio recording not found.")
    return FileResponse(audio_path, media_type="audio/wav", filename=f"{session_id}.wav")


@app.get("/api/sessions/{session_id}/export")
def export_session(session_id: str) -> FileResponse:
    state = manager.get(session_id)
    if state.status not in {"stopped", "failed"}:
        raise HTTPException(409, "Session data is available after capture stops.")
    logs_root = Path("logs").resolve()
    final_path = (logs_root / f"{session_id}_final.json").resolve()
    if logs_root not in final_path.parents or not final_path.is_file():
        raise HTTPException(404, "Final session data not found.")
    return FileResponse(final_path, media_type="application/json", filename=f"{session_id}_final.json")


@app.post("/api/faces/register")
async def register_face(payload: RegisterFaceRequest) -> dict:
    if not payload.temp_face_id.strip() or not payload.name.strip() or not payload.relationship.strip():
        raise HTTPException(422, "Stranger ID, name, and relationship are required.")
    saved = await asyncio.to_thread(manager.register, payload)
    return {
        "status": "registered",
        "message": f"Registered {saved['name']} ({saved['relationship']}) as {saved['face_id']}.",
        "face_id": saved["face_id"],
        "temp_face_id": payload.temp_face_id,
        "name": saved["name"],
        "relationship": saved["relationship"],
    }


@app.get("/api/faces")
def list_faces() -> dict:
    database = FaceDatabase(os.getenv("FACE_DB", "faces.sqlite3"))
    faces = database.all_faces()
    return {"faces": [{key: face[key] for key in ("face_id", "name", "relationship")} for face in faces]}
