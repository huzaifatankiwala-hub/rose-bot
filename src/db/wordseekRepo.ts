import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import { db, isCloudSqlConfigured } from './index.ts';
import {
  processedTgUpdates,
  wordseekDailySessions,
  wordseekGames,
  wordseekGuesses,
  wordseekHistory,
  wordseekLeaderboard,
  wordseekTopicSettings,
  wordseekUserStats,
} from './schema.ts';
import { botDb } from '../server/db.ts';
import {
  WORDSEEK_VALID_LENGTHS,
  isValidWordSeekLength,
  type WordSeekLength,
} from '../lib/wordseekLogic.ts';

export interface WordSeekGameRecord {
  id: number;
  chat_id: number;
  topic_id: string;
  word: string;
  word_length: WordSeekLength;
  started_by: number;
  started_by_name: string;
  end_votes: number[];
  start_message_id: number;
  created_at: string;
}

export interface WordSeekGuessRecord {
  id: number;
  guess: string;
  user_id: number;
  user_name: string;
  created_at: string;
}

export interface WordSeekDailySessionRecord {
  user_id: number;
  date_str: string;
  word: string;
  day_number: number;
  guesses: string[];
  status: 'active' | 'won' | 'lost';
  paused: boolean;
}

export interface WordSeekUserStatsRecord {
  user_id: number;
  username: string | null;
  full_name: string;
  current_streak: number;
  highest_streak: number;
  last_guessed_date: string | null;
  daily_wins: number;
  daily_played: number;
}

function parseEndVotes(raw: unknown): number[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0))
    );
  } catch {
    return [];
  }
}

function parseGuesses(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((g): g is string => typeof g === 'string');
  } catch {
    return [];
  }
}

function wrapDbError(context: string, error: unknown): never {
  console.error(`[WordSeekDB] ${context}:`, error);
  throw new Error('Database operation failed. Please try again later.', { cause: error });
}

function mapGameRow(row: typeof wordseekGames.$inferSelect): WordSeekGameRecord {
  return {
    id: row.id,
    chat_id: Number(row.chatId),
    topic_id: row.topicId,
    word: row.word,
    word_length: Number(row.wordLength) as WordSeekLength,
    started_by: Number(row.startedBy),
    started_by_name: row.startedByName,
    end_votes: parseEndVotes(row.endVotesJson),
    start_message_id: Number(row.startMessageId || 0),
    created_at: row.createdAt,
  };
}

export async function wsGetGame(chatId: number, topicId = 'general'): Promise<WordSeekGameRecord | null> {
  if (!isCloudSqlConfigured()) return botDb.getWordSeekGame(chatId, topicId);
  try {
    const rows = await db
      .select()
      .from(wordseekGames)
      .where(and(eq(wordseekGames.chatId, chatId), eq(wordseekGames.topicId, topicId)))
      .limit(1);
    return rows[0] ? mapGameRow(rows[0]) : null;
  } catch (error) {
    wrapDbError('getGame', error);
  }
}

export async function wsGetGamesByChat(chatId: number): Promise<WordSeekGameRecord[]> {
  if (!isCloudSqlConfigured()) return botDb.getWordSeekGamesByChat(chatId);
  try {
    const rows = await db
      .select()
      .from(wordseekGames)
      .where(eq(wordseekGames.chatId, chatId))
      .orderBy(desc(wordseekGames.id));
    return rows.map(mapGameRow);
  } catch (error) {
    wrapDbError('getGamesByChat', error);
  }
}

export async function wsSetEndVotes(gameId: number, voterIds: number[]): Promise<void> {
  if (!isCloudSqlConfigured()) {
    botDb.setWordSeekEndVotes(gameId, voterIds);
    return;
  }
  try {
    const clean = Array.from(new Set(voterIds.filter((v) => Number.isFinite(v) && v > 0)));
    await db
      .update(wordseekGames)
      .set({ endVotesJson: JSON.stringify(clean) })
      .where(eq(wordseekGames.id, gameId));
  } catch (error) {
    wrapDbError('setEndVotes', error);
  }
}

