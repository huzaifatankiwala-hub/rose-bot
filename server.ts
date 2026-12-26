import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { extractPublicOriginFromHeaders, parseGeminiErrorDetails } from './src/lib/botLogic.ts';
import { TelegramBridge } from './src/server/telegramBridge.ts';
import { analyzeDocumentOrImage, lookupDictionaryWord } from './src/server/services.ts';
import {
  StudioUpstreamError,
  attachLiveVoiceWebSocket,
  runSearchGrounding,
  runStudioChat,
  transcribeAudioBuffer,
} from './src/server/studioService.ts';
import {
  WORDSEEK_DAILY_MAX_GUESSES,
  WORDSEEK_MAX_GUESSES,
  isValidWordSeekLength,
  type WordSeekLength,
  type WordSeekScope,
  type WordSeekTimeRange,
} from './src/lib/wordseekLogic.ts';
import { DEFAULT_CHAT_ID } from './src/server/db.ts';
import { wsGetGame, wsGetGuesses, wsGetUserStats } from './src/db/wordseekRepo.ts';
import { getOrCreateUser } from './src/db/users.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  endWordSeekGame,
  getWordSeekDictionaryStats,
  getWordSeekLeaderboard,
  startOrResumeWordSeekDaily,
  startWordSeekGame,
  submitWordSeekDailyGuess,
  submitWordSeekGuess,
  toStudioGameState,
} from './src/server/wordseekService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

const telegramBridge = new TelegramBridge(TELEGRAM_BOT_TOKEN);

