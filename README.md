# Multimodal Visual Memory Capture

The browser captures the user's PC webcam and microphone and streams JPEG frames plus 16 kHz audio to the Python API over WebSockets. The Python backend runs YOLO/ByteTrack, InsightFace `buffalo_l`, and Faster-Whisper; it streams one session-wide event record with updated face data and snapshots to the React frontend. The API and inference backend can run on a cloud GPU, while the camera and microphone stay on the user's PC.

## Requirements

- Python 3.10 or newer.
- A trained YOLO26 face detection weights file, normally `face26n.pt`; pretrained `yolo26n.pt` person weights download on first run.
- For the React app, the browser needs webcam/microphone permission and HTTPS outside localhost. The standalone `python main.py` mode uses local OpenCV/PortAudio devices.
- Faster-Whisper uses downloaded pretrained weights by default; a custom CTranslate2 model folder can be configured.
- Optional Gemini API key for an AI-written final session summary. Without the key or if Gemini is unavailable, the app writes a local summary instead.

## Setup

Run `.\setup.ps1` in PowerShell to create `.venv` and install dependencies. Copy `.env.example` to `.env`, put your trained `face26n.pt` in the project root (or set `YOLO_FACE_WEIGHTS`), and optionally add `GEMINI_API_KEY`. For standalone OpenCV capture, run `python main.py`. To use the browser camera with the Python backend, `npm run dev` from `frontent/` starts both servers.

The React app in `frontent/` uses `POST /api/sessions`, `GET/DELETE /api/sessions/{session_id}`, the events HTTP/WebSocket endpoint, the browser media WebSocket at `/api/sessions/{session_id}/media`, snapshot/audio/export routes, and `POST /api/faces/register`. For local development, CORS allows `http://localhost:3000` and `http://127.0.0.1:3000`; set `FRONTEND_ORIGINS` to the deployed frontend origin in the cloud. Browser camera and microphone permission is requested by the frontend; the cloud server does not need physical camera or microphone devices.

Start the connected frontend and backend from the frontend directory:

```powershell
# From the repository root; run once to prepare Python dependencies.
.\setup.ps1

# Create the root .env once; preserve an existing file and its keys.
if (-not (Test-Path .env)) { Copy-Item .env.example .env }

cd frontent
npm install
npm run dev
```

`npm run dev` reuses a Python API already running at `127.0.0.1:8000`, or launches it using the project `.venv`, then starts the Express/Vite frontend. Press `Ctrl+C` to stop the frontend and any backend this command started. Use `npm run dev:ui` when you intentionally want the UI without starting the local Python backend.

The frontend's `frontent/.env.example` defaults to `VITE_API_BASE_URL=http://127.0.0.1:8000`. For deployment, build the frontend with `VITE_API_BASE_URL` set to the public HTTPS URL of the Python API. The browser then uses HTTPS/WSS for media and events. Browser camera and microphone access requires a secure context (HTTPS; localhost is allowed for development).

Set `INSIGHTFACE_CPU=1` to force CPU inference. The first run may download YOLO26 person weights, InsightFace, and Faster-Whisper model assets. Vision runs in two stages: pretrained `yolo26n.pt` detects and tracks people, then your trained `face26n.pt` detects faces inside those person crops. The face box is cropped and passed to InsightFace for its 512-D embedding and recognition. Train the face model using the Colab instructions below. Set `YOLO_FACE_IMGSZ` (default 960) to balance small-face recall and inference latency.

## Training in Google Colab

See [training/README.md](training/README.md) and open the YOLO26 face detector notebook in Colab. After training, copy `face26n.pt` to the project root. The pretrained person model `yolo26n.pt` downloads on first launch. The app always uses Faster-Whisper's pretrained `small` model; Whisper fine-tuning materials are separate experiments, and their output is not loaded by the app.

## Whisper model and microphone

The app always uses Faster-Whisper's pretrained `small` model. Faster-Whisper downloads its model files on first use; transcription then runs locally on the backend. You can set `WHISPER_DEVICE`, `WHISPER_COMPUTE_TYPE`, and `WHISPER_LANGUAGE` (`en`, `hi`, etc.); leave the language empty for auto-detection. The frontend converts browser microphone audio to the 16 kHz input Whisper expects. `AUDIO_DEVICE` only applies to the standalone `python main.py` local-device mode.

