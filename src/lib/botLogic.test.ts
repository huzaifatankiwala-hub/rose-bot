import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_GROUP_ADDED_GREETING,
  DEFAULT_WELCOME_TEXT,
  assembleDocumentDoubtPrompt,
  buildCurrentCaAmendmentContext,
  buildDictionaryLookupPrompt,
  buildIcaiCheckerPrompt,
  buildMtprotoAdminRights,
  buildPurgeContinueUrl,
  buildPurgeMessageBatches,
  buildTagAllChunks,
  buildTagAllMessage,
  buildTagFiveChunks,
  buildTelegramHtmlChunks,
  chunkTelegramText,
  classifyTelegramDeleteError,
  clearSearchGroundingCooldown,
  computeAntiSpamTagDelayMs,
  computeNextPurgeConcurrency,
  computeSessionCooldownRemaining,
  detectPreferredReplyLanguage,
  evaluateBotAdminPermissions,
  evaluatePromoteBotRights,
  extractGroundingSources,
  extractImageDoubtCommand,
  extractMuteMinutes,
  extractPublicOriginFromHeaders,
  extractTelegramMediaCandidates,
  formatBotGroupAddedGreeting,
  formatDurationClock,
  formatMarkdownToTelegramHtml,
  formatNotifyAllHtml,
  formatPurge48hLimitSummaryHtml,
  formatTagAllCoverageNoteHtml,
  formatTagExportJson,
  formatTelegramModErrorHtml,
  formatUnresolvedTargetError,
  formatWmoWeather,
  inferCaExamLevel,
  inferDocumentAnalysisMode,
  isAmendmentSensitiveCaQuery,
  isBotMentionedOrReplied,
  isCasualAckOrGreeting,
  isDictionaryLookupRequest,
  isFreshSessionAdminError,
  isNonCaSentinelOrRefusal,
  isSearchGroundingBypassableError,
  isSearchGroundingOnCooldown,
  isTelegramAdminLockError,
  isTransientTimeoutOrNetworkError,
  iteratePurgeBatchesDescending,
  markSearchGroundingCooldown,
  normalizeDocumentOrImageMime,
  normalizeWebhookBaseUrl,
  parseCommand,
  parseMtprotoEnvConfig,
  parseDurationMinutes,
  parseGeminiErrorDetails,
  parsePurgeCountArg,
  parseTagImportBackup,
  renderWelcomeMessage,
  resolvePurgeRequest,
  resolveTargetMember,
  resolveTargetWithArgs,
  sanitizeAudioMimeType,
  sanitizeStudioChatModel,
  selectDiverseFallbackModels,
  stripBotMention,
  validateModerationTarget,
  withTimeout,
} from './botLogic.ts';
import type { GroupMember } from '../types.ts';

const sampleMembers: GroupMember[] = [
  {
    chat_id: -1001,
    user_id: 101,
    username: 'ca_meera',
    full_name: 'Meera Nair',
    role: 'owner',
    is_bot: false,
    is_active: true,
    is_muted: false,
    muted_until: null,
    msg_count: 15,
    warns: 0,
    first_seen: '2026-11-01 10:00 UTC',
    last_seen: '2026-11-16 09:00 UTC',
    avatar_url: null,
  },
  {
    chat_id: -1001,
    user_id: 102,
    username: 'rohan_ca',
    full_name: 'Rohan Verma',
    role: 'member',
    is_bot: false,
    is_active: true,
    is_muted: false,
    muted_until: null,
    msg_count: 8,
    warns: 1,
    first_seen: '2026-11-02 11:00 UTC',
    last_seen: '2026-11-16 08:00 UTC',
    avatar_url: null,
  },
  {
    chat_id: -1001,
    user_id: 103,
    username: 'inactive_user',
    full_name: 'Banned User',
    role: 'member',
    is_bot: false,
    is_active: false,
    is_muted: false,
    muted_until: null,
    msg_count: 2,
    warns: 3,
    first_seen: '2026-11-03 12:00 UTC',
    last_seen: '2026-11-05 12:00 UTC',
    avatar_url: null,
  },
  {
    chat_id: -1001,
    user_id: 9000001,
    username: 'CA_Rose_Bot',
    full_name: 'CA Rose Guider',
    role: 'administrator',
    is_bot: true,
    is_active: true,
    is_muted: false,
    muted_until: null,
    msg_count: 20,
    warns: 0,
    first_seen: '2026-11-01 09:00 UTC',
    last_seen: '2026-11-16 09:05 UTC',
    avatar_url: null,
  },
];

test('parseCommand extracts command with optional bot suffix and args', () => {
  const cmd1 = parseCommand('/weather New Delhi');
  assert.deepEqual(cmd1, { command: 'weather', args: ['New', 'Delhi'], rawArgs: 'New Delhi' });

  const cmd2 = parseCommand('/tagall@CA_Rose_Bot Revision session at 8pm');
  assert.deepEqual(cmd2, {
    command: 'tagall',
    args: ['Revision', 'session', 'at', '8pm'],
    rawArgs: 'Revision session at 8pm',
  });

  assert.equal(parseCommand('hello @CA_Rose_Bot'), null);
});

test('buildTagAllMessage excludes bots and inactive members and uses @username when present', () => {
  const result = buildTagAllMessage(sampleMembers, 'Mock Test Tonight');
  assert.equal(result.mode, 'full');
  assert.equal(result.taggedCount, 2);
  assert.equal(result.totalCount, 2);
  assert.equal(result.chunkCount, 1);
  assert.ok(result.htmlText.includes('@ca_meera'));
  assert.ok(result.htmlText.includes('@rohan_ca'));
  assert.ok(!result.htmlText.includes('Banned User'));
  assert.ok(!result.htmlText.includes('CA Rose Guider'));
  assert.ok(result.charLength <= 4096);
});

