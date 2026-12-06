import { buildWsUrl } from '../config/apiConfig';

const BACKEND_AUDIO_RATE = 16_000;
const MAX_PENDING_AUDIO_BLOCKS = 2_048;

export interface BrowserCaptureResources {
  stream: MediaStream;
  audioContext: AudioContext;
}

export interface BrowserMediaController {
  stop: () => Promise<void>;
}

export async function requestBrowserCapture(): Promise<BrowserCaptureResources> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot access a webcam or microphone. Use a current browser over HTTPS.');
  }
  const host = window.location.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (!window.isSecureContext && !isLocal) {
    throw new Error('Browser camera and microphone access requires HTTPS for a cloud frontend.');
  }

  // Create the audio context in the Start button gesture so browser autoplay
  // policies allow it to run after the asynchronous permission prompt.
  const audioContext = new AudioContext({ latencyHint: 'interactive' });
  const streamRequest = navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 15, max: 20 },
    },
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  try {
    await audioContext.resume();
    const stream = await streamRequest;
    return { stream, audioContext };
  } catch (error) {
    try {
      await audioContext.close();
    } catch {
      // AudioContext may already have closed.
    }
    const message = error instanceof Error ? error.message : 'Unknown permission error';
    throw new Error(`Could not start the PC webcam and microphone: ${message}`);
  }
}

export async function releaseBrowserCapture(resources: BrowserCaptureResources): Promise<void> {
  for (const track of resources.stream.getTracks()) track.stop();
  if (resources.audioContext.state !== 'closed') {
    try {
      await resources.audioContext.close();
    } catch {
      // Ignore shutdown races while the browser is closing the device.
    }
  }
}

export async function startBrowserMediaStream(
  apiBaseUrl: string,
  sessionId: string,
  resources: BrowserCaptureResources,
  onDeviceEnded?: () => void,
  onUnexpectedClose?: (message: string) => void
): Promise<BrowserMediaController> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = resources.stream;
  await video.play();

  const source = resources.audioContext.createMediaStreamSource(resources.stream);
  const processor = resources.audioContext.createScriptProcessor(4096, 1, 1);
  const muteOutput = resources.audioContext.createGain();
  muteOutput.gain.value = 0;
  source.connect(processor);
  processor.connect(muteOutput);
  muteOutput.connect(resources.audioContext.destination);

  const socket = new WebSocket(
    buildWsUrl(apiBaseUrl, `/api/sessions/${encodeURIComponent(sessionId)}/media`)
  );
  socket.binaryType = 'arraybuffer';

  let running = true;
  let ready = false;
  let intentionalClose = false;
  let cleaned = false;
  let deviceEnded = false;
  let droppedAudioBlocks = 0;
  const pendingAudio: ArrayBuffer[] = [];
  let controller: BrowserMediaController | null = null;

  const handleDeviceEnded = () => {
    if (intentionalClose) return;
    deviceEnded = true;
    onDeviceEnded?.();
    if (controller) {
      void controller.stop();
    } else {
      running = false;
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
    }
  };
  for (const track of resources.stream.getTracks()) {
    track.addEventListener('ended', handleDeviceEnded, { once: true });
  }

  const cleanupDevices = async () => {
    if (cleaned) return;
    cleaned = true;
    running = false;
    processor.onaudioprocess = null;
    try { processor.disconnect(); } catch { /* already disconnected */ }
    try { source.disconnect(); } catch { /* already disconnected */ }
    try { muteOutput.disconnect(); } catch { /* already disconnected */ }
    video.pause();
    video.srcObject = null;
    await releaseBrowserCapture(resources);
  };

  const sendAudio = (pcm: ArrayBuffer) => {
    if (socket.readyState !== WebSocket.OPEN || !ready) return false;
    if (socket.bufferedAmount > 2_000_000) {
      droppedAudioBlocks += 1;
      return false;
    }
    socket.send(JSON.stringify({ type: 'audio' }));
    socket.send(pcm);
    return true;
  };

  processor.onaudioprocess = (event) => {
    if (!running) return;
    const pcm = resampleToPcm16(event.inputBuffer.getChannelData(0), resources.audioContext.sampleRate);
    if (!pcm.byteLength) return;
    if (!ready) {
      if (pendingAudio.length >= MAX_PENDING_AUDIO_BLOCKS) {
        pendingAudio.shift();
        droppedAudioBlocks += 1;
      }
      pendingAudio.push(pcm);
      return;
    }
    sendAudio(pcm);
  };

  let openResult: boolean;
  try {
    openResult = await waitForMediaReady(socket, sessionId);
  } catch (error) {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close();
    }
    await cleanupDevices();
    throw error;
  }
  if (!openResult) {
    await cleanupDevices();
    throw new Error('The cloud backend did not become ready to receive webcam and microphone media.');
  }
  ready = true;

  for (const block of pendingAudio.splice(0)) {
    while (socket.readyState === WebSocket.OPEN && socket.bufferedAmount > 1_500_000) {
      await delay(20);
    }
    sendAudio(block);
  }

  const videoPump = async () => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create a browser canvas for video frames.');
    while (running && socket.readyState === WebSocket.OPEN) {
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && socket.bufferedAmount < 1_500_000) {
        const sourceWidth = video.videoWidth || 640;
        const sourceHeight = video.videoHeight || 480;
        const scale = Math.min(1, 960 / sourceWidth);
        canvas.width = Math.max(1, Math.round(sourceWidth * scale));
        canvas.height = Math.max(1, Math.round(sourceHeight * scale));
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const jpeg = await canvasBlob(canvas);
        if (jpeg && running && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'video' }));
          socket.send(jpeg);
        }
      }
      await delay(200); // Send at most 5 frames per second to the inference server.
    }
  };
  void videoPump().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Video streaming failed.';
    onUnexpectedClose?.(message);
    void controller?.stop();
  });

  controller = {
    stop: async () => {
      if (intentionalClose) return;
      intentionalClose = true;
      running = false;
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'end' }));
        socket.close(1000, 'Capture stopped');
      } else if (socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
      await cleanupDevices();
      if (droppedAudioBlocks > 0) {
        console.warn(`Browser media stream dropped ${droppedAudioBlocks} audio chunk(s) due to network backpressure.`);
      }
    },
  };

  socket.addEventListener('close', () => {
    if (!intentionalClose) {
      onUnexpectedClose?.('The connection to the cloud media endpoint closed.');
      void cleanupDevices();
    }
  });

  if (deviceEnded) {
    await controller.stop();
    throw new Error('The webcam or microphone disconnected while the backend was starting.');
  }

  return controller;
}

