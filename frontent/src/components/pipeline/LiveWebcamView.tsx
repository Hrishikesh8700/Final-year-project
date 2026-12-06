import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import { Camera, Volume2, AlertCircle, Aperture, Trash2, Download, Glasses, Circle, Square } from 'lucide-react';
import { YoloDetection } from '../../services/pipelineService';

export type CaptureSourceMode = 'webcam' | 'smart-glasses';

export interface SnapshotItem {
  url: string;
  capturedAt: string;
  dimensions: string;
}

export interface LiveWebcamViewHandle {
  captureFrame: () => string | null;
  startStream: () => Promise<boolean>;
  stopStream: () => void;
  clearSnapshot: () => void;
  videoElement: HTMLVideoElement | null;
  canvasElement: HTMLCanvasElement | null;
  isStreaming: boolean;
  audioLevel: number;
  capturedSnapshot: SnapshotItem | null;
}

export interface LiveWebcamViewProps {
  onStreamInit?: (stream: MediaStream | null) => void;
  onStreamStop?: () => void;
  onError?: (errorMessage: string) => void;
  onSnapshotCapture?: (snapshot: SnapshotItem) => void;
  onDevicesDiscovered?: (devices: {
    videoInputs: MediaDeviceInfo[];
    audioInputs: MediaDeviceInfo[];
  }) => void;
  onSwitchToWebcam?: () => void;
  sourceMode?: CaptureSourceMode;
  selectedVideoDeviceId?: string;
  selectedAudioDeviceId?: string;
  smartGlassesStreamUrl?: string;
  detections?: YoloDetection[];
  residentName?: string;
  showOverlay?: boolean;
  autoStart?: boolean;
  className?: string;
}

