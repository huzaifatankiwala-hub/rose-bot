import type { GroupMember } from '../types.ts';

export const MAX_TELEGRAM_MESSAGE_LEN = 4096;
export const BOT_USERNAME_DEFAULT = 'CA_Rose_Bot';
export const BOT_USER_ID = 9000001;

export const WMO_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snowfall',
  73: 'Moderate snowfall',
  75: 'Heavy snowfall',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

export function formatWmoWeather(code: number): string {
  return WMO_CODES[code] ?? 'Weather update';
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export interface ParsedCommand {
  command: string;
  args: string[];
  rawArgs: string;
}

export function parseCommand(text: string): ParsedCommand | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) {
    return null;
  }
  const spaceIdx = trimmed.search(/\s/);
  const head = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
  const rawArgs = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx).trim();
  const cmdName = head.slice(1).split('@')[0].toLowerCase();
  if (!cmdName) {
    return null;
  }
  const args = rawArgs ? rawArgs.split(/\s+/) : [];
  return { command: cmdName, args, rawArgs };
}

export function isBotMentionedOrReplied(
  text: string,
  botUsername: string,
  isReplyToBot: boolean,
  isPrivate: boolean
): boolean {
  if (isPrivate) {
    return true;
  }
  if (isReplyToBot) {
    return true;
  }
  if (!botUsername) {
    return false;
  }
  const escaped = botUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`@${escaped}\\b`, 'i');
  return pattern.test(text);
}

export function stripBotMention(text: string, botUsername: string): string {
  if (!botUsername) {
    return text.trim();
  }
  const escaped = botUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`@${escaped}\\b`, 'gi');
  return text.replace(pattern, '').replace(/\s{2,}/g, ' ').trim();
}

export const DEFAULT_WELCOME_TEXT =
  'Hello {name}! How are you doing? Welcome to {chat_title}!';

export function formatBotGroupAddedGreeting(chatTitle?: string | null): string {
  const cleanTitle = (chatTitle || '').trim();
  if (cleanTitle) {
    return `Hello everyone! How are you all doing? Happy to join ${cleanTitle}!`;
  }
  return 'Hello everyone! How are you all doing? Happy to be here!';
}

export const BOT_GROUP_ADDED_GREETING = formatBotGroupAddedGreeting();

export function renderWelcomeMessage(
  template: string,
  member: Pick<GroupMember, 'user_id' | 'full_name' | 'username'>,
  chatTitle: string,
  mode: 'plain' | 'html' = 'plain'
): string {
  const mention =
    mode === 'html'
      ? `<a href="tg://user?id=${member.user_id}">${escapeHtml(member.full_name || 'User')}</a>`
      : member.username
        ? `@${member.username}`
        : member.full_name;

  const base = mode === 'html' ? escapeHtml(template) : template;
  const safeName = mode === 'html' ? escapeHtml(member.full_name) : member.full_name;
  const safeTitle = mode === 'html' ? escapeHtml(chatTitle) : chatTitle;

  return base
    .replaceAll('{mention}', mention)
    .replaceAll('{name}', safeName)
    .replaceAll('{chat_title}', safeTitle);
}

export const SYSTEM_TG_ACCOUNT_IDS = new Set([1087968824, 777000, 136817688]);

export interface TargetResolutionResult {
  member: GroupMember | null;
  numericUserId: number | null;
  mentionUsername: string | null;
  matchedArgIndex: number | null;
  remainingArgs: string[];
  resolvedFromReply: boolean;
}

function cleanMentionToken(token: string): string | null {
  const trimmed = token.trim().replace(/[.,:;!?]+$/, '');
  const tmeMatch = trimmed.match(/^(?:https?:\/\/)?(?:www\.)?t(?:elegram)?\.me\/([A-Za-z][A-Za-z0-9_]{3,})$/i);
  if (tmeMatch) {
    return tmeMatch[1].toLowerCase();
  }
  if (!trimmed.startsWith('@') || trimmed.length <= 1) return null;
  const clean = trimmed.slice(1).toLowerCase();
  return clean || null;
}

export function formatUnresolvedTargetError(params: {
  username: string;
  mtprotoConfigured: boolean;
  mtprotoError?: string | null;
}): string {
  const uname = params.username.trim().replace(/^@/, '');
  if (params.mtprotoConfigured) {
    const extra = params.mtprotoError ? ` (${params.mtprotoError})` : '';
    return (
      `Could not find @${uname} on Telegram${extra}. ` +
      `Verify the username spelling, reply to any message from @${uname}, or pass their numeric User ID.`
    );
  }
  return (
    `Could not resolve @${uname} yet — Telegram's Bot API cannot look up @usernames for members who haven't messaged or joined since the bot started.\n\n` +
    `How to target @${uname} right now:\n` +
    `1) Reply to any message from @${uname} with /ban (or your command)\n` +
    `2) Pass their numeric User ID (e.g. /ban 123456789)\n` +
    `3) Add TELEGRAM_SESSION in Studio Secrets (+ Publish) so @usernames resolve automatically.`
  );
}

export function resolveTargetWithArgs(
  args: string[],
  replySenderId: number | null,
  members: GroupMember[],
  options?: { botUsername?: string }
): TargetResolutionResult {
  if (replySenderId !== null) {
    const found = members.find((m) => m.user_id === replySenderId) ?? null;
    return {
      member: found,
      numericUserId: replySenderId,
      mentionUsername: null,
      matchedArgIndex: null,
      remainingArgs: [...args],
      resolvedFromReply: true,
    };
  }

  const botClean = options?.botUsername?.replace(/^@/, '').toLowerCase() || '';
  const hasOtherTarget = args.some((a, i) => {
    const m = cleanMentionToken(a);
    if (m && m !== botClean) return true;
    const t = a.trim().replace(/[.,:;!?]+$/, '');
    return /^\d{5,}$/.test(t) && i >= 0;
  });

  for (let idx = 0; idx < args.length; idx++) {
    const token = args[idx].trim().replace(/[.,:;!?]+$/, '');
    if (/^\d+$/.test(token)) {
      const uid = Number(token);
      const found = members.find((m) => m.user_id === uid) ?? null;
      if (found || token.length >= 5) {
        return {
          member: found,
          numericUserId: uid,
          mentionUsername: null,
          matchedArgIndex: idx,
          remainingArgs: args.filter((_, i) => i !== idx),
          resolvedFromReply: false,
        };
      }
    }
    const clean = cleanMentionToken(token);
    if (clean) {
      if (botClean && clean === botClean && hasOtherTarget) {
        continue;
      }
      const found = members.find((m) => (m.username ?? '').toLowerCase() === clean) ?? null;
      return {
        member: found,
        numericUserId: found?.user_id ?? null,
        mentionUsername: clean,
        matchedArgIndex: idx,
        remainingArgs: args.filter((_, i) => i !== idx),
        resolvedFromReply: false,
      };
    }
  }

  return {
    member: null,
    numericUserId: null,
    mentionUsername: null,
    matchedArgIndex: null,
    remainingArgs: [...args],
    resolvedFromReply: false,
  };
}

export function resolveTargetMember(
  args: string[],
  replySenderId: number | null,
  members: GroupMember[]
): GroupMember | null {
  return resolveTargetWithArgs(args, replySenderId, members).member;
}

export interface TagAllChunk {
  text: string;
  htmlText: string;
  count: number;
  chunkIndex: number;
  totalChunks: number;
}

export interface TagAllChunksResult {
  chunks: TagAllChunk[];
  totalCount: number;
  chunkCount: number;
  maxMentionsPerChunk: number;
}

export const TAGALL_DEFAULT_CHUNK_SIZE = 100;
export const TAGALL_SAFE_MAX_CHARS = 4000;
export const TAGALL_SAFE_MAX_RAW_HTML = 16000;

function formatCompactTagLabel(fullName: string, level: 'full' | 'compact' | 'mini'): string {
  const clean = (fullName || 'Member').trim().replace(/\s+/g, ' ');
  if (level === 'full') {
    return clean.length > 24 ? clean.slice(0, 23).trimEnd() + '…' : clean;
  }
  const first = clean.split(' ')[0] || 'Member';
  const maxLen = level === 'mini' ? 10 : 14;
  return first.length > maxLen ? first.slice(0, maxLen - 1).trimEnd() + '…' : first;
}

export function buildTagAllChunks(
  members: Array<Pick<GroupMember, 'user_id' | 'username' | 'full_name' | 'is_active' | 'is_bot'>>,
  note: string,
  maxChars: number = TAGALL_SAFE_MAX_CHARS,
  maxMentionsPerChunk: number = TAGALL_DEFAULT_CHUNK_SIZE
): TagAllChunksResult {
  const seenIds = new Set<number>();
  const activeHumans: Array<Pick<GroupMember, 'user_id' | 'username' | 'full_name' | 'is_active' | 'is_bot'>> = [];
  for (const m of members) {
    if (!m.is_active || m.is_bot || SYSTEM_TG_ACCOUNT_IDS.has(m.user_id)) continue;
    if (seenIds.has(m.user_id)) continue;
    seenIds.add(m.user_id);
    activeHumans.push(m);
  }

  const rawNote = note.trim() || 'Attention everyone!';
  const cleanNote = rawNote.length > 300 ? rawNote.slice(0, 297).trimEnd() + '...' : rawNote;

  if (activeHumans.length === 0) {
    const emptyMsg = 'No active group members tracked yet.';
    return {
      chunks: [
        {
          text: emptyMsg,
          htmlText: escapeHtml(emptyMsg),
          count: 0,
          chunkIndex: 1,
          totalChunks: 1,
        },
      ],
      totalCount: 0,
      chunkCount: 1,
      maxMentionsPerChunk,
    };
  }

  const labelLevel: 'full' | 'compact' | 'mini' =
    activeHumans.length > 60 ? 'mini' : activeHumans.length > 25 ? 'compact' : 'full';
  const rawChunks: Array<{ htmlTags: string[]; plainTags: string[]; count: number }> = [];
  let curHtmlTags: string[] = [];
  let curPlainTags: string[] = [];
  let curHtmlLen = 0;
  let curVisibleLen = 0;

  // Reserve room for header like "<b>note (99/99)</b>\n\n"
  const headerReserve = Math.max(cleanNote.length + 32, 64);
  const effectiveVisibleMax = Math.max(400, maxChars - headerReserve);
  const effectiveRawHtmlMax = Math.max(effectiveVisibleMax, TAGALL_SAFE_MAX_RAW_HTML - headerReserve * 2);

  for (const member of activeHumans) {
    const label = formatCompactTagLabel(member.full_name, labelLevel);
    const cleanUsername = member.username ? member.username.replace(/^@/, '') : null;
    const htmlTag = cleanUsername
      ? `@${escapeHtml(cleanUsername)}`
      : `<a href="tg://user?id=${member.user_id}">${escapeHtml(label)}</a>`;
    const plainTag = cleanUsername ? `@${cleanUsername}` : label;

    const visibleTokenLen = cleanUsername ? plainTag.length : label.length;
    const wouldExceedCount = curHtmlTags.length >= maxMentionsPerChunk;
    const wouldExceedVisibleLen =
      curHtmlTags.length > 0 && curVisibleLen + visibleTokenLen + 1 > effectiveVisibleMax;
    const wouldExceedRawHtml =
      curHtmlTags.length > 0 && curHtmlLen + htmlTag.length + 1 > effectiveRawHtmlMax;

    if (wouldExceedCount || wouldExceedVisibleLen || wouldExceedRawHtml) {
      rawChunks.push({
        htmlTags: curHtmlTags,
        plainTags: curPlainTags,
        count: curHtmlTags.length,
      });
      curHtmlTags = [];
      curPlainTags = [];
      curHtmlLen = 0;
      curVisibleLen = 0;
    }

    curHtmlTags.push(htmlTag);
    curPlainTags.push(plainTag);
    curHtmlLen += htmlTag.length + 1;
    curVisibleLen += visibleTokenLen + 1;
  }

  if (curHtmlTags.length > 0) {
    rawChunks.push({
      htmlTags: curHtmlTags,
      plainTags: curPlainTags,
      count: curHtmlTags.length,
    });
  }

  const totalChunks = rawChunks.length;
  const chunks: TagAllChunk[] = rawChunks.map((rc, idx) => {
    const partSuffix = totalChunks > 1 ? ` (${idx + 1}/${totalChunks})` : '';
    const htmlHeader = `<b>${escapeHtml(cleanNote)}${partSuffix}</b>\n\n`;
    const plainHeader = `${cleanNote}${partSuffix}\n\n`;
    return {
      text: plainHeader + rc.plainTags.join(' · '),
      htmlText: htmlHeader + rc.htmlTags.join(' '),
      count: rc.count,
      chunkIndex: idx + 1,
      totalChunks,
    };
  });

  return {
    chunks,
    totalCount: activeHumans.length,
    chunkCount: totalChunks,
    maxMentionsPerChunk,
  };
}

