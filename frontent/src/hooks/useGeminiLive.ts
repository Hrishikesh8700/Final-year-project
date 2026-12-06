import { useState, useRef, useCallback, useEffect } from 'react';

export type LiveConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error';

export interface LiveTranscriptEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  isFinal?: boolean;
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  const bytes = new Uint8Array(int16.buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(len / 2);
  const buffer = new ArrayBuffer(sampleCount * 4);
  const float32 = new Float32Array(buffer);
  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true);
    float32[i] = int16 / 32768.0;
  }
  return float32;
}

export interface UseGeminiLiveOptions {
  systemInstruction?: string;
}

export function useGeminiLive(options: UseGeminiLiveOptions = {}) {
  const [status, setStatus] = useState<LiveConnectionStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isModelSpeaking, setIsModelSpeaking] = useState(false);
  const [micVolume, setMicVolume] = useState(0);
  const [transcripts, setTranscripts] = useState<LiveTranscriptEntry[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const statusRef = useRef<LiveConnectionStatus>('idle');
  const isMutedRef = useRef<boolean>(false);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const systemInstructionRef = useRef<string | undefined>(options.systemInstruction);

  useEffect(() => {
    systemInstructionRef.current = options.systemInstruction;
  }, [options.systemInstruction]);

  const stopAllPlayback = useCallback(() => {
    activeSourcesRef.current.forEach((source) => {
      try {
        source.stop();
      } catch {
        // already stopped
      }
    });
    activeSourcesRef.current = [];
    nextStartTimeRef.current = 0;
    setIsModelSpeaking(false);
  }, []);

  const appendTranscriptChunk = useCallback((role: 'user' | 'assistant', chunk: string) => {
    const trimmed = chunk;
    if (!trimmed.trim()) return;
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    setTranscripts((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role && !last.isFinal) {
        const needsSpace =
          last.text.length > 0 &&
          !/[\s\n]$/.test(last.text) &&
          !/^[\s.,!?;:'")]/.test(trimmed);
        const updated = {
          ...last,
          text: `${last.text}${needsSpace ? ' ' : ''}${trimmed.trimStart()}`,
        };
        return [...prev.slice(0, -1), updated];
      }
      return [
        ...prev,
        {
          id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role,
          text: trimmed.trimStart(),
          timestamp: now,
          isFinal: false,
        },
      ];
    });
  }, []);

  const finalizeActiveTurns = useCallback(() => {
    setTranscripts((prev) =>
      prev.map((item) => (item.isFinal ? item : { ...item, isFinal: true }))
    );
  }, []);

  const playAudioChunk = useCallback((base64Pcm: string) => {
    try {
      let outputCtx = outputAudioCtxRef.current;
      if (!outputCtx || outputCtx.state === 'closed') {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        outputCtx = new AudioCtx({ sampleRate: 24000 });
        outputAudioCtxRef.current = outputCtx;
      }

      if (outputCtx.state === 'suspended') {
        outputCtx.resume().catch(() => {});
      }

      const float32 = base64ToFloat32(base64Pcm);
      if (float32.length === 0) return;

      const audioBuffer = outputCtx.createBuffer(1, float32.length, 24000);
      audioBuffer.copyToChannel(float32, 0);

      const source = outputCtx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(outputCtx.destination);

      const startTime = Math.max(outputCtx.currentTime, nextStartTimeRef.current);
      source.start(startTime);
      nextStartTimeRef.current = startTime + audioBuffer.duration;
      setIsModelSpeaking(true);

      activeSourcesRef.current.push(source);
      source.onended = () => {
        activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
        if (activeSourcesRef.current.length === 0) {
          setIsModelSpeaking(false);
        }
      };
    } catch (err) {
      console.warn('Audio playback error:', err);
    }
  }, []);

  const cleanupMediaAndSocket = useCallback(() => {
    stopAllPlayback();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }

    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }

    setMicVolume(0);
  }, [stopAllPlayback]);

  const disconnect = useCallback(() => {
    cleanupMediaAndSocket();
    finalizeActiveTurns();
    statusRef.current = 'idle';
    setStatus('idle');
  }, [cleanupMediaAndSocket, finalizeActiveTurns]);

  const connect = useCallback(
    async (customSystemInstruction?: string, audioDeviceId?: string) => {
      if (statusRef.current === 'connecting' || statusRef.current === 'connected') {
        return;
      }

      setError(null);
      statusRef.current = 'connecting';
      setStatus('connecting');

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Microphone audio capture is not supported in this browser.');
        }

        let micStream: MediaStream;
        try {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: audioDeviceId
              ? {
                  deviceId: { exact: audioDeviceId },
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                }
              : {
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                },
          });
        } catch (deviceErr) {
          if (audioDeviceId) {
            micStream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            });
          } else {
            throw deviceErr;
          }
        }
        micStreamRef.current = micStream;

        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const inputCtx = new AudioCtx({ sampleRate: 16000 });
        if (inputCtx.state === 'suspended') {
          await inputCtx.resume();
        }
        inputAudioCtxRef.current = inputCtx;

        const outputCtx = new AudioCtx({ sampleRate: 24000 });
        if (outputCtx.state === 'suspended') {
          await outputCtx.resume();
        }
        outputAudioCtxRef.current = outputCtx;

        const source = inputCtx.createMediaStreamSource(micStream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${wsProtocol}//${window.location.host}/api/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'setup',
              systemInstruction: customSystemInstruction || systemInstructionRef.current,
            })
          );
        };

        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);

            if (payload.type === 'open') {
              statusRef.current = 'connected';
              setStatus('connected');
            } else if (payload.type === 'audio' && payload.data) {
              playAudioChunk(payload.data);
            } else if (payload.type === 'input_transcription' && payload.text) {
              appendTranscriptChunk('user', payload.text);
            } else if (payload.type === 'output_transcription' && payload.text) {
              appendTranscriptChunk('assistant', payload.text);
            } else if (payload.type === 'interrupted') {
              stopAllPlayback();
              finalizeActiveTurns();
            } else if (payload.type === 'turn_complete') {
              finalizeActiveTurns();
            } else if (payload.type === 'error') {
              const msg = payload.error || 'Voice assistant encountered an error.';
              setError(msg);
              statusRef.current = 'error';
              setStatus('error');
              cleanupMediaAndSocket();
            } else if (payload.type === 'close') {
              if (statusRef.current !== 'error') {
                statusRef.current = 'idle';
                setStatus('idle');
              }
              finalizeActiveTurns();
              cleanupMediaAndSocket();
            }
          } catch (err) {
            console.warn('Failed to parse Live WebSocket payload:', err);
          }
        };

        ws.onerror = () => {
          setError('Unable to reach the voice assistant right now.');
          statusRef.current = 'error';
          setStatus('error');
          cleanupMediaAndSocket();
        };

        ws.onclose = () => {
          if (statusRef.current === 'connected' || statusRef.current === 'connecting') {
            statusRef.current = 'idle';
            setStatus('idle');
            finalizeActiveTurns();
            cleanupMediaAndSocket();
          }
        };

        processor.onaudioprocess = (e) => {
          const inputData = e.inputBuffer.getChannelData(0);

          let sumSq = 0;
          for (let i = 0; i < inputData.length; i++) {
            sumSq += inputData[i] * inputData[i];
          }
          const rms = Math.sqrt(sumSq / inputData.length);
          setMicVolume(isMutedRef.current ? 0 : Math.min(100, Math.round(rms * 420)));

          if (
            isMutedRef.current ||
            statusRef.current !== 'connected' ||
            !wsRef.current ||
            wsRef.current.readyState !== WebSocket.OPEN
          ) {
            return;
          }

          const base64Audio = float32ToPcm16Base64(inputData);
          wsRef.current.send(
            JSON.stringify({
              type: 'audio',
              data: base64Audio,
            })
          );
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      } catch (err: any) {
        const message =
          err?.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Allow microphone access to talk with the assistant.'
            : err?.message || 'Unable to start the voice session.';
        setError(message);
        statusRef.current = 'error';
        setStatus('error');
        cleanupMediaAndSocket();
      }
    },
    [appendTranscriptChunk, cleanupMediaAndSocket, finalizeActiveTurns, playAudioChunk, stopAllPlayback]
  );

  const sendVideoFrame = useCallback((dataUrlOrBase64: string) => {
    if (
      statusRef.current !== 'connected' ||
      !wsRef.current ||
      wsRef.current.readyState !== WebSocket.OPEN
    ) {
      return;
    }
    const base64 = dataUrlOrBase64.replace(/^data:image\/\w+;base64,/, '');
    wsRef.current.send(
      JSON.stringify({
        type: 'video',
        data: base64,
      })
    );
  }, []);

  const sendTextPrompt = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      if (
        statusRef.current !== 'connected' ||
        !wsRef.current ||
        wsRef.current.readyState !== WebSocket.OPEN
      ) {
        return;
      }

      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setTranscripts((prev) => [
        ...prev,
        {
          id: `usr-txt-${Date.now()}`,
          role: 'user',
          text: cleaned,
          timestamp: now,
          isFinal: true,
        },
      ]);

      wsRef.current.send(
        JSON.stringify({
          type: 'text',
          text: cleaned,
        })
      );
    },
    []
  );

  const toggleMute = useCallback(() => {
    setIsMicMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      return next;
    });
  }, []);

  const clearTranscript = useCallback(() => {
    setTranscripts([]);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    if (statusRef.current === 'error') {
      statusRef.current = 'idle';
      setStatus('idle');
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupMediaAndSocket();
    };
  }, [cleanupMediaAndSocket]);

  return {
    status,
    error,
    isMicMuted,
    isModelSpeaking,
    micVolume,
    transcripts,
    connect,
    disconnect,
    sendVideoFrame,
    sendTextPrompt,
    toggleMute,
    clearTranscript,
    clearError,
  };
}
