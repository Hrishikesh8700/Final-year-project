import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  ReactNode,
} from 'react';
import {
  getStoredApiBaseUrl,
  setStoredApiBaseUrl,
  resetStoredApiBaseUrl,
  normalizeApiBaseUrl,
} from '../config/apiConfig';
import {
  VisionEvent,
  SessionInfo,
  RegisterFaceRequest,
  startCaptureSession,
  stopCaptureSession,
  getCaptureSession,
  getSessionEvents,
  registerStrangerFace,
  connectSessionEventsWs,
  extractSessionSummaryText,
} from '../services/visionBackendService';
import {
  releaseBrowserCapture,
  requestBrowserCapture,
  startBrowserMediaStream,
} from '../services/browserMediaCapture';
import type {
  BrowserCaptureResources,
  BrowserMediaController,
} from '../services/browserMediaCapture';

export type CaptureState =
  | 'idle'
  | 'starting'
  | 'active'
  | 'stopping'
  | 'finalized'
  | 'error';

export type WsConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export interface LocalRegisteredPersonRecord {
  temp_face_id: string;
  name: string;
  relationship: string;
  registeredAt: string;
}

interface VisionSessionContextValue {
  apiBaseUrl: string;
  updateApiBaseUrl: (nextUrl: string) => void;
  resetApiBaseUrl: () => void;

  session: SessionInfo | null;
  captureState: CaptureState;
  wsState: WsConnectionState;

  events: VisionEvent[];
  lastEventId: string | null;
  selectedEventId: string | null;
  setSelectedEventId: (eventId: string | null) => void;
  followLatest: boolean;
  setFollowLatest: (follow: boolean) => void;

  isLoadingSession: boolean;
  isLoadingEvents: boolean;
  connectionError: string | null;
  wsError: string | null;
  clearConnectionError: () => void;
  clearWsError: () => void;

  registeringFace: boolean;
  registerError: string | null;
  registerSuccess: string | null;
  clearRegisterFeedback: () => void;
  locallyRegisteredPeople: LocalRegisteredPersonRecord[];

  startCapture: () => Promise<void>;
  stopCapture: () => Promise<void>;
  refreshSessionStatus: () => Promise<void>;
  fetchNewEvents: () => Promise<void>;
  attachToSession: (sessionId: string) => Promise<void>;
  registerStranger: (payload: RegisterFaceRequest) => Promise<boolean>;
}

const VisionSessionContext = createContext<VisionSessionContextValue | undefined>(
  undefined
);

