# AI Visual Memory Assistant — Frontend UI & Ingestion Pipeline

A modern, responsive healthcare and visual-memory web application designed specifically for **Resident Hrishikesh Mhaske** and his dedicated caretaker **Ashrita** at St. Jude Memory Care & Wellness Centre.

---

## 1. Demo Credentials

### Healthcare Centre / Caretaker Portal
- **Caretaker**: Ashrita (Senior Memory Care Specialist & Living Lead)
- **Centre ID**: `HC-9042`
- **Password**: `ashrita2026`
- *(Click "Auto-fill" on the login screen for instant access)*

### Resident Patient Companion
- **Resident**: Hrishikesh Mhaske (`PT-1001`)
- **Suite**: Suite 204, Garden Wing
- **Companion PIN**: `1234`

---

## 2. System Architecture Pipeline (10 Stages)

The application implements and visualizes the full multimodal pipeline based on the system design specification:

```
[1. Sensing (Webcam & Mic)]
             │
             ▼
[2. Temporary Buffer (Short-Term Ring Buffer)]
             │
             ▼
[3. Multimodal Perception]
    ├── YOLO Object Detection (Cane, Cups, Glasses, Persons)
    ├── Face Recognition (Hrishikesh / Ashrita / Familiar / Stranger)
    ├── Scene & Environment Understanding
    └── Whisper Speech-to-Text (Audio Transcript)
             │
             ▼
[4. Event Detection (Group Related Observations)]
             │
             ▼
[5. Memory Importance Engine (Novelty, Duration, Interaction)]
             │
      ┌──────┴──────┐
      ▼             ▼
   [Is Important?]
   ├── NO  ──> Discard / Ephemeral Expire (48h)
   └── YES ──> [6. Event Consolidation (Snapshot, Transcript, Summary)]
                     │
                     ▼
               [7. Long-Term Memory Store (SQLite + FAISS / ChromaDB)]
                     │
                     ▼
               [8. Multimodal Retrieval Engine (Semantic Vector Query)]
                     │
                     ▼
               [9. Natural Language Query ("Where are my glasses?")]
                     │
                     ▼
               [10. AI Response (Gemini 3.8 Flash + Image & Timestamp Citations)]
```

---

## 3. Connecting Your Own Webcam & Backend Later

This prototype provides both the working browser webcam sensing interface and the backend pipeline dispatcher:

### Browser Webcam & Audio Ingestion
- Open **Caretaker Portal > Webcam & Pipeline Studio** (`/caretaker/pipeline`).
- Click **"Connect Webcam & Mic"**: Directly requests `navigator.mediaDevices.getUserMedia` for your computer's live camera and microphone.
- Real-time audio visualizer meter powered by the Web Audio API.
- Simulated or live canvas bounding boxes overlaying the video feed.
- **Continuous Mode** automatically samples frames every 3.5 seconds.

### Backend Python / Node Extension Hook
The frontend dispatches captured frames to:
`POST /api/pipeline/process-frame`

You can connect your own Python (Flask / FastAPI) service running YOLOv8, Whisper, and ChromaDB by forwarding requests or proxying from `server.ts`:

```python
# Example FastAPI backend endpoint (app.py)
from fastapi import FastAPI
import chromadb
from ultralytics import YOLO

app = FastAPI()
model = YOLO("yolov8n.pt")
chroma_client = chromadb.Client()

@app.post("/api/pipeline/process-frame")
async def process_frame(payload: dict):
    # 1. Run YOLO inference on base64 image
    # 2. Run Whisper on audio snippet
    # 3. Store vector embeddings in ChromaDB
    # 4. Return structured 10-stage JSON response
    return {"status": "success", "detections": [...]}
```

---

## 4. Gemini Multi-Turn Conversational Assistant

- **Multi-Turn Chat Thread**: Remembers previous questions and answers in a scrollable view.
- **System Instruction**: Grounded in Hrishikesh Mhaske's daily memories, toast with Sarah, morning hydrangea garden walk, chamomile tea in the solarium, and medication schedules overseen by Ashrita.
- **Model Selector**:
  - `gemini-3.8-flash`: General memory recall tasks.
  - `gemini-3.1-flash-lite`: Low-latency quick queries.
  - `gemini-4-argon`: Complex cognitive reasoning.
- **Graceful Fallback**: Local grounded retrieval matches queries to exact timestamps and cited photos if the Gemini API key is absent.

---

## 5. Local Execution Instructions

```powershell
# From the repository root; prepare Python dependencies once.
.\setup.ps1

# Create the root .env once; preserve an existing file and its keys.
if (-not (Test-Path .env)) { Copy-Item .env.example .env }

cd frontent
npm install
npm run dev
```

The frontend runs on `http://localhost:3000`; the Python API runs on `http://127.0.0.1:8000`. The launcher reuses an API already listening there or starts one from the project `.venv`; `Ctrl+C` stops the frontend and any backend it started. Set `VITE_API_BASE_URL` in `frontent/.env` if the backend runs at a different URL. Use `npm run dev:ui` to run only the UI against an already-running or remote API.
