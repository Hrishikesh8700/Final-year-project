/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { VisionSessionProvider } from './context/VisionSessionContext';

// Landing & Resident Login
import { LandingPage } from './pages/LandingPage';
import { PatientLoginPage } from './pages/auth/PatientLoginPage';

// Resident Companion Views
import { PatientLayout } from './components/patient/PatientLayout';
import { PatientDashboardPage } from './pages/patient/PatientDashboardPage';
import { PatientTimelinePage } from './pages/patient/PatientTimelinePage';
import { MemoryDetailsPage } from './pages/patient/MemoryDetailsPage';
import { PatientGalleryPage } from './pages/patient/PatientGalleryPage';
import { PatientAskAiPage } from './pages/patient/PatientAskAiPage';
import { VisionDashboardPage } from './pages/patient/VisionDashboardPage';

export default function App() {
  return (
    <AppProvider>
      <VisionSessionProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Landing & Resident Sign-In */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<PatientLoginPage />} />
            <Route path="/login/patient" element={<PatientLoginPage />} />

            {/* Resident Personal Daily Companion */}
            <Route path="/patient" element={<PatientLayout />}>
              <Route index element={<PatientDashboardPage />} />
              <Route path="vision" element={<VisionDashboardPage />} />
              <Route path="camera" element={<VisionDashboardPage />} />
              <Route path="timeline" element={<PatientTimelinePage />} />
              <Route path="memory/:id" element={<MemoryDetailsPage />} />
              <Route path="gallery" element={<PatientGalleryPage />} />
              <Route path="ask-ai" element={<PatientAskAiPage />} />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </VisionSessionProvider>
    </AppProvider>
  );
}
