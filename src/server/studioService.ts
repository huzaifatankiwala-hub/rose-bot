import type { Server as HttpServer } from 'node:http';
import { GoogleGenAI, LiveServerMessage, Modality, ThinkingLevel } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import {
  buildCurrentCaAmendmentContext,
  extractGroundingSources,
  isAmendmentSensitiveCaQuery,
  isSearchGroundingBypassableError,
  isSearchGroundingOnCooldown,
  markSearchGroundingCooldown,
  parseGeminiErrorDetails,
  sanitizeAudioMimeType,
  sanitizeStudioChatModel,
  withTimeout,
} from '../lib/botLogic.ts';
import type {
  GroundingSource,
  LiveVoiceName,
  SearchGroundingResponse,
  TranscribeResponse,
} from '../types.ts';

function getStudioGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '')
    .trim()
    .replace(/^['"`]+|['"`]+$/g, '');
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const VALID_LIVE_VOICES = new Set<LiveVoiceName>(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir']);
const SEARCH_PRIMARY_MODELS = ['gemini-4-hydrogen', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.7-flash'];
const CHAT_PRIMARY_MODELS = ['gemini-4-hydrogen', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const STATIC_SAFE_FLASH_FALLBACKS = ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-3.5-flash'];

const BLOCKED_OR_PAID_MODEL_PATTERNS = [
  'gemini-1.0',
  'gemini-1.5',
  'gemini-2.0',
  'gemini-2.5',
  'gemini-pro',
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-argon',
  'image',
  'nano-banana',
  'omni',
  'veo',
  'genie',
  'lyria',
  'tts',
  'transcribe',
  'live',
  'embedding',
  'decision',
  'gemma',
  'learnlm',
  'aqa',
  'robotics',
  'computer-use',
  'customtools',
  'deep-research',
  'dialog',
];

const studioModelCooldownUntil = new Map<string, number>();
let cachedStudioDiscoveredModels: { expiresAt: number; models: string[] } | null = null;
let lastHealthyStudioModel: { model: string; expiresAt: number } | null = null;

async function discoverStudioFreeModels(ai: GoogleGenAI, exclude: Set<string>): Promise<string[]> {
  const now = Date.now();
  if (cachedStudioDiscoveredModels && cachedStudioDiscoveredModels.expiresAt > now) {
    return cachedStudioDiscoveredModels.models.filter((m) => !exclude.has(m));
  }
  try {
    const pager = await withTimeout(ai.models.list({ config: { pageSize: 50 } }), 7000, 'List studio models');
    const found: string[] = [];
    for await (const m of pager) {
      const rawName = (m.name || '').replace(/^models\//, '').trim();
      if (!rawName) continue;
      const lower = rawName.toLowerCase();
      if (!lower.startsWith('gemini-')) continue;
      if (BLOCKED_OR_PAID_MODEL_PATTERNS.some((pat) => lower.includes(pat))) continue;
      if (m.supportedActions && !m.supportedActions.includes('generateContent')) continue;
      if (lower.includes('flash') || lower.includes('hydrogen') || lower.includes('lite')) {
        found.push(rawName);
      }
    }
    const merged = Array.from(new Set([...found, ...STATIC_SAFE_FLASH_FALLBACKS]));
    cachedStudioDiscoveredModels = { expiresAt: now + 600000, models: merged };
    return merged.filter((m) => !exclude.has(m));
  } catch {
    return STATIC_SAFE_FLASH_FALLBACKS.filter((m) => !exclude.has(m));
  }
}

export class StudioUpstreamError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
  }
}

function toStudioHttpStatus(code?: number, sawTransient = false): number {
  if (code === 400 || code === 403 || code === 429 || code === 503 || code === 504) {
    return code;
  }
  if (sawTransient) {
    return 503;
  }
  return 502;
}

function orderByCooldown(models: string[]): string[] {
  const now = Date.now();
  return [
    ...models.filter((m) => (studioModelCooldownUntil.get(m) ?? 0) <= now),
    ...models.filter((m) => (studioModelCooldownUntil.get(m) ?? 0) > now),
  ];
}

export async function runStudioChat(params: {
  message: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  model?: string;
  systemInstruction?: string;
  useSearch?: boolean;
}): Promise<{ text: string; model: string; sources: GroundingSource[] }> {
  const message = params.message.trim();
  if (!message) {
    throw new StudioUpstreamError('Please enter a message.', 400);
  }

  const ai = getStudioGeminiClient();
  const preferred = params.useSearch
    ? 'gemini-4-hydrogen'
    : sanitizeStudioChatModel(params.model);
  const now = Date.now();
  const healthy =
    !params.useSearch && lastHealthyStudioModel && lastHealthyStudioModel.expiresAt > now
      ? [lastHealthyStudioModel.model]
      : [];
  const primaryList = orderByCooldown(
    Array.from(
      new Set([
        preferred,
        ...healthy,
        ...(params.useSearch ? SEARCH_PRIMARY_MODELS : CHAT_PRIMARY_MODELS),
      ])
    )
  );

  const historyTurns = (params.history ?? [])
    .filter((h) => h && (h.role === 'user' || h.role === 'model') && typeof h.text === 'string' && h.text.trim())
    .slice(-24)
    .map((h) => ({
      role: h.role,
      parts: [{ text: h.text.trim() }],
    }));

  const contents = [
    ...historyTurns,
    { role: 'user' as const, parts: [{ text: message }] },
  ];

  const baseSystemInstruction =
    params.systemInstruction?.trim() ||
    'You are a helpful CA & Study AI Assistant. Give clear, structured, and accurate answers.';
  const isDictionaryPreset = /\bdictionary\b/i.test(baseSystemInstruction) && !isAmendmentSensitiveCaQuery(message);
  const systemInstruction = isDictionaryPreset
    ? baseSystemInstruction
    : `${baseSystemInstruction}\n\n${buildCurrentCaAmendmentContext()}`;
  const wantSearch =
    (Boolean(params.useSearch) || (!isDictionaryPreset && isAmendmentSensitiveCaQuery(message))) &&
    !isSearchGroundingOnCooldown();
  const useHighThinking = !isDictionaryPreset;

  const errState: {
    lastDetails: ReturnType<typeof parseGeminiErrorDetails> | null;
    sawTransient: boolean;
  } = { lastDetails: null, sawTransient: false };
  const trace: string[] = [];
  const tried = new Set<string>();

  const callStudioAttempt = async (model: string, thinking: ThinkingLevel | undefined, withSearch: boolean) => {
    return await withTimeout(
      ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          ...(model.startsWith('gemini-4-') && thinking
            ? { thinkingConfig: { thinkingLevel: thinking } }
            : {}),
          ...(withSearch ? { tools: [{ googleSearch: {} }] } : {}),
        },
      }),
      model.startsWith('gemini-4-') ? 22000 : 14000,
      `Chat (${model})`
    );
  };

  const tryModels = async (models: string[]) => {
    for (const model of models) {
      tried.add(model);
      const primaryThinking = model.startsWith('gemini-4-')
        ? useHighThinking
          ? ThinkingLevel.HIGH
          : ThinkingLevel.MEDIUM
        : undefined;
      const allowSearchNow = wantSearch && !isSearchGroundingOnCooldown();
      try {
        let response;
        try {
          response = await callStudioAttempt(model, primaryThinking, allowSearchNow);
        } catch (firstErr) {
          const firstDetails = parseGeminiErrorDetails(firstErr);
          const canDropSearch = allowSearchNow && isSearchGroundingBypassableError(firstDetails);
          const isThinkingConfigErr =
            firstDetails.code === 400 &&
            firstDetails.shouldFallbackModel &&
            primaryThinking === ThinkingLevel.HIGH;
          if (canDropSearch) {
            if (firstDetails.code === 429 || firstDetails.code === 400 || firstDetails.code === 403) {
              markSearchGroundingCooldown(300_000);
            }
            response = await callStudioAttempt(model, primaryThinking, false);
          } else if (isThinkingConfigErr) {
            response = await callStudioAttempt(
              model,
              model.startsWith('gemini-4-') ? ThinkingLevel.MEDIUM : undefined,
              false
            );
          } else {
            throw firstErr;
          }
        }
        const text = (response.text ?? '').trim();
        if (!text) {
          throw new Error('Model returned an empty response.');
        }
        studioModelCooldownUntil.delete(model);
        lastHealthyStudioModel = { model, expiresAt: Date.now() + 600000 };
        const sources = extractGroundingSources(response.candidates?.[0]?.groundingMetadata);
        return { text, model, sources };
      } catch (err) {
        const details = parseGeminiErrorDetails(err);
        errState.lastDetails = details;
        if (details.retryable) errState.sawTransient = true;
        if (details.code === 503 || details.code === 429 || details.traceLabel === 'timeout') {
          studioModelCooldownUntil.set(model, Date.now() + 180000);
        }
        trace.push(`${model}:${details.traceLabel}`);
        if (!details.shouldFallbackModel) {
          throw new StudioUpstreamError(
            details.friendlyMessage,
            toStudioHttpStatus(details.code, errState.sawTransient)
          );
        }
      }
    }
    return null;
  };

  const firstPass = await tryModels(primaryList);
  if (firstPass) return firstPass;

  const discovered = orderByCooldown(await discoverStudioFreeModels(ai, tried)).slice(0, 6);
  const secondPass = await tryModels(discovered);
  if (secondPass) return secondPass;

  const finalFriendly = errState.sawTransient
    ? 'Gemini AI servers are temporarily overloaded right now. Please resend your message in a moment.'
    : errState.lastDetails?.friendlyMessage || 'Gemini chat is temporarily unavailable.';
  throw new StudioUpstreamError(
    `${finalFriendly} [${trace.join(', ')}]`,
    toStudioHttpStatus(errState.lastDetails?.code, errState.sawTransient)
  );
}

export async function runSearchGrounding(params: {
  query: string;
  focus?: 'general' | 'ca_icai';
}): Promise<SearchGroundingResponse> {
  const query = params.query.trim();
  if (!query) {
    throw new StudioUpstreamError('Please enter a search query.', 400);
  }

  const ai = getStudioGeminiClient();
  const systemInstruction =
    params.focus === 'ca_icai'
      ? `You are a CA & Finance Research Assistant. Use Google Search results to give accurate, up-to-date facts citing official ICAI, CBDT, CBIC, MCA, SEBI, and Finance Act notifications, circulars, amendments, Assessment Years, dates, and limits clearly.\n\n${buildCurrentCaAmendmentContext()}`
      : 'Use Google Search results to provide an accurate, up-to-date, well-structured answer citing facts clearly.';

  const errState: {
    lastDetails: ReturnType<typeof parseGeminiErrorDetails> | null;
    sawTransient: boolean;
  } = { lastDetails: null, sawTransient: false };
  const trace: string[] = [];
  const tried = new Set<string>();

  const trySearchModels = async (models: string[]) => {
    for (const model of models) {
      tried.add(model);
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: query,
            config: {
              systemInstruction,
              tools: [{ googleSearch: {} }],
              ...(model.startsWith('gemini-4-')
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } }
                : {}),
            },
          }),
          24000,
          `Search (${model})`
        );
        const answer = (response.text ?? '').trim();
        const gm = response.candidates?.[0]?.groundingMetadata as
          | { groundingChunks?: unknown; webSearchQueries?: unknown }
          | undefined;
        const sources = extractGroundingSources(gm);
        const webSearchQueries = Array.isArray(gm?.webSearchQueries)
          ? gm.webSearchQueries.filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          : [];
        studioModelCooldownUntil.delete(model);
        return {
          answer: answer || 'No synthesized answer returned for this query.',
          sources,
          webSearchQueries,
          modelUsed: model,
        };
      } catch (err) {
        const details = parseGeminiErrorDetails(err);
        errState.lastDetails = details;
        if (details.retryable) errState.sawTransient = true;
        if (details.code === 503 || details.code === 429 || details.traceLabel === 'timeout') {
          studioModelCooldownUntil.set(model, Date.now() + 180000);
        }
        trace.push(`${model}:${details.traceLabel}`);
        if (!details.shouldFallbackModel) {
          throw new StudioUpstreamError(
            details.friendlyMessage,
            toStudioHttpStatus(details.code, errState.sawTransient)
          );
        }
      }
    }
    return null;
  };

  const firstPass = await trySearchModels(orderByCooldown(SEARCH_PRIMARY_MODELS));
  if (firstPass) return firstPass;

  const discovered = orderByCooldown(await discoverStudioFreeModels(ai, tried)).slice(0, 6);
  const secondPass = await trySearchModels(discovered);
  if (secondPass) return secondPass;

  const finalFriendly = errState.sawTransient
    ? 'Google Search Grounding is experiencing temporary high demand. Please try again in a moment.'
    : errState.lastDetails?.friendlyMessage || 'Search Grounding is temporarily unavailable.';
  throw new StudioUpstreamError(
    `${finalFriendly} [${trace.join(', ')}]`,
    toStudioHttpStatus(errState.lastDetails?.code, errState.sawTransient)
  );
}

