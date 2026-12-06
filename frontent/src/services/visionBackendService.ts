import { buildHttpUrl, buildWsUrl } from '../config/apiConfig';

export interface RegisteredFaceItem {
  face_id?: string;
  name: string;
  relationship?: string;
  confidence?: number;
}

export interface StrangerFaceItem {
  temp_face_id: string;
  confidence?: number;
  bbox?: number[];
  label?: string;
}

export interface VisionEvent {
  event_id: string;
  timestamp: string;
  snapshot: string | null;
  snapshots?: string[];
  registered_faces: Array<string | RegisteredFaceItem>;
  strangers: Array<string | StrangerFaceItem>;
  audio_transcript: string;
  event_summary: string;
}

export interface SessionInfo {
  session_id: string;
  status?: string;
  started_at?: string;
  ended_at?: string;
  duration_seconds?: number;
  event_count?: number;
  summary?: string;
  final_summary?: string;
  session_summary?: string;
  error?: string;
  audio_recording?: string;
  registered_people?: Array<string | RegisteredFaceItem>;
  strangers?: Array<string | StrangerFaceItem>;
}

export interface RegisterFaceRequest {
  temp_face_id: string;
  name: string;
  relationship: string;
}

export interface RegisterFaceResponse {
  status?: string;
  message?: string;
  face_id?: string;
  temp_face_id?: string;
  name?: string;
  relationship?: string;
}

export class BackendApiError extends Error {
  status?: number;
  url: string;

  constructor(message: string, url: string, status?: number) {
    super(message);
    this.name = 'BackendApiError';
    this.url = url;
    this.status = status;
  }
}

export function normalizeRegisteredFace(
  item: string | RegisteredFaceItem
): RegisteredFaceItem {
  if (typeof item === 'string') {
    return { name: item };
  }
  return {
    face_id: item.face_id,
    name: item.name || item.face_id || 'Registered Person',
    relationship: item.relationship,
    confidence: item.confidence,
  };
}

export function normalizeStranger(
  item: string | StrangerFaceItem
): StrangerFaceItem {
  if (typeof item === 'string') {
    return { temp_face_id: item };
  }
  return {
    temp_face_id: item.temp_face_id || item.label || 'STRANGER',
    confidence: item.confidence,
    bbox: item.bbox,
    label: item.label,
  };
}

export function normalizeVisionEvent(raw: unknown): VisionEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.event_id !== 'string' || !obj.event_id.trim()) {
    return null;
  }

  return {
    event_id: obj.event_id,
    timestamp:
      typeof obj.timestamp === 'string' && obj.timestamp.trim()
        ? obj.timestamp
        : '',
    snapshot:
      typeof obj.snapshot === 'string' && obj.snapshot.trim()
        ? obj.snapshot
        : obj.snapshot === null
          ? null
          : obj.snapshot
            ? String(obj.snapshot)
            : null,
    snapshots: Array.isArray(obj.snapshots)
      ? obj.snapshots.filter((path): path is string => typeof path === 'string' && !!path.trim())
      : [],
    registered_faces: Array.isArray(obj.registered_faces)
      ? (obj.registered_faces as Array<string | RegisteredFaceItem>)
      : [],
    strangers: Array.isArray(obj.strangers)
      ? (obj.strangers as Array<string | StrangerFaceItem>)
      : [],
    audio_transcript:
      typeof obj.audio_transcript === 'string' ? obj.audio_transcript : '',
    event_summary:
      typeof obj.event_summary === 'string' ? obj.event_summary : '',
  };
}

export function extractSessionSummaryText(session: SessionInfo | null): string | null {
  if (!session) return null;
  const candidate =
    session.final_summary ?? session.summary ?? session.session_summary ?? null;
  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim();
  }
  return null;
}

async function parseErrorResponse(res: Response, url: string): Promise<never> {
  let detail = '';
  try {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as Record<string, unknown>;
      const msg = json.detail || json.error || json.message;
      if (typeof msg === 'string' && msg.trim()) {
        detail = msg.trim();
      } else if (msg) {
        detail = JSON.stringify(msg);
      }
    } else {
      const text = await res.text();
      if (text.trim()) {
        detail = text.trim().slice(0, 300);
      }
    }
  } catch {
    // ignore body parse failure
  }

  const message = detail
    ? `Backend error (${res.status} ${res.statusText}): ${detail}`
    : `Backend request failed (${res.status} ${res.statusText}) at ${url}`;
  throw new BackendApiError(message, url, res.status);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : 'Network error';
    throw new BackendApiError(
      `Cannot connect to Python backend at ${url} (${reason}). Verify the backend server is running and CORS is enabled.`,
      url
    );
  }

  if (!res.ok) {
    return parseErrorResponse(res, url);
  }

  if (res.status === 204) {
    return {} as T;
  }

  const text = await res.text();
  if (!text.trim()) {
    return {} as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new BackendApiError(
      `Invalid JSON response received from ${url}.`,
      url,
      res.status
    );
  }
}

export async function startCaptureSession(
  apiBaseUrl: string
): Promise<SessionInfo> {
  const url = buildHttpUrl(apiBaseUrl, '/api/sessions');
  const data = await requestJson<SessionInfo>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!data || typeof data.session_id !== 'string' || !data.session_id.trim()) {
    throw new BackendApiError(
      'Backend response from POST /api/sessions did not include a valid session_id.',
      url
    );
  }

  return data;
}