export function formatTagAllCoverageNoteHtml(params: {
  taggedCount: number;
  chunkCount: number;
  chatMemberCount: number | null;
  botIsAdmin: boolean;
  canReadAllGroupMessages: boolean | null;
  mtprotoDiagnostic?: string | null;
}): string | null {
  const {
    taggedCount,
    chunkCount,
    chatMemberCount,
    botIsAdmin,
    canReadAllGroupMessages,
    mtprotoDiagnostic,
  } = params;
  const notes: string[] = [];

  if (chunkCount > 1) {
    notes.push(
      `Split into ${chunkCount} messages because Telegram limits each message to 100 mention tags & 4,096 chars.`
    );
  }

  if (chatMemberCount !== null && chatMemberCount > taggedCount + 1) {
    if (!botIsAdmin && canReadAllGroupMessages === false) {
      notes.push(
        `Tagged ${taggedCount}/${chatMemberCount} known members. Make this bot an Admin (or disable Group Privacy in @BotFather), run /tagsetup for 1-tap registration, or use /notifyall <msg> to alert all ${chatMemberCount} members.`
      );
    } else {
      notes.push(
        `Tagged ${taggedCount}/${chatMemberCount} tracked members (${chatMemberCount - taggedCount} silent member(s) haven't sent a message/reaction/button tap since the bot started). Run /syncmembers, pin /tagsetup for 1-tap join, or use /notifyall <msg> to notify all ${chatMemberCount} members.`
      );
    }
    if (mtprotoDiagnostic) {
      notes.push(mtprotoDiagnostic);
    }
  }

  if (notes.length === 0) return null;
  return `\n\n<i>${escapeHtml(notes.join(' '))}</i>`;
}

export function formatNotifyAllHtml(rawText: string): string {
  return `<b>📢 Group Announcement</b>\n\n${escapeHtml(rawText.trim())}`;
}

export const TAGALL_BUZZ_CHUNK_SIZE = 5;

export function computeAntiSpamTagDelayMs(chunkIndex: number, totalChunks: number): number {
  if (chunkIndex <= 0) return 0;
  if (totalChunks <= 5) return 1100;
  // Keep sustained batches under Telegram's 20 messages/minute group spam limit (1 msg / 3.2s)
  return chunkIndex < 5 ? 1200 : 3200;
}

export function buildTagFiveChunks(
  members: Array<Pick<GroupMember, 'user_id' | 'username' | 'full_name' | 'is_active' | 'is_bot'>>,
  note: string,
  style: 'visible' | 'hidden' = 'visible'
): TagAllChunksResult {
  const seenIds = new Set<number>();
  const activeHumans: Array<Pick<GroupMember, 'user_id' | 'username' | 'full_name' | 'is_active' | 'is_bot'>> = [];
  for (const m of members) {
    if (!m.is_active || m.is_bot || SYSTEM_TG_ACCOUNT_IDS.has(m.user_id)) continue;
    if (seenIds.has(m.user_id)) continue;
    seenIds.add(m.user_id);
    activeHumans.push(m);
  }

  const rawNote = note.trim() || 'Attention everyone!';
  const cleanNote = rawNote.length > 300 ? rawNote.slice(0, 297).trimEnd() + '...' : rawNote;

  if (activeHumans.length === 0) {
    const emptyMsg = 'No active group members tracked yet.';
    return {
      chunks: [
        {
          text: emptyMsg,
          htmlText: escapeHtml(emptyMsg),
          count: 0,
          chunkIndex: 1,
          totalChunks: 1,
        },
      ],
      totalCount: 0,
      chunkCount: 1,
      maxMentionsPerChunk: TAGALL_BUZZ_CHUNK_SIZE,
    };
  }

  const groups: Array<typeof activeHumans> = [];
  for (let i = 0; i < activeHumans.length; i += TAGALL_BUZZ_CHUNK_SIZE) {
    groups.push(activeHumans.slice(i, i + TAGALL_BUZZ_CHUNK_SIZE));
  }

  const totalChunks = groups.length;
  const chunks: TagAllChunk[] = groups.map((group, idx) => {
    const partSuffix = totalChunks > 1 ? ` (${idx + 1}/${totalChunks})` : '';
    if (style === 'hidden') {
      // Zero-width/emoji mention trick so every user gets a real push notification without name wall spam
      const hiddenHtmlTags = group.map(
        (m) => `<a href="tg://user?id=${m.user_id}">\u2063</a>`
      );
      const htmlText = `<b>📣 ${escapeHtml(cleanNote)}${partSuffix}</b> ${hiddenHtmlTags.join('')}`;
      const text = `📣 ${cleanNote}${partSuffix}`;
      return {
        text,
        htmlText,
        count: group.length,
        chunkIndex: idx + 1,
        totalChunks,
      };
    }

    const htmlTags = group.map((m) => {
      const cleanUsername = m.username ? m.username.replace(/^@/, '') : null;
      if (cleanUsername) return `@${escapeHtml(cleanUsername)}`;
      const label = formatCompactTagLabel(m.full_name, 'full');
      return `<a href="tg://user?id=${m.user_id}">${escapeHtml(label)}</a>`;
    });
    const plainTags = group.map((m) => {
      const cleanUsername = m.username ? m.username.replace(/^@/, '') : null;
      return cleanUsername ? `@${cleanUsername}` : formatCompactTagLabel(m.full_name, 'full');
    });

    return {
      text: `${cleanNote}${partSuffix}\n\n${plainTags.join(' · ')}`,
      htmlText: `<b>${escapeHtml(cleanNote)}${partSuffix}</b>\n\n${htmlTags.join(' ')}`,
      count: group.length,
      chunkIndex: idx + 1,
      totalChunks,
    };
  });

  return {
    chunks,
    totalCount: activeHumans.length,
    chunkCount: totalChunks,
    maxMentionsPerChunk: TAGALL_BUZZ_CHUNK_SIZE,
  };
}

export interface TagBackupMemberRecord {
  userId: number;
  username: string | null;
  fullName: string;
}

export function formatTagExportJson(
  members: Array<Pick<GroupMember, 'user_id' | 'username' | 'full_name' | 'is_active' | 'is_bot'>>
): string {
  const seen = new Set<number>();
  const compact: Array<{ id: number; u?: string; n: string }> = [];
  for (const m of members) {
    if (!m.is_active || m.is_bot || SYSTEM_TG_ACCOUNT_IDS.has(m.user_id)) continue;
    if (seen.has(m.user_id)) continue;
    seen.add(m.user_id);
    const entry: { id: number; u?: string; n: string } = {
      id: m.user_id,
      n: (m.full_name || 'Member').slice(0, 64),
    };
    if (m.username) {
      entry.u = m.username.replace(/^@/, '');
    }
    compact.push(entry);
  }
  return JSON.stringify(compact);
}

export function parseTagImportBackup(
  rawText: string,
  entities?: Array<{
    type: string;
    offset: number;
    length: number;
    user?: { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string };
  }>
): TagBackupMemberRecord[] {
  const byId = new Map<number, TagBackupMemberRecord>();

  if (entities) {
    for (const ent of entities) {
      if (ent.type === 'text_mention' && ent.user && !ent.user.is_bot && !SYSTEM_TG_ACCOUNT_IDS.has(ent.user.id)) {
        const fullName =
          [ent.user.first_name, ent.user.last_name].filter(Boolean).join(' ').trim() ||
          rawText.slice(ent.offset, ent.offset + ent.length).trim() ||
          'Member';
        byId.set(ent.user.id, {
          userId: ent.user.id,
          username: ent.user.username?.replace(/^@/, '') || null,
          fullName,
        });
      } else if (ent.type === 'text_link' && (ent as { url?: string }).url) {
        const url = String((ent as { url?: string }).url);
        const match = /^tg:\/\/user\?id=(\d+)$/i.exec(url);
        if (match) {
          const uid = Number(match[1]);
          if (uid > 0 && !SYSTEM_TG_ACCOUNT_IDS.has(uid) && !byId.has(uid)) {
            const label = rawText.slice(ent.offset, ent.offset + ent.length).trim() || 'Member';
            byId.set(uid, { userId: uid, username: null, fullName: label });
          }
        }
      }
    }
  }

  const trimmed = rawText.trim();
  const jsonStart = trimmed.indexOf('[');
  const jsonEnd = trimmed.lastIndexOf(']');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1));
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const uid = Number((item as { id?: unknown; user_id?: unknown }).id ?? (item as { user_id?: unknown }).user_id);
          if (!Number.isSafeInteger(uid) || uid <= 0 || SYSTEM_TG_ACCOUNT_IDS.has(uid)) continue;
          const unameRaw = (item as { u?: unknown; username?: unknown }).u ?? (item as { username?: unknown }).username;
          const nameRaw = (item as { n?: unknown; full_name?: unknown }).n ?? (item as { full_name?: unknown }).full_name;
          const username = typeof unameRaw === 'string' && unameRaw.trim() ? unameRaw.trim().replace(/^@/, '') : null;
          const fullName = typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw.trim() : username || `User ${uid}`;
          byId.set(uid, { userId: uid, username, fullName });
        }
      }
    } catch {
      // Fall through to ID parsing
    }
  }

  return [...byId.values()];
}

export interface TagAllBuildResult {
  text: string;
  htmlText: string;
  mode: 'full' | 'chunked';
  taggedCount: number;
  totalCount: number;
  chunkCount: number;
  charLength: number;
}

export function buildTagAllMessage(
  members: Array<Pick<GroupMember, 'user_id' | 'username' | 'full_name' | 'is_active' | 'is_bot'>>,
  note: string,
  maxLen: number = MAX_TELEGRAM_MESSAGE_LEN
): TagAllBuildResult {
  const res = buildTagAllChunks(members, note, Math.min(maxLen, TAGALL_SAFE_MAX_CHARS), TAGALL_DEFAULT_CHUNK_SIZE);
  const combinedPlain = res.chunks.map((c) => c.text).join('\n\n');
  const firstHtml = res.chunks[0]?.htmlText ?? '';
  return {
    text: combinedPlain,
    htmlText: firstHtml,
    mode: res.chunkCount > 1 ? 'chunked' : 'full',
    taggedCount: res.totalCount,
    totalCount: res.totalCount,
    chunkCount: res.chunkCount,
    charLength: firstHtml.length,
  };
}

export type BotPermissionKey =
  | 'can_delete_messages'
  | 'can_restrict_members'
  | 'can_pin_messages'
  | 'can_promote_members';

export interface BotAdminRightsInput {
  status: string;
  can_delete_messages?: boolean;
  can_restrict_members?: boolean;
  can_pin_messages?: boolean;
  can_promote_members?: boolean;
  can_manage_chat?: boolean;
  can_invite_users?: boolean;
  can_manage_video_chats?: boolean;
}

export interface BotPermissionCheckResult {
  ok: boolean;
  isAdmin: boolean;
  missingLabels: string[];
  debugHtml: string;
  debugPlain: string;
}

const PERMISSION_LABELS: Record<BotPermissionKey, string> = {
  can_delete_messages: 'Delete Messages',
  can_restrict_members: 'Ban Users (Restrict Members)',
  can_pin_messages: 'Pin Messages',
  can_promote_members: 'Add New Admins (Promote/Demote)',
};

export function evaluateBotAdminPermissions(
  botMember: BotAdminRightsInput | null,
  requiredKeys: BotPermissionKey[],
  commandName: string
): BotPermissionCheckResult {
  const status = botMember?.status ?? 'left';
  const isCreator = status === 'creator' || status === 'owner';
  const isAdmin = isCreator || status === 'administrator';

  const missingKeys: BotPermissionKey[] = [];
  for (const key of requiredKeys) {
    if (isCreator) continue;
    if (!isAdmin || !botMember?.[key]) {
      missingKeys.push(key);
    }
  }

  const ok = isAdmin && missingKeys.length === 0;
  const missingLabels = [
    ...(!isAdmin ? ['Administrator Role'] : []),
    ...missingKeys.map((k) => PERMISSION_LABELS[k]),
  ];

  const linesPlain: string[] = [
    `Permission Debug for /${commandName}:`,
    `• Bot Group Status: ${isAdmin ? status.toUpperCase() : `${status.toUpperCase()} (Not Admin)`}`,
    `• Required Permissions:`,
    ...requiredKeys.map((k) => {
      const granted = isCreator || (isAdmin && Boolean(botMember?.[k]));
      return `  ${granted ? '✅' : '❌'} ${PERMISSION_LABELS[k]}`;
    }),
  ];
  if (!ok) {
    linesPlain.push(
      `Fix: Open Group Settings → Administrators → select this bot and enable: ${missingLabels.join(', ')}.`
    );
  }

  const linesHtml: string[] = [
    `<b>Permission Debug for /${escapeHtml(commandName)}</b>`,
    `• <b>Bot Group Status:</b> ${isAdmin ? escapeHtml(status.toUpperCase()) : `${escapeHtml(status.toUpperCase())} (Not Admin)`}`,
    `• <b>Required Permissions:</b>`,
    ...requiredKeys.map((k) => {
      const granted = isCreator || (isAdmin && Boolean(botMember?.[k]));
      return `  ${granted ? '✅' : '❌'} ${escapeHtml(PERMISSION_LABELS[k])}`;
    }),
  ];
  if (!ok) {
    linesHtml.push(
      `\n<i>Fix: Group Settings → Administrators → select this bot and enable: <b>${escapeHtml(missingLabels.join(', '))}</b>.</i>`
    );
  }

  return {
    ok,
    isAdmin,
    missingLabels,
    debugHtml: linesHtml.join('\n'),
    debugPlain: linesPlain.join('\n'),
  };
}