process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled promise rejection (kept alive):', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught exception (kept alive):', err);
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Auto-detect deployed public URL from incoming HTTP requests so 24/7 webhook locks in without manual setup
  app.use((req, _res, next) => {
    if (
      req.path !== '/api/telegram/webhook/probe' &&
      req.path !== '/api/telegram/webhook' &&
      req.path !== '/api/telegram/purge-continue'
    ) {
      const origin = extractPublicOriginFromHeaders(req.headers);
      if (origin) {
        telegramBridge.observeRequestOrigin(origin);
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: telegramBridge.getStatus().mode, v: '2026-11-25-v3' });
  });

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, mode: telegramBridge.getStatus().mode, v: '2026-11-25-v3' });
  });

  app.get('/api/telegram/webhook/probe', (_req, res) => {
    res.json({ ok: true, service: 'ca-rose-bot' });
  });

  app.post('/api/telegram/webhook', async (req, res) => {
    const headerSecret = req.header('x-telegram-bot-api-secret-token');
    if (!telegramBridge.verifyWebhookSecret(headerSecret)) {
      res.status(401).json({ ok: false, error: 'Invalid Telegram webhook secret.' });
      return;
    }
    try {
      const work = telegramBridge.handleWebhookUpdate(req.body).catch((err) => {
        console.error('[TelegramWebhook] Error handling update:', err);
      });
      await Promise.race([work, new Promise<void>((r) => setTimeout(r, 55000))]);
    } catch (err) {
      console.error('[TelegramWebhook] Error handling update:', err);
    }
    if (!res.headersSent) {
      res.status(200).json({ ok: true });
    }
  });

  app.post('/api/telegram/purge-continue', async (req, res) => {
    const headerSecret = req.header('x-telegram-bot-api-secret-token');
    if (!telegramBridge.verifyWebhookSecret(headerSecret)) {
      res.status(401).json({ ok: false, error: 'Invalid Telegram purge continuation secret.' });
      return;
    }
    try {
      const work = telegramBridge.continueStreamingPurge(req.body).catch((err) => {
        console.error('[TelegramPurgeContinue] Error processing slice:', err);
      });
      await Promise.race([work, new Promise<void>((r) => setTimeout(r, 45000))]);
    } catch (err) {
      console.error('[TelegramPurgeContinue] Error processing slice:', err);
    }
    if (!res.headersSent) {
      res.status(200).json({ ok: true });
    }
  });

  app.get('/api/state', (_req, res) => {
    res.json({
      telegram: telegramBridge.getStatus(),
    });
  });

  app.post('/api/bot/reconnect', async (req, res) => {
    try {
      const origin = extractPublicOriginFromHeaders(req.headers);
      if (origin) {
        telegramBridge.observeRequestOrigin(origin);
      }
      const telegram = await telegramBridge.reconnect();
      res.json({ telegram });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to reconnect Telegram bot.',
        telegram: telegramBridge.getStatus(),
      });
    }
  });

  app.post('/api/studio/chat', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        message?: string;
        history?: Array<{ role: 'user' | 'model'; text: string }>;
        model?: string;
        systemInstruction?: string;
        useSearch?: boolean;
      };
      const result = await runStudioChat({
        message: typeof body.message === 'string' ? body.message : '',
        history: Array.isArray(body.history) ? body.history : [],
        model: typeof body.model === 'string' ? body.model : undefined,
        systemInstruction: typeof body.systemInstruction === 'string' ? body.systemInstruction : undefined,
        useSearch: Boolean(body.useSearch),
      });
      res.json(result);
    } catch (err) {
      const status = err instanceof StudioUpstreamError ? err.statusCode : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to generate chat response.',
      });
    }
  });

  app.post('/api/studio/search', async (req, res) => {
    try {
      const body = (req.body || {}) as { query?: string; focus?: 'general' | 'ca_icai' };
      const result = await runSearchGrounding({
        query: typeof body.query === 'string' ? body.query : '',
        focus: body.focus === 'ca_icai' ? 'ca_icai' : 'general',
      });
      res.json(result);
    } catch (err) {
      const status = err instanceof StudioUpstreamError ? err.statusCode : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Search grounding failed.',
      });
    }
  });

  app.post('/api/studio/dictionary', async (req, res) => {
    try {
      const body = (req.body || {}) as { query?: string; language?: 'auto' | 'english' | 'hindi' | 'hinglish' };
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      if (!query) {
        res.status(400).json({ error: 'Please enter a word or phrase to look up.' });
        return;
      }
      const language =
        body.language === 'english' || body.language === 'hindi' || body.language === 'hinglish'
          ? body.language
          : 'auto';
      const result = await lookupDictionaryWord({ query, language });
      res.json(result);
    } catch (err) {
      const details = parseGeminiErrorDetails(err);
      const status =
        details.code === 400 || details.code === 403 || details.code === 429 || details.code === 503 || details.code === 504
          ? details.code
          : details.retryable
            ? 503
            : 502;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Dictionary lookup failed.',
      });
    }
  });

  app.post('/api/studio/check', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        attachments?: Array<{ fileName?: string; mimeType?: string; dataBase64?: string }>;
        promptText?: string;
        mode?: 'auto' | 'strict_check' | 'solve_read';
        caLevel?: 'auto' | 'foundation' | 'intermediate' | 'final';
        language?: 'auto' | 'english' | 'hindi' | 'hinglish';
      };

      const attachments = Array.isArray(body.attachments)
        ? body.attachments
            .filter((a) => a && typeof a.dataBase64 === 'string' && a.dataBase64.trim().length > 0)
            .map((a) => ({
              fileName: typeof a.fileName === 'string' ? a.fileName : 'attachment',
              mimeType: typeof a.mimeType === 'string' ? a.mimeType : '',
              dataBase64: a.dataBase64 as string,
            }))
        : [];

      const promptText = typeof body.promptText === 'string' ? body.promptText.trim() : '';
      if (attachments.length === 0 && !promptText) {
        res.status(400).json({ error: 'Please upload an image/PDF or paste an answer to evaluate.' });
        return;
      }

      const mode =
        body.mode === 'strict_check' || body.mode === 'solve_read' ? body.mode : 'auto';
      const caLevel =
        body.caLevel === 'foundation' || body.caLevel === 'intermediate' || body.caLevel === 'final'
          ? body.caLevel
          : 'auto';
      const language =
        body.language === 'english' || body.language === 'hindi' || body.language === 'hinglish'
          ? body.language
          : 'auto';

      const result = await analyzeDocumentOrImage({
        attachments,
        promptText,
        mode,
        caLevel,
        language,
      });
      res.json(result);
    } catch (err) {
      const details = parseGeminiErrorDetails(err);
      const status =
        details.code === 400 || details.code === 403 || details.code === 429 || details.code === 503 || details.code === 504
          ? details.code
          : details.retryable
            ? 503
            : 502;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Document evaluation failed.',
      });
    }
  });

  app.post('/api/studio/transcribe', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        audioBase64?: string;
        mimeType?: string;
        mode?: 'verbatim' | 'notes';
      };
      const result = await transcribeAudioBuffer({
        audioBase64: typeof body.audioBase64 === 'string' ? body.audioBase64 : '',
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
        mode: body.mode === 'notes' ? 'notes' : 'verbatim',
      });
      res.json(result);
    } catch (err) {
      const status = err instanceof StudioUpstreamError ? err.statusCode : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Audio transcription failed.',
      });
    }
  });

  const STUDIO_WORDSEEK_CHAT_ID = DEFAULT_CHAT_ID;
  const STUDIO_WORDSEEK_USER_ID = 9990001;

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const user = await getOrCreateUser(uid, email);
      res.json({ user });
    } catch (error: unknown) {
      console.error('Failed to sync authenticated user:', error);
      res.status(500).json({ error: 'Database operation failed. Please try again later.' });
    }
  });

  app.get('/api/wordseek/state', async (req, res) => {
    try {
      const mode = req.query.mode === 'daily' ? 'daily' : 'regular';
      const scope: WordSeekScope = req.query.scope === 'group' ? 'group' : 'global';
      const timeRangeRaw = String(req.query.timeRange || 'all');
      const timeRange: WordSeekTimeRange =
        timeRangeRaw === 'today' || timeRangeRaw === 'week' || timeRangeRaw === 'month' || timeRangeRaw === 'year'
          ? timeRangeRaw
          : 'all';
      const lenParam = String(req.query.wordLength || 'all');
      const lenNum = Number(lenParam);
      const wordLength: WordSeekLength | 'all' =
        /^\d+$/.test(lenParam) && isValidWordSeekLength(lenNum) ? lenNum : 'all';

      let game = null;
      if (mode === 'daily') {
        const session = await startOrResumeWordSeekDaily(STUDIO_WORDSEEK_USER_ID, 'studio_player', 'Studio Player');
        game = toStudioGameState({
          id: session.day_number,
          mode: 'daily',
          wordLength: 5,
          maxGuesses: WORDSEEK_DAILY_MAX_GUESSES,
          guesses: session.guesses.map((g) => ({ guess: g })),
          solution: session.word,
          status: session.status,
          dayNumber: session.day_number,
          dateStr: session.date_str,
        });
      } else {
        const active = await wsGetGame(STUDIO_WORDSEEK_CHAT_ID, 'studio');
        if (active) {
          const guesses = await wsGetGuesses(active.id);
          game = toStudioGameState({
            id: active.id,
            mode: 'regular',
            wordLength: active.word_length,
            maxGuesses: WORDSEEK_MAX_GUESSES,
            guesses: guesses.map((g) => ({ guess: g.guess, guessedByName: g.user_name })),
            solution: active.word,
            status: 'active',
          });
        }
      }

      const leaderboard = await getWordSeekLeaderboard({
        chatId: STUDIO_WORDSEEK_CHAT_ID,
        scope,
        timeRange,
        wordLength,
        limit: 15,
      });
      const stats = await wsGetUserStats(STUDIO_WORDSEEK_USER_ID);
      res.json({
        game,
        leaderboard,
        stats: {
          currentStreak: stats.current_streak,
          highestStreak: stats.highest_streak,
          dailyWins: stats.daily_wins,
          dailyPlayed: stats.daily_played,
        },
        dictionary: getWordSeekDictionaryStats(),
      });
    } catch (error: unknown) {
      console.error('Failed to load WordSeek state:', error);
      res.status(500).json({ error: 'Database operation failed. Please try again later.' });
    }
  });

  app.post('/api/wordseek/new', async (req, res) => {
    try {
      const body = (req.body || {}) as { wordLength?: number; forceRestart?: boolean };
      const requested = Number(body.wordLength ?? 5);
      const wordLength: WordSeekLength = isValidWordSeekLength(requested) ? requested : 5;
      if (body.forceRestart) {
        await endWordSeekGame(STUDIO_WORDSEEK_CHAT_ID, 'studio');
      }
      const started = await startWordSeekGame({
        chatId: STUDIO_WORDSEEK_CHAT_ID,
        topicId: 'studio',
        requestedLength: wordLength,
        startedBy: STUDIO_WORDSEEK_USER_ID,
        startedByName: 'Studio Player',
      });
      if (!started.ok) {
        res.status(409).json({ error: started.error || 'Could not start game.' });
        return;
      }
      const active = (await wsGetGame(STUDIO_WORDSEEK_CHAT_ID, 'studio'))!;
      res.json({
        game: toStudioGameState({
          id: active.id,
          mode: 'regular',
          wordLength: active.word_length,
          maxGuesses: WORDSEEK_MAX_GUESSES,
          guesses: [],
          solution: active.word,
          status: 'active',
        }),
      });
    } catch (error: unknown) {
      console.error('Failed to start WordSeek game:', error);
      res.status(500).json({ error: 'Database operation failed. Please try again later.' });
    }
  });

  app.post('/api/wordseek/end', async (_req, res) => {
    try {
      const ended = await endWordSeekGame(STUDIO_WORDSEEK_CHAT_ID, 'studio');
      res.json(ended);
    } catch (error: unknown) {
      console.error('Failed to end WordSeek game:', error);
      res.status(500).json({ error: 'Database operation failed. Please try again later.' });
    }
  });

  app.post('/api/wordseek/guess', async (req, res) => {
    try {
      const body = (req.body || {}) as { guess?: string; mode?: 'regular' | 'daily'; playerName?: string };
      const guess = typeof body.guess === 'string' ? body.guess.trim().toLowerCase() : '';
      const mode = body.mode === 'daily' ? 'daily' : 'regular';
      const playerName =
        typeof body.playerName === 'string' && body.playerName.trim()
          ? body.playerName.trim().slice(0, 40)
          : 'Studio Player';

      if (mode === 'daily') {
        const outcome = await submitWordSeekDailyGuess({
          userId: STUDIO_WORDSEEK_USER_ID,
          username: 'studio_player',
          fullName: playerName,
          guess,
        });
        if (outcome.status === 'no_session') {
          res.status(400).json({ error: 'No active daily WordSeek game.' });
          return;
        }
        if (outcome.status === 'wrong_length') {
          res.status(400).json({ error: 'Daily WordSeek uses 5-letter words.' });
          return;
        }
        if (outcome.status === 'invalid_word') {
          res.status(400).json({ error: `${outcome.guess.toUpperCase()} is not in the WordSeek dictionary.` });
          return;
        }
        if (outcome.status === 'duplicate') {
          res.status(400).json({ error: 'You already guessed that word.' });
          return;
        }
        res.json({
          game: toStudioGameState({
            id: outcome.dayNumber,
            mode: 'daily',
            wordLength: 5,
            maxGuesses: WORDSEEK_DAILY_MAX_GUESSES,
            guesses: outcome.guesses.map((g) => ({ guess: g })),
            solution: outcome.word,
            status: outcome.status,
            dayNumber: outcome.dayNumber,
            dateStr: outcome.dateStr,
            shareText: outcome.shareText,
          }),
        });
        return;
      }

      const outcome = await submitWordSeekGuess({
        chatId: STUDIO_WORDSEEK_CHAT_ID,
        topicId: 'studio',
        guess,
        userId: STUDIO_WORDSEEK_USER_ID,
        username: 'studio_player',
        fullName: playerName,
        isBotOrAnon: false,
      });
      if (outcome.status === 'no_game') {
        res.status(400).json({ error: 'Start a new WordSeek game first.' });
        return;
      }
      if (outcome.status === 'wrong_length') {
        const active = await wsGetGame(STUDIO_WORDSEEK_CHAT_ID, 'studio');
        res.status(400).json({ error: `Enter a ${active?.word_length ?? 5}-letter word.` });
        return;
      }
      if (outcome.status === 'invalid_word') {
        res.status(400).json({ error: `${outcome.guess.toUpperCase()} is not in the WordSeek dictionary.` });
        return;
      }
      if (outcome.status === 'duplicate') {
        res.status(400).json({ error: 'That word was already guessed.' });
        return;
      }
      res.json({
        game: toStudioGameState({
          id: Date.now(),
          mode: 'regular',
          wordLength: outcome.wordLength,
          maxGuesses: WORDSEEK_MAX_GUESSES,
          guesses: outcome.guesses.map((g) => ({ guess: g.guess, guessedByName: g.user_name })),
          solution: outcome.word,
          status: outcome.status === 'continue' ? 'active' : outcome.status,
          scoreAwarded: outcome.status === 'won' ? outcome.scoreAwarded : undefined,
        }),
      });
    } catch (error: unknown) {
      console.error('Failed to submit WordSeek guess:', error);
      res.status(500).json({ error: 'Database operation failed. Please try again later.' });
    }
  });

  const distDir = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const hasBuiltDist = fs.existsSync(distIndex);
  const isProdOrCloudRun =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.K_SERVICE);

  if (isProdOrCloudRun && hasBuiltDist) {
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      if (!fs.existsSync(distIndex)) {
        res.status(503).send('App is rebuilding, please refresh in a moment.');
        return;
      }
      res.sendFile(distIndex);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`CA Rose Bot running on http://localhost:${PORT}`);
    if (TELEGRAM_BOT_TOKEN.trim()) {
      void telegramBridge.start();
    }
  });

  attachLiveVoiceWebSocket(httpServer);
}

void startServer();
