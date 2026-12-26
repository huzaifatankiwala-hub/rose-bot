import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWordSeekLeaderboardKeyboard,
  buildWordSeekTelegramBoardHtml,
  computeKeyboardLetterStates,
  computeUpdatedDailyStreak,
  evaluateWordSeekGuess,
  formatWordSeekEmojiRow,
  formatWordSeekLeaderboardHtml,
  generateWordSeekDailyShareText,
  getWordSeekDayNumber,
  getWordSeekGameDateString,
  parseWordSeekLeaderboardArgs,
  scoreWordSeekWin,
} from './wordseekLogic';

test('evaluateWordSeekGuess handles exact, present, absent, and duplicate letters accurately', () => {
  assert.deepEqual(evaluateWordSeekGuess('crane', 'crane'), [
    'correct',
    'correct',
    'correct',
    'correct',
    'correct',
  ]);
  // Solution has only one 'e' at index 4; guess has 'e' at 1 and 4 -> only index 4 is green, index 1 is absent
  assert.deepEqual(evaluateWordSeekGuess('geese', 'abide'), [
    'absent',
    'absent',
    'absent',
    'absent',
    'correct',
  ]);
  // Solution 'apple' has two 'p's; guess 'puppy' has three 'p's -> index 0 present, index 2 correct, index 3 absent
  assert.deepEqual(evaluateWordSeekGuess('puppy', 'apple'), [
    'present',
    'absent',
    'correct',
    'absent',
    'absent',
  ]);
  assert.equal(formatWordSeekEmojiRow(['correct', 'present', 'absent']), '🟩🟨🟥');
});

test('scoreWordSeekWin awards higher points for fewer prior guesses and clamps at 1', () => {
  assert.equal(scoreWordSeekWin(0), 30);
  assert.equal(scoreWordSeekWin(4), 26);
  assert.equal(scoreWordSeekWin(29), 1);
  assert.equal(scoreWordSeekWin(40), 1);
});

test('parseWordSeekLeaderboardArgs parses scope, time range, word length, and target user', () => {
  const parsed = parseWordSeekLeaderboardArgs(['global', 'week', '6', '@Ravi_CA']);
  assert.equal(parsed.scope, 'global');
  assert.equal(parsed.timeRange, 'week');
  assert.equal(parsed.wordLength, 6);
  assert.equal(parsed.targetToken, '@Ravi_CA');

  const defaults = parseWordSeekLeaderboardArgs([], { scope: 'group', timeRange: 'month', wordLength: 'all' });
  assert.equal(defaults.scope, 'group');
  assert.equal(defaults.timeRange, 'month');
  assert.equal(defaults.wordLength, 'all');
  assert.equal(defaults.targetToken, null);
});

test('board HTML, share text, leaderboard HTML, and keyboard priority format cleanly', () => {
  const board = buildWordSeekTelegramBoardHtml({
    guesses: [{ guess: 'crane' }, { guess: 'apple' }],
    solution: 'apple',
    wordLength: 5,
  });
  assert.ok(board.includes('WordSeek (5-letter mode)'));
  assert.ok(board.includes('2/30 guesses'));
  assert.ok(board.includes('🟩🟩🟩🟩🟩'));
  assert.ok(board.includes('<code>APPLE</code>'));

  const share = generateWordSeekDailyShareText(120, ['crane', 'apple'], 'apple', true);
  assert.ok(share.includes('WordSeek #120 2/6'));
  assert.ok(share.includes('🟩🟩🟩🟩🟩'));

  const lbHtml = formatWordSeekLeaderboardHtml({
    entries: [{ userId: 101, name: 'Asha', username: 'asha_ca', totalScore: 58, wins: 2 }],
    scope: 'global',
    timeRange: 'week',
    wordLength: 5,
  });
  assert.ok(lbHtml.includes('Global WordSeek Leaderboard'));
  assert.ok(lbHtml.includes('🥇'));
  assert.ok(lbHtml.includes('58 pts'));

  const kb = buildWordSeekLeaderboardKeyboard('group', 'month', 5);
  assert.equal(kb.inline_keyboard.length, 4);
  assert.equal(kb.inline_keyboard[0][0].text, '• Group •');

  const keyStates = computeKeyboardLetterStates(['slate', 'apple'], 'apple');
  assert.equal(keyStates.A, 'correct');
  assert.equal(keyStates.L, 'correct');
  assert.equal(keyStates.S, 'absent');
});