export interface PromoteRightsEvaluation {
  ok: boolean;
  rights: {
    can_manage_chat: boolean;
    can_delete_messages: boolean;
    can_manage_video_chats: boolean;
    can_restrict_members: boolean;
    can_invite_users: boolean;
    can_pin_messages: boolean;
  };
  reason?: string;
}

export function evaluatePromoteBotRights(botMember: BotAdminRightsInput | null): PromoteRightsEvaluation {
  const status = botMember?.status ?? 'left';
  const isCreator = status === 'creator' || status === 'owner';
  const rights = {
    can_manage_chat: isCreator || Boolean(botMember?.can_manage_chat),
    can_delete_messages: isCreator || Boolean(botMember?.can_delete_messages),
    can_manage_video_chats: isCreator || Boolean(botMember?.can_manage_video_chats),
    can_restrict_members: isCreator || Boolean(botMember?.can_restrict_members),
    can_invite_users: isCreator || Boolean(botMember?.can_invite_users),
    can_pin_messages: isCreator || Boolean(botMember?.can_pin_messages),
  };

  const hasAnyRight = Object.values(rights).some(Boolean);
  if (!hasAnyRight) {
    return {
      ok: false,
      rights,
      reason:
        'I only have "Add New Admins" enabled with zero other admin permissions to grant. Telegram treats promoting with all permissions disabled as a demotion/no-op. Enable at least one permission (e.g., Delete Messages, Ban Users, or Pin Messages) for me first.',
    };
  }
  return { ok: true, rights };
}

export type ModerationAction =
  | 'ban'
  | 'unban'
  | 'kick'
  | 'mute'
  | 'unmute'
  | 'promote'
  | 'demote'
  | 'warn';

export interface TargetValidationInput {
  action: ModerationAction;
  actorId: number | null;
  botId: number;
  targetId: number;
  targetName: string;
  targetStatus?: string | null;
  targetIsBot?: boolean;
  targetCanBeEdited?: boolean | null;
}

export interface TargetValidationResult {
  allowed: boolean;
  reason?: string;
  ownerLocked?: boolean;
}

export function validateModerationTarget(input: TargetValidationInput): TargetValidationResult {
  const { action, actorId, botId, targetId, targetName, targetStatus, targetIsBot, targetCanBeEdited } = input;
  const status = (targetStatus ?? '').toLowerCase();

  if (targetId === botId) {
    return { allowed: false, reason: `I cannot /${action} myself.` };
  }
  if (SYSTEM_TG_ACCOUNT_IDS.has(targetId)) {
    return { allowed: false, reason: 'Cannot moderate anonymous admin or linked Telegram channel posts.' };
  }
  if (actorId !== null && targetId === actorId && action !== 'unban' && action !== 'unmute') {
    return { allowed: false, reason: `You cannot /${action} yourself.` };
  }

  const isTargetCreator = status === 'creator' || status === 'owner';
  const isTargetAdmin = isTargetCreator || status === 'administrator';

  if (action === 'ban' || action === 'kick' || action === 'mute' || action === 'warn') {
    if (isTargetAdmin) {
      return { allowed: false, reason: `Cannot ${action} a group ${isTargetCreator ? 'creator' : 'administrator'}.` };
    }
    if ((action === 'kick' || action === 'mute') && (status === 'left' || status === 'kicked')) {
      return { allowed: false, reason: `Cannot ${action} ${targetName}: user is not currently in the group.` };
    }
    return { allowed: true };
  }

  if (action === 'unban') {
    if (status && status !== 'kicked' && status !== 'left') {
      return { allowed: false, reason: `${targetName} is not banned in this group.` };
    }
    return { allowed: true };
  }

  if (action === 'unmute') {
    if (isTargetAdmin) {
      return { allowed: false, reason: `${targetName} is an admin and cannot be muted/unmuted.` };
    }
    return { allowed: true };
  }

  if (action === 'promote') {
    if (isTargetCreator) {
      return { allowed: false, reason: 'Cannot modify the group creator.' };
    }
    if (targetIsBot) {
      return { allowed: false, reason: 'Cannot promote another bot via /promote; manage bot admins in Telegram Group Settings.' };
    }
    if (status === 'left' || status === 'kicked') {
      return { allowed: false, reason: `Cannot promote ${targetName}: user is not currently in the group.` };
    }
    if (status === 'administrator' && targetCanBeEdited === false) {
      return { allowed: false, ownerLocked: true };
    }
    return { allowed: true };
  }

  if (action === 'demote') {
    if (isTargetCreator) {
      return { allowed: false, reason: 'Cannot demote the group creator.' };
    }
    if (status && status !== 'administrator') {
      return { allowed: false, reason: `${targetName} is not an administrator.` };
    }
    if (status === 'administrator' && targetCanBeEdited === false) {
      return { allowed: false, ownerLocked: true };
    }
    return { allowed: true };
  }

  return { allowed: true };
}

export function parseDurationMinutes(token: string): number | null {
  const clean = token.trim().toLowerCase().replace(/[.,:;!?]+$/, '');
  const match = clean.match(/^(\d+)(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks)?$/);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unitRaw = match[2] ?? 'm';
  const unit = unitRaw.startsWith('h')
    ? 'h'
    : unitRaw.startsWith('d')
      ? 'd'
      : unitRaw.startsWith('w')
        ? 'w'
        : 'm';
  const multiplier =
    unit === 'm' ? 1 : unit === 'h' ? 60 : unit === 'd' ? 1440 : unit === 'w' ? 10080 : 1;
  const total = amount * multiplier;
  if (total <= 0 || total > 525600) return null; // cap at 1 year (Telegram max ~366d)
  return total;
}

export function extractMuteMinutes(args: string[], targetResolvedFromReply: boolean, targetUserId: number): number | null {
  for (const arg of args) {
    const trimmed = arg.trim();
    if (!targetResolvedFromReply && /^\d+$/.test(trimmed) && Number(trimmed) === targetUserId) {
      continue;
    }
    const parsed = parseDurationMinutes(trimmed);
    if (parsed !== null) {
      return parsed;
    }
  }
  return null;
}

export function chunkTelegramText(text: string, maxLen: number = MAX_TELEGRAM_MESSAGE_LEN): string[] {
  const clean = text.trim() || 'I could not generate a response. Please try again.';
  const chunks: string[] = [];
  for (let i = 0; i < clean.length; i += maxLen) {
    chunks.push(clean.slice(i, i + maxLen));
  }
  return chunks;
}

function formatTelegramTableLines(tableLines: string[]): string {
  const parsed = tableLines
    .filter((l) => !/^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(l.trim()))
    .map((l) =>
      l
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim())
    );
  if (parsed.length === 0) return '';
  const colCount = Math.max(...parsed.map((r) => r.length));
  const widths = Array.from({ length: colCount }, (_, idx) =>
    Math.min(26, Math.max(3, ...parsed.map((r) => (r[idx] || '').length)))
  );
  const formattedRows = parsed.map((row) =>
    widths
      .map((w, idx) => (row[idx] || '').slice(0, w).padEnd(w, ' '))
      .join(' | ')
      .trimEnd()
  );
  if (formattedRows.length > 1) {
    const divider = widths.map((w) => '─'.repeat(w)).join('─┼─');
    formattedRows.splice(1, 0, divider);
  }
  return `<pre>${escapeHtml(formattedRows.join('\n'))}</pre>`;
}

function formatInlineMarkdownToTelegramHtml(rawLine: string): string {
  const inlineCodeTokens: string[] = [];
  let working = rawLine.replace(/`([^`\n]+)`/g, (_, code: string) => {
    const idx = inlineCodeTokens.length;
    inlineCodeTokens.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  working = escapeHtml(working);
  working = working.replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>');
  working = working.replace(/__([^_\n]+?)__/g, '<b>$1</b>');
  working = working.replace(
    /(^|[\s(>])\*([^*\n]*?[^\s*\n])\*(?=[\s.,!?;:)<]|$)/g,
    '$1<i>$2</i>'
  );
  working = working.replace(
    /(^|[\s(>])_([^_\n]*?[^\s_\n])_(?=[\s.,!?;:)<]|$)/g,
    '$1<i>$2</i>'
  );

  working = working.replace(/\u0000CODE(\d+)\u0000/g, (_, idxStr: string) => {
    return inlineCodeTokens[Number(idxStr)] ?? '';
  });
  return working;
}

export function formatMarkdownToTelegramHtml(markdown: string): string {
  const normalized = (markdown || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';

  const blockTokens: string[] = [];
  const withCodePlaceholders = normalized.replace(
    /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g,
    (_, _lang: string, body: string) => {
      const idx = blockTokens.length;
      const cleanBody = body.replace(/^\n+|\n+$/g, '');
      blockTokens.push(`<pre>${escapeHtml(cleanBody)}</pre>`);
      return `\n\u0000BLOCK${idx}\u0000\n`;
    }
  );

  const lines = withCodePlaceholders.split('\n');
  const outLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    const blockMatch = trimmed.match(/^\u0000BLOCK(\d+)\u0000$/);
    if (blockMatch) {
      outLines.push(blockTokens[Number(blockMatch[1])] ?? '');
      continue;
    }

    if (!trimmed) {
      outLines.push('');
      continue;
    }

    const isTableRow = trimmed.includes('|') && (trimmed.startsWith('|') || trimmed.split('|').length >= 3);
    if (
      isTableRow &&
      i + 1 < lines.length &&
      /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(lines[i + 1].trim())
    ) {
      const tableGroup: string[] = [lines[i], lines[i + 1]];
      let j = i + 2;
      while (j < lines.length) {
        const nextTrim = lines[j].trim();
        if (!nextTrim.includes('|') || nextTrim.length < 3) break;
        tableGroup.push(lines[j]);
        j++;
      }
      const tableHtml = formatTelegramTableLines(tableGroup);
      if (tableHtml) outLines.push(tableHtml);
      i = j - 1;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      let j = i;
      while (j < lines.length && /^>\s?/.test(lines[j].trim())) {
        quoteLines.push(formatInlineMarkdownToTelegramHtml(lines[j].trim().replace(/^>\s?/, '')));
        j++;
      }
      outLines.push(`<blockquote>${quoteLines.join('\n')}</blockquote>`);
      i = j - 1;
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      outLines.push('───────────────');
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      outLines.push(`<b><u>${formatInlineMarkdownToTelegramHtml(headingMatch[1].trim())}</u></b>`);
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const indent = /^\s{2,}/.test(line) ? '  ◦ ' : '• ';
      outLines.push(`${indent}${formatInlineMarkdownToTelegramHtml(trimmed.replace(/^[-*•]\s+/, ''))}`);
      continue;
    }

    outLines.push(formatInlineMarkdownToTelegramHtml(line));
  }

  return outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function buildTelegramHtmlChunks(markdown: string, maxHtmlLen = 3500): string[] {
  const clean = (markdown || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const fullHtml = formatMarkdownToTelegramHtml(clean);
  if (fullHtml.length <= maxHtmlLen) {
    return [fullHtml];
  }

  const blocks: string[] = [];
  const lines = clean.split('\n');
  let i = 0;
  while (i < lines.length) {
    if (lines[i].trim().startsWith('```')) {
      const codeBuf: string[] = [lines[i]];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeBuf.push(lines[i]);
        i++;
      }
      if (i < lines.length) {
        codeBuf.push(lines[i]);
        i++;
      }
      blocks.push(codeBuf.join('\n'));
      continue;
    }
    blocks.push(lines[i]);
    i++;
  }

  const chunks: string[] = [];
  let buf: string[] = [];

  const flushBuf = () => {
    const joined = buf.join('\n').trim();
    if (!joined) {
      buf = [];
      return;
    }
    const html = formatMarkdownToTelegramHtml(joined);
    if (html) chunks.push(html);
    buf = [];
  };

  for (const block of blocks) {
    const candidate = [...buf, block].join('\n').trim();
    const candidateHtml = formatMarkdownToTelegramHtml(candidate);
    if (candidateHtml.length <= maxHtmlLen) {
      buf.push(block);
    } else if (buf.length > 0) {
      flushBuf();
      if (formatMarkdownToTelegramHtml(block).length <= maxHtmlLen) {
        buf.push(block);
      } else {
        for (const subPlain of chunkTelegramText(block, Math.floor(maxHtmlLen * 0.72))) {
          const subHtml = formatMarkdownToTelegramHtml(subPlain);
          if (subHtml) chunks.push(subHtml);
        }
      }
    } else {
      for (const subPlain of chunkTelegramText(block, Math.floor(maxHtmlLen * 0.72))) {
        const subHtml = formatMarkdownToTelegramHtml(subPlain);
        if (subHtml) chunks.push(subHtml);
      }
    }
  }
  flushBuf();

  return chunks;
}

export const TELEGRAM_DELETE_BATCH_SIZE = 100;

