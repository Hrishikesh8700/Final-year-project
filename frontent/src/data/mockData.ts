export interface Medication {
  id: string;
  name: string;
  dosage: string;
  schedule: string;
  reminderStatus: 'Scheduled' | 'Reminder sent' | 'Acknowledged by patient';
  lastAcknowledgement?: string;
  instructions: string;
  timeSlot: string;
}

export interface PermanentMemory {
  id: string;
  patientId: string;
  title: string;
  timestamp: string;
  dateKey: 'today' | 'yesterday' | 'earlier';
  formattedDate: string;
  location: string;
  imageUrl: string;
  summary: string;
  supportingObservations: string[];
  confidence: number;
  uncertaintyNotes?: string;
  source: string;
  isFavorite?: boolean;
  category: 'Family & Social' | 'Outdoor & Nature' | 'Wellness & Rest' | 'Meals & Dining' | 'Live Snapshot';
}

export interface ResidentProfile {
  id: string;
  name: string;
  age: number;
  dateOfBirth: string;
  photoUrl: string;
  homeLocation: string;
  familyContact: {
    name: string;
    relationship: string;
    phone: string;
  };
  medications: Medication[];
  dailySteps: number;
  sleepDuration: string;
  nextFamilyEvent: {
    title: string;
    time: string;
    person: string;
  };
}

// Local high-fidelity generated image assets
export const IMAGES = {
  breakfastWithSarah: '/src/assets/images/breakfast_with_sarah_1791980401158.jpg',
  morningWalkGarden: '/src/assets/images/morning_walk_garden_1791980402498.jpg',
  readingLivingRoom: '/src/assets/images/reading_living_room_1791980402612.jpg',
};

// Resident Companion profile: Hrishikesh Mhaske
export const initialResident: ResidentProfile = {
  id: 'PT-1001',
  name: 'Hrishikesh Mhaske',
  age: 76,
  dateOfBirth: 'June 12, 1950',
  photoUrl: IMAGES.readingLivingRoom,
  homeLocation: 'Garden Home · Living Area',
  familyContact: {
    name: 'Sarah Mhaske',
    relationship: 'Daughter',
    phone: '(555) 912-3401',
  },
  medications: [
    {
      id: 'med-101',
      name: 'Donepezil Hydrochloride',
      dosage: '10 mg tablet',
      schedule: 'Once daily with breakfast (08:30 AM)',
      reminderStatus: 'Acknowledged by patient',
      lastAcknowledgement: 'Today at 08:35 AM (Self-reported)',
      instructions: 'Take orally with water and morning meal.',
      timeSlot: '08:30 AM',
    },
    {
      id: 'med-102',
      name: 'Lisinopril',
      dosage: '20 mg tablet',
      schedule: 'Once daily with morning fluids (09:00 AM)',
      reminderStatus: 'Acknowledged by patient',
      lastAcknowledgement: 'Today at 09:05 AM (Self-reported)',
      instructions: 'Take each morning with a glass of water.',
      timeSlot: '09:00 AM',
    },
    {
      id: 'med-103',
      name: 'Vitamin D3 & Calcium Citrate',
      dosage: '1000 IU / 500 mg chewable',
      schedule: 'Once daily at midday lunch (01:00 PM)',
      reminderStatus: 'Scheduled',
      instructions: 'Chew thoroughly with afternoon meal.',
      timeSlot: '01:00 PM',
    },
  ],
  dailySteps: 720,
  sleepDuration: '7 hrs 45 mins',
  nextFamilyEvent: {
    title: 'Evening Tea & Music',
    time: 'Today at 5:00 PM',
    person: 'With Sarah',
  },
};

