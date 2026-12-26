import { escapeHtml } from './botLogic.ts';

export type WordSeekLength = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
export type WordSeekLetterState = 'correct' | 'present' | 'absent';
export type WordSeekScope = 'group' | 'global';
export type WordSeekTimeRange = 'today' | 'week' | 'month' | 'year' | 'all';

export const WORDSEEK_VALID_LENGTHS: WordSeekLength[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
export const WORDSEEK_SCOPES: WordSeekScope[] = ['group', 'global'];
export const WORDSEEK_TIME_RANGES: WordSeekTimeRange[] = ['today', 'week', 'month', 'year', 'all'];
export const WORDSEEK_MAX_GUESSES = 30;
export const WORDSEEK_DAILY_MAX_GUESSES = 6;
export const WORDSEEK_END_VOTES_REQUIRED = 3;

export interface WordSeekGuessEvaluation {
  guess: string;
  states: WordSeekLetterState[];
  isCorrect: boolean;
}

export interface WordSeekLeaderboardEntry {
  userId: number;
  name: string;
  username: string | null;
  totalScore: number;
  wins: number;
}

export interface WordSeekUserScoreSummary {
  userId: number;
  name: string;
  username: string | null;
  scope: WordSeekScope;
  timeRange: WordSeekTimeRange;
  totalScore: number;
  wins: number;
  rank: number;
  currentStreak: number;
  highestStreak: number;
  dailyWins: number;
  dailyPlayed: number;
}

export function isValidWordSeekLength(n: number): n is WordSeekLength {
  return WORDSEEK_VALID_LENGTHS.includes(n as WordSeekLength);
}

const MIN_WORDSEEK_LENGTH = Math.min(...WORDSEEK_VALID_LENGTHS);
const MAX_WORDSEEK_LENGTH = Math.max(...WORDSEEK_VALID_LENGTHS);
const WORDSEEK_GUESS_TEXT_RE = new RegExp(`^[a-zA-Z]{${MIN_WORDSEEK_LENGTH},${MAX_WORDSEEK_LENGTH}}$`);

export function isWordSeekGuessText(text: string): boolean {
  return WORDSEEK_GUESS_TEXT_RE.test(text.trim());
}

/**
 * Curated blocklist of adult, explicit 18+, pornographic, abusive, profane,
 * slur, and hard-drug words excluded from WordSeek secret answer pools so
 * groups never get inappropriate words to guess.
 * Mild/everyday words (e.g. "suck", "hot") are intentionally kept allowed.
 */
export const WORDSEEK_BLOCKED_ANSWER_WORDS: ReadonlySet<string> = new Set([
  // Explicit / adult / 18+ / sexual / pornographic terms
  'sex', 'sexi', 'sexy', 'sexed', 'sexes', 'sexier', 'sexiest', 'sexily', 'sexing',
  'sexism', 'sexist', 'sexless', 'sexpot', 'sextoy', 'sexual', 'sexually', 'sexuality',
  'unsex', 'unsexed', 'desex', 'bisex', 'bisexual',
  'porn', 'porno', 'pornos', 'pornographic', 'pornography',
  'erotic', 'erotica', 'erotically', 'fetish', 'fetishes', 'fetishism',
  'hentai', 'bdsm', 'milf', 'milfs', 'nsfw', 'xxx',
  'orgy', 'orgies', 'orgasm', 'orgasmic', 'foreplay', 'threesome', 'foursome',
  'gangbang', 'bukkake', 'creampie', 'deepthroat', 'swinger', 'swingers', 'quickie',
  'voyeur', 'voyeurs', 'flasher', 'flashers', 'peeping',
  'stripper', 'strippers', 'striptease', 'escort', 'escorts',
  'hooker', 'hookers', 'brothel', 'bordello', 'prostitute', 'prostitutes', 'prostitution',
  'gigolo', 'gigolos', 'pimp', 'pimps', 'pimped', 'pimping',
  'pussy', 'pussies', 'puss', 'penis', 'penises', 'penile',
  'vagina', 'vaginas', 'vaginal', 'vulva', 'vulvas', 'clit', 'clits', 'clitoral',
  'boob', 'boobs', 'booby', 'boobies', 'tit', 'tits', 'titty', 'titties',
  'nipple', 'nipples', 'breast', 'breasts', 'busty', 'buxom', 'bosom', 'bosoms',
  'cleavage', 'groin', 'loins', 'crotch', 'pubes', 'pubic', 'phallic', 'phallus',
  'scrotum', 'scrotal', 'testes', 'testicle', 'testicles',
  'anus', 'anal', 'anally', 'rectum', 'rectal', 'enema', 'enemas',
  'semen', 'sperm', 'jizz', 'jism', 'spunk', 'spooge', 'skeet',
  'cum', 'cums', 'cumming', 'cumshot',
  'dildo', 'dildos', 'condom', 'condoms', 'viagra', 'lube', 'lubes', 'lubed', 'lubing',
  'strapon', 'boner', 'boners', 'erect', 'erection', 'erections',
  'ejaculate', 'masturbate', 'handjob', 'blowjob', 'rimjob', 'footjob', 'titjob', 'titfuck',
  'fisted', 'fisting', 'gaped', 'pegging',
  'coitus', 'coital', 'copulate', 'fornicate', 'sodomy', 'sodomize', 'bestiality',
  'incest', 'incestuous', 'pedophile', 'pedophiles', 'adultery', 'adulterer',
  'concubine', 'concubines',
  'nude', 'nudes', 'nuder', 'nudest', 'nudism', 'nudist', 'nudists', 'nudity',
  'naked', 'topless', 'bottomless', 'bareback', 'unclothed', 'undress', 'undressed', 'disrobe',
  'horny', 'hornier', 'horniest', 'kink', 'kinks', 'kinky',
  'lust', 'lusts', 'lusty', 'lusted', 'lusting', 'lustful',
  'lewd', 'lewdly', 'lewdness', 'smut', 'smuts', 'smutty',
  'obscene', 'obscenity', 'vulgar', 'vulgarity', 'indecent', 'indecency',
  'raunchy', 'sleaze', 'sleazy', 'carnal', 'carnally', 'libido',
  'arouse', 'aroused', 'arouses', 'arousing', 'arousal',
  'salacious', 'lascivious', 'prurient', 'lecher', 'lecherous', 'bawdy', 'bawdily', 'ribald',
  'fondle', 'fondled', 'grope', 'groped', 'gropes', 'groper',
  'molest', 'molested', 'molests',
  'rape', 'rapes', 'raped', 'raper', 'rapers', 'raping', 'rapist', 'rapists',
  'perv', 'pervs', 'pervert', 'perverts', 'perverted',
  'sadist', 'sadism', 'masochist', 'masochism', 'bondage', 'dominatrix',
  'spank', 'spanks', 'spanked', 'spanking', 'naughty',
  'panties', 'panty', 'lingerie', 'negligee', 'bikini', 'bikinis', 'thong', 'thongs',
  'bra', 'bras', 'braless', 'brassiere', 'corset', 'corsets', 'garter', 'garters', 'gstring',
  'oral', 'orals', 'orally', 'booty', 'fanny', 'muff', 'muffs', 'gash',
  'whang', 'dong', 'chode', 'choad', 'schlong', 'wiener', 'weiner', 'minge', 'queef', 'shart',
  // Abusive / profane / slur terms
  'fuck', 'fucks', 'fucked', 'fucker', 'fuckers', 'fucking', 'fuckoff', 'motherfucker',
  'shit', 'shits', 'shitted', 'shitting', 'shitter', 'shitty', 'bullshit', 'horseshit', 'dipshit', 'shithead',
  'cunt', 'cunts', 'cunty', 'twat', 'twats', 'twatty',
  'cock', 'cocks', 'cocked', 'cocky', 'cocksuck',
  'dick', 'dicks', 'dicky', 'dickhead', 'dickless', 'prick', 'pricks',
  'bitch', 'bitches', 'bitched', 'bitching', 'bitchy', 'bastard', 'bastards',
  'ass', 'asses', 'asshole', 'assholes', 'dumbass', 'jackass', 'smartass', 'fatass', 'kickass', 'badass',
  'arse', 'arses', 'arsehole', 'arseholes',
  'slut', 'sluts', 'slutty', 'whore', 'whores', 'whored', 'whoring', 'hoe', 'hoes',
  'skank', 'skanks', 'skanky', 'slag', 'slags', 'hussy', 'hussies',
  'harlot', 'harlots', 'strumpet', 'trollop', 'floozy', 'wench', 'wenches',
  'wank', 'wanks', 'wanked', 'wanker', 'wankers', 'wanking', 'tosser', 'tossers',
  'shag', 'shags', 'shagged', 'shagging', 'bugger', 'buggers', 'buggery',
  'bollock', 'bollocks', 'feck', 'fecking',
  'piss', 'pisses', 'pissed', 'pisser', 'pissing', 'pissy',
  'turd', 'turds', 'turdy', 'fecal', 'feces', 'douche', 'douches', 'douchebag', 'scum', 'scums', 'scumbag',
  'harass', 'harassed',
  'nigger', 'niggers', 'nigga', 'niggas', 'negro',
  'chink', 'chinks', 'spic', 'spics', 'kike', 'kikes', 'gook', 'gooks', 'gooky',
  'coon', 'coons', 'kraut', 'krauts', 'wop', 'wops', 'wetback', 'beaner', 'redskin', 'squaw',
  'fag', 'fags', 'fagot', 'fagots', 'faggot', 'faggots', 'dyke', 'dykes', 'tranny',
  'retard', 'retards', 'retarded', 'spaz', 'spazz', 'spastic',
  'nazi', 'nazis', 'hitler', 'jihad', 'lynch',
  // Hard drugs / explicit slang
  'heroin', 'cocaine', 'opium', 'bhang', 'bong', 'ganja', 'spliff', 'charas',
  'valium', 'xanax', 'fentanyl', 'meth', 'mdma',
  // Extra 9-13 letter explicit / adult / abusive terms
  'vibrator', 'vibrators', 'impotence', 'stripping', 'harassment',
  'ejaculation', 'intercourse', 'penetration', 'retardation',
  'masturbating', 'masturbation', 'transsexual', 'transvestite', 'transvestites',
  // Hindi / Hinglish abusive terms
  'gandu', 'chutiya', 'madarchod', 'bhenchod', 'lund', 'chut', 'bsdk',
  'randi', 'harami', 'lavda', 'lauda', 'jhant', 'gaand', 'bhosdi',
  'raand', 'chinal', 'bhadwa', 'dalal', 'tharki',
]);

export function isWordSeekAnswerAllowed(word: string): boolean {
  const clean = word.trim().toLowerCase();
  if (!/^[a-z]+$/.test(clean)) return false;
  return !WORDSEEK_BLOCKED_ANSWER_WORDS.has(clean);
}

/**
 * Resolves the WordSeek topic key for a Telegram message.
 * In non-forum supergroups (and replies inside General), Telegram may populate
 * `message_thread_id` for reply chains even when `is_topic_message` is false/undefined.
 * Only real forum topic messages (`is_topic_message === true`) get a topic-scoped key.
 */
export function resolveWordSeekTopicId(input: {
  message_thread_id?: number;
  is_topic_message?: boolean;
}): string {
  if (input.is_topic_message === true && input.message_thread_id) {
    return String(input.message_thread_id);
  }
  return 'general';
}

export function canUserEndWordSeekImmediately(params: {
  isPrivateChat: boolean;
  startedBy: number;
  userId: number;
  isAdmin: boolean;
  isAnonGroupAdmin: boolean;
  chatId: number;
  systemAccountIds?: ReadonlySet<number>;
}): boolean {
  if (params.isPrivateChat) return true;
  if (params.isAdmin) return true;
  if (params.userId > 0 && params.startedBy === params.userId) return true;
  if (params.isAnonGroupAdmin) {
    if (params.startedBy === params.chatId) return true;
    if (params.systemAccountIds?.has(params.startedBy)) return true;
  }
  return false;
}

/**
 * Ensures WordSeek only processes live messages sent AFTER the game started,
 * ignoring forwarded old messages and replayed/queued pre-game updates.
 */
export function isWordSeekMessageEligibleForGuess(params: {
  messageId?: number;
  startMessageId?: number;
  messageDateUnix?: number;
  gameCreatedAtIso?: string;
  isForwarded?: boolean;
}): boolean {
  if (params.isForwarded) return false;
  if (
    params.startMessageId &&
    params.startMessageId > 0 &&
    params.messageId &&
    params.messageId <= params.startMessageId
  ) {
    return false;
  }
  if (params.messageDateUnix && params.messageDateUnix > 0 && params.gameCreatedAtIso) {
    const createdMs = Date.parse(params.gameCreatedAtIso);
    if (Number.isFinite(createdMs) && createdMs > 0) {
      const createdUnix = Math.floor(createdMs / 1000);
      if (params.messageDateUnix < createdUnix - 2) {
        return false;
      }
    }
  }
  return true;
}

export function evaluateWordSeekGuess(guess: string, solution: string): WordSeekLetterState[] {
  const g = guess.trim().toLowerCase();
  const s = solution.trim().toLowerCase();
  const result: WordSeekLetterState[] = Array(g.length).fill('absent');
  const remaining: Record<string, number> = {};

  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    remaining[ch] = (remaining[ch] ?? 0) + 1;
  }

  for (let i = 0; i < g.length; i += 1) {
    if (g[i] === s[i]) {
      result[i] = 'correct';
      remaining[g[i]] -= 1;
    }
  }

  for (let i = 0; i < g.length; i += 1) {
    if (result[i] === 'absent' && (remaining[g[i]] ?? 0) > 0) {
      result[i] = 'present';
      remaining[g[i]] -= 1;
    }
  }

  return result;
}