export interface PurgeRangeResult {
  ok: boolean;
  batches: number[][];
  totalIds: number;
  error?: string;
}

export interface PurgeRequestPlan {
  ok: boolean;
  startId: number;
  endId: number;
  totalIds: number;
  silent: boolean;
  isAll: boolean;
  error?: string;
}

export function parsePurgeCountArg(rawArg: string | undefined): number | 'all' | null {
  const normalized = (rawArg || '').trim().toLowerCase().replace(/[,_\s]/g, '');
  if (!normalized) return null;
  if (
    normalized === 'all' ||
    normalized === 'full' ||
    normalized === 'sab' ||
    normalized === 'saare' ||
    normalized === 'sara' ||
    normalized === 'max'
  ) {
    return 'all';
  }

  const suffixMatch = normalized.match(/^(\d+(?:\.\d+)?)(k|m|l|lakh|lakhs|cr|crore|crores)?$/);
  if (!suffixMatch) return null;

  const base = Number(suffixMatch[1]);
  if (!Number.isFinite(base) || base <= 0) return null;

  const suffix = suffixMatch[2] || '';
  let multiplier = 1;
  if (suffix === 'k') multiplier = 1_000;
  else if (suffix === 'l' || suffix === 'lakh' || suffix === 'lakhs') multiplier = 100_000;
  else if (suffix === 'm') multiplier = 1_000_000;
  else if (suffix === 'cr' || suffix === 'crore' || suffix === 'crores') multiplier = 10_000_000;

  const total = Math.floor(base * multiplier);
  if (!Number.isSafeInteger(total) || total <= 0) return null;
  return total;
}

export function resolvePurgeRequest(params: {
  commandMessageId: number;
  repliedMessageId?: number | null;
  args?: string[];
  commandName?: string;
}): PurgeRequestPlan {
  const { commandMessageId, repliedMessageId, args = [], commandName = 'purge' } = params;
  if (!Number.isInteger(commandMessageId) || commandMessageId <= 0) {
    return {
      ok: false,
      startId: 0,
      endId: 0,
      totalIds: 0,
      silent: false,
      isAll: false,
      error: 'Invalid command message ID for purge.',
    };
  }

  let silent = commandName.toLowerCase() === 'spurge';
  const nonFlagArgs: string[] = [];
  for (const raw of args) {
    const clean = raw.trim().toLowerCase();
    if (!clean) continue;
    if (clean === 'silent' || clean === '-s' || clean === 'quiet' || clean === 's') {
      silent = true;
      continue;
    }
    nonFlagArgs.push(raw);
  }

  const parsedArg = parsePurgeCountArg(nonFlagArgs[0]);
  if (nonFlagArgs.length > 0 && parsedArg === null) {
    return {
      ok: false,
      startId: 0,
      endId: 0,
      totalIds: 0,
      silent,
      isAll: false,
      error: 'Invalid purge count. Use a number (e.g. /purge 5000, /purge 1cr), /purge all, or reply to a message.',
    };
  }

  let startId: number | null = null;
  let endId: number = commandMessageId;
  let isAll = false;

  if (parsedArg === 'all') {
    startId = 1;
    endId = commandMessageId;
    isAll = true;
  } else if (repliedMessageId !== undefined && repliedMessageId !== null) {
    if (!Number.isInteger(repliedMessageId) || repliedMessageId <= 0) {
      return {
        ok: false,
        startId: 0,
        endId: 0,
        totalIds: 0,
        silent,
        isAll: false,
        error: 'Invalid replied message ID for purge.',
      };
    }
    startId = repliedMessageId;
    if (typeof parsedArg === 'number') {
      endId = Math.min(commandMessageId, repliedMessageId + parsedArg);
    }
  } else if (typeof parsedArg === 'number') {
    startId = Math.max(1, commandMessageId - parsedArg);
    endId = commandMessageId;
    if (startId === 1 && parsedArg >= commandMessageId) {
      isAll = true;
    }
  }

  if (startId === null) {
    return {
      ok: false,
      startId: 0,
      endId: 0,
      totalIds: 0,
      silent,
      isAll: false,
      error:
        `Reply to an earlier message with /${commandName}, or pass any count: ` +
        `/${commandName} 5000, /${commandName} 1cr, or /${commandName} all.`,
    };
  }

  if (endId < startId) {
    return {
      ok: false,
      startId: 0,
      endId: 0,
      totalIds: 0,
      silent,
      isAll: false,
      error: `The replied message must be older than (above) your /${commandName} command.`,
    };
  }

  return {
    ok: true,
    startId,
    endId,
    totalIds: endId - startId + 1,
    silent,
    isAll,
  };
}

export function* iteratePurgeBatchesDescending(
  startMessageId: number,
  endMessageId: number,
  batchSize: number = TELEGRAM_DELETE_BATCH_SIZE
): Generator<number[]> {
  if (
    !Number.isInteger(startMessageId) ||
    !Number.isInteger(endMessageId) ||
    startMessageId <= 0 ||
    endMessageId < startMessageId
  ) {
    return;
  }
  const safeBatchSize = Math.max(1, Math.min(TELEGRAM_DELETE_BATCH_SIZE, Math.floor(batchSize)));
  for (let windowEnd = endMessageId; windowEnd >= startMessageId; windowEnd -= safeBatchSize) {
    const windowStart = Math.max(startMessageId, windowEnd - safeBatchSize + 1);
    const batch: number[] = [];
    for (let id = windowStart; id <= windowEnd; id++) {
      batch.push(id);
    }
    yield batch;
  }
}

export function buildPurgeMessageBatches(
  startMessageId: number,
  endMessageId: number,
  maxRange: number = Number.MAX_SAFE_INTEGER,
  batchSize: number = TELEGRAM_DELETE_BATCH_SIZE
): PurgeRangeResult {
  if (!Number.isInteger(startMessageId) || !Number.isInteger(endMessageId) || startMessageId <= 0 || endMessageId <= 0) {
    return { ok: false, batches: [], totalIds: 0, error: 'Invalid message IDs for purge.' };
  }
  if (endMessageId < startMessageId) {
    return {
      ok: false,
      batches: [],
      totalIds: 0,
      error: 'The replied message must be older than (above) your /purge command.',
    };
  }
  const span = endMessageId - startMessageId + 1;
  if (Number.isFinite(maxRange) && span > maxRange) {
    return {
      ok: false,
      batches: [],
      totalIds: 0,
      error: `Range covers ${span} message IDs (max ${maxRange} requested).`,
    };
  }
  if (span > 2_000_000) {
    return {
      ok: false,
      batches: [],
      totalIds: span,
      error: 'Use streaming iteratePurgeBatchesDescending() for >2M message spans.',
    };
  }
  const safeBatchSize = Math.max(1, Math.min(TELEGRAM_DELETE_BATCH_SIZE, batchSize));
  const batches: number[][] = [];
  for (let cur = startMessageId; cur <= endMessageId; cur += safeBatchSize) {
    const batch: number[] = [];
    const limit = Math.min(endMessageId, cur + safeBatchSize - 1);
    for (let id = cur; id <= limit; id++) {
      batch.push(id);
    }
    batches.push(batch);
  }
  return { ok: true, batches, totalIds: span };
}

export type TelegramDeleteErrorKind = 'rights' | 'not_found' | 'too_old' | 'rate_limit' | 'other';

export function classifyTelegramDeleteError(errMessage: string): TelegramDeleteErrorKind {
  const upper = (errMessage || '').toUpperCase();
  if (
    upper.includes('NOT ENOUGH RIGHTS') ||
    upper.includes('CHAT_ADMIN_REQUIRED') ||
    upper.includes('RIGHT_FORBIDDEN')
  ) {
    return 'rights';
  }
  if (
    upper.includes('TOO MANY REQUESTS') ||
    upper.includes('FLOOD_WAIT') ||
    upper.includes('RETRY AFTER')
  ) {
    return 'rate_limit';
  }
  if (
    upper.includes('MESSAGE TO DELETE NOT FOUND') ||
    upper.includes('MESSAGES TO DELETE NOT FOUND') ||
    upper.includes('MESSAGE_ID_INVALID') ||
    upper.includes('MESSAGES_EMPTY')
  ) {
    return 'not_found';
  }
  if (
    upper.includes("MESSAGE CAN'T BE DELETED") ||
    upper.includes('MESSAGE_DELETE_FORBIDDEN')
  ) {
    return 'too_old';
  }
  return 'other';
}

export function computeNextPurgeConcurrency(
  current: number,
  hitRateLimit: boolean,
  min = 1,
  max = 5
): number {
  const safeMin = Math.max(1, min);
  const safeMax = Math.max(safeMin, max);
  const cur = Math.min(safeMax, Math.max(safeMin, Math.floor(current)));
  if (hitRateLimit) {
    return Math.max(safeMin, Math.floor(cur / 2));
  }
  return Math.min(safeMax, cur + 1);
}

export function buildPurgeContinueUrl(
  webhookUrl?: string | null,
  observedOrigin?: string | null
): string | null {
  const tryOrigin = (raw?: string | null): string | null => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      return `${parsed.origin}/api/telegram/purge-continue`;
    } catch {
      return null;
    }
  };
  return tryOrigin(webhookUrl) || tryOrigin(observedOrigin);
}

export const NON_CA_SENTINEL = '[NON_CA_QUERY]';

export const CA_ONE_TIME_NOTICE =
  'I specialize strictly in Chartered Accountancy (CA / ICAI) studies & exams. Tag me whenever you have a CA doubt or voice/audio answer to evaluate!';

const CASUAL_ACK_PATTERN =
  /^(ok+|okay|kk?|thanks?|thank\s*you|thx|tq|ty|hm+|hmm+|yes|no|yeah|yep|nope|yup|haha+|lol|lmao|nice|great|cool|good|gm|gn|good\s*(morning|night|evening)|hi+|hello+|hey+|bye+|done|got\s*it|noted|sure|alright|haan|ji|accha|achha|theek|thik|dhanyawad|shukriya|bhai|bro|sir|maam|mam)[!.,?\s]*$/i;

export function isCasualAckOrGreeting(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (CASUAL_ACK_PATTERN.test(clean)) return true;
  // Emoji/punctuation-only strings with no letters or digits
  const strippedAlphaNum = clean.replace(/[\p{L}\p{N}]/gu, '');
  return strippedAlphaNum.length === clean.length;
}

export function isNonCaSentinelOrRefusal(answer: string): boolean {
  const clean = answer.trim();
  if (!clean) return false;
  if (clean.toUpperCase().startsWith(NON_CA_SENTINEL)) return true;
  const lower = clean.toLowerCase();
  return (
    (lower.includes('strictly specialized in ca') ||
      lower.includes('only answer questions related to chartered accountancy') ||
      lower.includes('only help with chartered accountancy') ||
      lower.includes('only assist with ca')) &&
    clean.length < 320
  );
}

export function isTelegramAdminLockError(errMessage: string): boolean {
  const upper = errMessage.toUpperCase();
  return (
    upper.includes('CHAT_ADMIN_REQUIRED') ||
    upper.includes('RIGHT_FORBIDDEN') ||
    upper.includes('NOT ENOUGH RIGHTS') ||
    upper.includes('ADMIN_RANK_EMOJI_NOT_ALLOWED') ||
    upper.includes("CAN'T EDIT ADMIN")
  );
}

export function isFreshSessionAdminError(errMessage: string): boolean {
  return errMessage.toUpperCase().includes('FRESH_CHANGE_ADMINS_FORBIDDEN');
}

export function isTransientTimeoutOrNetworkError(err: unknown): boolean {
  if (!err) return false;
  const name = typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name || '') : '';
  const msg = err instanceof Error ? err.message : String(err);
  const combined = `${name} ${msg}`.toLowerCase();
  return (
    combined.includes('timeout') ||
    combined.includes('timed out') ||
    combined.includes('aborterror') ||
    combined.includes('timeouterror') ||
    combined.includes('aborted') ||
    combined.includes('etimedout') ||
    combined.includes('econnreset') ||
    combined.includes('econnrefused') ||
    combined.includes('eai_again') ||
    combined.includes('enotfound') ||
    combined.includes('fetch failed') ||
    combined.includes('und_err_socket') ||
    combined.includes('und_err_connect_timeout') ||
    combined.includes('socket hang up')
  );
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label = 'Operation'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function computeSessionCooldownRemaining(
  connectedAtIso: string | null,
  nowMs: number = Date.now()
): { inCooldown: boolean; remainingMinutes: number; label: string | null } {
  if (!connectedAtIso) {
    return { inCooldown: false, remainingMinutes: 0, label: null };
  }
  const connectedMs = Date.parse(connectedAtIso);
  if (!Number.isFinite(connectedMs)) {
    return { inCooldown: false, remainingMinutes: 0, label: null };
  }
  const cooldownMs = 24 * 60 * 60 * 1000;
  const remainingMs = connectedMs + cooldownMs - nowMs;
  if (remainingMs <= 0) {
    return { inCooldown: false, remainingMinutes: 0, label: null };
  }
  const remainingMinutes = Math.ceil(remainingMs / 60000);
  const hours = Math.floor(remainingMinutes / 60);
  const mins = remainingMinutes % 60;
  const label = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  return { inCooldown: true, remainingMinutes, label };
}

