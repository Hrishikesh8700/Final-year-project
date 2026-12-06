import React, { useRef, useState } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { Home, Calendar, Image as ImageIcon, MessageSquareQuote, Camera, LogOut, Upload } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { readAndCompressImageFile } from '../../utils/imageUpload';

export const PatientLayout: React.FC = () => {
  const { activePatient, logout, updateProfilePhoto } = useApp();
  const navigate = useNavigate();
  const [avatarError, setAvatarError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const navTabs = [
    { name: 'Home', to: '/patient', icon: Home, end: true },
    { name: 'Vision', to: '/patient/vision', icon: Camera, end: false },
    { name: 'Timeline', to: '/patient/timeline', icon: Calendar, end: false },
    { name: 'Gallery', to: '/patient/gallery', icon: ImageIcon, end: false },
    { name: 'Ask AI', to: '/patient/ask-ai', icon: MessageSquareQuote, end: false },
  ];

  const handleProfilePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readAndCompressImageFile(file, 600, 0.85);
      updateProfilePhoto(dataUrl);
      setAvatarError(false);
    } catch (err) {
      console.error('Could not upload profile photo:', err);
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF8EE] flex flex-col justify-between selection:bg-[#EEEAFE]">
      {/* Top Resident Companion Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#EEEAFE] px-4 sm:px-6 py-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          {/* Resident Greeting + Profile Photo Upload */}
          <div className="flex items-center gap-3 min-w-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleProfilePhotoChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Click to upload your own profile photo"
              aria-label="Upload your own profile photo"
              className="relative w-11 h-11 rounded-2xl overflow-hidden bg-[#EEEAFE] border border-[#D9D2FC] shrink-0 flex items-center justify-center text-xs font-bold text-[#3538CD] group cursor-pointer"
            >
              {!avatarError ? (
                <img
                  src={activePatient.photoUrl}
                  alt={activePatient.name}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>HM</span>
              )}
              <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                <Upload className="w-4 h-4" />
              </span>
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-[#25264A] tracking-tight truncate">
                Good morning, {activePatient.name.split(' ')[0]}
              </h1>
              <p className="text-[11px] text-[#77778A] font-medium truncate">
                Wednesday, Oct 14 · Resident Companion
              </p>
            </div>
          </div>

          {/* Desktop Nav Links */}
          <nav className="hidden md:flex items-center gap-1 bg-[#FFF8EE] p-1.5 rounded-2xl border border-[#EEEAFE]">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <NavLink
                  key={tab.name}
                  to={tab.to}
                  end={tab.end}
                  className={({ isActive }) =>
                    `flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-[#3538CD] text-white shadow-xs'
                        : 'text-[#77778A] hover:text-[#25264A] hover:bg-white'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.name}</span>
                </NavLink>
              );
            })}
          </nav>

          {/* Sign Out */}
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            title="Sign Out"
            className="min-h-[44px] px-3 py-2 text-[#77778A] hover:text-[#25264A] hover:bg-[#FFF8EE] rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-semibold shrink-0 whitespace-nowrap"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Main Resident Companion Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10">
        <Outlet />
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#EEEAFE] px-2 py-1.5 shadow-lg">
        <div className="grid grid-cols-5 items-center gap-1">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.name}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center py-2 min-h-[44px] rounded-xl text-[10px] font-semibold transition-all ${
                    isActive
                      ? 'text-[#3538CD] bg-[#EEEAFE]'
                      : 'text-[#77778A] hover:text-[#25264A]'
                  }`
                }
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{tab.name}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