export const VisionSessionProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() =>
    getStoredApiBaseUrl()
  );
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [captureState, setCaptureState] = useState<CaptureState>('idle');
  const [wsState, setWsState] = useState<WsConnectionState>('disconnected');

  const [events, setEvents] = useState<VisionEvent[]>([]);
  const [selectedEventId, setSelectedEventIdState] = useState<string | null>(
    null
  );
  const [followLatest, setFollowLatest] = useState<boolean>(true);

  const [isLoadingSession, setIsLoadingSession] = useState<boolean>(false);
  const [isLoadingEvents, setIsLoadingEvents] = useState<boolean>(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [wsError, setWsError] = useState<string | null>(null);

  const [registeringFace, setRegisteringFace] = useState<boolean>(false);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [registerSuccess, setRegisterSuccess] = useState<string | null>(null);
  const [locallyRegisteredPeople, setLocallyRegisteredPeople] = useState<
    LocalRegisteredPersonRecord[]
  >([]);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaRef = useRef<BrowserMediaController | null>(null);
  const lastEventIdRef = useRef<string | null>(null);
  const followLatestRef = useRef<boolean>(true);
  const activeSessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    followLatestRef.current = followLatest;
  }, [followLatest]);

  const lastEventId =
    events.length > 0 ? events[events.length - 1].event_id : null;

  useEffect(() => {
    lastEventIdRef.current = lastEventId;
  }, [lastEventId]);

  useEffect(() => {
    activeSessionIdRef.current = session?.session_id ?? null;
  }, [session?.session_id]);

  const setSelectedEventId = useCallback((eventId: string | null) => {
    setSelectedEventIdState(eventId);
  }, []);

  const mergeIncomingEvents = useCallback((incoming: VisionEvent[]) => {
    if (incoming.length === 0) return;
    setEvents((prev) => {
      const seen = new Set(prev.map((e) => e.event_id));
      const additions = incoming.filter((e) => !seen.has(e.event_id));
      if (additions.length === 0) {
        // Update existing events in case backend enriched summary/snapshot/faces
        const byId = new Map(incoming.map((e) => [e.event_id, e]));
        return prev.map((existing) => byId.get(existing.event_id) ?? existing);
      }
      const next = [...prev, ...additions];
      if (followLatestRef.current) {
        setSelectedEventIdState(next[next.length - 1].event_id);
      }
      return next;
    });
  }, []);

  const closeWebSocket = useCallback(() => {
    if (wsRef.current) {
      const socket = wsRef.current;
      wsRef.current = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close();
      }
    }
    setWsState('disconnected');
  }, []);

  const openEventsWebSocket = useCallback(
    (baseUrl: string, sessionId: string) => {
      closeWebSocket();
      setWsError(null);
      setWsState('connecting');

      const ws = connectSessionEventsWs(baseUrl, sessionId, {
        onOpen: () => {
          setWsState('connected');
          setWsError(null);
        },
        onEvent: (event) => {
          mergeIncomingEvents([event]);
        },
        onEvents: (batch) => {
          mergeIncomingEvents(batch);
        },
        onSessionUpdate: (info) => {
          setSession((prev) =>
            prev ? { ...prev, ...info } : { session_id: sessionId, ...info }
          );
          const statusLower = (info.status || '').toLowerCase();
          if (statusLower === 'failed') {
            setCaptureState('error');
            setConnectionError(info.error || 'The Python capture session failed.');
            return;
          }
          if (statusLower === 'stopping') {
            setCaptureState('stopping');
            return;
          }
          if (
            statusLower === 'stopped' ||
            statusLower === 'finalized' ||
            statusLower === 'completed' ||
            statusLower === 'ended'
          ) {
            setCaptureState('finalized');
          }
        },
        onError: (msg) => {
          setWsState('error');
          setWsError(msg);
        },
        onClose: (code, reason) => {
          wsRef.current = null;
          setWsState((prev) => (prev === 'error' ? 'error' : 'disconnected'));
          if (code !== 1000 && code !== 1005 && reason) {
            setWsError(`WebSocket closed (${code}): ${reason}`);
          }
        },
      });

      wsRef.current = ws;
    },
    [closeWebSocket, mergeIncomingEvents]
  );

  const updateApiBaseUrl = useCallback((nextUrl: string) => {
    const saved = setStoredApiBaseUrl(normalizeApiBaseUrl(nextUrl));
    setApiBaseUrl(saved);
    setConnectionError(null);
  }, []);

  const resetApiBaseUrl = useCallback(() => {
    const def = resetStoredApiBaseUrl();
    setApiBaseUrl(def);
    setConnectionError(null);
  }, []);

  const fetchNewEventsForSession = useCallback(
    async (baseUrl: string, sessionId: string, afterId: string | null) => {
      setIsLoadingEvents(true);
      try {
        const fetched = await getSessionEvents(baseUrl, sessionId, afterId);
        mergeIncomingEvents(fetched);
        setConnectionError(null);
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to retrieve session events.';
        setConnectionError(message);
      } finally {
        setIsLoadingEvents(false);
      }
    },
    [mergeIncomingEvents]
  );

  const startCapture = useCallback(async () => {
    closeWebSocket();
    setConnectionError(null);
    setWsError(null);
    setRegisterError(null);
    setRegisterSuccess(null);
    setCaptureState('starting');
    setIsLoadingSession(true);

    let resources: BrowserCaptureResources | null = null;
    let startedSessionId: string | null = null;
    try {
      resources = await requestBrowserCapture();
      const started = await startCaptureSession(apiBaseUrl);
      startedSessionId = started.session_id;
      setSession({
        ...started,
        status: started.status || 'starting',
      });
      setEvents([]);
      setSelectedEventIdState(null);
      setLocallyRegisteredPeople([]);
      setFollowLatest(true);
      openEventsWebSocket(apiBaseUrl, started.session_id);

      const controller = await startBrowserMediaStream(
        apiBaseUrl,
        started.session_id,
        resources,
        () => {
          setConnectionError('The webcam or microphone was disconnected. Finalizing the session.');
          setCaptureState('stopping');
        },
        (message) => {
          setConnectionError(message);
          setCaptureState('error');
        }
      );
      mediaRef.current = controller;
      resources = null; // The media controller now owns these browser devices.
      setSession((previous) => previous ? { ...previous, status: 'running' } : previous);
      setCaptureState('active');
      await fetchNewEventsForSession(apiBaseUrl, started.session_id, null);
    } catch (err: unknown) {
      if (mediaRef.current) {
        try {
          await mediaRef.current.stop();
        } catch {
          // Continue cleaning up the media stream and session after a socket error.
        }
        mediaRef.current = null;
      }
      if (resources) await releaseBrowserCapture(resources);
      if (startedSessionId) {
        try {
          await stopCaptureSession(apiBaseUrl, startedSessionId);
        } catch {
          // Preserve the original camera, microphone, or backend startup error.
        }
      }
      const message =
        err instanceof Error ? err.message : 'Failed to start capture session.';
      setConnectionError(message);
      setCaptureState('error');
    } finally {
      setIsLoadingSession(false);
    }
  }, [apiBaseUrl, closeWebSocket, fetchNewEventsForSession, openEventsWebSocket]);

  const stopCapture = useCallback(async () => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return;

    setConnectionError(null);
    setCaptureState('stopping');
    setIsLoadingSession(true);
    if (mediaRef.current) {
      try {
        await mediaRef.current.stop();
      } catch (error) {
        console.warn('Could not close browser media capture cleanly:', error);
      }
      mediaRef.current = null;
    }
    closeWebSocket();

    try {
      const stopped = await stopCaptureSession(apiBaseUrl, sessionId);
      let finalInfo: SessionInfo = {
        ...session,
        ...stopped,
        session_id: stopped.session_id || sessionId,
        status: stopped.status || 'stopping',
      };

      // Whisper can need extra time to transcribe the complete WAV after the
      // webcam stops. Keep the page in its stopping state until finalization.
      while (['starting', 'running', 'stopping'].includes((finalInfo.status || '').toLowerCase())) {
        setSession(finalInfo);
        await new Promise<void>((resolve) => window.setTimeout(resolve, 1500));
        const refreshed = await getCaptureSession(apiBaseUrl, sessionId);
        finalInfo = { ...finalInfo, ...refreshed };
        await fetchNewEventsForSession(apiBaseUrl, sessionId, lastEventIdRef.current);
      }

      // If DELETE did not include summary, query GET /api/sessions/{session_id}
      if (!extractSessionSummaryText(finalInfo)) {
        try {
          const fetched = await getCaptureSession(apiBaseUrl, sessionId);
          finalInfo = { ...finalInfo, ...fetched };
        } catch {
          // Keep DELETE payload if follow-up GET fails
        }
      }

      setSession(finalInfo);
      if ((finalInfo.status || '').toLowerCase() === 'failed') {
        setCaptureState('error');
        setConnectionError(finalInfo.error || 'The Python capture session failed.');
      } else {
        setCaptureState('finalized');
      }

      // Retrieve any remaining tail events after the last seen event_id
      try {
        const remaining = await getSessionEvents(
          apiBaseUrl,
          sessionId,
          lastEventIdRef.current
        );
        mergeIncomingEvents(remaining);
      } catch {
        // ignore tail event fetch failure if session already finalized
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to stop capture session.';
      setConnectionError(message);
      setCaptureState('error');
    } finally {
      setIsLoadingSession(false);
    }
  }, [apiBaseUrl, closeWebSocket, fetchNewEventsForSession, mergeIncomingEvents, session]);

  const refreshSessionStatus = useCallback(async () => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return;

    setIsLoadingSession(true);
    setConnectionError(null);
    try {
      const info = await getCaptureSession(apiBaseUrl, sessionId);
      setSession((prev) => ({ ...(prev || {}), ...info }));
      const statusLower = (info.status || '').toLowerCase();
      if (statusLower === 'failed') {
        setCaptureState('error');
        setConnectionError(info.error || 'The Python capture session failed.');
        closeWebSocket();
      } else if (
        statusLower === 'stopped' ||
        statusLower === 'finalized' ||
        statusLower === 'completed' ||
        statusLower === 'ended'
      ) {
        setCaptureState('finalized');
        closeWebSocket();
      } else if (statusLower === 'active' || statusLower === 'running' || statusLower === 'capturing') {
        setCaptureState('active');
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to retrieve session status.';
      setConnectionError(message);
    } finally {
      setIsLoadingSession(false);
    }
  }, [apiBaseUrl, closeWebSocket]);

  const fetchNewEvents = useCallback(async () => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return;
    await fetchNewEventsForSession(apiBaseUrl, sessionId, lastEventIdRef.current);
  }, [apiBaseUrl, fetchNewEventsForSession]);

  const attachToSession = useCallback(
    async (sessionId: string) => {
      const trimmed = sessionId.trim();
      if (!trimmed) return;
      closeWebSocket();
      setConnectionError(null);
      setWsError(null);
      setIsLoadingSession(true);

      try {
        const info = await getCaptureSession(apiBaseUrl, trimmed);
        setSession(info);
        setEvents([]);
        setSelectedEventIdState(null);
        setFollowLatest(true);

        const statusLower = (info.status || '').toLowerCase();
        const isStopped =
          statusLower === 'stopped' ||
          statusLower === 'finalized' ||
          statusLower === 'completed' ||
          statusLower === 'ended';

        setCaptureState(statusLower === 'failed' ? 'error' : isStopped ? 'finalized' : 'active');
        if (statusLower === 'failed') {
          setConnectionError(info.error || 'The Python capture session failed.');
        }
        await fetchNewEventsForSession(apiBaseUrl, trimmed, null);
        if (!isStopped && statusLower !== 'failed') {
          openEventsWebSocket(apiBaseUrl, trimmed);
        }
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : `Failed to load session ${trimmed}.`;
        setConnectionError(message);
        setCaptureState('error');
      } finally {
        setIsLoadingSession(false);
      }
    },
    [apiBaseUrl, closeWebSocket, fetchNewEventsForSession, openEventsWebSocket]
  );

  // Fallback incremental polling only while capture is active and WebSocket is not open
  useEffect(() => {
    if (
      captureState !== 'active' ||
      !session?.session_id ||
      wsState === 'connected' ||
      wsState === 'connecting'
    ) {
      return;
    }

    const timer = setInterval(() => {
      if (activeSessionIdRef.current) {
        getSessionEvents(
          apiBaseUrl,
          activeSessionIdRef.current,
          lastEventIdRef.current
        )
          .then((newEvents) => {
            mergeIncomingEvents(newEvents);
          })
          .catch(() => {
            // Avoid spamming error banner during background fallback poll; wsError / manual refresh surfaces issues
          });
      }
    }, 4000);

    return () => clearInterval(timer);
  }, [apiBaseUrl, captureState, mergeIncomingEvents, session?.session_id, wsState]);

  const registerStranger = useCallback(
    async (payload: RegisterFaceRequest): Promise<boolean> => {
      const tempId = payload.temp_face_id.trim();
      const name = payload.name.trim();
      const relationship = payload.relationship.trim();

      if (!tempId || !name || !relationship) {
        setRegisterError(
          'Please enter the stranger ID, full name, and relationship.'
        );
        return false;
      }

      setRegisteringFace(true);
      setRegisterError(null);
      setRegisterSuccess(null);

      try {
        const response = await registerStrangerFace(apiBaseUrl, {
          temp_face_id: tempId,
          name,
          relationship,
        });

        setLocallyRegisteredPeople((prev) => {
          const filtered = prev.filter((p) => p.temp_face_id !== tempId);
          return [
            {
              temp_face_id: tempId,
              name,
              relationship,
              registeredAt: new Date().toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              }),
            },
            ...filtered,
          ];
        });

        setRegisterSuccess(
          response.message ||
            `Registered ${name} (${relationship}) for ${tempId}.`
        );
        return true;
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to register person with the backend.';
        setRegisterError(message);
        return false;
      } finally {
        setRegisteringFace(false);
      }
    },
    [apiBaseUrl]
  );

  useEffect(() => {
    return () => {
      closeWebSocket();
      if (mediaRef.current) {
        void mediaRef.current.stop();
        mediaRef.current = null;
      }
    };
  }, [closeWebSocket]);

  return (
    <VisionSessionContext.Provider
      value={{
        apiBaseUrl,
        updateApiBaseUrl,
        resetApiBaseUrl,
        session,
        captureState,
        wsState,
        events,
        lastEventId,
        selectedEventId,
        setSelectedEventId,
        followLatest,
        setFollowLatest,
        isLoadingSession,
        isLoadingEvents,
        connectionError,
        wsError,
        clearConnectionError: () => setConnectionError(null),
        clearWsError: () => setWsError(null),
        registeringFace,
        registerError,
        registerSuccess,
        clearRegisterFeedback: () => {
          setRegisterError(null);
          setRegisterSuccess(null);
        },
        locallyRegisteredPeople,
        startCapture,
        stopCapture,
        refreshSessionStatus,
        fetchNewEvents,
        attachToSession,
        registerStranger,
      }}
    >
      {children}
    </VisionSessionContext.Provider>
  );
};

export function useVisionSession(): VisionSessionContextValue {
  const ctx = useContext(VisionSessionContext);
  if (!ctx) {
    throw new Error(
      'useVisionSession must be used within a VisionSessionProvider'
    );
  }
  return ctx;
}