export function scoreWordSeekWin(guessesBeforeWin: number): number {
  return Math.max(1, WORDSEEK_MAX_GUESSES - Math.max(0, guessesBeforeWin));
}

export function formatWordSeekEmojiRow(states: WordSeekLetterState[]): string {
  return states
    .map((st) => (st === 'correct' ? '🟩' : st === 'present' ? '🟨' : '🟥'))
    .join('');
}

export function formatWordSeekShareEmojiRow(states: WordSeekLetterState[]): string {
  return states
    .map((st) => (st === 'correct' ? '🟩' : st === 'present' ? '🟨' : '⬛'))
    .join('');
}

export function buildWordSeekTelegramBoardHtml(params: {
  guesses: Array<{ guess: string; guessedByName?: string | null }>;
  solution: string;
  wordLength: WordSeekLength;
  maxGuesses?: number;
  title?: string;
}): string {
  const maxGuesses = params.maxGuesses ?? WORDSEEK_MAX_GUESSES;
  const title = params.title ?? `🎮 WordSeek (${params.wordLength}-letter mode)`;
  const displayGuesses = params.guesses.slice(-10);
  const hiddenCount = Math.max(0, params.guesses.length - displayGuesses.length);

  const lines: string[] = [
    `<b>${escapeHtml(title)}</b> · <i>${params.guesses.length}/${maxGuesses} guesses</i>`,
    '',
  ];

  if (hiddenCount > 0) {
    lines.push(`<i>… ${hiddenCount} earlier guess${hiddenCount === 1 ? '' : 'es'} hidden</i>`);
  }

  for (const item of displayGuesses) {
    const clean = item.guess.toUpperCase();
    const states = evaluateWordSeekGuess(item.guess, params.solution);
    const emojiRow = formatWordSeekEmojiRow(states);
    lines.push(`${emojiRow}  <code>${escapeHtml(clean)}</code>`);
  }

  const remaining = Math.max(0, maxGuesses - params.guesses.length);
  lines.push('');
  lines.push(`<i>${remaining} attempt${remaining === 1 ? '' : 's'} left · Send a ${params.wordLength}-letter word to guess!</i>`);
  return lines.join('\n');
}

