import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, LiveServerMessage, Modality, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.use(express.json({ limit: '20mb' }));

// Initialize GoogleGenAI SDK server-side
const apiKey = process.env.GEMINI_API_KEY;
let aiClient: GoogleGenAI | null = null;

if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
  try {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  } catch (err) {
    console.warn('Failed to initialize GoogleGenAI client:', err);
  }
}

const DEFAULT_RESIDENT_SYSTEM_PROMPT = `You are the AI Visual Memory Assistant for Hrishikesh Mhaske, serving as his personal Resident Companion.
You have access to Hrishikesh's daily memory milestones, medication reminders, and live camera/voice interactions.
Guidelines:
1. Always maintain a warm, respectful, reassuring, and elderly-friendly tone.
2. Be grounded in Hrishikesh's actual activities and what you directly observe via live video or voice: his breakfast with daughter Sarah at 8:30 AM, his morning stroll among blue hydrangeas with his cane at 9:45 AM, his afternoon reading sessions by the sunny living room window with chamomile tea, and his medication reminders (Donepezil 10mg at 8:30 AM, Lisinopril 20mg at 9:00 AM, Vitamin D3 at 1:00 PM).
3. If asked where something is or what you see on camera, describe clearly and cite location/time gently.
4. Keep spoken responses concise, warm, clear, and easy to follow without technical or clinical jargon.`;

// -------------------------------------------------------------
// Endpoint: Gemini Multi-Turn Text Chat
// -------------------------------------------------------------
app.post('/api/gemini/chat', async (req, res) => {
  try {
    const { messages, systemInstruction, model } = req.body;

    if (!aiClient) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable assistant responses.',
      });
    }

    const activeSystemInstruction = systemInstruction || DEFAULT_RESIDENT_SYSTEM_PROMPT;
    const allowedModels = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
    const activeModel = allowedModels.has(model) ? model : 'gemini-4-hydrogen';

    const contents = (messages || []).map((m: { role: string; text: string }) => ({
      role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
      parts: [{ text: m.text }],
    }));

    const response = await aiClient.models.generateContent({
      model: activeModel,
      contents,
      config: {
        systemInstruction: activeSystemInstruction,
      },
    });

    return res.json({
      reply: response.text || 'I checked your visual memory timeline, Hrishikesh.',
      model: activeModel,
    });
  } catch (error: any) {
    console.error('Assistant chat error:', error);
    return res.status(500).json({
      error: error.message || 'Unable to generate assistant response.',
    });
  }
});

// -------------------------------------------------------------
// Endpoint: Summarize Live Session / Conversation into Memory Event
// -------------------------------------------------------------
app.post('/api/gemini/summarize-event', async (req, res) => {
  try {
    const {
      transcriptLines = [],
      snapshotBase64,
      residentName = 'Hrishikesh Mhaske',
      homeLocation = 'Garden Home · Living Area',
    } = req.body;

    if (!aiClient) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable automatic event summarization.',
      });
    }

    const formattedTranscript = (transcriptLines as Array<{ role: string; text: string; timestamp?: string }>)
      .map((line) => `[${line.timestamp || 'Live'}] ${line.role === 'user' ? residentName : 'Assistant'}: ${line.text}`)
      .join('\n');

    if (!formattedTranscript.trim() && !snapshotBase64) {
      return res.status(400).json({
        error: 'Provide either live conversation transcript lines or a camera snapshot to summarize.',
      });
    }

    const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [
      {
        text: `Summarize this Resident Companion interaction for ${residentName} (home: ${homeLocation}) into a clear, warm, factual memory timeline entry.
Only state facts directly supported by the transcript or attached camera image. Use cautious phrasing if an activity is inferred.

Transcript:
${formattedTranscript || '(No spoken transcript — summarize solely from the attached camera snapshot.)'}`,
      },
    ];

    if (snapshotBase64 && typeof snapshotBase64 === 'string') {
      const cleaned = snapshotBase64.replace(/^data:image\/\w+;base64,/, '');
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: cleaned,
        },
      });
    }

    const response = await aiClient.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction:
          'You create gentle, factual daily memory summaries for an elderly resident memory album. Never invent unseen details.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: {
              type: Type.STRING,
              description: 'Short warm event title, 3 to 7 words.',
            },
            summary: {
              type: Type.STRING,
              description: 'Warm 2 to 3 sentence summary grounded strictly in transcript/image evidence.',
            },
            location: {
              type: Type.STRING,
              description: 'Room or home location supported by evidence or default home location.',
            },
            category: {
              type: Type.STRING,
              description:
                'One of: Family & Social, Outdoor & Nature, Wellness & Rest, Meals & Dining, Live Snapshot',
            },
            observations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '2 to 4 concise factual observations supporting the summary.',
            },
          },
          required: ['title', 'summary', 'location', 'category', 'observations'],
        },
      },
    });

    const rawText = response.text || '{}';
    const parsed = JSON.parse(rawText);
    const validCategories = [
      'Family & Social',
      'Outdoor & Nature',
      'Wellness & Rest',
      'Meals & Dining',
      'Live Snapshot',
    ];

    return res.json({
      title: parsed.title || 'Live Companion Moment',
      summary: parsed.summary || 'Captured a live visual and voice interaction in your Resident Companion.',
      location: parsed.location || homeLocation,
      category: validCategories.includes(parsed.category) ? parsed.category : 'Live Snapshot',
      observations: Array.isArray(parsed.observations) ? parsed.observations : [],
      model: 'gemini-4-hydrogen',
    });
  } catch (error: any) {
    console.error('Gemini summarize-event error:', error);
    return res.status(500).json({
      error: error.message || 'Failed to summarize event with Gemini.',
    });
  }
});