function resampleToPcm16(input: Float32Array, sourceRate: number): ArrayBuffer {
  const outputLength = Math.floor(input.length * BACKEND_AUDIO_RATE / sourceRate);
  const output = new Int16Array(outputLength);
  const ratio = sourceRate / BACKEND_AUDIO_RATE;
  for (let index = 0; index < outputLength; index += 1) {
    const position = index * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, input.length - 1);
    const fraction = position - left;
    const sample = Math.max(-1, Math.min(1, input[left] * (1 - fraction) + input[right] * fraction));
    output[index] = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
  }
  return output.buffer;
}

function waitForMediaReady(socket: WebSocket, sessionId: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      socket.close();
      reject(new Error('Timed out waiting for the cloud inference backend.'));
    }, 180_000);

    socket.onopen = () => {
      socket.send(JSON.stringify({
        type: 'start',
        session_id: sessionId,
        audio_sample_rate: BACKEND_AUDIO_RATE,
        audio_format: 'pcm_s16le',
        video_format: 'jpeg',
      }));
    };
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let message: Record<string, unknown>;
      try { message = JSON.parse(event.data) as Record<string, unknown>; }
      catch { return; }
      if (message.type === 'ready') {
        window.clearTimeout(timeout);
        resolve(true);
      } else if (message.type === 'error') {
        window.clearTimeout(timeout);
        socket.close(1011, 'Backend startup failed');
        reject(new Error(String(message.message || 'The inference backend failed to start.')));
      }
    };
    socket.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error('Could not connect to the cloud media WebSocket. Check the API URL and HTTPS/WSS setup.'));
    };
    socket.onclose = (event) => {
      window.clearTimeout(timeout);
      reject(new Error(event.reason || 'The cloud media WebSocket closed before it was ready.'));
    };
  });
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.78));
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}
