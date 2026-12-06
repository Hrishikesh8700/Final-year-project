import React from 'react';
import { useNavigate } from 'react-router-dom';
import { BrainCircuit, Heart, Shield, CheckCircle2, ArrowRight, Camera, Sparkles } from 'lucide-react';

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[#FFF8EE] flex flex-col justify-between p-6 sm:p-10">
      {/* Top Bar */}
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between gap-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#3538CD] text-white flex items-center justify-center shadow-xs shrink-0">
            <BrainCircuit className="w-5 h-5" />
          </div>
          <span className="text-lg font-bold text-[#25264A] tracking-tight whitespace-nowrap shrink-0">
            AI Visual Memory Assistant
          </span>
        </div>

        <button
          type="button"
          onClick={() => navigate('/login/patient')}
          className="px-5 py-2.5 min-h-[44px] bg-[#3538CD] hover:bg-[#292B9E] text-white text-xs font-bold rounded-2xl transition-colors shadow-xs cursor-pointer whitespace-nowrap shrink-0"
        >
          Open Companion
        </button>
      </header>

      {/* Main Resident Companion Entry */}
      <main className="max-w-3xl w-full mx-auto my-auto py-10 space-y-6">
        <div className="bg-white rounded-3xl border border-[#EEEAFE] p-8 sm:p-10 shadow-xs space-y-6">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#3538CD]">
            <Heart className="w-4 h-4 text-rose-500" />
            <span>Resident Companion</span>
            <span aria-hidden="true">·</span>
            <span>Hrishikesh Mhaske</span>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl font-extrabold text-[#25264A] tracking-tight text-balance leading-tight">
              Care, memories, and peace of mind — together.
            </h1>

            <p className="text-sm text-[#77778A] leading-relaxed">
              Sign in to access your private daily photo timeline, gentle medication reminders, live memory camera snapshots, and friendly AI memory recall.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs text-[#25264A]">
            <div className="flex items-center gap-2.5 p-3.5 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE]">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Daily photo timeline &amp; cherished moments</span>
            </div>
            <div className="flex items-center gap-2.5 p-3.5 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE]">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>One-tap daily medication reminders</span>
            </div>
            <div className="flex items-center gap-2.5 p-3.5 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE]">
              <Sparkles className="w-4 h-4 text-[#3538CD] shrink-0" />
              <span>Ask AI assistant for everyday recall</span>
            </div>
            <div className="flex items-center gap-2.5 p-3.5 rounded-2xl bg-[#FFF8EE] border border-[#EEEAFE]">
              <Camera className="w-4 h-4 text-[#3538CD] shrink-0" />
              <span>Live Python vision session &amp; stranger registration</span>
            </div>
          </div>

          <div className="pt-6 border-t border-[#EEEAFE] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => navigate('/login/patient')}
              className="w-full sm:w-auto px-6 py-4 min-h-[48px] bg-[#3538CD] hover:bg-[#292B9E] text-white text-sm font-bold rounded-2xl transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer whitespace-nowrap"
            >
              <span>Continue as Hrishikesh</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 text-xs text-[#77778A]">
              <Shield className="w-4 h-4 text-[#3538CD] shrink-0" />
              <span>Personal photos are visible only after sign-in.</span>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="max-w-6xl w-full mx-auto text-center text-[11px] text-[#77778A] pt-6 border-t border-[#EEEAFE]">
        AI Visual Memory Assistant · Personal Resident Companion
      </footer>
    </div>
  );
};