export async function transcribeAudioBuffer(params: {
  audioBase64: string;
  mimeType?: string;
  mode?: 'verbatim' | 'notes';
}): Promise<TranscribeResponse> {
  const cleanData = params.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanData) {
    throw new StudioUpstreamError('Audio data is empty.', 400);
  }
  const mimeType = sanitizeAudioMimeType(params.mimeType);
  const ai = getStudioGeminiClient();
  const promptText =
    params.mode === 'notes'
      ? 'Transcribe this audio accurately and also organize key points as concise bulleted study notes.'
      : 'Transcribe this audio verbatim with accurate punctuation and speaker clarity.';

  try {
    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanData,
              },
            },
            { text: promptText },
          ],
        },
      }),
      30000,
      'Audio Transcription (gemini-3.5-transcribe)'
    );
    const transcript = (response.text ?? '').trim();
    return {
      transcript: transcript || '(No speech detected in this audio.)',
      modelUsed: 'gemini-3.5-transcribe',
    };
  } catch (err) {
    const details = parseGeminiErrorDetails(err);
    throw new StudioUpstreamError(details.friendlyMessage, toStudioHttpStatus(details.code));
  }
}

export function attachLiveVoiceWebSocket(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = req.url || '/';
    if (!reqUrl.startsWith('/api/live')) {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      const url = new URL(req.url || '/api/live', 'http://localhost');
      const rawVoice = (url.searchParams.get('voice') || 'Zephyr') as LiveVoiceName;
      const voiceName: LiveVoiceName = VALID_LIVE_VOICES.has(rawVoice) ? rawVoice : 'Zephyr';
      const systemInstruction =
        url.searchParams.get('systemInstruction')?.trim() ||
        'You are a natural, friendly, concise real-time voice assistant and CA study mentor. Respond conversationally without long monologues unless asked.';

      const ai = getStudioGeminiClient();
      session = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            sendJson({ type: 'ready', model: 'gemini-3.8-live', voice: voiceName });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendJson({ type: 'input_transcript', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              sendJson({ type: 'output_transcript', text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendJson({ type: 'audio', audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              sendJson({ type: 'interrupted' });
            }
            if (content?.turnComplete) {
              sendJson({ type: 'turn_complete' });
            }
          },
          onerror: (errEvent) => {
            const msg =
              errEvent && typeof errEvent === 'object' && 'message' in errEvent
                ? String((errEvent as { message?: unknown }).message || 'Live session error')
                : 'Live session encountered an error.';
            sendJson({ type: 'error', error: msg });
          },
          onclose: () => {
            sendJson({ type: 'closed' });
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.close();
            }
          },
        },
      });
    } catch (err) {
      const details = parseGeminiErrorDetails(err);
      sendJson({ type: 'error', error: details.friendlyMessage });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
        };
        if (msg.audio && typeof msg.audio === 'string') {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text && typeof msg.text === 'string' && msg.text.trim()) {
          session.sendRealtimeInput({ text: msg.text.trim() });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    const cleanup = () => {
      closed = true;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore close errors
        }
        session = null;
      }
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });
}
