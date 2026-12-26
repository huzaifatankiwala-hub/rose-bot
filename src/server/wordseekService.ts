import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WORDSEEK_DAILY_MAX_GUESSES,
  WORDSEEK_END_VOTES_REQUIRED,
  WORDSEEK_MAX_GUESSES,
  computeKeyboardLetterStates,
  computeUpdatedDailyStreak,
  evaluateWordSeekGuess,
  generateWordSeekDailyShareText,
  getTimeRangeStartIso,
  getWordSeekDayNumber,
  getWordSeekGameDateString,
  isWordSeekAnswerAllowed,
  scoreWordSeekWin,
  type WordSeekLeaderboardEntry,
  type WordSeekLength,
  type WordSeekScope,
  type WordSeekTimeRange,
  type WordSeekUserScoreSummary,
} from '../lib/wordseekLogic.ts';
import type { WordSeekApiGameState } from '../types.ts';
import {
  wsAddGuess,
  wsCreateGame,
  wsDeleteGame,
  wsGetAllowedLengths,
  wsGetDailySession,
  wsGetGame,
  wsGetGuesses,
  wsGetLeaderboard,
  wsGetRecentWords,
  wsGetUserStats,
  wsRecordWin,
  wsSetEndVotes,
  wsUpsertDailySession,
  wsUpsertUserStats,
} from '../db/wordseekRepo.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data/wordseek');

function loadWordList(filename: string): string[] {
  const fullPath = path.join(DATA_DIR, filename);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((w): w is string => typeof w === 'string')
    .map((w) => w.trim().toLowerCase())
    .filter((w) => /^[a-z]+$/.test(w));
}

const COMMON_WORDS: Record<WordSeekLength, string[]> = {
  3: loadWordList('common-three.json').filter(isWordSeekAnswerAllowed),
  4: loadWordList('common-four.json').filter(isWordSeekAnswerAllowed),
  5: loadWordList('common-five.json').filter(isWordSeekAnswerAllowed),
  6: loadWordList('common-six.json').filter(isWordSeekAnswerAllowed),
  7: loadWordList('common-seven.json').filter(isWordSeekAnswerAllowed),
  8: loadWordList('common-eight.json').filter(isWordSeekAnswerAllowed),
  9: loadWordList('common-nine.json').filter(isWordSeekAnswerAllowed),
  10: loadWordList('common-ten.json').filter(isWordSeekAnswerAllowed),
  11: loadWordList('common-eleven.json').filter(isWordSeekAnswerAllowed),
  12: loadWordList('common-twelve.json').filter(isWordSeekAnswerAllowed),
  13: loadWordList('common-thirteen.json').filter(isWordSeekAnswerAllowed),
};

const ALL_WORDS_SET: Record<WordSeekLength, Set<string>> = {
  3: new Set([...loadWordList('all-three.json'), ...COMMON_WORDS[3]]),
  4: new Set([...loadWordList('all-four.json'), ...COMMON_WORDS[4]]),
  5: new Set([...loadWordList('all-five.json'), ...COMMON_WORDS[5]]),
  6: new Set([...loadWordList('all-six.json'), ...COMMON_WORDS[6]]),
  7: new Set([...loadWordList('all-seven.json'), ...COMMON_WORDS[7]]),
  8: new Set([...loadWordList('all-eight.json'), ...COMMON_WORDS[8]]),
  9: new Set([...loadWordList('all-nine.json'), ...COMMON_WORDS[9]]),
  10: new Set([...loadWordList('all-ten.json'), ...COMMON_WORDS[10]]),
  11: new Set([...loadWordList('all-eleven.json'), ...COMMON_WORDS[11]]),
  12: new Set([...loadWordList('all-twelve.json'), ...COMMON_WORDS[12]]),
  13: new Set([...loadWordList('all-thirteen.json'), ...COMMON_WORDS[13]]),
};

const DAILY_WORDS = loadWordList('daily-word-lists.json').filter(isWordSeekAnswerAllowed);

export function getWordSeekDictionaryStats() {
  return {
    commonCounts: {
      3: COMMON_WORDS[3].length,
      4: COMMON_WORDS[4].length,
      5: COMMON_WORDS[5].length,
      6: COMMON_WORDS[6].length,
      7: COMMON_WORDS[7].length,
      8: COMMON_WORDS[8].length,
      9: COMMON_WORDS[9].length,
      10: COMMON_WORDS[10].length,
      11: COMMON_WORDS[11].length,
      12: COMMON_WORDS[12].length,
      13: COMMON_WORDS[13].length,
    },
    validCounts: {
      3: ALL_WORDS_SET[3].size,
      4: ALL_WORDS_SET[4].size,
      5: ALL_WORDS_SET[5].size,
      6: ALL_WORDS_SET[6].size,
      7: ALL_WORDS_SET[7].size,
      8: ALL_WORDS_SET[8].size,
      9: ALL_WORDS_SET[9].size,
      10: ALL_WORDS_SET[10].size,
      11: ALL_WORDS_SET[11].size,
      12: ALL_WORDS_SET[12].size,
      13: ALL_WORDS_SET[13].size,
    },
    dailyCount: DAILY_WORDS.length,
  };
}