// -------------------------------------------------------------
// Start Express + Vite + Gemini Live WebSocket Bridge (/api/live)
// -------------------------------------------------------------
async function startServer() {
  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const pathname = new URL(req.url || '', 'http://localhost').pathname;
      if (pathname === '/api/live') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    if (!aiClient) {
      sendToClient({
        type: 'error',
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to start the voice assistant.',
      });
      clientWs.close();
      return;
    }

    let sessionPromise: Promise<any> | null = null;
    let isClosed = false;

    const initLiveSession = (customSystemInstruction?: string) => {
      if (sessionPromise || isClosed || !aiClient) return;

      const systemInstruction = customSystemInstruction?.trim()
        ? customSystemInstruction
        : DEFAULT_RESIDENT_SYSTEM_PROMPT;

      sessionPromise = aiClient.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            sendToClient({ type: 'open', model: 'gemini-3.8-live' });
          },
          onmessage: (message: LiveServerMessage) => {
            const serverContent = message.serverContent;
            if (!serverContent) return;

            const parts = serverContent.modelTurn?.parts || [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                sendToClient({
                  type: 'audio',
                  data: part.inlineData.data,
                  mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                });
              }
            }

            if (serverContent.inputTranscription?.text) {
              sendToClient({
                type: 'input_transcription',
                text: serverContent.inputTranscription.text,
              });
            }

            if (serverContent.outputTranscription?.text) {
              sendToClient({
                type: 'output_transcription',
                text: serverContent.outputTranscription.text,
              });
            }

            if (serverContent.interrupted) {
              sendToClient({ type: 'interrupted' });
            }

            if (serverContent.turnComplete) {
              sendToClient({ type: 'turn_complete' });
            }
          },
          onerror: (err: any) => {
            console.error('Voice stream upstream error:', err);
            sendToClient({
              type: 'error',
              error: err?.message || 'Voice stream encountered an error.',
            });
          },
          onclose: (event: any) => {
            sendToClient({
              type: 'close',
              reason: event?.reason || 'Voice session ended.',
            });
          },
        },
      });

      sessionPromise.catch((err: any) => {
        console.error('Voice session connect failed:', err);
        sendToClient({
          type: 'error',
          error: err?.message || 'Failed to start the voice session.',
        });
      });
    };

    // Fallback auto-connect if client does not send an explicit setup frame
    const setupFallbackTimer = setTimeout(() => {
      initLiveSession();
    }, 350);

    clientWs.on('message', (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString());

        if (msg.type === 'setup') {
          clearTimeout(setupFallbackTimer);
          initLiveSession(msg.systemInstruction);
          return;
        }

        if (!sessionPromise) {
          clearTimeout(setupFallbackTimer);
          initLiveSession();
        }

        if (msg.type === 'audio' && typeof msg.data === 'string') {
          sessionPromise?.then((session) => {
            if (!isClosed) {
              session.sendRealtimeInput({
                audio: {
                  data: msg.data,
                  mimeType: 'audio/pcm;rate=16000',
                },
              });
            }
          });
        } else if (msg.type === 'video' && typeof msg.data === 'string') {
          sessionPromise?.then((session) => {
            if (!isClosed) {
              session.sendRealtimeInput({
                video: {
                  data: msg.data,
                  mimeType: 'image/jpeg',
                },
              });
            }
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string') {
          sessionPromise?.then((session) => {
            if (!isClosed) {
              session.sendRealtimeInput({
                text: msg.text,
              });
            }
          });
        }
      } catch (err) {
        console.warn('Invalid WebSocket message from client:', err);
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      clearTimeout(setupFallbackTimer);
      sessionPromise
        ?.then((session) => {
          try {
            session.close();
          } catch {
            // ignore close error
          }
        })
        .catch(() => {});
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Visual Memory Assistant server running on http://localhost:${PORT}`);
  });
}

startServer();