export interface MtprotoAdminRightsFlags {
  changeInfo: boolean;
  postMessages: boolean;
  editMessages: boolean;
  deleteMessages: boolean;
  banUsers: boolean;
  inviteUsers: boolean;
  pinMessages: boolean;
  addAdmins: boolean;
  anonymous: boolean;
  manageCall: boolean;
  other: boolean;
  manageTopics: boolean;
}

export function buildMtprotoAdminRights(
  promote: boolean,
  botRights?: PromoteRightsEvaluation['rights']
): MtprotoAdminRightsFlags {
  if (!promote) {
    return {
      changeInfo: false,
      postMessages: false,
      editMessages: false,
      deleteMessages: false,
      banUsers: false,
      inviteUsers: false,
      pinMessages: false,
      addAdmins: false,
      anonymous: false,
      manageCall: false,
      other: false,
      manageTopics: false,
    };
  }
  return {
    changeInfo: false,
    postMessages: false,
    editMessages: false,
    deleteMessages: botRights?.can_delete_messages ?? true,
    banUsers: botRights?.can_restrict_members ?? true,
    inviteUsers: botRights?.can_invite_users ?? true,
    pinMessages: botRights?.can_pin_messages ?? true,
    addAdmins: false,
    anonymous: false,
    manageCall: botRights?.can_manage_video_chats ?? true,
    other: botRights?.can_manage_chat ?? true,
    manageTopics: false,
  };
}

export interface GeminiErrorDetails {
  code?: number;
  status?: string;
  message: string;
  retryable: boolean;
  shouldFallbackModel: boolean;
  friendlyMessage: string;
  traceLabel: string;
}

function modelStabilityScore(name: string): number {
  const lower = name.toLowerCase();
  let score = 0;
  if (!lower.includes('preview') && !lower.includes('exp')) score += 20;
  else if (lower.includes('preview')) score += 8;
  if (lower.includes('flash-lite')) score += 6;
  else if (lower.includes('flash')) score += 5;
  if (lower.includes('2.5')) score += 10;
  else if (lower.includes('3-flash') || lower.includes('3.0')) score += 8;
  else if (lower.includes('latest')) score += 6;
  return score;
}

function getGeminiFamilyBucket(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('2.5') && lower.includes('lite')) return '2.5-lite';
  if (lower.includes('2.5')) return '2.5-flash';
  if (lower.includes('flash-lite-latest')) return 'latest-lite';
  if (lower.includes('flash-latest')) return 'latest-flash';
  if (/gemini-3(?:\.0)?-flash/.test(lower)) return '3.0-flash';
  if (lower.includes('hydrogen')) return 'hydrogen';
  if (lower.includes('lite')) return '3.x-lite';
  if (/gemini-3\./.test(lower)) return '3.x-flash';
  return 'other';
}

const DIVERSE_BUCKET_ORDER = [
  '2.5-flash',
  '2.5-lite',
  '3.0-flash',
  'latest-flash',
  '3.x-lite',
  'latest-lite',
  '3.x-flash',
  'hydrogen',
  'other',
];

export function selectDiverseFallbackModels(
  candidates: string[],
  exclude: Set<string>,
  limit = 6
): string[] {
  const unique = Array.from(new Set(candidates.map((c) => c.trim()).filter(Boolean))).filter(
    (m) => !exclude.has(m)
  );
  if (unique.length === 0 || limit <= 0) return [];

  const buckets = new Map<string, string[]>();
  for (const model of unique) {
    const bucket = getGeminiFamilyBucket(model);
    const list = buckets.get(bucket) ?? [];
    list.push(model);
    buckets.set(bucket, list);
  }
  for (const list of buckets.values()) {
    list.sort((a, b) => modelStabilityScore(b) - modelStabilityScore(a) || a.localeCompare(b));
  }

  const ordered: string[] = [];
  const bucketKeys = DIVERSE_BUCKET_ORDER.filter((b) => (buckets.get(b)?.length ?? 0) > 0);
  let progressed = true;
  while (ordered.length < limit && progressed) {
    progressed = false;
    for (const key of bucketKeys) {
      if (ordered.length >= limit) break;
      const list = buckets.get(key);
      if (list && list.length > 0) {
        const next = list.shift();
        if (next) {
          ordered.push(next);
          progressed = true;
        }
      }
    }
  }
  return ordered;
}

export function parseGeminiErrorDetails(err: unknown): GeminiErrorDetails {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Unknown Gemini error');
  let code: number | undefined;
  let status: string | undefined;
  let innerMsg = rawMsg;

  if (err && typeof err === 'object') {
    const rec = err as { status?: unknown; statusCode?: unknown; code?: unknown };
    const numericStatus =
      typeof rec.status === 'number'
        ? rec.status
        : typeof rec.statusCode === 'number'
          ? rec.statusCode
          : typeof rec.code === 'number'
            ? rec.code
            : undefined;
    if (numericStatus && numericStatus >= 400 && numericStatus <= 599) {
      code = numericStatus;
    } else if (typeof rec.status === 'string' && rec.status.trim()) {
      status = rec.status.trim();
    }
  }

  const trimmed = rawMsg.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { code?: number; status?: string; message?: string };
        code?: number;
        status?: string;
        message?: string;
      };
      const payload = parsed.error ?? parsed;
      if (typeof payload.code === 'number') code = payload.code;
      if (typeof payload.status === 'string') status = payload.status;
      if (typeof payload.message === 'string' && payload.message.trim()) {
        innerMsg = payload.message.trim();
      }
    } catch {
      // keep raw message
    }
  }

  const upper = `${status || ''} ${innerMsg}`.toUpperCase();
  const transient = isTransientTimeoutOrNetworkError(err) || isTransientTimeoutOrNetworkError(innerMsg);

  if (code === undefined) {
    if (upper.includes('503') || upper.includes('UNAVAILABLE')) code = 503;
    else if (upper.includes('504') || upper.includes('DEADLINE_EXCEEDED') || upper.includes('GATEWAY TIMEOUT')) code = 504;
    else if (upper.includes('502') || upper.includes('BAD GATEWAY')) code = 502;
    else if (upper.includes('429') || upper.includes('RESOURCE_EXHAUSTED')) code = 429;
    else if (upper.includes('403') || upper.includes('PERMISSION_DENIED')) code = 403;
    else if (upper.includes('404') || upper.includes('NOT_FOUND')) code = 404;
    else if (upper.includes('400') || upper.includes('API_KEY_INVALID') || upper.includes('INVALID_ARGUMENT')) code = 400;
    else if (upper.includes('500') || upper.includes('INTERNAL')) code = 500;
  }

  const isEmptyOrMalformed =
    upper.includes('EMPTY RESPONSE') || upper.includes('MALFORMED_FUNCTION_CALL');

  const retryable =
    transient ||
    isEmptyOrMalformed ||
    code === 429 ||
    code === 500 ||
    code === 502 ||
    code === 503 ||
    code === 504 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('DEADLINE_EXCEEDED');

  const shouldFallbackModel =
    retryable ||
    code === 404 ||
    upper.includes('NOT_FOUND') ||
    upper.includes('NOT SUPPORTED') ||
    (code === 400 &&
      !upper.includes('API_KEY_INVALID') &&
      (upper.includes('THINKING') ||
        upper.includes('XHIGH') ||
        upper.includes('GROUNDING') ||
        upper.includes('GOOGLE_SEARCH') ||
        upper.includes('SEARCH') ||
        upper.includes('TOOLS') ||
        upper.includes('UNSUPPORTED')));

  let friendlyMessage = innerMsg;
  if (code === 403 || upper.includes('API_KEY_INVALID') || upper.includes('GEMINI_API_KEY')) {
    friendlyMessage =
      'Gemini API key is missing, invalid, or lacks permissions. Check GEMINI_API_KEY in Settings → Secrets.';
  } else if (code === 429 || upper.includes('RESOURCE_EXHAUSTED')) {
    friendlyMessage = 'Gemini API rate limit reached temporarily. Please wait a moment and try again.';
  } else if (code === 503 || upper.includes('UNAVAILABLE') || upper.includes('HIGH DEMAND')) {
    friendlyMessage =
      'Gemini AI servers are temporarily overloaded right now. Please resend your question in a moment.';
  } else if (transient || code === 504 || code === 502) {
    friendlyMessage =
      'Gemini AI took too long to respond due to a temporary network delay. Please resend your question.';
  } else if (isEmptyOrMalformed) {
    friendlyMessage =
      'The AI model returned an empty response. Please resend your doubt in a moment.';
  } else if (code === 404 || upper.includes('NOT_FOUND')) {
    friendlyMessage = 'Configured Gemini model is currently unavailable.';
  }

  const traceLabel =
    code !== undefined
      ? String(code)
      : isEmptyOrMalformed
        ? 'empty'
        : transient
          ? upper.includes('TIMED OUT') || upper.includes('TIMEOUT')
            ? 'timeout'
            : 'net'
          : status
            ? status.toLowerCase().slice(0, 14)
            : 'err';

  return {
    code,
    status,
    message: innerMsg,
    retryable,
    shouldFallbackModel,
    friendlyMessage,
    traceLabel,
  };
}

let searchGroundingCooldownUntilMs = 0;

export function isSearchGroundingOnCooldown(nowMs: number = Date.now()): boolean {
  return searchGroundingCooldownUntilMs > nowMs;
}

export function markSearchGroundingCooldown(durationMs = 300_000, nowMs: number = Date.now()): void {
  searchGroundingCooldownUntilMs = Math.max(searchGroundingCooldownUntilMs, nowMs + Math.max(0, durationMs));
}

export function clearSearchGroundingCooldown(): void {
  searchGroundingCooldownUntilMs = 0;
}

export function isSearchGroundingBypassableError(details: GeminiErrorDetails): boolean {
  const upper = `${details.status || ''} ${details.message}`.toUpperCase();
  if (details.code === 429 || details.code === 400 || details.code === 403 || details.code === 503) {
    return !upper.includes('API_KEY_INVALID');
  }
  return (
    upper.includes('QUOTA') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('GROUNDING') ||
    upper.includes('GOOGLE_SEARCH') ||
    upper.includes('SEARCH') ||
    upper.includes('TOOLS') ||
    upper.includes('UNSUPPORTED')
  );
}

export function formatTelegramModErrorHtml(
  actionVerb: string,
  targetLabelHtml: string | null,
  rawError: unknown,
  commandName?: string
): string {
  const errMsg = rawError instanceof Error ? rawError.message : String(rawError || `${actionVerb} failed`);
  const upper = errMsg.toUpperCase();
  const cmdLabel = commandName || actionVerb;
  const targetPrefix = targetLabelHtml ? ` ${targetLabelHtml}` : '';

  if (upper.includes('USER_ADMIN_INVALID') || upper.includes('OWNER')) {
    return `Cannot ${escapeHtml(actionVerb)}${targetPrefix}: Telegram does not allow restricting or banning group admins/owner. Demote them first with /demote.`;
  }
  if (upper.includes('NOT ENOUGH RIGHTS') || upper.includes('CHAT_ADMIN_REQUIRED') || upper.includes('RIGHT_FORBIDDEN')) {
    if (actionVerb === 'delete' || cmdLabel === 'del') {
      return `Bot lacks <b>Delete Messages</b> permission in Group Settings → Administrators.`;
    }
    if (actionVerb === 'pin' || actionVerb === 'unpin') {
      return `Bot lacks <b>Pin Messages</b> permission in Group Settings → Administrators.`;
    }
    return `Bot lacks required admin permissions in Group Settings → Administrators for <code>/${escapeHtml(cmdLabel)}</code>.`;
  }
  if (upper.includes('SUPERGROUP')) {
    return `<code>/${escapeHtml(cmdLabel)}</code> requires the group to be upgraded to a Telegram Supergroup.`;
  }
  if (upper.includes('USER_NOT_PARTICIPANT')) {
    return `Cannot ${escapeHtml(actionVerb)}${targetPrefix}: user is not currently in this group.`;
  }
  if (upper.includes("MESSAGE CAN'T BE DELETED") || upper.includes('MESSAGE TO DELETE NOT FOUND')) {
    return `Could not delete message: Telegram only allows deleting messages less than 48 hours old (or it was already deleted).`;
  }
  if (upper.includes('MESSAGE TO PIN NOT FOUND') || upper.includes('MESSAGE_ID_INVALID')) {
    return `Target message could not be found in this chat.`;
  }
  if (upper.includes('CHAT_NOT_MODIFIED')) {
    return targetLabelHtml
      ? `${targetLabelHtml} is already in that state.`
      : `No changes needed — chat state is already updated.`;
  }
  return `Failed to ${escapeHtml(actionVerb)}${targetPrefix}: <code>${escapeHtml(errMsg)}</code>`;
}

export interface WebhookUrlValidation {
  ok: boolean;
  baseUrl?: string;
  webhookEndpoint?: string;
  error?: string;
}