test('daily rollover and streak updates compute consecutive wins and resets accurately', () => {
  // 2026-12-24 00:00 UTC is 05:30 IST (before 06:00 IST rollover -> still 2026-12-23)
  assert.equal(getWordSeekGameDateString(new Date('2026-12-24T00:00:00Z')), '2026-12-23');
  // 2026-12-24 01:00 UTC is 06:30 IST (after 06:00 IST rollover -> 2026-12-24)
  assert.equal(getWordSeekGameDateString(new Date('2026-12-24T01:00:00Z')), '2026-12-24');
  assert.ok(getWordSeekDayNumber('2026-12-24') > getWordSeekDayNumber('2025-01-01'));

  const today = getWordSeekGameDateString(new Date());
  const yesterday = getWordSeekGameDateString(new Date(Date.now() - 86_400_000));
  assert.deepEqual(
    computeUpdatedDailyStreak({
      lastGuessedDate: yesterday,
      currentDate: today,
      currentStreak: 4,
      highestStreak: 5,
      won: true,
    }),
    { currentStreak: 5, highestStreak: 5 }
  );
  assert.deepEqual(
    computeUpdatedDailyStreak({
      lastGuessedDate: '2020-01-01',
      currentDate: today,
      currentStreak: 4,
      highestStreak: 7,
      won: true,
    }),
    { currentStreak: 1, highestStreak: 7 }
  );
  assert.deepEqual(
    computeUpdatedDailyStreak({
      lastGuessedDate: yesterday,
      currentDate: today,
      currentStreak: 4,
      highestStreak: 7,
      won: false,
    }),
    { currentStreak: 0, highestStreak: 7 }
  );
});

test('WordSeek rich HTML <tg-button>, inline keyboard fallback, and tap hints match WordSeek format', async () => {
  const {
    buildWordSeekColoredKeyboard,
    buildWordSeekRichHtml,
    formatWordSeekLetterHint,
  } = await import('./wordseekLogic.ts');

  const html = buildWordSeekRichHtml({
    guesses: ['ZEAL', 'LIMB'],
    solution: 'LIMP',
    wordLength: 4,
    maxGuesses: 30,
  });
  assert.ok(html.includes('<h3>4-letter mode</h3>'));
  assert.ok(html.includes('<p><i>2/30 guesses</i></p>'));
  assert.ok(html.includes('<tg-button type="callback_data" style="danger" data="wh:absent:Z">'));
  assert.ok(html.includes('<tg-button type="callback_data" data="wh:present:L">'));
  assert.ok(html.includes('<tg-button type="callback_data" style="success" data="wh:correct:L">'));

  const kb = buildWordSeekColoredKeyboard({
    guesses: ['TAXATION', 'INTEREST'],
    solution: 'INTEREST',
  });
  assert.equal(kb.inline_keyboard.length, 2);
  assert.equal(kb.inline_keyboard[1].length, 8);
  assert.equal(kb.inline_keyboard[1][0].style, 'success');
  assert.equal(kb.inline_keyboard[1][0].callback_data, 'wh:correct:I');

  assert.equal(formatWordSeekLetterHint('correct', 'l'), '🟩 "L" is in the word and in the right spot.');
  assert.equal(formatWordSeekLetterHint('present', 'l'), '🟦 "L" is in the word, but in a different spot.');
  assert.equal(formatWordSeekLetterHint('absent', 'e'), '🟥 "E" isn\'t in the word.');

  const parsed7 = parseWordSeekLeaderboardArgs(['group', 'today', '7']);
  assert.equal(parsed7.wordLength, 7);
  const parsed8 = parseWordSeekLeaderboardArgs(['global', 'all', '8']);
  assert.equal(parsed8.wordLength, 8);
  const kb8 = buildWordSeekLeaderboardKeyboard('global', 'all', 8);
  assert.ok(kb8.inline_keyboard[3].some((b) => b.callback_data === 'ws_lb:global:all:8'));
});