export async function wsCreateGame(params: {
  chatId: number;
  topicId?: string;
  word: string;
  wordLength: WordSeekLength;
  startedBy: number;
  startedByName: string;
  startMessageId?: number;
}): Promise<number> {
  if (!isCloudSqlConfigured()) return botDb.createWordSeekGame(params);
  const topicId = params.topicId || 'general';
  const createdAt = new Date().toISOString();
  const cleanWord = params.word.toLowerCase();
  const startMessageId =
    typeof params.startMessageId === 'number' && Number.isFinite(params.startMessageId) && params.startMessageId > 0
      ? Math.floor(params.startMessageId)
      : 0;
  try {
    const inserted = await db
      .insert(wordseekGames)
      .values({
        chatId: params.chatId,
        topicId,
        word: cleanWord,
        wordLength: params.wordLength,
        startedBy: params.startedBy,
        startedByName: params.startedByName,
        startMessageId,
        endVotesJson: '[]',
        createdAt,
      })
      .returning({ id: wordseekGames.id });

    await db
      .insert(wordseekHistory)
      .values({
        chatId: params.chatId,
        wordLength: params.wordLength,
        word: cleanWord,
        usedAt: createdAt,
      })
      .onConflictDoUpdate({
        target: [wordseekHistory.chatId, wordseekHistory.wordLength, wordseekHistory.word],
        set: { usedAt: createdAt },
      });

    return inserted[0].id;
  } catch (error) {
    wrapDbError('createGame', error);
  }
}

export async function wsDeleteGame(gameId: number): Promise<void> {
  if (!isCloudSqlConfigured()) {
    botDb.deleteWordSeekGame(gameId);
    return;
  }
  try {
    await db.delete(wordseekGuesses).where(eq(wordseekGuesses.gameId, gameId));
    await db.delete(wordseekGames).where(eq(wordseekGames.id, gameId));
  } catch (error) {
    wrapDbError('deleteGame', error);
  }
}

export async function wsGetGuesses(gameId: number): Promise<WordSeekGuessRecord[]> {
  if (!isCloudSqlConfigured()) return botDb.getWordSeekGuesses(gameId);
  try {
    const rows = await db
      .select()
      .from(wordseekGuesses)
      .where(eq(wordseekGuesses.gameId, gameId))
      .orderBy(asc(wordseekGuesses.id));
    return rows.map((r) => ({
      id: r.id,
      guess: r.guess,
      user_id: Number(r.userId),
      user_name: r.userName,
      created_at: r.createdAt,
    }));
  } catch (error) {
    wrapDbError('getGuesses', error);
  }
}

