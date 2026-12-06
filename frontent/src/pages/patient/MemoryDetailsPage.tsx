import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, MapPin, Clock, ShieldCheck, Sparkles, Star, Info, ChevronRight } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const MemoryDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { permanentMemories, toggleFavoriteMemory, activePatient } = useApp();

  const memory = permanentMemories.find(m => m.id === id) || permanentMemories[0];
  const relatedMemories = permanentMemories.filter(m => m.id !== memory.id && m.patientId === memory.patientId).slice(0, 2);

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      {/* Back Button */}
      <button
        onClick={() => navigate(-1)}
        className="flex items-center gap-2 text-xs font-bold text-[#77778A] hover:text-[#3538CD] transition-colors cursor-pointer py-1"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Timeline</span>
      </button>

      {/* Main Memory Details Card */}
      <div className="bg-white rounded-3xl border border-[#EEEAFE] overflow-hidden shadow-xs">
        {/* Large Representative Photograph */}
        <div className="relative h-72 sm:h-96 w-full bg-[#EEEAFE] overflow-hidden">
          <img
            src={memory.imageUrl}
            alt={memory.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute top-4 left-4 bg-white/95 backdrop-blur-md px-3.5 py-1.5 rounded-2xl text-xs font-bold text-[#25264A] shadow-md">
            {memory.formattedDate} · {memory.timestamp}
          </div>

          <button
            onClick={() => toggleFavoriteMemory(memory.id)}
            className="absolute top-4 right-4 p-2 rounded-2xl bg-white/95 backdrop-blur-md text-[#77778A] hover:text-amber-500 shadow-md transition-colors cursor-pointer"
            aria-label="Save to favorites"
          >
            <Star className={`w-5 h-5 ${memory.isFavorite ? 'fill-amber-400 text-amber-500' : ''}`} />
          </button>
        </div>

        {/* Memory Content */}
        <div className="p-6 sm:p-8 space-y-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xs font-bold text-[#3538CD] bg-[#EEEAFE] px-3 py-1 rounded-xl">
                {memory.category}
              </span>
              <span className="text-xs text-[#77778A] font-medium">
                {memory.confidence}% match confidence
              </span>
            </div>

            <h1 className="text-2xl font-bold text-[#25264A]">{memory.title}</h1>

            <p className="text-xs text-[#77778A] flex items-center gap-1.5 mt-2">
              <MapPin className="w-4 h-4 text-[#3538CD]" />
              <span className="font-semibold text-[#25264A]">{memory.location}</span>
            </p>
          </div>

          {/* Friendly Summary Card */}
          <div className="p-5 rounded-3xl bg-[#FFF8EE] border border-[#EEEAFE] space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#77778A]">
              Story of the Memory
            </h3>
            <p className="text-sm text-[#25264A] leading-relaxed font-medium">
              {memory.summary}
            </p>
          </div>

          {/* Supporting Observations */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#77778A]">
              Recorded Observations
            </h3>
            <div className="space-y-2">
              {memory.supportingObservations.map((obs, index) => (
                <div
                  key={index}
                  className="flex items-start gap-2.5 text-xs text-[#25264A] bg-[#FFF8EE]/60 p-3 rounded-2xl border border-[#EEEAFE]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#3538CD] shrink-0 mt-0.5" />
                  <span className="leading-snug">{obs}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Privacy & Uncertainty Notice */}
          <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 text-xs text-amber-950 space-y-1">
            <div className="flex items-center gap-2 font-bold text-amber-900">
              <Info className="w-4 h-4 text-amber-700" />
              <span>Sensor & Privacy Integrity Note</span>
            </div>
            <p className="text-[11px] leading-relaxed text-amber-900">
              {memory.uncertaintyNotes ||
                'Private audio is not stored; moments and interactions are summarized from visual observations.'}
            </p>
            <p className="text-[10px] text-amber-800 font-mono pt-1">
              Data Source: {memory.source}
            </p>
          </div>
        </div>
      </div>

      {/* Related Memories */}
      {relatedMemories.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-[#25264A]">Other Memories from This Week</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {relatedMemories.map((rel) => (
              <div
                key={rel.id}
                onClick={() => navigate(`/patient/memory/${rel.id}`)}
                className="bg-white rounded-3xl border border-[#EEEAFE] p-4 shadow-xs hover:shadow-md transition-all cursor-pointer flex items-center gap-4 group"
              >
                <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#EEEAFE] shrink-0">
                  <img
                    src={rel.imageUrl}
                    alt={rel.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-[#25264A] truncate group-hover:text-[#3538CD] transition-colors">
                    {rel.title}
                  </p>
                  <p className="text-[11px] text-[#77778A] mt-0.5">{rel.formattedDate}</p>
                </div>
                <ChevronRight className="w-4 h-4 text-[#77778A] group-hover:translate-x-1 transition-transform" />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
