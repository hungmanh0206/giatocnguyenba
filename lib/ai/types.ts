import type { CalendarActivityId } from '@/lib/lunar-calendar/activity-advice';
import type { GenealogyRelationshipResult } from '@/lib/genealogy/relationship-engine';
import type { FamilyDataStatus, MarriageStatus, ParentageKind } from '@/lib/family';

export const aiModes = [
  'general',
  'genealogy',
  'calendar',
  'horoscope',
] as const;

export type AIMode = (typeof aiModes)[number];
export const aiModelPreferences = ['auto', 'gemini', 'groq'] as const;
export type AIModelPreference = (typeof aiModelPreferences)[number];

export type AISource =
  | 'global'
  | 'family-tree'
  | 'member'
  | 'calendar'
  | 'activity'
  | 'fortune';

export type AIHistoryMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type AIClientContext = {
  source?: AISource;
  personId?: string;
  // Resolved server-side IDs from earlier turns. The browser never supplies
  // person records, only references the assistant has already confirmed.
  referencePersonIds?: string[];
  selectedDate?: string;
  activity?: CalendarActivityId;
  birthYear?: number;
  birthDate?: string;
  dateRange?: {
    from: string;
    to: string;
  };
};

export type AIChatRequest = {
  conversationId?: string;
  message: string;
  mode: AIMode;
  context: AIClientContext;
  history: AIHistoryMessage[];
};

export type AIPersonFact = {
  id: string;
  name: string;
  generation: number;
  branch: string;
  birthYear?: number;
  lifeStatus?: 'living' | 'deceased' | 'unknown';
  deathDate?: string;
  memorialDate?: string;
  needsVerification: boolean;
  dataStatus?: FamilyDataStatus;
};

export type AIGenealogyPerson = {
  person: AIPersonFact;
  biography?: string;
  parents: AIPersonFact[];
  spouses: AIPersonFact[];
  children: AIPersonFact[];
  siblings: AIPersonFact[];
  parentRelations: Array<{ person: AIPersonFact; kind: ParentageKind }>;
  childRelations: Array<{ person: AIPersonFact; kind: ParentageKind }>;
  siblingRelations: Array<{
    person: AIPersonFact;
    relationshipCode?: string;
    term?: string;
  }>;
  spouseRelations: Array<{
    person: AIPersonFact;
    status?: MarriageStatus;
    order?: number;
  }>;
};

export type AIFamilyStatistics = {
  total: number;
  male: number;
  female: number;
  living: number;
  deceased: number;
  unknownLife: number;
  peoplePerGeneration: Record<string, number>;
  peoplePerBranch: Record<string, number>;
  averageLifespan: number | null;
  longestLived?: { name: string; age: number };
  oldestLiving?: { name: string; age: number };
  mostChildren: Array<{ name: string; children: number }>;
};

export type AIGenealogyContext = {
  /** Present when the question is not about one known person. */
  statistics?: AIFamilyStatistics;
  people: AIGenealogyPerson[];
  referencePeople?: AIGenealogyPerson[];
  founder?: AIGenealogyPerson;
  matches?: AIPersonFact[];
  relationship?: GenealogyRelationshipResult;
  /** How the two people address each other, from the same table as Danh xưng. */
  addressing?: {
    from: string;
    to: string;
    fromCallsTo: string;
    toCallsFrom: string | null;
    notes: string[];
  };
  ambiguities?: Array<{
    query: string;
    candidates: AIPersonFact[];
  }>;
  upcomingMemorials?: Array<{
    title: string;
    lunarDate: string;
    solarDate: string;
    daysAway: number;
  }>;
};

export type AICalendarContext = {
  solarDate: string;
  lunarDate?: string;
  canChi?: {
    day: string;
    month: string;
    year: string;
  };
  solarTerm?: string;
  dayClassification?: string;
  truc?: string;
  trucMeaning?: string;
  goodHours?: string[];
  badHours?: string[];
  directions?: {
    hyThan: string;
    taiThan: string;
  };
  stars?: {
    good: string[];
    bad: string[];
  };
  activities?: {
    good: string[];
    bad: string[];
  };
  selectedActivity?: {
    label: string;
    summary: string;
    classification: string;
    reasons: string[];
  };
  unavailableReason?: string;
  dateRangeStatus?: string;
};

export type AIHoroscopeContext = {
  person?: AIPersonFact;
  birthYear?: number;
  birthDate?: string;
  canChiYear?: string;
  note: string;
};

export type AIAppFeature = {
  id: string;
  name: string;
  description: string;
  route: string;
  keywords: string[];
};

export type AIResolvedContext = {
  mode: AIMode;
  source: AISource;
  appFeatures: AIAppFeature[];
  genealogy?: AIGenealogyContext;
  calendar?: AICalendarContext;
  horoscope?: AIHoroscopeContext;
  warnings: string[];
};

export type AIProviderRequest = {
  message: string;
  history: AIHistoryMessage[];
  context: AIResolvedContext;
  systemInstruction: string;
  /** Same facts without the tool rules, for providers with few tokens. */
  compactInstruction?: string;
  // A server-side deadline shared across nested provider fallbacks.
  deadlineAt?: number;
  agentTools?: AIAgentToolSet;
  responseMimeType?: 'application/json';
};

export type AIAgentToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type AIAgentToolCall = {
  id?: string;
  name: string;
  args: Record<string, unknown>;
};

export type AIAgentToolResult = {
  id?: string;
  name: string;
  response: { result?: unknown; error?: string };
};

export type AIAgentToolSet = {
  declarations: AIAgentToolDefinition[];
  execute: (calls: AIAgentToolCall[]) => Promise<AIAgentToolResult[]>;
  forceFirstTool?: boolean;
};

export type AIProviderResponse = {
  answer: string;
  provider: 'gemini' | 'groq' | 'mock';
};

export type AIChatResponse = {
  answer: string;
  provider: 'gemini' | 'groq' | 'mock';
  contextUsed: {
    personId?: string;
    resolvedPersonIds?: string[];
    selectedDate?: string;
    activity?: string;
  };
  warnings?: string[];
};

export class AIProviderError extends Error {
  public readonly code:
    | 'configuration'
    | 'quota'
    | 'unavailable'
    | 'invalid_response';

  constructor(code: AIProviderError['code']) {
    super(code);
    this.code = code;
  }
}