test('buildTagAllChunks packs medium groups in 1 single message and splits mega groups without dropping members', () => {
  const mediumGroup = Array.from({ length: 85 }, (_, idx) => ({
    user_id: 4000 + idx,
    username: idx % 3 === 0 ? `ca_student_${idx}` : null,
    full_name: `CA Student ${idx} Longname`,
    is_active: true,
    is_bot: false,
  }));
  const singleMsgRes = buildTagAllChunks(mediumGroup, 'Important Announcement');
  assert.equal(singleMsgRes.totalCount, 85);
  assert.equal(singleMsgRes.chunkCount, 1);
  assert.equal(singleMsgRes.chunks[0].count, 85);

  const largeGroup = Array.from({ length: 162 }, (_, idx) => ({
    user_id: 5000 + idx,
    username: idx % 2 === 0 ? `ca_student_${idx}` : null,
    full_name: `CA Student ${idx}`,
    is_active: true,
    is_bot: false,
  }));

  const defaultLargeRes = buildTagAllChunks(largeGroup, 'Mega Revision');
  assert.equal(defaultLargeRes.totalCount, 162);
  assert.equal(defaultLargeRes.chunkCount, 2); // 100 + 62
  assert.equal(defaultLargeRes.chunks[0].count + defaultLargeRes.chunks[1].count, 162);

  const chunkedRes = buildTagAllChunks(largeGroup, 'Mega Revision', 3800, 5);
  assert.equal(chunkedRes.totalCount, 162);
  assert.equal(chunkedRes.chunkCount, 33); // ceil(162 / 5)
  assert.equal(chunkedRes.chunks[0].count, 5);
  assert.equal(chunkedRes.chunks[32].count, 2);
  assert.ok(chunkedRes.chunks[0].htmlText.includes('(1/33)'));
  assert.ok(chunkedRes.chunks.every((c) => c.htmlText.length <= 4096));
  const summed = chunkedRes.chunks.reduce((acc, c) => acc + c.count, 0);
  assert.equal(summed, 162);

  // Deduplication, system account exclusion, and 100-member single-message packing
  const hundredMembers = Array.from({ length: 100 }, (_, idx) => ({
    user_id: 7000 + idx,
    username: idx % 2 === 0 ? `student_user_${idx}` : null,
    full_name: `Student Member ${idx}`,
    is_active: true,
    is_bot: false,
  }));
  const withDupesAndSystem = [
    ...hundredMembers,
    hundredMembers[0],
    { user_id: 1087968824, username: 'GroupAnonymousBot', full_name: 'Group', is_active: true, is_bot: false },
  ];
  const packed100 = buildTagAllChunks(withDupesAndSystem, 'Important Exam Alert');
  assert.equal(packed100.totalCount, 100);
  assert.equal(packed100.chunkCount, 1);
  assert.equal(packed100.chunks[0].count, 100);
  assert.ok(packed100.chunks[0].text.length <= 4096);

  assert.equal(
    formatTagAllCoverageNoteHtml({
      taggedCount: 25,
      chunkCount: 1,
      chatMemberCount: 25,
      botIsAdmin: true,
      canReadAllGroupMessages: true,
    }),
    null
  );
  const partialNote = formatTagAllCoverageNoteHtml({
    taggedCount: 10,
    chunkCount: 1,
    chatMemberCount: 250,
    botIsAdmin: false,
    canReadAllGroupMessages: false,
    mtprotoDiagnostic: 'Live server MTProto secrets status: SESSION=MISSING.',
  });
  assert.ok(partialNote?.includes('10/250'));
  assert.ok(partialNote?.includes('/notifyall'));
  assert.ok(partialNote?.includes('SESSION=MISSING'));

  const splitNote = formatTagAllCoverageNoteHtml({
    taggedCount: 250,
    chunkCount: 3,
    chatMemberCount: 250,
    botIsAdmin: true,
    canReadAllGroupMessages: true,
  });
  assert.ok(splitNote?.includes('Split into 3 messages'));

  const notifyHtml = formatNotifyAllHtml('Exam revision at 8 PM <Sharp>!');
  assert.ok(notifyHtml.includes('<b>📢 Group Announcement</b>'));
  assert.ok(notifyHtml.includes('&lt;Sharp&gt;'));
});

test('evaluateBotAdminPermissions explicitly lists missing and granted permissions', () => {
  const nonAdminCheck = evaluateBotAdminPermissions(
    { status: 'member' },
    ['can_delete_messages', 'can_restrict_members'],
    'tagall'
  );
  assert.equal(nonAdminCheck.ok, false);
  assert.equal(nonAdminCheck.isAdmin, false);
  assert.ok(nonAdminCheck.debugPlain.includes('Delete Messages'));
  assert.ok(nonAdminCheck.debugPlain.includes('Ban Users'));

  const partialAdminCheck = evaluateBotAdminPermissions(
    { status: 'administrator', can_delete_messages: true, can_restrict_members: false },
    ['can_delete_messages', 'can_restrict_members'],
    'tagall'
  );
  assert.equal(partialAdminCheck.ok, false);
  assert.equal(partialAdminCheck.isAdmin, true);
  assert.deepEqual(partialAdminCheck.missingLabels, ['Ban Users (Restrict Members)']);

  const fullAdminCheck = evaluateBotAdminPermissions(
    { status: 'administrator', can_delete_messages: true, can_restrict_members: true },
    ['can_delete_messages', 'can_restrict_members'],
    'tagall'
  );
  assert.equal(fullAdminCheck.ok, true);
  assert.deepEqual(fullAdminCheck.missingLabels, []);
});

test('renderWelcomeMessage replaces placeholders safely in plain and html modes', () => {
  const member = { user_id: 42, full_name: 'Aarav <CA>', username: 'aarav_ca' };
  const htmlRendered = renderWelcomeMessage(DEFAULT_WELCOME_TEXT, member, 'CA & Tax Group', 'html');
  assert.equal(
    htmlRendered,
    'Hello Aarav &lt;CA&gt;! How are you doing? Welcome to CA &amp; Tax Group!'
  );
  assert.equal(htmlRendered.includes('tg://user'), false);
  assert.equal(htmlRendered.includes('@aarav_ca'), false);

  const plainRendered = renderWelcomeMessage(DEFAULT_WELCOME_TEXT, member, 'CA Hub', 'plain');
  assert.equal(plainRendered, 'Hello Aarav <CA>! How are you doing? Welcome to CA Hub!');
  assert.equal(plainRendered.includes('@aarav_ca'), false);

  const groupAdded = formatBotGroupAddedGreeting('CA Final Nov 26');
  assert.equal(groupAdded, 'Hello everyone! How are you all doing? Happy to join CA Final Nov 26!');
  assert.equal(BOT_GROUP_ADDED_GREETING.toLowerCase().includes('botfather'), false);
  assert.equal(BOT_GROUP_ADDED_GREETING.includes('How are you'), true);
});

