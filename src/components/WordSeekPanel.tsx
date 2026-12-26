import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Delete,
  Flame,
  Gamepad2,
  Play,
  RotateCcw,
  Square,
  Trophy,
} from 'lucide-react';
import type { WordSeekApiGameState, WordSeekApiLeaderboardItem } from '../types';

type WordLength = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
type GameMode = 'regular' | 'daily';
type ScopeFilter = 'global' | 'group';
type TimeRangeFilter = 'all' | 'year' | 'month' | 'week' | 'today';
type LengthFilter = 'all' | WordLength;
type LetterState = 'correct' | 'present' | 'absent';

const WORDSEEK_LENGTHS: WordLength[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

interface DictionaryStats {
  commonCounts: Record<WordLength, number>;
  validCounts: Record<WordLength, number>;
  dailyCount: number;
}

interface DailyStats {
  currentStreak: number;
  highestStreak: number;
  dailyWins: number;
  dailyPlayed: number;
}

interface WordSeekStatePayload {
  game: WordSeekApiGameState | null;
  leaderboard: WordSeekApiLeaderboardItem[];
  stats: DailyStats;
  dictionary: DictionaryStats;
}

const KEYBOARD_ROWS: string[][] = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK'],
];

const TELEGRAM_COMMANDS: Array<{ cmd: string; desc: string }> = [
  { cmd: '/new [3-13]', desc: 'Start group game (default 5-letter)' },
  { cmd: '/new3 … /new8', desc: 'Quick-start 3 to 8-letter mode' },
  { cmd: '/new9 … /new13', desc: 'Quick-start 9 to 13-letter long word mode' },
  { cmd: '/end', desc: 'End game (admin/starter or 3-vote button)' },
  { cmd: '/daily', desc: 'Daily 6-try puzzle in DM with streaks' },
  { cmd: '/pausedaily', desc: 'Pause daily game to play regular mode' },
  { cmd: '/leaderboard', desc: 'Group/global rankings with inline filters' },
  { cmd: '/score · /myscore', desc: 'Personal rank & daily streak summary' },
  { cmd: '/allowonlylen 3 5 9 12', desc: 'Restrict allowed word lengths (admin)' },
];

function tileClassName(state: LetterState | 'typing' | 'empty'): string {
  if (state === 'correct') return 'bg-emerald-600 border-emerald-600 text-white';
  if (state === 'present') return 'bg-blue-600 border-blue-600 text-white';
  if (state === 'absent') return 'bg-rose-600 border-rose-600 text-white';
  if (state === 'typing') return 'bg-white border-slate-500 text-slate-900';
  return 'bg-slate-50 border-slate-200 text-slate-300';
}

function keyClassName(state?: LetterState): string {
  if (state === 'correct') return 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700';
  if (state === 'present') return 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700';
  if (state === 'absent') return 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700';
  return 'bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-200';
}

