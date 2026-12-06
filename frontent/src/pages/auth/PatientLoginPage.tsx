import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Heart, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const PatientLoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { activePatient, loginAsPatient } = useApp();

  const [pin, setPin] = useState('1234');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loginAsPatient();
    navigate('/patient');
  };

  return (
    <div className="min-h-screen bg-[#FFF8EE] flex flex-col justify-center p-4 sm:p-8">
      <div className="max-w-md w-full mx-auto bg-white rounded-3xl border border-[#EEEAFE] shadow-xl p-8 sm:p-10 space-y-6">
        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#77778A] hover:text-[#3538CD] transition-colors mb-6"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Welcome</span>
          </Link>

          <div className="w-12 h-12 rounded-2xl bg-[#FFF8EE] text-[#3538CD] flex items-center justify-center border border-[#EEEAFE] mb-3">
            <Heart className="w-6 h-6 text-rose-500" />
          </div>

          <h1 className="text-2xl font-bold text-[#25264A]">Resident Companion</h1>
          <p className="text-xs text-[#77778A] mt-1">
            Open your personal memory album, daily reminders, and live memory camera.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Resident Profile Card */}
          <div className="p-4 rounded-2xl border border-[#3538CD] bg-[#EEEAFE]/70 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-white shrink-0 border border-[#D9D2FC] flex items-center justify-center text-xs font-bold text-[#3538CD]">
                <span>HM</span>
              </div>
              <div>
                <p className="text-sm font-bold text-[#25264A]">{activePatient.name}</p>
                <p className="text-[11px] text-[#77778A]">{activePatient.homeLocation}</p>
              </div>
            </div>

            <CheckCircle2 className="w-5 h-5 text-[#3538CD] shrink-0" />
          </div>

          {/* Simple Access PIN */}
          <div>
            <label htmlFor="companion-pin" className="block text-xs font-bold text-[#25264A] mb-1.5">
              Easy Companion PIN
            </label>
            <input
              id="companion-pin"
              type="password"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="w-full text-center tracking-widest text-lg font-mono py-3 bg-[#FFF8EE] border border-[#EEEAFE] rounded-2xl text-[#25264A] focus:outline-hidden focus:border-[#3538CD]"
            />
            <span className="text-[11px] text-[#77778A] block mt-1.5 text-center">
              Demo PIN default: 1234
            </span>
          </div>

          <button
            type="submit"
            className="w-full py-4 min-h-[48px] bg-[#3538CD] hover:bg-[#292B9E] text-white text-sm font-bold rounded-2xl transition-all shadow-md cursor-pointer"
          >
            Open My Companion
          </button>
        </form>

        <div className="text-center pt-1">
          <p className="text-[11px] text-[#77778A]">
            Family Contact: {activePatient.familyContact.name} ({activePatient.familyContact.relationship})
          </p>
        </div>
      </div>
    </div>
  );
};