export const initialPermanentMemories: PermanentMemory[] = [
  {
    id: 'mem-001',
    patientId: 'PT-1001',
    title: 'Breakfast with Sarah',
    timestamp: 'Today at 08:30 AM',
    dateKey: 'today',
    formattedDate: 'Wednesday, Oct 14',
    location: 'Sunlit Dining Table',
    imageUrl: IMAGES.breakfastWithSarah,
    summary:
      'You had breakfast with your daughter Sarah on Wednesday morning. You sat together at the wooden dining table enjoying toast and warm tea with relaxed smiles and conversation.',
    supportingObservations: [
      'Two people seated comfortably at the dining table between 08:15 AM and 09:10 AM',
      'Tea service and breakfast toast plates present on table',
      'Morning Donepezil reminder acknowledged during meal',
    ],
    confidence: 96,
    uncertaintyNotes:
      'Private conversation audio is not stored; warm social engagement was noted from relaxed posture and shared smiles.',
    source: 'Dining Room Visual Memory Node',
    isFavorite: true,
    category: 'Family & Social',
  },
  {
    id: 'mem-002',
    patientId: 'PT-1001',
    title: 'Morning Walk Among Hydrangeas',
    timestamp: 'Today at 09:45 AM',
    dateKey: 'today',
    formattedDate: 'Wednesday, Oct 14',
    location: 'South Garden Pathway',
    imageUrl: IMAGES.morningWalkGarden,
    summary:
      'You enjoyed a peaceful 25-minute morning stroll along the flowering garden path. You walked with your wooden cane at a steady, balanced pace while pausing to admire the blue hydrangeas.',
    supportingObservations: [
      'Recorded 720 steady paces along the garden path',
      'Consistent balanced stride in clear morning sunlight',
      'Brown leather wallet spotted resting safely on the dining table at 09:42 AM',
    ],
    confidence: 94,
    source: 'Garden Pathway Memory Camera',
    isFavorite: true,
    category: 'Outdoor & Nature',
  },
  {
    id: 'mem-003',
    patientId: 'PT-1001',
    title: 'Afternoon Reading by the Window',
    timestamp: 'Yesterday at 02:15 PM',
    dateKey: 'yesterday',
    formattedDate: 'Tuesday, Oct 13',
    location: 'Living Room Sunny Alcove',
    imageUrl: IMAGES.readingLivingRoom,
    summary:
      'You spent a quiet afternoon reading your hardcover history book in the armchair by the sunny window. You wore your reading glasses and had freshly brewed chamomile tea on the side table.',
    supportingObservations: [
      'Seated comfortably in reading armchair for 45 minutes',
      'Reading glasses worn while turning book pages',
      'Ceramic mug of herbal tea on the wooden side table',
    ],
    confidence: 98,
    source: 'Living Room Memory Camera',
    isFavorite: false,
    category: 'Wellness & Rest',
  },
];

export interface MemoryAnswer {
  keywords: string[];
  answer: string;
  timestamp: string;
  evidenceSource: string;
  confidence: string;
  relatedMemoryId?: string;
  uncertaintyDisclaimer?: string;
}

export const seededMemoryKnowledgeBase: MemoryAnswer[] = [
  {
    keywords: ['wallet', 'money', 'purse', 'card'],
    answer:
      'Hrishikesh, your visual memory shows your brown leather wallet resting on the wooden dining table at 09:42 AM, right beside your morning teacup.',
    timestamp: 'Today at 09:42 AM',
    evidenceSource: 'Dining Table Visual Snapshot',
    confidence: '88% visual match',
    relatedMemoryId: 'mem-001',
  },
  {
    keywords: ['yesterday', 'what did i do', 'tuesday'],
    answer:
      'Yesterday afternoon around 02:15 PM, you were comfortably seated in your armchair by the sunny window reading your hardcover history book with a warm cup of chamomile tea.',
    timestamp: 'Yesterday at 02:15 PM',
    evidenceSource: 'Memory Record · Living Room Window',
    confidence: '98% verified',
    relatedMemoryId: 'mem-003',
  },
  {
    keywords: ['breakfast', 'sarah', 'daughter', 'who visited', 'visitor', 'morning visit'],
    answer:
      'Your daughter Sarah visited you for breakfast this morning at 08:30 AM. You both sat at the sunlit wooden dining table enjoying toast and warm tea together.',
    timestamp: 'Today at 08:30 AM',
    evidenceSource: 'Memory Record · Breakfast with Sarah',
    confidence: '96% verified',
    relatedMemoryId: 'mem-001',
    uncertaintyDisclaimer:
      'Audio is kept private; warm conversation was inferred from relaxed expressions and shared breakfast.',
  },
  {
    keywords: ['glasses', 'spectacles', 'reading glasses'],
    answer:
      'You were seen holding your tortoiseshell reading glasses during your morning garden walk at 10:05 AM, and yesterday afternoon you wore them while reading by the living room window.',
    timestamp: 'Today at 10:05 AM',
    evidenceSource: 'Garden Path & Living Room Memory Log',
    confidence: '91% visual match',
    relatedMemoryId: 'mem-003',
  },
  {
    keywords: ['medicine', 'medication', 'donepezil', 'lisinopril', 'pills', 'vitamin'],
    answer:
      'You confirmed taking your morning Donepezil 10mg at 08:35 AM with breakfast and your Lisinopril 20mg at 09:05 AM. Your afternoon Vitamin D3 & Calcium chewable is scheduled for 01:00 PM with lunch.',
    timestamp: 'Today at 09:05 AM',
    evidenceSource: 'Personal Daily Reminder Log',
    confidence: 'Self-reported acknowledgement',
    uncertaintyDisclaimer:
      'Reminder: Tapping "I\'ve taken it" records your confirmation in your personal daily log.',
  },
  {
    keywords: ['walk', 'garden', 'outside', 'hydrangea', 'steps'],
    answer:
      'You took a peaceful 25-minute walk along the South Garden pathway at 09:45 AM, logging about 720 steady paces among the blooming blue hydrangeas with your cane.',
    timestamp: 'Today at 09:45 AM',
    evidenceSource: 'Memory Record · Morning Walk Among Hydrangeas',
    confidence: '94% verified',
    relatedMemoryId: 'mem-002',
  },
];