test('isBotMentionedOrReplied and stripBotMention handle group mentions and replies', () => {
  assert.equal(isBotMentionedOrReplied('Hey @ca_rose_bot explain Ind AS 116', 'CA_Rose_Bot', false, false), true);
  assert.equal(isBotMentionedOrReplied('Random chat message', 'CA_Rose_Bot', false, false), false);
  assert.equal(isBotMentionedOrReplied('Follow up question', 'CA_Rose_Bot', true, false), true);
  assert.equal(stripBotMention('@CA_Rose_Bot Explain Section 44AD', 'CA_Rose_Bot'), 'Explain Section 44AD');
});

test('resolveTargetMember, parseDurationMinutes, and extractMuteMinutes handle reply, username, ID, and units', () => {
  const byReply = resolveTargetMember([], 102, sampleMembers);
  assert.equal(byReply?.username, 'rohan_ca');

  const byUsername = resolveTargetMember(['@ROHAN_CA', '30'], null, sampleMembers);
  assert.equal(byUsername?.user_id, 102);

  const byId = resolveTargetMember(['102', '45'], null, sampleMembers);
  assert.equal(byId?.user_id, 102);

  assert.equal(parseDurationMinutes('30'), 30);
  assert.equal(parseDurationMinutes('30m'), 30);
  assert.equal(parseDurationMinutes('2h'), 120);
  assert.equal(parseDurationMinutes('1d'), 1440);
  assert.equal(extractMuteMinutes(['102', '45'], false, 102), 45);
  assert.equal(extractMuteMinutes(['@rohan_ca', '2h'], false, 102), 120);
  assert.equal(extractMuteMinutes(['30m'], true, 102), 30);
});

test('formatWmoWeather, chunkTelegramText, and buildPurgeMessageBatches work as expected', () => {
  assert.equal(formatWmoWeather(0), 'Clear sky');
  assert.equal(formatWmoWeather(999), 'Weather update');
  assert.deepEqual(chunkTelegramText('abcde', 2), ['ab', 'cd', 'e']);

  const singlePurge = buildPurgeMessageBatches(100, 100);
  assert.equal(singlePurge.ok, true);
  assert.equal(singlePurge.totalIds, 1);
  assert.deepEqual(singlePurge.batches, [[100]]);

  const rangePurge = buildPurgeMessageBatches(101, 350);
  assert.equal(rangePurge.ok, true);
  assert.equal(rangePurge.totalIds, 250);
  assert.equal(rangePurge.batches.length, 3);
  assert.equal(rangePurge.batches[0].length, 100);
  assert.equal(rangePurge.batches[0][0], 101);
  assert.equal(rangePurge.batches[0][99], 200);
  assert.equal(rangePurge.batches[2].length, 50);
  assert.equal(rangePurge.batches[2][49], 350);

  const reversed = buildPurgeMessageBatches(200, 150);
  assert.equal(reversed.ok, false);

  const aboveThousand = buildPurgeMessageBatches(1, 2000);
  assert.equal(aboveThousand.ok, true);
  assert.equal(aboveThousand.totalIds, 2000);
  assert.equal(aboveThousand.batches.length, 20);
  assert.equal(aboveThousand.batches[19][99], 2000);

  // Flexible count parsing including 1 crore, lakhs, k, m, and all
  assert.equal(parsePurgeCountArg('5000'), 5000);
  assert.equal(parsePurgeCountArg('1,00,00,000'), 10_000_000);
  assert.equal(parsePurgeCountArg('1cr'), 10_000_000);
  assert.equal(parsePurgeCountArg('2crore'), 20_000_000);
  assert.equal(parsePurgeCountArg('5lakh'), 500_000);
  assert.equal(parsePurgeCountArg('25k'), 25_000);
  assert.equal(parsePurgeCountArg('all'), 'all');
  assert.equal(parsePurgeCountArg('sab'), 'all');
  assert.equal(parsePurgeCountArg('invalid_arg'), null);

  const crorePlan = resolvePurgeRequest({
    commandMessageId: 15_000_000,
    args: ['1cr'],
    commandName: 'purge',
  });
  assert.equal(crorePlan.ok, true);
  assert.equal(crorePlan.startId, 5_000_000);
  assert.equal(crorePlan.endId, 15_000_000);
  assert.equal(crorePlan.totalIds, 10_000_001);
  assert.equal(crorePlan.silent, false);

  const allSilentPlan = resolvePurgeRequest({
    commandMessageId: 12_345_678,
    args: ['all'],
    commandName: 'spurge',
  });
  assert.equal(allSilentPlan.ok, true);
  assert.equal(allSilentPlan.startId, 1);
  assert.equal(allSilentPlan.endId, 12_345_678);
  assert.equal(allSilentPlan.silent, true);
  assert.equal(allSilentPlan.isAll, true);

  // Streaming descending batch generator works cleanly on 1 crore+ IDs without pre-allocating
  const gen = iteratePurgeBatchesDescending(1, 10_000_250);
  const firstBatch = gen.next().value;
  const secondBatch = gen.next().value;
  assert.ok(firstBatch && firstBatch.length === 100);
  assert.equal(firstBatch[0], 10_000_151);
  assert.equal(firstBatch[99], 10_000_250);
  assert.ok(secondBatch && secondBatch.length === 100);
  assert.equal(secondBatch[0], 10_000_051);
  assert.equal(secondBatch[99], 10_000_150);

  const exactDescending = [...iteratePurgeBatchesDescending(101, 250)];
  assert.equal(exactDescending.length, 2);
  assert.equal(exactDescending[0][0], 151);
  assert.equal(exactDescending[0][99], 250);
  assert.equal(exactDescending[1].length, 50);
  assert.equal(exactDescending[1][0], 101);
  assert.equal(exactDescending[1][49], 150);

  assert.equal(classifyTelegramDeleteError('Bad Request: message to delete not found'), 'not_found');
  assert.equal(classifyTelegramDeleteError('Bad Request: MESSAGE_ID_INVALID'), 'not_found');
  assert.equal(classifyTelegramDeleteError("Bad Request: message can't be deleted"), 'too_old');
  assert.equal(classifyTelegramDeleteError('Bad Request: not enough rights to delete messages'), 'rights');
  assert.equal(classifyTelegramDeleteError('Too Many Requests: retry after 5'), 'rate_limit');

  assert.equal(computeNextPurgeConcurrency(5, true), 2);
  assert.equal(computeNextPurgeConcurrency(2, true, 1, 5), 1);
  assert.equal(computeNextPurgeConcurrency(3, false, 1, 5), 4);
  assert.equal(computeNextPurgeConcurrency(5, false, 1, 5), 5);

  assert.equal(
    buildPurgeContinueUrl('https://example.run.app/api/telegram/webhook', null),
    'https://example.run.app/api/telegram/purge-continue'
  );
  assert.equal(
    buildPurgeContinueUrl(null, 'https://example.run.app'),
    'https://example.run.app/api/telegram/purge-continue'
  );
  assert.equal(buildPurgeContinueUrl('not-a-url', null), null);

  const missingMtprotoHtml = formatPurge48hLimitSummaryHtml({
    scannedIds: 14000,
    skippedTooOld: 184,
    mtprotoConfigured: false,
    mtprotoDetails: { hasApiId: true, hasApiHash: false, hasSession: false },
  });
  assert.equal(missingMtprotoHtml.includes('48-hour Bot limit'), true);
  assert.equal(missingMtprotoHtml.includes('TELEGRAM_API_ID'), true);
  assert.equal(missingMtprotoHtml.includes('TELEGRAM_SESSION'), true);
  assert.equal(missingMtprotoHtml.includes('API_ID'), true);

  const parsedAliases = parseMtprotoEnvConfig({
    API_ID: 'App api_id: 24681357',
    TG_API_HASH: '  0123456789abcdef0123456789abcdef  ',
    STRING_SESSION: '"1BVtsOHBu1234567890abcdef=="',
  });
  assert.equal(parsedAliases.configured, true);
  assert.equal(parsedAliases.apiId, 24681357);
  assert.equal(parsedAliases.apiHash, '0123456789abcdef0123456789abcdef');
  assert.equal(parsedAliases.session, '1BVtsOHBu1234567890abcdef==');

  const parsedCustomKeys = parseMtprotoEnvConfig({
    MTPROTO_API_ID: '9876543',
    TELEGRAM_HASH: 'fedcba9876543210fedcba9876543210',
    MY_TELEGRAM_SESSION: 'StringSession("1BQANOTE1234567890abcdefghi==")',
  });
  assert.equal(parsedCustomKeys.configured, true);
  assert.equal(parsedCustomKeys.apiId, 9876543);
  assert.equal(parsedCustomKeys.session, '1BQANOTE1234567890abcdefghi==');

  const mtprotoErrHtml = formatPurge48hLimitSummaryHtml({
    scannedIds: 14000,
    skippedTooOld: 184,
    mtprotoConfigured: true,
    mtprotoError: '<script>FLOOD_WAIT</script>',
  });
  assert.equal(mtprotoErrHtml.includes('&lt;script&gt;FLOOD_WAIT&lt;/script&gt;'), true);
  assert.equal(mtprotoErrHtml.includes('TELEGRAM_SESSION'), false);
});