export async function pickRandomWordSeekWord(chatId: number, wordLength: WordSeekLength): Promise<string> {
  const pool = COMMON_WORDS[wordLength];
  const recent = new Set(await wsGetRecentWords(chatId, wordLength, 150));
  const candidates = pool.filter((w) => !recent.has(w));
  const source = candidates.length >= 10 ? candidates : pool;
  return source[crypto.randomInt(0, source.length)];
}

export function getDailyWordForDate(dateStr: string): { word: string; dayNumber: number } {
  const dayNumber = getWordSeekDayNumber(dateStr);
  const idx = (dayNumber - 1) % DAILY_WORDS.length;
  return { word: DAILY_WORDS[idx] || COMMON_WORDS[5][0], dayNumber };
}

export async function startWordSeekGame(params: {
  chatId: number;
  topicId?: string;
  requestedLength?: WordSeekLength;
  startedBy: number;
  startedByName: string;
  startMessageId?: number;
}): Promise<{
  ok: boolean;
  wordLength?: WordSeekLength;
  gameId?: number;
  error?: string;
}> {
  const topicId = params.topicId || 'general';
  const existing = await wsGetGame(params.chatId, topicId);
  if (existing) {
    return {
      ok: false,
      error: `There is already a ${existing.word_length}-letter WordSeek game in progress. Use /end to stop it first.`,
    };
  }

  const allowed = await wsGetAllowedLengths(params.chatId, topicId);
  const length = params.requestedLength ?? allowed[0] ?? 5;
  if (!allowed.includes(length)) {
    return {
      ok: false,
      error: `Only these word lengths are allowed here: ${allowed.join(', ')}.`,
    };
  }

  const word = await pickRandomWordSeekWord(params.chatId, length);
  try {
    const gameId = await wsCreateGame({
      chatId: params.chatId,
      topicId,
      word,
      wordLength: length,
      startedBy: params.startedBy,
      startedByName: params.startedByName,
      startMessageId: params.startMessageId,
    });
    return { ok: true, wordLength: length, gameId };
  } catch (err) {
    const code =
      (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (code === '23505') {
      return {
        ok: false,
        error: 'A WordSeek game is already active in this chat. Use /end first.',
      };
    }
    throw err;
  }
}

export async function endWordSeekGame(chatId: number, topicId = 'general'): Promise<{
  ended: boolean;
  word?: string;
  wordLength?: WordSeekLength;
  topicId?: string;
}> {
  const existing = await wsGetGame(chatId, topicId);
  if (!existing) return { ended: false };
  await wsDeleteGame(existing.id);
  return {
    ended: true,
    word: existing.word,
    wordLength: existing.word_length,
    topicId: existing.topic_id,
  };
}

export async function castWordSeekEndVote(chatId: number, topicId: string, userId: number): Promise<{
  active: boolean;
  alreadyVoted: boolean;
  votes: number;
  required: number;
  shouldEnd: boolean;
}> {
  const game = await wsGetGame(chatId, topicId);
  if (!game) {
    return { active: false, alreadyVoted: false, votes: 0, required: WORDSEEK_END_VOTES_REQUIRED, shouldEnd: false };
  }
  const voters = new Set<number>(game.end_votes);
  const alreadyVoted = voters.has(userId);
  if (userId > 0) {
    voters.add(userId);
    if (!alreadyVoted) {
      await wsSetEndVotes(game.id, Array.from(voters));
    }
  }
  const votes = voters.size;
  return {
    active: true,
    alreadyVoted,
    votes,
    required: WORDSEEK_END_VOTES_REQUIRED,
    shouldEnd: votes >= WORDSEEK_END_VOTES_REQUIRED,
  };
}

export type WordSeekGuessOutcome =
  | { status: 'no_game' }
  | { status: 'wrong_length' }
  | { status: 'invalid_word'; guess: string; wordLength: WordSeekLength }
  | { status: 'duplicate'; guess: string }
  | {
      status: 'won';
      word: string;
      wordLength: WordSeekLength;
      guesses: Array<{ guess: string; user_name: string }>;
      scoreAwarded: number;
      isBotOrAnon: boolean;
    }
  | {
      status: 'lost';
      word: string;
      wordLength: WordSeekLength;
      guesses: Array<{ guess: string; user_name: string }>;
    }
  | {
      status: 'continue';
      word: string;
      wordLength: WordSeekLength;
      guesses: Array<{ guess: string; user_name: string }>;
    };

export async function submitWordSeekGuess(params: {
  chatId: number;
  topicId?: string;
  guess: string;
  userId: number;
  username: string | null;
  fullName: string;
  isBotOrAnon?: boolean;
}): Promise<WordSeekGuessOutcome> {
  const topicId = params.topicId || 'general';
  const game = await wsGetGame(params.chatId, topicId);
  if (!game) return { status: 'no_game' };

  const cleanGuess = params.guess.trim().toLowerCase();
  if (!/^[a-z]+$/.test(cleanGuess) || cleanGuess.length !== game.word_length) {
    return { status: 'wrong_length' };
  }

  if (!ALL_WORDS_SET[game.word_length].has(cleanGuess)) {
    return { status: 'invalid_word', guess: cleanGuess, wordLength: game.word_length };
  }

  const existing = await wsGetGuesses(game.id);
  if (existing.some((g) => g.guess === cleanGuess)) {
    return { status: 'duplicate', guess: cleanGuess };
  }

  if (cleanGuess === game.word) {
    const score = params.isBotOrAnon ? 0 : scoreWordSeekWin(existing.length);
    if (!params.isBotOrAnon) {
      await wsRecordWin({
        chatId: params.chatId,
        userId: params.userId,
        username: params.username,
        fullName: params.fullName,
        wordLength: game.word_length,
        score,
      });
    }
    const finalGuesses = [...existing, { guess: cleanGuess, user_name: params.fullName }];
    await wsDeleteGame(game.id);
    return {
      status: 'won',
      word: game.word,
      wordLength: game.word_length,
      guesses: finalGuesses,
      scoreAwarded: score,
      isBotOrAnon: Boolean(params.isBotOrAnon),
    };
  }

  const inserted = await wsAddGuess({
    gameId: game.id,
    guess: cleanGuess,
    userId: params.userId,
    userName: params.fullName,
  });
  if (!inserted) {
    return { status: 'duplicate', guess: cleanGuess };
  }

  const updatedGuesses = await wsGetGuesses(game.id);
  if (updatedGuesses.length >= WORDSEEK_MAX_GUESSES) {
    await wsDeleteGame(game.id);
    return {
      status: 'lost',
      word: game.word,
      wordLength: game.word_length,
      guesses: updatedGuesses,
    };
  }

  return {
    status: 'continue',
    word: game.word,
    wordLength: game.word_length,
    guesses: updatedGuesses,
  };
}

export async function startOrResumeWordSeekDaily(userId: number, username: string | null, fullName: string) {
  const dateStr = getWordSeekGameDateString();
  const { word, dayNumber } = getDailyWordForDate(dateStr);
  let session = await wsGetDailySession(userId, dateStr);
  if (!session) {
    await wsUpsertDailySession({
      userId,
      dateStr,
      word,
      dayNumber,
      guesses: [],
      status: 'active',
      paused: false,
    });
    session = (await wsGetDailySession(userId, dateStr))!;
  } else if (session.status === 'active' && session.paused) {
    await wsUpsertDailySession({
      userId,
      dateStr,
      word: session.word,
      dayNumber: session.day_number,
      guesses: session.guesses,
      status: 'active',
      paused: false,
    });
    session = { ...session, paused: false };
  }
  const stats = await wsGetUserStats(userId);
  await wsUpsertUserStats({
    userId,
    username,
    fullName,
    currentStreak: stats.current_streak,
    highestStreak: stats.highest_streak,
    lastGuessedDate: stats.last_guessed_date,
    dailyWins: stats.daily_wins,
    dailyPlayed: stats.daily_played,
  });
  return session;
}

export async function pauseWordSeekDaily(userId: number): Promise<boolean> {
  const dateStr = getWordSeekGameDateString();
  const session = await wsGetDailySession(userId, dateStr);
  if (!session || session.status !== 'active' || session.paused) return false;
  await wsUpsertDailySession({
    userId,
    dateStr,
    word: session.word,
    dayNumber: session.day_number,
    guesses: session.guesses,
    status: 'active',
    paused: true,
  });
  return true;
}

export async function submitWordSeekDailyGuess(params: {
  userId: number;
  username: string | null;
  fullName: string;
  guess: string;
}) {
  const dateStr = getWordSeekGameDateString();
  const session = await wsGetDailySession(params.userId, dateStr);
  if (!session || session.paused || session.status !== 'active') {
    return { status: 'no_session' as const };
  }

  const clean = params.guess.trim().toLowerCase();
  if (!/^[a-z]{5}$/.test(clean)) {
    return { status: 'wrong_length' as const };
  }
  if (!ALL_WORDS_SET[5].has(clean)) {
    return { status: 'invalid_word' as const, guess: clean };
  }
  if (session.guesses.includes(clean)) {
    return { status: 'duplicate' as const, guess: clean };
  }

  const guesses = [...session.guesses, clean];
  const won = clean === session.word;
  const lost = !won && guesses.length >= WORDSEEK_DAILY_MAX_GUESSES;
  const nextStatus: 'active' | 'won' | 'lost' = won ? 'won' : lost ? 'lost' : 'active';

  await wsUpsertDailySession({
    userId: params.userId,
    dateStr,
    word: session.word,
    dayNumber: session.day_number,
    guesses,
    status: nextStatus,
    paused: false,
  });

  const stats = await wsGetUserStats(params.userId);
  let currentStreak = stats.current_streak;
  let highestStreak = stats.highest_streak;
  let dailyWins = stats.daily_wins;
  let dailyPlayed = stats.daily_played;
  let lastGuessedDate = stats.last_guessed_date;

  if (won || lost) {
    const updated = computeUpdatedDailyStreak({
      lastGuessedDate: stats.last_guessed_date,
      currentDate: dateStr,
      currentStreak: stats.current_streak,
      highestStreak: stats.highest_streak,
      won,
    });
    currentStreak = updated.currentStreak;
    highestStreak = updated.highestStreak;
    dailyPlayed += 1;
    if (won) dailyWins += 1;
    lastGuessedDate = dateStr;
    await wsUpsertUserStats({
      userId: params.userId,
      username: params.username,
      fullName: params.fullName,
      currentStreak,
      highestStreak,
      lastGuessedDate,
      dailyWins,
      dailyPlayed,
    });
  }

  const shareText =
    won || lost
      ? generateWordSeekDailyShareText(session.day_number, guesses, session.word, won)
      : undefined;

  return {
    status: nextStatus,
    word: session.word,
    dayNumber: session.day_number,
    dateStr,
    guesses,
    currentStreak,
    highestStreak,
    shareText,
  };
}

export async function getWordSeekLeaderboard(params: {
  chatId: number;
  scope: WordSeekScope;
  timeRange: WordSeekTimeRange;
  wordLength: WordSeekLength | 'all';
  limit?: number;
}): Promise<WordSeekLeaderboardEntry[]> {
  return wsGetLeaderboard({
    scope: params.scope,
    chatId: params.chatId,
    sinceIso: getTimeRangeStartIso(params.timeRange),
    wordLength: params.wordLength,
    limit: params.limit ?? 20,
  });
}

export async function getWordSeekUserScore(params: {
  chatId: number;
  userId: number;
  name: string;
  username: string | null;
  scope: WordSeekScope;
  timeRange: WordSeekTimeRange;
}): Promise<WordSeekUserScoreSummary> {
  const rows = await wsGetLeaderboard({
    scope: params.scope,
    chatId: params.chatId,
    sinceIso: getTimeRangeStartIso(params.timeRange),
    wordLength: 'all',
    limit: 500,
  });
  const rankIdx = rows.findIndex((r) => r.userId === params.userId);
  const entry = rankIdx >= 0 ? rows[rankIdx] : null;
  const stats = await wsGetUserStats(params.userId);
  return {
    userId: params.userId,
    name: params.name || entry?.name || stats.full_name,
    username: params.username ?? entry?.username ?? stats.username,
    scope: params.scope,
    timeRange: params.timeRange,
    totalScore: entry?.totalScore ?? 0,
    wins: entry?.wins ?? 0,
    rank: rankIdx >= 0 ? rankIdx + 1 : 0,
    currentStreak: stats.current_streak,
    highestStreak: stats.highest_streak,
    dailyWins: stats.daily_wins,
    dailyPlayed: stats.daily_played,
  };
}

export function toStudioGameState(params: {
  id: number;
  mode: 'regular' | 'daily';
  wordLength: WordSeekLength;
  maxGuesses: number;
  guesses: Array<{ guess: string; guessedByName?: string }>;
  solution: string;
  status: 'active' | 'won' | 'lost';
  scoreAwarded?: number;
  dayNumber?: number;
  dateStr?: string;
  shareText?: string;
}): WordSeekApiGameState {
  return {
    id: params.id,
    mode: params.mode,
    wordLength: params.wordLength,
    maxGuesses: params.maxGuesses,
    guesses: params.guesses.map((g) => ({
      guess: g.guess.toUpperCase(),
      states: evaluateWordSeekGuess(g.guess, params.solution),
      guessedByName: g.guessedByName,
    })),
    status: params.status,
    ...(params.status !== 'active' ? { solution: params.solution.toUpperCase() } : {}),
    scoreAwarded: params.scoreAwarded,
    dayNumber: params.dayNumber,
    dateStr: params.dateStr,
    shareText: params.shareText,
    keyboardStates: computeKeyboardLetterStates(
      params.guesses.map((g) => g.guess),
      params.solution
    ),
  };
}
