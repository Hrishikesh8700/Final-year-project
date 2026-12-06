import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles,
  BookmarkPlus,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  X,
  FileText,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { PermanentMemory } from '../../data/mockData';
import { LiveTranscriptEntry } from '../../hooks/useGeminiLive';
import {
  summarizeSessionWithGemini,
  buildLocalTranscriptDraft,
  SummarizedMemoryDraft,
} from '../../services/memorySummarizer';

interface SummarizeAndStorePanelProps {
  transcripts: LiveTranscriptEntry[];
  snapshotUrl?: string | null;
  onCaptureFreshSnapshot?: () => string | null;
  sourceLabel?: string;
}

const CATEGORIES: PermanentMemory['category'][] = [
  'Family & Social',
  'Outdoor & Nature',
  'Wellness & Rest',
  'Meals & Dining',
  'Live Snapshot',
];

export const SummarizeAndStorePanel: React.FC<SummarizeAndStorePanelProps> = ({
  transcripts,
  snapshotUrl,
  onCaptureFreshSnapshot,
  sourceLabel = 'Memory Companion',
}) => {
  const navigate = useNavigate();
  const { activePatient, addCapturedMemory } = useApp();

  const [isSummarizing, setIsSummarizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<SummarizedMemoryDraft | null>(null);
  const [draftImageUrl, setDraftImageUrl] = useState<string | null>(null);
  const [storedMemoryId, setStoredMemoryId] = useState<string | null>(null);

  const hasContent = transcripts.length > 0 || Boolean(snapshotUrl);

  const resolveSnapshot = (): string | null => {
    if (snapshotUrl) return snapshotUrl;
    if (onCaptureFreshSnapshot) {
      return onCaptureFreshSnapshot();
    }
    return null;
  };

  const handleSummarizeWithGemini = async () => {
    setErrorMsg(null);
    setStoredMemoryId(null);

    const resolvedImg = resolveSnapshot();
    if (transcripts.length === 0 && !resolvedImg) {
      setErrorMsg('Start a voice conversation or capture a camera frame first before summarizing an event.');
      return;
    }

    setIsSummarizing(true);
    try {
      const result = await summarizeSessionWithGemini({
        transcriptLines: transcripts.map((t) => ({
          role: t.role,
          text: t.text,
          timestamp: t.timestamp,
        })),
        snapshotBase64: resolvedImg,
        residentName: activePatient.name,
        homeLocation: activePatient.homeLocation,
      });
      setDraft(result);
      setDraftImageUrl(resolvedImg);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to summarize this event right now.');
    } finally {
      setIsSummarizing(false);
    }
  };

  const handleDraftLocally = () => {
    const resolvedImg = resolveSnapshot();
    if (transcripts.length === 0 && !resolvedImg) {
      setErrorMsg('Speak in the voice session or capture a camera frame first.');
      return;
    }
    setErrorMsg(null);
    setStoredMemoryId(null);
    const localDraft = buildLocalTranscriptDraft({
      transcriptLines: transcripts,
      residentName: activePatient.name,
      homeLocation: activePatient.homeLocation,
      hasSnapshot: Boolean(resolvedImg),
    });
    setDraft(localDraft);
    setDraftImageUrl(resolvedImg);
  };

  const handleStoreEvent = () => {
    if (!draft) return;
    const saved = addCapturedMemory({
      imageUrl: draftImageUrl || activePatient.photoUrl,
      title: draft.title.trim() || 'Companion Moment',
      summary: draft.summary.trim() || 'Recorded Resident Companion moment.',
      location: draft.location.trim() || activePatient.homeLocation,
      observations: draft.observations,
      category: draft.category,
      source: draft.isLocalDraft ? `${sourceLabel} (Transcript Draft)` : sourceLabel,
    });
    setStoredMemoryId(saved.id);
    setDraft(null);
  };

  return (
    <div className="bg-white rounded-3xl border border-[#EEEAFE] p-4 sm:p-5 shadow-xs space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#25264A] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#3538CD]" />
            <span>Summarize &amp; Store Event</span>
          </h3>
          <p className="text-xs text-[#77778A] mt-0.5">
            Turn your live conversation and camera frame into a saved Memory Timeline entry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSummarizeWithGemini}
            disabled={isSummarizing}
            className="px-4 py-2.5 min-h-[44px] bg-[#3538CD] hover:bg-[#292B9E] disabled:opacity-60 text-white text-xs font-bold rounded-2xl transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shadow-xs"
          >
            {isSummarizing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{isSummarizing ? 'Summarizing...' : 'Summarize Event'}</span>
          </button>

          {hasContent && !draft && (
            <button
              type="button"
              onClick={handleDraftLocally}
              className="px-3.5 py-2.5 min-h-[44px] bg-[#FFF8EE] hover:bg-[#EEEAFE] text-[#25264A] border border-[#EEEAFE] text-xs font-semibold rounded-2xl transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <BookmarkPlus className="w-4 h-4 text-[#3538CD]" />
              <span>Quick Draft</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {hasContent && (
            <button
              type="button"
              onClick={handleDraftLocally}
              className="px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>Draft Directly from Transcript Instead</span>
            </button>
          )}
        </div>
      )}

      {storedMemoryId && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Summarized event stored to Hrishikesh&apos;s Memory Timeline.</span>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/patient/memory/${storedMemoryId}`)}
            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>Open Memory</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {draft && (
        <div className="p-4 rounded-2xl bg-[#FFF8EE] border border-[#D9D2FC] space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-[#EEEAFE] pb-2">
            <span className="text-xs font-bold text-[#25264A]">
              Review Summarized Event Before Saving
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            <div className="sm:col-span-4 space-y-2">
              <div className="aspect-video rounded-xl overflow-hidden bg-slate-900 border border-[#EEEAFE]">
                <img
                  src={draftImageUrl || activePatient.photoUrl}
                  alt="Event thumbnail"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <p className="text-[11px] text-[#77778A]">
                {draftImageUrl ? 'Attached camera frame' : 'Using profile thumbnail'}
              </p>
            </div>

            <div className="sm:col-span-8 space-y-2.5 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-[#77778A] mb-1">
                  Event Title
                </label>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-[#EEEAFE] rounded-xl text-xs font-bold text-[#25264A] focus:outline-hidden focus:border-[#3538CD]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#77778A] mb-1">
                  Event Summary
                </label>
                <textarea
                  rows={3}
                  value={draft.summary}
                  onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-[#EEEAFE] rounded-xl text-xs text-[#25264A] leading-relaxed focus:outline-hidden focus:border-[#3538CD]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[#77778A] mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    value={draft.location}
                    onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-[#EEEAFE] rounded-xl text-xs text-[#25264A] focus:outline-hidden focus:border-[#3538CD]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#77778A] mb-1">
                    Category
                  </label>
                  <select
                    value={draft.category}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        category: e.target.value as PermanentMemory['category'],
                      })
                    }
                    className="w-full px-3 py-2 bg-white border border-[#EEEAFE] rounded-xl text-xs text-[#25264A] focus:outline-hidden focus:border-[#3538CD]"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#EEEAFE]">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="px-3.5 py-2 min-h-[40px] bg-white hover:bg-rose-50 text-[#77778A] hover:text-rose-700 border border-[#EEEAFE] text-xs font-semibold rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleStoreEvent}
              className="px-4 py-2 min-h-[40px] bg-[#25264A] hover:bg-[#1a1b35] text-white text-xs font-bold rounded-xl cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <BookmarkPlus className="w-4 h-4" />
              <span>Store in Memory Timeline</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