test('isCasualAckOrGreeting and isNonCaSentinelOrRefusal prevent repeated CA-only spam', () => {
  assert.equal(isCasualAckOrGreeting('ok'), true);
  assert.equal(isCasualAckOrGreeting('Thanks!'), true);
  assert.equal(isCasualAckOrGreeting('👍'), true);
  assert.equal(isCasualAckOrGreeting('Explain Ind AS 116'), false);

  assert.equal(isNonCaSentinelOrRefusal('[NON_CA_QUERY]'), true);
  assert.equal(
    isNonCaSentinelOrRefusal('I am strictly specialized in CA exam guidance only.'),
    true
  );
  assert.equal(
    isNonCaSentinelOrRefusal('Under Section 44AD of the Income-tax Act, 1961...'),
    false
  );
});

test('resolveTargetWithArgs, evaluatePromoteBotRights, and validateModerationTarget verify target context and rights', () => {
  const res = resolveTargetWithArgs(['30m', '@rohan_ca'], null, sampleMembers);
  assert.equal(res.member?.user_id, 102);
  assert.deepEqual(res.remainingArgs, ['30m']);

  const promoteEmpty = evaluatePromoteBotRights({
    status: 'administrator',
    can_promote_members: true,
    can_manage_chat: false,
    can_delete_messages: false,
    can_restrict_members: false,
    can_invite_users: false,
    can_pin_messages: false,
  });
  assert.equal(promoteEmpty.ok, false);

  const promoteOk = evaluatePromoteBotRights({
    status: 'administrator',
    can_promote_members: true,
    can_delete_messages: true,
  });
  assert.equal(promoteOk.ok, true);
  assert.equal(promoteOk.rights.can_delete_messages, true);

  assert.equal(
    validateModerationTarget({
      action: 'ban',
      actorId: 101,
      botId: 9000001,
      targetId: 101,
      targetName: 'Meera',
      targetStatus: 'creator',
    }).allowed,
    false
  );
  assert.equal(
    validateModerationTarget({
      action: 'promote',
      actorId: 101,
      botId: 9000001,
      targetId: 103,
      targetName: 'Banned User',
      targetStatus: 'kicked',
    }).allowed,
    false
  );
  const demoteLocked = validateModerationTarget({
    action: 'demote',
    actorId: 101,
    botId: 9000001,
    targetId: 202,
    targetName: 'Old Admin',
    targetStatus: 'administrator',
    targetCanBeEdited: false,
  });
  assert.equal(demoteLocked.allowed, false);
  assert.equal(demoteLocked.ownerLocked, true);
});