export function WordSeekPanel() {
  const [mode, setMode] = useState<GameMode>('regular');
  const [selectedLength, setSelectedLength] = useState<WordLength>(5);
  const [game, setGame] = useState<WordSeekApiGameState | null>(null);
  const [leaderboard, setLeaderboard] = useState<WordSeekApiLeaderboardItem[]>([]);
  const [stats, setStats] = useState<DailyStats>({
    currentStreak: 0,
    highestStreak: 0,
    dailyWins: 0,
    dailyPlayed: 0,
  });
  const [dictionary, setDictionary] = useState<DictionaryStats | null>(null);

  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('global');
  const [timeRangeFilter, setTimeRangeFilter] = useState<TimeRangeFilter>('all');
  const [lengthFilter, setLengthFilter] = useState<LengthFilter>('all');

  const [draftGuess, setDraftGuess] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        mode,
        scope: scopeFilter,
        timeRange: timeRangeFilter,
        wordLength: String(lengthFilter),
      });
      const res = await fetch(`/api/wordseek/state?${qs.toString()}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as WordSeekStatePayload;
      setGame(data.game);
      setLeaderboard(data.leaderboard);
      setStats(data.stats);
      setDictionary(data.dictionary);
      if (data.game && data.game.mode === 'regular') {
        setSelectedLength(data.game.wordLength);
      }
      setErrorMsg(null);
    } catch {
      setErrorMsg('Unable to load WordSeek state from the server.');
    } finally {
      setLoading(false);
    }
  }, [mode, scopeFilter, timeRangeFilter, lengthFilter]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const handleModeSwitch = (nextMode: GameMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setDraftGuess('');
    setErrorMsg(null);
    setStatusNotice(null);
    setCopiedShare(false);
    setLoading(true);
  };

  const handleStartNewGame = async (wordLength: WordLength = selectedLength, forceRestart = false) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusNotice(null);
    setDraftGuess('');
    setCopiedShare(false);
    try {
      const res = await fetch('/api/wordseek/new', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wordLength, forceRestart }),
      });
      const data = (await res.json()) as { game?: WordSeekApiGameState; error?: string };
      if (!res.ok || !data.game) {
        throw new Error(data.error || `Failed to start game (HTTP ${res.status})`);
      }
      setGame(data.game);
      setSelectedLength(data.game.wordLength);
      setStatusNotice(`New ${data.game.wordLength}-letter WordSeek started.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start a new game.');
    } finally {
      setBusy(false);
    }
  };

  const handleEndGame = async () => {
    if (!game || game.mode !== 'regular') return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/wordseek/end', { method: 'POST' });
      const data = (await res.json()) as { ended?: boolean; word?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not end the game.');
      }
      setGame(null);
      setDraftGuess('');
      setStatusNotice(
        data.word ? `Game ended. Secret word was ${data.word.toUpperCase()}.` : 'Game ended.'
      );
      await loadState();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to end game.');
    } finally {
      setBusy(false);
    }
  };

  const submitGuess = async (rawGuess?: string) => {
    if (!game || game.status !== 'active' || busy) return;
    const clean = (rawGuess ?? draftGuess).trim().toLowerCase();
    if (clean.length !== game.wordLength) {
      setErrorMsg(`Enter a ${game.wordLength}-letter word.`);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/wordseek/guess', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guess: clean, mode }),
      });
      const data = (await res.json()) as { game?: WordSeekApiGameState; error?: string };
      if (!res.ok || !data.game) {
        throw new Error(data.error || 'Invalid guess.');
      }
      setGame(data.game);
      setDraftGuess('');
      if (data.game.status === 'won' || data.game.status === 'lost') {
        await loadState();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit guess.');
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitGuess();
  };

  const handleVirtualKey = (key: string) => {
    if (!game || game.status !== 'active' || busy) return;
    if (key === 'ENTER') {
      void submitGuess();
      return;
    }
    if (key === 'BACK') {
      setDraftGuess((prev) => prev.slice(0, -1));
      setErrorMsg(null);
      return;
    }
    if (draftGuess.length < game.wordLength) {
      setDraftGuess((prev) => `${prev}${key}`);
      setErrorMsg(null);
    }
  };

  const handleCopyShare = async () => {
    if (!game?.shareText) return;
    await navigator.clipboard.writeText(game.shareText);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 1800);
  };

  const activeWordLength: WordLength = game?.wordLength ?? selectedLength;
  const isPlaying = game?.status === 'active';
  const submittedRows = game?.guesses ?? [];
  const totalDisplayRows =
    mode === 'daily'
      ? Math.max(game?.maxGuesses ?? 6, submittedRows.length)
      : Math.max(6, submittedRows.length + (isPlaying ? 1 : 0));
  const totalValidWords = dictionary
    ? WORDSEEK_LENGTHS.reduce((sum, len) => sum + (dictionary.validCounts[len] || 0), 0)
    : 0;
  const totalCommonWords = dictionary
    ? WORDSEEK_LENGTHS.reduce((sum, len) => sum + (dictionary.commonCounts[len] || 0), 0)
    : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section
        aria-label="WordSeek Game Board"
        className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Gamepad2 className="w-5 h-5 text-blue-700 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">WordSeek</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                3–13 letter game synced with @ca_icai_bot.
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="WordSeek Mode"
            className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'regular'}
              onClick={() => handleModeSwitch('regular')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'regular'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Regular
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'daily'}
              onClick={() => handleModeSwitch('daily')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'daily'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daily Challenge
            </button>
          </div>
        </div>

        {mode === 'regular' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-600 mr-1">Length:</span>
              {WORDSEEK_LENGTHS.map((len) => (
                <button
                  key={len}
                  type="button"
                  disabled={busy}
                  onClick={() => setSelectedLength(len)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                    selectedLength === len
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {len}L
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {game && game.status === 'active' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleEndGame()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Square className="w-3 h-3" />
                  <span>End Game</span>
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartNewGame(selectedLength, Boolean(game))}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {game ? <RotateCcw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{game ? 'New Game' : 'Start Game'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2 text-xs text-slate-700">
              <Flame className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="font-semibold text-slate-900">
                Daily #{game?.dayNumber ?? '—'}
              </span>
              {game?.dateStr && <span className="text-slate-500">({game.dateStr})</span>}
              <span className="text-slate-400">·</span>
              <span>5-letter · 6 tries · 6:00 AM IST rollover</span>
            </div>

            <div className="flex items-center gap-4 text-xs">
              <div>
                <span className="text-slate-500">Streak </span>
                <span className="font-semibold text-slate-900">{stats.currentStreak}</span>
              </div>
              <div>
                <span className="text-slate-500">Best </span>
                <span className="font-semibold text-slate-900">{stats.highestStreak}</span>
              </div>
              <div>
                <span className="text-slate-500">Wins </span>
                <span className="font-semibold text-slate-900">
                  {stats.dailyWins}/{stats.dailyPlayed}
                </span>
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg"
          >
            {errorMsg}
          </div>
        )}

        {statusNotice && !errorMsg && (
          <div className="px-3.5 py-2.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-lg">
            {statusNotice}
          </div>
        )}

        {game?.status === 'won' && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg">
            <div className="text-xs text-emerald-900">
              <span className="font-bold">Solved!</span> The word was{' '}
              <span className="font-mono font-bold tracking-wider">
                {game.solution?.toUpperCase()}
              </span>{' '}
              in {game.guesses.length}/{game.maxGuesses} tries
              {typeof game.scoreAwarded === 'number' && (
                <span> (+{game.scoreAwarded} pts)</span>
              )}
              .
            </div>
            <div className="flex items-center gap-2">
              {game.shareText && (
                <button
                  type="button"
                  onClick={() => void handleCopyShare()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-100 cursor-pointer"
                >
                  {copiedShare ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedShare ? 'Copied!' : 'Copy Share Grid'}</span>
                </button>
              )}
              {mode === 'regular' && (
                <button
                  type="button"
                  onClick={() => void handleStartNewGame(selectedLength, true)}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                >
                  Play Again
                </button>
              )}
            </div>
          </div>
        )}

        {game?.status === 'lost' && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg">
            <div className="text-xs text-amber-900">
              <span className="font-bold">Game Over.</span> The secret word was{' '}
              <span className="font-mono font-bold tracking-wider">
                {game.solution?.toUpperCase()}
              </span>
              .
            </div>
            <div className="flex items-center gap-2">
              {game.shareText && (
                <button
                  type="button"
                  onClick={() => void handleCopyShare()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 cursor-pointer"
                >
                  {copiedShare ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedShare ? 'Copied!' : 'Copy Share Grid'}</span>
                </button>
              )}
              {mode === 'regular' && (
                <button
                  type="button"
                  onClick={() => void handleStartNewGame(selectedLength, true)}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-md cursor-pointer"
                >
                  Try Again
                </button>
              )}
            </div>
          </div>
        )}

        {loading ? (
          <div className="py-16 text-center text-xs text-slate-500">Loading WordSeek…</div>
        ) : !game && mode === 'regular' ? (
          <div className="py-12 px-4 text-center bg-slate-50 border border-dashed border-slate-200 rounded-xl space-y-3">
            <p className="text-sm font-medium text-slate-800">No active game yet</p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Pick a 3 to 13-letter word length and click Start Game to practice right here in Studio.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStartNewGame(selectedLength, false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start {selectedLength}-Letter Game</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <div className="flex items-center gap-3">
                <span className="font-medium text-slate-600">{activeWordLength}-letter mode</span>
                <span className="inline-flex items-center gap-1 text-[11px]">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" /> Right
                </span>
                <span className="inline-flex items-center gap-1 text-[11px]">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" /> Spot
                </span>
                <span className="inline-flex items-center gap-1 text-[11px]">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600 inline-block" /> Wrong
                </span>
              </div>
              <span className="font-medium text-slate-700">
                {submittedRows.length}/{game?.maxGuesses ?? (mode === 'daily' ? 6 : 30)} attempts
              </span>
            </div>

            <div className="flex flex-col items-center gap-2 py-2">
              {Array.from({ length: totalDisplayRows }).map((_, rowIdx) => {
                const submitted = submittedRows[rowIdx];
                const isActiveRow = isPlaying && rowIdx === submittedRows.length;
                return (
                  <div
                    key={rowIdx}
                    className={`flex items-center ${activeWordLength >= 10 ? 'gap-1' : 'gap-1.5 sm:gap-2'}`}
                  >
                    {Array.from({ length: activeWordLength }).map((__, colIdx) => {
                      let char = '';
                      let state: LetterState | 'typing' | 'empty' = 'empty';
                      if (submitted) {
                        char = (submitted.guess[colIdx] || '').toUpperCase();
                        state = submitted.states[colIdx] || 'absent';
                      } else if (isActiveRow) {
                        char = (draftGuess[colIdx] || '').toUpperCase();
                        state = char ? 'typing' : 'empty';
                      }
                      const sizeClass =
                        activeWordLength >= 12
                          ? 'w-6 h-7 sm:w-8 sm:h-9 text-xs sm:text-sm'
                          : activeWordLength >= 10
                            ? 'w-7 h-8 sm:w-9 sm:h-10 text-xs sm:text-sm'
                            : activeWordLength >= 8
                              ? 'w-8 h-8 sm:w-10 sm:h-10 text-sm sm:text-base'
                              : activeWordLength === 7
                                ? 'w-9 h-9 sm:w-11 sm:h-11 text-base'
                                : 'w-11 h-11 sm:w-12 sm:h-12 text-lg';
                      return (
                        <div
                          key={colIdx}
                          className={`${sizeClass} flex items-center justify-center border-2 rounded-md font-bold tracking-wide select-none transition-colors ${tileClassName(
                            state
                          )}`}
                        >
                          {char}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {isPlaying && (
              <form onSubmit={handleFormSubmit} className="flex gap-2.5 max-w-sm mx-auto">
                <label htmlFor="wordseek-guess-input" className="sr-only">
                  Enter your guess
                </label>
                <input
                  id="wordseek-guess-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={activeWordLength}
                  value={draftGuess}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase();
                    setDraftGuess(cleaned.slice(0, activeWordLength));
                    setErrorMsg(null);
                  }}
                  placeholder={`Type ${activeWordLength}-letter word`}
                  className="flex-1 px-3.5 py-2 text-sm font-mono font-semibold tracking-widest uppercase bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="submit"
                  disabled={busy || draftGuess.length !== activeWordLength}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Checking…' : 'Guess'}
                </button>
              </form>
            )}

            <div className="space-y-1.5 pt-2">
              {KEYBOARD_ROWS.map((row, rIdx) => (
                <div key={rIdx} className="flex justify-center gap-1">
                  {row.map((key) => {
                    const letterState =
                      key.length === 1 ? game?.keyboardStates[key] : undefined;
                    const isAction = key === 'ENTER' || key === 'BACK';
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={!isPlaying || busy}
                        onClick={() => handleVirtualKey(key)}
                        aria-label={key === 'BACK' ? 'Backspace' : key}
                        className={`${
                          isAction ? 'px-2.5 sm:px-3.5 text-[11px]' : 'w-7 sm:w-9 text-xs'
                        } h-10 font-semibold border rounded-md transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50 ${keyClassName(
                          letterState
                        )}`}
                      >
                        {key === 'BACK' ? <Delete className="w-4 h-4" /> : key}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <div className="lg:col-span-5 space-y-6">
        <section
          aria-label="WordSeek Leaderboard"
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">Leaderboard</h3>
            </div>

            <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
              {(['global', 'group'] as ScopeFilter[]).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setScopeFilter(sc)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer capitalize ${
                    scopeFilter === sc
                      ? 'bg-white text-slate-900 border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sc}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(['all', ...WORDSEEK_LENGTHS] as LengthFilter[]).map((len) => (
                <button
                  key={String(len)}
                  type="button"
                  onClick={() => setLengthFilter(len)}
                  className={`px-2 py-1 text-[11px] font-semibold rounded border transition-colors cursor-pointer ${
                    lengthFilter === len
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {len === 'all' ? 'All' : `${len}L`}
                </button>
              ))}
            </div>

            <label htmlFor="ws-timerange-select" className="sr-only">
              Time range
            </label>
            <select
              id="ws-timerange-select"
              value={timeRangeFilter}
              onChange={(e) => setTimeRangeFilter(e.target.value as TimeRangeFilter)}
              className="px-2.5 py-1 text-[11px] font-medium bg-slate-50 border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All Time</option>
              <option value="year">Last Year</option>
              <option value="month">Last 30 Days</option>
              <option value="week">Last 7 Days</option>
              <option value="today">Today</option>
            </select>
          </div>

          {leaderboard.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 px-4 text-center bg-slate-50 border border-dashed border-slate-200 rounded-lg">
              No scores yet for this filter. Win a game here or via{' '}
              <span className="font-mono text-slate-700">/new</span> on Telegram!
            </p>
          ) : (
            <ol className="divide-y divide-slate-100">
              {leaderboard.map((entry, idx) => {
                const rankLabel =
                  idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                return (
                  <li
                    key={`${entry.userId}-${idx}`}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 text-center font-semibold text-slate-500 shrink-0">
                        {rankLabel}
                      </span>
                      <div className="truncate">
                        <span className="font-semibold text-slate-900">{entry.name}</span>
                        {entry.username && (
                          <span className="text-slate-400 ml-1.5">@{entry.username}</span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-semibold text-slate-900">
                        {entry.totalScore.toLocaleString('en-IN')} pts
                      </span>
                      <span className="text-slate-400 ml-1.5">({entry.wins}W)</span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section
          aria-label="Telegram WordSeek Commands"
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Telegram Bot Commands</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Imported from WordSeek and ready inside @ca_icai_bot.
            </p>
          </div>

          <ul className="space-y-2">
            {TELEGRAM_COMMANDS.map((item) => (
              <li
                key={item.cmd}
                className="flex items-start justify-between gap-3 text-xs pb-2 border-b border-slate-100 last:border-b-0 last:pb-0"
              >
                <code className="font-mono font-semibold text-blue-700 whitespace-nowrap shrink-0">
                  {item.cmd}
                </code>
                <span className="text-slate-600 text-right">{item.desc}</span>
              </li>
            ))}
          </ul>

          {dictionary && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                {totalValidWords.toLocaleString('en-IN')} valid words ·{' '}
                {totalCommonWords.toLocaleString('en-IN')} answer words
              </span>
              <span>{dictionary.dailyCount.toLocaleString('en-IN')} daily words</span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