const WS_BUTTON_STYLE: Record<WordSeekLetterState, 'success' | 'danger' | null> = {
  correct: 'success', // green
  present: null,      // default/blue
  absent: 'danger',   // red
};

const WS_ZERO_WIDTH = ['\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF'];

function wsZeroWidthTag(rowIdx: number, colIdx: number): string {
  // Deterministic zero-width signature so duplicate letters across rows remain distinct
  // without breaking unit test predictability.
  const a = WS_ZERO_WIDTH[(rowIdx * 3 + colIdx) % WS_ZERO_WIDTH.length];
  const b = WS_ZERO_WIDTH[(rowIdx + colIdx * 2 + 1) % WS_ZERO_WIDTH.length];
  return `${a}${b}`;
}

function splitWordSeekRowChunks<T>(items: T[]): T[][] {
  if (items.length <= 8) return [items];
  const mid = Math.ceil(items.length / 2);
  return [items.slice(0, mid), items.slice(mid)];
}

/**
 * Builds the exact rich HTML payload used by binamralamsal/WordSeek for Telegram's
 * sendRichMessage API, rendering every guessed letter inside a colored tappable button
 * (green = right spot, blue/default = wrong spot, red = wrong letter) directly inside a text message.
 * For 9–13 letter words, each guess wraps cleanly into 2 balanced rows so tiles remain readable on mobile.
 */