test('isTelegramAdminLockError and buildMtprotoAdminRights support owner override demotion and promotion', async () => {
  assert.equal(isTelegramAdminLockError('Bad Request: CHAT_ADMIN_REQUIRED'), true);
  assert.equal(isTelegramAdminLockError('403 RIGHT_FORBIDDEN'), true);
  assert.equal(isTelegramAdminLockError('Bad Request: not enough rights'), true);
  assert.equal(isTelegramAdminLockError('Network timeout'), false);

  const demoteFlags = buildMtprotoAdminRights(false);
  assert.equal(Object.values(demoteFlags).every((v) => v === false), true);

  const promoteFlags = buildMtprotoAdminRights(true, {
    can_manage_chat: true,
    can_delete_messages: true,
    can_manage_video_chats: false,
    can_restrict_members: true,
    can_invite_users: false,
    can_pin_messages: true,
  });
  assert.equal(promoteFlags.deleteMessages, true);
  assert.equal(promoteFlags.banUsers, true);
  assert.equal(promoteFlags.pinMessages, true);
  assert.equal(promoteFlags.manageCall, false);
  assert.equal(promoteFlags.addAdmins, false);

  assert.equal(isFreshSessionAdminError('406: FRESH_CHANGE_ADMINS_FORBIDDEN'), true);
  assert.equal(isFreshSessionAdminError('CHAT_ADMIN_REQUIRED'), false);

  const now = Date.parse('2026-11-16T12:00:00Z');
  const activeCooldown = computeSessionCooldownRemaining('2026-11-16T11:30:00Z', now);
  assert.equal(activeCooldown.inCooldown, true);
  assert.equal(activeCooldown.label, '23h 30m');

  const expiredCooldown = computeSessionCooldownRemaining('2026-11-15T11:00:00Z', now);
  assert.equal(expiredCooldown.inCooldown, false);
  assert.equal(expiredCooldown.label, null);

  assert.equal(
    isTransientTimeoutOrNetworkError(new Error('The operation was aborted due to timeout')),
    true
  );
  assert.equal(isTransientTimeoutOrNetworkError(new Error('fetch failed')), true);
  assert.equal(isTransientTimeoutOrNetworkError(new Error('Unauthorized: invalid bot token')), false);

  await assert.rejects(
    withTimeout(new Promise((r) => setTimeout(r, 200)), 15, 'Slow test'),
    /timed out/
  );

  const err503 = parseGeminiErrorDetails(
    new Error(
      '{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}'
    )
  );
  assert.equal(err503.code, 503);
  assert.equal(err503.retryable, true);
  assert.equal(err503.shouldFallbackModel, true);
  assert.equal(err503.friendlyMessage.includes('{'), false);

  const err403 = parseGeminiErrorDetails(
    new Error('{"error":{"code":403,"message":"API_KEY_INVALID","status":"PERMISSION_DENIED"}}')
  );
  assert.equal(err403.code, 403);
  assert.equal(err403.retryable, false);
  assert.equal(err403.friendlyMessage.includes('GEMINI_API_KEY'), true);

  const punctuated = resolveTargetWithArgs(['@Rohan_CA,', '30min'], null, sampleMembers);
  assert.equal(punctuated.member?.user_id, 102);
  assert.equal(punctuated.mentionUsername, 'rohan_ca');
  assert.equal(extractMuteMinutes(punctuated.remainingArgs, punctuated.resolvedFromReply, 102), 30);

  const unseen = resolveTargetWithArgs(['@new_student', '2hrs'], null, sampleMembers, {
    botUsername: 'CA_Rose_Bot',
  });
  assert.equal(unseen.member, null);
  assert.equal(unseen.mentionUsername, 'new_student');
  assert.equal(parseDurationMinutes('2hrs'), 120);
  assert.equal(parseDurationMinutes('1day'), 1440);

  const botMentionFirst = resolveTargetWithArgs(['@CA_Rose_Bot', '@Rohan_CA', '10m'], null, sampleMembers, {
    botUsername: 'CA_Rose_Bot',
  });
  assert.equal(botMentionFirst.member?.user_id, 102);

  assert.ok(
    formatTelegramModErrorHtml('ban', '<b>Rohan</b>', new Error('Bad Request: USER_ADMIN_INVALID')).includes('/demote')
  );
  assert.ok(
    formatTelegramModErrorHtml('delete', null, new Error("Bad Request: message can't be deleted for everyone"), 'del').includes('48 hours')
  );
  assert.ok(
    formatTelegramModErrorHtml('ban', '<b>Rohan</b>', new Error('Bad Request: not enough rights to restrict/unrestrict chat member'), 'tban').includes('/tban')
  );
  assert.ok(
    formatTelegramModErrorHtml('unban', '<b>Rohan</b>', new Error('Bad Request: CHAT_NOT_MODIFIED')).includes('already')
  );

  assert.equal(normalizeWebhookBaseUrl('http://example.com').ok, false);
  assert.equal(normalizeWebhookBaseUrl('https://localhost:3000').ok, false);
  const aisDev = normalizeWebhookBaseUrl('https://ais-dev-123.asia-northeast1.run.app');
  assert.equal(aisDev.ok, false);
  assert.ok(aisDev.error?.includes('ais-dev-'));

  const validHook = normalizeWebhookBaseUrl('https://my-ca-bot.onrender.com/api/telegram/webhook/');
  assert.equal(validHook.ok, true);
  assert.equal(validHook.baseUrl, 'https://my-ca-bot.onrender.com');
  assert.equal(validHook.webhookEndpoint, 'https://my-ca-bot.onrender.com/api/telegram/webhook');

  assert.equal(
    extractPublicOriginFromHeaders({
      'x-forwarded-host': 'ca-rose-bot-123.asia-northeast1.run.app',
      'x-forwarded-proto': 'https',
    }),
    'https://ca-rose-bot-123.asia-northeast1.run.app'
  );
  assert.equal(
    extractPublicOriginFromHeaders({
      host: 'localhost:3000',
      'x-forwarded-proto': 'http',
    }),
    null
  );
  assert.equal(
    extractPublicOriginFromHeaders({
      'x-forwarded-host': 'ais-dev-abc.asia-northeast1.run.app',
      'x-forwarded-proto': 'https',
    }),
    null
  );
});