test('bare word guesses do not trigger dictionary meaning intent unless explicitly requested', async () => {
  const { isDictionaryLookupRequest, isSingleBareWord } = await import('./botLogic.ts');
  assert.equal(isSingleBareWord('CRANE'), true);
  assert.equal(isSingleBareWord('limb'), true);
  assert.equal(isSingleBareWord('taxation'), true);
  assert.equal(isSingleBareWord('apple ka meaning batao'), false);
  assert.equal(isSingleBareWord('what is Section 87A?'), false);

  assert.equal(isDictionaryLookupRequest('CRANE'), false);
  assert.equal(isDictionaryLookupRequest('apple'), false);
  assert.equal(isDictionaryLookupRequest('apple ka meaning batao'), true);
  assert.equal(isDictionaryLookupRequest('define estoppel'), true);
});

test('resolveWordSeekTopicId prevents non-forum reply threads from breaking /end or guesses', async () => {
  const { resolveWordSeekTopicId } = await import('./wordseekLogic.ts');
  // Non-forum group reply where Telegram populates message_thread_id without is_topic_message
  assert.equal(resolveWordSeekTopicId({ message_thread_id: 4215 }), 'general');
  assert.equal(resolveWordSeekTopicId({ message_thread_id: 4215, is_topic_message: false }), 'general');
  // Real forum topic message
  assert.equal(resolveWordSeekTopicId({ message_thread_id: 88, is_topic_message: true }), '88');
  assert.equal(resolveWordSeekTopicId({}), 'general');
});

test('canUserEndWordSeekImmediately handles DM, admin, anonymous admin, and starter properly', async () => {
  const { canUserEndWordSeekImmediately } = await import('./wordseekLogic.ts');
  const systemIds = new Set([1087968824, 777000]);

  assert.equal(
    canUserEndWordSeekImmediately({
      isPrivateChat: true,
      startedBy: 111,
      userId: 222,
      isAdmin: false,
      isAnonGroupAdmin: false,
      chatId: 222,
      systemAccountIds: systemIds,
    }),
    true
  );
  assert.equal(
    canUserEndWordSeekImmediately({
      isPrivateChat: false,
      startedBy: 111,
      userId: 222,
      isAdmin: true,
      isAnonGroupAdmin: false,
      chatId: -100123,
      systemAccountIds: systemIds,
    }),
    true
  );
  assert.equal(
    canUserEndWordSeekImmediately({
      isPrivateChat: false,
      startedBy: 111,
      userId: 111,
      isAdmin: false,
      isAnonGroupAdmin: false,
      chatId: -100123,
      systemAccountIds: systemIds,
    }),
    true
  );
  assert.equal(
    canUserEndWordSeekImmediately({
      isPrivateChat: false,
      startedBy: 1087968824,
      userId: 0,
      isAdmin: false,
      isAnonGroupAdmin: true,
      chatId: -100123,
      systemAccountIds: systemIds,
    }),
    true
  );
  assert.equal(
    canUserEndWordSeekImmediately({
      isPrivateChat: false,
      startedBy: 111,
      userId: 333,
      isAdmin: false,
      isAnonGroupAdmin: false,
      chatId: -100123,
      systemAccountIds: systemIds,
    }),
    false
  );
});