export function normalizeWebhookBaseUrl(rawInput: string): WebhookUrlValidation {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Enter your public deployed HTTPS app URL (e.g. https://your-bot.onrender.com or public Cloud Run URL).',
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Invalid URL format. Include https:// (for example: https://my-ca-bot.onrender.com).',
    };
  }
  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Telegram Webhooks strictly require an HTTPS URL (http:// is rejected by Telegram).',
    };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.startsWith('192.168.') ||
    host.startsWith('10.')
  ) {
    return {
      ok: false,
      error: 'Localhost / private IP URLs cannot receive Telegram Webhooks from the internet.',
    };
  }
  if (host.startsWith('ais-dev-')) {
    return {
      ok: false,
      error:
        'ais-dev-* is the temporary Google AI Studio editor preview (it requires Google login and sleeps when AI Studio closes). Deploy the app publicly (Render, Railway, Cloud Run with unauthenticated access, or Python Bot ZIP) and paste that public HTTPS URL instead.',
    };
  }
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  cleanPath = cleanPath.replace(/\/api\/telegram\/webhook(?:\/.*)?$/i, '');
  const baseUrl = `${parsed.origin}${cleanPath}`;
  return {
    ok: true,
    baseUrl,
    webhookEndpoint: `${baseUrl}/api/telegram/webhook`,
  };
}

export function extractPublicOriginFromHeaders(headers: {
  host?: string | string[];
  'x-forwarded-host'?: string | string[];
  'x-forwarded-proto'?: string | string[];
}): string | null {
  const firstVal = (v?: string | string[]): string => {
    const raw = Array.isArray(v) ? v[0] : v;
    return (raw ?? '').split(',')[0]?.trim() ?? '';
  };

  const host = firstVal(headers['x-forwarded-host']) || firstVal(headers.host);
  if (!host) return null;

  const proto = firstVal(headers['x-forwarded-proto']).toLowerCase() || 'https';
  const candidate = `${proto}://${host}`;
  const check = normalizeWebhookBaseUrl(candidate);
  return check.ok && check.baseUrl ? check.baseUrl : null;
}

export function sanitizeStudioChatModel(raw?: string | null): 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite' {
  const clean = (raw || '').trim().toLowerCase();
  if (clean === 'gemini-3.1-flash-lite') {
    return 'gemini-3.1-flash-lite';
  }
  return 'gemini-4-hydrogen';
}

export function extractGroundingSources(groundingMetadata?: unknown): Array<{ title: string; uri: string }> {
  if (!groundingMetadata || typeof groundingMetadata !== 'object') {
    return [];
  }
  const chunks = (groundingMetadata as { groundingChunks?: unknown }).groundingChunks;
  if (!Array.isArray(chunks)) {
    return [];
  }
  const seen = new Set<string>();
  const sources: Array<{ title: string; uri: string }> = [];
  for (const chunk of chunks) {
    if (!chunk || typeof chunk !== 'object') continue;
    const web = (chunk as { web?: { uri?: unknown; title?: unknown } }).web;
    if (!web || typeof web.uri !== 'string') continue;
    const rawUri = web.uri.trim();
    if (!rawUri) continue;
    try {
      const parsed = new URL(rawUri);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
    } catch {
      continue;
    }
    if (seen.has(rawUri)) continue;
    seen.add(rawUri);
    const title = typeof web.title === 'string' && web.title.trim() ? web.title.trim() : rawUri;
    sources.push({ title, uri: rawUri });
  }
  return sources;
}

export function sanitizeAudioMimeType(raw?: string | null): string {
  const base = (raw || '').split(';')[0]?.trim().toLowerCase() || '';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base.startsWith('audio/')) return base;
  return 'audio/webm';
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export type DetectedDictionaryLang = 'english' | 'hindi' | 'hinglish' | 'other';

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;
const EXPLICIT_HINDI_REQUEST_REGEX = /\b(?:in\s+hindi|hindi\s+(?:me|mai|mein|meaning|arth|matlab)|translate\s+to\s+hindi)\b|हिन्दी|हिंदी/i;
const EXPLICIT_ENGLISH_REQUEST_REGEX = /\b(?:in\s+english|english\s+(?:me|mai|mein|meaning)|translate\s+to\s+english)\b/i;
const HINGLISH_HINT_REGEX = /\b(?:ka\s+matlab|ka\s+arth|matlab\s+kya|kya\s+hota\s+hai|kya\s+hai|batao|bataye|bataiye|samjhao|hindi\s+mai|hindi\s+me|english\s+mai|english\s+me|shabd|isk[ae]\s+meaning)\b/i;
const DICTIONARY_INTENT_REGEX = /\b(?:meaning|define|definition|dictionary|synonym|synonyms|antonym|antonyms|pronunciation|vocabulary|word\s+meaning|matlab|arth|shabdkosh)\b|अर्थ|मतलब|परिभाषा|पर्यायवाची/i;

export function detectPreferredReplyLanguage(
  rawText: string,
  override: 'auto' | 'english' | 'hindi' | 'hinglish' = 'auto'
): DetectedDictionaryLang {
  if (override !== 'auto') {
    return override;
  }
  const text = rawText.trim();
  if (!text) return 'english';
  if (EXPLICIT_HINDI_REQUEST_REGEX.test(text)) {
    return 'hindi';
  }
  if (EXPLICIT_ENGLISH_REQUEST_REGEX.test(text)) {
    return 'english';
  }
  if (DEVANAGARI_REGEX.test(text)) {
    return 'hindi';
  }
  if (HINGLISH_HINT_REGEX.test(text)) {
    return 'hinglish';
  }
  // Non-Latin scripts other than Devanagari -> mirror query language
  if (/[^\u0000-\u024F\s\p{P}\p{S}\d]/u.test(text)) {
    return 'other';
  }
  return 'english';
}

export function isDictionaryLookupRequest(rawText: string): boolean {
  return DICTIONARY_INTENT_REGEX.test(rawText);
}

/**
 * Returns true when text is just a single bare alphabetic word (e.g. a WordSeek guess
 * like "CRANE", "LIMB", or "TAXATION") with no command, question, or meaning request.
 */
export function isSingleBareWord(rawText: string): boolean {
  return /^[a-zA-Z]{2,20}$/.test(rawText.trim());
}

export function buildDictionaryLookupPrompt(
  query: string,
  override: 'auto' | 'english' | 'hindi' | 'hinglish' = 'auto'
): { prompt: string; detectedLanguage: DetectedDictionaryLang } {
  const clean = query.trim();
  const detectedLanguage = detectPreferredReplyLanguage(clean, override);

  let languageRule =
    'Respond STRICTLY in clear, simple English (unless the user explicitly requested another language inside the query).';
  if (detectedLanguage === 'hindi') {
    languageRule =
      'Respond STRICTLY in clear, natural Hindi (Devanagari script: हिन्दी). Include simple Hindi equivalents and an example sentence in Hindi.';
  } else if (detectedLanguage === 'hinglish') {
    languageRule =
      'The user asked in Hinglish (Hindi-English mix). Explain the meaning clearly in easy Hindi + Hinglish (you may include the exact Hindi meaning in Devanagari in brackets too) so it is effortless to understand.';
  } else if (detectedLanguage === 'other') {
    languageRule =
      'Respond STRICTLY in the exact same language and script the user used in their query.';
  }

  const prompt = [
    `Dictionary Lookup Query: "${clean}"`,
    `Language Instruction: ${languageRule}`,
    'Include:',
    '1. Word / Term & Part of Speech (or phrase type)',
    '2. Clear Meaning & Simple Explanation',
    '3. Example Sentence showing real usage',
    '4. Synonyms / Opposite (2-3 brief items)',
    '5. If this word/term is relevant to CA Foundation, CA Intermediate, or CA Final (Law, Accounting, Audit, Tax, Finance), add a brief "CA / ICAI Exam Context" note; otherwise skip step 5.',
  ].join('\n');

  return { prompt, detectedLanguage };
}

export type SupportedDocumentOrImageMime =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif'
  | 'image/heic'
  | 'image/heif';

export function normalizeDocumentOrImageMime(
  mimeType?: string | null,
  fileName?: string | null
): SupportedDocumentOrImageMime | null {
  const baseMime = (mimeType || '').split(';')[0]?.trim().toLowerCase() || '';
  const ext = (fileName || '').trim().toLowerCase().split('.').pop() || '';

  if (baseMime === 'application/pdf' || ext === 'pdf') {
    if (!baseMime || baseMime === 'application/pdf' || baseMime === 'application/octet-stream' || baseMime === 'application/x-pdf') {
      return 'application/pdf';
    }
  }
  if (baseMime === 'image/jpg' || baseMime === 'image/jpeg' || ((!baseMime || baseMime === 'application/octet-stream') && (ext === 'jpg' || ext === 'jpeg'))) {
    return 'image/jpeg';
  }
  if (baseMime === 'image/png' || ((!baseMime || baseMime === 'application/octet-stream') && ext === 'png')) {
    return 'image/png';
  }
  if (baseMime === 'image/webp' || ((!baseMime || baseMime === 'application/octet-stream') && ext === 'webp')) {
    return 'image/webp';
  }
  if (baseMime === 'image/gif' || ((!baseMime || baseMime === 'application/octet-stream') && ext === 'gif')) {
    return 'image/gif';
  }
  if (baseMime === 'image/heic' || ((!baseMime || baseMime === 'application/octet-stream') && ext === 'heic')) {
    return 'image/heic';
  }
  if (baseMime === 'image/heif' || ((!baseMime || baseMime === 'application/octet-stream') && ext === 'heif')) {
    return 'image/heif';
  }
  return null;
}

export type CheckerMode = 'auto' | 'strict_check' | 'solve_read';
export type CheckerCaLevel = 'auto' | 'foundation' | 'intermediate' | 'final';

const STRICT_CHECK_SPECIFIC_REGEX =
  /\b(?:checker|icai\s*check|answer\s*(?:sheet\s*)?check|check\s+(?:my|this)\s+(?:answer|sheet|copy|paper|solution)|evaluate|evaluation|grade|marks|mistake|mistakes|error|errors|correct\s*(?:my|this)\s+answer|audit\s*my|galti|galat|jaanch|kitne\s*number|kitne\s*marks|answer\s*sheet|copy\s*check)\b/i;

const STRICT_CHECK_GENERIC_REGEX = /\bcheck\b/i;

const SOLVE_READ_INTENT_REGEX =
  /\b(?:doubt|doubts|solve|solution|solutions|samjhao|samjha|smjhao|smjha|kaise|kyu|kyun|kya\s+hoga|batao|bataiye|bataye|explain|summarize|summary|read\s+(?:this|and|it|pdf|image)|transcribe|extract|mcq|mcqs|translation|translate|how\s+to|what\s+is|which\s+option|help\s+(?:me|with)|working\s+note|step\s+by\s+step|hal\s+k[ar]o)\b/i;

export function inferDocumentAnalysisMode(
  rawText: string,
  explicitMode: CheckerMode = 'auto'
): CheckerMode {
  if (explicitMode === 'strict_check' || explicitMode === 'solve_read') {
    return explicitMode;
  }
  const clean = rawText.trim();
  if (!clean) return 'auto';
  if (STRICT_CHECK_SPECIFIC_REGEX.test(clean)) return 'strict_check';
  if (SOLVE_READ_INTENT_REGEX.test(clean)) return 'solve_read';
  if (STRICT_CHECK_GENERIC_REGEX.test(clean)) return 'strict_check';
  return 'auto';
}

export function inferCaExamLevel(
  rawText: string,
  explicitLevel: CheckerCaLevel = 'auto'
): CheckerCaLevel {
  if (explicitLevel === 'foundation' || explicitLevel === 'intermediate' || explicitLevel === 'final') {
    return explicitLevel;
  }
  const lower = rawText.toLowerCase();
  if (/\bca\s*final\b|\bnew\s*scheme\s*final\b|\bibs\b|\bafm\b|\bind\s*as\b/i.test(lower)) {
    return 'final';
  }
  if (/\bca\s*inter(?:mediate)?\b|\bipcc\b|\bauditing\s*&?\s*ethics\b/i.test(lower)) {
    return 'intermediate';
  }
  if (/\bca\s*foundation\b|\bcpt\b|\bbusiness\s*laws\b/i.test(lower)) {
    return 'foundation';
  }
  return 'auto';
}

export function extractImageDoubtCommand(
  rawText: string
): {
  command: 'solve' | 'doubt' | 'read' | 'check' | 'evaluate' | 'icai';
  cleanedPrompt: string;
} | null {
  const text = (rawText || '').trim();
  if (!text) return null;
  const regex = /(?:^|\s)\/(solve|doubt|read|check|evaluate|icai)(?:@[A-Za-z0-9_]+)?(?=$|\s|[.,!?;:])/i;
  const match = regex.exec(text);
  if (!match || !match[1]) return null;
  const command = match[1].toLowerCase() as 'solve' | 'doubt' | 'read' | 'check' | 'evaluate' | 'icai';
  const startIdx = match.index;
  const endIdx = startIdx + match[0].length;
  const before = text.slice(0, startIdx).trim();
  const after = text.slice(endIdx).trim();
  const cleanedPrompt = [before, after].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return { command, cleanedPrompt };
}