test('buildTagFiveChunks splits into batches of 5 for real push notifications in visible and hidden modes', () => {
  const members12 = Array.from({ length: 12 }, (_, idx) => ({
    user_id: 7000 + idx,
    username: idx % 2 === 0 ? `ca_user_${idx}` : null,
    full_name: `Student ${idx}`,
    is_active: true,
    is_bot: false,
  }));

  const visible = buildTagFiveChunks(members12, 'Class Starting Now', 'visible');
  assert.equal(visible.totalCount, 12);
  assert.equal(visible.chunkCount, 3);
  assert.equal(visible.chunks[0].count, 5);
  assert.equal(visible.chunks[1].count, 5);
  assert.equal(visible.chunks[2].count, 2);
  assert.ok(visible.chunks[0].htmlText.includes('@ca_user_0'));
  assert.ok(visible.chunks[0].htmlText.includes('tg://user?id=7001'));

  const hidden = buildTagFiveChunks(members12, 'Silent Ping', 'hidden');
  assert.equal(hidden.totalCount, 12);
  assert.equal(hidden.chunkCount, 3);
  assert.ok(hidden.chunks[0].htmlText.includes('tg://user?id=7000'));
  assert.ok(!hidden.chunks[0].htmlText.includes('@ca_user_0'));
});

test('formatTagExportJson and parseTagImportBackup roundtrip members and extract text_mention entities', () => {
  const exported = formatTagExportJson(sampleMembers);
  const parsedJson = parseTagImportBackup(exported);
  assert.equal(parsedJson.length, 2);
  assert.equal(parsedJson[0].userId, 101);
  assert.equal(parsedJson[0].username, 'ca_meera');
  assert.equal(parsedJson[1].userId, 102);

  const entityRestored = parseTagImportBackup('Meera and Aman', [
    {
      type: 'text_mention',
      offset: 0,
      length: 5,
      user: { id: 8881, is_bot: false, first_name: 'Meera', username: 'meera_tax' },
    },
    {
      type: 'text_mention',
      offset: 10,
      length: 4,
      user: { id: 8882, is_bot: false, first_name: 'Aman' },
    },
  ]);
  assert.equal(entityRestored.length, 2);
  assert.equal(entityRestored[0].username, 'meera_tax');
  assert.equal(entityRestored[1].fullName, 'Aman');

  assert.equal(computeAntiSpamTagDelayMs(0, 20), 0);
  assert.equal(computeAntiSpamTagDelayMs(2, 4), 1100);
  assert.equal(computeAntiSpamTagDelayMs(2, 20), 1200);
  assert.equal(computeAntiSpamTagDelayMs(6, 20), 3200);
});

test('selectDiverseFallbackModels spreads attempts across model families and parseGeminiErrorDetails sets clear traceLabel', () => {
  const picked = selectDiverseFallbackModels(
    [
      'gemini-3.5-flash',
      'gemini-3.6-flash',
      'gemini-3.7-flash',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-3-flash-preview',
      'gemini-4-hydrogen',
    ],
    new Set(['gemini-4-hydrogen']),
    5
  );
  assert.equal(picked.includes('gemini-4-hydrogen'), false);
  assert.equal(picked[0], 'gemini-2.5-flash');
  assert.equal(picked[1], 'gemini-2.5-flash-lite');
  assert.ok(picked.includes('gemini-3-flash-preview'));

  const timedOut = parseGeminiErrorDetails(new Error('Gemini (gemini-3.5-flash) timed out after 11s'));
  assert.equal(timedOut.traceLabel, 'timeout');
  assert.equal(timedOut.shouldFallbackModel, true);

  const apiErrWithStatusProp = parseGeminiErrorDetails(Object.assign(new Error('Service temporarily busy'), { status: 503 }));
  assert.equal(apiErrWithStatusProp.code, 503);
  assert.equal(apiErrWithStatusProp.traceLabel, '503');
});