test('SQLite WordSeek game and end-votes persist with no idle auto-expiry until /end', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { DatabaseSync } = await import('node:sqlite');
  const { BotDatabase } = await import('../server/db.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-persist-'));
  const dbPath = path.join(tmpDir, 'test.db');
  try {
    const db1 = new BotDatabase(dbPath);
    const gameId = db1.createWordSeekGame({
      chatId: -100999,
      topicId: 'general',
      word: 'audit',
      wordLength: 5,
      startedBy: 12345,
      startedByName: 'Ravi',
    });
    db1.setWordSeekEndVotes(gameId, [101, 102]);
    // Backdate created_at by 72 hours to prove no idle timeout exists
    const rawDb = new DatabaseSync(dbPath);
    rawDb
      .prepare('UPDATE wordseek_games SET created_at = ? WHERE id = ?')
      .run(new Date(Date.now() - 72 * 3600 * 1000).toISOString(), gameId);
    rawDb.close();

    // Re-open fresh BotDatabase instance (simulates restart)
    const db2 = new BotDatabase(dbPath);
    const loaded = db2.getWordSeekGame(-100999, 'general');
    assert.ok(loaded, 'Active game must persist across restart and idle time');
    assert.equal(loaded.word, 'audit');
    assert.deepEqual(loaded.end_votes, [101, 102]);

    // Explicit delete mimics /end
    db2.deleteWordSeekGame(loaded.id);
    assert.equal(db2.getWordSeekGame(-100999, 'general'), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('isWordSeekMessageEligibleForGuess ignores old, pre-game, and forwarded messages while allowing live guesses', async () => {
  const { isWordSeekMessageEligibleForGuess } = await import('./wordseekLogic.ts');
  const startedIso = '2026-12-24T12:00:00.000Z';
  const startedUnix = Math.floor(Date.parse(startedIso) / 1000);

  // Message sent before /new (lower message_id)
  assert.equal(
    isWordSeekMessageEligibleForGuess({
      messageId: 499,
      startMessageId: 500,
      messageDateUnix: startedUnix + 10,
      gameCreatedAtIso: startedIso,
      isForwarded: false,
    }),
    false
  );
  // The /new message itself
  assert.equal(
    isWordSeekMessageEligibleForGuess({
      messageId: 500,
      startMessageId: 500,
      messageDateUnix: startedUnix,
      gameCreatedAtIso: startedIso,
      isForwarded: false,
    }),
    false
  );
  // Message timestamp earlier than game start (handles legacy startMessageId=0)
  assert.equal(
    isWordSeekMessageEligibleForGuess({
      messageId: 505,
      startMessageId: 0,
      messageDateUnix: startedUnix - 30,
      gameCreatedAtIso: startedIso,
      isForwarded: false,
    }),
    false
  );
  // Forwarded old word message
  assert.equal(
    isWordSeekMessageEligibleForGuess({
      messageId: 505,
      startMessageId: 500,
      messageDateUnix: startedUnix + 30,
      gameCreatedAtIso: startedIso,
      isForwarded: true,
    }),
    false
  );
  // Valid live guess after /new (even days later!)
  assert.equal(
    isWordSeekMessageEligibleForGuess({
      messageId: 505,
      startMessageId: 500,
      messageDateUnix: startedUnix + 86400 * 3,
      gameCreatedAtIso: startedIso,
      isForwarded: false,
    }),
    true
  );
});

test('SQLite persists start_message_id and deduplicates replayed Telegram update_ids across restarts', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { BotDatabase } = await import('../server/db.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-dedupe-'));
  const dbPath = path.join(tmpDir, 'test.db');
  try {
    const db1 = new BotDatabase(dbPath);
    db1.createWordSeekGame({
      chatId: -100777,
      topicId: 'general',
      word: 'ledger',
      wordLength: 6,
      startedBy: 42,
      startedByName: 'Admin',
      startMessageId: 9123,
    });
    assert.equal(db1.markTelegramUpdateProcessed(700001), true);
    assert.equal(db1.markTelegramUpdateProcessed(700001), false);

    // Reopen DB to simulate server restart
    const db2 = new BotDatabase(dbPath);
    const loaded = db2.getWordSeekGame(-100777, 'general');
    assert.ok(loaded);
    assert.equal(loaded.start_message_id, 9123);
    assert.equal(db2.markTelegramUpdateProcessed(700001), false);
    assert.equal(db2.markTelegramUpdateProcessed(700002), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WordSeek answer pools exclude adult/18+/abusive words while keeping mild words like suck and hot', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { WORDSEEK_BLOCKED_ANSWER_WORDS, isWordSeekAnswerAllowed } = await import('./wordseekLogic.ts');

  // Explicit 18+ / abusive words must be blocked
  for (const bad of ['sex', 'sexy', 'porn', 'fuck', 'bitch', 'pussy', 'whore', 'dildo', 'penis', 'horny', 'nude', 'erotica', 'cunts', 'shits', 'raped', 'sluts', 'fagot', 'chink', 'kikes', 'spics']) {
    assert.equal(isWordSeekAnswerAllowed(bad), false, `${bad} must be blocked`);
  }

  // Mild everyday words requested by the user must remain allowed
  assert.equal(isWordSeekAnswerAllowed('suck'), true);
  assert.equal(isWordSeekAnswerAllowed('hot'), true);
  assert.equal(isWordSeekAnswerAllowed('audit'), true);

  // Verify none of the secret answer JSON pools contain any blocked words
  const dir = path.resolve(process.cwd(), 'src/data/wordseek');
  const poolFiles = [
    'common-three.json',
    'common-four.json',
    'common-five.json',
    'common-six.json',
    'common-seven.json',
    'common-eight.json',
    'common-nine.json',
    'common-ten.json',
    'common-eleven.json',
    'common-twelve.json',
    'common-thirteen.json',
    'daily-word-lists.json',
  ];
  for (const file of poolFiles) {
    const words = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as string[];
    const leaked = words.filter((w) => WORDSEEK_BLOCKED_ANSWER_WORDS.has(w.toLowerCase()));
    assert.deepEqual(leaked, [], `${file} must not contain blocked words: ${leaked.join(', ')}`);
  }

  const commonFour = JSON.parse(fs.readFileSync(path.join(dir, 'common-four.json'), 'utf8')) as string[];
  assert.equal(commonFour.includes('suck'), true, 'common-four.json should keep mild word "suck"');
});

test('WordSeek supports 3 and 9-13 letter modes with safe Telegram row wrapping', async () => {
  const {
    WORDSEEK_VALID_LENGTHS,
    buildWordSeekColoredKeyboard,
    buildWordSeekLeaderboardKeyboard,
    buildWordSeekRichHtml,
    isValidWordSeekLength,
    isWordSeekGuessText,
    parseWordSeekLeaderboardArgs,
  } = await import('./wordseekLogic.ts');

  assert.deepEqual(WORDSEEK_VALID_LENGTHS, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  for (const len of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
    assert.equal(isValidWordSeekLength(len), true);
    assert.equal(isWordSeekGuessText('a'.repeat(len)), true, `Guess length ${len} must be accepted`);
  }
  for (const len of [3, 9, 10, 11, 12, 13]) {
    assert.equal(parseWordSeekLeaderboardArgs([String(len)]).wordLength, len);
  }
  assert.equal(isWordSeekGuessText('ab'), false);
  assert.equal(isWordSeekGuessText('a'.repeat(14)), false);
  assert.equal(isWordSeekGuessText('hello world'), false);
  assert.equal(isWordSeekGuessText('  cat  '), true);
  assert.equal(isWordSeekGuessText('  international  '), true);
  assert.equal(isValidWordSeekLength(2), false);
  assert.equal(isValidWordSeekLength(14), false);

  const lbKb = buildWordSeekLeaderboardKeyboard('group', 'all', 13);
  const lbCallbacks = lbKb.inline_keyboard.flat().map((b) => b.callback_data);
  assert.ok(lbCallbacks.includes('ws_lb:group:all:3'));
  assert.ok(lbCallbacks.includes('ws_lb:group:all:13'));

  // 13-letter guesses must wrap to <= 8 buttons/row and <= 96 total buttons
  const thirteenGuesses = Array.from({ length: 10 }, () => 'international');
  const kb13 = buildWordSeekColoredKeyboard({
    guesses: thirteenGuesses,
    solution: 'communication',
  });
  for (const row of kb13.inline_keyboard) {
    assert.ok(row.length <= 8, `Expected row length <= 8, got ${row.length}`);
  }
  const totalBtns = kb13.inline_keyboard.reduce((sum, r) => sum + r.length, 0);
  assert.ok(totalBtns <= 96, `Expected total buttons <= 96, got ${totalBtns}`);

  const rich13 = buildWordSeekRichHtml({
    guesses: ['international'],
    solution: 'communication',
    wordLength: 13,
  });
  assert.ok(rich13.includes('<code>#1</code>'));
  assert.ok(rich13.includes('13-letter mode'));
});

