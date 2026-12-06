import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, Clock, MapPin, ChevronRight, Sparkles, Filter } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const PatientTimelinePage: React.FC = () => {
  const { activePatient, permanentMemories } = useApp();
  const navigate = useNavigate();

  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'yesterday' | 'earlier'>('all');

  const patientMemories = permanentMemories.filter(m => m.patientId === activePatient.id);

  const filteredMemories = patientMemories.filter((mem) => {
    if (dateFilter === 'all') return true;
    return mem.dateKey === dateFilter;
  });

  return (
    <div className="space-y-6">
      {/* Title */}
      <div>
        <h1 className="text-xl font-bold text-[#25264A]">Your Daily Memory Timeline</h1>
        <p className="text-xs text-[#77778A] mt-0.5">
          Walk back through your days, family moments, and outdoor activities.
        </p>
      </div>

      {/* Date Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(['all', 'today', 'yesterday', 'earlier'] as const).map((filter) => (
          <button
            key={filter}
            onClick={() => setDateFilter(filter)}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 min-h-[44px] ${
              dateFilter === filter
                ? 'bg-[#3538CD] text-white shadow-xs'
                : 'bg-white text-[#77778A] hover:text-[#25264A] border border-[#EEEAFE]'
            }`}
          >
            {filter === 'all'
              ? 'All Memories'
              : filter === 'today'
              ? 'Today (Oct 14)'
              : filter === 'yesterday'
              ? 'Yesterday (Oct 13)'
              : 'Earlier This Week'}
          </button>
        ))}
      </div>

      {/* Timeline Event Stream */}
      <div className="space-y-4">
        {filteredMemories.length > 0 ? (
          filteredMemories.map((memory) => (
            <div
              key={memory.id}
              onClick={() => navigate(`/patient/memory/${memory.id}`)}
              className="bg-white rounded-3xl border border-[#EEEAFE] p-4 sm:p-5 shadow-xs hover:shadow-md transition-all cursor-pointer group flex flex-col sm:flex-row gap-5 items-start"
            >
              <div className="relative w-full sm:w-48 h-40 rounded-2xl overflow-hidden bg-[#EEEAFE] shrink-0">
                <img
                  src={memory.imageUrl}
                  alt={memory.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-500"
                />
                <div className="absolute top-2.5 left-2.5 bg-white/90 backdrop-blur-xs px-2 py-0.5 rounded-lg text-[10px] font-bold text-[#25264A]">
                  {memory.formattedDate}
                </div>
              </div>

              <div className="flex-1 min-w-0 flex flex-col justify-between self-stretch">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-semibold text-[#3538CD] bg-[#EEEAFE] px-2.5 py-0.5 rounded-lg">
                      {memory.timestamp}
                    </span>
                    <span className="text-[11px] text-[#77778A]">{memory.category}</span>
                  </div>

                  <h3 className="text-base font-bold text-[#25264A] group-hover:text-[#3538CD] transition-colors mt-1">
                    {memory.title}
                  </h3>

                  <p className="text-xs text-[#77778A] flex items-center gap-1.5 mt-1">
                    <MapPin className="w-3.5 h-3.5 text-[#3538CD]" />
                    <span>{memory.location}</span>
                  </p>

                  <p className="text-xs text-[#25264A] mt-2.5 leading-relaxed bg-[#FFF8EE] p-3 rounded-2xl border border-[#EEEAFE]">
                    {memory.summary}
                  </p>
                </div>

                <div className="pt-3 mt-3 border-t border-[#EEEAFE] flex items-center justify-between text-xs font-semibold text-[#3538CD]">
                  <span>View Memory Details</span>
                  <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            </div>
          ))
        ) : (
          <div className="bg-white rounded-3xl p-12 text-center border border-[#EEEAFE]">
            <p className="text-sm font-bold text-[#25264A]">No memories recorded for this date</p>
            <p className="text-xs text-[#77778A] mt-1">
              Select &quot;All Memories&quot; to view your full history.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