test('studio helpers sanitize free chat models, deduplicate safe grounding URLs, normalize audio MIME, and format durations', () => {
  assert.equal(sanitizeStudioChatModel('gemini-3.1-flash-lite'), 'gemini-3.1-flash-lite');
  assert.equal(sanitizeStudioChatModel('gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(sanitizeStudioChatModel('gemini-4-carbon'), 'gemini-4-hydrogen');
  assert.equal(sanitizeStudioChatModel(undefined), 'gemini-4-hydrogen');

  const sources = extractGroundingSources({
    groundingChunks: [
      { web: { uri: 'https://www.icai.org/post/exam-schedule', title: 'ICAI Exam Dates' } },
      { web: { uri: 'https://www.icai.org/post/exam-schedule', title: 'Duplicate URL' } },
      { web: { uri: 'javascript:alert(1)', title: 'Bad Scheme' } },
      { web: { uri: 'https://cbic.gov.in/circulars', title: '   ' } },
      { web: { uri: 'not-a-valid-url', title: 'Invalid' } },
    ],
  });
  assert.equal(sources.length, 2);
  assert.deepEqual(sources[0], { title: 'ICAI Exam Dates', uri: 'https://www.icai.org/post/exam-schedule' });
  assert.deepEqual(sources[1], { title: 'https://cbic.gov.in/circulars', uri: 'https://cbic.gov.in/circulars' });
  assert.deepEqual(extractGroundingSources(null), []);

  assert.equal(sanitizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(sanitizeAudioMimeType('audio/mp3'), 'audio/mpeg');
  assert.equal(sanitizeAudioMimeType('audio/wav'), 'audio/wav');
  assert.equal(sanitizeAudioMimeType('application/octet-stream'), 'audio/webm');

  assert.equal(formatDurationClock(0), '00:00');
  assert.equal(formatDurationClock(65), '01:05');
  assert.equal(formatDurationClock(-4), '00:00');
});

test('dictionary language detection matches English, Hindi Devanagari, Hinglish, and explicit target overrides', () => {
  assert.equal(detectPreferredReplyLanguage('ephemeral'), 'english');
  assert.equal(detectPreferredReplyLanguage('what is the meaning of indemnity'), 'english');
  assert.equal(detectPreferredReplyLanguage('ephemeral in hindi'), 'hindi');
  assert.equal(detectPreferredReplyLanguage('अभिप्राय का अर्थ'), 'hindi');
  assert.equal(detectPreferredReplyLanguage('estoppel ka matlab kya hai'), 'hinglish');
  assert.equal(detectPreferredReplyLanguage('indemnity meaning hindi mai'), 'hindi');
  assert.equal(detectPreferredReplyLanguage('ephemeral', 'hindi'), 'hindi');

  assert.equal(isDictionaryLookupRequest('indemnity ka matlab batao'), true);
  assert.equal(isDictionaryLookupRequest('what is the meaning of estoppel'), true);
  assert.equal(isDictionaryLookupRequest('hello how are you'), false);

  const builtHi = buildDictionaryLookupPrompt('indemnity in hindi');
  assert.equal(builtHi.detectedLanguage, 'hindi');
  assert.ok(builtHi.prompt.includes('Hindi (Devanagari'));
  assert.ok(builtHi.prompt.includes('CA Foundation, CA Intermediate, or CA Final'));

  const builtEn = buildDictionaryLookupPrompt('ephemeral');
  assert.equal(builtEn.detectedLanguage, 'english');
  assert.ok(builtEn.prompt.includes('English'));
});

test('ICAI checker helpers normalize image/PDF MIME, extract Telegram media in order, and build strict ICAI prompts', () => {
  assert.equal(normalizeDocumentOrImageMime('application/pdf', 'paper.pdf'), 'application/pdf');
  assert.equal(normalizeDocumentOrImageMime('application/octet-stream', 'MTP_Nov26.PDF'), 'application/pdf');
  assert.equal(normalizeDocumentOrImageMime('image/jpg', 'ans.jpg'), 'image/jpeg');
  assert.equal(normalizeDocumentOrImageMime('image/png', 'sheet.png'), 'image/png');
  assert.equal(normalizeDocumentOrImageMime('application/zip', 'archive.zip'), null);

  assert.equal(inferDocumentAnalysisMode('please check my answer sheet for mistakes'), 'strict_check');
  assert.equal(inferDocumentAnalysisMode('iska answer solve krke batao'), 'solve_read');
  assert.equal(inferDocumentAnalysisMode('ye doubt hai isme step 2 kyu aaya'), 'solve_read');
  assert.equal(inferDocumentAnalysisMode('ye question check krke solve krdo'), 'solve_read');
  assert.equal(inferDocumentAnalysisMode('evaluate Q3 strict marks'), 'strict_check');
  assert.equal(inferDocumentAnalysisMode('', 'strict_check'), 'strict_check');

  assert.equal(inferCaExamLevel('CA Final FR Ind AS 115 question'), 'final');
  assert.equal(inferCaExamLevel('CA Intermediate Corporate Law Sec 124'), 'intermediate');
  assert.equal(inferCaExamLevel('CA Foundation Business Laws'), 'foundation');
  assert.equal(inferCaExamLevel('Random question'), 'auto');

  const extracted = extractTelegramMediaCandidates(
    {
      photo: [
        { file_id: 'small_1', file_size: 1200 },
        { file_id: 'large_ans_1', file_size: 55000 },
      ],
    },
    {
      document: {
        file_id: 'qp_pdf_1',
        file_name: 'CA_Inter_Law_QP.pdf',
        mime_type: 'application/pdf',
        file_size: 210000,
      },
    }
  );
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].source, 'reply');
  assert.equal(extracted[0].fileId, 'qp_pdf_1');
  assert.equal(extracted[0].mimeType, 'application/pdf');
  assert.equal(extracted[1].source, 'message');
  assert.equal(extracted[1].fileId, 'large_ans_1');
  assert.equal(extracted[1].mimeType, 'image/jpeg');

  const strictBuilt = buildIcaiCheckerPrompt({
    userPrompt: 'CA Inter Law answer check kro aur sari galti batao',
    attachmentLabels: ['ans1.jpg'],
  });
  assert.equal(strictBuilt.mode, 'strict_check');
  assert.equal(strictBuilt.caLevel, 'intermediate');
  assert.equal(strictBuilt.detectedLanguage, 'hinglish');
  assert.ok(strictBuilt.prompt.includes('STRICT ICAI EXAMINER CHECKING'));
  assert.ok(strictBuilt.prompt.includes('⚡ Minor & Micro Slips'));
  assert.ok(strictBuilt.prompt.includes('CA INTERMEDIATE'));

  const doubtBuilt = buildIcaiCheckerPrompt({
    userPrompt: 'ye doubt hai isko samjhao working note ke saath',
    attachmentLabels: ['doubt_question.pdf'],
  });
  assert.equal(doubtBuilt.mode, 'solve_read');
  assert.equal(doubtBuilt.detectedLanguage, 'hinglish');
  assert.ok(doubtBuilt.prompt.includes('RESOLVE THE EXACT DOUBT ASKED ALONGSIDE THE IMAGE/PDF'));
  assert.ok(doubtBuilt.prompt.includes('CRITICAL — Student\'s Message / Caption / Doubt Sent Alongside the Image/File'));

  const bareSolve = buildIcaiCheckerPrompt({
    mode: 'solve_read',
    attachmentLabels: ['full_question.jpg'],
  });
  assert.ok(bareSolve.prompt.includes('READ ATTACHMENT & SOLVE STUDENT DOUBT'));

  const embeddedEnd = extractImageDoubtCommand('Sir isme step 3 me 18% kyu laga? /doubt');
  assert.equal(embeddedEnd?.command, 'doubt');
  assert.equal(embeddedEnd?.cleanedPrompt, 'Sir isme step 3 me 18% kyu laga?');

  const embeddedBotMid = extractImageDoubtCommand('Please check Q4(a)\n/doubt@ca_icai_bot sirf working note batao');
  assert.equal(embeddedBotMid?.command, 'doubt');
  assert.equal(embeddedBotMid?.cleanedPrompt, 'Please check Q4(a) sirf working note batao');

  assert.equal(extractImageDoubtCommand('Bhai /ban krna isko'), null);

  const combinedDoubt = assembleDocumentDoubtPrompt({
    replyText: 'Bhai yeh CA Inter GST Q4 hai',
    adjacentTexts: ['Isme ITC block kyu hua sec 17(5)?', 'Bhai yeh CA Inter GST Q4 hai'],
    commandArgs: 'Step 2 specifically explain karo',
  });
  assert.ok(combinedDoubt.includes('Image/File Caption / Referenced Message: Bhai yeh CA Inter GST Q4 hai'));
  assert.ok(combinedDoubt.includes("Student's Accompanying Message Sent With Image: Isme ITC block kyu hua sec 17(5)?"));
  assert.ok(combinedDoubt.includes('Student Doubt / Specific Question: Step 2 specifically explain karo'));
});

test('CA Finance Act amendment context, amendment query detection, and config fallback work accurately', () => {
  const ctxDec = buildCurrentCaAmendmentContext(new Date('2026-12-09T10:00:00Z'));
  assert.ok(ctxDec.includes('2026-12-09 IST'));
  assert.ok(ctxDec.includes('FY): 2026-27'));
  assert.ok(ctxDec.includes('AY): 2027-28'));
  assert.ok(ctxDec.includes('FINANCE ACT & AMENDMENT ACCURACY RULE'));

  const ctxFeb = buildCurrentCaAmendmentContext(new Date('2027-02-15T10:00:00Z'));
  assert.ok(ctxFeb.includes('FY): 2026-27'));
  assert.ok(ctxFeb.includes('AY): 2027-28'));

  assert.equal(isAmendmentSensitiveCaQuery('CA Inter Direct Tax Sec 87A rebate Finance Act'), true);
  assert.equal(isAmendmentSensitiveCaQuery('CA Final GST ITC block 17(5) latest amendment'), true);
  assert.equal(isAmendmentSensitiveCaQuery('ephemeral word meaning'), false);

  const checkerWithAmendment = buildIcaiCheckerPrompt({
    userPrompt: 'Check this CA Final Direct Tax Sec 115BAC computation',
    attachmentLabels: ['tax_sheet.png'],
  });
  assert.ok(checkerWithAmendment.prompt.includes('LIVE STATUTORY & ICAI AMENDMENT CONTEXT'));
  assert.ok(checkerWithAmendment.prompt.includes('Applicable AY & 🏆 Score Verdict'));

  const groundingErr400 = parseGeminiErrorDetails(
    new Error('{"error":{"code":400,"message":"GOOGLE_SEARCH tool not supported with this configuration","status":"INVALID_ARGUMENT"}}')
  );
  assert.equal(groundingErr400.code, 400);
  assert.equal(groundingErr400.shouldFallbackModel, true);
});

test('formatMarkdownToTelegramHtml and buildTelegramHtmlChunks style headings, badges, boxes, tables, and blockquotes safely', () => {
  const sampleMd = [
    '### 🎯 Direct Doubt Resolution',
    'Applied **`Sec 115BAC`** with *Mohori Bibee* check (`a < b & c > d`).',
    '',
    '```text',
    'Cash A/c  Dr.  50,000',
    '   To Loan    50,000',
    '```',
    '',
    '| Head | Amount |',
    '| --- | --- |',
    '| PGBP | 10,00,000 |',
    '',
    '- Step 1 check limit',
    '> 💡 **Exam Tip:** Always write Narration!',
  ].join('\n');

  const html = formatMarkdownToTelegramHtml(sampleMd);
  assert.ok(html.includes('<b><u>🎯 Direct Doubt Resolution</u></b>'));
  assert.ok(html.includes('<code>Sec 115BAC</code>'));
  assert.ok(html.includes('<i>Mohori Bibee</i>'));
  assert.ok(html.includes('<code>a &lt; b &amp; c &gt; d</code>'));
  assert.ok(html.includes('<pre>Cash A/c  Dr.  50,000'));
  assert.ok(html.includes('<pre>Head'));
  assert.ok(html.includes('• Step 1 check limit'));
  assert.ok(html.includes('<blockquote>💡 <b>Exam Tip:</b> Always write Narration!</blockquote>'));

  const longSection = Array.from({ length: 120 }, (_, i) => `### 📌 Point ${i + 1}\n**Rule ${i + 1}:** Apply \`Sec ${10 + i}\` carefully.`).join('\n\n');
  const chunks = buildTelegramHtmlChunks(longSection, 1200);
  assert.ok(chunks.length >= 3);
  for (const ch of chunks) {
    assert.ok(ch.length <= 1200);
    const openB = (ch.match(/<b>/g) || []).length;
    const closeB = (ch.match(/<\/b>/g) || []).length;
    assert.equal(openB, closeB);
  }
});

test('search grounding bypass detection and cooldown handle 429 quota without blocking direct model calls', () => {
  clearSearchGroundingCooldown();
  assert.equal(isSearchGroundingOnCooldown(1000), false);
  markSearchGroundingCooldown(60_000, 1000);
  assert.equal(isSearchGroundingOnCooldown(30_000), true);
  assert.equal(isSearchGroundingOnCooldown(62_000), false);
  clearSearchGroundingCooldown();

  const quota429 = parseGeminiErrorDetails(
    new Error('{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED"}}')
  );
  assert.equal(isSearchGroundingBypassableError(quota429), true);

  const key403 = parseGeminiErrorDetails(
    new Error('{"error":{"code":403,"message":"API_KEY_INVALID","status":"PERMISSION_DENIED"}}')
  );
  assert.equal(isSearchGroundingBypassableError(key403), false);

  const emptyResp = parseGeminiErrorDetails(
    new Error('Model returned an empty response (MALFORMED_FUNCTION_CALL).')
  );
  assert.equal(emptyResp.retryable, true);
  assert.equal(emptyResp.shouldFallbackModel, true);
  assert.equal(emptyResp.traceLabel, 'empty');
});

test('t.me username link parsing and unresolved target help work for /ban and moderation commands', () => {
  const fromLink = resolveTargetWithArgs(['https://t.me/Rohan_CA', 'spam'], null, sampleMembers);
  assert.equal(fromLink.mentionUsername, 'rohan_ca');
  assert.equal(fromLink.member?.user_id, 102);
  assert.deepEqual(fromLink.remainingArgs, ['spam']);

  const fromShortLink = resolveTargetWithArgs(['t.me/ravikohli1'], null, sampleMembers);
  assert.equal(fromShortLink.mentionUsername, 'ravikohli1');
  assert.equal(fromShortLink.member, null);

  const withoutSession = formatUnresolvedTargetError({
    username: '@ravikohli1',
    mtprotoConfigured: false,
  });
  assert.ok(withoutSession.includes('@ravikohli1'));
  assert.ok(withoutSession.includes('TELEGRAM_SESSION'));
  assert.ok(withoutSession.includes('numeric User ID'));

  const withSession = formatUnresolvedTargetError({
    username: 'ravikohli1',
    mtprotoConfigured: true,
    mtprotoError: 'No user has "ravikohli1" as username',
  });
  assert.ok(withSession.includes('Could not find @ravikohli1 on Telegram'));
  assert.ok(withSession.includes('No user has "ravikohli1" as username'));
});