export async function stopCaptureSession(
  apiBaseUrl: string,
  sessionId: string
): Promise<SessionInfo> {
  const url = buildHttpUrl(
    apiBaseUrl,
    `/api/sessions/${encodeURIComponent(sessionId)}`
  );
  const data = await requestJson<Partial<SessionInfo>>(url, {
    method: 'DELETE',
  });

  return {
    ...data,
    session_id: data.session_id || sessionId,
  };
}

export async function getCaptureSession(
  apiBaseUrl: string,
  sessionId: string
): Promise<SessionInfo> {
  const url = buildHttpUrl(
    apiBaseUrl,
    `/api/sessions/${encodeURIComponent(sessionId)}`
  );
  const data = await requestJson<Partial<SessionInfo>>(url, {
    method: 'GET',
  });

  return {
    ...data,
    session_id: data.session_id || sessionId,
  };
}

export async function getSessionEvents(
  apiBaseUrl: string,
  sessionId: string,
  afterEventId?: string | null
): Promise<VisionEvent[]> {
  const basePath = `/api/sessions/${encodeURIComponent(sessionId)}/events`;
  const path = afterEventId
    ? `${basePath}?after=${encodeURIComponent(afterEventId)}`
    : basePath;
  const url = buildHttpUrl(apiBaseUrl, path);

  const data = await requestJson<unknown>(url, { method: 'GET' });
  const rawList = Array.isArray(data)
    ? data
    : data &&
        typeof data === 'object' &&
        Array.isArray((data as Record<string, unknown>).events)
      ? ((data as Record<string, unknown>).events as unknown[])
      : [];

  return rawList
    .map(normalizeVisionEvent)
    .filter((ev): ev is VisionEvent => ev !== null);
}

export function getEventSnapshotUrl(
  apiBaseUrl: string,
  sessionId: string,
  snapshotId: string
): string {
  return buildHttpUrl(
    apiBaseUrl,
    `/api/sessions/${encodeURIComponent(sessionId)}/snapshots/${encodeURIComponent(snapshotId)}`
  );
}

export function resolveEventSnapshotSrc(
  apiBaseUrl: string,
  sessionId: string,
  event: VisionEvent
): string | null {
  if (!event.snapshot) {
    return null;
  }
  if (
    event.snapshot.startsWith('data:image/') ||
    event.snapshot.startsWith('http://') ||
    event.snapshot.startsWith('https://')
  ) {
    return event.snapshot;
  }
  const filename = event.snapshot.replace(/\\/g, '/').split('/').pop() || '';
  const snapshotId = filename.replace(/\.jpg$/i, '');
  return getEventSnapshotUrl(apiBaseUrl, sessionId, snapshotId || event.event_id);
}

export async function registerStrangerFace(
  apiBaseUrl: string,
  payload: RegisterFaceRequest
): Promise<RegisterFaceResponse> {
  const url = buildHttpUrl(apiBaseUrl, '/api/faces/register');
  return requestJson<RegisterFaceResponse>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      temp_face_id: payload.temp_face_id,
      name: payload.name,
      relationship: payload.relationship,
    }),
  });
}

export interface SessionEventsWsHandlers {
  onOpen?: () => void;
  onEvent?: (event: VisionEvent) => void;
  onEvents?: (events: VisionEvent[]) => void;
  onSessionUpdate?: (info: Partial<SessionInfo>) => void;
  onError?: (message: string) => void;
  onClose?: (code: number, reason: string) => void;
}

export function connectSessionEventsWs(
  apiBaseUrl: string,
  sessionId: string,
  handlers: SessionEventsWsHandlers
): WebSocket {
  const wsUrl = buildWsUrl(
    apiBaseUrl,
    `/api/sessions/${encodeURIComponent(sessionId)}/events`
  );
  const ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    handlers.onOpen?.();
  };

  ws.onmessage = (messageEvent) => {
    if (typeof messageEvent.data !== 'string') return;
    try {
      const parsed = JSON.parse(messageEvent.data) as Record<string, unknown>;

      // Direct event payload
      const directEvent = normalizeVisionEvent(parsed);
      if (directEvent) {
        handlers.onEvent?.(directEvent);
        return;
      }

      // Wrapped single event payload: { type: 'event', event: {...} } or { data: {...} }
      const nestedCandidate = parsed.event ?? parsed.data;
      const nestedEvent = normalizeVisionEvent(nestedCandidate);
      if (nestedEvent) {
        handlers.onEvent?.(nestedEvent);
        return;
      }

      // Batch events payload: { events: [...] }
      if (Array.isArray(parsed.events)) {
        const normalized = parsed.events
          .map(normalizeVisionEvent)
          .filter((ev): ev is VisionEvent => ev !== null);
        if (normalized.length > 0) {
          handlers.onEvents?.(normalized);
        }
        return;
      }

      // Session status / summary update payload
      if (
        parsed.session_id ||
        parsed.status ||
        parsed.summary ||
        parsed.final_summary ||
        parsed.session_summary
      ) {
        handlers.onSessionUpdate?.(parsed as Partial<SessionInfo>);
      }
    } catch {
      // ignore non-JSON frames such as ping/heartbeat text
    }
  };

  ws.onerror = () => {
    handlers.onError?.(`WebSocket connection error on ${wsUrl}.`);
  };

  ws.onclose = (closeEvent) => {
    handlers.onClose?.(closeEvent.code, closeEvent.reason || '');
  };

  return ws;
}
