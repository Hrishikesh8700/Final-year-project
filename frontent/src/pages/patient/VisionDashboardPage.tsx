import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Square,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Camera,
  UserCheck,
  UserPlus,
  Users,
  MessageSquareText,
  FileText,
  Server,
  Wifi,
  WifiOff,
  Loader2,
  BookmarkPlus,
  RotateCcw,
  Link2,
  X,
  Download,
} from 'lucide-react';
import { useVisionSession } from '../../context/VisionSessionContext';
import { useApp } from '../../context/AppContext';
import { buildHttpUrl, buildWsUrl, DEFAULT_API_BASE_URL } from '../../config/apiConfig';
import {
  VisionEvent,
  normalizeRegisteredFace,
  normalizeStranger,
  resolveEventSnapshotSrc,
  extractSessionSummaryText,
} from '../../services/visionBackendService';

export const VisionDashboardPage: React.FC = () => {
  const { activePatient, addCapturedMemory } = useApp();
  const {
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
    clearConnectionError,
    clearWsError,
    registeringFace,
    registerError,
    registerSuccess,
    clearRegisterFeedback,
    locallyRegisteredPeople,
    startCapture,
    stopCapture,
    refreshSessionStatus,
    fetchNewEvents,
    attachToSession,
    registerStranger,
  } = useVisionSession();

  // API_BASE_URL form state
  const [apiUrlInput, setApiUrlInput] = useState<string>(apiBaseUrl);
  const [apiUrlSavedNotice, setApiUrlSavedNotice] = useState<string | null>(null);

  // Attach existing session_id form state
  const [attachSessionInput, setAttachSessionInput] = useState<string>('');

  // Snapshot loading & error state per selected event
  const [snapshotLoading, setSnapshotLoading] = useState<boolean>(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [snapshotReloadTick, setSnapshotReloadTick] = useState<number>(0);

  // Keyboard/form-based stranger registration state
  const [tempFaceIdInput, setTempFaceIdInput] = useState<string>('');
  const [personNameInput, setPersonNameInput] = useState<string>('');
  const [relationshipInput, setRelationshipInput] = useState<string>('');

  // Optional save-to-timeline confirmation
  const [timelineSavedNotice, setTimelineSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setApiUrlInput(apiBaseUrl);
  }, [apiBaseUrl]);

  const isCapturing = captureState === 'active';
  const isBusySession =
    isLoadingSession ||
    captureState === 'starting' ||
    captureState === 'stopping';

  // Determine active/selected event
  const selectedEvent: VisionEvent | null = useMemo(() => {
    if (events.length === 0) return null;
    if (selectedEventId) {
      const found = events.find((e) => e.event_id === selectedEventId);
      if (found) return found;
    }
    return events[events.length - 1];
  }, [events, selectedEventId]);

  const orderedEvents = useMemo(() => [...events].reverse(), [events]);

  // Snapshot URL via GET /api/sessions/{session_id}/snapshots/{snapshot_id}
  const selectedSnapshotUrl = useMemo(() => {
    if (!session?.session_id || !selectedEvent) return null;
    const baseSrc = resolveEventSnapshotSrc(
      apiBaseUrl,
      session.session_id,
      selectedEvent
    );
    if (!baseSrc) return null;
    if (snapshotReloadTick > 0 && !baseSrc.startsWith('data:')) {
      const joiner = baseSrc.includes('?') ? '&' : '?';
      return `${baseSrc}${joiner}r=${snapshotReloadTick}`;
    }
    return baseSrc;
  }, [apiBaseUrl, selectedEvent, session?.session_id, snapshotReloadTick]);

  useEffect(() => {
    if (selectedSnapshotUrl) {
      setSnapshotLoading(true);
      setSnapshotError(null);
    } else {
      setSnapshotLoading(false);
      setSnapshotError(null);
    }
  }, [selectedSnapshotUrl]);

  // Aggregate registered_faces & strangers across session + selected event
  const registeredPeople = useMemo(() => {
    const byKey = new Map<
      string,
      { name: string; relationship?: string; face_id?: string; confidence?: number; source: string }
    >();

    for (const ev of events) {
      for (const raw of ev.registered_faces) {
        const norm = normalizeRegisteredFace(raw);
        const key = (norm.face_id || norm.name).toLowerCase();
        byKey.set(key, {
          ...norm,
          source: ev.event_id,
        });
      }
    }

    if (session?.registered_people) {
      for (const raw of session.registered_people) {
        const norm = normalizeRegisteredFace(raw);
        const key = (norm.face_id || norm.name).toLowerCase();
        byKey.set(key, {
          ...norm,
          source: 'Session',
        });
      }
    }

    for (const local of locallyRegisteredPeople) {
      const key = local.name.toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, {
          face_id: local.temp_face_id,
          name: local.name,
          relationship: local.relationship,
          source: `Registered (${local.registeredAt})`,
        });
      }
    }

    return Array.from(byKey.values());
  }, [events, locallyRegisteredPeople, session?.registered_people]);

  const registeredTempIds = useMemo(
    () => new Set(locallyRegisteredPeople.map((p) => p.temp_face_id)),
    [locallyRegisteredPeople]
  );

  const visibleStrangers = useMemo(() => {
    const byTempId = new Map<
      string,
      { temp_face_id: string; confidence?: number; lastEventId: string; lastTimestamp: string }
    >();

    for (const ev of events) {
      for (const raw of ev.strangers) {
        const norm = normalizeStranger(raw);
        if (!norm.temp_face_id) continue;
        byTempId.set(norm.temp_face_id, {
          temp_face_id: norm.temp_face_id,
          confidence: norm.confidence,
          lastEventId: ev.event_id,
          lastTimestamp: ev.timestamp,
        });
      }
    }

    if (session?.strangers) {
      for (const raw of session.strangers) {
        const norm = normalizeStranger(raw);
        if (!norm.temp_face_id || byTempId.has(norm.temp_face_id)) continue;
        byTempId.set(norm.temp_face_id, {
          temp_face_id: norm.temp_face_id,
          confidence: norm.confidence,
          lastEventId: 'Session',
          lastTimestamp: '',
        });
      }
    }

    return Array.from(byTempId.values());
  }, [events, session?.strangers]);

  // Display-only transcripts from events (strictly never triggers registration)
  const transcriptEntries = useMemo(() => {
    return events
      .filter((ev) => Boolean(ev.audio_transcript && ev.audio_transcript.trim()))
      .map((ev) => ({
        event_id: ev.event_id,
        timestamp: ev.timestamp,
        audio_transcript: ev.audio_transcript,
      }))
      .reverse();
  }, [events]);

  const finalSummaryText = extractSessionSummaryText(session);

  const handleSaveApiBaseUrl = (e: React.FormEvent) => {
    e.preventDefault();
    updateApiBaseUrl(apiUrlInput);
    setApiUrlSavedNotice('Backend API_BASE_URL updated.');
    setTimeout(() => setApiUrlSavedNotice(null), 3000);
  };

  const handleResetApiBaseUrl = () => {
    resetApiBaseUrl();
    setApiUrlInput(DEFAULT_API_BASE_URL);
    setApiUrlSavedNotice(`Reset API_BASE_URL to ${DEFAULT_API_BASE_URL || 'same origin'}.`);
    setTimeout(() => setApiUrlSavedNotice(null), 3000);
  };

  const handleAttachSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attachSessionInput.trim()) return;
    await attachToSession(attachSessionInput);
    setAttachSessionInput('');
  };

  const handleSelectStrangerForForm = (tempId: string) => {
    clearRegisterFeedback();
    setTempFaceIdInput(tempId);
  };

  // Strictly keyboard/form-based face registration handler
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await registerStranger({
      temp_face_id: tempFaceIdInput,
      name: personNameInput,
      relationship: relationshipInput,
    });
    if (ok) {
      setTempFaceIdInput('');
      setPersonNameInput('');
      setRelationshipInput('');
    }
  };

  const handleSaveEventToTimeline = () => {
    if (!selectedEvent) return;
    addCapturedMemory({
      imageUrl: selectedSnapshotUrl || activePatient.photoUrl,
      title: `Session Event ${selectedEvent.event_id}`,
      summary:
        selectedEvent.event_summary ||
        selectedEvent.audio_transcript ||
        'Captured event from Python computer vision backend.',
      location: activePatient.homeLocation,
      observations: [
        `Event ID: ${selectedEvent.event_id}`,
        ...(selectedEvent.timestamp ? [`Timestamp: ${selectedEvent.timestamp}`] : []),
        ...(selectedEvent.registered_faces.length > 0
          ? [
              `Recognized: ${selectedEvent.registered_faces
                .map((f) => normalizeRegisteredFace(f).name)
                .join(', ')}`,
            ]
          : []),
        ...(selectedEvent.audio_transcript
          ? [`Transcript: "${selectedEvent.audio_transcript}"`]
          : []),
      ],
      source: `Python CV Backend (${session?.session_id || 'Session'})`,
    });
    setTimelineSavedNotice(`Saved ${selectedEvent.event_id} to your Memory Timeline.`);
    setTimeout(() => setTimelineSavedNotice(null), 4000);
  };

  const statusMeta = (() => {
    switch (captureState) {
      case 'starting':
        return {
          label: 'Starting Session',
          textClass: 'text-[#3538CD]',
          bgClass: 'bg-[#EEEAFE] border-[#D9D2FC]',
        };
      case 'active':
        return {
          label: 'Capturing Live',
          textClass: 'text-emerald-700',
          bgClass: 'bg-emerald-50 border-emerald-200',
        };
      case 'stopping':
        return {
          label: 'Finalizing Session',
          textClass: 'text-amber-700',
          bgClass: 'bg-amber-50 border-amber-200',
        };
      case 'finalized':
        return {
          label: session?.status ? `Finalized (${session.status})` : 'Finalized',
          textClass: 'text-[#25264A]',
          bgClass: 'bg-[#FFF8EE] border-[#D9D2FC]',
        };
      case 'error':
        return {
          label: 'Connection Error',
          textClass: 'text-rose-700',
          bgClass: 'bg-rose-50 border-rose-200',
        };
      default:
        return {
          label: 'Idle / Ready',
          textClass: 'text-[#77778A]',
          bgClass: 'bg-[#FFF8EE] border-[#EEEAFE]',
        };
    }
  })();

  const wsLabel = (() => {
    switch (wsState) {
      case 'connected':
        return 'Connected (Live WS)';
      case 'connecting':
        return 'Connecting WS...';
      case 'error':
        return 'WS Error (Polling fallback)';
      default:
        return 'Disconnected';
    }
  })();

  const derivedWsEndpoint = session?.session_id
    ? buildWsUrl(apiBaseUrl, `/api/sessions/${session.session_id}/events`)
    : buildWsUrl(apiBaseUrl, '/api/sessions/{session_id}/events');

  const derivedHttpEndpoint = buildHttpUrl(apiBaseUrl, '/api/sessions');

  return (
    <div className="space-y-6">
      {/* Page Header + Primary Capture Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#25264A]">
            Computer Vision Session Dashboard
          </h1>
          <p className="text-xs text-[#77778A] mt-0.5">
            This browser streams your PC&apos;s webcam and microphone to the configured API; YOLO, InsightFace, and Whisper run on the backend host.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={startCapture}
            disabled={isBusySession || isCapturing}
            className="px-4 py-2.5 min-h-[44px] bg-[#3538CD] hover:bg-[#292B9E] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-2xl shadow-xs transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            {captureState === 'starting' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            <span>{captureState === 'starting' ? 'Starting...' : 'Start Capture'}</span>
          </button>

          <button
            type="button"
            onClick={stopCapture}
            disabled={isBusySession || !session?.session_id || captureState === 'finalized'}
            className="px-4 py-2.5 min-h-[44px] bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-bold rounded-2xl shadow-xs transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            {captureState === 'stopping' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Square className="w-3.5 h-3.5 fill-current" />
            )}
            <span>{captureState === 'stopping' ? 'Stopping...' : 'Stop Capture'}</span>
          </button>

          {session?.session_id && (
            <>
              <button
                type="button"
                onClick={refreshSessionStatus}
                disabled={isLoadingSession}
                className="px-3.5 py-2.5 min-h-[44px] bg-white hover:bg-[#EEEAFE] text-[#25264A] border border-[#EEEAFE] text-xs font-semibold rounded-2xl transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingSession ? 'animate-spin text-[#3538CD]' : ''}`} />
                <span>Refresh Status</span>
              </button>

              <button
                type="button"
                onClick={fetchNewEvents}
                disabled={isLoadingEvents}
                className="px-3.5 py-2.5 min-h-[44px] bg-[#EEEAFE] hover:bg-[#D9D2FC] text-[#3538CD] text-xs font-bold rounded-2xl transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingEvents ? 'animate-spin' : ''}`} />
                <span>Sync Events</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Configurable API_BASE_URL & Existing Session Bar */}
      <div className="bg-white rounded-3xl border border-[#EEEAFE] p-4 sm:p-5 shadow-xs space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <form onSubmit={handleSaveApiBaseUrl} className="lg:col-span-7 space-y-1.5">
            <label
              htmlFor="api-base-url-input"
              className="text-xs font-bold text-[#25264A] flex items-center gap-1.5"
            >
              <Server className="w-3.5 h-3.5 text-[#3538CD]" />
              <span>Backend API_BASE_URL</span>
            </label>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                id="api-base-url-input"
                type="text"
                value={apiUrlInput}
                onChange={(e) => setApiUrlInput(e.target.value)}
                placeholder="http://localhost:8000 (or leave empty for same origin)"
                className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#FFF8EE] border border-[#EEEAFE] rounded-xl text-xs font-mono text-[#25264A] placeholder-[#77778A] focus:outline-hidden focus:border-[#3538CD]"
              />
              <button
                type="submit"
                className="px-4 py-2.5 min-h-[40px] bg-[#25264A] hover:bg-[#1a1b35] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Save URL
              </button>
              <button
                type="button"
                onClick={handleResetApiBaseUrl}
                title="Reset to default API_BASE_URL"
                className="px-3 py-2.5 min-h-[40px] bg-[#FFF8EE] hover:bg-[#EEEAFE] text-[#77778A] hover:text-[#25264A] border border-[#EEEAFE] text-xs font-semibold rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </form>

          <form onSubmit={handleAttachSession} className="lg:col-span-5 space-y-1.5">
            <label
              htmlFor="attach-session-input"
              className="text-xs font-bold text-[#25264A] flex items-center gap-1.5"
            >
              <Link2 className="w-3.5 h-3.5 text-[#3538CD]" />
              <span>Attach Existing Session ID</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                id="attach-session-input"
                type="text"
                value={attachSessionInput}
                onChange={(e) => setAttachSessionInput(e.target.value)}
                placeholder="e.g. sess_001"
                className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#FFF8EE] border border-[#EEEAFE] rounded-xl text-xs font-mono text-[#25264A] placeholder-[#77778A] focus:outline-hidden focus:border-[#3538CD]"
              />
              <button
                type="submit"
                disabled={!attachSessionInput.trim() || isLoadingSession}
                className="px-4 py-2.5 min-h-[40px] bg-[#EEEAFE] hover:bg-[#D9D2FC] disabled:opacity-45 text-[#3538CD] text-xs font-bold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Load Session
              </button>
            </div>
          </form>
        </div>

        <div className="pt-2 border-t border-[#EEEAFE] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#77778A] font-mono">
          <span className="truncate">HTTP: {derivedHttpEndpoint}</span>
          <span className="truncate">WS: {derivedWsEndpoint}</span>
        </div>

        {apiUrlSavedNotice && (
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{apiUrlSavedNotice}</span>
          </div>
        )}
      </div>

      {/* Connection / API / WebSocket Error Banners */}
      {connectionError && (
        <div
          role="alert"
          className="p-4 bg-rose-50 rounded-2xl border border-rose-200 text-xs text-rose-900 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">Backend Connection Error</p>
              <p className="leading-relaxed">{connectionError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={clearConnectionError}
            className="text-rose-800 hover:text-rose-950 p-1 cursor-pointer shrink-0"
            aria-label="Dismiss connection error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {wsError && (
        <div
          role="alert"
          className="p-3.5 bg-amber-50 rounded-2xl border border-amber-200 text-xs text-amber-950 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">WebSocket Stream Notice: </span>
              <span>{wsError}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={clearWsError}
            className="text-amber-800 hover:text-amber-950 p-1 cursor-pointer shrink-0"
            aria-label="Dismiss WebSocket error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {timelineSavedNotice && (
        <div className="p-3.5 bg-emerald-600 text-white rounded-2xl text-xs font-semibold flex items-center gap-2 shadow-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
          <span>{timelineSavedNotice}</span>
        </div>
      )}

      {/* 4-Column Session Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={`rounded-2xl border p-4 ${statusMeta.bgClass}`}>
          <span className="text-[11px] font-semibold text-[#77778A] block">
            Capture Status
          </span>
          <div className={`mt-1 flex items-center gap-2 text-sm font-bold ${statusMeta.textClass}`}>
            {isCapturing && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            )}
            <span>{statusMeta.label}</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#EEEAFE] p-4">
          <span className="text-[11px] font-semibold text-[#77778A] block">
            Active Session ID
          </span>
          <p className="mt-1 text-sm font-bold font-mono tabular-nums text-[#25264A] truncate">
            {session?.session_id || 'No session'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#EEEAFE] p-4">
          <span className="text-[11px] font-semibold text-[#77778A] block">
            Event Stream &amp; Cursor
          </span>
          <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#25264A] truncate">
            {wsState === 'connected' ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#77778A] shrink-0" />
            )}
            <span className="truncate">{wsLabel}</span>
            {lastEventId && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#3538CD]">
                  after={lastEventId}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#EEEAFE] p-4">
          <span className="text-[11px] font-semibold text-[#77778A] block">
            Captured Events
          </span>
          <p className="mt-1 text-sm font-bold font-mono tabular-nums text-[#25264A]">
            {events.length} {events.length === 1 ? 'event' : 'events'}
            {isLoadingEvents && (
              <span className="ml-2 text-[11px] font-sans font-medium text-[#3538CD]">
                Syncing...
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Main 12-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Columns: Event Snapshot Viewer + Live Event List */}
        <div className="lg:col-span-7 space-y-6">
          {/* Event Snapshot Viewer */}
          <div className="bg-white rounded-3xl border border-[#EEEAFE] p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EEEAFE]">
              <div>
                <h2 className="text-sm font-bold text-[#25264A] flex items-center gap-2">
                  <Camera className="w-4 h-4 text-[#3538CD]" />
                  <span>Session Snapshot &amp; Frame Details</span>
                </h2>
                <p className="text-[11px] text-[#77778A] mt-0.5">
                  Fetched from <code className="font-mono text-[#3538CD]">GET /api/sessions/{'{session_id}'}/snapshots/{'{snapshot_id}'}</code>
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFollowLatest(!followLatest)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    followLatest
                      ? 'bg-[#EEEAFE] border-[#D9D2FC] text-[#3538CD]'
                      : 'bg-[#FFF8EE] border-[#EEEAFE] text-[#77778A]'
                  }`}
                >
                  {followLatest ? 'Following Latest' : 'Pinned Event'}
                </button>

                {selectedEvent && (
                  <button
                    type="button"
                    onClick={handleSaveEventToTimeline}
                    className="px-3 py-1.5 bg-[#25264A] hover:bg-[#1a1b35] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    <span>Save to Timeline</span>
                  </button>
                )}
              </div>
            </div>

            {selectedEvent && session?.session_id ? (
              <div className="space-y-4">
                <div className="relative bg-slate-950 rounded-2xl overflow-hidden aspect-video border border-[#EEEAFE] flex items-center justify-center">
                  {selectedSnapshotUrl && !snapshotError ? (
                    <>
                      <img
                        src={selectedSnapshotUrl}
                        alt={`Snapshot for ${selectedEvent.event_id}`}
                        referrerPolicy="no-referrer"
                        onLoad={() => {
                          setSnapshotLoading(false);
                          setSnapshotError(null);
                        }}
                        onError={() => {
                          setSnapshotLoading(false);
                          setSnapshotError(
                            `Unable to load snapshot image from ${selectedSnapshotUrl}`
                          );
                        }}
                        className={`w-full h-full object-cover transition-opacity duration-200 ${
                          snapshotLoading ? 'opacity-0' : 'opacity-100'
                        }`}
                      />
                      {snapshotLoading && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 gap-2">
                          <Loader2 className="w-6 h-6 animate-spin text-[#8C8FF8]" />
                          <span className="text-xs">Loading event snapshot...</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-center p-6 text-slate-300 max-w-md space-y-2">
                      <Camera className="w-8 h-8 text-slate-500 mx-auto" />
                      <p className="text-xs font-semibold text-white">
                        {snapshotError
                          ? 'Snapshot Unavailable'
                          : 'No Snapshot Attached'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {snapshotError ||
                          `Event ${selectedEvent.event_id} did not include a snapshot reference.`}
                      </p>
                      {snapshotError && (
                        <button
                          type="button"
                          onClick={() => setSnapshotReloadTick((t) => t + 1)}
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold rounded-xl cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry Snapshot</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Selected Event Metadata & Summary */}
                <div className="space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-[#77778A] font-mono tabular-nums">
                    <span className="font-bold text-[#3538CD]">
                      {selectedEvent.event_id}
                    </span>
                    {selectedEvent.timestamp && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{selectedEvent.timestamp}</span>
                      </>
                    )}
                    {selectedEvent.snapshot && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[260px]">
                          snapshot: {selectedEvent.snapshot}
                        </span>
                      </>
                    )}
                  </div>

                  <p className="text-sm font-medium text-[#25264A] leading-relaxed bg-[#FFF8EE] p-3.5 rounded-2xl border border-[#EEEAFE]">
                    {selectedEvent.event_summary || 'No event_summary returned for this event.'}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="text-xs space-y-1">
                      <span className="text-[11px] font-semibold text-[#77778A] block">
                        Registered Faces in Event
                      </span>
                      <p className="text-[#25264A] font-medium">
                        {selectedEvent.registered_faces.length > 0
                          ? selectedEvent.registered_faces
                              .map((f) => normalizeRegisteredFace(f).name)
                              .join(', ')
                          : 'None detected'}
                      </p>
                    </div>

                    <div className="text-xs space-y-1">
                      <span className="text-[11px] font-semibold text-[#77778A] block">
                        Strangers in Event
                      </span>
                      <p className="text-[#25264A] font-medium font-mono">
                        {selectedEvent.strangers.length > 0
                          ? selectedEvent.strangers
                              .map((s) => normalizeStranger(s).temp_face_id)
                              .join(', ')
                          : 'None detected'}
                      </p>
                    </div>
                  </div>

                  <details className="rounded-xl border border-[#EEEAFE] bg-white p-3">
                    <summary className="cursor-pointer text-xs font-semibold text-[#3538CD]">
                      Show every field captured for this event
                    </summary>
                    <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-3 text-[11px] leading-relaxed text-slate-100">
                      {JSON.stringify(selectedEvent, null, 2)}
                    </pre>
                  </details>
                </div>

                {(selectedEvent.snapshots?.length ?? 0) > 0 && (
                  <div className="space-y-2 border-t border-[#EEEAFE] pt-4">
                    <div className="text-xs font-semibold text-[#25264A]">
                      Captured snapshots ({selectedEvent.snapshots?.length ?? 0})
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                      {selectedEvent.snapshots?.map((snapshotPath, index) => {
                        const snapshotEvent = { ...selectedEvent, snapshot: snapshotPath };
                        const snapshotSrc = resolveEventSnapshotSrc(
                          apiBaseUrl,
                          session?.session_id ?? '',
                          snapshotEvent
                        );
                        if (!snapshotSrc) return null;
                        return (
                          <a
                            key={`${snapshotPath}-${index}`}
                            href={snapshotSrc}
                            target="_blank"
                            rel="noreferrer"
                            className="overflow-hidden rounded-xl border border-[#EEEAFE] bg-slate-950"
                            title={snapshotPath}
                          >
                            <img
                              loading="lazy"
                              src={snapshotSrc}
                              alt={`Session snapshot ${index + 1}`}
                              className="h-24 w-full object-cover"
                            />
                            <span className="block truncate px-2 py-1.5 text-[10px] text-[#77778A]">
                              Snapshot {index + 1}
                            </span>
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="aspect-video rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE] flex flex-col items-center justify-center text-center p-6 space-y-2">
                <Camera className="w-9 h-9 text-[#3538CD] opacity-60" />
                <p className="text-sm font-bold text-[#25264A]">
                  {isCapturing
                    ? 'Waiting for first backend event...'
                    : 'No Capture Snapshot Selected'}
                </p>
                <p className="text-xs text-[#77778A] max-w-sm">
                  {isCapturing
                    ? 'As the Python backend detects events with YOLO, InsightFace, and Whisper, snapshots will appear here automatically.'
                    : 'Click "Start Capture" above to start a session on your Python computer vision backend.'}
                </p>
              </div>
            )}
          </div>

          {/* Live Event List */}
          <div className="bg-white rounded-3xl border border-[#EEEAFE] p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#EEEAFE]">
              <div>
                <h2 className="text-sm font-bold text-[#25264A]">
                  Live Event List
                </h2>
                <p className="text-[11px] text-[#77778A]">
                  Streaming via WebSocket &amp; incremental <code className="font-mono">GET /events?after=...</code>
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums font-semibold text-[#77778A]">
                {events.length} total
              </span>
            </div>

            {orderedEvents.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <p className="text-sm font-bold text-[#25264A]">
                  {isLoadingEvents ? 'Fetching session events...' : 'No events received yet'}
                </p>
                <p className="text-xs text-[#77778A] max-w-md mx-auto">
                  Events emitted by the Python backend will list their <code className="font-mono">event_id</code>, <code className="font-mono">timestamp</code>, detected faces, <code className="font-mono">audio_transcript</code>, and <code className="font-mono">event_summary</code> here.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                {orderedEvents.map((ev) => {
                  const isSelected = selectedEvent?.event_id === ev.event_id;
                  const regNames = ev.registered_faces.map(
                    (f) => normalizeRegisteredFace(f).name
                  );
                  const strangerIds = ev.strangers.map(
                    (s) => normalizeStranger(s).temp_face_id
                  );

                  return (
                    <button
                      key={ev.event_id}
                      type="button"
                      onClick={() => {
                        setFollowLatest(false);
                        setSelectedEventId(ev.event_id);
                      }}
                      className={`w-full text-left p-4 rounded-2xl border transition-colors cursor-pointer space-y-1.5 ${
                        isSelected
                          ? 'bg-[#EEEAFE]/70 border-[#3538CD]'
                          : 'bg-[#FFF8EE]/70 border-[#EEEAFE] hover:border-[#D9D2FC]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 font-mono tabular-nums">
                          <span className="font-bold text-[#3538CD]">
                            {ev.event_id}
                          </span>
                          {ev.timestamp && (
                            <>
                              <span aria-hidden="true" className="text-[#77778A]">·</span>
                              <span className="text-[#77778A]">{ev.timestamp}</span>
                            </>
                          )}
                        </div>
                        <span className="text-[11px] text-[#77778A]">
                          {ev.snapshot ? 'Snapshot attached' : 'No snapshot'}
                        </span>
                      </div>

                      {ev.snapshot && session?.session_id && (
                        <img
                          loading="lazy"
                          src={resolveEventSnapshotSrc(apiBaseUrl, session.session_id, ev) || undefined}
                          alt={`Thumbnail for ${ev.event_id}`}
                          className="mt-2 h-28 w-full rounded-xl border border-[#EEEAFE] bg-slate-950 object-contain"
                        />
                      )}

                      <p className="text-xs font-semibold text-[#25264A] leading-relaxed">
                        {ev.event_summary || 'Event summary not provided'}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#77778A] pt-0.5">
                        <span>
                          Registered: <strong className="text-[#25264A]">{regNames.length > 0 ? regNames.join(', ') : 'None'}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Strangers: <strong className="font-mono text-[#25264A]">{strangerIds.length > 0 ? strangerIds.join(', ') : 'None'}</strong>
                        </span>
                      </div>

                      {ev.audio_transcript && (
                        <p className="text-[11px] text-[#77778A] italic truncate pt-0.5">
                          Transcript: &ldquo;{ev.audio_transcript}&rdquo;
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right 5 Columns: People, Stranger Registration Form, Transcripts */}
        <div className="lg:col-span-5 space-y-6">
          {/* Registered People & Visible Strangers */}
          <div className="bg-white rounded-3xl border border-[#EEEAFE] p-5 shadow-xs space-y-5">
            <div className="pb-3 border-b border-[#EEEAFE]">
              <h2 className="text-sm font-bold text-[#25264A] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#3538CD]" />
                <span>People &amp; Face Registration</span>
              </h2>
              <p className="text-[11px] text-[#77778A] mt-0.5">
                InsightFace recognition results and keyboard/form registration
              </p>
            </div>

            {/* Registered People List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-[#25264A] flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Registered People</span>
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-[#77778A]">
                  {registeredPeople.length}
                </span>
              </div>

              {registeredPeople.length === 0 ? (
                <p className="text-xs text-[#77778A] bg-[#FFF8EE] p-3 rounded-xl border border-[#EEEAFE]">
                  No registered faces detected in this session yet.
                </p>
              ) : (
                <div className="divide-y divide-[#EEEAFE] border border-[#EEEAFE] rounded-2xl overflow-hidden">
                  {registeredPeople.map((person, idx) => (
                    <div
                      key={`${person.name}-${idx}`}
                      className="px-3.5 py-2.5 bg-[#FFF8EE]/50 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#25264A] truncate">
                          {person.name}
                        </p>
                        <p className="text-[11px] text-[#77778A] truncate">
                          {person.relationship || 'Registered contact'}
                          {person.face_id ? ` · ${person.face_id}` : ''}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-emerald-700 shrink-0">
                        {typeof person.confidence === 'number'
                          ? `${Math.round(person.confidence * 100)}%`
                          : person.source}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Visible Strangers List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-[#25264A] flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-amber-600" />
                  <span>Visible Strangers</span>
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-[#77778A]">
                  {visibleStrangers.length}
                </span>
              </div>

              {visibleStrangers.length === 0 ? (
                <p className="text-xs text-[#77778A] bg-[#FFF8EE] p-3 rounded-xl border border-[#EEEAFE]">
                  No unregistered strangers detected in current events.
                </p>
              ) : (
                <div className="space-y-2">
                  {visibleStrangers.map((stranger) => {
                    const isAlreadyRegistered = registeredTempIds.has(
                      stranger.temp_face_id
                    );
                    const isSelectedForForm =
                      tempFaceIdInput === stranger.temp_face_id;

                    return (
                      <div
                        key={stranger.temp_face_id}
                        className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs ${
                          isSelectedForForm
                            ? 'bg-[#EEEAFE] border-[#3538CD]'
                            : 'bg-[#FFF8EE] border-[#EEEAFE]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-[#25264A] truncate">
                            {stranger.temp_face_id}
                          </p>
                          <p className="text-[11px] text-[#77778A] font-mono tabular-nums">
                            {stranger.lastEventId}
                            {stranger.lastTimestamp
                              ? ` · ${stranger.lastTimestamp}`
                              : ''}
                          </p>
                        </div>

                        {isAlreadyRegistered ? (
                          <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                            Submitted
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectStrangerForForm(stranger.temp_face_id)
                            }
                            className="px-3 py-1.5 bg-[#3538CD] hover:bg-[#292B9E] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Select to Register
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Keyboard / Form-Based Stranger Registration */}
            <form
              onSubmit={handleRegisterSubmit}
              className="pt-4 border-t border-[#EEEAFE] space-y-3"
            >
              <div>
                <h3 className="text-xs font-bold text-[#25264A]">
                  Register Visible Stranger
                </h3>
                <p className="text-[11px] text-[#77778A] mt-0.5">
                  Keyboard &amp; form registration only (<code className="font-mono">POST /api/faces/register</code>). Voice transcripts do not trigger registration.
                </p>
              </div>

              <div className="space-y-2.5 text-xs">
                <div>
                  <label
                    htmlFor="reg-temp-face-id"
                    className="block text-[11px] font-semibold text-[#77778A] mb-1"
                  >
                    Temporary Face ID (e.g. STRANGER_01)
                  </label>
                  <input
                    id="reg-temp-face-id"
                    type="text"
                    required
                    value={tempFaceIdInput}
                    onChange={(e) => setTempFaceIdInput(e.target.value)}
                    placeholder="STRANGER_01"
                    className="w-full px-3 py-2.5 bg-[#FFF8EE] border border-[#EEEAFE] rounded-xl text-xs font-mono text-[#25264A] placeholder-[#77778A] focus:outline-hidden focus:border-[#3538CD]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-person-name"
                    className="block text-[11px] font-semibold text-[#77778A] mb-1"
                  >
                    Full Name
                  </label>
                  <input
                    id="reg-person-name"
                    type="text"
                    required
                    value={personNameInput}
                    onChange={(e) => setPersonNameInput(e.target.value)}
                    placeholder="e.g. Sarah Mhaske"
                    className="w-full px-3 py-2.5 bg-[#FFF8EE] border border-[#EEEAFE] rounded-xl text-xs text-[#25264A] placeholder-[#77778A] focus:outline-hidden focus:border-[#3538CD]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-relationship"
                    className="block text-[11px] font-semibold text-[#77778A] mb-1"
                  >
                    Relationship
                  </label>
                  <input
                    id="reg-relationship"
                    type="text"
                    required
                    value={relationshipInput}
                    onChange={(e) => setRelationshipInput(e.target.value)}
                    placeholder="e.g. Daughter, Caregiver, Neighbor"
                    className="w-full px-3 py-2.5 bg-[#FFF8EE] border border-[#EEEAFE] rounded-xl text-xs text-[#25264A] placeholder-[#77778A] focus:outline-hidden focus:border-[#3538CD]"
                  />
                </div>
              </div>

              {registerError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{registerError}</span>
                </div>
              )}

              {registerSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{registerSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={
                  registeringFace ||
                  !tempFaceIdInput.trim() ||
                  !personNameInput.trim() ||
                  !relationshipInput.trim()
                }
                className="w-full py-2.5 min-h-[44px] bg-[#3538CD] hover:bg-[#292B9E] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-colors cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {registeringFace ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>
                  {registeringFace ? 'Registering Face...' : 'Register Stranger'}
                </span>
              </button>
            </form>
          </div>

          {/* Read-Only Whisper Audio Transcripts */}
          <div className="bg-white rounded-3xl border border-[#EEEAFE] p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#EEEAFE]">
              <div>
                <h2 className="text-sm font-bold text-[#25264A] flex items-center gap-2">
                  <MessageSquareText className="w-4 h-4 text-[#3538CD]" />
                  <span>Audio Transcripts</span>
                </h2>
                <p className="text-[11px] text-[#77778A] mt-0.5">
                  Display-only Whisper transcripts from backend events
                </p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[#77778A]">
                {transcriptEntries.length}
              </span>
            </div>

            {transcriptEntries.length === 0 ? (
              <p className="text-xs text-[#77778A] text-center py-6 bg-[#FFF8EE] rounded-2xl border border-[#EEEAFE]">
                No spoken audio transcripts received yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {transcriptEntries.map((item) => (
                  <div
                    key={`tr-${item.event_id}`}
                    className="p-3 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE] space-y-1 text-xs"
                  >
                    <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#77778A]">
                      <span className="font-bold text-[#3538CD]">
                        {item.event_id}
                      </span>
                      {item.timestamp && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.timestamp}</span>
                        </>
                      )}
                    </div>
                    <p className="text-[#25264A] leading-relaxed">
                      &ldquo;{item.audio_transcript}&rdquo;
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Final Session Summary Panel */}
      <div className="bg-white rounded-3xl border border-[#EEEAFE] p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EEEAFE]">
          <div>
            <h2 className="text-sm font-bold text-[#25264A] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#3538CD]" />
              <span>Session Status &amp; Final Summary</span>
            </h2>
            <p className="text-[11px] text-[#77778A] mt-0.5">
              Retrieved from <code className="font-mono">DELETE /api/sessions/{'{session_id}'}</code> and <code className="font-mono">GET /api/sessions/{'{session_id}'}</code>
            </p>
          </div>

          {session?.session_id && (
            <button
              type="button"
              onClick={refreshSessionStatus}
              disabled={isLoadingSession}
              className="px-3.5 py-2 min-h-[40px] bg-[#FFF8EE] hover:bg-[#EEEAFE] text-[#25264A] border border-[#EEEAFE] text-xs font-semibold rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingSession ? 'animate-spin text-[#3538CD]' : ''}`} />
              <span>Check Session Summary</span>
            </button>
          )}
        </div>

        {!session ? (
          <p className="text-xs text-[#77778A] bg-[#FFF8EE] p-4 rounded-2xl border border-[#EEEAFE]">
            Start a capture session to view live session metadata, and stop the session to generate and display the final session summary from the Python backend.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#77778A] font-mono tabular-nums">
              <span>
                session_id: <strong className="text-[#25264A]">{session.session_id}</strong>
              </span>
              {session.status && (
                <span>
                  status: <strong className="text-[#25264A]">{session.status}</strong>
                </span>
              )}
              {session.started_at && (
                <span>
                  started: <strong className="text-[#25264A]">{session.started_at}</strong>
                </span>
              )}
              {session.ended_at && (
                <span>
                  ended: <strong className="text-[#25264A]">{session.ended_at}</strong>
                </span>
              )}
              {typeof session.duration_seconds === 'number' && (
                <span>
                  duration: <strong className="text-[#25264A]">{Math.round(session.duration_seconds)} sec</strong>
                </span>
              )}
              {typeof session.event_count === 'number' && (
                <span>
                  event_count: <strong className="text-[#25264A]">{session.event_count}</strong>
                </span>
              )}
            </div>

            {isLoadingSession ? (
              <div className="p-4 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE] flex items-center gap-2 text-xs text-[#77778A]">
                <Loader2 className="w-4 h-4 animate-spin text-[#3538CD]" />
                <span>Loading session status and summary from backend...</span>
              </div>
            ) : finalSummaryText ? (
              <div className="p-4 rounded-2xl bg-[#FFF8EE] border border-[#D9D2FC] text-sm text-[#25264A] leading-relaxed">
                {finalSummaryText}
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE] text-xs text-[#77778A]">
                {captureState === 'active'
                  ? 'Session is currently capturing. Click "Stop Capture" to finalize the session and retrieve the final summary.'
                  : 'No summary text was returned by GET /api/sessions/{session_id} yet.'}
              </div>
            )}

            {session.audio_recording && (
              <div className="rounded-2xl border border-[#EEEAFE] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#25264A]">Session audio recording</p>
                    <p className="mt-1 text-[11px] font-mono text-[#77778A] break-all">
                      {session.audio_recording}
                    </p>
                  </div>
                  <a
                    href={buildHttpUrl(apiBaseUrl, `/api/sessions/${encodeURIComponent(session.session_id)}/audio`)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#EEEAFE] px-3 py-2 text-xs font-bold text-[#3538CD]"
                  >
                    <Download className="h-3.5 w-3.5" /> Download WAV
                  </a>
                </div>
                <audio
                  controls
                  preload="metadata"
                  className="w-full"
                  src={buildHttpUrl(apiBaseUrl, `/api/sessions/${encodeURIComponent(session.session_id)}/audio`)}
                >
                  Your browser does not support audio playback.
                </audio>
              </div>
            )}

            {['stopped', 'failed', 'finalized', 'completed', 'ended'].includes((session.status || '').toLowerCase()) && (
              <a
                href={buildHttpUrl(apiBaseUrl, `/api/sessions/${encodeURIComponent(session.session_id)}/export`)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#25264A] px-3.5 py-2.5 text-xs font-bold text-white"
              >
                <Download className="h-3.5 w-3.5" /> Download all session data (JSON)
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
