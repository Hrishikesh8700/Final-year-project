"""Record session audio and transcribe it with Faster-Whisper.

Audio is written to a mono 16 kHz WAV for the full capture session. In ``stream``
mode, speech segments are transcribed while capture runs. In ``recording`` mode,
the saved recording is transcribed in bounded chunks after capture stops.
"""
from __future__ import annotations

import math
import os
import queue
import threading
from collections.abc import Callable
from pathlib import Path

import numpy as np


class AudioWorker:
    def __init__(self, on_transcript: Callable[[str], None],
                 sample_rate: int = 16_000, silence_seconds: float = 0.7,
                 min_segment_seconds: float = 0.6, vad_threshold: float = 0.005,
                 max_segment_seconds: float = 25.0,
                 record_path: str | Path | None = None) -> None:
        self.on_transcript = on_transcript
        self.sample_rate = sample_rate
        self.silence_seconds = silence_seconds
        self.min_segment_seconds = min_segment_seconds
        self.vad_threshold = float(os.getenv("WHISPER_VAD_THRESHOLD", str(vad_threshold)))
        self.max_segment_seconds = max_segment_seconds
        self.record_path = Path(record_path) if record_path else None
        self.mode = os.getenv("WHISPER_MODE", "stream").strip().lower() or "stream"
        if self.mode not in {"stream", "recording"}:
            raise ValueError("WHISPER_MODE must be 'stream' or 'recording'")
        self.batch_fallback = os.getenv("WHISPER_BATCH_FALLBACK", "1").strip().lower() not in {"0", "false", "no"}
        self._audio: queue.Queue[np.ndarray | None] = queue.Queue(maxsize=512)
        self._record_audio: queue.Queue[np.ndarray | None] = queue.Queue(maxsize=2048)
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._record_thread: threading.Thread | None = None
        self._stream = None
        self._model = None
        self._sd = None
        self._soundfile = None
        self._resample_poly = None
        self._device = None
        self._device_name = ""
        self._external_queue: queue.Queue[np.ndarray | None] | None = None
        self._external_thread: threading.Thread | None = None
        self._external_mode = False
        self._prepared = False
        self._started = False
        self._input_rate = sample_rate
        self._dropped_blocks = 0
        self._dropped_record_blocks = 0
        self._last_status = ""
        self._transcript_count = 0
        self._record_error: str | None = None
        self.language = os.getenv("WHISPER_LANGUAGE", "").strip() or None

    @property
    def recording_available(self) -> bool:
        return (
            self.record_path is not None
            and self.record_path.is_file()
            and self._record_error is None
        )

    def prepare(self, external_input_rate: int | None = None) -> None:
        """Load audio dependencies and Whisper before capture begins."""
        try:
            import soundfile as sf
            from scipy.signal import resample_poly
        except ImportError as exc:
            raise RuntimeError(
                "Audio recording needs sounddevice, soundfile, and scipy. Install project requirements."
            ) from exc

        if external_input_rate is None:
            try:
                import sounddevice as sd
            except ImportError as exc:
                raise RuntimeError("Local microphone capture needs sounddevice.") from exc
            device, input_rate, device_name = self._resolve_input_device(sd)
        else:
            if not 8_000 <= int(external_input_rate) <= 96_000:
                raise ValueError("External audio sample rate must be between 8000 and 96000 Hz.")
            sd = None
            device, input_rate, device_name = None, int(external_input_rate), "Browser microphone stream"
        load_name = "small"
        print("Using Faster-Whisper pretrained 'small' model.")

        device_type = os.getenv("WHISPER_DEVICE", "auto").strip() or "auto"
        compute_type = os.getenv("WHISPER_COMPUTE_TYPE", "int8").strip() or "int8"
        whisper_model_class = None
        try:
            from faster_whisper import WhisperModel as whisper_model_class
        except ImportError as exc:
            print(f"Faster-Whisper is unavailable; the microphone will still be recorded: {exc}")
        if whisper_model_class is not None:
            try:
                self._model = whisper_model_class(
                    load_name, device=device_type, compute_type=compute_type
                )
            except Exception as exc:
                print(f"Whisper model could not load; the microphone will still be recorded: {exc}")

        self._sd = sd
        self._soundfile = sf
        self._resample_poly = resample_poly
        self._device = device
        self._device_name = device_name
        self._input_rate = input_rate
        self._load_name = load_name
        self._device_type = device_type
        self._compute_type = compute_type
        self._external_mode = external_input_rate is not None
        self._prepared = True
        if self._model is not None:
            print(f"Whisper model loaded: {load_name} ({device_type}/{compute_type})")
        else:
            print("Whisper transcription is unavailable; microphone recording can still run.")

    def start(self) -> None:
        """Start microphone capture and append samples to the session WAV."""
        if not self._prepared:
            self.prepare()
        if self._started:
            return
        self._started = True

        self._start_workers()

        def callback(indata, frames, time_info, status) -> None:
            if status:
                status_text = str(status)
                if status_text != self._last_status:
                    print(f"Microphone warning: {status_text}")
                    self._last_status = status_text
            self._accept_block(indata[:, 0].copy())

        try:
            self._stream = self._sd.InputStream(
                device=self._device,
                samplerate=self._input_rate,
                channels=1,
                dtype="float32",
                callback=callback,
            )
            self._stream.start()
        except Exception as exc:
            self._stop.set()
            self._signal_queue_end(self._record_audio)
            self._signal_queue_end(self._audio)
            if self._record_thread is not None:
                self._record_thread.join(timeout=5)
            if self._thread is not None:
                self._thread.join(timeout=5)
            if self._stream is not None:
                try:
                    self._stream.close()
                except Exception:
                    pass
            raise RuntimeError(
                f"Could not open microphone '{self._device_name}' at {self._input_rate} Hz. "
                "Check Windows microphone permission or set AUDIO_DEVICE in .env."
            ) from exc

        print(f"Microphone: {self._device_name} at {self._input_rate} Hz; recording mono WAV at {self.sample_rate} Hz")
        if self.record_path is not None:
            print(f"Session audio recording: {self.record_path}")
        if self.mode == "recording":
            print("Whisper will transcribe the saved recording after capture stops.")

    def start_external(
        self,
        audio_queue: queue.Queue[np.ndarray | None],
        input_rate: int = 16_000,
    ) -> None:
        """Record and transcribe mono float32 audio supplied by the browser/API."""
        if not self._prepared:
            self.prepare(external_input_rate=input_rate)
        if not self._external_mode:
            raise RuntimeError("AudioWorker was prepared for local microphone input.")
        if self._started:
            return
        self._started = True
        self._external_queue = audio_queue
        self._start_workers()
        self._external_thread = threading.Thread(
            target=self._read_external_audio,
            name="browser-audio-bridge",
            daemon=True,
        )
        self._external_thread.start()
        print(f"Receiving browser microphone audio at {self._input_rate} Hz")
        if self.record_path is not None:
            print(f"Session audio recording: {self.record_path}")

    def _start_workers(self) -> None:
        if self.record_path is not None:
            self.record_path.parent.mkdir(parents=True, exist_ok=True)
            self._record_thread = threading.Thread(
                target=self._write_recording, name="session-audio-recorder", daemon=True
            )
            self._record_thread.start()
        if self.mode == "stream" and self._model is not None:
            self._thread = threading.Thread(target=self._run, name="whisper-audio-worker", daemon=True)
            self._thread.start()

    def _accept_block(self, block: np.ndarray) -> None:
        if self.record_path is not None:
            try:
                self._record_audio.put_nowait(block)
            except queue.Full:
                self._dropped_record_blocks += 1
        if self.mode == "stream" and self._model is not None:
            try:
                self._audio.put_nowait(block)
            except queue.Full:
                self._dropped_blocks += 1

    def _read_external_audio(self) -> None:
        if self._external_queue is None:
            return
        while True:
            try:
                block = self._external_queue.get(timeout=0.2)
            except queue.Empty:
                if self._stop.is_set():
                    break
                continue
            if block is None:
                break
            self._accept_block(np.asarray(block, dtype=np.float32).reshape(-1))

    @staticmethod
    def _signal_queue_end(audio_queue: queue.Queue) -> None:
        try:
            audio_queue.put(None, timeout=5)
        except queue.Full:
            # Consumers also check stop state and drain queued blocks.
            pass

    def _resolve_input_device(self, sd):
        preferred = os.getenv("AUDIO_DEVICE", "").strip()
        try:
            devices = sd.query_devices()
            if preferred:
                if preferred.isdecimal():
                    device = int(preferred)
                else:
                    matches = [i for i, info in enumerate(devices)
                               if int(info.get("max_input_channels", 0)) > 0
                               and preferred.casefold() in str(info.get("name", "")).casefold()]
                    if not matches:
                        raise RuntimeError(f"No input device matches AUDIO_DEVICE={preferred!r}")
                    device = matches[0]
            else:
                default = sd.default.device
                device = default[0] if isinstance(default, (tuple, list)) else default
                if device is None or int(device) < 0:
                    device = next(i for i, info in enumerate(devices)
                                  if int(info.get("max_input_channels", 0)) > 0)
            info = sd.query_devices(device)
            if int(info.get("max_input_channels", 0)) < 1:
                raise RuntimeError(f"Selected sound device {device} has no microphone input")
            supported_rate = None
            for rate in (self.sample_rate, 48_000, 44_100, 32_000, 22_050):
                try:
                    sd.check_input_settings(device=device, channels=1, dtype="float32", samplerate=rate)
                    supported_rate = rate
                    break
                except Exception:
                    continue
            if supported_rate is None:
                raise RuntimeError(f"Microphone {info.get('name')} supports none of the tested sample rates")
            return device, supported_rate, str(info.get("name", device))
        except Exception as exc:
            if isinstance(exc, RuntimeError):
                raise
            raise RuntimeError(
                "Could not find a usable microphone. Check Windows microphone permission "
                "and sounddevice input devices."
            ) from exc

    def _resample(self, block: np.ndarray) -> np.ndarray:
        if self._input_rate == self.sample_rate:
            return block.astype(np.float32, copy=False)
        divisor = math.gcd(self.sample_rate, self._input_rate)
        return self._resample_poly(block, self.sample_rate // divisor,
                                   self._input_rate // divisor).astype(np.float32, copy=False)

    def _write_recording(self) -> None:
        if self.record_path is None:
            return
        try:
            with self._soundfile.SoundFile(
                str(self.record_path), mode="w", samplerate=self.sample_rate,
                channels=1, subtype="PCM_16", format="WAV",
            ) as writer:
                while True:
                    try:
                        raw_block = self._record_audio.get(timeout=0.2)
                    except queue.Empty:
                        if self._stop.is_set():
                            break
                        continue
                    if raw_block is None:
                        break
                    block = self._resample(raw_block)
                    if block.size:
                        writer.write(block)
        except Exception as exc:
            self._record_error = str(exc)
            print(f"Audio recording failed: {exc}")

    def _run(self) -> None:
        chunks: list[np.ndarray] = []
        quiet_samples = 0
        segment_samples = 0
        silence_limit = int(self.sample_rate * self.silence_seconds)
        minimum = int(self.sample_rate * self.min_segment_seconds)
        maximum = int(self.sample_rate * self.max_segment_seconds)
        while True:
            try:
                raw_block = self._audio.get(timeout=0.2)
            except queue.Empty:
                if self._stop.is_set():
                    break
                continue
            if raw_block is None:
                break
            block = self._resample(raw_block)
            if not block.size:
                continue
            chunks.append(block)
            segment_samples += len(block)
            rms = float(np.sqrt(np.mean(np.square(block), dtype=np.float64)))
            if rms < self.vad_threshold:
                quiet_samples += len(block)
            else:
                quiet_samples = 0
            if quiet_samples >= silence_limit or segment_samples >= maximum:
                self._transcribe(chunks, minimum)
                chunks, quiet_samples, segment_samples = [], 0, 0
        self._transcribe(chunks, minimum)

    def _transcribe(self, chunks: list[np.ndarray], minimum: int) -> None:
        if not chunks or self._model is None:
            return
        audio = np.concatenate(chunks).astype(np.float32, copy=False)
        if len(audio) < minimum:
            return
        transcript = self._recognize(audio)
        if transcript:
            self._emit_transcript(transcript)

    def _recognize(self, audio: np.ndarray) -> str:
        try:
            options = {
                "vad_filter": True,
                "vad_parameters": {"min_silence_duration_ms": 350},
                "beam_size": 5,
                "condition_on_previous_text": False,
            }
            if self.language:
                options["language"] = self.language
            segments, _ = self._model.transcribe(audio, **options)
            return " ".join(segment.text.strip() for segment in segments).strip()
        except Exception as exc:
            print(f"Whisper transcription failed: {exc}")
            return ""

    def _transcribe_recording(self) -> None:
        if self._model is None or self.record_path is None or not self.record_path.is_file():
            return
        if self._record_error:
            print(f"Skipping recording transcription because WAV writing failed: {self._record_error}")
            return
        try:
            with self._soundfile.SoundFile(str(self.record_path), mode="r") as recording:
                chunk_samples = int(self.sample_rate * self.max_segment_seconds)
                while True:
                    audio = recording.read(chunk_samples, dtype="float32", always_2d=False)
                    if not len(audio):
                        break
                    transcript = self._recognize(np.asarray(audio, dtype=np.float32).reshape(-1))
                    if transcript:
                        self._emit_transcript(transcript)
        except Exception as exc:
            print(f"Could not transcribe session recording: {exc}")

    def _emit_transcript(self, transcript: str) -> None:
        try:
            self.on_transcript(transcript)
            self._transcript_count += 1
        except Exception as exc:
            print(f"Could not deliver Whisper transcript: {exc}")

    def stop(self, timeout: float | None = None) -> None:
        self._stop.set()
        if self._stream is not None:
            try:
                self._stream.stop()
            except Exception as exc:
                print(f"Microphone shutdown warning: {exc}")
            try:
                self._stream.close()
            except Exception as exc:
                print(f"Microphone close warning: {exc}")

        if self._external_thread is not None:
            self._external_thread.join()

        if self.record_path is not None:
            self._signal_queue_end(self._record_audio)
        if self.mode == "stream":
            self._signal_queue_end(self._audio)

        if self._record_thread is not None:
            # Do not finalize while queued microphone blocks are still being written.
            self._record_thread.join()

        if self._thread is not None:
            self._thread.join(timeout=timeout)
            if self._thread.is_alive():
                print("Whisper worker is still processing queued audio; final transcripts may be delayed.")

        recorder_finished = self._record_thread is None or not self._record_thread.is_alive()
        transcriber_finished = self._thread is None or not self._thread.is_alive()
        should_batch_transcribe = (
            self.mode == "recording" and recorder_finished
        ) or (
            self.batch_fallback
            and self._transcript_count == 0
            and recorder_finished
            and transcriber_finished
        )
        if should_batch_transcribe:
            self._transcribe_recording()
        elif self.mode == "recording" and not recorder_finished:
            print("Skipping recording transcription because the WAV recorder has not finished flushing.")
        elif self.batch_fallback and self._transcript_count == 0 and not transcriber_finished:
            print("Skipping batch fallback because live Whisper transcription is still running.")

        if self._dropped_blocks:
            print(f"Audio warning: dropped {self._dropped_blocks} blocks from the live transcription queue.")
        if self._dropped_record_blocks:
            print(f"Audio warning: dropped {self._dropped_record_blocks} blocks from the WAV recording queue.")
