import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Send,
  Mic,
  MicOff,
  Sparkles,
  User,
  Clock,
  ExternalLink,
  Radio,
  Square,
  AlertCircle,
  Volume2,
  CheckCircle2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { seededMemoryKnowledgeBase, MemoryAnswer } from '../../data/mockData';
import { useGeminiLive, LiveTranscriptEntry } from '../../hooks/useGeminiLive';
import {
  buildResidentSystemInstruction,
  summarizeSessionWithGemini,
  buildLocalTranscriptDraft,
} from '../../services/memorySummarizer';
import { SummarizeAndStorePanel } from '../../components/memory/SummarizeAndStorePanel';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  memoryCard?: MemoryAnswer;
}

export const PatientAskAiPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { activePatient, permanentMemories, addCapturedMemory } = useApp();

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'msg-welcome',
      sender: 'assistant',
      text: `Hello ${activePatient.name.split(' ')[0]}! I am your AI Visual Memory Assistant. You can type a question below or start Live Voice to recall moments, belongings, and reminders.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [inputText, setInputText] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [autoSavedVoiceNotice, setAutoSavedVoiceNotice] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const savedVoiceTranscriptCountRef = useRef<number>(0);

  const systemInstruction = buildResidentSystemInstruction(activePatient, permanentMemories);
  const voiceLive = useGeminiLive({ systemInstruction });

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping, voiceLive.transcripts]);

  useEffect(() => {
    const query = searchParams.get('q');
    if (query && messages.length === 1) {
      handleUserQuery(query);
    }
  }, [searchParams]);

  const handleToggleLiveVoice = async () => {
    if (voiceLive.status === 'connected' || voiceLive.status === 'connecting') {
      const currentTranscripts = voiceLive.transcripts;
      const newLines = currentTranscripts.slice(savedVoiceTranscriptCountRef.current);
      voiceLive.disconnect();

      if (newLines.length > 0) {
        try {
          const aiDraft = await summarizeSessionWithGemini({
            transcriptLines: newLines.map((t) => ({
              role: t.role,
              text: t.text,
              timestamp: t.timestamp,
            })),
            residentName: activePatient.name,
            homeLocation: activePatient.homeLocation,
          });
          const saved = addCapturedMemory({
            imageUrl: activePatient.photoUrl,
            title: aiDraft.title,
            summary: aiDraft.summary,
            location: aiDraft.location,
            observations: aiDraft.observations,
            category: aiDraft.category,
            source: 'Voice Companion Auto-Summary',
          });
          savedVoiceTranscriptCountRef.current = currentTranscripts.length;
          setAutoSavedVoiceNotice({ id: saved.id, title: saved.title });
        } catch {
          const localDraft = buildLocalTranscriptDraft({
            transcriptLines: newLines,
            residentName: activePatient.name,
            homeLocation: activePatient.homeLocation,
            hasSnapshot: false,
          });
          const saved = addCapturedMemory({
            imageUrl: activePatient.photoUrl,
            title: localDraft.title,
            summary: localDraft.summary,
            location: localDraft.location,
            observations: localDraft.observations,
            category: localDraft.category,
            source: 'Voice Companion Auto-Summary',
          });
          savedVoiceTranscriptCountRef.current = currentTranscripts.length;
          setAutoSavedVoiceNotice({ id: saved.id, title: saved.title });
        }
      }
      return;
    }
    setAutoSavedVoiceNotice(null);
    await voiceLive.connect(systemInstruction);
  };

  const handleUserQuery = async (query: string) => {
    if (voiceLive.status === 'connected') {
      voiceLive.sendTextPrompt(query);
      setInputText('');
      return;
    }

    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setChatError(null);

    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      sender: 'user',
      text: query,
      timestamp: timeNow,
    };

    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setInputText('');
    setIsTyping(true);

    const lower = query.toLowerCase();
    const memoryMatch = seededMemoryKnowledgeBase.find((item) =>
      item.keywords.some((kw) => lower.includes(kw))
    );

    try {
      const conversationPayload = updatedMessages.map((m) => ({
        role: m.sender === 'user' ? 'user' : 'model',
        text: m.text,
      }));

      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: conversationPayload,
          systemInstruction,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Assistant request could not be completed.');
      }

      const botMsg: ChatMessage = {
        id: `bot-${Date.now()}`,
        sender: 'assistant',
        text: data.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        memoryCard: memoryMatch,
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch (err: any) {
      setChatError(err?.message || 'Unable to reach your assistant right now.');
    } finally {
      setIsTyping(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputText.trim()) {
      handleUserQuery(inputText.trim());
    }
  };

  const combinedTranscriptsForSummary: LiveTranscriptEntry[] = [
    ...messages
      .filter((m) => m.id !== 'msg-welcome')
      .map((m) => ({
        id: m.id,
        role: m.sender,
        text: m.text,
        timestamp: m.timestamp,
        isFinal: true,
      })),
    ...voiceLive.transcripts,
  ];

  const sampleSuggestions = [
    'Where did I leave my wallet?',
    'What did I do yesterday?',
    'Who visited me this morning?',
    'What happened at breakfast with Sarah?',
    'When is my next medication reminder?',
    'Did I take my morning garden walk?',
  ];

  return (
    <div className="space-y-4 max-w-3xl mx-auto pb-6">
      {/* Header */}
      <div className="bg-white rounded-3xl p-4 border border-[#EEEAFE] shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#EEEAFE] text-[#3538CD] flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-[#25264A]">AI Visual Memory Assistant</h1>
            <p className="text-[11px] text-[#77778A]">
              Resident Companion · <strong>{activePatient.name}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleLiveVoice}
            disabled={voiceLive.status === 'connecting'}
            className={`px-3.5 py-2 min-h-[40px] rounded-2xl text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
              voiceLive.status === 'connected'
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-[#3538CD] hover:bg-[#292B9E] text-white disabled:opacity-60'
            }`}
          >
            {voiceLive.status === 'connected' ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>End Live Voice</span>
              </>
            ) : (
              <>
                <Radio className="w-4 h-4" />
                <span>
                  {voiceLive.status === 'connecting' ? 'Starting Voice...' : 'Start Live Voice'}
                </span>
              </>
            )}
          </button>

          {voiceLive.status === 'connected' && (
            <button
              type="button"
              onClick={voiceLive.toggleMute}
              className={`px-3 py-2 min-h-[40px] rounded-2xl text-xs font-semibold border cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                voiceLive.isMicMuted
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-[#FFF8EE] border-[#EEEAFE] text-[#25264A]'
              }`}
            >
              {voiceLive.isMicMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#3538CD]" />}
              <span>{voiceLive.isMicMuted ? 'Muted' : 'Mic On'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Voice Listening Indicator */}
      {voiceLive.status === 'connected' && (
        <div className="bg-[#EEEAFE]/60 border border-[#D9D2FC] rounded-2xl px-4 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#25264A]">
          <Volume2 className="w-4 h-4 text-[#3538CD] shrink-0" />
          <span>
            {voiceLive.isModelSpeaking
              ? 'Assistant is speaking...'
              : 'Voice assistant listening — speak naturally or type below.'}
          </span>
        </div>
      )}

      {/* Auto-saved Voice Summary Banner */}
      {autoSavedVoiceNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Automatically summarized &amp; stored: &ldquo;{autoSavedVoiceNotice.title}&rdquo;
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/patient/memory/${autoSavedVoiceNotice.id}`)}
            className="font-bold text-emerald-800 hover:underline cursor-pointer whitespace-nowrap"
          >
            View in Timeline
          </button>
        </div>
      )}

      {/* Errors */}
      {(chatError || voiceLive.error) && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{voiceLive.error || chatError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setChatError(null);
              voiceLive.clearError();
            }}
            className="font-bold underline text-rose-800 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Chat + Live Transcript Stream */}
      <div className="bg-white rounded-3xl border border-[#EEEAFE] p-4 sm:p-6 min-h-[340px] max-h-[460px] overflow-y-auto space-y-4 shadow-xs">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex items-start gap-3 ${msg.sender === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
          >
            <div
              className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 text-xs font-bold ${
                msg.sender === 'user'
                  ? 'bg-[#3538CD] text-white'
                  : 'bg-[#EEEAFE] text-[#3538CD] border border-[#D9D2FC]'
              }`}
            >
              {msg.sender === 'user' ? <User className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
            </div>

            <div
              className={`max-w-[85%] sm:max-w-[75%] rounded-3xl p-4 text-xs leading-relaxed ${
                msg.sender === 'user'
                  ? 'bg-[#3538CD] text-white rounded-tr-xs'
                  : 'bg-[#FFF8EE] text-[#25264A] border border-[#EEEAFE] rounded-tl-xs'
              }`}
            >
              <p className="text-sm">{msg.text}</p>

              {msg.memoryCard && (
                <div className="mt-3 p-3 rounded-2xl bg-white border border-[#EEEAFE] shadow-xs space-y-2 text-[#25264A]">
                  <div className="flex items-center justify-between text-[11px] border-b border-[#EEEAFE] pb-1.5">
                    <span className="font-bold text-[#3538CD] flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {msg.memoryCard.timestamp}
                    </span>
                    <span className="text-[10px] text-emerald-700 font-semibold">
                      {msg.memoryCard.confidence}
                    </span>
                  </div>

                  <p className="text-[11px] text-[#77778A]">
                    <strong>Source:</strong> {msg.memoryCard.evidenceSource}
                  </p>

                  {msg.memoryCard.uncertaintyDisclaimer && (
                    <div className="p-2 rounded-xl bg-amber-50 text-[10px] text-amber-900 border border-amber-200">
                      {msg.memoryCard.uncertaintyDisclaimer}
                    </div>
                  )}

                  {msg.memoryCard.relatedMemoryId && (
                    <button
                      type="button"
                      onClick={() => navigate(`/patient/memory/${msg.memoryCard?.relatedMemoryId}`)}
                      className="text-[11px] font-bold text-[#3538CD] hover:underline flex items-center gap-1 pt-1 cursor-pointer"
                    >
                      <span>Open Photo in Album</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between mt-2 pt-1 border-t border-black/5 text-[10px]">
                <span className={msg.sender === 'user' ? 'text-indigo-200' : 'text-[#77778A]'}>
                  {msg.timestamp}
                </span>
              </div>
            </div>
          </div>
        ))}

        {/* Live Voice Transcript Entries */}
        {voiceLive.transcripts.map((entry) => (
          <div
            key={entry.id}
            className={`flex items-start gap-3 ${entry.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
          >
            <div
              className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 text-xs font-bold ${
                entry.role === 'user'
                  ? 'bg-[#3538CD] text-white'
                  : 'bg-[#EEEAFE] text-[#3538CD] border border-[#D9D2FC]'
              }`}
            >
              {entry.role === 'user' ? <Mic className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </div>

            <div
              className={`max-w-[85%] sm:max-w-[75%] rounded-3xl p-4 text-xs leading-relaxed ${
                entry.role === 'user'
                  ? 'bg-[#3538CD] text-white rounded-tr-xs'
                  : 'bg-[#FFF8EE] text-[#25264A] border border-[#EEEAFE] rounded-tl-xs'
              }`}
            >
              <p className="text-sm">{entry.text}</p>
              <div className="flex items-center justify-between mt-2 pt-1 border-t border-black/5 text-[10px]">
                <span className={entry.role === 'user' ? 'text-indigo-200' : 'text-[#77778A]'}>
                  {entry.timestamp}
                </span>
              </div>
            </div>
          </div>
        ))}

        {isTyping && (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-2xl bg-[#EEEAFE] text-[#3538CD] flex items-center justify-center">
              <Sparkles className="w-4 h-4 animate-spin" />
            </div>
            <div className="bg-[#FFF8EE] border border-[#EEEAFE] rounded-2xl px-4 py-2.5 text-xs text-[#77778A]">
              Checking your personal memory timeline...
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Suggested Quick Questions */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {sampleSuggestions.map((q, idx) => (
          <button
            type="button"
            key={idx}
            onClick={() => handleUserQuery(q)}
            className="text-xs bg-white hover:bg-[#EEEAFE] text-[#25264A] hover:text-[#3538CD] border border-[#EEEAFE] px-3.5 py-2 rounded-2xl transition-all cursor-pointer whitespace-nowrap shrink-0 shadow-xs font-semibold"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Input Box */}
      <form onSubmit={handleSubmit} className="relative">
        <input
          type="text"
          placeholder={
            voiceLive.status === 'connected'
              ? 'Speak aloud or type into the voice session...'
              : 'Ask anything about your day, visits, or belongings...'
          }
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          className="w-full pl-5 pr-28 py-3.5 bg-white border border-[#D9D2FC] rounded-2xl text-sm text-[#25264A] placeholder-[#77778A] focus:outline-hidden focus:border-[#3538CD] shadow-sm font-medium"
        />
        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleLiveVoice}
            title={voiceLive.status === 'connected' ? 'Stop Live Voice' : 'Start Live Voice'}
            className={`p-2 rounded-xl transition-colors cursor-pointer ${
              voiceLive.status === 'connected'
                ? 'bg-rose-100 text-rose-700'
                : 'text-[#77778A] hover:text-[#3538CD] hover:bg-[#FFF8EE]'
            }`}
          >
            <Mic className="w-5 h-5" />
          </button>
          <button
            type="submit"
            disabled={!inputText.trim()}
            className="p-2 bg-[#3538CD] disabled:opacity-40 hover:bg-[#292B9E] text-white rounded-xl transition-colors cursor-pointer shadow-xs"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>

      {/* Summarize & Store Event from Conversation */}
      <SummarizeAndStorePanel
        transcripts={combinedTranscriptsForSummary}
        sourceLabel="Memory Assistant"
      />
    </div>
  );
};