export function buildWordSeekRichHtml(params: {
  guesses: string[];
  solution: string;
  wordLength: WordSeekLength;
  maxGuesses?: number;
  modeLabel?: string;
  footerHtml?: string;
}): string {
  const maxGuesses = params.maxGuesses ?? WORDSEEK_MAX_GUESSES;
  const modeLabel = params.modeLabel ?? `${params.wordLength}-letter mode`;
  const maxDisplayRows = params.wordLength > 8 ? Math.floor(96 / params.wordLength) : params.guesses.length;
  const displayGuesses = params.wordLength > 8 ? params.guesses.slice(-maxDisplayRows) : params.guesses;
  const hiddenCount = Math.max(0, params.guesses.length - displayGuesses.length);
  const rows = displayGuesses
    .map((guess, rowIdx) => {
      const states = evaluateWordSeekGuess(guess, params.solution);
      const buttons = guess
        .toUpperCase()
        .split('')
        .map((letter, colIdx) => {
          const state = states[colIdx];
          const style = WS_BUTTON_STYLE[state];
          const styleAttr = style ? ` style="${style}"` : '';
          const zwLeft = wsZeroWidthTag(rowIdx, colIdx);
          const zwRight = wsZeroWidthTag(colIdx + 1, rowIdx + 2);
          return `<tg-button type="callback_data"${styleAttr} data="wh:${state}:${letter}">${zwLeft}${letter}${zwRight}</tg-button>`;
        });
      const chunks = splitWordSeekRowChunks(buttons);
      if (chunks.length === 1) {
        return `<p>${chunks[0].join('')}</p>`;
      }
      const attemptNum = hiddenCount + rowIdx + 1;
      return `<p><code>#${attemptNum}</code> ${chunks[0].join('')}</p><p>${chunks[1].join('')}</p>`;
    })
    .join('');

  const hiddenNote =
    hiddenCount > 0 ? `<p><i>… ${hiddenCount} earlier guess${hiddenCount === 1 ? '' : 'es'} hidden</i></p>` : '';
  const footer = params.footerHtml ? `<p>${params.footerHtml}</p>` : '';
  return `<h3>${escapeHtml(modeLabel)}</h3><p><i>${params.guesses.length}/${maxGuesses} guesses</i></p>${hiddenNote}${rows}${footer}`;
}

