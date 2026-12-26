import crypto from 'node:crypto';
import {
  CA_ONE_TIME_NOTICE,
  SYSTEM_TG_ACCOUNT_IDS,
  assembleDocumentDoubtPrompt,
  buildPurgeContinueUrl,
  buildTagAllChunks,
  buildTagFiveChunks,
  buildTelegramHtmlChunks,
  chunkTelegramText,
  classifyTelegramDeleteError,
  computeAntiSpamTagDelayMs,
  computeNextPurgeConcurrency,
  escapeHtml,
  evaluateBotAdminPermissions,
  evaluatePromoteBotRights,
  extractImageDoubtCommand,
  extractMuteMinutes,
  extractTelegramMediaCandidates,
  formatBotGroupAddedGreeting,
  formatNotifyAllHtml,
  formatPurge48hLimitSummaryHtml,
  formatTagAllCoverageNoteHtml,
  formatTagExportJson,
  formatTelegramModErrorHtml,
  formatUnresolvedTargetError,
  isBotMentionedOrReplied,
  isCasualAckOrGreeting,
  isDictionaryLookupRequest,
  isNonCaSentinelOrRefusal,
  isSingleBareWord,
  isTransientTimeoutOrNetworkError,
  iteratePurgeBatchesDescending,
  normalizeWebhookBaseUrl,
  parseCommand,
  parseTagImportBackup,
  renderWelcomeMessage,
  resolvePurgeRequest,
  resolveTargetWithArgs,
  stripBotMention,
  validateModerationTarget,
  withTimeout,
  type BotPermissionKey,
  type ModerationAction,
  type PurgeRequestPlan,
} from '../lib/botLogic.ts';
import type { GroupMember, MemberRole, StudioAttachmentInput, TelegramBridgeStatus } from '../types.ts';
import { botDb } from './db.ts';
import {
  wsGetDailySession,
  wsGetGame,
  wsGetGamesByChat,
  wsMarkTelegramUpdateProcessed,
  wsSetAllowedLengths,
} from '../db/wordseekRepo.ts';
import {
  getMtprotoConfigStatus,
  isMtprotoConfigured,
  purgeHistoryMtproto,
  resolveUsernameMtproto,
  syncGroupParticipantsMtproto,
} from './mtprotoSync.ts';
import { analyzeDocumentOrImage, askGeminiCA, fetchWeatherForCity, lookupDictionaryWord } from './services.ts';
import {
  WORDSEEK_DAILY_MAX_GUESSES,
  WORDSEEK_END_VOTES_REQUIRED,
  WORDSEEK_MAX_GUESSES,
  buildWordSeekColoredKeyboard,
  buildWordSeekLeaderboardKeyboard,
  buildWordSeekRichHtml,
  buildWordSeekTelegramBoardHtml,
  canUserEndWordSeekImmediately,
  evaluateWordSeekGuess,
  formatWordSeekEmojiRow,
  formatWordSeekHelpHtml,
  formatWordSeekLeaderboardHtml,
  formatWordSeekLetterHint,
  formatWordSeekUserScoreHtml,
  getWordSeekGameDateString,
  isValidWordSeekLength,
  isWordSeekGuessText,
  isWordSeekMessageEligibleForGuess,
  parseWordSeekLeaderboardArgs,
  resolveWordSeekTopicId,
  type WordSeekLength,
  type WordSeekScope,
  type WordSeekTimeRange,
} from '../lib/wordseekLogic.ts';
import {
  castWordSeekEndVote,
  endWordSeekGame,
  getWordSeekLeaderboard,
  getWordSeekUserScore,
  pauseWordSeekDaily,
  startOrResumeWordSeekDaily,
  startWordSeekGame,
  submitWordSeekDailyGuess,
  submitWordSeekGuess,
} from './wordseekService.ts';

interface TgUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
  can_join_groups?: boolean;
  can_read_all_group_messages?: boolean;
}

interface TgChatPermissions {
  can_send_messages?: boolean;
  can_send_audios?: boolean;
  can_send_documents?: boolean;
  can_send_photos?: boolean;
  can_send_videos?: boolean;
  can_send_video_notes?: boolean;
  can_send_voice_notes?: boolean;
  can_send_polls?: boolean;
  can_send_other_messages?: boolean;
  can_add_web_page_previews?: boolean;
}

interface TgChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  permissions?: TgChatPermissions;
}

interface TgChatMember {
  status: 'creator' | 'administrator' | 'member' | 'restricted' | 'left' | 'kicked';
  user: TgUser;
  can_be_edited?: boolean;
  can_manage_chat?: boolean;
  can_delete_messages?: boolean;
  can_manage_video_chats?: boolean;
  can_restrict_members?: boolean;
  can_promote_members?: boolean;
  can_change_info?: boolean;
  can_invite_users?: boolean;
  can_pin_messages?: boolean;
  can_manage_topics?: boolean;
}

interface TgMessageEntity {
  type: string;
  offset: number;
  length: number;
  user?: TgUser;
}

interface TgVoiceOrAudio {
  file_id: string;
  mime_type?: string;
  file_size?: number;
}

interface TgPhotoSize {
  file_id: string;
  file_unique_id?: string;
  width: number;
  height: number;
  file_size?: number;
}

interface TgDocument {
  file_id: string;
  file_unique_id?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

interface TgMessage {
  message_id: number;
  message_thread_id?: number;
  is_topic_message?: boolean;
  date?: number;
  media_group_id?: string;
  from?: TgUser;
  sender_chat?: TgChat;
  chat: TgChat;
  text?: string;
  caption?: string;
  entities?: TgMessageEntity[];
  caption_entities?: TgMessageEntity[];
  voice?: TgVoiceOrAudio;
  audio?: TgVoiceOrAudio;
  photo?: TgPhotoSize[];
  document?: TgDocument;
  reply_to_message?: TgMessage;
  forum_topic_created?: unknown;
  forward_from?: TgUser;
  forward_date?: number;
  forward_origin?: { type?: string; sender_user?: TgUser };
  pinned_message?: TgMessage;
  poll?: { id: string };
  new_chat_members?: TgUser[];
  left_chat_member?: TgUser;
}

interface TgChatMemberUpdated {
  chat: TgChat;
  from?: TgUser;
  old_chat_member?: TgChatMember;
  new_chat_member: TgChatMember & { is_member?: boolean };
}

interface TgMessageReactionUpdated {
  chat: TgChat;
  user?: TgUser;
}

interface TgCallbackQuery {
  id: string;
  from: TgUser;
  message?: TgMessage;
  data?: string;
}

interface TgPollAnswer {
  poll_id: string;
  voter_chat?: TgChat;
  user?: TgUser;
  option_ids: number[];
}

interface TgChatJoinRequest {
  chat: TgChat;
  from: TgUser;
}

interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  edited_message?: TgMessage;
  chat_member?: TgChatMemberUpdated;
  my_chat_member?: TgChatMemberUpdated;
  message_reaction?: TgMessageReactionUpdated;
  callback_query?: TgCallbackQuery;
  poll_answer?: TgPollAnswer;
  chat_join_request?: TgChatJoinRequest;
}

function mapTgStatusToRole(status: TgChatMember['status']): MemberRole {
  if (status === 'creator') return 'owner';
  if (status === 'administrator') return 'administrator';
  return 'member';
}

function formatFullName(user: TgUser): string {
  return [user.first_name, user.last_name].filter(Boolean).join(' ') || 'User';
}

function mentionHtml(userId: number, name: string): string {
  return `<a href="tg://user?id=${userId}">${escapeHtml(name || 'User')}</a>`;
}

export interface PurgeContinuationPayload {
  runId: string;
  chatId: number;
  threadId?: number;
  startId: number;
  currentEndId: number;
  totalIds: number;
  statusMsgId: number | null;
  silent: boolean;
  isAll: boolean;
  scannedSoFar: number;
  skippedTooOld: number;
  mtprotoDeleted: number;
  useMtprotoDirect?: boolean;
  hop: number;
}

export class TelegramBridge {
  private token: string;
  private running = false;
  private mode: 'polling' | 'webhook' | 'stopped' = 'stopped';
  private webhookUrl: string | null = null;
  private offset = 0;
  private botId = 0;
  private botUsername = '';
  private botFirstName = '';
  private canReadAllGroupMessages: boolean | null = null;
  private updatesProcessed = 0;
  private lastEvent: string | null = null;
  private lastError: string | null = null;
  private publicAccessWarning: string | null = null;
  private observedPublicOrigin: string | null = null;
  private recentProbedOrigins = new Map<string, number>();
  private processedUpdateIds = new Set<number>();
  private recentWelcomeKeys = new Map<string, number>();
  private pollGeneration = 0;
  private lastPollBeatAt = 0;
  private consecutivePollErrors = 0;
  private startingPromise: Promise<void> | null = null;
  private identityPromise: Promise<void> | null = null;
  private botCommandsSynced = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private chatQueues = new Map<number, Promise<void>>();
  private cancelledTagChats = new Set<number>();
  private activeTagChats = new Set<number>();
  private cancelledPurgeChats = new Set<number>();
  private activePurgeRuns = new Map<number, { runId: string; lastTickAt: number }>();
  private lastDeleteFloodAt = 0;
  private mtprotoSyncState = new Map<number, { syncedAt: number; count: number; diagnostic: string | null }>();
  private adminSyncAtByChat = new Map<number, number>();
  private pollChatMap = new Map<string, number>();
  private recentChatMessages = new Map<number, TgMessage[]>();

  constructor(token: string) {
    this.token = token.trim();
  }

  public getWebhookSecret(): string {
    const explicit = process.env.TELEGRAM_WEBHOOK_SECRET?.trim().replace(/[^A-Za-z0-9_-]/g, '');
    if (explicit && explicit.length >= 8) {
      return explicit.slice(0, 128);
    }
    return crypto
      .createHmac('sha256', this.token || 'ca-rose-bot')
      .update('telegram-webhook-secret')
      .digest('hex')
      .slice(0, 32);
  }

  public verifyWebhookSecret(headerVal?: string | null): boolean {
    if (!this.token) return false;
    const expected = this.getWebhookSecret();
    return Boolean(headerVal && headerVal === expected);
  }

  private shouldSendWelcomeOnce(chatId: number, userId: number): boolean {
    const now = Date.now();
    for (const [k, ts] of this.recentWelcomeKeys.entries()) {
      if (now - ts > 15000) {
        this.recentWelcomeKeys.delete(k);
      }
    }
    const key = `${chatId}:${userId}`;
    if (this.recentWelcomeKeys.has(key)) {
      return false;
    }
    this.recentWelcomeKeys.set(key, now);
    return true;
  }

  public getStatus(): TelegramBridgeStatus {
    const mt = getMtprotoConfigStatus();
    return {
      configured: Boolean(this.token),
      mtprotoConfigured: mt.configured,
      mtprotoDetails: {
        hasApiId: mt.hasApiId,
        hasApiHash: mt.hasApiHash,
        hasSession: mt.hasSession,
      },
      running: this.running,
      mode: this.running ? this.mode : 'stopped',
      webhookUrl: this.webhookUrl,
      botId: this.botId > 0 ? this.botId : null,
      botUsername: this.botUsername || 'CA_Rose_Bot',
      botFirstName: this.botFirstName || 'CA Rose Guider',
      canReadAllGroupMessages: this.canReadAllGroupMessages,
      updatesProcessed: this.updatesProcessed,
      lastEvent: this.lastEvent,
      lastError: this.lastError,
      publicAccessWarning: this.publicAccessWarning,
    };
  }

  public observeRequestOrigin(origin: string | null): void {
    if (!origin || !this.token) return;
    this.observedPublicOrigin = origin;
    if (this.mode === 'webhook' && this.running && this.webhookUrl?.startsWith(origin)) {
      this.publicAccessWarning = null;
      return;
    }
    const lastAttempt = this.recentProbedOrigins.get(origin) ?? 0;
    if (Date.now() - lastAttempt < 120000) {
      return;
    }
    this.recentProbedOrigins.set(origin, Date.now());
    void this.tryAutoWebhookIfPublic(origin);
  }

