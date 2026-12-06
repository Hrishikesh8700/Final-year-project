import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import {
  ResidentProfile,
  PermanentMemory,
  initialResident,
  initialPermanentMemories,
} from '../data/mockData';

interface AppContextType {
  isAuthenticated: boolean;
  activePatient: ResidentProfile;
  permanentMemories: PermanentMemory[];
  loginAsPatient: () => void;
  logout: () => void;
  acknowledgeMedication: (medicationId: string) => void;
  toggleFavoriteMemory: (memoryId: string) => void;
  updateProfilePhoto: (imageUrl: string) => void;
  replaceMemoryPhoto: (memoryId: string, imageUrl: string) => void;
  addCapturedMemory: (params: {
    imageUrl: string;
    title: string;
    summary: string;
    location?: string;
    observations?: string[];
    category?: PermanentMemory['category'];
    source?: string;
  }) => PermanentMemory;
  resetDemoData: () => void;
}

const STORAGE_KEYS = {
  AUTH: 'avma_resident_auth',
  RESIDENT: 'avma_resident_profile',
  PERM_MEMORIES: 'avma_resident_memories',
};

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return localStorage.getItem(STORAGE_KEYS.AUTH) === 'true';
  });

  const [activePatient, setActivePatient] = useState<ResidentProfile>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.RESIDENT);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error(e);
      }
    }
    return initialResident;
  });

  const [permanentMemories, setPermanentMemories] = useState<PermanentMemory[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.PERM_MEMORIES);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error(e);
      }
    }
    return initialPermanentMemories;
  });

  useEffect(() => {
    if (isAuthenticated) {
      localStorage.setItem(STORAGE_KEYS.AUTH, 'true');
    } else {
      localStorage.removeItem(STORAGE_KEYS.AUTH);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.RESIDENT, JSON.stringify(activePatient));
    } catch (e) {
      console.warn('Could not persist profile to localStorage:', e);
    }
  }, [activePatient]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.PERM_MEMORIES, JSON.stringify(permanentMemories));
    } catch (e) {
      console.warn('Could not persist memories to localStorage:', e);
    }
  }, [permanentMemories]);

  const loginAsPatient = () => {
    setIsAuthenticated(true);
  };

  const logout = () => {
    setIsAuthenticated(false);
  };

  const acknowledgeMedication = (medicationId: string) => {
    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setActivePatient((prev) => ({
      ...prev,
      medications: prev.medications.map((m) =>
        m.id === medicationId
          ? {
              ...m,
              reminderStatus: 'Acknowledged by patient',
              lastAcknowledgement: `Today at ${timeNow} (Self-reported)`,
            }
          : m
      ),
    }));
  };

  const toggleFavoriteMemory = (memoryId: string) => {
    setPermanentMemories((prev) =>
      prev.map((m) => (m.id === memoryId ? { ...m, isFavorite: !m.isFavorite } : m))
    );
  };

  const updateProfilePhoto = (imageUrl: string) => {
    setActivePatient((prev) => ({
      ...prev,
      photoUrl: imageUrl,
    }));
  };

  const replaceMemoryPhoto = (memoryId: string, imageUrl: string) => {
    setPermanentMemories((prev) =>
      prev.map((m) => (m.id === memoryId ? { ...m, imageUrl } : m))
    );
  };

  const addCapturedMemory = ({
    imageUrl,
    title,
    summary,
    location = 'Garden Home · Living Area',
    observations = [],
    category = 'Live Snapshot',
    source = 'Personal Photo Upload / Camera',
  }: {
    imageUrl: string;
    title: string;
    summary: string;
    location?: string;
    observations?: string[];
    category?: PermanentMemory['category'];
    source?: string;
  }): PermanentMemory => {
    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const newMemory: PermanentMemory = {
      id: `mem-${Date.now().toString().slice(-4)}`,
      patientId: activePatient.id,
      title,
      timestamp: `Today at ${timeNow}`,
      dateKey: 'today',
      formattedDate: new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      }),
      location,
      imageUrl,
      summary,
      supportingObservations:
        observations.length > 0
          ? observations
          : ['Added to your Resident Companion memory album'],
      confidence: 95,
      source,
      isFavorite: false,
      category,
    };

    setPermanentMemories((prev) => [newMemory, ...prev]);
    return newMemory;
  };

  const resetDemoData = () => {
    setActivePatient(initialResident);
    setPermanentMemories(initialPermanentMemories);
    localStorage.removeItem(STORAGE_KEYS.RESIDENT);
    localStorage.removeItem(STORAGE_KEYS.PERM_MEMORIES);
  };

  return (
    <AppContext.Provider
      value={{
        isAuthenticated,
        activePatient,
        permanentMemories,
        loginAsPatient,
        logout,
        acknowledgeMedication,
        toggleFavoriteMemory,
        updateProfilePhoto,
        replaceMemoryPhoto,
        addCapturedMemory,
        resetDemoData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