## Session audio recording

The browser microphone stream is sent as 16 kHz mono PCM and recorded by the backend to `audio/<session_id>.wav` for the session. Whisper transcribes speech segments while recording by default (`WHISPER_MODE=stream`). If live transcription produces no text, the saved WAV is transcribed in bounded chunks when capture stops (`WHISPER_BATCH_FALLBACK=1`). To skip live inference and transcribe only after recording ends, set `WHISPER_MODE=recording`. The final session JSON includes the WAV path when recording succeeded. Audio can contain sensitive speech; the `audio/` directory is gitignored and should be protected and retained only as long as needed. The standalone `python main.py` mode still captures directly from local devices.

The Vision frontend displays the single session event, its captured snapshot gallery, recognized people, strangers, and accumulated Whisper transcript. A full-frame snapshot is added only when a face identity is first detected in that session; room changes, transcript updates, and registration edits do not create snapshots. After capture stops, it also offers WAV playback/download and a download link for the complete `<session_id>_final.json` session data.

## Cloud GPU deployment

Deploy the Python API on a Linux host/container with an NVIDIA GPU, CUDA-compatible drivers, persistent storage, and inbound HTTPS/WSS. The frontend may be hosted separately. Use one Uvicorn worker because session control and GPU model state are held in process memory:

```bash
uvicorn api:app --host 0.0.0.0 --port 8000 --workers 1
```

Install a CUDA-enabled PyTorch build, `onnxruntime-gpu` compatible with the host CUDA runtime, and a CUDA-enabled CTranslate2/Faster-Whisper build. The standard `requirements.txt` is the CPU-friendly setup; when using it on a GPU server, replace `onnxruntime` with the compatible `onnxruntime-gpu` package. Configure the server environment, for example:

```ini
YOLO_DEVICE=0
INSIGHTFACE_CPU=0
WHISPER_DEVICE=cuda
WHISPER_COMPUTE_TYPE=float16
FRONTEND_ORIGINS=https://your-frontend.example
```

Keep `face26n.pt` and the selected Whisper weights on the server; `yolo26n.pt` downloads automatically on first start. Attach persistent storage for `faces.sqlite3`, `logs/`, `snapshots/`, and `audio/`; otherwise files can disappear when the cloud instance is replaced. Set the frontend build variable `VITE_API_BASE_URL=https://your-api.example`. Terminate TLS at the platform ingress or reverse proxy so the frontend can connect over WSS. Check `GET /api/health` and the startup logs to confirm GPU providers are available before starting a session.

## Runtime behavior

- Press `q` to stop; if the webcam stops providing frames, capture shuts down automatically.
- Press `r` to register the latest visible stranger via terminal prompts for name and relationship. Voice registration is not enabled; Whisper transcripts are only logged.
- Each camera session has one event ID (`EVT_001`), from the first captured frame until `q`, camera shutdown, or the frontend stops the session. Face detections and completed transcripts update that event instead of creating new event IDs.
- A newly observed person, stranger registration, or persistent room/lighting change captures a full-frame JPEG. Snapshots are stored under `snapshots/<session_id>/`; the event's `snapshot` points to the latest image and `snapshots` lists all images captured during the session.
- The temporary JSONL file is atomically refreshed with the current single event. Shutdown compiles it into `logs/<session_id>_final.json`, with session timestamps, duration, exactly one event, and a final session summary.
- Stranger IDs are temporary (`STRANGER_01`, `STRANGER_02`, ...), and registered people show their ID, name, and relationship.

## Gemini session summary

At shutdown, the app sends event timestamps, registered names and relationships, stranger counts, transcripts, and event descriptions to Gemini. It does not send snapshots or face embeddings. The request uses `store=false`. Configure `GEMINI_API_KEY` and optionally `GEMINI_MODEL` in `.env`; the default is `gemini-3.8-flash`. The final summary falls back to a deterministic local summary if Gemini is not configured or a request fails.

## Privacy

Face embeddings, snapshots, and speech transcripts can contain sensitive personal data. Obtain informed consent before capture and registration, restrict access to the database, snapshots, and logs, and use a clear retention and deletion policy. Gemini receives session event text for summarization when configured; do not enable it if that transfer is not appropriate for your use.