export const LiveWebcamView = forwardRef<LiveWebcamViewHandle, LiveWebcamViewProps>(
  (
    {
      onStreamInit,
      onStreamStop,
      onError,
      onSnapshotCapture,
      onDevicesDiscovered,
      onSwitchToWebcam,
      sourceMode = 'webcam',
      selectedVideoDeviceId,
      selectedAudioDeviceId,
      smartGlassesStreamUrl = '',
      detections = [],
      residentName = 'Hrishikesh Mhaske',
      showOverlay = true,
      autoStart = false,
      className = '',
    },
    ref
  ) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const smartImgRef = useRef<HTMLImageElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const glassesWsRef = useRef<WebSocket | null>(null);

    const [isStreaming, setIsStreaming] = useState(false);
    const [hasAudioTrack, setHasAudioTrack] = useState(false);
    const [isGlassesImageStream, setIsGlassesImageStream] = useState(false);
    const [glassesFrameSrc, setGlassesFrameSrc] = useState<string | null>(null);
    const [audioLevel, setAudioLevel] = useState(0);
    const [streamResolution, setStreamResolution] = useState<string>('1280x720');
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [capturedSnapshot, setCapturedSnapshot] = useState<SnapshotItem | null>(null);
    const [isRecordingClip, setIsRecordingClip] = useState(false);
    const [recordingSeconds, setRecordingSeconds] = useState(0);
    const [recordedClip, setRecordedClip] = useState<{
      url: string;
      durationSec: number;
      hasAudio: boolean;
      mimeType: string;
    } | null>(null);

    const audioContextRef = useRef<AudioContext | null>(null);
    const analyserRef = useRef<AnalyserNode | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const recordedChunksRef = useRef<Blob[]>([]);
    const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const recordingDurationRef = useRef<number>(0);

    const refreshDevices = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        onDevicesDiscovered?.({
          videoInputs: all.filter((d) => d.kind === 'videoinput'),
          audioInputs: all.filter((d) => d.kind === 'audioinput'),
        });
      } catch {
        // ignore enumeration failure
      }
    };

    // Initialize browser webcam/mic or Smart Glasses stream
    const startStream = async (): Promise<boolean> => {
      setErrorMessage(null);

      // Smart Glasses External Stream Mode (WebSocket / MJPEG Bridge)
      if (sourceMode === 'smart-glasses' && smartGlassesStreamUrl.trim()) {
        const trimmedUrl = smartGlassesStreamUrl.trim();
        try {
          if (trimmedUrl.startsWith('ws://') || trimmedUrl.startsWith('wss://')) {
            const ws = new WebSocket(trimmedUrl);
            glassesWsRef.current = ws;

            return await new Promise<boolean>((resolve) => {
              ws.onopen = () => {
                setIsGlassesImageStream(true);
                setIsStreaming(true);
                setStreamResolution('Smart Glasses WS');
                onStreamInit?.(null);
                resolve(true);
              };
              ws.onmessage = (evt) => {
                if (typeof evt.data === 'string') {
                  const src = evt.data.startsWith('data:image')
                    ? evt.data
                    : `data:image/jpeg;base64,${evt.data}`;
                  setGlassesFrameSrc(src);
                }
              };
              ws.onerror = () => {
                const msg = 'Unable to connect to the Smart Glasses stream URL.';
                setErrorMessage(msg);
                onError?.(msg);
                resolve(false);
              };
              ws.onclose = () => {
                setIsStreaming(false);
                setIsGlassesImageStream(false);
                onStreamStop?.();
              };
            });
          } else {
            // HTTP MJPEG / image feed
            setGlassesFrameSrc(trimmedUrl);
            setIsGlassesImageStream(true);
            setIsStreaming(true);
            setStreamResolution('Smart Glasses Feed');
            onStreamInit?.(null);
            return true;
          }
        } catch (err: any) {
          const msg = err?.message || 'Unable to open Smart Glasses stream.';
          setErrorMessage(msg);
          onError?.(msg);
          return false;
        }
      }

      // Standard Browser MediaStream (Webcam today, or paired Bluetooth/UVC Smart Glasses)
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Camera access is not supported in this browser environment.');
        }

        const videoConstraints: MediaTrackConstraints = selectedVideoDeviceId
          ? {
              deviceId: { exact: selectedVideoDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              facingMode: sourceMode === 'smart-glasses' ? 'environment' : 'user',
            };

        const audioConstraints: boolean | MediaTrackConstraints = selectedAudioDeviceId
          ? { deviceId: { exact: selectedAudioDeviceId } }
          : true;

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: audioConstraints,
          });
        } catch {
          // Gracefully fallback to video-only if audio capture is unavailable or blocked
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false,
          });
        }

        streamRef.current = stream;
        setIsGlassesImageStream(false);

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();

          const videoTrack = stream.getVideoTracks()[0];
          if (videoTrack) {
            const settings = videoTrack.getSettings();
            if (settings.width && settings.height) {
              setStreamResolution(`${settings.width}x${settings.height}`);
            }
          }

          const audioTracks = stream.getAudioTracks();
          const micPresent = audioTracks.length > 0;
          setHasAudioTrack(micPresent);
          setIsStreaming(true);
          onStreamInit?.(stream);
          await refreshDevices();

          // Audio Analyser for live RMS mic level visualization
          if (micPresent) {
            try {
              const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
              const audioCtx = new AudioCtx();
              if (audioCtx.state === 'suspended') {
                await audioCtx.resume();
              }
              const analyser = audioCtx.createAnalyser();
              const source = audioCtx.createMediaStreamSource(stream);
              source.connect(analyser);
              analyser.fftSize = 256;

              audioContextRef.current = audioCtx;
              analyserRef.current = analyser;

              const dataArray = new Uint8Array(analyser.fftSize);
              const updateAudio = () => {
                if (analyserRef.current) {
                  analyserRef.current.getByteTimeDomainData(dataArray);
                  let sumSq = 0;
                  for (let i = 0; i < dataArray.length; i++) {
                    const normalized = (dataArray[i] - 128) / 128;
                    sumSq += normalized * normalized;
                  }
                  const rms = Math.sqrt(sumSq / dataArray.length);
                  setAudioLevel(Math.min(100, Math.round(rms * 350)));
                  animationFrameRef.current = requestAnimationFrame(updateAudio);
                }
              };
              updateAudio();
            } catch (audioErr) {
              console.warn('Audio metering context note:', audioErr);
            }
          } else {
            setErrorMessage(
              'Camera is active without microphone access. Allow microphone permission in browser site settings to record audio.'
            );
          }

          return true;
        }
        return false;
      } catch (err: any) {
        console.warn('LiveWebcamView initialization note:', err);
        const msg =
          err.name === 'NotAllowedError'
            ? 'Camera or microphone access was denied. Allow access in your browser site settings to stream live video and audio.'
            : err.message || 'Unable to access browser camera.';
        setErrorMessage(msg);
        onError?.(msg);
        return false;
      }
    };

    const stopClipRecording = () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setIsRecordingClip(false);
    };

    const startClipRecording = () => {
      if (!streamRef.current) {
        setErrorMessage('Start the live camera & mic stream before recording a clip.');
        return;
      }
      if (typeof MediaRecorder === 'undefined') {
        setErrorMessage('MediaRecorder is not supported in this browser.');
        return;
      }

      if (recordedClip?.url) {
        URL.revokeObjectURL(recordedClip.url);
        setRecordedClip(null);
      }

      const preferredTypes = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4',
      ];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';

      try {
        const recorder = mimeType
          ? new MediaRecorder(streamRef.current, { mimeType })
          : new MediaRecorder(streamRef.current);
        recordedChunksRef.current = [];
        recordingDurationRef.current = 0;
        setRecordingSeconds(0);

        recorder.ondataavailable = (evt) => {
          if (evt.data && evt.data.size > 0) {
            recordedChunksRef.current.push(evt.data);
          }
        };

        recorder.onstop = () => {
          const finalType = recorder.mimeType || mimeType || 'video/webm';
          const blob = new Blob(recordedChunksRef.current, { type: finalType });
          const url = URL.createObjectURL(blob);
          setRecordedClip({
            url,
            durationSec: Math.max(1, recordingDurationRef.current),
            hasAudio: hasAudioTrack,
            mimeType: finalType,
          });
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
        setIsRecordingClip(true);

        recordingTimerRef.current = setInterval(() => {
          recordingDurationRef.current += 1;
          setRecordingSeconds(recordingDurationRef.current);
        }, 1000);
      } catch (err: any) {
        setErrorMessage(err?.message || 'Unable to start recording clip.');
      }
    };

    const clearRecordedClip = () => {
      if (recordedClip?.url) {
        URL.revokeObjectURL(recordedClip.url);
      }
      setRecordedClip(null);
    };

    // Stop and cleanup active stream
    const stopStream = () => {
      stopClipRecording();
      if (glassesWsRef.current) {
        glassesWsRef.current.close();
        glassesWsRef.current = null;
      }
      setGlassesFrameSrc(null);
      setIsGlassesImageStream(false);

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
      setIsStreaming(false);
      setHasAudioTrack(false);
      setAudioLevel(0);
      onStreamStop?.();
    };

    // Capture single snapshot frame from either active <video> or Smart Glasses <img> stream
    const captureFrame = (): string | null => {
      if (!canvasRef.current || !isStreaming) {
        return null;
      }
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      if (isGlassesImageStream && smartImgRef.current) {
        const img = smartImgRef.current;
        const width = img.naturalWidth || 640;
        const height = img.naturalHeight || 360;
        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);
        return canvas.toDataURL('image/jpeg', 0.9);
      }

      if (!videoRef.current) return null;
      const video = videoRef.current;
      const width = video.videoWidth || 640;
      const height = video.videoHeight || 360;
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(video, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', 0.9);
    };

    const handleCaptureSnapshot = () => {
      const dataUrl = captureFrame();
      if (!dataUrl) {
        setErrorMessage('Start the live camera stream before capturing a snapshot.');
        return;
      }

      const width = isGlassesImageStream
        ? smartImgRef.current?.naturalWidth || 640
        : videoRef.current?.videoWidth || 640;
      const height = isGlassesImageStream
        ? smartImgRef.current?.naturalHeight || 360
        : videoRef.current?.videoHeight || 360;
      const snapshot: SnapshotItem = {
        url: dataUrl,
        capturedAt: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        dimensions: `${width}x${height}`,
      };

      setCapturedSnapshot(snapshot);
      onSnapshotCapture?.(snapshot);
    };

    const clearSnapshot = () => {
      setCapturedSnapshot(null);
    };

    useImperativeHandle(ref, () => ({
      captureFrame,
      startStream,
      stopStream,
      clearSnapshot,
      videoElement: videoRef.current,
      canvasElement: canvasRef.current,
      isStreaming,
      audioLevel,
      capturedSnapshot,
    }));

    useEffect(() => {
      refreshDevices();
      if (autoStart) {
        startStream();
      }
      return () => {
        stopStream();
      };
    }, []);

    return (
      <div className={`space-y-3 ${className}`}>
        {/* Video Viewport */}
        <div className="relative bg-slate-950 rounded-3xl overflow-hidden aspect-video border border-[#EEEAFE] shadow-md flex items-center justify-center">
          {/* HTML5 Video Preview Element */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover transition-opacity duration-300 ${
              isStreaming && !isGlassesImageStream
                ? 'opacity-100'
                : 'opacity-0 absolute pointer-events-none'
            }`}
          />

          {/* Smart Glasses Image/MJPEG/WebSocket Frame Stream */}
          {isStreaming && isGlassesImageStream && glassesFrameSrc && (
            <img
              ref={smartImgRef}
              src={glassesFrameSrc}
              alt="Smart Glasses real-time video stream"
              crossOrigin="anonymous"
              className="w-full h-full object-cover"
            />
          )}

          {/* Hidden Canvas Element for Snapshot Capture */}
          <canvas ref={canvasRef} className="hidden" />

          {/* Inactive Standby Fallback UI */}
          {!isStreaming && (
            <div className="text-center p-6 sm:p-8 text-slate-300 max-w-md">
              <div className="w-16 h-16 rounded-3xl bg-slate-900 border border-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3 shadow-inner">
                {sourceMode === 'smart-glasses' ? (
                  <Glasses className="w-8 h-8 text-[#8C8FF8]" />
                ) : (
                  <Camera className="w-8 h-8" />
                )}
              </div>
              <h3 className="text-sm font-bold text-white mb-1">
                {sourceMode === 'smart-glasses'
                  ? 'Smart Glasses Stream Ready'
                  : 'Memory Camera Inactive'}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed mb-4">
                {sourceMode === 'smart-glasses'
                  ? `Enter a Smart Glasses companion stream URL or select your paired glasses camera/mic in device settings. Until glasses are paired, use your webcam for ${residentName}.`
                  : `Start your webcam stream to preview live video and capture first-person memory snapshots for ${residentName}.`}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={startStream}
                  className="px-5 py-2.5 min-h-[44px] bg-[#3538CD] hover:bg-[#292B9E] text-white text-xs font-bold rounded-2xl transition-all shadow-md cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
                >
                  {sourceMode === 'smart-glasses' ? (
                    <Glasses className="w-4 h-4" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                  <span>
                    {sourceMode === 'smart-glasses'
                      ? 'Connect Smart Glasses'
                      : 'Start Live Webcam'}
                  </span>
                </button>
                {sourceMode === 'smart-glasses' && onSwitchToWebcam && (
                  <button
                    type="button"
                    onClick={onSwitchToWebcam}
                    className="px-4 py-2.5 min-h-[44px] bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-2xl transition-all cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Use Webcam Instead</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Detection Bounding Boxes (rendered only when supplied by backend) */}
          {isStreaming && showOverlay && detections.length > 0 && (
            <div className="absolute inset-0 pointer-events-none p-4">
              {detections.map((det, idx) => (
                <div
                  key={`${det.label}-${idx}`}
                  className="absolute border-2 border-[#3538CD] rounded-xl bg-[#3538CD]/5"
                  style={{
                    left: `${det.bbox[0]}%`,
                    top: `${det.bbox[1]}%`,
                    width: `${det.bbox[2]}%`,
                    height: `${det.bbox[3]}%`,
                  }}
                >
                  <span className="absolute -top-6 left-0 bg-[#3538CD] text-white font-mono text-[10px] font-bold px-2 py-0.5 rounded shadow-sm whitespace-nowrap">
                    {det.label} ({Math.round(det.confidence * 100)}%)
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Top Stream Telemetry */}
          <div className="absolute top-4 left-4 flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold tracking-tight ${
                isStreaming ? 'bg-emerald-600 text-white' : 'bg-slate-900/90 text-slate-300 border border-slate-800'
              }`}
            >
              {isStreaming && <span className="w-2 h-2 rounded-full bg-white animate-pulse" />}
              <span>
                {isStreaming
                  ? sourceMode === 'smart-glasses'
                    ? 'SMART GLASSES LIVE'
                    : 'LIVE WEBCAM'
                  : 'CAMERA OFF'}
              </span>
            </span>

            {isStreaming && (
              <span className="bg-black/65 backdrop-blur-md text-white text-[11px] px-2.5 py-1 rounded-xl font-mono tabular-nums border border-white/10">
                {streamResolution}
              </span>
            )}
          </div>

          {/* Bottom Audio Visualizer Bar */}
          {isStreaming && (
            <div className="absolute bottom-4 left-4 right-4 bg-black/65 backdrop-blur-md px-3 py-2 rounded-2xl flex items-center gap-3 text-white text-xs border border-white/10">
              <Volume2
                className={`w-4 h-4 shrink-0 ${
                  hasAudioTrack ? 'text-emerald-400' : 'text-amber-400'
                }`}
              />
              <div className="flex-1 bg-white/20 h-2 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 rounded-full ${
                    hasAudioTrack ? 'bg-emerald-400' : 'bg-amber-400/50'
                  }`}
                  style={{ width: `${hasAudioTrack ? Math.max(6, audioLevel) : 0}%` }}
                />
              </div>
              <span className="font-mono tabular-nums text-[10px] shrink-0 text-slate-200">
                {hasAudioTrack ? `${audioLevel}% Mic Level` : 'No Mic Audio'}
              </span>
            </div>
          )}

          {/* Error Toast Notification */}
          {errorMessage && (
            <div className="absolute bottom-4 left-4 right-4 bg-amber-950/95 border border-amber-500/40 text-amber-100 text-xs p-3 rounded-2xl flex items-center justify-between gap-2 z-10 backdrop-blur-md">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="truncate">{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-[11px] font-bold text-amber-300 hover:text-white shrink-0 ml-2 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        {/* Capture Snapshot & Record Audio+Video Clip Control Strip */}
        <div className="bg-white rounded-2xl border border-[#EEEAFE] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#77778A]">
            {isRecordingClip
              ? `Recording video & audio clip (${recordingSeconds}s)...`
              : isStreaming
                ? 'Stream ready — capture a frame or record a video + audio clip.'
                : 'Start the live camera to capture snapshots or record clips.'}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isGlassesImageStream && (
              <button
                type="button"
                onClick={isRecordingClip ? stopClipRecording : startClipRecording}
                disabled={!isStreaming}
                className={`px-4 py-2.5 min-h-[44px] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-xs font-bold rounded-xl transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0 shadow-xs ${
                  isRecordingClip
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-[#25264A] hover:bg-[#1a1b35] text-white'
                }`}
              >
                {isRecordingClip ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span className="font-mono tabular-nums">Stop ({recordingSeconds}s)</span>
                  </>
                ) : (
                  <>
                    <Circle className="w-3.5 h-3.5 fill-rose-400 text-rose-400" />
                    <span>Record Video + Audio</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleCaptureSnapshot}
              disabled={!isStreaming}
              className="px-4 py-2.5 min-h-[44px] bg-[#3538CD] hover:bg-[#292B9E] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0 shadow-xs"
            >
              <Aperture className="w-4 h-4" />
              <span>Capture Snapshot</span>
            </button>
          </div>
        </div>

        {/* Recorded Video + Audio Clip Preview */}
        {recordedClip && (
          <div className="bg-white rounded-2xl border border-[#D9D2FC] p-4 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#25264A]">
                  Recorded Clip ({recordedClip.durationSec}s)
                </p>
                <p className="text-[11px] text-[#77778A]">
                  {recordedClip.hasAudio
                    ? 'Video and microphone audio recorded — press play to verify.'
                    : 'Video recorded without microphone audio.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={recordedClip.url}
                  download={`memory-clip-${Date.now()}.webm`}
                  className="px-3 py-2 min-h-[40px] bg-[#EEEAFE] hover:bg-[#D9D2FC] text-[#3538CD] text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Clip</span>
                </a>
                <button
                  type="button"
                  onClick={clearRecordedClip}
                  className="px-3 py-2 min-h-[40px] bg-[#FFF8EE] hover:bg-rose-50 text-[#77778A] hover:text-rose-700 border border-[#EEEAFE] text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
            <video
              src={recordedClip.url}
              controls
              playsInline
              className="w-full max-h-64 rounded-xl bg-slate-950 border border-[#EEEAFE]"
            />
          </div>
        )}

        {/* Static Captured Snapshot Thumbnail Preview */}
        {capturedSnapshot && (
          <div className="bg-white rounded-2xl border border-[#D9D2FC] p-4 flex flex-col sm:flex-row items-start sm:items-center gap-4 shadow-xs">
            <div className="w-full sm:w-44 aspect-video rounded-xl overflow-hidden bg-slate-900 border border-[#EEEAFE] shrink-0">
              <img
                src={capturedSnapshot.url}
                alt={`Captured snapshot at ${capturedSnapshot.capturedAt}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="flex-1 min-w-0 space-y-1">
              <p className="text-xs font-bold text-[#25264A]">Captured Video Frame Thumbnail</p>
              <p className="text-xs text-[#77778A] font-mono tabular-nums">
                {capturedSnapshot.capturedAt} · {capturedSnapshot.dimensions}
              </p>
              <p className="text-xs text-[#77778A]">
                Static JPEG frame extracted from the active camera stream.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <a
                href={capturedSnapshot.url}
                download={`snapshot-${Date.now()}.jpg`}
                className="px-3 py-2 min-h-[40px] bg-[#EEEAFE] hover:bg-[#D9D2FC] text-[#3538CD] text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
              <button
                type="button"
                onClick={clearSnapshot}
                aria-label="Clear snapshot"
                className="px-3 py-2 min-h-[40px] bg-[#FFF8EE] hover:bg-rose-50 text-[#77778A] hover:text-rose-700 border border-[#EEEAFE] text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);

LiveWebcamView.displayName = 'LiveWebcamView';
