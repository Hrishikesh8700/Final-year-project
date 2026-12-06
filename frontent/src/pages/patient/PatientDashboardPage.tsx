import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Mic,
  Pill,
  CheckCircle2,
  Clock,
  Sparkles,
  ChevronRight,
  Sun,
  MapPin,
  Camera,
  Play,
  Square,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useVisionSession } from '../../context/VisionSessionContext';

export const PatientDashboardPage: React.FC = () => {
  const { activePatient, permanentMemories, acknowledgeMedication } = useApp();
  const {
    apiBaseUrl,
    session,
    captureState,
    wsState,
    events,
    isLoadingSession,
    connectionError,
    clearConnectionError,
    startCapture,
    stopCapture,
  } = useVisionSession();
  const navigate = useNavigate();

  const [aiQuestion, setAiQuestion] = useState('');
  const [showTakenToast, setShowTakenToast] = useState<string | null>(null);

  const patientMemories = permanentMemories.filter((m) => m.patientId === activePatient.id);
  const todayMemories = patientMemories.filter((m) => m.dateKey === 'today');
  const displayMemories = todayMemories.length > 0 ? todayMemories : patientMemories.slice(0, 3);

  const currentMedication =
    activePatient.medications.find(
      (m) => m.reminderStatus === 'Scheduled' || m.reminderStatus === 'Reminder sent'
    ) || activePatient.medications[0];

  const handleTakenClick = (medId: string, medName: string) => {
    acknowledgeMedication(medId);
    setShowTakenToast(`Thank you, ${activePatient.name.split(' ')[0]}! We have recorded your ${medName}.`);
    setTimeout(() => {
      setShowTakenToast(null);
    }, 4000);
  };

  const handleAskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (aiQuestion.trim()) {
      navigate(`/patient/ask-ai?q=${encodeURIComponent(aiQuestion.trim())}`);
    }
  };

  const sampleQuestions = [
    'Where did I leave my wallet?',
    'What did I do yesterday?',
    'Who visited me this morning?',
    'What happened at breakfast?',
  ];

  const isCapturing = captureState === 'active';
  const isBusy = isLoadingSession || captureState === 'starting' || captureState === 'stopping';
  const latestEvent = events.length > 0 ? events[events.length - 1] : null;

  return (
    <div className="space-y-6">
      {/* Toast Confirmation for Medication */}
      {showTakenToast && (
        <div className="p-4 rounded-2xl bg-emerald-600 text-white shadow-lg flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-200 shrink-0" />
            <p className="text-sm font-semibold">{showTakenToast}</p>
          </div>
          <span className="text-[11px] text-emerald-100 font-medium">Saved to Daily Log</span>
        </div>
      )}

      {/* Warm Greeting Banner */}
      <div className="bg-white rounded-3xl p-6 border border-[#EEEAFE] shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-4 text-center sm:text-left">
          <div className="w-14 h-14 rounded-2xl bg-[#EEEAFE] text-[#3538CD] flex items-center justify-center shrink-0">
            <Sun className="w-7 h-7 text-amber-500" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#25264A]">
              Welcome back, {activePatient.name.split(' ')[0]}
            </h2>
            <p className="text-xs text-[#77778A] mt-0.5">
              It is a sunny morning. Here are your daily memories, gentle reminders, and Python vision backend controls.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#3538CD] bg-[#FFF8EE] px-3.5 py-2 rounded-2xl border border-[#EEEAFE] tabular-nums">
            <Clock className="w-4 h-4" />
            <span>10:45 AM</span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/patient/vision')}
            className="px-4 py-2.5 min-h-[44px] bg-[#3538CD] hover:bg-[#292B9E] text-white text-xs font-bold rounded-2xl transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shadow-xs"
          >
            <Camera className="w-4 h-4" />
            <span>Open Vision Dashboard</span>
          </button>
        </div>
      </div>

      {/* Python Vision Backend Capture Control Card */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#EEEAFE] shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <h3 className="text-sm font-bold text-[#25264A]">
                Python Vision Capture Session
              </h3>
              <span aria-hidden="true" className="text-[#77778A]">·</span>
              <span className="font-mono text-[#77778A]">
                {apiBaseUrl || 'Same Origin (/api)'}
              </span>
            </div>
            <p className="text-xs text-[#77778A] font-mono tabular-nums">
              Status: <strong className="text-[#25264A]">{captureState}</strong>
              {' · '}WS: <strong className="text-[#25264A]">{wsState}</strong>
              {' · '}Events: <strong className="text-[#25264A]">{events.length}</strong>
              {session?.session_id ? ` · ${session.session_id}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={startCapture}
              disabled={isBusy || isCapturing}
              className="px-4 py-2.5 min-h-[44px] bg-[#3538CD] hover:bg-[#292B9E] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-2xl transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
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
              disabled={isBusy || !session?.session_id || captureState === 'finalized'}
              className="px-4 py-2.5 min-h-[44px] bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-bold rounded-2xl transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
            >
              {captureState === 'stopping' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Square className="w-3.5 h-3.5 fill-current" />
              )}
              <span>{captureState === 'stopping' ? 'Stopping...' : 'Stop Capture'}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/patient/vision')}
              className="px-3.5 py-2.5 min-h-[44px] bg-[#EEEAFE] hover:bg-[#D9D2FC] text-[#3538CD] text-xs font-bold rounded-2xl transition-colors cursor-pointer whitespace-nowrap"
            >
              Manage Events &amp; Faces
            </button>
          </div>
        </div>

        {connectionError && (
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{connectionError}</span>
            </div>
            <button
              type="button"
              onClick={clearConnectionError}
              className="font-bold underline text-rose-800 cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {latestEvent && (
          <div className="p-3.5 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE] text-xs space-y-1">
            <div className="flex items-center justify-between gap-2 font-mono tabular-nums text-[11px] text-[#77778A]">
              <span>
                Latest: <strong className="text-[#3538CD]">{latestEvent.event_id}</strong>
                {latestEvent.timestamp ? ` · ${latestEvent.timestamp}` : ''}
              </span>
              <span>
                Strangers: {latestEvent.strangers.length} · Registered: {latestEvent.registered_faces.length}
              </span>
            </div>
            <p className="text-[#25264A] font-medium">
              {latestEvent.event_summary || latestEvent.audio_transcript || 'Event recorded.'}
            </p>
          </div>
        )}
      </div>

      {/* Ask AI Section */}
      <div className="bg-white rounded-3xl p-6 border border-[#EEEAFE] shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#3538CD]" />
            <h3 className="text-sm font-bold text-[#25264A]">Ask About Your Memories</h3>
          </div>
          <span className="text-[11px] text-[#77778A]">Visual Memory Assistant</span>
        </div>

        <form onSubmit={handleAskSubmit} className="relative">
          <input
            type="text"
            placeholder="Ask about your memories, visits, or belongings..."
            value={aiQuestion}
            onChange={(e) => setAiQuestion(e.target.value)}
            className="w-full pl-5 pr-28 py-4 bg-[#FFF8EE] border border-[#D9D2FC] rounded-2xl text-sm font-medium text-[#25264A] placeholder-[#77778A] focus:outline-hidden focus:border-[#3538CD] shadow-inner"
          />
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const sample = sampleQuestions[Math.floor(Math.random() * sampleQuestions.length)];
                setAiQuestion(sample);
              }}
              title="Voice query simulation"
              className="p-2 text-[#77778A] hover:text-[#3538CD] hover:bg-white rounded-xl transition-colors cursor-pointer"
            >
              <Mic className="w-5 h-5" />
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-[#3538CD] hover:bg-[#292B9E] text-white text-xs font-bold rounded-xl transition-colors shadow-xs cursor-pointer"
            >
              Ask
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-semibold text-[#77778A]">Try asking:</span>
          {sampleQuestions.map((q, idx) => (
            <button
              type="button"
              key={idx}
              onClick={() => navigate(`/patient/ask-ai?q=${encodeURIComponent(q)}`)}
              className="text-xs bg-[#FFF8EE] hover:bg-[#EEEAFE] text-[#25264A] hover:text-[#3538CD] border border-[#EEEAFE] px-3 py-1.5 rounded-xl transition-colors cursor-pointer text-left font-medium"
            >
              &ldquo;{q}&rdquo;
            </button>
          ))}
        </div>
      </div>

      {/* Daily Medication Reminder Card */}
      {currentMedication && (
        <div className="bg-white rounded-3xl p-6 border border-[#EEEAFE] shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#EEEAFE]">
            <div className="flex items-center gap-2">
              <Pill className="w-5 h-5 text-[#3538CD]" />
              <h3 className="text-sm font-bold text-[#25264A]">Daily Medication Reminder</h3>
            </div>
            <span className="text-xs font-semibold text-[#77778A]">
              {currentMedication.reminderStatus}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#FFF8EE] p-5 rounded-2xl border border-[#EEEAFE]">
            <div>
              <p className="text-base font-bold text-[#25264A]">{currentMedication.name}</p>
              <p className="text-xs font-mono font-semibold text-[#3538CD] mt-0.5">
                {currentMedication.dosage} · Scheduled for {currentMedication.timeSlot}
              </p>
              <p className="text-xs text-[#77778A] mt-2">
                <strong>Guidance:</strong> {currentMedication.instructions}
              </p>
            </div>

            {currentMedication.reminderStatus !== 'Acknowledged by patient' ? (
              <button
                type="button"
                onClick={() => handleTakenClick(currentMedication.id, currentMedication.name)}
                className="w-full sm:w-auto px-6 py-4 bg-[#3538CD] hover:bg-[#292B9E] text-white text-sm font-bold rounded-2xl shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 shrink-0 min-h-[48px]"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>I&apos;ve taken it</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 text-emerald-700 font-bold text-xs bg-white px-4 py-3 rounded-2xl border border-emerald-200 shadow-xs">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>Acknowledged for Today</span>
              </div>
            )}
          </div>

          <p className="text-[11px] text-[#77778A] text-center sm:text-left">
            *Tapping &quot;I&apos;ve taken it&quot; saves your self-reported confirmation to your personal daily log.
          </p>
        </div>
      )}

      {/* Today's Captured Memories */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#25264A]">Today&apos;s Captured Memories</h3>
            <p className="text-xs text-[#77778A]">Moments from Wednesday, Oct 14</p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/patient/timeline')}
            className="text-xs font-bold text-[#3538CD] hover:underline flex items-center gap-1 cursor-pointer"
          >
            See all timeline <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {displayMemories.map((memory) => (
            <div
              key={memory.id}
              onClick={() => navigate(`/patient/memory/${memory.id}`)}
              className="bg-white rounded-3xl border border-[#EEEAFE] overflow-hidden shadow-xs hover:shadow-md transition-all cursor-pointer group flex flex-col"
            >
              <div className="relative h-44 w-full bg-[#EEEAFE] overflow-hidden">
                <img
                  src={memory.imageUrl}
                  alt={memory.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-500"
                />
                <div className="absolute top-3 left-3 bg-white/90 backdrop-blur-xs px-2.5 py-1 rounded-xl text-[11px] font-bold text-[#25264A] shadow-xs">
                  {memory.timestamp}
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between">
                <div>
                  <h4 className="text-sm font-bold text-[#25264A] group-hover:text-[#3538CD] transition-colors">
                    {memory.title}
                  </h4>
                  <p className="text-xs text-[#77778A] flex items-center gap-1 mt-1">
                    <MapPin className="w-3.5 h-3.5 text-[#3538CD]" />
                    {memory.location}
                  </p>
                  <p className="text-xs text-[#25264A] mt-2 line-clamp-2 leading-relaxed bg-[#FFF8EE] p-2.5 rounded-xl border border-[#EEEAFE]">
                    {memory.summary}
                  </p>
                </div>

                <div className="pt-3 mt-3 border-t border-[#EEEAFE] flex items-center justify-between text-xs font-semibold text-[#3538CD]">
                  <span>View Memory Details</span>
                  <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Daily Wellness Highlights */}
      <div className="bg-white rounded-3xl p-6 border border-[#EEEAFE] shadow-xs space-y-4">
        <h3 className="text-sm font-bold text-[#25264A] pb-2 border-b border-[#EEEAFE]">
          Your Daily Highlights
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-4 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE]">
            <span className="text-[#77778A] block mb-1">Morning Garden Walk</span>
            <span className="text-base font-bold text-[#25264A] tabular-nums">
              {activePatient.dailySteps} Paces
            </span>
            <p className="text-[11px] text-emerald-700 font-semibold mt-1">Completed with cane</p>
          </div>

          <div className="p-4 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE]">
            <span className="text-[#77778A] block mb-1">Restful Night Sleep</span>
            <span className="text-base font-bold text-[#25264A] tabular-nums">
              {activePatient.sleepDuration}
            </span>
            <p className="text-[11px] text-emerald-700 font-semibold mt-1">Peaceful resting</p>
          </div>

          <div className="p-4 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE]">
            <span className="text-[#77778A] block mb-1">{activePatient.nextFamilyEvent.title}</span>
            <span className="text-base font-bold text-[#25264A]">{activePatient.nextFamilyEvent.time}</span>
            <p className="text-[11px] text-[#3538CD] font-semibold mt-1">
              {activePatient.nextFamilyEvent.person}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