  private async probePublicBaseUrl(rawBaseUrl: string): Promise<{
    reachable: boolean;
    baseUrl?: string;
    webhookEndpoint?: string;
    authBlockedStatus?: number;
  }> {
    const check = normalizeWebhookBaseUrl(rawBaseUrl);
    if (!check.ok || !check.baseUrl || !check.webhookEndpoint) {
      return { reachable: false };
    }
    try {
      const resp = await fetch(`${check.baseUrl}/api/telegram/webhook/probe`, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(12000),
      });
      if (resp.status === 301 || resp.status === 302 || resp.status === 307 || resp.status === 401 || resp.status === 403) {
        return { reachable: false, baseUrl: check.baseUrl, authBlockedStatus: resp.status };
      }
      if (resp.status !== 200) {
        return { reachable: false, baseUrl: check.baseUrl };
      }
      const json = (await resp.json().catch(() => null)) as { ok?: boolean } | null;
      if (!json?.ok) {
        return { reachable: false, baseUrl: check.baseUrl };
      }
      return {
        reachable: true,
        baseUrl: check.baseUrl,
        webhookEndpoint: check.webhookEndpoint,
      };
    } catch {
      return { reachable: false, baseUrl: check.baseUrl };
    }
  }

  public async tryAutoWebhookIfPublic(rawBaseUrl?: string): Promise<boolean> {
    if (!this.token || !rawBaseUrl) return false;
    const trimmed = rawBaseUrl.trim();
    if (!trimmed || trimmed === 'MY_APP_URL') return false;
    const probe = await this.probePublicBaseUrl(trimmed);
    if (probe.authBlockedStatus) {
      this.publicAccessWarning =
        `Hosted URL (${probe.baseUrl}) is login-protected (HTTP ${probe.authBlockedStatus}), so Cloud Run sleeps when the page is closed. ` +
        `Publish with public unauthenticated access enabled so 24/7 Webhook stays active permanently.`;
      return false;
    }
    if (!probe.reachable || !probe.baseUrl || !probe.webhookEndpoint) {
      return false;
    }
    this.publicAccessWarning = null;
    if (this.mode === 'webhook' && this.webhookUrl === probe.webhookEndpoint && this.running) {
      return true;
    }
    try {
      await this.enableWebhook(probe.baseUrl);
      return true;
    } catch {
      return false;
    }
  }

  public async reconnect(): Promise<TelegramBridgeStatus> {
    if (!this.token) {
      throw new Error('TELEGRAM_BOT_TOKEN is not configured.');
    }
    this.running = false;
    this.pollGeneration += 1;
    this.botId = 0;
    this.botCommandsSynced = false;
    this.recentProbedOrigins.clear();
    await this.start(0);
    if (this.mode !== 'webhook') {
      const candidates = [
        this.observedPublicOrigin,
        process.env.APP_URL,
        process.env.RENDER_EXTERNAL_URL,
      ].filter((v): v is string => Boolean(v && v.trim()));
      for (const candidate of candidates) {
        if (await this.tryAutoWebhookIfPublic(candidate)) {
          break;
        }
      }
    }
    return this.getStatus();
  }

  private async tgCall<T>(method: string, body?: Record<string, unknown>, retryCount = 0): Promise<T> {
    const timeoutMs = method === 'getUpdates' ? 22000 : 15000;
    try {
      const resp = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = (await resp.json()) as {
        ok: boolean;
        result: T;
        description?: string;
        parameters?: { retry_after?: number };
      };
      if (!data.ok) {
        const retryAfter = data.parameters?.retry_after;
        if (
          retryAfter &&
          retryCount < 8 &&
          (method === 'sendMessage' ||
            method === 'editMessageText' ||
            method === 'deleteMessages' ||
            method === 'deleteMessage')
        ) {
          if (method === 'deleteMessages' || method === 'deleteMessage') {
            this.lastDeleteFloodAt = Date.now();
          }
          const maxWait = method === 'deleteMessages' || method === 'deleteMessage' ? 20 : 65;
          const waitSec = Math.min(Math.max(retryAfter + 1, 1), maxWait);
          await new Promise((r) => setTimeout(r, waitSec * 1000));
          return this.tgCall<T>(method, body, retryCount + 1);
        }
        throw new Error(data.description || `Telegram API error on ${method}`);
      }
      return data.result;
    } catch (err) {
      if (method !== 'getUpdates' && retryCount < 3 && isTransientTimeoutOrNetworkError(err)) {
        await new Promise((r) => setTimeout(r, 400 * (retryCount + 1)));
        return this.tgCall<T>(method, body, retryCount + 1);
      }
      throw err;
    }
  }

  private async ensureBotIdentity(): Promise<void> {
    if (this.botId > 0) return;
    if (this.identityPromise) return this.identityPromise;
    this.identityPromise = (async () => {
      const me = await this.tgCall<TgUser>('getMe');
      this.botId = me.id;
      this.botUsername = me.username || 'CA_Rose_Bot';
      this.botFirstName = me.first_name || 'CA Rose Guider';
      this.canReadAllGroupMessages =
        typeof me.can_read_all_group_messages === 'boolean'
          ? me.can_read_all_group_messages
          : null;
      void this.syncBotCommands();
    })().finally(() => {
      this.identityPromise = null;
    });
    return this.identityPromise;
  }

  public async syncBotCommands(force = false): Promise<void> {
    if (!this.token) return;
    if (this.botCommandsSynced && !force) return;
    const commands = [
      { command: 'new', description: 'Start WordSeek word game (3–13 letters)' },
      { command: 'new3', description: 'Start 3-letter WordSeek game' },
      { command: 'new4', description: 'Start 4-letter WordSeek game' },
      { command: 'new5', description: 'Start 5-letter WordSeek game' },
      { command: 'new6', description: 'Start 6-letter WordSeek game' },
      { command: 'new7', description: 'Start 7-letter WordSeek game' },
      { command: 'new8', description: 'Start 8-letter WordSeek game' },
      { command: 'new9', description: 'Start 9-letter WordSeek game' },
      { command: 'new10', description: 'Start 10-letter WordSeek game' },
      { command: 'new11', description: 'Start 11-letter WordSeek game' },
      { command: 'new12', description: 'Start 12-letter WordSeek game' },
      { command: 'new13', description: 'Start 13-letter WordSeek game' },
      { command: 'end', description: 'End active WordSeek game (Admin/3-vote)' },
      { command: 'daily', description: 'Play Daily 6-try WordSeek challenge (DM)' },
      { command: 'pausedaily', description: 'Pause Daily WordSeek game' },
      { command: 'leaderboard', description: 'WordSeek group/global leaderboard' },
      { command: 'score', description: 'Check WordSeek score & daily streak' },
      { command: 'myscore', description: 'Check your own WordSeek score' },
      { command: 'allowonlylen', description: 'Restrict WordSeek word lengths (Admin)' },
      { command: 'wordseek', description: 'WordSeek rules & help' },
      { command: 'doubt', description: 'Solve CA doubt (text or image)' },
      { command: 'solve', description: 'Solve CA question paper / image' },
      { command: 'check', description: 'Evaluate CA answer sheet (ICAI style)' },
      { command: 'dict', description: 'Word meaning (EN / HI / Hinglish)' },
      { command: 'mean', description: 'Quick word meaning lookup' },
      { command: 'meaning', description: 'Word meaning (EN / HI / Hinglish)' },
      { command: 'define', description: 'Define a word or phrase' },
      { command: 'weather', description: 'Check city weather' },
      { command: 'tagall', description: 'Tag all members in group' },
      { command: 'tag5', description: 'Tag members in batches of 5' },
      { command: 'stoptag', description: 'Stop ongoing tag job' },
      { command: 'ban', description: 'Ban a member (Admin)' },
      { command: 'tban', description: 'Temporarily ban a member (Admin)' },
      { command: 'unban', description: 'Unban a member (Admin)' },
      { command: 'kick', description: 'Kick a member (Admin)' },
      { command: 'mute', description: 'Mute a member (Admin)' },
      { command: 'tmute', description: 'Temporarily mute a member (Admin)' },
      { command: 'unmute', description: 'Unmute a member (Admin)' },
      { command: 'warn', description: 'Warn a member (Admin)' },
      { command: 'warns', description: 'Check member warnings' },
      { command: 'purge', description: 'Delete messages in bulk (Admin)' },
      { command: 'promote', description: 'Promote member to admin' },
      { command: 'demote', description: 'Demote an admin' },
      { command: 'pin', description: 'Pin replied message (Admin)' },
      { command: 'unpin', description: 'Unpin message (Admin)' },
      { command: 'adminlist', description: 'Show group admins' },
      { command: 'info', description: 'Show member info' },
      { command: 'rules', description: 'Show group rules' },
      { command: 'welcome', description: 'Show welcome message' },
      { command: 'help', description: 'Show all bot commands' },
    ];
    const scopes: Array<Record<string, unknown>> = [
      { type: 'default' },
      { type: 'all_group_chats' },
      { type: 'all_private_chats' },
    ];
    let anyOk = false;
    for (const scope of scopes) {
      try {
        await this.tgCall('setMyCommands', { commands, scope });
        anyOk = true;
      } catch (err) {
        console.warn(`[TelegramBridge] setMyCommands (${String(scope.type)}) warning:`, err instanceof Error ? err.message : err);
      }
    }
    if (anyOk) {
      this.botCommandsSynced = true;
      console.log(`[TelegramBridge] Synced ${commands.length} slash commands across default, groups, and DMs.`);
    }
  }

  private async sendWordSeekBoardRich(params: {
    chatId: number;
    replyToMessageId: number;
    guesses: string[];
    solution: string;
    wordLength: WordSeekLength;
    maxGuesses: number;
    modeLabel?: string;
    footerHtml?: string;
    fallbackHtml: string;
    threadId?: number;
  }): Promise<void> {
    const modeLabel = params.modeLabel ?? `${params.wordLength}-letter mode`;
    const replyParams = {
      message_id: params.replyToMessageId,
      allow_sending_without_reply: true,
    };

    // 1. Primary: Exact WordSeek format — Telegram sendRichMessage with colored inline <tg-button> pills inside a TEXT message!
    const richHtml = buildWordSeekRichHtml({
      guesses: params.guesses,
      solution: params.solution,
      wordLength: params.wordLength,
      maxGuesses: params.maxGuesses,
      modeLabel,
      footerHtml: params.footerHtml,
    });
    try {
      await this.tgCall('sendRichMessage', {
        chat_id: params.chatId,
        rich_message: { html: richHtml },
        reply_parameters: replyParams,
        ...(params.threadId ? { message_thread_id: params.threadId } : {}),
      });
      return;
    } catch (richErr) {
      console.warn(
        '[TelegramBridge] WordSeek sendRichMessage fallback to inline_keyboard:',
        richErr instanceof Error ? richErr.message : richErr
      );
    }

    // 2. Fallback 1: Text message with colored inline_keyboard buttons (still NO photo!)
    const headerText =
      `<b>${escapeHtml(modeLabel)}</b> · <i>${params.guesses.length}/${params.maxGuesses} guesses</i>` +
      (params.footerHtml ? `\n${params.footerHtml}` : '');
    try {
      await this.tgCall('sendMessage', {
        chat_id: params.chatId,
        text: headerText,
        parse_mode: 'HTML',
        reply_parameters: replyParams,
        reply_markup: buildWordSeekColoredKeyboard({
          guesses: params.guesses,
          solution: params.solution,
          includeStyles: true,
        }),
        ...(params.threadId ? { message_thread_id: params.threadId } : {}),
      });
      return;
    } catch (kbErr) {
      console.warn(
        '[TelegramBridge] WordSeek styled inline_keyboard fallback to plain HTML:',
        kbErr instanceof Error ? kbErr.message : kbErr
      );
    }

    // 3. Fallback 2: Plain HTML emoji text board
    await this.reply(params.chatId, params.replyToMessageId, params.fallbackHtml, true, params.threadId);
  }

  private ensureWatchdog(): void {
    if (this.watchdogTimer) {
      return;
    }
    this.watchdogTimer = setInterval(() => {
      if (!this.token || this.mode === 'webhook') {
        return;
      }
      if (!this.running) {
        if (!this.startingPromise) {
          console.warn('[TelegramBridge] Watchdog detected stopped bridge; attempting recovery start...');
          void this.start();
        }
        return;
      }
      if (this.lastPollBeatAt > 0 && Date.now() - this.lastPollBeatAt > 45000) {
        console.warn('[TelegramBridge] Poll loop heartbeat stale (>45s); cycling fresh poll loop...');
        this.pollGeneration += 1;
        this.lastPollBeatAt = Date.now();
        void this.pollLoop(this.pollGeneration);
      }
    }, 30000);
    this.watchdogTimer.unref();
  }

  private enqueueChatTask(chatId: number, task: () => Promise<void>): Promise<void> {
    const prev = this.chatQueues.get(chatId) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(task)
      .catch((err) => {
        console.error('[TelegramBridge] Queued handler error:', err);
      })
      .finally(() => {
        if (this.chatQueues.get(chatId) === next) {
          this.chatQueues.delete(chatId);
        }
      });
    this.chatQueues.set(chatId, next);
    return next;
  }

  public async enableWebhook(rawBaseUrl: string): Promise<TelegramBridgeStatus> {
    if (!this.token) {
      throw new Error('TELEGRAM_BOT_TOKEN is not configured.');
    }
    const check = normalizeWebhookBaseUrl(rawBaseUrl);
    if (!check.ok || !check.baseUrl || !check.webhookEndpoint) {
      throw new Error(check.error || 'Invalid webhook base URL.');
    }

    // Probe public reachability BEFORE mutating live Telegram webhook/polling state
    const probeUrl = `${check.baseUrl}/api/telegram/webhook/probe`;
    let probeResp: Response;
    try {
      probeResp = await fetch(probeUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      throw new Error(`Could not reach ${probeUrl}: ${msg}`);
    }

    if (probeResp.status === 301 || probeResp.status === 302 || probeResp.status === 307 || probeResp.status === 401 || probeResp.status === 403) {
      throw new Error(
        `Public check blocked (HTTP ${probeResp.status}). That URL requires login/authentication, so Telegram's servers cannot deliver updates there. Enable unauthenticated public access or deploy to Render / Railway / Cloud Run.`
      );
    }
    if (probeResp.status !== 200) {
      throw new Error(
        `Webhook URL returned HTTP ${probeResp.status} at /api/telegram/webhook/probe. Make sure the app is deployed and running at ${check.baseUrl} first.`
      );
    }
    const probeJson = (await probeResp.json().catch(() => null)) as { ok?: boolean; service?: string } | null;
    if (!probeJson?.ok) {
      throw new Error(`Unexpected response from ${probeUrl}. Expected this app's probe JSON.`);
    }

    await this.ensureBotIdentity();
    await this.tgCall('setWebhook', {
      url: check.webhookEndpoint,
      secret_token: this.getWebhookSecret(),
      allowed_updates: [
        'message',
        'edited_message',
        'chat_member',
        'my_chat_member',
        'message_reaction',
        'callback_query',
        'poll_answer',
        'chat_join_request',
      ],
      drop_pending_updates: false,
    });

    this.mode = 'webhook';
    this.webhookUrl = check.webhookEndpoint;
    this.running = true;
    this.pollGeneration += 1;
    this.lastError = null;
    this.publicAccessWarning = null;
    this.lastEvent = `24/7 Webhook active -> ${check.webhookEndpoint}`;
    botDb.setConfig('telegram_mode', 'webhook');
    botDb.setConfig('telegram_webhook_url', check.webhookEndpoint);
    console.log(`[TelegramBridge] ${this.lastEvent}`);
    return this.getStatus();
  }

  public async disableWebhookAndPoll(): Promise<TelegramBridgeStatus> {
    if (!this.token) {
      throw new Error('TELEGRAM_BOT_TOKEN is not configured.');
    }
    botDb.deleteConfig('telegram_mode');
    botDb.deleteConfig('telegram_webhook_url');
    this.mode = 'polling';
    this.webhookUrl = null;
    this.running = false;
    await this.tgCall('deleteWebhook', { drop_pending_updates: false }).catch(() => {});
    await this.start(0);
    return this.getStatus();
  }

  public async handleWebhookUpdate(upd: TgUpdate): Promise<void> {
    if (!this.token || !upd || typeof upd.update_id !== 'number') {
      return;
    }
    if (this.processedUpdateIds.has(upd.update_id)) {
      return;
    }
    this.processedUpdateIds.add(upd.update_id);
    if (this.processedUpdateIds.size > 500) {
      const oldest = this.processedUpdateIds.values().next().value;
      if (oldest !== undefined) {
        this.processedUpdateIds.delete(oldest);
      }
    }
    if (!(await wsMarkTelegramUpdateProcessed(upd.update_id))) {
      return;
    }

    await this.ensureBotIdentity();
    this.running = true;
    this.mode = 'webhook';
    this.publicAccessWarning = null;
    this.updatesProcessed += 1;
    await withTimeout(this.dispatchUpdate(upd), 600000, 'Webhook update processing');
  }

  private async dispatchUpdate(upd: TgUpdate): Promise<void> {
    const tasks: Array<Promise<void>> = [];

    if (upd.my_chat_member) {
      const cmu = upd.my_chat_member;
      tasks.push(
        this.enqueueChatTask(cmu.chat.id, async () => {
          await this.handleMyChatMember(cmu);
        })
      );
    }
    if (upd.chat_member) {
      try {
        this.handleChatMemberUpdate(upd.chat_member);
      } catch (cmErr) {
        console.error('[TelegramBridge] handleChatMemberUpdate error:', cmErr);
      }
    }
    if (upd.message_reaction?.user && !upd.message_reaction.user.is_bot) {
      const rChat = upd.message_reaction.chat;
      if (rChat.type === 'group' || rChat.type === 'supergroup') {
        botDb.ensureGroup(rChat.id, rChat.title);
        botDb.upsertMember({
          chatId: rChat.id,
          userId: upd.message_reaction.user.id,
          username: upd.message_reaction.user.username ?? null,
          fullName: formatFullName(upd.message_reaction.user),
          isBot: false,
          isActive: true,
        });
      }
    }
    if (upd.edited_message) {
      this.recordRecentChatMessage(upd.edited_message.chat.id, upd.edited_message);
    }
    if (upd.edited_message && (upd.edited_message.chat.type === 'group' || upd.edited_message.chat.type === 'supergroup')) {
      const eChat = upd.edited_message.chat;
      botDb.ensureGroup(eChat.id, eChat.title);
      if (upd.edited_message.from && !upd.edited_message.from.is_bot) {
        botDb.upsertMember({
          chatId: eChat.id,
          userId: upd.edited_message.from.id,
          username: upd.edited_message.from.username ?? null,
          fullName: formatFullName(upd.edited_message.from),
          isBot: false,
          isActive: true,
        });
      }
      if (upd.edited_message.reply_to_message?.from && !upd.edited_message.reply_to_message.from.is_bot) {
        const er = upd.edited_message.reply_to_message.from;
        botDb.upsertMember({
          chatId: eChat.id,
          userId: er.id,
          username: er.username ?? null,
          fullName: formatFullName(er),
          isBot: false,
          isActive: true,
        });
      }
    }
    if (upd.message) {
      const msg = upd.message;
      const quickCmd = parseCommand(msg.text || msg.caption || '');
      if (quickCmd && (quickCmd.command === 'stoptag' || quickCmd.command === 'canceltag')) {
        if (await this.isUserAdmin(msg)) {
          this.cancelledTagChats.add(msg.chat.id);
        }
      }
      if (quickCmd && (quickCmd.command === 'stoppurge' || quickCmd.command === 'cancelpurge')) {
        if (await this.isUserAdmin(msg)) {
          this.cancelledPurgeChats.add(msg.chat.id);
          this.activePurgeRuns.delete(msg.chat.id);
        }
      }
      tasks.push(
        this.enqueueChatTask(msg.chat.id, async () => {
          try {
            await withTimeout(this.handleMessage(msg), 600000, 'Message processing');
          } catch (msgErr) {
            const errText = msgErr instanceof Error ? msgErr.message : 'Unexpected handler error';
            console.error('[TelegramBridge] handleMessage error:', msgErr);
            await this.reply(
              msg.chat.id,
              msg.message_id,
              `Error: ${errText}`,
              false,
              msg.message_thread_id
            ).catch(() => {});
          }
        })
      );
    }

    if (upd.poll_answer?.user && !upd.poll_answer.user.is_bot && !SYSTEM_TG_ACCOUNT_IDS.has(upd.poll_answer.user.id)) {
      const pu = upd.poll_answer.user;
      const pChatId =
        upd.poll_answer.voter_chat &&
        (upd.poll_answer.voter_chat.type === 'group' || upd.poll_answer.voter_chat.type === 'supergroup')
          ? upd.poll_answer.voter_chat.id
          : this.pollChatMap.get(upd.poll_answer.poll_id);
      if (pChatId) {
        botDb.ensureGroup(pChatId, upd.poll_answer.voter_chat?.title);
        botDb.upsertMember({
          chatId: pChatId,
          userId: pu.id,
          username: pu.username ?? null,
          fullName: formatFullName(pu),
          isBot: false,
          isActive: true,
        });
      }
    }

    if (upd.chat_join_request && !upd.chat_join_request.from.is_bot && !SYSTEM_TG_ACCOUNT_IDS.has(upd.chat_join_request.from.id)) {
      const jr = upd.chat_join_request;
      if (jr.chat.type === 'group' || jr.chat.type === 'supergroup') {
        botDb.ensureGroup(jr.chat.id, jr.chat.title);
        botDb.upsertMember({
          chatId: jr.chat.id,
          userId: jr.from.id,
          username: jr.from.username ?? null,
          fullName: formatFullName(jr.from),
          isBot: false,
          isActive: true,
        });
      }
    }

    if (upd.callback_query) {
      const cb = upd.callback_query;
      tasks.push(
        this.enqueueChatTask(cb.message?.chat.id ?? cb.from.id, async () => {
          await this.handleCallbackQuery(cb);
        })
      );
    }

    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  public async start(attempt = 0): Promise<void> {
    if (!this.token) {
      return;
    }
    this.ensureWatchdog();
    if (this.running) {
      return;
    }
    if (this.startingPromise) {
      return this.startingPromise;
    }

    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    this.startingPromise = (async () => {
      try {
        await this.ensureBotIdentity();

        const candidateBases = [
          process.env.TELEGRAM_WEBHOOK_URL?.trim(),
          this.observedPublicOrigin,
          process.env.APP_URL?.trim(),
          process.env.RENDER_EXTERNAL_URL?.trim(),
        ].filter((v): v is string => Boolean(v && v !== 'MY_APP_URL'));

        for (const candidate of candidateBases) {
          const probe = await this.probePublicBaseUrl(candidate);
          if (probe.authBlockedStatus) {
            this.publicAccessWarning =
              `Hosted URL (${probe.baseUrl}) is login-protected (HTTP ${probe.authBlockedStatus}), so Cloud Run sleeps when the page is closed. ` +
              `Publish with public unauthenticated access enabled so 24/7 Webhook stays active permanently.`;
            continue;
          }
          if (probe.reachable && probe.webhookEndpoint) {
            await this.tgCall('setWebhook', {
              url: probe.webhookEndpoint,
              secret_token: this.getWebhookSecret(),
              allowed_updates: [
                'message',
                'edited_message',
                'chat_member',
                'my_chat_member',
                'message_reaction',
                'callback_query',
                'poll_answer',
                'chat_join_request',
              ],
              drop_pending_updates: false,
            });
            this.mode = 'webhook';
            this.webhookUrl = probe.webhookEndpoint;
            this.running = true;
            this.lastError = null;
            this.publicAccessWarning = null;
            this.lastEvent = `24/7 Webhook active -> ${probe.webhookEndpoint}`;
            botDb.setConfig('telegram_mode', 'webhook');
            botDb.setConfig('telegram_webhook_url', probe.webhookEndpoint);
            console.log(`[TelegramBridge] ${this.lastEvent}`);
            return;
          }
        }

        // Preserve any already-live webhook registered on Telegram across ephemeral container restarts
        const info = await this.tgCall<{ url?: string }>('getWebhookInfo').catch(() => null);
        if (info?.url && info.url.endsWith('/api/telegram/webhook')) {
          const existingProbe = await this.probePublicBaseUrl(info.url);
          if (existingProbe.reachable) {
            this.mode = 'webhook';
            this.webhookUrl = info.url;
            this.running = true;
            this.lastError = null;
            this.publicAccessWarning = null;
            this.lastEvent = `24/7 Webhook active -> ${info.url}`;
            botDb.setConfig('telegram_mode', 'webhook');
            botDb.setConfig('telegram_webhook_url', info.url);
            console.log(`[TelegramBridge] Preserved live webhook: ${info.url}`);
            return;
          }
        }

        botDb.deleteConfig('telegram_mode');
        botDb.deleteConfig('telegram_webhook_url');

        // Clear dead/stale webhook so long-polling getUpdates works cleanly
        await this.tgCall('deleteWebhook', { drop_pending_updates: false }).catch(() => {});

        this.mode = 'polling';
        this.webhookUrl = null;
        this.running = true;
        this.lastError = null;
        this.consecutivePollErrors = 0;
        this.pollGeneration += 1;
        this.lastPollBeatAt = Date.now();
        this.lastEvent = `Connected as @${this.botUsername} (Group Privacy: ${
          this.canReadAllGroupMessages ? 'OFF' : 'ON'
        })`;
        console.log(`[TelegramBridge] ${this.lastEvent}`);
        void this.pollLoop(this.pollGeneration);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Failed to initialize Telegram bot.';
        this.lastError = errMsg;
        this.running = false;
        this.mode = 'stopped';
        console.error(`[TelegramBridge] Start attempt ${attempt + 1} failed:`, errMsg);

        const isAuthFailure =
          errMsg.toLowerCase().includes('unauthorized') || errMsg.includes('401') || errMsg.includes('404');
        if (!isAuthFailure) {
          const delays = [3000, 5000, 10000, 15000];
          const delayMs = delays[Math.min(attempt, delays.length - 1)];
          this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            void this.start(attempt + 1);
          }, delayMs);
          this.retryTimer.unref();
        }
      } finally {
        this.startingPromise = null;
      }
    })();

    return this.startingPromise;
  }

  private async pollLoop(gen: number): Promise<void> {
    while (this.running && this.mode === 'polling' && gen === this.pollGeneration) {
      this.lastPollBeatAt = Date.now();
      try {
        const updates = await this.tgCall<TgUpdate[]>('getUpdates', {
          offset: this.offset,
          timeout: 12,
          allowed_updates: [
            'message',
            'edited_message',
            'chat_member',
            'my_chat_member',
            'message_reaction',
            'callback_query',
            'poll_answer',
            'chat_join_request',
          ],
        });
        this.lastPollBeatAt = Date.now();
        this.consecutivePollErrors = 0;
        this.lastError = null;

        for (const upd of updates) {
          this.offset = upd.update_id + 1;
          this.updatesProcessed += 1;
          this.dispatchUpdate(upd);
        }
      } catch (err) {
        if (!this.running || this.mode !== 'polling' || gen !== this.pollGeneration) {
          break;
        }
        const errMsg = err instanceof Error ? err.message : 'Polling error';
        this.consecutivePollErrors += 1;

        if (errMsg.toLowerCase().includes('conflict') || errMsg.includes('409')) {
          console.warn('[TelegramBridge] 409 Conflict during getUpdates; checking if external webhook took over.');
          const info = await this.tgCall<{ url?: string }>('getWebhookInfo').catch(() => null);
          if (info?.url) {
            this.lastError = `External webhook active at ${info.url}. Use polling only when external host is offline, or switch cleanly in Members & Settings.`;
            await new Promise((r) => setTimeout(r, 8000));
          } else {
            await new Promise((r) => setTimeout(r, 2500));
          }
        } else if (isTransientTimeoutOrNetworkError(err)) {
          if (this.consecutivePollErrors >= 3) {
            this.lastError = errMsg;
            console.warn(
              `[TelegramBridge] Repeated transient polling timeout (${this.consecutivePollErrors}x):`,
              errMsg
            );
          } else {
            console.warn('[TelegramBridge] Transient poll timeout, continuing:', errMsg);
          }
          const backoffMs = Math.min(6000, 500 * this.consecutivePollErrors);
          await new Promise((r) => setTimeout(r, backoffMs));
        } else {
          this.lastError = errMsg;
          console.error('[TelegramBridge] pollLoop error:', errMsg);
          await new Promise((r) => setTimeout(r, 3000));
        }
        this.lastPollBeatAt = Date.now();
      }
    }
  }

  private async handleCallbackQuery(cb: TgCallbackQuery): Promise<void> {
    const chat = cb.message?.chat;
    const isGroup = chat && (chat.type === 'group' || chat.type === 'supergroup');
    if (isGroup && chat && !cb.from.is_bot && !SYSTEM_TG_ACCOUNT_IDS.has(cb.from.id)) {
      botDb.ensureGroup(chat.id, chat.title);
      botDb.upsertMember({
        chatId: chat.id,
        userId: cb.from.id,
        username: cb.from.username ?? null,
        fullName: formatFullName(cb.from),
        isBot: false,
        isActive: true,
      });
    }

    if (cb.data === 'tagall_join') {
      const activeCount =
        isGroup && chat
          ? botDb.getMembers(chat.id).filter((m) => m.is_active && !m.is_bot && !SYSTEM_TG_ACCOUNT_IDS.has(m.user_id)).length
          : 0;
      await this.tgCall('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: 'You are now registered for /tagall announcements!',
        show_alert: false,
      }).catch(() => {});

      if (isGroup && chat && cb.message?.message_id && activeCount > 0) {
        await this.tgCall('editMessageReplyMarkup', {
          chat_id: chat.id,
          message_id: cb.message.message_id,
          reply_markup: {
            inline_keyboard: [
              [{ text: `🔔 Count Me In (${activeCount} registered)`, callback_data: 'tagall_join' }],
            ],
          },
        }).catch(() => {});
      }
      return;
    }

    if (cb.data?.startsWith('wh:')) {
      const [, state, letter] = cb.data.split(':');
      await this.tgCall('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: formatWordSeekLetterHint(state || '', letter || ''),
      }).catch(() => {});
      return;
    }

    if (cb.data?.startsWith('ws_lb:') && chat && cb.message?.message_id) {
      const [, rawScope, rawTime, rawLen] = cb.data.split(':');
      const scope: WordSeekScope = rawScope === 'global' ? 'global' : 'group';
      const timeRange: WordSeekTimeRange =
        rawTime === 'today' || rawTime === 'week' || rawTime === 'month' || rawTime === 'year' || rawTime === 'all'
          ? rawTime
          : 'month';
      const parsedLen = Number(rawLen);
      const wordLength: WordSeekLength | 'all' =
        rawLen && /^\d+$/.test(rawLen) && isValidWordSeekLength(parsedLen) ? parsedLen : 'all';

      const entries = await getWordSeekLeaderboard({
        chatId: chat.id,
        scope,
        timeRange,
        wordLength,
      });
      await this.tgCall('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      await this.tgCall('editMessageText', {
        chat_id: chat.id,
        message_id: cb.message.message_id,
        text: formatWordSeekLeaderboardHtml({ entries, scope, timeRange, wordLength }),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: buildWordSeekLeaderboardKeyboard(scope, timeRange, wordLength),
      }).catch(() => {});
      return;
    }

    if (cb.data?.startsWith('ws_end:') && chat && cb.message?.message_id) {
      const parts = cb.data.split(':');
      const rawTopicId = parts.slice(2).join(':') || 'general';
      let active = await wsGetGame(chat.id, rawTopicId);
      if (!active && !cb.message.is_topic_message) {
        active = await wsGetGame(chat.id, 'general');
      }
      if (!active) {
        await this.tgCall('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'No active WordSeek game in this chat.',
          show_alert: false,
        }).catch(() => {});
        return;
      }
      const targetTopicId = active.topic_id;
      const isCbAdmin = isGroup
        ? await this.isUserAdmin(cb.message, cb.from.id)
        : true;
      const canEndNow = canUserEndWordSeekImmediately({
        isPrivateChat: !isGroup,
        startedBy: active.started_by,
        userId: cb.from.id,
        isAdmin: isCbAdmin,
        isAnonGroupAdmin: SYSTEM_TG_ACCOUNT_IDS.has(cb.from.id),
        chatId: chat.id,
        systemAccountIds: SYSTEM_TG_ACCOUNT_IDS,
      });
      if (canEndNow) {
        const ended = await endWordSeekGame(chat.id, targetTopicId);
        const actorLabel = mentionHtml(cb.from.id, formatFullName(cb.from));
        const reason = !isGroup
          ? ''
          : active.started_by === cb.from.id
            ? `Ended by game starter: ${actorLabel}\n`
            : `Ended by group admin: ${actorLabel}\n`;
        await this.tgCall('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'WordSeek game ended!',
          show_alert: false,
        }).catch(() => {});
        await this.tgCall('editMessageText', {
          chat_id: chat.id,
          message_id: cb.message.message_id,
          text:
            `<blockquote>🎮 <b>WordSeek Ended</b>\n` +
            `Correct Word: <b>${escapeHtml((ended.word || '').toUpperCase())}</b></blockquote>\n` +
            `${reason}Start a new game with <code>/new${ended.wordLength || 5}</code>`,
          parse_mode: 'HTML',
        }).catch(() => {});
        return;
      }

      const vote = await castWordSeekEndVote(chat.id, targetTopicId, cb.from.id);
      if (!vote.active) {
        await this.tgCall('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'No active WordSeek game in this chat.',
          show_alert: false,
        }).catch(() => {});
        return;
      }
      if (vote.shouldEnd) {
        const ended = await endWordSeekGame(chat.id, targetTopicId);
        await this.tgCall('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'Game ended by vote!',
          show_alert: false,
        }).catch(() => {});
        await this.tgCall('editMessageText', {
          chat_id: chat.id,
          message_id: cb.message.message_id,
          text:
            `<blockquote>🎮 <b>WordSeek Ended by Vote (${vote.votes}/${vote.required})</b>\n` +
            `Correct Word: <b>${escapeHtml((ended.word || '').toUpperCase())}</b></blockquote>\n` +
            `Start a new game with <code>/new${ended.wordLength || 5}</code>`,
          parse_mode: 'HTML',
        }).catch(() => {});
        return;
      }
      await this.tgCall('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: vote.alreadyVoted
          ? `You already voted (${vote.votes}/${vote.required}).`
          : `Vote counted (${vote.votes}/${vote.required})!`,
        show_alert: false,
      }).catch(() => {});
      await this.tgCall('editMessageReplyMarkup', {
        chat_id: chat.id,
        message_id: cb.message.message_id,
        reply_markup: {
          inline_keyboard: [
            [{ text: `✅ Vote to End (${vote.votes}/${vote.required})`, callback_data: `ws_end:${chat.id}:${targetTopicId}` }],
          ],
        },
      }).catch(() => {});
      return;
    }

    await this.tgCall('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
  }

  private async handleMyChatMember(cmu: TgChatMemberUpdated): Promise<void> {
    const chatId = cmu.chat.id;
    const isGroup = cmu.chat.type === 'group' || cmu.chat.type === 'supergroup';
    if (!isGroup) return;

    const oldStatus = cmu.old_chat_member?.status;
    const status = cmu.new_chat_member.status;
    this.lastEvent = `Bot status in "${cmu.chat.title || chatId}" changed to ${status}`;
    if (status === 'left' || status === 'kicked') return;

    botDb.ensureGroup(chatId, cmu.chat.title);
    await this.syncAdmins(chatId);

    const wasOutside = !oldStatus || oldStatus === 'left' || oldStatus === 'kicked';
    if (wasOutside && (status === 'member' || status === 'administrator')) {
      const greetingHtml = escapeHtml(formatBotGroupAddedGreeting(cmu.chat.title));
      // Wait briefly so message.new_chat_members replies first if Telegram sends both updates
      setTimeout(() => {
        if (this.shouldSendWelcomeOnce(chatId, this.botId)) {
          void this.sendMessage(chatId, greetingHtml, true).catch(() => {});
        }
      }, 800);
    }
  }

  private handleChatMemberUpdate(cmu: TgChatMemberUpdated): void {
    const chatId = cmu.chat.id;
    const u = cmu.new_chat_member.user;
    const oldStatus = cmu.old_chat_member?.status;
    const status = cmu.new_chat_member.status;
    botDb.ensureGroup(chatId, cmu.chat.title);

    if (cmu.from && !cmu.from.is_bot && !SYSTEM_TG_ACCOUNT_IDS.has(cmu.from.id)) {
      botDb.upsertMember({
        chatId,
        userId: cmu.from.id,
        username: cmu.from.username ?? null,
        fullName: formatFullName(cmu.from),
        isBot: false,
        isActive: true,
      });
    }

    if (status === 'left' || status === 'kicked' || (status === 'restricted' && cmu.new_chat_member.is_member === false)) {
      if (!SYSTEM_TG_ACCOUNT_IDS.has(u.id)) {
        botDb.upsertMember({
          chatId,
          userId: u.id,
          username: u.username ?? null,
          fullName: formatFullName(u),
          isBot: Boolean(u.is_bot),
          isActive: false,
        });
      } else {
        botDb.setMemberActive(chatId, u.id, false);
      }
      return;
    }

    const fullName = formatFullName(u);
    botDb.upsertMember({
      chatId,
      userId: u.id,
      username: u.username ?? null,
      fullName,
      role: mapTgStatusToRole(status),
      isBot: u.is_bot,
      isActive: true,
    });

    const isGroup = cmu.chat.type === 'group' || cmu.chat.type === 'supergroup';
    const justJoined = (oldStatus === 'left' || oldStatus === 'kicked') && status === 'member';
    if (isGroup && justJoined && !u.is_bot) {
      setTimeout(() => {
        const settings = botDb.getGroupSettings(chatId);
        if (!settings.welcome_enabled) return;
        if (!this.shouldSendWelcomeOnce(chatId, u.id)) return;
        const welcomeHtml = renderWelcomeMessage(
          settings.welcome_text,
          { user_id: u.id, full_name: fullName, username: u.username ?? null },
          cmu.chat.title || 'this group',
          'html'
        );
        void this.sendMessage(chatId, welcomeHtml, true).catch(() => {});
      }, 800);
    }
  }

  private async syncAdmins(chatId: number): Promise<void> {
    try {
      const [admins, chatInfo] = await Promise.all([
        this.tgCall<TgChatMember[]>('getChatAdministrators', { chat_id: chatId }),
        this.tgCall<TgChat & { pinned_message?: TgMessage }>('getChat', { chat_id: chatId }).catch(() => null),
      ]);
      for (const adm of admins) {
        if (!adm.user.is_bot) {
          botDb.upsertMember({
            chatId,
            userId: adm.user.id,
            username: adm.user.username ?? null,
            fullName: formatFullName(adm.user),
            role: mapTgStatusToRole(adm.status),
            isBot: false,
            isActive: true,
          });
        }
      }
      const pin = chatInfo?.pinned_message;
      if (pin) {
        const pinUsers: TgUser[] = [];
        if (pin.from && !pin.from.is_bot) pinUsers.push(pin.from);
        if (pin.reply_to_message?.from && !pin.reply_to_message.from.is_bot) pinUsers.push(pin.reply_to_message.from);
        for (const ent of [...(pin.entities ?? []), ...(pin.caption_entities ?? [])]) {
          if (ent.type === 'text_mention' && ent.user && !ent.user.is_bot) pinUsers.push(ent.user);
        }
        for (const pu of pinUsers) {
          if (SYSTEM_TG_ACCOUNT_IDS.has(pu.id)) continue;
          botDb.upsertMember({
            chatId,
            userId: pu.id,
            username: pu.username ?? null,
            fullName: formatFullName(pu),
            isBot: false,
            isActive: true,
          });
        }
      }
    } catch {
      // Ignore if Telegram forbids admin lookup
    }
  }

  private async ensureMtprotoSyncedOnce(
    chatId: number,
    chatMemberCount?: number | null
  ): Promise<string | null> {
    const cfg = getMtprotoConfigStatus();
    if (!cfg.configured) {
      return (
        `Live server MTProto secrets status: API_ID=${cfg.hasApiId ? 'OK' : 'MISSING'}, ` +
        `API_HASH=${cfg.hasApiHash ? 'OK' : 'MISSING'}, SESSION=${cfg.hasSession ? 'OK' : 'MISSING'}. ` +
        `If you just added them in Settings -> Secrets, click Publish so they apply to the live bot.`
      );
    }

    const cached = this.mtprotoSyncState.get(chatId);
    const activeKnown = botDb
      .getMembers(chatId)
      .filter((m) => m.is_active && !m.is_bot && !SYSTEM_TG_ACCOUNT_IDS.has(m.user_id)).length;
    const isComplete = chatMemberCount ? activeKnown >= chatMemberCount - 1 : cached && cached.count > 0;
    const ttlMs = isComplete ? 300000 : 45000;
    if (cached && Date.now() - cached.syncedAt < ttlMs && isComplete) {
      return cached.diagnostic;
    }

    const res = await syncGroupParticipantsMtproto(chatId, chatMemberCount).catch((err) => ({
      ok: false,
      members: [],
      error: err instanceof Error ? err.message : 'MTProto sync failed.',
    }));

    if (!res.ok) {
      const diag = `MTProto sync warning: ${res.error || 'Unknown error'}`;
      this.mtprotoSyncState.set(chatId, { syncedAt: Date.now(), count: 0, diagnostic: diag });
      return diag;
    }

    for (const m of res.members) {
      const existing = botDb.getMember(chatId, m.userId);
      const safeRole =
        existing && (existing.role === 'owner' || existing.role === 'administrator') && m.role === 'member'
          ? existing.role
          : m.role;
      botDb.upsertMember({
        chatId,
        userId: m.userId,
        username: m.username,
        fullName: m.fullName,
        role: safeRole,
        isBot: m.isBot,
        isActive: true,
      });
    }

    let diagnostic: string | null = null;
    if ('participantError' in res && res.participantError) {
      diagnostic =
        `Group hides member list (${res.participantError}); fetched ${res.members.length} active member(s) from message history. ` +
        `Make the TELEGRAM_SESSION account an Admin in this group to fetch 100% of silent members.`;
    }
    this.mtprotoSyncState.set(chatId, {
      syncedAt: Date.now(),
      count: res.members.length,
      diagnostic,
    });
    return diagnostic;
  }

  private async sendMessage(
    chatId: number,
    text: string,
    htmlMode = false,
    threadId?: number
  ): Promise<number | null> {
    let firstMessageId: number | null = null;
    for (const chunk of chunkTelegramText(text)) {
      const sent = await this.tgCall<{ message_id: number }>('sendMessage', {
        chat_id: chatId,
        text: chunk,
        ...(htmlMode ? { parse_mode: 'HTML' } : {}),
        ...(threadId ? { message_thread_id: threadId } : {}),
      });
      if (firstMessageId === null && sent?.message_id) {
        firstMessageId = sent.message_id;
      }
    }
    return firstMessageId;
  }

  private async reply(
    chatId: number,
    replyToId: number,
    text: string,
    htmlMode = false,
    threadId?: number
  ): Promise<number | null> {
    let firstMessageId: number | null = null;
    for (const chunk of chunkTelegramText(text)) {
      const sent = await this.tgCall<{ message_id: number }>('sendMessage', {
        chat_id: chatId,
        reply_parameters: {
          message_id: replyToId,
          allow_sending_without_reply: true,
        },
        text: chunk,
        ...(htmlMode ? { parse_mode: 'HTML' } : {}),
        ...(threadId ? { message_thread_id: threadId } : {}),
      });
      if (firstMessageId === null && sent?.message_id) {
        firstMessageId = sent.message_id;
      }
    }
    return firstMessageId;
  }

  private async replyRichMarkdown(
    chatId: number,
    replyToId: number,
    markdownText: string,
    threadId?: number
  ): Promise<number | null> {
    const htmlChunks = buildTelegramHtmlChunks(markdownText);
    if (htmlChunks.length === 0) {
      return this.reply(chatId, replyToId, markdownText, false, threadId);
    }
    let firstMessageId: number | null = null;
    for (let idx = 0; idx < htmlChunks.length; idx++) {
      const htmlChunk = htmlChunks[idx];
      try {
        const sent = await this.tgCall<{ message_id: number }>('sendMessage', {
          chat_id: chatId,
          ...(idx === 0
            ? {
                reply_parameters: {
                  message_id: replyToId,
                  allow_sending_without_reply: true,
                },
              }
            : {}),
          text: htmlChunk,
          parse_mode: 'HTML',
          ...(threadId ? { message_thread_id: threadId } : {}),
        });
        if (firstMessageId === null && sent?.message_id) {
          firstMessageId = sent.message_id;
        }
      } catch (htmlErr) {
        const errText = htmlErr instanceof Error ? htmlErr.message : String(htmlErr || '');
        console.warn('[TelegramBridge] replyRichMarkdown HTML fallback triggered:', errText);
        const fallbackPlain = htmlChunk
          .replace(/<[^>]+>/g, '')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&amp;/g, '&');
        for (const plainSub of chunkTelegramText(fallbackPlain, 3500)) {
          const sent = await this.tgCall<{ message_id: number }>('sendMessage', {
            chat_id: chatId,
            ...(idx === 0
              ? {
                  reply_parameters: {
                    message_id: replyToId,
                    allow_sending_without_reply: true,
                  },
                }
              : {}),
            text: plainSub,
            ...(threadId ? { message_thread_id: threadId } : {}),
          });
          if (firstMessageId === null && sent?.message_id) {
            firstMessageId = sent.message_id;
          }
        }
      }
    }
    return firstMessageId;
  }

  private async sendHtmlAtomic(
    chatId: number,
    htmlText: string,
    replyToId?: number,
    threadId?: number,
    depth = 0
  ): Promise<void> {
    const sendPayload = (text: string) =>
      this.tgCall('sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        ...(replyToId
          ? {
              reply_parameters: {
                message_id: replyToId,
                allow_sending_without_reply: true,
              },
            }
          : {}),
        ...(threadId ? { message_thread_id: threadId } : {}),
      });

    try {
      await sendPayload(htmlText);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : '';
      const lower = errMsg.toLowerCase();

      if (
        replyToId &&
        (lower.includes('message to be replied not found') || lower.includes('reply message not found'))
      ) {
        await this.sendHtmlAtomic(chatId, htmlText, undefined, threadId, depth + 1);
        return;
      }

      if (lower.includes('message is too long') && depth < 3) {
        const headerBreak = htmlText.indexOf('\n\n');
        const header = headerBreak !== -1 ? htmlText.slice(0, headerBreak + 2) : '';
        const body = headerBreak !== -1 ? htmlText.slice(headerBreak + 2) : htmlText;
        const tokens = body.split(' ').filter(Boolean);
        if (tokens.length > 1) {
          const mid = Math.ceil(tokens.length / 2);
          await this.sendHtmlAtomic(chatId, header + tokens.slice(0, mid).join(' '), replyToId, threadId, depth + 1);
          await this.sendHtmlAtomic(chatId, header + tokens.slice(mid).join(' '), undefined, threadId, depth + 1);
          return;
        }
      }

      // If Bot API rejects a specific tg://user?id= link due to privacy or left/unknown user, probe & unwrap cleanly
      if (
        lower.includes('wrong user_id') ||
        lower.includes('user_id_invalid') ||
        lower.includes('peer_id_invalid') ||
        lower.includes('button_user_privacy') ||
        lower.includes('privacy') ||
        lower.includes("can't parse entities")
      ) {
        const matches = [...htmlText.matchAll(/<a href="tg:\/\/user\?id=(\d+)">([^<]*)<\/a>/g)];
        let sanitized = htmlText;
        let warmedActiveMember = false;
        for (let i = 0; i < matches.length; i += 20) {
          const batch = matches.slice(i, i + 20);
          await Promise.all(
            batch.map(async (m) => {
              const uid = Number(m[1]);
              const res = await this.getChatMemberChecked(chatId, uid);
              const cm = res.member;
              if (cm && (cm.status === 'left' || cm.status === 'kicked')) {
                botDb.setMemberActive(chatId, uid, false);
                sanitized = sanitized.replace(m[0], m[2]);
              } else if (res.definitelyNotParticipant) {
                botDb.setMemberActive(chatId, uid, false);
                sanitized = sanitized.replace(m[0], m[2]);
              } else if (cm?.user.username) {
                sanitized = sanitized.replace(m[0], `@${escapeHtml(cm.user.username)}`);
              } else if (cm) {
                warmedActiveMember = true;
              }
            })
          );
        }

        if (sanitized !== htmlText) {
          await this.sendHtmlAtomic(chatId, sanitized, replyToId, threadId, depth + 1);
          return;
        }

        if (depth === 0 && warmedActiveMember) {
          try {
            await sendPayload(htmlText);
            return;
          } catch {
            // Proceed to bisection if user privacy still blocks tg://user?id= link
          }
        }

        // Isolate the exact privacy-locked tg://user?id= link via bisection instead of stripping valid neighbors
        if (matches.length > 1 && depth < 9) {
          const headerBreak = htmlText.indexOf('\n\n');
          const header = headerBreak !== -1 ? htmlText.slice(0, headerBreak + 2) : '';
          const body = headerBreak !== -1 ? htmlText.slice(headerBreak + 2) : htmlText;
          const midMatch = matches[Math.floor(matches.length / 2)];
          const splitAt = body.indexOf(midMatch[0]);
          if (splitAt > 0) {
            await this.sendHtmlAtomic(chatId, header + body.slice(0, splitAt).trim(), replyToId, threadId, depth + 1);
            await this.sendHtmlAtomic(chatId, header + body.slice(splitAt).trim(), undefined, threadId, depth + 1);
            return;
          }
        }

        const plainAnchors = htmlText.replace(/<a href="tg:\/\/user\?id=\d+">([^<]*)<\/a>/g, '$1');
        if (plainAnchors !== htmlText) {
          await sendPayload(plainAnchors);
          return;
        }
      }
      throw err;
    }
  }

  private async deleteMessageBatchSafe(
    chatId: number,
    ids: number[]
  ): Promise<{ ok: boolean; blockedByRightsError?: unknown; skippedTooOld: number; deletedAny: boolean }> {
    if (ids.length === 0) return { ok: true, skippedTooOld: 0, deletedAny: false };
    try {
      await this.tgCall('deleteMessages', {
        chat_id: chatId,
        message_ids: ids,
      });
      return { ok: true, skippedTooOld: 0, deletedAny: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const errKind = classifyTelegramDeleteError(msg);
      if (errKind === 'rights') {
        return { ok: false, blockedByRightsError: err, skippedTooOld: 0, deletedAny: false };
      }
      // Fast-skip empty / already-deleted gaps in 1 single call instead of 100+ fallback requests
      if (errKind === 'not_found') {
        return { ok: true, skippedTooOld: 0, deletedAny: false };
      }

      // Parallel binary-split on mixed >48h batches down to <=20 IDs
      if (ids.length > 20) {
        const mid = Math.floor(ids.length / 2);
        const newerHalf = ids.slice(mid);
        const olderHalf = ids.slice(0, mid);

        const [newerRes, olderRes] = await Promise.all([
          this.deleteMessageBatchSafe(chatId, newerHalf),
          this.deleteMessageBatchSafe(chatId, olderHalf),
        ]);
        if (!newerRes.ok && newerRes.blockedByRightsError) {
          return newerRes;
        }
        if (!olderRes.ok && olderRes.blockedByRightsError) {
          return {
            ok: false,
            blockedByRightsError: olderRes.blockedByRightsError,
            skippedTooOld: newerRes.skippedTooOld + olderRes.skippedTooOld,
            deletedAny: newerRes.deletedAny || olderRes.deletedAny,
          };
        }
        return {
          ok: newerRes.ok || olderRes.ok,
          skippedTooOld: newerRes.skippedTooOld + olderRes.skippedTooOld,
          deletedAny: newerRes.deletedAny || olderRes.deletedAny,
        };
      }

      let skippedTooOld = 0;
      let anySuccess = false;
      const results = await Promise.allSettled(
        ids.map((mid) =>
          this.tgCall('deleteMessage', {
            chat_id: chatId,
            message_id: mid,
          })
        )
      );
      for (const r of results) {
        if (r.status === 'fulfilled') {
          anySuccess = true;
        } else {
          const rKind = classifyTelegramDeleteError(r.reason instanceof Error ? r.reason.message : '');
          if (rKind === 'rights') {
            return { ok: false, blockedByRightsError: r.reason, skippedTooOld, deletedAny: anySuccess };
          }
          if (rKind === 'too_old') {
            skippedTooOld += 1;
          }
        }
      }
      return { ok: anySuccess || skippedTooOld > 0, skippedTooOld, deletedAny: anySuccess };
    }
  }

  private async dispatchPurgeContinue(nextPayload: PurgeContinuationPayload): Promise<boolean> {
    const continueUrl =
      buildPurgeContinueUrl(this.webhookUrl, this.observedPublicOrigin) ||
      `http://127.0.0.1:${process.env.PORT || 3000}/api/telegram/purge-continue`;

    try {
      const secret = this.getWebhookSecret();
      const reqPromise = fetch(continueUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-bot-api-secret-token': secret,
        },
        body: JSON.stringify(nextPayload),
        signal: AbortSignal.timeout(45000),
      });

      const outcome = await Promise.race([
        reqPromise.then((r) => (r.ok ? 'ok' : `http_${r.status}`)).catch((e) => `err_${e instanceof Error ? e.message : 'net'}`),
        new Promise<string>((resolve) => setTimeout(() => resolve('dispatched'), 1800)),
      ]);

      if (outcome === 'ok' || outcome === 'dispatched') {
        reqPromise.catch((err) => {
          console.error('[TelegramBridge] purge-continue async error:', err);
        });
        return true;
      }
      console.warn('[TelegramBridge] purge-continue dispatch status:', outcome);
      return false;
    } catch (err) {
      console.warn('[TelegramBridge] purge-continue error:', err);
      return false;
    }
  }

  private async runPurgeSlice(payload: PurgeContinuationPayload, maxSliceMs: number): Promise<void> {
    const { runId, chatId, threadId, startId, totalIds, statusMsgId, silent, hop } = payload;
    const excludeIds = new Set<number>(statusMsgId ? [statusMsgId] : []);
    const batchGen = iteratePurgeBatchesDescending(startId, payload.currentEndId);

    let scannedIds = payload.scannedSoFar;
    let skippedTooOld = payload.skippedTooOld;
    let mtprotoDeleted = payload.mtprotoDeleted;
    let consecutiveOldOnlyBatches = 0;
    let stoppedAt48hWall = false;
    let cancelled = false;
    let blockedError: unknown = null;
    let lowestBatchStart = payload.currentEndId;
    let mtprotoError: string | null = null;
    let handedOffToMtproto = Boolean(payload.useMtprotoDirect);
    let keepLockOnExit = false;
    let lastProgressEditAt = Date.now();
    const deadlineAt = Number.isFinite(maxSliceMs) ? Date.now() + maxSliceMs : Infinity;

    const updateProgress = async (text: string, force = false) => {
      if (silent || !statusMsgId) return;
      const now = Date.now();
      if (!force && now - lastProgressEditAt < 3500) return;
      lastProgressEditAt = now;
      const call = this.tgCall('editMessageText', {
        chat_id: chatId,
        message_id: statusMsgId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }).catch(() => {});
      if (force) {
        await call;
      }
    };

    try {
      // If previous slice yielded directly inside MTProto, resume MTProto straight away
      if (payload.useMtprotoDirect && payload.currentEndId >= startId && isMtprotoConfigured()) {
        const remainingSliceMs = Number.isFinite(deadlineAt) ? Math.max(4000, deadlineAt - Date.now()) : Infinity;
        const mtRes = await purgeHistoryMtproto({
          botChatId: chatId,
          startId,
          endId: payload.currentEndId,
          excludeIds,
          maxSliceMs: remainingSliceMs,
          shouldCancel: () => this.cancelledPurgeChats.has(chatId),
          onProgress: ({ deletedCount, lowestScannedId }) => {
            this.activePurgeRuns.set(chatId, { runId, lastTickAt: Date.now() });
            void updateProgress(
              `<b>Purging via MTProto...</b> ${(mtprotoDeleted + deletedCount).toLocaleString('en-IN')} deleted (at ID #${lowestScannedId.toLocaleString('en-IN')}) · <code>/stoppurge</code>`
            );
          },
        });
        mtprotoDeleted += mtRes.deletedCount;
        if (mtRes.cancelled) {
          cancelled = true;
        } else if (mtRes.yielded && mtRes.nextEndId !== null && mtRes.nextEndId >= startId && hop < 500) {
          const dispatched = await this.dispatchPurgeContinue({
            ...payload,
            currentEndId: mtRes.nextEndId,
            scannedSoFar: scannedIds,
            skippedTooOld,
            mtprotoDeleted,
            useMtprotoDirect: true,
            hop: hop + 1,
          });
          if (dispatched) {
            keepLockOnExit = true;
            return;
          }
          mtprotoError = `Paused at ID #${mtRes.nextEndId.toLocaleString('en-IN')} (continuation dispatch failed). Run /purge again to continue.`;
        } else if (!mtRes.ok && mtRes.error) {
          mtprotoError = mtRes.error;
        }
      } else {
        // Steady Bot API streaming (concurrency 1..5 prevents 429 flood freezes)
        let concurrency = 3;
        const BOT_API_DIRECT_LIMIT_WITH_MTPROTO = 2000;
        let exhausted = false;

        while (!exhausted) {
          if (this.cancelledPurgeChats.has(chatId)) {
            cancelled = true;
            break;
          }

          if (Date.now() >= deadlineAt && lowestBatchStart > startId && hop < 500) {
            const nextEnd = lowestBatchStart - 1;
            const pct = Math.min(99, Math.round((scannedIds / Math.max(1, totalIds)) * 100));
            void updateProgress(
              `<b>Purging messages...</b> ${scannedIds.toLocaleString('en-IN')} / ${totalIds.toLocaleString('en-IN')} IDs (${pct}%) · Continuing automatically...`
            );
            const dispatched = await this.dispatchPurgeContinue({
              ...payload,
              currentEndId: nextEnd,
              scannedSoFar: scannedIds,
              skippedTooOld,
              mtprotoDeleted,
              useMtprotoDirect: false,
              hop: hop + 1,
            });
            if (dispatched) {
              keepLockOnExit = true;
              return;
            }
          }

          const wave: number[][] = [];
          for (let k = 0; k < concurrency; k += 1) {
            const next = batchGen.next();
            if (next.done || !next.value) {
              exhausted = true;
              break;
            }
            const filtered = next.value.filter((id) => !excludeIds.has(id));
            if (filtered.length > 0) {
              wave.push(filtered);
            }
          }
          if (wave.length === 0) break;

          this.activePurgeRuns.set(chatId, { runId, lastTickAt: Date.now() });
          const waveStartAt = Date.now();
          const results = await Promise.all(
            wave.map((batchIds) => this.deleteMessageBatchSafe(chatId, batchIds))
          );
          const hitRateLimit = this.lastDeleteFloodAt >= waveStartAt;
          concurrency = computeNextPurgeConcurrency(concurrency, hitRateLimit, 1, 5);

          for (let i = 0; i < results.length; i += 1) {
            const res = results[i];
            const batchIds = wave[i];
            lowestBatchStart = Math.min(lowestBatchStart, batchIds[0]);
            scannedIds += batchIds.length;

            if (!res.ok && res.blockedByRightsError) {
              blockedError = res.blockedByRightsError;
              break;
            }

            skippedTooOld += res.skippedTooOld;
            if (!res.deletedAny && res.skippedTooOld > 0) {
              consecutiveOldOnlyBatches += 1;
            } else {
              consecutiveOldOnlyBatches = 0;
            }
          }

          if (blockedError) {
            break;
          }

          const remainingStart = startId;
          const remainingEnd = lowestBatchStart - 1;
          const hit48hBoundary = consecutiveOldOnlyBatches >= 3;
          const mtprotoEndId = hit48hBoundary
            ? Math.min(payload.currentEndId, lowestBatchStart + 350)
            : remainingEnd;
          const shouldSwitchToMtproto =
            mtprotoEndId >= remainingStart &&
            isMtprotoConfigured() &&
            (hit48hBoundary || (totalIds > 4000 && scannedIds >= BOT_API_DIRECT_LIMIT_WITH_MTPROTO));

          if (shouldSwitchToMtproto) {
            handedOffToMtproto = true;
            void updateProgress(
              `<b>Purging history...</b> (${scannedIds.toLocaleString('en-IN')} recent IDs swept, sweeping remaining history via MTProto) · <code>/stoppurge</code>`
            );

            const remainingSliceMs = Number.isFinite(deadlineAt) ? Math.max(4000, deadlineAt - Date.now()) : Infinity;
            const mtRes = await purgeHistoryMtproto({
              botChatId: chatId,
              startId: remainingStart,
              endId: mtprotoEndId,
              excludeIds,
              maxSliceMs: remainingSliceMs,
              shouldCancel: () => this.cancelledPurgeChats.has(chatId),
              onProgress: ({ deletedCount, lowestScannedId }) => {
                this.activePurgeRuns.set(chatId, { runId, lastTickAt: Date.now() });
                void updateProgress(
                  `<b>Purging via MTProto...</b> ${(mtprotoDeleted + deletedCount).toLocaleString('en-IN')} deleted (at ID #${lowestScannedId.toLocaleString('en-IN')}) · <code>/stoppurge</code>`
                );
              },
            });

            mtprotoDeleted += mtRes.deletedCount;
            if (mtRes.cancelled) {
              cancelled = true;
              break;
            }
            if (mtRes.yielded && mtRes.nextEndId !== null && mtRes.nextEndId >= remainingStart && hop < 500) {
              const dispatched = await this.dispatchPurgeContinue({
                ...payload,
                currentEndId: mtRes.nextEndId,
                scannedSoFar: scannedIds,
                skippedTooOld,
                mtprotoDeleted,
                useMtprotoDirect: true,
                hop: hop + 1,
              });
              if (dispatched) {
                keepLockOnExit = true;
                return;
              }
              mtprotoError = `Paused at ID #${mtRes.nextEndId.toLocaleString('en-IN')} (continuation dispatch failed). Run /purge again to continue.`;
            }
            if (!mtRes.ok && mtRes.error) {
              mtprotoError = mtRes.error;
              if (hit48hBoundary) {
                stoppedAt48hWall = true;
                break;
              }
            } else {
              break;
            }
          }

          if (hit48hBoundary) {
            stoppedAt48hWall = true;
            break;
          }

          const pct = Math.min(99, Math.round((scannedIds / Math.max(1, totalIds)) * 100));
          void updateProgress(
            `<b>Purging messages...</b> ${scannedIds.toLocaleString('en-IN')} / ${totalIds.toLocaleString('en-IN')} IDs (${pct}%) · Send <code>/stoppurge</code> to cancel`
          );

          await new Promise((r) => setTimeout(r, hitRateLimit ? 400 : 140));
        }
      }

      if (blockedError) {
        const errHtml = formatTelegramModErrorHtml('delete', null, blockedError, 'purge');
        if (!silent && statusMsgId) {
          await updateProgress(errHtml, true);
        } else {
          await this.sendMessage(chatId, errHtml, true, threadId).catch(() => {});
        }
        return;
      }

      if (!silent) {
        let summaryHtml = '';
        if (cancelled) {
          summaryHtml = escapeHtml(
            `Purge stopped! Processed ~${scannedIds.toLocaleString('en-IN')} IDs` +
              (mtprotoDeleted > 0 ? ` and ${mtprotoDeleted.toLocaleString('en-IN')} older messages via MTProto.` : '.')
          );
        } else if (stoppedAt48hWall) {
          const mtStatus = getMtprotoConfigStatus();
          summaryHtml = formatPurge48hLimitSummaryHtml({
            scannedIds,
            skippedTooOld,
            mtprotoConfigured: mtStatus.configured,
            mtprotoDetails: {
              hasApiId: mtStatus.hasApiId,
              hasApiHash: mtStatus.hasApiHash,
              hasSession: mtStatus.hasSession,
            },
            mtprotoError,
          });
        } else if (handedOffToMtproto) {
          summaryHtml = escapeHtml(
            `Purge complete! Swept ~${scannedIds.toLocaleString('en-IN')} recent IDs and deleted ${mtprotoDeleted.toLocaleString('en-IN')} older message(s).`
          );
        } else if (skippedTooOld > 0) {
          summaryHtml = escapeHtml(
            `Purge complete! Processed ~${scannedIds.toLocaleString('en-IN')} IDs (${skippedTooOld.toLocaleString('en-IN')} message(s) older than 48h could not be deleted by Telegram Bot API).`
          );
        } else {
          summaryHtml = escapeHtml(`Purge complete! Cleaned ${scannedIds.toLocaleString('en-IN')} message ID(s).`);
        }

        if (statusMsgId) {
          await updateProgress(summaryHtml, true);
          if (!cancelled && !stoppedAt48hWall && skippedTooOld === 0 && !mtprotoError) {
            setTimeout(() => {
              void this.tgCall('deleteMessage', {
                chat_id: chatId,
                message_id: statusMsgId,
              }).catch(() => {});
            }, 9000);
          }
        } else {
          const sentId = await this.sendMessage(chatId, summaryHtml, true, threadId).catch(() => null);
          if (sentId && !cancelled && !stoppedAt48hWall && skippedTooOld === 0 && !mtprotoError) {
            setTimeout(() => {
              void this.tgCall('deleteMessage', {
                chat_id: chatId,
                message_id: sentId,
              }).catch(() => {});
            }, 9000);
          }
        }
      }
    } catch (err) {
      console.error('[TelegramBridge] runPurgeSlice error:', err);
      if (!silent && statusMsgId) {
        await updateProgress(
          escapeHtml(`Purge interrupted: ${err instanceof Error ? err.message : 'Unexpected error'}`),
          true
        );
      }
    } finally {
      if (!keepLockOnExit && this.activePurgeRuns.get(chatId)?.runId === runId) {
        this.activePurgeRuns.delete(chatId);
        this.cancelledPurgeChats.delete(chatId);
      }
    }
  }

  public async continueStreamingPurge(rawPayload: unknown): Promise<void> {
    if (!this.token || !rawPayload || typeof rawPayload !== 'object') return;
    const p = rawPayload as Partial<PurgeContinuationPayload>;
    if (
      typeof p.runId !== 'string' ||
      !p.runId ||
      typeof p.chatId !== 'number' ||
      typeof p.startId !== 'number' ||
      typeof p.currentEndId !== 'number' ||
      typeof p.totalIds !== 'number' ||
      typeof p.hop !== 'number' ||
      p.hop > 500 ||
      p.currentEndId < p.startId
    ) {
      return;
    }

    await this.ensureBotIdentity();
    this.activePurgeRuns.set(p.chatId, { runId: p.runId, lastTickAt: Date.now() });

    const payload: PurgeContinuationPayload = {
      runId: p.runId,
      chatId: p.chatId,
      threadId: typeof p.threadId === 'number' ? p.threadId : undefined,
      startId: p.startId,
      currentEndId: p.currentEndId,
      totalIds: p.totalIds,
      statusMsgId: typeof p.statusMsgId === 'number' ? p.statusMsgId : null,
      silent: Boolean(p.silent),
      isAll: Boolean(p.isAll),
      scannedSoFar: typeof p.scannedSoFar === 'number' ? p.scannedSoFar : 0,
      skippedTooOld: typeof p.skippedTooOld === 'number' ? p.skippedTooOld : 0,
      mtprotoDeleted: typeof p.mtprotoDeleted === 'number' ? p.mtprotoDeleted : 0,
      useMtprotoDirect: Boolean(p.useMtprotoDirect),
      hop: p.hop,
    };

    await this.runPurgeSlice(payload, 22_000);
  }

  private async getChatMemberChecked(
    chatId: number,
    userId: number
  ): Promise<{ member: TgChatMember | null; definitelyNotParticipant: boolean }> {
    try {
      const member = await this.tgCall<TgChatMember>('getChatMember', {
        chat_id: chatId,
        user_id: userId,
      });
      return { member, definitelyNotParticipant: false };
    } catch (err) {
      const upper = (err instanceof Error ? err.message : '').toUpperCase();
      const definitelyNotParticipant =
        upper.includes('USER_NOT_PARTICIPANT') ||
        upper.includes('USER_ID_INVALID') ||
        upper.includes('USER NOT FOUND') ||
        upper.includes('PARTICIPANT_ID_INVALID');
      return { member: null, definitelyNotParticipant };
    }
  }

  private async getChatMemberSafe(chatId: number, userId: number): Promise<TgChatMember | null> {
    const res = await this.getChatMemberChecked(chatId, userId);
    return res.member;
  }

  private async isUserAdmin(
    msg: TgMessage,
    userId?: number,
    requiredRight?: BotPermissionKey
  ): Promise<boolean> {
    if (msg.chat.type === 'private') return true;
    if (msg.sender_chat && msg.sender_chat.id === msg.chat.id && userId === undefined) {
      return true;
    }
    const targetId = userId ?? msg.from?.id;
    if (!targetId) return false;
    if (targetId === 1087968824) return true;
    const member = await this.getChatMemberSafe(msg.chat.id, targetId);
    if (!member) return false;
    if (member.status === 'creator') return true;
    if (member.status !== 'administrator') return false;
    if (requiredRight) {
      return Boolean(member[requiredRight]);
    }
    return true;
  }

  private async getBotMember(chatId: number): Promise<TgChatMember | null> {
    return this.getChatMemberSafe(chatId, this.botId);
  }

  private getRealReplyMessage(msg: TgMessage): TgMessage | null {
    const rMsg = msg.reply_to_message;
    if (!rMsg) return null;
    if (rMsg.forum_topic_created !== undefined) return null;
    if (msg.message_thread_id && rMsg.message_id === msg.message_thread_id) return null;
    return rMsg;
  }

  private async resolveTargetContext(
    msg: TgMessage,
    args: string[]
  ): Promise<{
    member: GroupMember | null;
    liveCm: TgChatMember | null;
    numericUserId?: number | null;
    resolvedFromReply: boolean;
    remainingArgs: string[];
    error?: string;
  }> {
    const chatId = msg.chat.id;
    const realReply = this.getRealReplyMessage(msg);
    if (realReply) {
      const rMsg = realReply;
      if (rMsg.sender_chat && (!rMsg.from || SYSTEM_TG_ACCOUNT_IDS.has(rMsg.from.id))) {
        return {
          member: null,
          liveCm: null,
          resolvedFromReply: true,
          remainingArgs: args,
          error: 'Cannot target anonymous admin or linked channel posts.',
        };
      }
      if (rMsg.from) {
        const u = rMsg.from;
        if (SYSTEM_TG_ACCOUNT_IDS.has(u.id)) {
          return {
            member: null,
            liveCm: null,
            resolvedFromReply: true,
            remainingArgs: args,
            error: 'Cannot target anonymous admin or Telegram system accounts.',
          };
        }
        const liveCm = await this.getChatMemberSafe(chatId, u.id);
        const member = botDb.upsertMember({
          chatId,
          userId: u.id,
          username: u.username ?? null,
          fullName: formatFullName(u),
          role: liveCm ? mapTgStatusToRole(liveCm.status) : undefined,
          isBot: u.is_bot,
          isActive: liveCm ? liveCm.status !== 'left' && liveCm.status !== 'kicked' : true,
        });
        return { member, liveCm, numericUserId: u.id, resolvedFromReply: true, remainingArgs: args };
      }
    }

    const rawText = msg.text ?? msg.caption ?? '';
    const entities = msg.entities ?? msg.caption_entities ?? [];
    for (const ent of entities) {
      if (ent.type === 'text_mention' && ent.user) {
        const u = ent.user;
        const liveCm = await this.getChatMemberSafe(chatId, u.id);
        const member = botDb.upsertMember({
          chatId,
          userId: u.id,
          username: u.username ?? null,
          fullName: formatFullName(u),
          role: liveCm ? mapTgStatusToRole(liveCm.status) : undefined,
          isBot: u.is_bot,
          isActive: liveCm ? liveCm.status !== 'left' && liveCm.status !== 'kicked' : true,
        });
        const tail = rawText.slice(ent.offset + ent.length).trim();
        return {
          member,
          liveCm,
          numericUserId: u.id,
          resolvedFromReply: false,
          remainingArgs: tail ? tail.split(/\s+/) : [],
        };
      }
    }

    const members = botDb.getMembers(chatId);
    const res = resolveTargetWithArgs(args, null, members, { botUsername: this.botUsername });
    if (res.member) {
      const liveCm = await this.getChatMemberSafe(chatId, res.member.user_id);
      const member = liveCm
        ? botDb.upsertMember({
            chatId,
            userId: liveCm.user.id,
            username: liveCm.user.username ?? null,
            fullName: formatFullName(liveCm.user),
            role: mapTgStatusToRole(liveCm.status),
            isBot: liveCm.user.is_bot,
            isActive: liveCm.status !== 'left' && liveCm.status !== 'kicked',
          })
        : res.member;
      return { member, liveCm, numericUserId: member.user_id, resolvedFromReply: false, remainingArgs: res.remainingArgs };
    }

    if (res.numericUserId !== null) {
      if (SYSTEM_TG_ACCOUNT_IDS.has(res.numericUserId)) {
        return {
          member: null,
          liveCm: null,
          resolvedFromReply: false,
          remainingArgs: res.remainingArgs,
          error: 'Cannot target anonymous admin or Telegram system accounts.',
        };
      }
      const cm = await this.getChatMemberSafe(chatId, res.numericUserId);
      if (cm) {
        const member = botDb.upsertMember({
          chatId,
          userId: cm.user.id,
          username: cm.user.username ?? null,
          fullName: formatFullName(cm.user),
          role: mapTgStatusToRole(cm.status),
          isBot: cm.user.is_bot,
          isActive: cm.status !== 'left' && cm.status !== 'kicked',
        });
        return { member, liveCm: cm, numericUserId: cm.user.id, resolvedFromReply: false, remainingArgs: res.remainingArgs };
      }

      // User may not currently be in the group (e.g. pre-ban or post-leave unban by numeric ID)
      const chatUser = await this.tgCall<{
        id?: number;
        type?: string;
        username?: string;
        first_name?: string;
        last_name?: string;
      }>('getChat', { chat_id: res.numericUserId }).catch(() => null);
      const resolvedName =
        chatUser && (chatUser.first_name || chatUser.last_name || chatUser.username)
          ? [chatUser.first_name, chatUser.last_name].filter(Boolean).join(' ').trim() ||
            chatUser.username ||
            `User ${res.numericUserId}`
          : `User ${res.numericUserId}`;
      const stubMember = botDb.upsertMember({
        chatId,
        userId: res.numericUserId,
        username: chatUser?.username ?? null,
        fullName: resolvedName,
        role: 'member',
        isBot: false,
        isActive: false,
      });
      return {
        member: stubMember,
        liveCm: null,
        numericUserId: res.numericUserId,
        resolvedFromReply: false,
        remainingArgs: res.remainingArgs,
      };
    }

    if (res.mentionUsername) {
      const targetHandle = res.mentionUsername.toLowerCase();
      const buildMemberFromUser = async (params: {
        userId: number;
        username?: string | null;
        fullName: string;
        isBot?: boolean;
        fallbackRole?: MemberRole;
      }) => {
        const liveCm = await this.getChatMemberSafe(chatId, params.userId);
        const member = botDb.upsertMember({
          chatId,
          userId: liveCm ? liveCm.user.id : params.userId,
          username: liveCm ? liveCm.user.username ?? params.username ?? res.mentionUsername : params.username ?? res.mentionUsername,
          fullName: liveCm ? formatFullName(liveCm.user) : params.fullName,
          role: liveCm ? mapTgStatusToRole(liveCm.status) : params.fallbackRole,
          isBot: liveCm ? liveCm.user.is_bot : Boolean(params.isBot),
          isActive: liveCm ? liveCm.status !== 'left' && liveCm.status !== 'kicked' : true,
        });
        return { member, liveCm, numericUserId: member.user_id, resolvedFromReply: false, remainingArgs: res.remainingArgs };
      };

      const globalMatch = botDb.findMemberByUsernameGlobal(targetHandle);
      if (globalMatch) {
        return await buildMemberFromUser({
          userId: globalMatch.user_id,
          username: globalMatch.username,
          fullName: globalMatch.full_name,
          isBot: globalMatch.is_bot,
        });
      }

      // 1. Refresh group admins (Bot API returns all admins + usernames even after restart)
      const lastAdminSync = this.adminSyncAtByChat.get(chatId) ?? 0;
      if (Date.now() - lastAdminSync > 60_000) {
        this.adminSyncAtByChat.set(chatId, Date.now());
        await this.syncAdmins(chatId).catch(() => {});
        const refreshedAdmin = botDb
          .getMembers(chatId)
          .find((m) => (m.username ?? '').toLowerCase() === targetHandle);
        if (refreshedAdmin) {
          return await buildMemberFromUser({
            userId: refreshedAdmin.user_id,
            username: refreshedAdmin.username,
            fullName: refreshedAdmin.full_name,
            isBot: refreshedAdmin.is_bot,
            fallbackRole: refreshedAdmin.role,
          });
        }
      }

      // 2. Try Telegram Bot API getChat(@username) for public users/bots
      const chatLookup = await this.tgCall<{
        id?: number;
        type?: string;
        username?: string;
        first_name?: string;
        last_name?: string;
      }>('getChat', { chat_id: `@${res.mentionUsername}` }).catch(() => null);
      if (chatLookup && typeof chatLookup.id === 'number' && chatLookup.id > 0 && chatLookup.type === 'private') {
        const displayName =
          [chatLookup.first_name, chatLookup.last_name].filter(Boolean).join(' ').trim() ||
          chatLookup.username ||
          res.mentionUsername;
        return await buildMemberFromUser({
          userId: chatLookup.id,
          username: chatLookup.username ?? res.mentionUsername,
          fullName: displayName,
        });
      }

      // 3. Try live MTProto resolution (participant search + history + global @username lookup)
      let mtprotoError: string | null = null;
      const mtConfigured = isMtprotoConfigured();
      if (mtConfigured) {
        const mtLookup = await resolveUsernameMtproto(chatId, res.mentionUsername);
        if (mtLookup.ok && mtLookup.user) {
          return await buildMemberFromUser({
            userId: mtLookup.user.userId,
            username: mtLookup.user.username ?? res.mentionUsername,
            fullName: mtLookup.user.fullName,
            isBot: mtLookup.user.isBot,
            fallbackRole: mtLookup.user.role,
          });
        }
        mtprotoError = mtLookup.error ?? null;
      }

      return {
        member: null,
        liveCm: null,
        resolvedFromReply: false,
        remainingArgs: res.remainingArgs,
        error: formatUnresolvedTargetError({
          username: res.mentionUsername,
          mtprotoConfigured: mtConfigured,
          mtprotoError,
        }),
      };
    }

    return { member: null, liveCm: null, resolvedFromReply: false, remainingArgs: args };
  }

  private async resolveTarget(msg: TgMessage, args: string[]): Promise<GroupMember | null> {
    return (await this.resolveTargetContext(msg, args)).member;
  }

  private verifyTarget(
    msg: TgMessage,
    action: ModerationAction,
    targetCtx: { member: GroupMember | null; liveCm: TgChatMember | null; error?: string }
  ): { ok: boolean; reasonHtml?: string; ownerLocked?: boolean } {
    if (targetCtx.error) {
      return { ok: false, reasonHtml: escapeHtml(targetCtx.error) };
    }
    const target = targetCtx.member;
    if (!target) {
      return { ok: false, reasonHtml: `Reply to a user or provide @username/ID to ${escapeHtml(action)}.` };
    }
    if ((action === 'mute' || action === 'unmute' || action === 'promote' || action === 'demote') && msg.chat.type !== 'supergroup') {
      return {
        ok: false,
        reasonHtml: `<code>/${escapeHtml(action)}</code> requires the group to be upgraded to a Telegram Supergroup.`,
      };
    }
    const validation = validateModerationTarget({
      action,
      actorId: msg.from?.id ?? null,
      botId: this.botId,
      targetId: target.user_id,
      targetName: target.full_name,
      targetStatus: targetCtx.liveCm?.status ?? (target.role === 'owner' ? 'creator' : target.role === 'administrator' ? 'administrator' : null),
      targetIsBot: targetCtx.liveCm?.user.is_bot ?? target.is_bot,
      targetCanBeEdited: targetCtx.liveCm?.can_be_edited ?? null,
    });
    if (!validation.allowed) {
      return {
        ok: false,
        ownerLocked: validation.ownerLocked,
        reasonHtml: validation.reason ? escapeHtml(validation.reason) : undefined,
      };
    }
    return { ok: true };
  }

  private async checkModReady(
    msg: TgMessage,
    commandName: string,
    requiredBotRights: BotPermissionKey[] = ['can_restrict_members'],
    requiredActorRight?: BotPermissionKey
  ): Promise<TgChatMember | null> {
    if (msg.chat.type !== 'group' && msg.chat.type !== 'supergroup') {
      await this.reply(msg.chat.id, msg.message_id, 'This command works only in groups.', false, msg.message_thread_id);
      return null;
    }
    if (!(await this.isUserAdmin(msg))) {
      await this.reply(msg.chat.id, msg.message_id, 'You must be a group admin to use this command.', false, msg.message_thread_id);
      return null;
    }
    if (requiredActorRight && !(await this.isUserAdmin(msg, undefined, requiredActorRight))) {
      await this.reply(
        msg.chat.id,
        msg.message_id,
        `You lack the required admin permission for /${escapeHtml(commandName)}.`,
        true,
        msg.message_thread_id
      );
      return null;
    }
    const botMember = await this.getBotMember(msg.chat.id);
    const check = evaluateBotAdminPermissions(botMember, requiredBotRights, commandName);
    if (!check.ok) {
      await this.reply(msg.chat.id, msg.message_id, check.debugHtml, true, msg.message_thread_id);
      return null;
    }
    return botMember;
  }

  private async handleMessage(msg: TgMessage): Promise<void> {
    const chatId = msg.chat.id;
    const threadId = msg.message_thread_id;
    const isGroup = msg.chat.type === 'group' || msg.chat.type === 'supergroup';
    this.recordRecentChatMessage(chatId, msg);
    if (isGroup) {
      botDb.ensureGroup(chatId, msg.chat.title);
      if (msg.poll?.id) {
        this.pollChatMap.set(msg.poll.id, chatId);
        if (this.pollChatMap.size > 200) {
          const oldest = this.pollChatMap.keys().next().value;
          if (oldest !== undefined) this.pollChatMap.delete(oldest);
        }
      }
    }

    if (msg.new_chat_members?.length) {
      const settings = botDb.getGroupSettings(chatId);
      for (const member of msg.new_chat_members) {
        const fullName = formatFullName(member);
        botDb.upsertMember({
          chatId,
          userId: member.id,
          username: member.username ?? null,
          fullName,
          isBot: member.is_bot,
          isActive: true,
        });
        if (member.id === this.botId) {
          await this.syncAdmins(chatId);
          if (this.shouldSendWelcomeOnce(chatId, this.botId)) {
            await this.reply(
              chatId,
              msg.message_id,
              escapeHtml(formatBotGroupAddedGreeting(msg.chat.title)),
              true,
              threadId
            );
          }
          continue;
        }
        if (settings.welcome_enabled && !member.is_bot && this.shouldSendWelcomeOnce(chatId, member.id)) {
          const welcomeHtml = renderWelcomeMessage(
            settings.welcome_text,
            { user_id: member.id, full_name: fullName, username: member.username ?? null },
            msg.chat.title || 'this group',
            'html'
          );
          await this.reply(chatId, msg.message_id, welcomeHtml, true, threadId);
        }
      }
      return;
    }

    if (msg.left_chat_member && isGroup) {
      botDb.setMemberActive(chatId, msg.left_chat_member.id, false);
      return;
    }

    if (msg.from && isGroup) {
      botDb.upsertMember({
        chatId,
        userId: msg.from.id,
        username: msg.from.username ?? null,
        fullName: formatFullName(msg.from),
        isBot: msg.from.is_bot,
        isActive: true,
        incrementMsg: true,
      });
    }

    const passiveReply = this.getRealReplyMessage(msg);
    if (passiveReply?.from && isGroup && !passiveReply.from.is_bot) {
      const ru = passiveReply.from;
      botDb.upsertMember({
        chatId,
        userId: ru.id,
        username: ru.username ?? null,
        fullName: formatFullName(ru),
        isBot: false,
        isActive: true,
      });
    }

    if (isGroup) {
      const extraUsers: TgUser[] = [];
      if (msg.forward_from && !msg.forward_from.is_bot) extraUsers.push(msg.forward_from);
      if (msg.forward_origin?.sender_user && !msg.forward_origin.sender_user.is_bot) {
        extraUsers.push(msg.forward_origin.sender_user);
      }
      if (passiveReply?.forward_from && !passiveReply.forward_from.is_bot) extraUsers.push(passiveReply.forward_from);
      if (passiveReply?.forward_origin?.sender_user && !passiveReply.forward_origin.sender_user.is_bot) {
        extraUsers.push(passiveReply.forward_origin.sender_user);
      }
      if (msg.pinned_message?.from && !msg.pinned_message.from.is_bot) extraUsers.push(msg.pinned_message.from);
      if (msg.pinned_message?.reply_to_message?.from && !msg.pinned_message.reply_to_message.from.is_bot) {
        extraUsers.push(msg.pinned_message.reply_to_message.from);
      }
      for (const ent of [
        ...(msg.entities ?? []),
        ...(msg.caption_entities ?? []),
        ...(passiveReply?.entities ?? []),
        ...(passiveReply?.caption_entities ?? []),
      ]) {
        if (ent.type === 'text_mention' && ent.user && !ent.user.is_bot) {
          extraUsers.push(ent.user);
        }
      }
      for (const eu of extraUsers) {
        botDb.upsertMember({
          chatId,
          userId: eu.id,
          username: eu.username ?? null,
          fullName: formatFullName(eu),
          isBot: false,
          isActive: true,
        });
      }
    }

    const rawText = (msg.text || msg.caption || '').trim();
    const parsed = parseCommand(rawText);

    if (parsed) {
      this.lastEvent = `Command /${parsed.command} in ${msg.chat.title || msg.chat.type} (${chatId})`;
      const cmd = parsed.command;
      switch (cmd) {
        case 'start': {
          await this.reply(
            chatId,
            msg.message_id,
            `Hello! I am <b>${escapeHtml(this.botFirstName)}</b>\n\n` +
              `I specialize in <b>CA Foundation, CA Intermediate &amp; CA Final</b> guidance (text, voice, images &amp; PDFs), ` +
              `<b>Doubt Solving &amp; Question Paper Reader</b> (<code>/solve</code> or <code>/doubt</code>), ` +
              `<b>Strict ICAI Answer Sheet Checking</b> (<code>/check</code> — highlights every major &amp; tiny mistake), ` +
              `<b>Bilingual Dictionary</b> (<code>/dict</code> in English, Hindi &amp; Hinglish), ` +
              `<b>Rose-style Group Management</b>, <b>Tag All</b>, and <b>Live Weather</b>!\n\n` +
              `Send an image/PDF or tag <code>@${escapeHtml(this.botUsername)}</code> with any doubt/question, or send /help.`,
            true,
            threadId
          );
          return;
        }
        case 'help': {
          await this.reply(
            chatId,
            msg.message_id,
            `<b>Bot Command Guide</b>\n\n` +
              `<b>CA Foundation, Inter &amp; Final Guider:</b>\n` +
              `• Mention <code>@${escapeHtml(this.botUsername)}</code> with text, audio/voice, photo, or PDF\n` +
              `• Reply to a voice/photo/PDF with <code>@${escapeHtml(this.botUsername)}</code>\n\n` +
              `<b>Image / PDF Doubt Solver &amp; Strict ICAI Checker:</b>\n` +
              `• <code>/solve [doubt]</code> (or <code>/doubt</code>, <code>/read</code>) — Send or reply to any question/notes image or PDF to read it &amp; solve your doubt step-by-step in English, Hindi, or Hinglish\n` +
              `• <code>/check [notes]</code> (or <code>/evaluate</code>, <code>/icai</code>) — Send or reply to an answer sheet photo/PDF for strict ICAI marking highlighting every big &amp; small mistake\n\n` +
              `<b>Dictionary (English / Hindi / Hinglish):</b>\n` +
              `• <code>/mean &lt;word&gt;</code>, <code>/meaning</code>, <code>/define</code>, <code>/dict</code> — Word meaning (only when asked explicitly)\n\n` +
              `<b>Tag All &amp; Announcements (Admins):</b>\n` +
              `• /tag5 [note] — Purple-style 5-per-msg tag (triggers push buzz for every member)\n` +
              `• /taghidden [note] — Clean hidden-ping 5-per-msg tag (no name spam)\n` +
              `• /tagall [note] — Pack tracked members into minimal messages\n` +
              `• /stoptag — Stop an ongoing /tag5 or /tagall batch\n` +
              `• /tagsetup — Post 1-tap button so silent members can register\n` +
              `• /in — Register yourself for tag alerts\n` +
              `• /notifyall &lt;msg&gt; — Loud-pin alert to notify 100% of members\n` +
              `• /tagexport | /tagimport — Free backup/restore of member list\n` +
              `• /syncmembers — Sync all group members (via free my.telegram.org session if configured)\n\n` +
              `<b>Moderation (Admins):</b>\n` +
              `• /ban | /tban &lt;time&gt; | /unban | /kick\n` +
              `• /mute [30m|2h|1d] | /tmute &lt;time&gt; | /unmute\n` +
              `• /promote [title] | /demote\n` +
              `• /warn | /warns | /resetwarns | /del\n` +
              `• /purge [count|all] | /spurge [count|all] | /stoppurge (unlimited bulk purge)\n` +
              `• /pin | /unpin | /adminlist\n` +
              `• /setwelcome &lt;text&gt; | /welcome on|off\n` +
              `• /setrules &lt;text&gt; | /rules\n\n` +
              `<b>WordSeek Game (3–13 Letter Wordle):</b>\n` +
              `• /new [3-13] | /new3 … /new13 — Start a word game\n` +
              `• /end — End game (Admin/Starter or 3-vote)\n` +
              `• /daily | /pausedaily — Daily 6-try WordSeek challenge (DM)\n` +
              `• /leaderboard [global|group] [today|week|month|all] [3-13]\n` +
              `• /score | /myscore | /allowonlylen 3 5 9 12 (Admin)\n\n` +
              `<b>Info &amp; Weather:</b>\n• /info (Admin) | /weather &lt;city&gt; | /id`,
            true,
            threadId
          );
          return;
        }
        case 'dict':
        case 'mean':
        case 'meaning':
        case 'define': {
          const realReply = this.getRealReplyMessage(msg);
          const lookupText = parsed.rawArgs || (realReply?.text || realReply?.caption || '').trim();
          if (!lookupText) {
            await this.reply(
              chatId,
              msg.message_id,
              'Usage: <code>/mean &lt;word&gt;</code> or <code>/dict &lt;word&gt;</code> (e.g. <code>/mean indemnity</code>, <code>/meaning ephemeral in hindi</code>, <code>/define estoppel</code>).',
              true,
              threadId
            );
            return;
          }
          await this.tgCall('sendChatAction', {
            chat_id: chatId,
            action: 'typing',
            ...(threadId ? { message_thread_id: threadId } : {}),
          }).catch(() => {});
          try {
            const dictRes = await withTimeout(
              lookupDictionaryWord({ query: lookupText }),
              55000,
              'Dictionary lookup'
            );
            const sentMsgId = await this.replyRichMarkdown(chatId, msg.message_id, dictRes.entry, threadId);
            if (sentMsgId) {
              botDb.markBotCaMessage(chatId, sentMsgId);
            }
          } catch (dictErr) {
            const errMsg = dictErr instanceof Error ? dictErr.message : 'Dictionary lookup failed.';
            await this.reply(chatId, msg.message_id, errMsg, false, threadId).catch(() => {});
          }
          return;
        }
        case 'check':
        case 'evaluate':
        case 'icai':
        case 'solve':
        case 'doubt':
        case 'read': {
          await this.handleDocumentOrCheckCommand(
            cmd as 'check' | 'evaluate' | 'icai' | 'solve' | 'doubt' | 'read',
            parsed.rawArgs,
            msg,
            chatId,
            threadId
          );
          return;
        }
        case 'id': {
          const realReply = this.getRealReplyMessage(msg);
          if (parsed.args.length > 0 || realReply) {
            const targetCtx = await this.resolveTargetContext(msg, parsed.args);
            if (targetCtx.error) {
              await this.reply(chatId, msg.message_id, escapeHtml(targetCtx.error), true, threadId);
              return;
            }
            if (targetCtx.member) {
              await this.reply(
                chatId,
                msg.message_id,
                `<b>Chat ID:</b> <code>${chatId}</code>\n<b>User ID:</b> <code>${targetCtx.member.user_id}</code> (${mentionHtml(targetCtx.member.user_id, targetCtx.member.full_name)})`,
                true,
                threadId
              );
              return;
            }
            if (targetCtx.numericUserId !== null) {
              await this.reply(
                chatId,
                msg.message_id,
                `<b>Chat ID:</b> <code>${chatId}</code>\n<b>User ID:</b> <code>${targetCtx.numericUserId}</code>`,
                true,
                threadId
              );
              return;
            }
          }
          const target = realReply?.from ?? msg.from;
          if (!target) return;
          await this.reply(
            chatId,
            msg.message_id,
            `<b>Chat ID:</b> <code>${chatId}</code>\n<b>User ID:</b> <code>${target.id}</code> (${mentionHtml(target.id, formatFullName(target))})`,
            true,
            threadId
          );
          return;
        }
        case 'weather': {
          if (!parsed.rawArgs) {
            await this.reply(chatId, msg.message_id, 'Usage: <code>/weather Delhi</code>', true, threadId);
            return;
          }
          try {
            const wx = await fetchWeatherForCity(parsed.rawArgs);
            const html =
              `<b>Weather in ${escapeHtml(wx.place)}</b>\n` +
              `• Condition: ${escapeHtml(wx.condition)}\n` +
              `• Temperature: <b>${wx.temperatureC}°C</b> (Feels like ${wx.apparentTemperatureC}°C)\n` +
              `• Min / Max: ${wx.minTempC}°C / ${wx.maxTempC}°C\n` +
              `• Humidity: ${wx.humidityPct}%\n` +
              `• Wind: ${wx.windKmh} km/h`;
            await this.reply(chatId, msg.message_id, html, true, threadId);
          } catch (err) {
            await this.reply(chatId, msg.message_id, err instanceof Error ? err.message : 'Weather lookup failed.', false, threadId);
          }
          return;
        }
        case 'tagall':
        case 'all':
        case 'everyone': {
          if (!isGroup) {
            await this.reply(chatId, msg.message_id, 'This command can only be used in groups.', false, threadId);
            return;
          }
          if (!(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only group admins can use /tagall.', false, threadId);
            return;
          }

          if (this.activeTagChats.has(chatId)) {
            await this.reply(chatId, msg.message_id, 'A tag batch is already running in this group. Send /stoptag to cancel it first.', false, threadId);
            return;
          }
          this.activeTagChats.add(chatId);
          this.cancelledTagChats.delete(chatId);
          try {
            const [botMember, chatMemberCount] = await Promise.all([
              this.getBotMember(chatId),
              this.tgCall<number>('getChatMemberCount', { chat_id: chatId }).catch(() => null),
              this.syncAdmins(chatId),
            ]);
            const mtprotoDiagnostic = await this.ensureMtprotoSyncedOnce(chatId, chatMemberCount);
            const botIsAdmin = botMember?.status === 'administrator' || botMember?.status === 'creator';

            const members = botDb.getMembers(chatId);
            const chunked = buildTagAllChunks(members, parsed.rawArgs);
            const replyTargetId = this.getRealReplyMessage(msg)?.message_id ?? msg.message_id;
            const coverageNote = formatTagAllCoverageNoteHtml({
              taggedCount: chunked.totalCount,
              chunkCount: chunked.chunkCount,
              chatMemberCount,
              botIsAdmin,
              canReadAllGroupMessages: this.canReadAllGroupMessages,
              mtprotoDiagnostic,
            });

            for (let i = 0; i < chunked.chunks.length; i++) {
              if (this.cancelledTagChats.has(chatId)) {
                this.cancelledTagChats.delete(chatId);
                await this.sendMessage(chatId, 'Tagging stopped.', false, threadId).catch(() => {});
                return;
              }
              const chunk = chunked.chunks[i];
              const isLast = i === chunked.chunks.length - 1;
              let htmlPayload = chunk.htmlText;
              let sendSeparateNote = false;
              if (isLast && coverageNote) {
                if (chunk.text.length + coverageNote.length <= 4050) {
                  htmlPayload = chunk.htmlText + coverageNote;
                } else {
                  sendSeparateNote = true;
                }
              }
              if (i > 0) {
                const delayMs = computeAntiSpamTagDelayMs(i, chunked.chunks.length);
                await new Promise((r) => setTimeout(r, delayMs));
                if (this.cancelledTagChats.has(chatId)) {
                  this.cancelledTagChats.delete(chatId);
                  await this.sendMessage(chatId, 'Tagging stopped.', false, threadId).catch(() => {});
                  return;
                }
              }
              try {
                await this.sendHtmlAtomic(chatId, htmlPayload, i === 0 ? replyTargetId : undefined, threadId);
              } catch (chunkErr) {
                console.error(`[TelegramBridge] /tagall chunk ${i + 1}/${chunked.chunks.length} failed:`, chunkErr);
              }
              if (sendSeparateNote && coverageNote) {
                await this.sendHtmlAtomic(chatId, coverageNote.trim(), undefined, threadId).catch(() => {});
              }
            }
          } finally {
            this.activeTagChats.delete(chatId);
          }
          return;
        }
        case 'tag5':
        case 'tagbuzz':
        case 'purple':
        case 'taghidden':
        case 'tagdot': {
          if (!isGroup) {
            await this.reply(chatId, msg.message_id, 'This command can only be used in groups.', false, threadId);
            return;
          }
          if (!(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, `Only group admins can use /${escapeHtml(cmd)}.`, true, threadId);
            return;
          }

          let style: 'visible' | 'hidden' =
            cmd === 'taghidden' || cmd === 'tagdot' ? 'hidden' : 'visible';
          let noteText = parsed.rawArgs;
          if (style === 'visible' && parsed.args[0]) {
            const first = parsed.args[0].toLowerCase();
            if (first === 'dot' || first === 'hidden' || first === 'clean') {
              style = 'hidden';
              noteText = parsed.args.slice(1).join(' ');
            }
          }

          if (this.activeTagChats.has(chatId)) {
            await this.reply(chatId, msg.message_id, 'A tag batch is already running in this group. Send /stoptag to cancel it first.', false, threadId);
            return;
          }
          this.activeTagChats.add(chatId);
          this.cancelledTagChats.delete(chatId);
          try {
            const [botMember, chatMemberCount] = await Promise.all([
              this.getBotMember(chatId),
              this.tgCall<number>('getChatMemberCount', { chat_id: chatId }).catch(() => null),
              this.syncAdmins(chatId),
            ]);
            const mtprotoDiagnostic = await this.ensureMtprotoSyncedOnce(chatId, chatMemberCount);
            const botIsAdmin = botMember?.status === 'administrator' || botMember?.status === 'creator';

            const members = botDb.getMembers(chatId);
            const chunked = buildTagFiveChunks(members, noteText, style);
            const replyTargetId = this.getRealReplyMessage(msg)?.message_id ?? msg.message_id;

            for (let i = 0; i < chunked.chunks.length; i++) {
              if (this.cancelledTagChats.has(chatId)) {
                this.cancelledTagChats.delete(chatId);
                await this.sendMessage(chatId, 'Tagging stopped.', false, threadId).catch(() => {});
                return;
              }
              const chunk = chunked.chunks[i];
              if (i > 0) {
                const delayMs = computeAntiSpamTagDelayMs(i, chunked.chunks.length);
                await new Promise((r) => setTimeout(r, delayMs));
                if (this.cancelledTagChats.has(chatId)) {
                  this.cancelledTagChats.delete(chatId);
                  await this.sendMessage(chatId, 'Tagging stopped.', false, threadId).catch(() => {});
                  return;
                }
              }
              try {
                await this.sendHtmlAtomic(chatId, chunk.htmlText, i === 0 ? replyTargetId : undefined, threadId);
              } catch (chunkErr) {
                console.error(`[TelegramBridge] /tag5 chunk ${i + 1}/${chunked.chunks.length} failed:`, chunkErr);
              }
            }

            if (chatMemberCount !== null && chatMemberCount > chunked.totalCount + 1) {
              const note = formatTagAllCoverageNoteHtml({
                taggedCount: chunked.totalCount,
                chunkCount: 1,
                chatMemberCount,
                botIsAdmin,
                canReadAllGroupMessages: this.canReadAllGroupMessages,
                mtprotoDiagnostic,
              });
              if (note) {
                await this.sendHtmlAtomic(chatId, note.trim(), undefined, threadId).catch(() => {});
              }
            }
          } finally {
            this.activeTagChats.delete(chatId);
          }
          return;
        }
        case 'stoptag':
        case 'canceltag': {
          if (!isGroup || !(await this.isUserAdmin(msg))) {
            return;
          }
          this.cancelledTagChats.add(chatId);
          await this.reply(chatId, msg.message_id, 'Stopping active tag batch...', false, threadId);
          return;
        }
        case 'tagexport': {
          if (!isGroup || !(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only group admins can export tracked members.', false, threadId);
            return;
          }
          await this.syncAdmins(chatId);
          const members = botDb.getMembers(chatId);
          const json = formatTagExportJson(members);
          const count = JSON.parse(json).length;
          if (count === 0) {
            await this.reply(chatId, msg.message_id, 'No active members tracked yet to export.', false, threadId);
            return;
          }
          if (json.length <= 3600) {
            await this.reply(
              chatId,
              msg.message_id,
              `<b>Tracked Members Backup (${count})</b>\nReply <code>/tagimport</code> to this message anytime after a restart to restore everyone:\n<pre>${escapeHtml(json)}</pre>`,
              true,
              threadId
            );
          } else {
            const chunks = chunkTelegramText(json, 3500);
            for (let i = 0; i < chunks.length; i++) {
              await this.sendHtmlAtomic(
                chatId,
                `<b>Tracked Members Backup (${count}) Part ${i + 1}/${chunks.length}</b>\nReply <code>/tagimport</code> to restore:\n<pre>${escapeHtml(chunks[i])}</pre>`,
                i === 0 ? msg.message_id : undefined,
                threadId
              );
            }
          }
          return;
        }
        case 'tagimport': {
          if (!isGroup || !(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only group admins can import members.', false, threadId);
            return;
          }
          const realReply = this.getRealReplyMessage(msg);
          const sourceText = realReply ? (realReply.text || realReply.caption || '') : parsed.rawArgs;
          const sourceEntities = realReply
            ? [...(realReply.entities ?? []), ...(realReply.caption_entities ?? [])]
            : [...(msg.entities ?? []), ...(msg.caption_entities ?? [])];
          const records = parseTagImportBackup(sourceText, sourceEntities);
          if (records.length === 0) {
            await this.reply(
              chatId,
              msg.message_id,
              'Reply <code>/tagimport</code> to a <code>/tagexport</code> message or any earlier <code>/tagall</code> / <code>/adminlist</code> message to restore members.',
              true,
              threadId
            );
            return;
          }
          for (const rec of records) {
            botDb.upsertMember({
              chatId,
              userId: rec.userId,
              username: rec.username,
              fullName: rec.fullName,
              isBot: false,
              isActive: true,
            });
          }
          await this.reply(
            chatId,
            msg.message_id,
            `Restored <b>${records.length}</b> group member(s) into /tagall &amp; /tag5 roster.`,
            true,
            threadId
          );
          return;
        }
        case 'syncmembers': {
          if (!isGroup || !(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only group admins can run /syncmembers.', false, threadId);
            return;
          }
          const [chatMemberCount] = await Promise.all([
            this.tgCall<number>('getChatMemberCount', { chat_id: chatId }).catch(() => null),
            this.syncAdmins(chatId),
          ]);
          const cfg = getMtprotoConfigStatus();
          if (!isMtprotoConfigured()) {
            await this.reply(
              chatId,
              msg.message_id,
              `<b>Full Silent-Member Sync Status</b>\n\n` +
                `<b>Live Server Secrets Check:</b>\n` +
                `• <code>TELEGRAM_API_ID</code>: ${cfg.hasApiId ? '✅ Detected' : '❌ Missing/Invalid'}\n` +
                `• <code>TELEGRAM_API_HASH</code>: ${cfg.hasApiHash ? '✅ Detected' : '❌ Missing/Invalid'}\n` +
                `• <code>TELEGRAM_SESSION</code>: ${cfg.hasSession ? '✅ Detected' : '❌ Missing/Invalid'}\n\n` +
                `If you just added these in Settings → Secrets, click <b>Publish</b> so the live webhook server restarts with the new Secrets.\n\n` +
                `<b>Always works free right now:</b>\n` +
                `• <code>/notifyall &lt;msg&gt;</code> — Loud-pins &amp; notifies <b>100% of members</b> immediately\n` +
                `• <code>/tagsetup</code> — 1-tap button so silent members join <code>/tag5</code> &amp; <code>/tagall</code>`,
              true,
              threadId
            );
            return;
          }
          const res = await syncGroupParticipantsMtproto(chatId, chatMemberCount);
          if (!res.ok) {
            await this.reply(chatId, msg.message_id, `Sync error: ${escapeHtml(res.error || 'Unknown error')}`, true, threadId);
            return;
          }
          for (const m of res.members) {
            const existing = botDb.getMember(chatId, m.userId);
            const safeRole =
              existing && (existing.role === 'owner' || existing.role === 'administrator') && m.role === 'member'
                ? existing.role
                : m.role;
            botDb.upsertMember({
              chatId,
              userId: m.userId,
              username: m.username,
              fullName: m.fullName,
              role: safeRole,
              isBot: m.isBot,
              isActive: true,
            });
          }
          const totalTracked = botDb
            .getMembers(chatId)
            .filter((m) => m.is_active && !m.is_bot && !SYSTEM_TG_ACCOUNT_IDS.has(m.user_id)).length;
          this.mtprotoSyncState.set(chatId, {
            syncedAt: Date.now(),
            count: res.members.length,
            diagnostic: res.participantError
              ? `Group hides member list (${res.participantError}); fetched ${res.members.length} from message history. Make TELEGRAM_SESSION account Admin to fetch all silent members.`
              : null,
          });
          const extraNote = res.participantError
            ? `\n\n⚠️ Group has member list hidden or restricted (<code>${escapeHtml(res.participantError)}</code>), so I recovered <b>${res.members.length}</b> member(s) from message history. Make your <code>TELEGRAM_SESSION</code> account an <b>Admin</b> in this group to fetch 100% of silent members.`
            : chatMemberCount && totalTracked < chatMemberCount - 2
              ? `\n\n<i>Note: Telegram counts bots &amp; deleted accounts in total (${chatMemberCount}). Use /tag5 or /tagall now!</i>`
              : '';
          await this.reply(
            chatId,
            msg.message_id,
            `Synced <b>${res.members.length}</b> human member(s) (total ready in roster: <b>${totalTracked}</b>${chatMemberCount ? ` / ${chatMemberCount}` : ''}) for /tag5 &amp; /tagall!${extraNote}`,
            true,
            threadId
          );
          return;
        }
        case 'in': {
          if (!isGroup) {
            await this.reply(chatId, msg.message_id, 'Use /in inside your Telegram group to join /tagall.', false, threadId);
            return;
          }
          if (!msg.from || msg.from.is_bot) return;
          botDb.upsertMember({
            chatId,
            userId: msg.from.id,
            username: msg.from.username ?? null,
            fullName: formatFullName(msg.from),
            isBot: false,
            isActive: true,
          });
          await this.reply(
            chatId,
            msg.message_id,
            `${mentionHtml(msg.from.id, formatFullName(msg.from))} registered for <b>/tagall</b> announcements.`,
            true,
            threadId
          );
          return;
        }
        case 'tagsetup':
        case 'tagbutton': {
          if (!isGroup) {
            await this.reply(chatId, msg.message_id, 'This command can only be used in groups.', false, threadId);
            return;
          }
          if (!(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only group admins can post /tagsetup.', false, threadId);
            return;
          }
          await this.syncAdmins(chatId);
          const count = botDb
            .getMembers(chatId)
            .filter((m) => m.is_active && !m.is_bot && !SYSTEM_TG_ACCOUNT_IDS.has(m.user_id)).length;
          await this.tgCall('sendMessage', {
            chat_id: chatId,
            text:
              `<b>📣 Stay Notified on Group Tags</b>\n\n` +
              `Tap the button below once (or send <code>/in</code>) so <b>/tagall</b> can always tag you in important group updates.`,
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [{ text: `🔔 Count Me In (${count} registered)`, callback_data: 'tagall_join' }],
              ],
            },
            ...(threadId ? { message_thread_id: threadId } : {}),
          });
          return;
        }
        case 'notifyall':
        case 'alertall': {
          if (!(await this.checkModReady(msg, cmd, ['can_pin_messages'], 'can_pin_messages'))) return;
          const realReply = this.getRealReplyMessage(msg);
          let targetPinId: number | null = null;
          if (parsed.rawArgs) {
            const sent = await this.tgCall<{ message_id: number }>('sendMessage', {
              chat_id: chatId,
              text: formatNotifyAllHtml(parsed.rawArgs),
              parse_mode: 'HTML',
              ...(threadId ? { message_thread_id: threadId } : {}),
            });
            targetPinId = sent?.message_id ?? null;
          } else if (realReply) {
            targetPinId = realReply.message_id;
          } else {
            await this.reply(
              chatId,
              msg.message_id,
              `Usage: <code>/notifyall &lt;your announcement&gt;</code> (or reply to an announcement with <code>/notifyall</code>).\nThis pins the message with notifications ON so <b>100% of group members</b> get alerted.`,
              true,
              threadId
            );
            return;
          }

          if (!targetPinId) return;
          try {
            await this.tgCall('pinChatMessage', {
              chat_id: chatId,
              message_id: targetPinId,
              disable_notification: false,
            });
            if (!parsed.rawArgs) {
              await this.reply(chatId, msg.message_id, 'Announcement pinned with loud notification for all members!', false, threadId);
            }
          } catch (pinErr) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('pin', null, pinErr, cmd),
              true,
              threadId
            );
          }
          return;
        }
        case 'adminlist':
        case 'admins': {
          if (!isGroup) {
            await this.reply(chatId, msg.message_id, 'This command works only in groups.', false, threadId);
            return;
          }
          await this.syncAdmins(chatId);
          const admins = await this.tgCall<TgChatMember[]>('getChatAdministrators', { chat_id: chatId });
          const adminLines = admins
            .filter((a) => !a.user.is_bot)
            .map((a) => {
              const badge =
                a.status === 'creator'
                  ? 'Owner 👑'
                  : a.can_be_edited
                    ? 'Admin · Bot-managed ✅'
                    : 'Admin · Owner-promoted 🔒';
              return `• ${mentionHtml(a.user.id, formatFullName(a.user))} (${badge})`;
            });
          const botMember = await this.getBotMember(chatId);
          const botPermSummary = evaluateBotAdminPermissions(
            botMember,
            ['can_delete_messages', 'can_restrict_members', 'can_pin_messages', 'can_promote_members'],
            'adminlist'
          );
          await this.reply(
            chatId,
            msg.message_id,
            `<b>Group Admins (${adminLines.length})</b>\n${adminLines.join('\n') || 'None'}\n\n${botPermSummary.debugHtml}`,
            true,
            threadId
          );
          return;
        }
        case 'info': {
          if (isGroup && !(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only group admins can check member info.', false, threadId);
            return;
          }
          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          if (targetCtx.error) {
            await this.reply(chatId, msg.message_id, escapeHtml(targetCtx.error), true, threadId);
            return;
          }
          const target = targetCtx.member;
          if (!target) {
            await this.reply(
              chatId,
              msg.message_id,
              'Usage: Reply to a user with <code>/info</code> or pass <code>/info @username</code> or <code>/info 123456789</code>.',
              true,
              threadId
            );
            return;
          }
          const settings = botDb.getGroupSettings(chatId);
          const unameDisplay = target.username ? `@${escapeHtml(target.username)}` : 'None';
          await this.reply(
            chatId,
            msg.message_id,
            `<b>User Information</b>\n` +
              `• <b>Name:</b> ${mentionHtml(target.user_id, target.full_name)}\n` +
              `• <b>User ID:</b> <code>${target.user_id}</code>\n` +
              `• <b>Username:</b> ${unameDisplay}\n` +
              `• <b>Group Role:</b> ${escapeHtml(target.role)}\n` +
              `• <b>Is Bot:</b> ${target.is_bot ? 'Yes' : 'No'}\n` +
              `• <b>Warnings:</b> ${target.warns}/${settings.max_warns}\n` +
              `• <b>Tracked Messages:</b> ${target.msg_count}\n` +
              `• <b>First Seen:</b> ${escapeHtml(target.first_seen)}\n` +
              `• <b>Last Seen:</b> ${escapeHtml(target.last_seen)}`,
            true,
            threadId
          );
          return;
        }
        case 'ban':
        case 'tban': {
          if (!(await this.checkModReady(msg, cmd, ['can_restrict_members'], 'can_restrict_members'))) return;
          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          const check = this.verifyTarget(msg, 'ban', targetCtx);
          if (!check.ok || !targetCtx.member) {
            await this.reply(chatId, msg.message_id, check.reasonHtml || 'Cannot ban target.', true, threadId);
            return;
          }
          const target = targetCtx.member;
          const mins = extractMuteMinutes(targetCtx.remainingArgs, targetCtx.resolvedFromReply, target.user_id);
          if (cmd === 'tban' && !mins) {
            await this.reply(
              chatId,
              msg.message_id,
              'Usage: <code>/tban @user &lt;time&gt;</code> (e.g. <code>30m</code>, <code>2h</code>, <code>1d</code>). Use <code>/ban</code> for a permanent ban.',
              true,
              threadId
            );
            return;
          }
          const untilUnix = mins ? Math.floor(Date.now() / 1000) + mins * 60 : undefined;
          try {
            await this.tgCall('banChatMember', {
              chat_id: chatId,
              user_id: target.user_id,
              ...(untilUnix ? { until_date: untilUnix } : {}),
            });
          } catch (banErr) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('ban', mentionHtml(target.user_id, target.full_name), banErr, cmd),
              true,
              threadId
            );
            return;
          }
          botDb.setMemberActive(chatId, target.user_id, false);
          await this.reply(
            chatId,
            msg.message_id,
            `Banned ${mentionHtml(target.user_id, target.full_name)}${mins ? ` for ${mins} min` : ''}.`,
            true,
            threadId
          );
          return;
        }
        case 'unban': {
          if (!(await this.checkModReady(msg, 'unban', ['can_restrict_members'], 'can_restrict_members'))) return;
          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          const check = this.verifyTarget(msg, 'unban', targetCtx);
          if (!check.ok || !targetCtx.member) {
            await this.reply(chatId, msg.message_id, check.reasonHtml || 'Cannot unban target.', true, threadId);
            return;
          }
          const target = targetCtx.member;
          try {
            await this.tgCall('unbanChatMember', {
              chat_id: chatId,
              user_id: target.user_id,
              only_if_banned: true,
            });
          } catch (unbanErr) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('unban', mentionHtml(target.user_id, target.full_name), unbanErr, 'unban'),
              true,
              threadId
            );
            return;
          }
          botDb.setMemberActive(chatId, target.user_id, true);
          await this.reply(chatId, msg.message_id, `Unbanned ${mentionHtml(target.user_id, target.full_name)}.`, true, threadId);
          return;
        }
        case 'kick': {
          if (!(await this.checkModReady(msg, 'kick', ['can_restrict_members'], 'can_restrict_members'))) return;
          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          const check = this.verifyTarget(msg, 'kick', targetCtx);
          if (!check.ok || !targetCtx.member) {
            await this.reply(chatId, msg.message_id, check.reasonHtml || 'Cannot kick target.', true, threadId);
            return;
          }
          const target = targetCtx.member;
          try {
            await this.tgCall('banChatMember', { chat_id: chatId, user_id: target.user_id });
          } catch (kickErr) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('kick', mentionHtml(target.user_id, target.full_name), kickErr, 'kick'),
              true,
              threadId
            );
            return;
          }
          await this.tgCall('unbanChatMember', {
            chat_id: chatId,
            user_id: target.user_id,
            only_if_banned: true,
          }).catch(() => {});
          botDb.setMemberActive(chatId, target.user_id, false);
          await this.reply(chatId, msg.message_id, `Kicked ${mentionHtml(target.user_id, target.full_name)}.`, true, threadId);
          return;
        }
        case 'mute':
        case 'tmute': {
          if (!(await this.checkModReady(msg, cmd, ['can_restrict_members'], 'can_restrict_members'))) return;
          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          const check = this.verifyTarget(msg, 'mute', targetCtx);
          if (!check.ok || !targetCtx.member) {
            await this.reply(chatId, msg.message_id, check.reasonHtml || 'Cannot mute target.', true, threadId);
            return;
          }
          const target = targetCtx.member;
          const mins = extractMuteMinutes(targetCtx.remainingArgs, targetCtx.resolvedFromReply, target.user_id);
          if (cmd === 'tmute' && !mins) {
            await this.reply(
              chatId,
              msg.message_id,
              'Usage: <code>/tmute @user &lt;time&gt;</code> (e.g. <code>30m</code>, <code>2h</code>, <code>1d</code>). Use <code>/mute</code> for a permanent mute.',
              true,
              threadId
            );
            return;
          }
          const untilUnix = mins ? Math.floor(Date.now() / 1000) + mins * 60 : undefined;
          try {
            await this.tgCall('restrictChatMember', {
              chat_id: chatId,
              user_id: target.user_id,
              permissions: {
                can_send_messages: false,
                can_send_audios: false,
                can_send_documents: false,
                can_send_photos: false,
                can_send_videos: false,
                can_send_video_notes: false,
                can_send_voice_notes: false,
                can_send_polls: false,
                can_send_other_messages: false,
                can_add_web_page_previews: false,
              },
              ...(untilUnix ? { until_date: untilUnix } : {}),
            });
          } catch (muteErr) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('mute', mentionHtml(target.user_id, target.full_name), muteErr, cmd),
              true,
              threadId
            );
            return;
          }
          botDb.setMemberMuted(
            chatId,
            target.user_id,
            true,
            mins ? new Date(Date.now() + mins * 60000).toISOString() : null
          );
          await this.reply(
            chatId,
            msg.message_id,
            `Muted ${mentionHtml(target.user_id, target.full_name)}${mins ? ` for ${mins} min` : ''}.`,
            true,
            threadId
          );
          return;
        }
        case 'unmute': {
          if (!(await this.checkModReady(msg, 'unmute', ['can_restrict_members'], 'can_restrict_members'))) return;
          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          const check = this.verifyTarget(msg, 'unmute', targetCtx);
          if (!check.ok || !targetCtx.member) {
            await this.reply(chatId, msg.message_id, check.reasonHtml || 'Cannot unmute target.', true, threadId);
            return;
          }
          const target = targetCtx.member;
          let restorePerms: TgChatPermissions = {
            can_send_messages: true,
            can_send_audios: true,
            can_send_documents: true,
            can_send_photos: true,
            can_send_videos: true,
            can_send_video_notes: true,
            can_send_voice_notes: true,
            can_send_polls: true,
            can_send_other_messages: true,
            can_add_web_page_previews: true,
          };
          try {
            const chatInfo = await this.tgCall<TgChat>('getChat', { chat_id: chatId });
            if (chatInfo.permissions) {
              restorePerms = { ...restorePerms, ...chatInfo.permissions, can_send_messages: true };
            }
          } catch {
            // fallback to full permissions
          }
          try {
            await this.tgCall('restrictChatMember', {
              chat_id: chatId,
              user_id: target.user_id,
              permissions: restorePerms,
            });
          } catch (unmuteErr) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('unmute', mentionHtml(target.user_id, target.full_name), unmuteErr, 'unmute'),
              true,
              threadId
            );
            return;
          }
          botDb.setMemberMuted(chatId, target.user_id, false, null);
          await this.reply(chatId, msg.message_id, `Unmuted ${mentionHtml(target.user_id, target.full_name)}.`, true, threadId);
          return;
        }
        case 'promote': {
          const botMember = await this.checkModReady(msg, 'promote', ['can_promote_members'], 'can_promote_members');
          if (!botMember) return;

          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          const check = this.verifyTarget(msg, 'promote', targetCtx);
          if (!targetCtx.member) {
            await this.reply(
              chatId,
              msg.message_id,
              check.reasonHtml || 'Reply to a user or pass @username/ID to promote. Optional title: <code>/promote @user Mentor</code>',
              true,
              threadId
            );
            return;
          }
          const target = targetCtx.member;
          const customTitle = targetCtx.remainingArgs.join(' ').trim().slice(0, 16);
          const rightsEval = evaluatePromoteBotRights(botMember);

          if (check.ownerLocked) {
            await this.reply(
              chatId,
              msg.message_id,
              `${mentionHtml(target.user_id, target.full_name)} is already an <b>Owner-promoted Admin 🔒</b> (` +
                `<code>can_be_edited: false</code>).\nTelegram's Bot API blocks any bot from editing admins promoted by the Group Owner.`,
              true,
              threadId
            );
            return;
          }
          if (!check.ok) {
            await this.reply(chatId, msg.message_id, check.reasonHtml || 'Cannot promote target.', true, threadId);
            return;
          }
          if (!rightsEval.ok) {
            await this.reply(chatId, msg.message_id, escapeHtml(rightsEval.reason || 'Bot lacks promotable admin rights.'), true, threadId);
            return;
          }

          try {
            await this.tgCall('promoteChatMember', {
              chat_id: chatId,
              user_id: target.user_id,
              ...rightsEval.rights,
              can_promote_members: false,
            });
          } catch (err) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('promote', mentionHtml(target.user_id, target.full_name), err, 'promote'),
              true,
              threadId
            );
            return;
          }

          if (customTitle) {
            await this.tgCall('setChatAdministratorCustomTitle', {
              chat_id: chatId,
              user_id: target.user_id,
              custom_title: customTitle,
            }).catch(() => {});
          }

          botDb.setMemberRole(chatId, target.user_id, 'administrator');
          await this.reply(
            chatId,
            msg.message_id,
            `Promoted ${mentionHtml(target.user_id, target.full_name)} to <b>Administrator</b>${
              customTitle ? ` (Title: <code>${escapeHtml(customTitle)}</code>)` : ''
            }.`,
            true,
            threadId
          );
          return;
        }
        case 'demote': {
          if (!(await this.checkModReady(msg, 'demote', ['can_promote_members'], 'can_promote_members'))) return;

          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          const check = this.verifyTarget(msg, 'demote', targetCtx);
          if (!targetCtx.member) {
            await this.reply(
              chatId,
              msg.message_id,
              check.reasonHtml || 'Reply to an admin or pass @username/ID to demote.',
              true,
              threadId
            );
            return;
          }
          const target = targetCtx.member;
          if (check.ownerLocked) {
            await this.reply(
              chatId,
              msg.message_id,
              `Cannot demote ${mentionHtml(target.user_id, target.full_name)}: Telegram's Bot API prevents bots from demoting admins promoted directly by the Group Owner (<code>can_be_edited: false</code>). Demote them in Telegram Group Settings → Administrators.`,
              true,
              threadId
            );
            return;
          }
          if (!check.ok) {
            await this.reply(chatId, msg.message_id, check.reasonHtml || 'Cannot demote target.', true, threadId);
            return;
          }

          try {
            await this.tgCall('promoteChatMember', {
              chat_id: chatId,
              user_id: target.user_id,
              can_manage_chat: false,
              can_delete_messages: false,
              can_manage_video_chats: false,
              can_restrict_members: false,
              can_promote_members: false,
              can_change_info: false,
              can_invite_users: false,
              can_pin_messages: false,
              can_manage_topics: false,
            });
          } catch (err) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('demote', mentionHtml(target.user_id, target.full_name), err, 'demote'),
              true,
              threadId
            );
            return;
          }
          botDb.setMemberRole(chatId, target.user_id, 'member');
          await this.reply(
            chatId,
            msg.message_id,
            `Demoted ${mentionHtml(target.user_id, target.full_name)} to regular member.`,
            true,
            threadId
          );
          return;
        }
        case 'warn': {
          if (!(await this.checkModReady(msg, 'warn', ['can_restrict_members'], 'can_restrict_members'))) return;
          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          const check = this.verifyTarget(msg, 'warn', targetCtx);
          if (!check.ok || !targetCtx.member) {
            await this.reply(chatId, msg.message_id, check.reasonHtml || 'Reply to a user to warn.', true, threadId);
            return;
          }
          const target = targetCtx.member;
          const warns = botDb.addWarn(chatId, target.user_id);
          const maxWarns = botDb.getGroupSettings(chatId).max_warns;
          if (warns >= maxWarns) {
            try {
              await this.tgCall('banChatMember', { chat_id: chatId, user_id: target.user_id });
            } catch (banErr) {
              await this.reply(
                chatId,
                msg.message_id,
                `${mentionHtml(target.user_id, target.full_name)} reached <b>${warns}/${maxWarns}</b> warnings, but auto-ban failed:\n${formatTelegramModErrorHtml('ban', mentionHtml(target.user_id, target.full_name), banErr, 'warn')}`,
                true,
                threadId
              );
              return;
            }
            botDb.resetWarns(chatId, target.user_id);
            botDb.setMemberActive(chatId, target.user_id, false);
            await this.reply(
              chatId,
              msg.message_id,
              `${mentionHtml(target.user_id, target.full_name)} reached ${warns}/${maxWarns} warnings and has been <b>banned</b>!`,
              true,
              threadId
            );
          } else {
            await this.reply(
              chatId,
              msg.message_id,
              `${mentionHtml(target.user_id, target.full_name)} has been warned (${warns}/${maxWarns}).`,
              true,
              threadId
            );
          }
          return;
        }
        case 'warns': {
          if (!isGroup) {
            await this.reply(chatId, msg.message_id, 'This command works only in groups.', false, threadId);
            return;
          }
          const realReply = this.getRealReplyMessage(msg);
          let uid = msg.from?.id;
          let name = msg.from ? formatFullName(msg.from) : 'User';
          if (parsed.args.length > 0 || realReply) {
            const targetCtx = await this.resolveTargetContext(msg, parsed.args);
            if (targetCtx.error) {
              await this.reply(chatId, msg.message_id, escapeHtml(targetCtx.error), true, threadId);
              return;
            }
            if (targetCtx.member) {
              uid = targetCtx.member.user_id;
              name = targetCtx.member.full_name;
            }
          }
          if (!uid) return;
          const rec = botDb.getMember(chatId, uid);
          const maxWarns = botDb.getGroupSettings(chatId).max_warns;
          await this.reply(
            chatId,
            msg.message_id,
            `${mentionHtml(uid, name)} has <b>${rec?.warns ?? 0}/${maxWarns}</b> warnings.`,
            true,
            threadId
          );
          return;
        }
        case 'resetwarns': {
          if (!(await this.checkModReady(msg, 'resetwarns', ['can_restrict_members']))) return;
          const targetCtx = await this.resolveTargetContext(msg, parsed.args);
          if (targetCtx.error) {
            await this.reply(chatId, msg.message_id, escapeHtml(targetCtx.error), true, threadId);
            return;
          }
          const target = targetCtx.member;
          if (!target) {
            await this.reply(chatId, msg.message_id, 'Reply to a user or provide ID/@username to reset warnings.', false, threadId);
            return;
          }
          botDb.resetWarns(chatId, target.user_id);
          await this.reply(
            chatId,
            msg.message_id,
            `Warnings reset for ${mentionHtml(target.user_id, target.full_name)}.`,
            true,
            threadId
          );
          return;
        }
        case 'del': {
          if (!(await this.checkModReady(msg, 'del', ['can_delete_messages'], 'can_delete_messages'))) return;
          const realReply = this.getRealReplyMessage(msg);
          if (!realReply) {
            await this.reply(chatId, msg.message_id, 'Reply to a message to delete it.', false, threadId);
            return;
          }
          try {
            await this.tgCall('deleteMessage', {
              chat_id: chatId,
              message_id: realReply.message_id,
            });
            await this.tgCall('deleteMessage', {
              chat_id: chatId,
              message_id: msg.message_id,
            }).catch(() => {});
          } catch (delErr) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('delete', null, delErr, 'del'),
              true,
              threadId
            );
          }
          return;
        }
        case 'ping':
        case 'purge':
        case 'spurge': {
          if (!(await this.checkModReady(msg, cmd, ['can_delete_messages'], 'can_delete_messages'))) return;
          const existingPurge = this.activePurgeRuns.get(chatId);
          if (existingPurge && Date.now() - existingPurge.lastTickAt < 75_000) {
            await this.reply(
              chatId,
              msg.message_id,
              'A purge is already running in this chat. Send <code>/stoppurge</code> to cancel it first.',
              true,
              threadId
            );
            return;
          }
          if (existingPurge) {
            this.activePurgeRuns.delete(chatId);
          }

          const realReply = this.getRealReplyMessage(msg);
          const plan = resolvePurgeRequest({
            commandMessageId: msg.message_id,
            repliedMessageId: realReply ? realReply.message_id : null,
            args: parsed.args,
            commandName: cmd,
          });

          if (!plan.ok) {
            await this.reply(
              chatId,
              msg.message_id,
              escapeHtml(plan.error || 'Cannot purge this message range.'),
              true,
              threadId
            );
            return;
          }

          // Small purges (<= 400 IDs = <= 4 batches) finish immediately in 1 wave (<300ms)
          if (plan.totalIds <= 400) {
            const batches = [...iteratePurgeBatchesDescending(plan.startId, plan.endId)];
            const results = await Promise.all(
              batches.map((batch) => this.deleteMessageBatchSafe(chatId, batch))
            );
            let skippedTooOld = 0;
            for (const res of results) {
              if (!res.ok && res.blockedByRightsError) {
                await this.reply(
                  chatId,
                  msg.message_id,
                  formatTelegramModErrorHtml('delete', null, res.blockedByRightsError, cmd),
                  true,
                  threadId
                );
                return;
              }
              skippedTooOld += res.skippedTooOld;
            }
            if (!plan.silent) {
              const note =
                skippedTooOld > 0
                  ? `Purge complete! (${skippedTooOld} message(s) older than 48h could not be deleted by Telegram.)`
                  : 'Purge complete!';
              const sentId = await this.sendMessage(chatId, escapeHtml(note), true, threadId).catch(() => null);
              if (sentId && skippedTooOld === 0) {
                setTimeout(() => {
                  void this.tgCall('deleteMessage', {
                    chat_id: chatId,
                    message_id: sentId,
                  }).catch(() => {});
                }, 8000);
              }
            }
            return;
          }

          const runId = crypto.randomBytes(6).toString('hex');
          this.activePurgeRuns.set(chatId, { runId, lastTickAt: Date.now() });
          this.cancelledPurgeChats.delete(chatId);

          let statusMsgId: number | null = null;
          if (!plan.silent) {
            const label = plan.isAll
              ? `all messages (from ID #${plan.endId.toLocaleString('en-IN')} back to #1)`
              : `${plan.totalIds.toLocaleString('en-IN')} message IDs`;
            statusMsgId = await this.sendMessage(
              chatId,
              `<b>Purging ${escapeHtml(label)}...</b> (newest first)\nSend <code>/stoppurge</code> anytime to cancel.`,
              true,
              threadId
            ).catch(() => null);
          }

          const initialPayload: PurgeContinuationPayload = {
            runId,
            chatId,
            threadId,
            startId: plan.startId,
            currentEndId: plan.endId,
            totalIds: plan.totalIds,
            statusMsgId,
            silent: plan.silent,
            isAll: plan.isAll,
            scannedSoFar: 0,
            skippedTooOld: 0,
            mtprotoDeleted: 0,
            useMtprotoDirect: false,
            hop: 0,
          };

          // In Webhook/Cloud Run mode, AWAIT each 22s slice inside the HTTP request so Cloud Run keeps CPU 100% active
          // (chaining to /api/telegram/purge-continue if more remains); in local Polling mode, run freely in background.
          if (this.mode === 'webhook') {
            await this.runPurgeSlice(initialPayload, 22_000);
          } else {
            void this.runPurgeSlice(initialPayload, Infinity);
          }
          return;
        }
        case 'stoppurge':
        case 'cancelpurge': {
          if (isGroup && !(await this.isUserAdmin(msg))) {
            return;
          }
          const hadActive = this.activePurgeRuns.has(chatId);
          this.cancelledPurgeChats.add(chatId);
          this.activePurgeRuns.delete(chatId);
          if (!hadActive) {
            await this.reply(chatId, msg.message_id, 'No active purge is running in this chat (any stale lock has been cleared).', false, threadId);
            return;
          }
          await this.reply(chatId, msg.message_id, 'Stopping active purge...', false, threadId);
          return;
        }
        case 'pin': {
          if (!(await this.checkModReady(msg, 'pin', ['can_pin_messages'], 'can_pin_messages'))) return;
          const realReply = this.getRealReplyMessage(msg);
          if (!realReply) {
            await this.reply(chatId, msg.message_id, 'Reply to a message to pin it.', false, threadId);
            return;
          }
          const loud = parsed.args[0]?.toLowerCase() === 'loud' || parsed.args[0]?.toLowerCase() === 'notify';
          try {
            await this.tgCall('pinChatMessage', {
              chat_id: chatId,
              message_id: realReply.message_id,
              disable_notification: !loud,
            });
            await this.reply(chatId, msg.message_id, 'Pinned message successfully.', false, threadId);
          } catch (pinErr) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('pin', null, pinErr, 'pin'),
              true,
              threadId
            );
          }
          return;
        }
        case 'unpin': {
          if (!(await this.checkModReady(msg, 'unpin', ['can_pin_messages'], 'can_pin_messages'))) return;
          const realReply = this.getRealReplyMessage(msg);
          try {
            await this.tgCall('unpinChatMessage', {
              chat_id: chatId,
              ...(realReply ? { message_id: realReply.message_id } : {}),
            });
            await this.reply(chatId, msg.message_id, 'Unpinned successfully.', false, threadId);
          } catch (unpinErr) {
            await this.reply(
              chatId,
              msg.message_id,
              formatTelegramModErrorHtml('unpin', null, unpinErr, 'unpin'),
              true,
              threadId
            );
          }
          return;
        }
        case 'setwelcome': {
          if (!isGroup || !(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only admins can set the welcome message.', false, threadId);
            return;
          }
          if (!parsed.rawArgs) {
            await this.reply(
              chatId,
              msg.message_id,
              'Usage: /setwelcome Hello {name}! How are you doing? Welcome to {chat_title}!',
              false,
              threadId
            );
            return;
          }
          botDb.updateGroupSettings(chatId, { welcome_text: parsed.rawArgs });
          await this.reply(chatId, msg.message_id, 'Welcome message updated!', false, threadId);
          return;
        }
        case 'welcome': {
          if (!isGroup || !(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only admins can toggle welcome messages.', false, threadId);
            return;
          }
          const arg = parsed.args[0]?.toLowerCase();
          if (arg !== 'on' && arg !== 'off') {
            await this.reply(chatId, msg.message_id, 'Usage: /welcome on or /welcome off', false, threadId);
            return;
          }
          const enabled = arg === 'on';
          botDb.updateGroupSettings(chatId, { welcome_enabled: enabled });
          await this.reply(chatId, msg.message_id, `Welcome messages turned <b>${enabled ? 'ON' : 'OFF'}</b>.`, true, threadId);
          return;
        }
        case 'setrules': {
          if (!isGroup || !(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only admins can set rules.', false, threadId);
            return;
          }
          if (!parsed.rawArgs) {
            await this.reply(chatId, msg.message_id, 'Usage: /setrules No spam, stay focused on CA prep!', false, threadId);
            return;
          }
          botDb.updateGroupSettings(chatId, { rules_text: parsed.rawArgs });
          await this.reply(chatId, msg.message_id, 'Group rules updated!', false, threadId);
          return;
        }
        case 'rules': {
          if (!isGroup) return;
          const rules = botDb.getGroupSettings(chatId).rules_text;
          await this.reply(chatId, msg.message_id, `<b>Group Rules:</b>\n${escapeHtml(rules)}`, true, threadId);
          return;
        }
        case 'wordseek':
        case 'wshelp': {
          await this.reply(chatId, msg.message_id, formatWordSeekHelpHtml(), true, threadId);
          return;
        }
        case 'new':
        case 'new3':
        case 'new4':
        case 'new5':
        case 'new6':
        case 'new7':
        case 'new8':
        case 'new9':
        case 'new10':
        case 'new11':
        case 'new12':
        case 'new13': {
          const topicId = resolveWordSeekTopicId(msg);
          let requestedLength: WordSeekLength | undefined;
          const cmdLenMatch = cmd.match(/^new(\d+)$/);
          if (cmdLenMatch) {
            const cmdLen = Number(cmdLenMatch[1]);
            if (isValidWordSeekLength(cmdLen)) {
              requestedLength = cmdLen;
            }
          } else if (parsed.args[0]) {
            const num = Number(parsed.args[0]);
            if (!isValidWordSeekLength(num)) {
              await this.reply(
                chatId,
                msg.message_id,
                'Usage: <code>/new [3-13]</code> (or <code>/new3</code> … <code>/new13</code>).',
                true,
                threadId
              );
              return;
            }
            requestedLength = num;
          }
          const started = await startWordSeekGame({
            chatId,
            topicId,
            requestedLength,
            startedBy: msg.from?.id ?? chatId,
            startedByName: msg.from ? formatFullName(msg.from) : msg.sender_chat?.title || 'Player',
            startMessageId: msg.message_id,
          });
          if (!started.ok) {
            await this.reply(chatId, msg.message_id, escapeHtml(started.error || 'Could not start game.'), true, threadId);
            return;
          }
          await this.reply(
            chatId,
            msg.message_id,
            `🎮 <b>WordSeek Started!</b>\nGuess the <b>${started.wordLength}-letter</b> word! (Send any ${started.wordLength}-letter word to guess — 30 attempts)\n\n` +
              `🟢 Right spot · 🔵 Wrong spot · 🔴 Wrong letter\n` +
              `<i>Runs until guessed, 30 attempts, or <code>/end</code>.</i>`,
            true,
            threadId
          );
          return;
        }
        case 'end': {
          const topicId = resolveWordSeekTopicId(msg);
          let active = await wsGetGame(chatId, topicId);
          // Fallback for games created before is_topic_message normalization in non-forum groups
          if (!active && !msg.is_topic_message) {
            active = await wsGetGame(chatId, 'general');
            if (!active) {
              const allInChat = await wsGetGamesByChat(chatId);
              if (allInChat.length === 1) {
                active = allInChat[0];
              }
            }
          }
          if (!active) {
            await this.reply(
              chatId,
              msg.message_id,
              'There is no WordSeek game in progress.',
              false,
              threadId
            );
            return;
          }
          const targetTopicId = active.topic_id;
          const userId = msg.from?.id ?? 0;
          const isPrivateChat = msg.chat.type === 'private';
          const isAnonGroupAdmin = Boolean(
            (msg.sender_chat && msg.sender_chat.id === msg.chat.id) ||
              (userId > 0 && SYSTEM_TG_ACCOUNT_IDS.has(userId))
          );
          const isAdmin = isGroup ? await this.isUserAdmin(msg) : true;
          const canEndNow = canUserEndWordSeekImmediately({
            isPrivateChat,
            startedBy: active.started_by,
            userId,
            isAdmin,
            isAnonGroupAdmin,
            chatId,
            systemAccountIds: SYSTEM_TG_ACCOUNT_IDS,
          });
          const actorName = msg.from
            ? formatFullName(msg.from)
            : msg.sender_chat?.title || 'Group Admin';
          const actorMention =
            userId > 0 && !isAnonGroupAdmin
              ? mentionHtml(userId, actorName)
              : `<b>${escapeHtml(actorName)}</b>`;

          if (canEndNow) {
            const ended = await endWordSeekGame(chatId, targetTopicId);
            const reason = isPrivateChat
              ? ''
              : !isAnonGroupAdmin && userId > 0 && active.started_by === userId
                ? `Ended by game starter: ${actorMention}\n`
                : `Ended by group admin: ${actorMention}\n`;
            await this.reply(
              chatId,
              msg.message_id,
              `<blockquote>🎮 <b>WordSeek Ended</b>\nCorrect Word: <b>${escapeHtml((ended.word || '').toUpperCase())}</b></blockquote>\n` +
                `${reason}Start a new game with <code>/new${ended.wordLength || 5}</code>`,
              true,
              threadId
            );
            return;
          }
          const vote = await castWordSeekEndVote(chatId, targetTopicId, userId);
          if (vote.shouldEnd) {
            const ended = await endWordSeekGame(chatId, targetTopicId);
            await this.reply(
              chatId,
              msg.message_id,
              `<blockquote>🎮 <b>WordSeek Ended by Vote</b>\nCorrect Word: <b>${escapeHtml((ended.word || '').toUpperCase())}</b></blockquote>\n` +
                `Start a new game with <code>/new${ended.wordLength || 5}</code>`,
              true,
              threadId
            );
            return;
          }
          await this.tgCall('sendMessage', {
            chat_id: chatId,
            reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
            text:
              `<b>🗳️ Vote to End WordSeek</b>\n\n` +
              `${actorMention} wants to end the game.\n` +
              `<b>Votes: ${vote.votes}/${WORDSEEK_END_VOTES_REQUIRED}</b>\n` +
              `<i>Admins or the game starter can tap below to end immediately.</i>`,
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: `✅ Vote to End (${vote.votes}/${WORDSEEK_END_VOTES_REQUIRED})`,
                    callback_data: `ws_end:${chatId}:${targetTopicId}`,
                  },
                ],
              ],
            },
            ...(threadId ? { message_thread_id: threadId } : {}),
          });
          return;
        }
        case 'daily': {
          if (msg.chat.type !== 'private') {
            await this.reply(
              chatId,
              msg.message_id,
              `🎯 Daily WordSeek is played privately in DM! Open a chat with @${this.botUsername} and send <code>/daily</code>.`,
              true,
              threadId
            );
            return;
          }
          const u = msg.from;
          if (!u) return;
          const session = await startOrResumeWordSeekDaily(u.id, u.username ?? null, formatFullName(u));
          if (session.status === 'won') {
            await this.reply(
              chatId,
              msg.message_id,
              `You've already solved today's WordSeek #${session.day_number} in ${session.guesses.length}/${WORDSEEK_DAILY_MAX_GUESSES} tries! New word at 6:00 AM IST.`,
              false,
              threadId
            );
            return;
          }
          if (session.status === 'lost') {
            await this.reply(
              chatId,
              msg.message_id,
              `You used all ${WORDSEEK_DAILY_MAX_GUESSES} attempts for today's WordSeek #${session.day_number}. Word: <b>${escapeHtml(session.word.toUpperCase())}</b>.\nCome back at 6:00 AM IST!`,
              true,
              threadId
            );
            return;
          }
          if (session.guesses.length > 0) {
            const left = Math.max(0, WORDSEEK_DAILY_MAX_GUESSES - session.guesses.length);
            await this.sendWordSeekBoardRich({
              chatId,
              replyToMessageId: msg.message_id,
              guesses: session.guesses,
              solution: session.word,
              wordLength: 5,
              maxGuesses: WORDSEEK_DAILY_MAX_GUESSES,
              modeLabel: `Daily WordSeek #${session.day_number}`,
              footerHtml: `<i>${left} attempt${left === 1 ? '' : 's'} left · Tap any letter for a hint!</i>`,
              fallbackHtml: buildWordSeekTelegramBoardHtml({
                guesses: session.guesses.map((g) => ({ guess: g })),
                solution: session.word,
                wordLength: 5,
                maxGuesses: WORDSEEK_DAILY_MAX_GUESSES,
                title: `🎯 Daily WordSeek #${session.day_number}`,
              }),
              threadId,
            });
            return;
          }
          await this.reply(
            chatId,
            msg.message_id,
            `🎯 <b>Daily WordSeek #${session.day_number} started!</b>\nGuess today's 5-letter word in ${WORDSEEK_DAILY_MAX_GUESSES} tries. Good luck!`,
            true,
            threadId
          );
          return;
        }
        case 'pausedaily': {
          const u = msg.from;
          if (!u) return;
          const paused = await pauseWordSeekDaily(u.id);
          await this.reply(
            chatId,
            msg.message_id,
            paused
              ? '✅ Daily WordSeek paused! You can now play regular /new games. Resume anytime with /daily.'
              : 'You do not have an active Daily WordSeek game right now.',
            false,
            threadId
          );
          return;
        }
        case 'leaderboard': {
          const defaultScope: WordSeekScope = isGroup ? 'group' : 'global';
          const parsedLb = parseWordSeekLeaderboardArgs(parsed.args, {
            scope: defaultScope,
            timeRange: 'month',
            wordLength: 'all',
          });
          const entries = await getWordSeekLeaderboard({
            chatId,
            scope: parsedLb.scope,
            timeRange: parsedLb.timeRange,
            wordLength: parsedLb.wordLength,
          });
          await this.tgCall('sendMessage', {
            chat_id: chatId,
            reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
            text: formatWordSeekLeaderboardHtml({
              entries,
              scope: parsedLb.scope,
              timeRange: parsedLb.timeRange,
              wordLength: parsedLb.wordLength,
            }),
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            reply_markup: buildWordSeekLeaderboardKeyboard(parsedLb.scope, parsedLb.timeRange, parsedLb.wordLength),
            ...(threadId ? { message_thread_id: threadId } : {}),
          });
          return;
        }
        case 'score':
        case 'myscore': {
          const defaultScope: WordSeekScope = isGroup ? 'group' : 'global';
          const parsedSc = parseWordSeekLeaderboardArgs(parsed.args, {
            scope: defaultScope,
            timeRange: 'all',
            wordLength: 'all',
          });
          let targetId = msg.from?.id ?? chatId;
          let targetName = msg.from ? formatFullName(msg.from) : 'Player';
          let targetUsername: string | null = msg.from?.username ?? null;
          if (cmd === 'score' && (this.getRealReplyMessage(msg) || parsedSc.targetToken)) {
            const targetCtx = await this.resolveTargetContext(msg, parsedSc.targetToken ? [parsedSc.targetToken] : []);
            if (targetCtx.member) {
              targetId = targetCtx.member.user_id;
              targetName = targetCtx.member.full_name;
              targetUsername = targetCtx.member.username;
            }
          }
          const summary = await getWordSeekUserScore({
            chatId,
            userId: targetId,
            name: targetName,
            username: targetUsername,
            scope: parsedSc.scope,
            timeRange: parsedSc.timeRange,
          });
          await this.reply(chatId, msg.message_id, formatWordSeekUserScoreHtml(summary), true, threadId);
          return;
        }
        case 'allowonlylen': {
          if (isGroup && !(await this.isUserAdmin(msg))) {
            await this.reply(chatId, msg.message_id, 'Only group admins can change allowed WordSeek word lengths.', false, threadId);
            return;
          }
          const topicId = resolveWordSeekTopicId(msg);
          const valid = Array.from(
            new Set(
              parsed.args
                .map((a) => Number(a.trim()))
                .filter((n): n is WordSeekLength => isValidWordSeekLength(n))
            )
          );
          if (valid.length === 0) {
            await this.reply(
              chatId,
              msg.message_id,
              'Usage: <code>/allowonlylen 3 5 9 12</code> (allowed values: 3 through 13).',
              true,
              threadId
            );
            return;
          }
          await wsSetAllowedLengths(chatId, topicId, valid);
          await this.reply(
            chatId,
            msg.message_id,
            `✅ Allowed WordSeek word lengths set to: <b>${valid.join(', ')}</b>.`,
            true,
            threadId
          );
          return;
        }
        default:
          return;
      }
    }

    const isPrivate = msg.chat.type === 'private';

    // Handle active WordSeek guesses BEFORE CA mention checks (never interrupts normal CA chat!)
    const isForwardedMessage = Boolean(
      msg.forward_origin || msg.forward_from || msg.forward_date
    );
    if (isWordSeekGuessText(rawText) && !isForwardedMessage) {
      const guessWord = rawText.trim().toLowerCase();
      const senderId = msg.from?.id ?? chatId;
      const senderName = msg.from ? formatFullName(msg.from) : 'Player';
      const senderUsername = msg.from?.username ?? null;

      if (isPrivate) {
        const dailyOutcome = await submitWordSeekDailyGuess({
          userId: senderId,
          username: senderUsername,
          fullName: senderName,
          guess: guessWord,
        });
        if (dailyOutcome.status !== 'no_session') {
          if (dailyOutcome.status === 'wrong_length') {
            await this.reply(chatId, msg.message_id, 'Daily WordSeek uses 5-letter words!', false, threadId);
            return;
          }
          if (dailyOutcome.status === 'invalid_word') {
            await this.reply(chatId, msg.message_id, `<code>${escapeHtml(guessWord.toUpperCase())}</code> is not a valid 5-letter word.`, true, threadId);
            return;
          }
          if (dailyOutcome.status === 'duplicate') {
            await this.reply(chatId, msg.message_id, 'You already guessed that word today!', false, threadId);
            return;
          }
          if (dailyOutcome.status === 'won') {
            const rows = dailyOutcome.guesses
              .map((g) => `${formatWordSeekEmojiRow(evaluateWordSeekGuess(g, dailyOutcome.word))}  <code>${escapeHtml(g.toUpperCase())}</code>`)
              .join('\n');
            await this.sendWordSeekBoardRich({
              chatId,
              replyToMessageId: msg.message_id,
              guesses: dailyOutcome.guesses,
              solution: dailyOutcome.word,
              wordLength: 5,
              maxGuesses: WORDSEEK_DAILY_MAX_GUESSES,
              modeLabel: `Daily WordSeek #${dailyOutcome.dayNumber} — Solved!`,
              footerHtml:
                `🎉 Solved in <b>${dailyOutcome.guesses.length}/${WORDSEEK_DAILY_MAX_GUESSES}</b> · ` +
                `🔥 Streak: <b>${dailyOutcome.currentStreak}</b> (Best: <b>${dailyOutcome.highestStreak}</b>)`,
              fallbackHtml:
                `🎉 <b>Solved Daily WordSeek #${dailyOutcome.dayNumber} in ${dailyOutcome.guesses.length}/${WORDSEEK_DAILY_MAX_GUESSES}!</b>\n\n` +
                `${rows}\n\n` +
                `🔥 Streak: <b>${dailyOutcome.currentStreak}</b> (Best: <b>${dailyOutcome.highestStreak}</b>)\n\n` +
                `<pre>${escapeHtml(dailyOutcome.shareText || '')}</pre>`,
              threadId,
            });
            return;
          }
          if (dailyOutcome.status === 'lost') {
            const rows = dailyOutcome.guesses
              .map((g) => `${formatWordSeekEmojiRow(evaluateWordSeekGuess(g, dailyOutcome.word))}  <code>${escapeHtml(g.toUpperCase())}</code>`)
              .join('\n');
            await this.sendWordSeekBoardRich({
              chatId,
              replyToMessageId: msg.message_id,
              guesses: dailyOutcome.guesses,
              solution: dailyOutcome.word,
              wordLength: 5,
              maxGuesses: WORDSEEK_DAILY_MAX_GUESSES,
              modeLabel: `Daily WordSeek #${dailyOutcome.dayNumber} — Game Over`,
              footerHtml:
                `Correct Word: <b>${escapeHtml(dailyOutcome.word.toUpperCase())}</b> · 💔 Streak reset to 0`,
              fallbackHtml:
                `<b>Game Over — Daily WordSeek #${dailyOutcome.dayNumber}</b>\n` +
                `Correct Word: <b>${escapeHtml(dailyOutcome.word.toUpperCase())}</b>\n\n` +
                `${rows}\n\n` +
                `💔 Streak reset to 0. Come back at 6:00 AM IST!`,
              threadId,
            });
            return;
          }
          const dailyLeft = Math.max(0, WORDSEEK_DAILY_MAX_GUESSES - dailyOutcome.guesses.length);
          await this.sendWordSeekBoardRich({
            chatId,
            replyToMessageId: msg.message_id,
            guesses: dailyOutcome.guesses,
            solution: dailyOutcome.word,
            wordLength: 5,
            maxGuesses: WORDSEEK_DAILY_MAX_GUESSES,
            modeLabel: `Daily WordSeek #${dailyOutcome.dayNumber}`,
            footerHtml: `<i>${dailyLeft} attempt${dailyLeft === 1 ? '' : 's'} left · Tap any letter for a hint!</i>`,
            fallbackHtml: buildWordSeekTelegramBoardHtml({
              guesses: dailyOutcome.guesses.map((g) => ({ guess: g })),
              solution: dailyOutcome.word,
              wordLength: 5,
              maxGuesses: WORDSEEK_DAILY_MAX_GUESSES,
              title: `🎯 Daily WordSeek #${dailyOutcome.dayNumber}`,
            }),
            threadId,
          });
          return;
        }
      }

      const topicId = resolveWordSeekTopicId(msg);
      const activeWsGame = await wsGetGame(chatId, topicId);
      if (
        activeWsGame &&
        guessWord.length === activeWsGame.word_length &&
        isWordSeekMessageEligibleForGuess({
          messageId: msg.message_id,
          startMessageId: activeWsGame.start_message_id,
          messageDateUnix: msg.date,
          gameCreatedAtIso: activeWsGame.created_at,
          isForwarded: isForwardedMessage,
        })
      ) {
        const isAnonOrBot = Boolean(msg.from?.is_bot || (msg.from && SYSTEM_TG_ACCOUNT_IDS.has(msg.from.id)));
        const outcome = await submitWordSeekGuess({
          chatId,
          topicId,
          guess: guessWord,
          userId: senderId,
          username: senderUsername,
          fullName: senderName,
          isBotOrAnon: isAnonOrBot,
        });
        if (outcome.status === 'invalid_word') {
          await this.reply(
            chatId,
            msg.message_id,
            `<code>${escapeHtml(outcome.guess.toUpperCase())}</code> is not a valid ${outcome.wordLength}-letter word.`,
            true,
            threadId
          );
          return;
        }
        if (outcome.status === 'duplicate') {
          await this.reply(
            chatId,
            msg.message_id,
            'Someone has already guessed that word. Try another one!',
            false,
            threadId
          );
          return;
        }
        if (outcome.status === 'won') {
          const scoreLine = outcome.isBotOrAnon
            ? 'Anonymous admins or bots do not receive points.'
            : `Added <b>+${outcome.scoreAwarded} pts</b> to the leaderboard!`;
          const winCaption =
            `🎉 <b>Congrats ${mentionHtml(senderId, senderName)}!</b> You guessed it in <b>${outcome.guesses.length}</b> tries!\n` +
            `Correct Word: <b>${escapeHtml(outcome.word.toUpperCase())}</b>\n` +
            `${scoreLine}\n` +
            `Start another game with <code>/new${outcome.wordLength}</code>`;
          await this.sendWordSeekBoardRich({
            chatId,
            replyToMessageId: msg.message_id,
            guesses: outcome.guesses.map((g) => g.guess),
            solution: outcome.word,
            wordLength: outcome.wordLength,
            maxGuesses: WORDSEEK_MAX_GUESSES,
            modeLabel: `${outcome.wordLength}-letter mode`,
            footerHtml:
              `🎉 <b>${escapeHtml(senderName)}</b> solved it! Word: <b>${escapeHtml(outcome.word.toUpperCase())}</b> · ${scoreLine} · Start again with <code>/new${outcome.wordLength}</code>`,
            fallbackHtml: winCaption,
            threadId,
          });
          return;
        }
        if (outcome.status === 'lost') {
          const lostCaption =
            `😢 <b>Game Over!</b>\n` +
            `Correct Word: <b>${escapeHtml(outcome.word.toUpperCase())}</b>\n` +
            `Start a new game with <code>/new${outcome.wordLength}</code>`;
          await this.sendWordSeekBoardRich({
            chatId,
            replyToMessageId: msg.message_id,
            guesses: outcome.guesses.map((g) => g.guess),
            solution: outcome.word,
            wordLength: outcome.wordLength,
            maxGuesses: WORDSEEK_MAX_GUESSES,
            modeLabel: `${outcome.wordLength}-letter mode`,
            footerHtml: `😢 Game Over! Word: <b>${escapeHtml(outcome.word.toUpperCase())}</b> · Start again with <code>/new${outcome.wordLength}</code>`,
            fallbackHtml: lostCaption,
            threadId,
          });
          return;
        }
        if (outcome.status === 'continue') {
          await this.sendWordSeekBoardRich({
            chatId,
            replyToMessageId: msg.message_id,
            guesses: outcome.guesses.map((g) => g.guess),
            solution: outcome.word,
            wordLength: outcome.wordLength,
            maxGuesses: WORDSEEK_MAX_GUESSES,
            modeLabel: `${outcome.wordLength}-letter mode`,
            fallbackHtml: buildWordSeekTelegramBoardHtml({
              guesses: outcome.guesses.map((g) => ({ guess: g.guess, guessedByName: g.user_name })),
              solution: outcome.word,
              wordLength: outcome.wordLength,
            }),
            threadId,
          });
          return;
        }
      }
    }

    const realReply = this.getRealReplyMessage(msg);
    const embeddedDocCmd = extractImageDoubtCommand(rawText);
    if (embeddedDocCmd) {
      const hasDirectOrReplyMedia =
        extractTelegramMediaCandidates(msg, realReply, 1).length > 0 ||
        Boolean(this.findRecentSenderMediaMessage(chatId, realReply?.from?.id ?? msg.from?.id, msg));
      if (hasDirectOrReplyMedia) {
        this.lastEvent = `Command /${embeddedDocCmd.command} (caption/inline) in ${msg.chat.title || msg.chat.type} (${chatId})`;
        await this.handleDocumentOrCheckCommand(
          embeddedDocCmd.command,
          stripBotMention(embeddedDocCmd.cleanedPrompt, this.botUsername),
          msg,
          chatId,
          threadId
        );
        return;
      }
    }

    const replyFromBot = Boolean(realReply?.from?.id === this.botId);
    const isReplyToCaBot = Boolean(
      replyFromBot &&
        realReply &&
        botDb.isBotCaMessage(chatId, realReply.message_id)
    );
    if (!isBotMentionedOrReplied(rawText, this.botUsername, isReplyToCaBot, isPrivate)) {
      return;
    }

    const senderUid = msg.from?.id ?? chatId;
    const mentionStripped = stripBotMention(rawText, this.botUsername);
    const {
      attachments: mediaAttachments,
      combinedPrompt: cleaned,
      error: mediaErr,
    } = await this.resolveDocumentMediaAndContext(msg, realReply, mentionStripped, false);

    const audioAttachment = msg.voice || msg.audio || realReply?.voice || realReply?.audio;

    if (mediaErr) {
      await this.reply(chatId, msg.message_id, mediaErr, false, threadId);
      return;
    }

    if (!audioAttachment && mediaAttachments.length === 0 && isCasualAckOrGreeting(cleaned)) {
      return;
    }

    // Never explain word meanings for standalone bare words (especially during WordSeek guessing!)
    if (!audioAttachment && mediaAttachments.length === 0 && isSingleBareWord(cleaned)) {
      return;
    }

    // During an active WordSeek game in this chat/DM, never fall through to dictionary/CA AI unless explicitly tagged
    const wsTopicId = resolveWordSeekTopicId(msg);
    const hasActiveWsHere =
      Boolean(await wsGetGame(chatId, wsTopicId)) ||
      (isPrivate &&
        Boolean(
          msg.from &&
            (await (async () => {
              const s = await wsGetDailySession(msg.from!.id, getWordSeekGameDateString());
              return Boolean(s && s.status === 'active' && !s.paused);
            })())
        ));
    const explicitlyMentionedBot = rawText
      .toLowerCase()
      .includes(`@${this.botUsername.toLowerCase()}`);
    if (hasActiveWsHere && !explicitlyMentionedBot && !audioAttachment && mediaAttachments.length === 0) {
      return;
    }

    let audioBase64: string | undefined;
    let audioMime: string | undefined;

    if (audioAttachment) {
      if ((audioAttachment.file_size ?? 0) > 20 * 1024 * 1024) {
        await this.reply(chatId, msg.message_id, 'Audio file is larger than 20 MB. Please send a shorter clip.', false, threadId);
        return;
      }
      const fileInfo = await this.tgCall<{ file_path: string }>('getFile', { file_id: audioAttachment.file_id });
      const fileResp = await fetch(`https://api.telegram.org/file/bot${this.token}/${fileInfo.file_path}`, {
        signal: AbortSignal.timeout(20000),
      });
      if (!fileResp.ok) {
        throw new Error(`Audio download failed (HTTP ${fileResp.status}).`);
      }
      const buf = Buffer.from(await fileResp.arrayBuffer());
      audioBase64 = buf.toString('base64');
      audioMime = audioAttachment.mime_type || (msg.voice ? 'audio/ogg' : 'audio/mpeg');
    }

    if (!cleaned && !audioBase64 && mediaAttachments.length === 0) {
      if (!isPrivate && botDb.hasCaNoticeSent(chatId, senderUid)) {
        return;
      }
      botDb.markCaNoticeSent(chatId, senderUid);
      await this.reply(chatId, msg.message_id, CA_ONE_TIME_NOTICE, false, threadId);
      return;
    }

    this.lastEvent = mediaAttachments.length > 0
      ? `Image/PDF ICAI request from ${msg.from?.username || msg.chat.title || chatId}`
      : `CA AI request from ${msg.from?.username || msg.chat.title || chatId}`;

    await this.tgCall('sendChatAction', {
      chat_id: chatId,
      action: 'typing',
      ...(threadId ? { message_thread_id: threadId } : {}),
    }).catch(() => {});

    const statusNotice = await this.reply(
      chatId,
      msg.message_id,
      mediaAttachments.length > 0
        ? '⏳ <i>Reading your image/PDF and solving your doubt...</i>'
        : '⏳ <i>Thinking on your CA question...</i>',
      true,
      threadId
    ).catch(() => null);
    const cleanupStatus = async () => {
      if (statusNotice) {
        await this.tgCall('deleteMessage', { chat_id: chatId, message_id: statusNotice }).catch(() => {});
      }
    };

    if (mediaAttachments.length > 0) {
      try {
        const docRes = await withTimeout(
          analyzeDocumentOrImage({
            attachments: mediaAttachments,
            promptText: cleaned,
            mode: 'auto',
          }),
          48000,
          'Image/PDF evaluation'
        );
        await cleanupStatus();
        const sentMsgId = await this.replyRichMarkdown(chatId, msg.message_id, docRes.report, threadId);
        if (sentMsgId) {
          botDb.markBotCaMessage(chatId, sentMsgId);
        }
      } catch (docErr) {
        await cleanupStatus();
        const errMsg = docErr instanceof Error ? docErr.message : 'Unable to process this image or PDF.';
        this.lastError = errMsg;
        console.error('[TelegramBridge] Image/PDF doubt error:', errMsg);
        await this.reply(
          chatId,
          msg.message_id,
          isTransientTimeoutOrNetworkError(docErr)
            ? 'Document reader is busy or took too long right now. Please resend the image/PDF.'
            : errMsg,
          false,
          threadId
        ).catch(() => {});
      }
      return;
    }

    // Route explicit tagged vocabulary/meaning requests to lookupDictionaryWord only when user asked for meaning/define/matlab
    if (
      !audioAttachment &&
      mediaAttachments.length === 0 &&
      isDictionaryLookupRequest(cleaned) &&
      !/\b(?:sec(?:tion)?|ind\s*as|sa\s*\d+|as\s*\d+|gst|tds|income\s*tax|audit|icai|finance\s*act)\b/i.test(cleaned)
    ) {
      try {
        const dictRes = await withTimeout(
          lookupDictionaryWord({ query: cleaned }),
          48000,
          'Dictionary lookup'
        );
        await cleanupStatus();
        const sentMsgId = await this.replyRichMarkdown(chatId, msg.message_id, dictRes.entry, threadId);
        if (sentMsgId) {
          botDb.markBotCaMessage(chatId, sentMsgId);
        }
      } catch (dictErr) {
        await cleanupStatus();
        const errMsg = dictErr instanceof Error ? dictErr.message : 'Dictionary lookup failed.';
        await this.reply(chatId, msg.message_id, errMsg, false, threadId).catch(() => {});
      }
      return;
    }

    let answer: string;
    try {
      answer = await withTimeout(
        askGeminiCA({ promptText: cleaned, audioBase64, audioMime }),
        48000,
        'CA AI response'
      );
      await cleanupStatus();
    } catch (aiErr) {
      await cleanupStatus();
      const errMsg = aiErr instanceof Error ? aiErr.message : 'CA AI request failed.';
      this.lastError = errMsg;
      console.error('[TelegramBridge] CA AI error:', errMsg);
      await this.reply(
        chatId,
        msg.message_id,
        isTransientTimeoutOrNetworkError(aiErr)
          ? 'CA AI is busy or took too long right now. Please resend your question.'
          : errMsg,
        false,
        threadId
      ).catch(() => {});
      return;
    }
    if (isNonCaSentinelOrRefusal(answer)) {
      if (!isPrivate && botDb.hasCaNoticeSent(chatId, senderUid)) {
        return;
      }
      botDb.markCaNoticeSent(chatId, senderUid);
      await this.reply(chatId, msg.message_id, CA_ONE_TIME_NOTICE, false, threadId);
      return;
    }

    const sentMsgId = await this.replyRichMarkdown(chatId, msg.message_id, answer, threadId);
    if (sentMsgId) {
      botDb.markBotCaMessage(chatId, sentMsgId);
    }
  }

  private recordRecentChatMessage(chatId: number, msg: TgMessage): void {
    if (!msg || typeof msg.message_id !== 'number') return;
    const list = this.recentChatMessages.get(chatId) ?? [];
    const existingIdx = list.findIndex((m) => m.message_id === msg.message_id);
    if (existingIdx !== -1) {
      list[existingIdx] = msg;
    } else {
      list.push(msg);
      if (list.length > 35) {
        list.shift();
      }
    }
    this.recentChatMessages.set(chatId, list);
    if (this.recentChatMessages.size > 300) {
      const oldestKey = this.recentChatMessages.keys().next().value;
      if (oldestKey !== undefined) {
        this.recentChatMessages.delete(oldestKey);
      }
    }
  }

  private findRecentSenderMediaMessage(
    chatId: number,
    targetUserId: number | undefined,
    anchorMsg: TgMessage
  ): TgMessage | null {
    const list = this.recentChatMessages.get(chatId);
    if (!list || list.length === 0) return null;
    const anchorTs = anchorMsg.date ?? Math.floor(Date.now() / 1000);

    for (let i = list.length - 1; i >= 0; i -= 1) {
      const item = list[i];
      if (item.message_id === anchorMsg.message_id) continue;
      if (item.from?.is_bot) continue;
      if (targetUserId !== undefined && item.from?.id !== targetUserId) continue;
      const hasMedia = Boolean((item.photo && item.photo.length > 0) || item.document?.file_id);
      if (!hasMedia) continue;
      const itemTs = item.date ?? anchorTs;
      const ageSec = Math.abs(anchorTs - itemTs);
      if (ageSec <= 180 && Math.abs(anchorMsg.message_id - item.message_id) <= 15) {
        return item;
      }
    }
    return null;
  }

  private async resolveDocumentMediaAndContext(
    msg: TgMessage,
    realReply: TgMessage | null,
    explicitPrompt: string,
    allowRecentMediaFallback: boolean
  ): Promise<{ attachments: StudioAttachmentInput[]; combinedPrompt: string; error?: string }> {
    const chatId = msg.chat.id;
    const recentList = this.recentChatMessages.get(chatId) ?? [];

    let mediaSources: TgMessage[] = [];
    const msgHasMedia = Boolean((msg.photo && msg.photo.length > 0) || msg.document?.file_id);
    const replyHasMedia = Boolean(realReply && ((realReply.photo && realReply.photo.length > 0) || realReply.document?.file_id));

    if (replyHasMedia && realReply) {
      mediaSources.push(realReply);
    }
    if (msgHasMedia) {
      mediaSources.push(msg);
    }

    // Collect sibling messages in the same album (media_group_id) so both all photos & captions are read
    const albumIds = new Set<string>(
      [msg.media_group_id, realReply?.media_group_id].filter((id): id is string => Boolean(id))
    );
    if (albumIds.size > 0) {
      for (const item of recentList) {
        if (item.media_group_id && albumIds.has(item.media_group_id)) {
          if (!mediaSources.some((m) => m.message_id === item.message_id)) {
            mediaSources.push(item);
          }
        }
      }
    }

    // If replying /doubt to a follow-up text message or sending standalone /doubt right after an image, link sender's recent image
    if (mediaSources.length === 0 && allowRecentMediaFallback) {
      const targetUserId = realReply?.from?.id ?? msg.from?.id;
      const fallbackMedia = this.findRecentSenderMediaMessage(chatId, targetUserId, realReply ?? msg);
      if (fallbackMedia) {
        mediaSources.push(fallbackMedia);
        if (fallbackMedia.media_group_id) {
          for (const item of recentList) {
            if (item.media_group_id === fallbackMedia.media_group_id && item.message_id !== fallbackMedia.message_id) {
              mediaSources.push(item);
            }
          }
        }
      }
    }

    // Gather reply text / image caption
    let replyText = '';
    if (realReply && realReply.from?.id !== this.botId) {
      const rawRef = (realReply.text || realReply.caption || '').trim();
      const embeddedRef = extractImageDoubtCommand(rawRef);
      replyText = stripBotMention(embeddedRef ? embeddedRef.cleanedPrompt : rawRef, this.botUsername);
    }

    // Gather accompanying text messages sent alongside the image (e.g. separate caption message or sibling album caption)
    const adjacentTexts: string[] = [];
    const primaryMediaMsg = mediaSources[0] ?? null;
    if (primaryMediaMsg) {
      for (const m of mediaSources) {
        if (m.message_id === msg.message_id || m.message_id === realReply?.message_id) continue;
        const cap = (m.caption || m.text || '').trim();
        if (cap && !parseCommand(cap)) {
          adjacentTexts.push(stripBotMention(cap, this.botUsername));
        }
      }

      const anchorTs = primaryMediaMsg.date ?? msg.date ?? Math.floor(Date.now() / 1000);
      const mediaSenderId = primaryMediaMsg.from?.id;
      for (const item of recentList) {
        if (item.message_id === msg.message_id || item.message_id === realReply?.message_id) continue;
        if (item.from?.is_bot) continue;
        if (mediaSenderId !== undefined && item.from?.id !== mediaSenderId && item.from?.id !== msg.from?.id) {
          continue;
        }
        const hasItemMedia = Boolean((item.photo && item.photo.length > 0) || item.document?.file_id);
        if (hasItemMedia) continue;
        const itemText = (item.text || item.caption || '').trim();
        if (!itemText || parseCommand(itemText)) continue;
        const itemTs = item.date ?? anchorTs;
        if (Math.abs(anchorTs - itemTs) <= 120 && Math.abs(item.message_id - primaryMediaMsg.message_id) <= 5) {
          adjacentTexts.push(stripBotMention(itemText, this.botUsername));
        }
      }
    }

    const combinedPrompt = assembleDocumentDoubtPrompt({
      commandArgs: explicitPrompt,
      replyText,
      adjacentTexts,
    });

    if (mediaSources.length === 0) {
      return { attachments: [], combinedPrompt };
    }

    const seenFileIds = new Set<string>();
    const allCandidates: ReturnType<typeof extractTelegramMediaCandidates> = [];
    for (const srcMsg of mediaSources) {
      const candidates = extractTelegramMediaCandidates(srcMsg, null, 3);
      for (const c of candidates) {
        if (seenFileIds.has(c.fileId)) continue;
        seenFileIds.add(c.fileId);
        allCandidates.push(c);
      }
    }

    const { attachments, error } = await this.downloadMediaCandidates(allCandidates.slice(0, 3));
    return { attachments, combinedPrompt, error };
  }

  private async handleDocumentOrCheckCommand(
    cmd: 'check' | 'evaluate' | 'icai' | 'solve' | 'doubt' | 'read',
    cmdArgs: string,
    msg: TgMessage,
    chatId: number,
    threadId: number | undefined
  ): Promise<void> {
    const isSolveCmd = cmd === 'solve' || cmd === 'doubt' || cmd === 'read';
    const realReply = this.getRealReplyMessage(msg);
    const { attachments, combinedPrompt, error: mediaErr } = await this.resolveDocumentMediaAndContext(
      msg,
      realReply,
      cmdArgs,
      true
    );
    if (mediaErr) {
      await this.reply(chatId, msg.message_id, mediaErr, false, threadId);
      return;
    }

    if (attachments.length === 0 && !combinedPrompt) {
      await this.reply(
        chatId,
        msg.message_id,
        `<b>Image/PDF Doubt Solver &amp; Strict ICAI Checker</b>\n\n` +
          `• <b>Doubt / Question Solving:</b> Send a photo or PDF with caption <code>/doubt your doubt</code> or <code>/solve</code> (or reply <code>/doubt</code> to any photo/PDF)\n` +
          `• <b>Strict ICAI Answer Checking:</b> Send your answer sheet photo/PDF with caption <code>/check</code> (e.g. <code>/check CA Inter Law Q2 5 marks</code>) or reply <code>/check</code> to it.`,
        true,
        threadId
      );
      return;
    }

    this.lastEvent = `ICAI ${isSolveCmd ? 'Doubt Solver' : 'Checker'} from ${msg.from?.username || msg.chat.title || chatId}`;
    await this.tgCall('sendChatAction', {
      chat_id: chatId,
      action: 'typing',
      ...(threadId ? { message_thread_id: threadId } : {}),
    }).catch(() => {});

    const statusNotice = await this.reply(
      chatId,
      msg.message_id,
      isSolveCmd
        ? '⏳ <i>Reading your doubt &amp; preparing step-by-step solution...</i>'
        : '⏳ <i>Evaluating your answer sheet like a strict ICAI checker...</i>',
      true,
      threadId
    ).catch(() => null);
    const cleanupStatus = async () => {
      if (statusNotice) {
        await this.tgCall('deleteMessage', { chat_id: chatId, message_id: statusNotice }).catch(() => {});
      }
    };

    try {
      const checkRes = await withTimeout(
        analyzeDocumentOrImage({
          attachments,
          promptText: combinedPrompt,
          mode: isSolveCmd ? 'solve_read' : 'strict_check',
        }),
        48000,
        'ICAI Checker evaluation'
      );
      await cleanupStatus();
      const sentMsgId = await this.replyRichMarkdown(chatId, msg.message_id, checkRes.report, threadId);
      if (sentMsgId) {
        botDb.markBotCaMessage(chatId, sentMsgId);
      }
    } catch (checkErr) {
      await cleanupStatus();
      const errMsg = checkErr instanceof Error ? checkErr.message : 'Unable to evaluate document right now.';
      this.lastError = errMsg;
      console.error('[TelegramBridge] /doubt or /check error:', errMsg);
      await this.reply(
        chatId,
        msg.message_id,
        isTransientTimeoutOrNetworkError(checkErr)
          ? 'ICAI Checker took too long or is busy right now. Please resend the image/PDF shortly.'
          : errMsg,
        false,
        threadId
      ).catch(() => {});
    }
  }

  private async downloadMediaCandidates(
    candidates: ReturnType<typeof extractTelegramMediaCandidates>
  ): Promise<{ attachments: StudioAttachmentInput[]; error?: string }> {
    if (candidates.length === 0) {
      return { attachments: [] };
    }

    const supported = candidates.filter((c) => c.mimeType !== null);
    if (supported.length === 0) {
      const firstUnsupported = candidates[0];
      return {
        attachments: [],
        error: `Unsupported file "${firstUnsupported.fileName}". Please send an Image (JPG, PNG, WEBP) or a PDF file.`,
      };
    }

    const attachments: StudioAttachmentInput[] = [];
    let totalBytes = 0;

    for (const item of supported) {
      if (!item.mimeType) continue;
      if ((item.fileSize ?? 0) > 20 * 1024 * 1024) {
        return {
          attachments: [],
          error: `File "${item.fileName}" is larger than Telegram's 20 MB limit. Please send a smaller PDF or compressed pages.`,
        };
      }
      const fileInfo = await this.tgCall<{ file_path: string }>('getFile', { file_id: item.fileId });
      const fileResp = await fetch(`https://api.telegram.org/file/bot${this.token}/${fileInfo.file_path}`, {
        signal: AbortSignal.timeout(25000),
      });
      if (!fileResp.ok) {
        throw new Error(`File download failed (HTTP ${fileResp.status}).`);
      }
      const buf = Buffer.from(await fileResp.arrayBuffer());
      totalBytes += buf.byteLength;
      if (totalBytes > 20 * 1024 * 1024) {
        return {
          attachments: [],
          error: 'Total attached file size exceeds 20 MB. Please send smaller or fewer files.',
        };
      }
      attachments.push({
        fileName: item.fileName,
        mimeType: item.mimeType,
        dataBase64: buf.toString('base64'),
      });
    }

    return { attachments };
  }
}