export function buildWordSeekColoredKeyboard(params: {
  guesses: string[];
  solution: string;
  includeStyles?: boolean;
}) {
  const includeStyles = params.includeStyles ?? true;
  const maxRows = params.solution.length > 8 ? Math.floor(96 / params.solution.length) : 12;
  const displayGuesses = params.guesses.slice(-maxRows);
  const inlineKeyboard: Array<Array<Record<string, string>>> = [];
  for (const guess of displayGuesses) {
    const states = evaluateWordSeekGuess(guess, params.solution);
    const rowBtns = guess
      .toUpperCase()
      .split('')
      .map((letter, colIdx) => {
        const state = states[colIdx];
        const style = WS_BUTTON_STYLE[state];
        const btn: Record<string, string> = {
          text: letter,
          callback_data: `wh:${state}:${letter}`,
        };
        if (includeStyles && style) {
          btn.style = style;
        }
        return btn;
      });
    for (const chunk of splitWordSeekRowChunks(rowBtns)) {
      inlineKeyboard.push(chunk);
    }
  }
  return { inline_keyboard: inlineKeyboard };
}

export function formatWordSeekLetterHint(state: string, letter: string): string {
  const ch = letter.toUpperCase();
  if (state === 'correct') return `🟩 "${ch}" is in the word and in the right spot.`;
  if (state === 'present') return `🟦 "${ch}" is in the word, but in a different spot.`;
  if (state === 'absent') return `🟥 "${ch}" isn't in the word.`;
  return 'Unknown hint.';
}

