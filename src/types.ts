export type MemberRole = 'owner' | 'administrator' | 'member';

export interface GroupSettings {
  chat_id: number;
  chat_title: string;
  welcome_enabled: boolean;
  welcome_text: string;
  rules_text: string;
  max_warns: number;
  pinned_message_id: number | null;
}

export interface GroupMember {
  chat_id: number;
  user_id: number;
  username: string | null;
  full_name: string;
  role: MemberRole;
  is_bot: boolean;
  is_active: boolean;
  is_muted: boolean;
  muted_until: string | null;
  msg_count: number;
  warns: number;
  first_seen: string;
  last_seen: string;
  avatar_url: string | null;
}

export interface ChatMessage {
  id: number;
  chat_id: number;
  sender_id: number;
  sender_name: string;
  sender_username: string | null;
  sender_role: MemberRole;
  is_bot: boolean;
  text: string;
  reply_to_id: number | null;
  reply_to_snippet: string | null;
  audio_name: string | null;
  audio_mime: string | null;
  message_type: 'chat' | 'command' | 'bot_reply' | 'system' | 'weather' | 'tagall' | 'info' | 'ca_ai';
  created_at: string;
}

export interface WeatherResult {
  place: string;
  condition: string;
  weatherCode: number;
  temperatureC: number;
  apparentTemperatureC: number;
  minTempC: number;
  maxTempC: number;
  humidityPct: number;
  windKmh: number;
}

export interface TelegramBridgeStatus {
  configured: boolean;
  mtprotoConfigured: boolean;
  mtprotoDetails?: {
    hasApiId: boolean;
    hasApiHash: boolean;
    hasSession: boolean;
  };
  running: boolean;
  mode: 'polling' | 'webhook' | 'stopped';
  webhookUrl: string | null;
  botId: number | null;
  botUsername: string;
  botFirstName: string;
  canReadAllGroupMessages: boolean | null;
  updatesProcessed: number;
  lastEvent: string | null;
  lastError: string | null;
  publicAccessWarning: string | null;
}

export interface AppStateResponse {
  telegram: TelegramBridgeStatus;
}

export type StudioTab =
  | 'status'
  | 'chat'
  | 'checker'
  | 'dictionary'
  | 'wordseek'
  | 'search'
  | 'transcribe'
  | 'live';

export interface WordSeekApiGuess {
  guess: string;
  states: Array<'correct' | 'present' | 'absent'>;
  guessedByName?: string;
}

export interface WordSeekApiGameState {
  id: number;
  mode: 'regular' | 'daily';
  wordLength: 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
  maxGuesses: number;
  guesses: WordSeekApiGuess[];
  status: 'active' | 'won' | 'lost';
  solution?: string;
  scoreAwarded?: number;
  dayNumber?: number;
  dateStr?: string;
  shareText?: string;
  keyboardStates: Record<string, 'correct' | 'present' | 'absent'>;
}

export interface WordSeekApiLeaderboardItem {
  userId: number;
  name: string;
  username: string | null;
  totalScore: number;
  wins: number;
}

export type FreeChatModel = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export type DictionaryLanguage = 'auto' | 'english' | 'hindi' | 'hinglish';

export type CaExamLevel = 'auto' | 'foundation' | 'intermediate' | 'final';

export type DocumentAnalysisMode = 'auto' | 'strict_check' | 'solve_read';

export interface StudioAttachmentInput {
  fileName: string;
  mimeType: string;
  dataBase64: string;
}

export interface IcaiCheckResponse {
  mode: DocumentAnalysisMode;
  caLevel: CaExamLevel;
  detectedLanguage: 'english' | 'hindi' | 'hinglish' | 'other';
  report: string;
  modelUsed: string;
}

export interface DictionaryResponse {
  query: string;
  detectedLanguage: 'english' | 'hindi' | 'hinglish' | 'other';
  entry: string;
  modelUsed: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface StudioChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  model?: string;
  sources?: GroundingSource[];
  createdAt: string;
}

export interface SearchGroundingResponse {
  answer: string;
  sources: GroundingSource[];
  webSearchQueries: string[];
  modelUsed: string;
}

export interface TranscribeResponse {
  transcript: string;
  modelUsed: string;
}

export type LiveVoiceName = 'Zephyr' | 'Puck' | 'Charon' | 'Kore' | 'Fenrir';