export function assembleDocumentDoubtPrompt(parts: {
  commandArgs?: string;
  replyText?: string;
  adjacentTexts?: string[];
}): string {
  const clean = (s?: string | null) => (s || '').trim();
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

  const seen = new Set<string>();
  const sections: string[] = [];

  const pushSection = (label: string, text: string) => {
    const t = clean(text);
    if (!t) return;
    const key = norm(t);
    if (seen.has(key)) return;
    seen.add(key);
    sections.push(`${label}: ${t}`);
  };

  pushSection('Image/File Caption / Referenced Message', clean(parts.replyText));

  if (Array.isArray(parts.adjacentTexts)) {
    const validAdj = parts.adjacentTexts.map(clean).filter((t) => {
      if (!t) return false;
      const key = norm(t);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (validAdj.length > 0) {
      sections.push(`Student's Accompanying Message Sent With Image: ${validAdj.join(' | ')}`);
    }
  }

  pushSection('Student Doubt / Specific Question', clean(parts.commandArgs));

  if (sections.length === 1 && !clean(parts.adjacentTexts?.join('')) && (!clean(parts.replyText) || !clean(parts.commandArgs))) {
    return clean(parts.commandArgs) || clean(parts.replyText);
  }
  return sections.join('\n\n');
}

const AMENDMENT_SENSITIVE_CA_REGEX =
  /\b(?:tax|income[\s-]*tax|direct\s*tax|dt|indirect\s*tax|idt|gst|cgst|sgst|igst|customs|finance\s*act|budget|amendment|amendments|amended|syllabus|new\s*scheme|icai|slab|slabs|87a|115bac|new\s*regime|old\s*regime|capital\s*gain|ltcg|stcg|tds|tcs|itc|rcm|exemption|deduction|80c|80d|44ad|44ada|limit|threshold|audit|auditing|sa\s*\d+|ind\s*as|as\s*\d+|companies\s*act|corporate\s*law|fema|sebi|ibc|pmla|a\.?y\.?|f\.?y\.?|may\s*20\d{2}|sep(?:tember)?\s*20\d{2}|nov\s*20\d{2}|jan(?:uary)?\s*20\d{2}|inter(?:mediate)?|final|foundation)\b/i;

export function isAmendmentSensitiveCaQuery(rawText: string): boolean {
  const clean = (rawText || '').trim();
  if (!clean) return false;
  return AMENDMENT_SENSITIVE_CA_REGEX.test(clean);
}

export function buildCurrentCaAmendmentContext(now: Date = new Date()): string {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  const year = istDate.getUTCFullYear();
  const month = istDate.getUTCMonth() + 1;
  const day = istDate.getUTCDate();
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const fyStart = month >= 4 ? year : year - 1;
  const currentFy = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
  const currentAy = `${fyStart + 1}-${String((fyStart + 2) % 100).padStart(2, '0')}`;
  const nextAy = `${fyStart + 2}-${String((fyStart + 3) % 100).padStart(2, '0')}`;

  return [
    `LIVE STATUTORY & ICAI AMENDMENT CONTEXT (Today: ${isoDate} IST):`,
    `- Current Indian Financial Year (FY): ${currentFy} | Current Assessment Year (AY): ${currentAy} (Upcoming AY: ${nextAy}).`,
    `- Applicable ICAI Framework: ICAI New Scheme of Education & Training (May / September / January exam cycles across CA Foundation, CA Intermediate, and CA Final).`,
    `- FINANCE ACT & AMENDMENT ACCURACY RULE (CRITICAL FOR TAX, GST, LAW, AUDIT & FR):`,
    `  1. NEVER blindly solve Tax, GST, Corporate Law, Audit, or Accounting questions using outdated/repealed slabs, old thresholds, pre-amendment TDS/capital gains rates, or old ICAI scheme rules.`,
    `  2. Check if the question/image specifies an Assessment Year (AY), Financial Year (FY), Exam Attempt, or Tax Regime (Default New Regime u/s 115BAC vs Old Regime). If unspecified, solve as per the LATEST amended Finance Act / Statutory Law applicable for AY ${currentAy} / current ICAI exams.`,
    `  3. Carefully verify applicable Finance Act & ICAI BOS statutory amendments (slabs, Sec 87A rebate, capital gains LTCG/STCG rates & holding periods, TDS/TCS thresholds, presumptive limits, GST circulars/RCM/ITC, MCA/Companies Act/SEBI/IBC notifications, Ind AS/SA updates, and ICAI statutory updates) BEFORE finalizing numbers—using live web search only when a search tool is explicitly attached.`,
    `  4. State clearly at the top which Assessment Year / Finance Act / Attempt position you applied, and if a printed question or student work uses outdated law/rates, explicitly highlight the old vs latest amended provision so the student is never misled.`,
  ].join('\n');
}

export function buildIcaiCheckerPrompt(params: {
  userPrompt?: string;
  mode?: CheckerMode;
  caLevel?: CheckerCaLevel;
  attachmentLabels?: string[];
  language?: 'auto' | 'english' | 'hindi' | 'hinglish';
}): {
  prompt: string;
  mode: CheckerMode;
  caLevel: CheckerCaLevel;
  detectedLanguage: DetectedDictionaryLang;
} {
  const cleanUserPrompt = (params.userPrompt || '').trim();
  const mode = inferDocumentAnalysisMode(cleanUserPrompt, params.mode ?? 'auto');
  const caLevel = inferCaExamLevel(cleanUserPrompt, params.caLevel ?? 'auto');
  const detectedLanguage = detectPreferredReplyLanguage(cleanUserPrompt, params.language ?? 'auto');
  const hasSpecificDoubt = cleanUserPrompt.length > 0;

  let languageRule =
    'Write the evaluation/answer in clear, crisp English (or match the language of the student text/query).';
  if (detectedLanguage === 'hindi') {
    languageRule =
      'Reply STRICTLY in clear Hindi (Devanagari: हिन्दी), keeping statutory technical terms/sections (like Section numbers, Ind AS/AS/SA names, ICAI keywords) in English brackets alongside for exam accuracy.';
  } else if (detectedLanguage === 'hinglish') {
    languageRule =
      'The user asked in Hinglish. Explain every step, doubt resolution, mistake, and solution in easy Hindi/Hinglish while retaining exact English ICAI legal/accounting keywords so the student knows what to write in exams.';
  } else if (detectedLanguage === 'other') {
    languageRule = 'Reply in the same language and script the user used.';
  }

  const levelInstruction =
    caLevel === 'foundation'
      ? 'CA Level Specialization: CA FOUNDATION (Accounting, Business Laws, Quantitative Aptitude, Business Economics).'
      : caLevel === 'intermediate'
        ? 'CA Level Specialization: CA INTERMEDIATE (Advanced Accounting & AS, Corporate & Other Laws, Direct Tax & GST, Cost & Management Accounting, Auditing & Ethics, FM & SM).'
        : caLevel === 'final'
          ? 'CA Level Specialization: CA FINAL (Financial Reporting & Ind AS, AFM, Advanced Auditing & SAs, Direct & International Tax, Indirect Tax & GST, IBS).'
          : 'CA Level Specialization: Auto-detect exact ICAI level (CA Foundation, CA Intermediate, or CA Final) from the content, or answer accurately if general.';

  const styleGuideInstruction = [
    'VISUAL PRESENTATION & CREATIVE FORMATTING STYLE (TELEGRAM + STUDIO UI):',
    '- Make the reply visually rich, scannable, and pleasant to read using purposeful emojis, varied typography, and clean structure:',
    '  * Use crisp Markdown headings (`### 🎯 Heading`) with relevant CA emojis (`🎯`, `📅`, `⚖️`, `📜`, `🧠`, `🧮`, `💡`, `⚠️`, `🏆`, `❌`, `⚡`, `✅`, `🚀`).',
    '  * Mix typography meaningfully: `**Bold**` for key legal/exam phrases, `` `Monospace Badges` `` for Section numbers / Ind AS / SAs / Rates / Limits / Marks (e.g. `` `Sec 115BAC` ``, `` `12.5%` ``, `` `Marks: 3/5` ``), and `*Italics*` for case law names, Latin terms & creative real-life analogies.',
    '  * Put accounting schedules, computations, Journal Entries (`Dr.` / `Cr.`), and T-Accounts inside clean fenced code boxes (```` ``` ````) so columns line up cleanly.',
    '  * Put Memory Tricks, Mnemonics, Exam Traps, or Amendment Alerts inside blockquote callouts (`> 💡 **Exam Tip:** ...`).',
    '- Explain concepts creatively (e.g., short relatable logic / intuition + crisp step flow), NOT dry textbook walls of text.',
  ].join('\n');

  const modeInstruction =
    mode === 'strict_check'
      ? [
          'MODE: STRICT ICAI EXAMINER CHECKING.',
          'Examine the attached answer sheet(s) / solution like the strictest official ICAI Central Evaluation Checker. DO NOT ignore even the tiniest mistake.',
          ...(hasSpecificDoubt
            ? [
                'If the student asked a specific question or flagged a particular part in their caption/message, address that point explicitly alongside the full strict evaluation.',
              ]
            : []),
          'Evaluate and report ALL of the following cleanly:',
          '1. ### 🧾 Exam, Applicable AY & 🏆 Score Verdict — Identify the CA level/subject/question, verify whether the student used the LATEST amended Finance Act / Law / AS / Ind AS / SA for the applicable Assessment Year / Attempt (flag ANY outdated rate/slab/threshold immediately!), and state strict realistic ICAI step-wise marks (e.g., `` `Marks Awarded: X / Y` ``).',
          '2. ### ❌ Major & Amendment Mistakes (High-Impact Deductions) — Outdated/wrong Finance Act rate or limit, wrong Section/Sub-section/Rule/AS/Ind AS/SA/Case Law, wrong conclusion, wrong tax/GST/TDS/capital gains rate, missing statutory proviso/exception, or missing mandatory Working Notes (show exact `-marks` lost per mistake).',
          '3. ### ⚡ Minor & Micro Slips (Zero-Leniency Audit) — Arithmetic slips, Dr/Cr signage confusion, missing Narration, missing statement headings/date/period, missing units (`₹`, `lakhs`, `%`, `p.a.`, `days`), unstructured Law/Audit 4-part flow (*Provision -> Facts -> Analysis -> Conclusion*), missing ICAI keywords, spelling errors, or messy presentation.',
          '4. ### ✅ Exact ICAI Topper Model Answer & Working Note — Rewrite the exact corrected wording / boxed Working Note so the student sees how to score full marks.',
          '5. ### 🚀 Next-Test Action Plan — 3–5 concrete, high-impact improvements in a motivating callout (`> 💡 ...`).',
        ].join('\n')
      : mode === 'solve_read'
        ? hasSpecificDoubt
          ? [
              'MODE: READ ATTACHMENT + RESOLVE THE EXACT DOUBT ASKED ALONGSIDE THE IMAGE/PDF.',
              'CRITICAL RULE: Read BOTH the attached image/PDF AND the student\'s caption/accompanying message below BEFORE answering. First pinpoint WHAT exact doubt the student is asking about this image (e.g., why a certain adjustment/figure was taken, whether a step/option is right or wrong, which section applies, or solving a specific sub-part).',
              'AMENDMENT CHECK RULE: Verify the question\'s Assessment Year / Attempt / Finance Act (via Google Search Grounding if Tax, GST, Corporate Law, Audit, or Ind AS). Explicitly state the applicable AY/amendment basis and alert the student if any printed figure/solution in the image follows an outdated law.',
              'DO NOT ignore the student\'s caption or dump an unrelated full-page generic summary when they asked about a specific point!',
              'Structure your response creatively and cleanly:',
              '1. ### 🎯 Your Exact Doubt & Quick Verdict — Restate what you asked (referencing the exact line/number/entry highlighted in the image/PDF), mention the applicable AY/Finance Act where relevant, and give the crisp direct answer immediately.',
              '2. ### ⚖️ Provision & 🧠 Creative Concept Breakdown — State the governing CA Foundation / Intermediate / Final rule (Section, Ind AS/AS, SA, Finance Act update) and explain the *intuition/story/logic* clearly so the doubt never comes back.',
              '3. ### 🧮 Focused Working & Step-by-Step Solution — Show exact boxed calculations, Journal Entries, or Working Notes cleanly inside ```` ``` ```` blocks.',
              '4. ### 💡 Exam Memory Hack & ⚠️ Amendment Alert — Share a crisp `> 💡` blockquote takeaway / trap warning for ICAI exams.',
            ].join('\n')
          : [
              'MODE: READ ATTACHMENT & SOLVE STUDENT DOUBT / QUESTION.',
              'Read EVERY page, question number, table, balance sheet figure, adjustment, MCQ option, handwritten line, and highlighted portion from the attached image(s)/PDF carefully.',
              'Verify the applicable Assessment Year / Finance Act / ICAI New Scheme amendment via Google Search Grounding for any Tax, GST, Law, Audit, or Ind AS topic, and alert the student if the printed question uses older rules.',
              'Structure your response creatively and cleanly:',
              '1. ### 🎯 Direct Doubt / Question Resolution — Directly solve/answer the question shown in the image/PDF first (noting applicable AY / Finance Act).',
              '2. ### ⚖️ Applicable Provision & 🧠 Simple Logic — State the relevant ICAI rule (`Section`, `Ind AS / AS`, `SA`, or amended rate) plus a quick intuitive explanation.',
              '3. ### 🧮 Step-by-Step Solution & Boxed Working Notes — Present clean Journal Entries, computations, or schedules inside ```` ``` ```` blocks so every figure aligns cleanly.',
              '4. ### 💡 Exam Key Takeaway — Add a crisp `> 💡` blockquote highlighting the exam trap, mnemonic, or latest amendment.',
            ].join('\n')
        : [
            'MODE: SMART AUTO-DETECT (DOUBT SOLVER / READER OR STRICT ICAI CHECKER).',
            'Inspect BOTH the attached image(s)/PDF AND the student\'s message/caption below carefully, AND verify applicable Finance Act / ICAI New Scheme amendments:',
            '- If the student asked a specific question or doubt in their message/caption, answer THAT exact doubt first using structured emoji headings (`### 🎯`, `### ⚖️`, `### 🧮`, `### 💡`), boxed calculations, and callouts.',
            '- If the attachment is a **question paper, MCQ, study-material page, numerical problem, notes page, or user doubt without a student-written answer**: read all text/numbers thoroughly and **solve / explain / clear the doubt** creatively step-by-step according to LATEST CA Foundation / Intermediate / Final ICAI standards (noting applicable AY/Finance Act).',
            '- If the attachment is a **student-written / typed answer sheet attempt** (without asking to solve an unsolved question): switch automatically to **STRICT ICAI EXAMINER CHECKING** (`### 🧾`, `### 🏆`, `### ❌`, `### ⚡`, `### ✅`, `### 🚀`) — highlight EVERY big and tiny mistake (including outdated pre-amendment tax slabs/rates/sections, wrong AS/SA/Ind AS, arithmetic/totals, missing Working Notes/Narrations/Headings/Units, missing ICAI keywords, spelling/formatting errors), give strict step-wise marks (`Marks Awarded: X / Y`), and provide the exact corrected model version.',
          ].join('\n');

  const filesSummary =
    params.attachmentLabels && params.attachmentLabels.length > 0
      ? `Attached files (${params.attachmentLabels.length}): ${params.attachmentLabels.join(', ')}`
      : '';

  const userPart = hasSpecificDoubt
    ? `CRITICAL — Student's Message / Caption / Doubt Sent Alongside the Image/File:\n"${cleanUserPrompt}"`
    : 'User Request / Caption: (None provided — inspect the file completely and either check strictly as ICAI Examiner if it contains an answer attempt, or read & solve/explain cleanly if it is a question or study page.)';

  const amendmentContext = buildCurrentCaAmendmentContext();

  const prompt = [
    levelInstruction,
    amendmentContext,
    styleGuideInstruction,
    userPart,
    modeInstruction,
    `Language Instruction: ${languageRule}`,
    filesSummary,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { prompt, mode, caLevel, detectedLanguage };
}

export interface TgMediaMessageLike {
  photo?: Array<{ file_id: string; file_size?: number }>;
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
}

export interface TelegramMediaCandidate {
  fileId: string;
  fileName: string;
  mimeType: SupportedDocumentOrImageMime | null;
  rawMimeType?: string;
  fileSize?: number;
  source: 'message' | 'reply';
}

export function extractTelegramMediaCandidates(
  msg?: TgMediaMessageLike | null,
  reply?: TgMediaMessageLike | null,
  maxItems = 3
): TelegramMediaCandidate[] {
  const candidates: TelegramMediaCandidate[] = [];
  const seenFileIds = new Set<string>();

  const pushFromMessage = (m: TgMediaMessageLike | null | undefined, source: 'message' | 'reply') => {
    if (!m) return;
    if (Array.isArray(m.photo) && m.photo.length > 0) {
      const largest = m.photo[m.photo.length - 1];
      if (largest?.file_id && !seenFileIds.has(largest.file_id)) {
        seenFileIds.add(largest.file_id);
        candidates.push({
          fileId: largest.file_id,
          fileName: `${source}-photo.jpg`,
          mimeType: 'image/jpeg',
          rawMimeType: 'image/jpeg',
          fileSize: largest.file_size,
          source,
        });
      }
    }
    if (m.document?.file_id && !seenFileIds.has(m.document.file_id)) {
      seenFileIds.add(m.document.file_id);
      const docName = m.document.file_name || `${source}-document`;
      const normalized = normalizeDocumentOrImageMime(m.document.mime_type, docName);
      candidates.push({
        fileId: m.document.file_id,
        fileName: docName,
        mimeType: normalized,
        rawMimeType: m.document.mime_type,
        fileSize: m.document.file_size,
        source,
      });
    }
  };

  // Include reply attachment first (often the Question Paper or referenced image/PDF), then current message attachment
  pushFromMessage(reply, 'reply');
  pushFromMessage(msg, 'message');

  return candidates.slice(0, Math.max(1, maxItems));
}

export interface ParsedMtprotoConfig {
  configured: boolean;
  hasApiId: boolean;
  hasApiHash: boolean;
  hasSession: boolean;
  apiId: number;
  apiHash: string;
  session: string;
}

function cleanMtprotoSecretValue(raw: string | undefined, prefixes: string[]): string {
  let val = (raw || '').trim();
  const ssWrap = val.match(/^StringSession\s*\(\s*['"`]?([\s\S]*?)['"`]?\s*\)$/i);
  if (ssWrap?.[1]) {
    val = ssWrap[1].trim();
  }
  for (const prefix of prefixes) {
    const regex = new RegExp(`^(?:app\\s*)?(?:telegram[_\\s]*|tg[_\\s]*)?${prefix}\\s*[:=]\\s*`, 'i');
    if (regex.test(val)) {
      val = val.replace(regex, '').trim();
      break;
    }
  }
  return val.replace(/^['"`]+|['"`]+$/g, '').replace(/[\r\n\s]+/g, '');
}

function readFirstEnvAlias(
  env: Record<string, string | undefined>,
  aliases: string[],
  fallbackPattern?: RegExp
): string | undefined {
  const aliasSet = new Set(aliases.map((a) => a.toUpperCase()));
  for (const alias of aliases) {
    const direct = env[alias];
    if (direct && direct.trim()) return direct;
  }
  for (const [k, v] of Object.entries(env)) {
    if (v && v.trim() && aliasSet.has(k.trim().toUpperCase())) {
      return v;
    }
  }
  if (fallbackPattern) {
    for (const [k, v] of Object.entries(env)) {
      if (!v || !v.trim()) continue;
      const upperKey = k.trim().toUpperCase();
      if (
        upperKey === 'TELEGRAM_BOT_TOKEN' ||
        upperKey === 'GEMINI_API_KEY' ||
        upperKey.startsWith('NEXT_') ||
        upperKey.startsWith('GOOGLE_') ||
        upperKey.startsWith('FIREBASE_') ||
        upperKey.startsWith('CLOUD_') ||
        upperKey.startsWith('CONTROL_PLANE_')
      ) {
        continue;
      }
      if (fallbackPattern.test(upperKey)) {
        return v;
      }
    }
  }
  return undefined;
}

export function parseMtprotoEnvConfig(env: Record<string, string | undefined>): ParsedMtprotoConfig {
  const rawId = cleanMtprotoSecretValue(
    readFirstEnvAlias(
      env,
      [
        'TELEGRAM_API_ID',
        'API_ID',
        'TG_API_ID',
        'TELEGRAM_APP_ID',
        'APP_ID',
        'TG_APP_ID',
        'MTPROTO_API_ID',
        'TELEGRAM_MTPROTO_API_ID',
        'USER_API_ID',
        'TELEGRAM_USER_API_ID',
        'TELEGRAM_ID',
        'TG_ID',
      ],
      /^(?:TELEGRAM|TG|MTPROTO|USER|APP)?_?(?:API|APP)_?ID$/i
    ),
    ['(?:mtproto[_\\s]*|user[_\\s]*)?(?:api|app)[_\\s]*id', 'id']
  );
  const digitsMatch = /^\d+$/.test(rawId) ? rawId : rawId.match(/(\d{1,15})/)?.[1] ?? '';
  const apiId = Number(digitsMatch || 0);
  const hasApiId = Number.isFinite(apiId) && apiId > 0;

  const rawHash = cleanMtprotoSecretValue(
    readFirstEnvAlias(
      env,
      [
        'TELEGRAM_API_HASH',
        'API_HASH',
        'TG_API_HASH',
        'TELEGRAM_APP_HASH',
        'APP_HASH',
        'TG_APP_HASH',
        'MTPROTO_API_HASH',
        'TELEGRAM_MTPROTO_API_HASH',
        'USER_API_HASH',
        'TELEGRAM_USER_API_HASH',
        'TELEGRAM_HASH',
        'TG_HASH',
      ],
      /^(?:TELEGRAM|TG|MTPROTO|USER|APP)?_?(?:API|APP)?_?HASH$/i
    ),
    ['(?:mtproto[_\\s]*|user[_\\s]*)?(?:api|app)[_\\s]*hash', 'hash']
  );
  const apiHash = rawHash.match(/^([0-9a-f]{32})$/i)?.[1] ?? rawHash;
  const hasApiHash = apiHash.length >= 10;

  const session = cleanMtprotoSecretValue(
    readFirstEnvAlias(
      env,
      [
        'TELEGRAM_SESSION',
        'TELEGRAM_STRING_SESSION',
        'TELEGRAM_SESSION_STRING',
        'STRING_SESSION',
        'SESSION_STRING',
        'SESSION',
        'TG_SESSION',
        'TG_STRING_SESSION',
        'MTPROTO_SESSION',
        'TELEGRAM_MTPROTO_SESSION',
        'USER_SESSION',
        'TELEGRAM_USER_SESSION',
        'TG_USER_SESSION',
        'GRAMJS_SESSION',
        'TELETHON_SESSION',
        'PYROGRAM_SESSION',
        'TELEGRAM_SESSION_KEY',
        'SESSION_KEY',
        'TELEGRAM_SESSION_ID',
        'SESSION_ID',
        'TELEGRAM_STRING',
        'TG_STRING',
        'USERBOT_SESSION',
        'TELEGRAM_USERBOT_SESSION',
        'STR_SESSION',
        'TELEGRAM_STR_SESSION',
      ],
      /^(?:TELEGRAM|TG|MTPROTO|USER|USERBOT|GRAMJS|TELETHON|PYROGRAM|MY_TELEGRAM|CA_TELEGRAM)?_?(?:STR(?:ING)?_?)?SESSION(?:_?(?:STR(?:ING)?|KEY|ID|DATA|CODE|TOKEN|\d+))?$|^TELEGRAM_STRING$|^TG_STRING$/i
    ),
    ['(?:mtproto[_\\s]*|user[_\\s]*|gramjs[_\\s]*|telethon[_\\s]*|pyrogram[_\\s]*)?(?:string[_\\s]*)?session(?:[_\\s]*(?:string|key|id))?']
  );
  const hasSession = session.length >= 20;

  return {
    configured: hasApiId && hasApiHash && hasSession,
    hasApiId,
    hasApiHash,
    hasSession,
    apiId: hasApiId ? apiId : 0,
    apiHash,
    session,
  };
}

export function formatPurge48hLimitSummaryHtml(params: {
  scannedIds: number;
  skippedTooOld: number;
  mtprotoConfigured: boolean;
  mtprotoDetails?: { hasApiId: boolean; hasApiHash: boolean; hasSession: boolean };
  mtprotoError?: string | null;
}): string {
  const { scannedIds, skippedTooOld, mtprotoConfigured, mtprotoDetails, mtprotoError } = params;
  const lines = [
    `<b>Purge stopped at Telegram's 48-hour Bot limit</b>`,
    `• <b>Recent IDs swept (&lt;48h):</b> ~${scannedIds.toLocaleString('en-IN')}`,
    `• <b>Older messages skipped (&gt;48h):</b> ${skippedTooOld.toLocaleString('en-IN')}`,
    '',
    `<i>Why:</i> Telegram strictly blocks every standard Bot Token from deleting group messages older than 48 hours.`,
  ];

  if (!mtprotoConfigured) {
    const diag = mtprotoDetails
      ? ` (Server env check — <code>API_ID</code>: ${mtprotoDetails.hasApiId ? '✅' : '❌'} · <code>API_HASH</code>: ${mtprotoDetails.hasApiHash ? '✅' : '❌'} · <code>SESSION</code>: ${mtprotoDetails.hasSession ? '✅' : '❌'})`
      : '';
    lines.push(
      `<i>Fix for unlimited older/1-crore history purge:</i> Set <code>TELEGRAM_API_ID</code>, <code>TELEGRAM_API_HASH</code>, and an admin <code>TELEGRAM_SESSION</code> in Secrets and <b>Publish</b> the app so the live server loads them${diag}.`
    );
  } else if (mtprotoError) {
    lines.push(`<i>MTProto fallback unavailable:</i> ${escapeHtml(mtprotoError)}`);
  }

  return lines.join('\n');
}