export function generateWordSeekDailyShareText(
  dayNumber: number,
  guesses: string[],
  solution: string,
  won: boolean
): string {
  const attemptLabel = won ? `${guesses.length}/${WORDSEEK_DAILY_MAX_GUESSES}` : `X/${WORDSEEK_DAILY_MAX_GUESSES}`;
  const rows = guesses.map((g) => formatWordSeekShareEmojiRow(evaluateWordSeekGuess(g, solution)));
  return `WordSeek #${dayNumber} ${attemptLabel}\n\n${rows.join('\n')}\n\nPlay with /daily`;
}

/**
 * Computes the WordSeek Daily Challenge date string (YYYY-MM-DD) using a 6:00 AM IST rollover,
 * matching WordSeek's daily puzzle schedule.
 */
export function getWordSeekGameDateString(now: Date = new Date()): string {
  // Shift to IST (UTC+5:30), then subtract 6 hours so rollover happens at 06:00 IST
  const shiftedMs = now.getTime() + (5.5 - 6) * 60 * 60 * 1000;
  const shifted = new Date(shiftedMs);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWordSeekDayNumber(dateStr: string): number {
  const epochMs = Date.UTC(2025, 0, 1);
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return 1;
  const curMs = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const diffDays = Math.floor((curMs - epochMs) / 86_400_000);
  return Math.max(1, diffDays + 1);
}

export function getTimeRangeStartIso(range: WordSeekTimeRange, now: Date = new Date()): string | null {
  if (range === 'all') return null;
  const d = new Date(now.getTime());
  if (range === 'today') {
    d.setUTCHours(0, 0, 0, 0);
  } else if (range === 'week') {
    d.setUTCDate(d.getUTCDate() - 7);
  } else if (range === 'month') {
    d.setUTCDate(d.getUTCDate() - 30);
  } else if (range === 'year') {
    d.setUTCDate(d.getUTCDate() - 365);
  }
  return d.toISOString();
}

export function parseWordSeekLeaderboardArgs(
  args: string[],
  defaults?: {
    scope?: WordSeekScope;
    timeRange?: WordSeekTimeRange;
    wordLength?: WordSeekLength | 'all';
  }
): {
  scope: WordSeekScope;
  timeRange: WordSeekTimeRange;
  wordLength: WordSeekLength | 'all';
  targetToken: string | null;
} {
  let scope: WordSeekScope | undefined;
  let timeRange: WordSeekTimeRange | undefined;
  let wordLength: WordSeekLength | 'all' | undefined;
  let targetToken: string | null = null;

  for (const raw of args) {
    const part = raw.trim().toLowerCase();
    if (!part) continue;
    if (part === 'global' || part === 'group') {
      scope = part;
      continue;
    }
    if (WORDSEEK_TIME_RANGES.includes(part as WordSeekTimeRange)) {
      timeRange = part as WordSeekTimeRange;
      continue;
    }
    if (/^\d+$/.test(part) && isValidWordSeekLength(Number(part))) {
      wordLength = Number(part) as WordSeekLength;
      continue;
    }
    if (part.startsWith('@') || /^\d{5,}$/.test(part)) {
      targetToken = raw.trim();
      continue;
    }
  }

  return {
    scope: scope ?? defaults?.scope ?? 'group',
    timeRange: timeRange ?? defaults?.timeRange ?? 'month',
    wordLength: wordLength ?? defaults?.wordLength ?? 'all',
    targetToken,
  };
}

export function formatWordSeekLeaderboardHtml(params: {
  entries: WordSeekLeaderboardEntry[];
  scope: WordSeekScope;
  timeRange: WordSeekTimeRange;
  wordLength: WordSeekLength | 'all';
}): string {
  const scopeLabel = params.scope === 'global' ? 'Global' : 'Group';
  const timeLabels: Record<WordSeekTimeRange, string> = {
    today: 'Today',
    week: 'Last 7 Days',
    month: 'Last 30 Days',
    year: 'Last Year',
    all: 'All Time',
  };
  const lenLabel = params.wordLength === 'all' ? 'All Modes' : `${params.wordLength}-Letter`;
  const header = `<blockquote>🏆 <b>${scopeLabel} WordSeek Leaderboard</b>\n<i>${timeLabels[params.timeRange]} · ${lenLabel}</i></blockquote>`;

  if (params.entries.length === 0) {
    return `${header}\n\nNo scores recorded yet for this filter. Start a game with <code>/new</code>!`;
  }

  const lines = params.entries.slice(0, 20).map((entry, index) => {
    const medal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `<b>#${index + 1}</b>`;
    const safeName = escapeHtml(entry.name);
    const display = entry.username
      ? `<a href="https://t.me/${escapeHtml(entry.username)}">${safeName}</a>`
      : safeName;
    return `${medal} ${display} — <b>${entry.totalScore.toLocaleString('en-IN')} pts</b> <i>(${entry.wins}W)</i>`;
  });

  return `${header}\n\n${lines.join('\n')}`;
}

export function buildWordSeekLeaderboardKeyboard(
  scope: WordSeekScope,
  timeRange: WordSeekTimeRange,
  wordLength: WordSeekLength | 'all'
) {
  const mark = (active: boolean, label: string) => (active ? `• ${label} •` : label);
  return {
    inline_keyboard: [
      [
        { text: mark(scope === 'group', 'Group'), callback_data: `ws_lb:group:${timeRange}:${wordLength}` },
        { text: mark(scope === 'global', 'Global'), callback_data: `ws_lb:global:${timeRange}:${wordLength}` },
      ],
      [
        { text: mark(timeRange === 'today', 'Today'), callback_data: `ws_lb:${scope}:today:${wordLength}` },
        { text: mark(timeRange === 'week', 'Week'), callback_data: `ws_lb:${scope}:week:${wordLength}` },
        { text: mark(timeRange === 'month', 'Month'), callback_data: `ws_lb:${scope}:month:${wordLength}` },
        { text: mark(timeRange === 'all', 'All'), callback_data: `ws_lb:${scope}:all:${wordLength}` },
      ],
      [
        { text: mark(wordLength === 'all', 'All'), callback_data: `ws_lb:${scope}:${timeRange}:all` },
        { text: mark(wordLength === 3, '3L'), callback_data: `ws_lb:${scope}:${timeRange}:3` },
        { text: mark(wordLength === 4, '4L'), callback_data: `ws_lb:${scope}:${timeRange}:4` },
        { text: mark(wordLength === 5, '5L'), callback_data: `ws_lb:${scope}:${timeRange}:5` },
        { text: mark(wordLength === 6, '6L'), callback_data: `ws_lb:${scope}:${timeRange}:6` },
        { text: mark(wordLength === 7, '7L'), callback_data: `ws_lb:${scope}:${timeRange}:7` },
      ],
      [
        { text: mark(wordLength === 8, '8L'), callback_data: `ws_lb:${scope}:${timeRange}:8` },
        { text: mark(wordLength === 9, '9L'), callback_data: `ws_lb:${scope}:${timeRange}:9` },
        { text: mark(wordLength === 10, '10L'), callback_data: `ws_lb:${scope}:${timeRange}:10` },
        { text: mark(wordLength === 11, '11L'), callback_data: `ws_lb:${scope}:${timeRange}:11` },
        { text: mark(wordLength === 12, '12L'), callback_data: `ws_lb:${scope}:${timeRange}:12` },
        { text: mark(wordLength === 13, '13L'), callback_data: `ws_lb:${scope}:${timeRange}:13` },
      ],
    ],
  };
}

export function formatWordSeekUserScoreHtml(data: WordSeekUserScoreSummary): string {
  const safeName = escapeHtml(data.name);
  const nameLink = data.username
    ? `<a href="https://t.me/${escapeHtml(data.username)}">${safeName}</a>`
    : safeName;
  const scopeText = data.scope === 'global' ? 'globally' : 'in this group';
  const rankText = data.rank > 0 ? `#${data.rank.toLocaleString('en-IN')}` : 'Unranked';

  return [
    `<blockquote>🏆 <b>WordSeek Score</b></blockquote>`,
    `<b>${nameLink}</b> has <b>${data.totalScore.toLocaleString('en-IN')} pts</b> (${data.wins} win${data.wins === 1 ? '' : 's'}) ${scopeText}.`,
    `Rank: <b>${rankText}</b>`,
    '',
    `<blockquote>🔥 <b>Daily WordSeek Streak</b></blockquote>`,
    `• Current Streak: <b>${data.currentStreak}</b> day${data.currentStreak === 1 ? '' : 's'}`,
    `• Highest Streak: <b>${data.highestStreak}</b> day${data.highestStreak === 1 ? '' : 's'}`,
    `• Daily Wins: <b>${data.dailyWins}/${data.dailyPlayed}</b>`,
  ].join('\n');
}

export function computeUpdatedDailyStreak(params: {
  lastGuessedDate: string | null;
  currentDate: string;
  currentStreak: number;
  highestStreak: number;
  won: boolean;
}): { currentStreak: number; highestStreak: number } {
  if (!params.won) {
    return { currentStreak: 0, highestStreak: params.highestStreak };
  }
  if (params.lastGuessedDate === params.currentDate) {
    return {
      currentStreak: params.currentStreak,
      highestStreak: Math.max(params.highestStreak, params.currentStreak),
    };
  }
  const prevDay = getWordSeekGameDateString(new Date(Date.now() - 86_400_000));
  const nextStreak = params.lastGuessedDate === prevDay ? params.currentStreak + 1 : 1;
  return {
    currentStreak: nextStreak,
    highestStreak: Math.max(params.highestStreak, nextStreak),
  };
}

export function computeKeyboardLetterStates(
  guesses: string[],
  solution: string
): Record<string, WordSeekLetterState> {
  const priority: Record<WordSeekLetterState, number> = {
    absent: 0,
    present: 1,
    correct: 2,
  };
  const map: Record<string, WordSeekLetterState> = {};
  for (const guess of guesses) {
    const states = evaluateWordSeekGuess(guess, solution);
    for (let i = 0; i < guess.length; i += 1) {
      const ch = guess[i].toUpperCase();
      const st = states[i];
      if (!map[ch] || priority[st] > priority[map[ch]]) {
        map[ch] = st;
      }
    }
  }
  return map;
}

export function formatWordSeekHelpHtml(): string {
  return [
    `<b>🎮 WordSeek — Word Guessing Game</b>`,
    '',
    `Guess the secret <b>3 to 13-letter</b> word!`,
    `🟢 Right letter, right spot`,
    `🔵 Right letter, wrong spot`,
    `🔴 Letter not in the word`,
    '',
    `<b>Commands:</b>`,
    `• <code>/new [3-13]</code> — Start a game (default 5 letters)`,
    `• <code>/new3</code> … <code>/new13</code> — Quick-start any length mode`,
    `• <code>/end</code> — End active game (Admin/Starter, or 3-vote in groups; games never auto-end on idle — only on win, 30 guesses, or /end)`,
    `• <code>/daily</code> — Daily 6-try WordSeek challenge (DM) with streaks`,
    `• <code>/pausedaily</code> — Pause your daily game to play regular mode`,
    `• <code>/leaderboard [global|group] [today|week|month|all] [3-13]</code>`,
    `• <code>/score [global|group] [@user|id]</code> | <code>/myscore</code>`,
    `• <code>/allowonlylen 3 5 9 12</code> — Restrict word lengths (Admin)`,
  ].join('\n');
}
