import { PermanentMemory, ResidentProfile } from '../data/mockData';
import { LiveTranscriptEntry } from '../hooks/useGeminiLive';

export interface SummarizedMemoryDraft {
  title: string;
  summary: string;
  location: string;
  category: PermanentMemory['category'];
  observations: string[];
  modelUsed: string;
  isLocalDraft?: boolean;
}

export function buildResidentSystemInstruction(
  resident: ResidentProfile,
  memories: PermanentMemory[]
): string {
  const recentMems = memories
    .slice(0, 6)
    .map((m) => `- ${m.timestamp} (${m.location}): ${m.title} — ${m.summary}`)
    .join('\n');

  const medsList = resident.medications
    .map((m) => `- ${m.name} (${m.dosage}) at ${m.timeSlot} — Status: ${m.reminderStatus}`)
    .join('\n');

  return `You are the AI Visual Memory Assistant serving as the personal Resident Companion for ${resident.name}.
Resident Profile:
- Name: ${resident.name} (Age ${resident.age})
- Home: ${resident.homeLocation}
- Family Contact: ${resident.familyContact.name} (${resident.familyContact.relationship})
- Next Family Event: ${resident.nextFamilyEvent.title} (${resident.nextFamilyEvent.time}, ${resident.nextFamilyEvent.person})

Recent Stored Memory Timeline:
${recentMems}

Today's Medication Schedule:
${medsList}

Guidelines:
1. Speak warmly, patiently, clearly, and concisely in a reassuring, respectful tone.
2. When live camera frames are shared with you, describe only what you directly see without inventing details.
3. Help ${resident.name.split(' ')[0]} recall recent visits, belongings, daily moments, and reminders using the timeline above.
4. Keep responses natural and brief (2-3 short sentences when speaking live) unless asked for more detail.`;
}

export async function summarizeSessionWithGemini(params: {
  transcriptLines: Array<{ role: 'user' | 'assistant'; text: string; timestamp?: string }>;
  snapshotBase64?: string | null;
  residentName: string;
  homeLocation: string;
}): Promise<SummarizedMemoryDraft> {
  const response = await fetch('/api/gemini/summarize-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transcriptLines: params.transcriptLines,
      snapshotBase64: params.snapshotBase64 || undefined,
      residentName: params.residentName,
      homeLocation: params.homeLocation,
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Failed to summarize this event.');
  }

  return {
    title: data.title,
    summary: data.summary,
    location: data.location,
    category: data.category,
    observations: data.observations || [],
    modelUsed: data.model || 'assistant',
  };
}

export function buildLocalTranscriptDraft(params: {
  transcriptLines: LiveTranscriptEntry[];
  residentName: string;
  homeLocation: string;
  hasSnapshot: boolean;
}): SummarizedMemoryDraft {
  const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const userLines = params.transcriptLines.filter((l) => l.role === 'user').map((l) => l.text);
  const assistantLines = params.transcriptLines
    .filter((l) => l.role === 'assistant')
    .map((l) => l.text);

  const summaryParts: string[] = [];
  if (userLines.length > 0) {
    summaryParts.push(`${params.residentName.split(' ')[0]} shared: "${userLines.slice(-2).join(' ')}"`);
  }
  if (assistantLines.length > 0) {
    summaryParts.push(`Companion noted: "${assistantLines.slice(-1)[0]}"`);
  }
  if (summaryParts.length === 0 && params.hasSnapshot) {
    summaryParts.push(
      `Captured a camera memory snapshot for ${params.residentName} at ${timeNow}.`
    );
  }

  const observations = params.transcriptLines
    .slice(-4)
    .map(
      (line) =>
        `${line.timestamp} (${line.role === 'user' ? params.residentName.split(' ')[0] : 'Companion'}): ${line.text}`
    );

  if (params.hasSnapshot) {
    observations.unshift(`Camera snapshot attached at ${timeNow}`);
  }

  return {
    title: params.hasSnapshot ? `Live Snapshot & Moment (${timeNow})` : `Companion Check-in (${timeNow})`,
    summary: summaryParts.join(' '),
    location: params.homeLocation,
    category: 'Live Snapshot',
    observations,
    modelUsed: 'local-transcript-draft',
    isLocalDraft: true,
  };
}