export async function wsAddGuess(params: {
  gameId: number;
  guess: string;
  userId: number;
  userName: string;
}): Promise<boolean> {
  if (!isCloudSqlConfigured()) return botDb.addWordSeekGuess(params);
  try {
    const inserted = await db
      .insert(wordseekGuesses)
      .values({
        gameId: params.gameId,
        guess: params.guess.toLowerCase(),
        userId: params.userId,
        userName: params.userName,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing()
      .returning({ id: wordseekGuesses.id });
    return inserted.length > 0;
  } catch (error) {
    wrapDbError('addGuess', error);
  }
}

export async function wsGetRecentWords(
  chatId: number,
  wordLength: WordSeekLength,
  limit = 150
): Promise<string[]> {
  if (!isCloudSqlConfigured()) return botDb.getWordSeekRecentWords(chatId, wordLength, limit);
  try {
    const rows = await db
      .select({ word: wordseekHistory.word })
      .from(wordseekHistory)
      .where(and(eq(wordseekHistory.chatId, chatId), eq(wordseekHistory.wordLength, wordLength)))
      .orderBy(desc(wordseekHistory.usedAt))
      .limit(limit);
    return rows.map((r) => r.word.toLowerCase());
  } catch (error) {
    wrapDbError('getRecentWords', error);
  }
}

export async function wsRecordWin(params: {
  chatId: number;
  userId: number;
  username: string | null;
  fullName: string;
  wordLength: WordSeekLength;
  score: number;
}): Promise<void> {
  if (!isCloudSqlConfigured()) {
    botDb.recordWordSeekWin(params);
    return;
  }
  try {
    await db.insert(wordseekLeaderboard).values({
      chatId: params.chatId,
      userId: params.userId,
      username: params.username,
      fullName: params.fullName,
      wordLength: params.wordLength,
      score: params.score,
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    wrapDbError('recordWin', error);
  }
}

export async function wsGetLeaderboard(params: {
  scope: 'group' | 'global';
  chatId: number;
  sinceIso: string | null;
  wordLength: WordSeekLength | 'all';
  limit?: number;
}): Promise<
  Array<{
    userId: number;
    name: string;
    username: string | null;
    totalScore: number;
    wins: number;
  }>
> {
  if (!isCloudSqlConfigured()) return botDb.getWordSeekLeaderboard(params);
  try {
    const conditions = [];
    if (params.scope === 'group') {
      conditions.push(eq(wordseekLeaderboard.chatId, params.chatId));
    }
    if (params.sinceIso) {
      conditions.push(gte(wordseekLeaderboard.createdAt, params.sinceIso));
    }
    if (params.wordLength !== 'all') {
      conditions.push(eq(wordseekLeaderboard.wordLength, params.wordLength));
    }

    const baseQuery = db
      .select({
        userId: wordseekLeaderboard.userId,
        name: sql<string>`MAX(${wordseekLeaderboard.fullName})`,
        username: sql<string | null>`MAX(${wordseekLeaderboard.username})`,
        totalScore: sql<number>`SUM(${wordseekLeaderboard.score})::int`,
        wins: sql<number>`COUNT(*)::int`,
      })
      .from(wordseekLeaderboard);

    const rows = await (conditions.length > 0 ? baseQuery.where(and(...conditions)) : baseQuery)
      .groupBy(wordseekLeaderboard.userId)
      .orderBy(
        desc(sql`SUM(${wordseekLeaderboard.score})`),
        desc(sql`COUNT(*)`)
      )
      .limit(params.limit ?? 20);

    return rows.map((r) => ({
      userId: Number(r.userId),
      name: String(r.name || 'Player'),
      username: r.username ? String(r.username) : null,
      totalScore: Number(r.totalScore || 0),
      wins: Number(r.wins || 0),
    }));
  } catch (error) {
    wrapDbError('getLeaderboard', error);
  }
}

export async function wsGetAllowedLengths(
  chatId: number,
  topicId = 'general'
): Promise<WordSeekLength[]> {
  if (!isCloudSqlConfigured()) return botDb.getWordSeekAllowedLengths(chatId, topicId);
  try {
    const rows = await db
      .select({ allowedLengthsJson: wordseekTopicSettings.allowedLengthsJson })
      .from(wordseekTopicSettings)
      .where(and(eq(wordseekTopicSettings.chatId, chatId), eq(wordseekTopicSettings.topicId, topicId)))
      .limit(1);
    const raw = rows[0]?.allowedLengthsJson;
    if (!raw) return [5, ...WORDSEEK_VALID_LENGTHS.filter((n) => n !== 5)];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const clean = parsed.filter(
          (x): x is WordSeekLength => typeof x === 'number' && isValidWordSeekLength(x)
        );
        if (clean.length > 0) return clean;
      }
    } catch {
      // fall back to default allowed lengths
    }
    return [5, ...WORDSEEK_VALID_LENGTHS.filter((n) => n !== 5)];
  } catch (error) {
    wrapDbError('getAllowedLengths', error);
  }
}

export async function wsSetAllowedLengths(
  chatId: number,
  topicId: string,
  lengths: WordSeekLength[]
): Promise<void> {
  if (!isCloudSqlConfigured()) {
    botDb.setWordSeekAllowedLengths(chatId, topicId, lengths);
    return;
  }
  const cleanTopic = topicId || 'general';
  const payload = JSON.stringify(lengths);
  try {
    await db
      .insert(wordseekTopicSettings)
      .values({ chatId, topicId: cleanTopic, allowedLengthsJson: payload })
      .onConflictDoUpdate({
        target: [wordseekTopicSettings.chatId, wordseekTopicSettings.topicId],
        set: { allowedLengthsJson: payload },
      });
  } catch (error) {
    wrapDbError('setAllowedLengths', error);
  }
}

export async function wsGetDailySession(
  userId: number,
  dateStr: string
): Promise<WordSeekDailySessionRecord | null> {
  if (!isCloudSqlConfigured()) return botDb.getWordSeekDailySession(userId, dateStr);
  try {
    const rows = await db
      .select()
      .from(wordseekDailySessions)
      .where(and(eq(wordseekDailySessions.userId, userId), eq(wordseekDailySessions.dateStr, dateStr)))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      user_id: Number(row.userId),
      date_str: row.dateStr,
      word: row.word,
      day_number: row.dayNumber,
      guesses: parseGuesses(row.guessesJson),
      status: (row.status as 'active' | 'won' | 'lost') || 'active',
      paused: Boolean(row.paused),
    };
  } catch (error) {
    wrapDbError('getDailySession', error);
  }
}

export async function wsUpsertDailySession(params: {
  userId: number;
  dateStr: string;
  word: string;
  dayNumber: number;
  guesses: string[];
  status: 'active' | 'won' | 'lost';
  paused: boolean;
}): Promise<void> {
  if (!isCloudSqlConfigured()) {
    botDb.upsertWordSeekDailySession(params);
    return;
  }
  const updatedAt = new Date().toISOString();
  const guessesJson = JSON.stringify(params.guesses);
  try {
    await db
      .insert(wordseekDailySessions)
      .values({
        userId: params.userId,
        dateStr: params.dateStr,
        word: params.word.toLowerCase(),
        dayNumber: params.dayNumber,
        guessesJson,
        status: params.status,
        paused: params.paused,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: [wordseekDailySessions.userId, wordseekDailySessions.dateStr],
        set: {
          word: params.word.toLowerCase(),
          dayNumber: params.dayNumber,
          guessesJson,
          status: params.status,
          paused: params.paused,
          updatedAt,
        },
      });
  } catch (error) {
    wrapDbError('upsertDailySession', error);
  }
}

export async function wsGetUserStats(userId: number): Promise<WordSeekUserStatsRecord> {
  if (!isCloudSqlConfigured()) return botDb.getWordSeekUserStats(userId);
  try {
    const rows = await db
      .select()
      .from(wordseekUserStats)
      .where(eq(wordseekUserStats.userId, userId))
      .limit(1);
    const row = rows[0];
    if (!row) {
      return {
        user_id: userId,
        username: null,
        full_name: 'Player',
        current_streak: 0,
        highest_streak: 0,
        last_guessed_date: null,
        daily_wins: 0,
        daily_played: 0,
      };
    }
    return {
      user_id: Number(row.userId),
      username: row.username ?? null,
      full_name: row.fullName || 'Player',
      current_streak: row.currentStreak || 0,
      highest_streak: row.highestStreak || 0,
      last_guessed_date: row.lastGuessedDate ?? null,
      daily_wins: row.dailyWins || 0,
      daily_played: row.dailyPlayed || 0,
    };
  } catch (error) {
    wrapDbError('getUserStats', error);
  }
}

export async function wsUpsertUserStats(params: {
  userId: number;
  username?: string | null;
  fullName?: string;
  currentStreak: number;
  highestStreak: number;
  lastGuessedDate: string | null;
  dailyWins: number;
  dailyPlayed: number;
}): Promise<void> {
  if (!isCloudSqlConfigured()) {
    botDb.upsertWordSeekUserStats(params);
    return;
  }
  const prev = await wsGetUserStats(params.userId);
  const username = params.username ?? prev.username;
  const fullName = params.fullName ?? prev.full_name;
  try {
    await db
      .insert(wordseekUserStats)
      .values({
        userId: params.userId,
        username,
        fullName,
        currentStreak: params.currentStreak,
        highestStreak: params.highestStreak,
        lastGuessedDate: params.lastGuessedDate,
        dailyWins: params.dailyWins,
        dailyPlayed: params.dailyPlayed,
      })
      .onConflictDoUpdate({
        target: wordseekUserStats.userId,
        set: {
          username,
          fullName,
          currentStreak: params.currentStreak,
          highestStreak: params.highestStreak,
          lastGuessedDate: params.lastGuessedDate,
          dailyWins: params.dailyWins,
          dailyPlayed: params.dailyPlayed,
        },
      });
  } catch (error) {
    wrapDbError('upsertUserStats', error);
  }
}

export async function wsMarkTelegramUpdateProcessed(updateId: number): Promise<boolean> {
  if (!isCloudSqlConfigured()) return botDb.markTelegramUpdateProcessed(updateId);
  if (!Number.isFinite(updateId)) return true;
  try {
    const inserted = await db
      .insert(processedTgUpdates)
      .values({ updateId, createdAt: Date.now() })
      .onConflictDoNothing()
      .returning({ updateId: processedTgUpdates.updateId });
    return inserted.length > 0;
  } catch (error) {
    wrapDbError('markTelegramUpdateProcessed', error);
  }
}
