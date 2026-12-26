import {
  bigint,
  boolean,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const wordseekGames = pgTable(
  'wordseek_games',
  {
    id: serial('id').primaryKey(),
    chatId: bigint('chat_id', { mode: 'number' }).notNull(),
    topicId: text('topic_id').notNull().default('general'),
    word: text('word').notNull(),
    wordLength: integer('word_length').notNull(),
    startedBy: bigint('started_by', { mode: 'number' }).notNull(),
    startedByName: text('started_by_name').notNull().default('Member'),
    endVotesJson: text('end_votes_json').notNull().default('[]'),
    startMessageId: bigint('start_message_id', { mode: 'number' }).notNull().default(0),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('wordseek_games_chat_topic_uidx').on(table.chatId, table.topicId),
  ]
);

export const wordseekGuesses = pgTable(
  'wordseek_guesses',
  {
    id: serial('id').primaryKey(),
    gameId: integer('game_id')
      .notNull()
      .references(() => wordseekGames.id, { onDelete: 'cascade' }),
    guess: text('guess').notNull(),
    userId: bigint('user_id', { mode: 'number' }).notNull(),
    userName: text('user_name').notNull().default('Member'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('wordseek_guesses_game_guess_uidx').on(table.gameId, table.guess),
  ]
);

export const wordseekLeaderboard = pgTable('wordseek_leaderboard', {
  id: serial('id').primaryKey(),
  chatId: bigint('chat_id', { mode: 'number' }).notNull(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  username: text('username'),
  fullName: text('full_name').notNull(),
  wordLength: integer('word_length').notNull(),
  score: integer('score').notNull(),
  createdAt: text('created_at').notNull(),
});

export const wordseekDailySessions = pgTable(
  'wordseek_daily_sessions',
  {
    userId: bigint('user_id', { mode: 'number' }).notNull(),
    dateStr: text('date_str').notNull(),
    word: text('word').notNull(),
    dayNumber: integer('day_number').notNull(),
    guessesJson: text('guesses_json').notNull().default('[]'),
    status: text('status').notNull().default('active'),
    paused: boolean('paused').notNull().default(false),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.dateStr] }),
  ]
);

export const wordseekUserStats = pgTable('wordseek_user_stats', {
  userId: bigint('user_id', { mode: 'number' }).primaryKey(),
  username: text('username'),
  fullName: text('full_name').notNull().default('Player'),
  currentStreak: integer('current_streak').notNull().default(0),
  highestStreak: integer('highest_streak').notNull().default(0),
  lastGuessedDate: text('last_guessed_date'),
  dailyWins: integer('daily_wins').notNull().default(0),
  dailyPlayed: integer('daily_played').notNull().default(0),
});

export const wordseekTopicSettings = pgTable(
  'wordseek_topic_settings',
  {
    chatId: bigint('chat_id', { mode: 'number' }).notNull(),
    topicId: text('topic_id').notNull().default('general'),
    allowedLengthsJson: text('allowed_lengths_json').notNull().default('[4,5,6,7,8]'),
  },
  (table) => [
    primaryKey({ columns: [table.chatId, table.topicId] }),
  ]
);

export const wordseekHistory = pgTable(
  'wordseek_history',
  {
    chatId: bigint('chat_id', { mode: 'number' }).notNull(),
    wordLength: integer('word_length').notNull(),
    word: text('word').notNull(),
    usedAt: text('used_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.chatId, table.wordLength, table.word] }),
  ]
);

export const processedTgUpdates = pgTable('processed_tg_updates', {
  updateId: bigint('update_id', { mode: 'number' }).primaryKey(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});
