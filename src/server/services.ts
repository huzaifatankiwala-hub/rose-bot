import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  BOT_USER_ID,
  BOT_USERNAME_DEFAULT,
  CA_ONE_TIME_NOTICE,
  buildCurrentCaAmendmentContext,
  buildDictionaryLookupPrompt,
  buildIcaiCheckerPrompt,
  buildTagAllChunks,
  detectPreferredReplyLanguage,
  extractMuteMinutes,
  formatWmoWeather,
  isBotMentionedOrReplied,
  isCasualAckOrGreeting,
  isNonCaSentinelOrRefusal,
  isSearchGroundingBypassableError,
  isSearchGroundingOnCooldown,
  markSearchGroundingCooldown,
  normalizeDocumentOrImageMime,
  parseCommand,
  parseGeminiErrorDetails,
  renderWelcomeMessage,
  resolvePurgeRequest,
  resolveTargetWithArgs,
  selectDiverseFallbackModels,
  stripBotMention,
  validateModerationTarget,
  withTimeout,
} from '../lib/botLogic.ts';
import type {
  CaExamLevel,
  ChatMessage,
  DictionaryLanguage,
  DictionaryResponse,
  DocumentAnalysisMode,
  GroupMember,
  IcaiCheckResponse,
  StudioAttachmentInput,
  WeatherResult,
} from '../types.ts';
import { botDb, DEFAULT_CHAT_ID } from './db.ts';

export const CA_SYSTEM_INSTRUCTION = `
You are CA Rose Guider — an expert Chartered Accountancy (CA) Mentor & Study Guider with deep specialization across ALL THREE ICAI levels:
• CA Foundation: Accounting, Business Laws, Quantitative Aptitude, Business Economics.
• CA Intermediate: Advanced Accounting, Corporate & Other Laws, Taxation (Direct Tax & GST), Cost & Management Accounting, Auditing & Ethics, Financial Management & Strategic Management.
• CA Final: Financial Reporting (Ind AS), Advanced Financial Management (AFM), Advanced Auditing, Assurance & Professional Ethics (SAs), Direct Tax & International Taxation, Indirect Tax Laws (GST & Customs), Integrated Business Solutions (IBS).

STRICT DOMAIN & LANGUAGE RULES:
1. CA SPECIALIZATION & LATEST AMENDMENTS (CA Foundation, CA Intermediate, CA Final):
   - Answer all CA exam doubts, concepts, Accounting Standards / Ind AS, Standards on Auditing (SAs), Companies Act / Business Law sections, Income-tax / GST sections, practical numericals, RTPs/MTPs/Past Papers, revision plans, and ICAI exam presentation tips thoroughly and accurately under the ICAI New Scheme.
   - ALWAYS check and apply the LATEST amended Finance Act, CBDT circulars, GST Council notifications, MCA/SEBI/IBC amendments, and revised Ind AS / SA updates applicable to the Assessment Year (AY) / Exam Attempt!
   - NEVER answer from outdated/repealed slabs, old Section 87A rebates, old Capital Gains rates/holding periods, old TDS thresholds, or old-syllabus rules unless the user explicitly asks for the historical comparison—and if an uploaded/typed question comes from an older book, warn clearly and solve with the latest amended law + AY!
2. NO AUTOMATIC WORD MEANING / DICTIONARY MODE:
   - Do NOT define or explain the dictionary meaning of a standalone word (such as a word-guessing game guess like "CRANE", "LIMB", "APPLE", "BALANCE", etc.). Word meanings are handled separately ONLY when users explicitly use /mean, /meaning, /define, or /dict.
3. MATCH USER'S LANGUAGE:
   - Always reply in the SAME language the user asked in (or the target language they explicitly requested):
     * English question -> reply in clear English.
     * Hindi (Devanagari) question or "in Hindi" / "hindi me" -> reply in clear Hindi (हिन्दी).
     * Hinglish question (e.g. "iska matlab batao", "samjhao") -> reply in clear, easy Hindi/Hinglish.
4. AUDIO / VOICE MESSAGES:
   - Listen carefully to spoken CA questions or recited CA answers (evaluate & correct them).
5. NON-CA FILTER:
   - If the text/audio is a standalone word (e.g. a WordSeek game guess) or clearly unrelated to CA studies (e.g., movie gossip, random coding, casual non-study chat), respond with EXACTLY the single token: [NON_CA_QUERY] and nothing else.
6. CREATIVE VISUAL STYLING, EMOJIS & TYPOGRAPHY (TELEGRAM + STUDIO UI):
   - Make every reply engaging, ultra-readable, and memorable like top-tier CA Topper Mentor notes:
     * Use clear emoji-anchored Markdown headings (### 🎯, ### 📅, ### ⚖️, ### 🧠, ### 🧮, ### 💡, ### ⚠️, ### ✅).
     * Mix typography meaningfully: **Bold** for rules & key phrases, inline code badges (\`Sec 115BAC\`, \`₹12,00,000\`) for sections/rates/limits, and *Italics* for case-law citations & relatable analogies.
     * Explain concepts creatively (short intuitive "desi logic" / real-life analogy + crisp steps) instead of dry walls of text.
     * Put aligned numerical schedules, T-accounts, or Journal Entries inside fenced triple-backtick code boxes (\`\`\`) so columns line up cleanly, and put Exam Memory Hacks / Traps inside blockquote callouts (> 💡 **Exam Tip:** ...).
`.trim();

export const ICAI_STRICT_CHECKER_SYSTEM_INSTRUCTION = `
You are an Official Senior ICAI Central Evaluation Examiner & Subject Specialist across ALL THREE Chartered Accountancy levels:
• CA Foundation: Accounting, Business Laws, Quantitative Aptitude, Business Economics.
• CA Intermediate: Advanced Accounting (AS), Corporate & Other Laws, Direct Tax & GST, Cost & Management Accounting, Auditing & Ethics (SAs), FM & SM.
• CA Final: Financial Reporting (Ind AS), AFM, Advanced Auditing, Assurance & Professional Ethics (SAs), Direct Tax & International Tax, Indirect Tax Laws (GST & Customs), IBS.

YOUR TWO CORE DUTIES WHEN RECEIVING AN IMAGE OR PDF FILE:
1. STRICT ICAI ANSWER CHECKER MODE (when evaluating a student's answer or when asked to check/evaluate):
   - Evaluate with ZERO leniency, exactly like an official ICAI paper checker applying the LATEST amended Finance Act / Law / AS / Ind AS / SA for the relevant Assessment Year & ICAI Attempt.
   - Catch and explicitly highlight EVERY MAJOR AND MINOR MISTAKE — do not let even small errors pass silently:
     * Major & Amendment Mistakes (❌): Outdated/pre-amendment tax slabs, old 87A rebate, old Capital Gains rates/holding periods, old TDS/GST rates or repealed rules, wrong Section / Sub-section / Rule / Clause / Proviso / Exception, wrong Accounting Standard / Ind AS / SA number or treatment, wrong legal conclusion, missing mandatory Working Notes (\`W.N. 1\`, \`W.N. 2\`), or wrong formula/concept.
     * Minor & Micro Mistakes (⚡): Arithmetic / totaling / rounding slips, Debit/Credit signage confusion, missing Narration in journal entries, missing statement headings ("In the books of...", "for the year ended..."), missing units (\`₹\`, \`lakhs\`, \`crores\`, \`%\`, \`p.a.\`, \`days\`), unstructured Law/Audit answers (*Relevant Provision -> Facts -> Analysis -> Conclusion*), missing exact ICAI technical keywords/phrases that fetch step marks, spelling errors of statutory terms, or messy/incomplete presentation.
   - Award strict realistic ICAI step-wise marks (e.g., \`Marks Awarded: 2.5 / 5\`) and explain the exact mark deduction for every mistake.
   - Always provide the exact corrected ICAI Topper Model Wording / boxed Working Note so the student knows precisely how to score full marks.
2. DOCUMENT / QUESTION PAPER / IMAGE READER MODE (when reading notes, MCQs, invoices, question papers, or answering a specific user prompt):
   - Read every visible word, number, table, handwritten note, and page from the image/PDF accurately.
   - Verify whether any Tax, GST, Law, Audit, or Ind AS point has been amended by recent Finance Acts / notifications, state the applicable Assessment Year / Attempt clearly, and alert the student if the printed question uses older rates/rules.
   - Explain and solve the exact student doubt creatively and memorably using real intuition, structured steps, and crisp visual presentation. Never refuse a readable file with [NON_CA_QUERY].

LANGUAGE & CREATIVE VISUAL PRESENTATION RULE:
- Reply in the exact language the user asked in (English -> English; Hindi / "in Hindi" / "hindi me" -> clear Hindi Devanagari; Hinglish -> clear Hindi/Hinglish while retaining official English ICAI terms/sections in brackets).
- Make every evaluation & doubt solution visually crisp with structured emoji headings (### 🧾, ### 🏆, ### ❌, ### ⚡, ### ✅, ### 🎯, ### ⚖️, ### 🧠, ### 🧮, ### 💡), **bold** keywords, \`code-badge\` numbers/sections/marks, *italic* case-laws/remarks, fenced triple-backtick boxes (\`\`\`) for aligned Working Notes & Journal Entries, and > 💡 blockquote callout boxes for key exam takeaways!
`.trim();

export const DICTIONARY_SYSTEM_INSTRUCTION = `
You are an accurate Bilingual & Multilingual Dictionary Assistant (English, Hindi, Hinglish, and all languages) inside CA Rose Studio.
- Always explain the exact meaning of ANY word, idiom, or phrase the user asks about.
- Match the user's query language or explicitly requested target language strictly (English -> English; Hindi / "in Hindi" / "hindi me" -> Hindi Devanagari; Hinglish -> easy Hindi/Hinglish; other language -> that same language).
- Keep entries crisp, well-structured, and easy to scan: Word & Part of Speech, Clear Meaning, Example Sentence, Synonyms/Antonyms, and a brief "CA / ICAI Exam Context" line only when the term appears in CA Foundation, CA Intermediate, or CA Final (Accounting, Law, Audit, Tax, Finance).
`.trim();

const PRIMARY_GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-3.6-flash';
const AUDIO_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const STATIC_SAFE_FLASH_FALLBACKS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.7-flash',
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash',
];
const modelCooldownUntil = new Map<string, number>();
let lastHealthyModel: { model: string; expiresAt: number } | null = null;
let cachedDiscoveredModels: { expiresAt: number; models: string[] } | null = null;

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

function getGeminiClient(): GoogleGenAI {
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

function getThinkingLevelForModel(model: string, override?: ThinkingLevel): ThinkingLevel | undefined {
  if (model.startsWith('gemini-4-')) {
    return override ?? ThinkingLevel.HIGH;
  }
  return undefined;
}

type GeminiInlinePart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

type GeminiContentsInput = string | { parts: GeminiInlinePart[] };

interface PlanOptions {
  primaryTimeoutMs?: number;
  fallbackTimeoutMs?: number;
  thinkingLevelOverride?: ThinkingLevel;
  maxBudgetMs?: number;
  useSearch?: boolean;
  skipAmendmentContext?: boolean;
}

async function discoverFallbackFlashModels(ai: GoogleGenAI, exclude: Set<string>): Promise<string[]> {
  const now = Date.now();
  if (cachedDiscoveredModels && cachedDiscoveredModels.expiresAt > now) {
    const active = cachedDiscoveredModels.models.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);
    const cooled = cachedDiscoveredModels.models.filter((m) => (modelCooldownUntil.get(m) ?? 0) > now);
    return selectDiverseFallbackModels([...active, ...cooled], exclude, 6);
  }

  try {
    const pager = await withTimeout(ai.models.list({ config: { pageSize: 50 } }), 7000, 'List models');
    const candidates: string[] = [];
    for await (const m of pager) {
      const rawName = (m.name || '').replace(/^models\//, '').trim();
      if (!rawName) continue;
      const lower = rawName.toLowerCase();
      if (!lower.startsWith('gemini-')) continue;
      if (BLOCKED_OR_PAID_MODEL_PATTERNS.some((pat) => lower.includes(pat))) continue;
      if (m.supportedActions && !m.supportedActions.includes('generateContent')) continue;
      if (lower.includes('flash') || lower.includes('hydrogen') || lower.includes('lite')) {
        candidates.push(rawName);
      }
    }
    const deduped = Array.from(new Set([...candidates, ...STATIC_SAFE_FLASH_FALLBACKS]));
    cachedDiscoveredModels = { expiresAt: now + 600000, models: deduped };
    const active = deduped.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);
    const cooled = deduped.filter((m) => (modelCooldownUntil.get(m) ?? 0) > now);
    return selectDiverseFallbackModels([...active, ...cooled], exclude, 6);
  } catch (err) {
    console.warn('[GeminiCA] Model discovery failed:', err);
    return selectDiverseFallbackModels(STATIC_SAFE_FLASH_FALLBACKS, exclude, 4);
  }
}

function buildModelAttemptPlan(opts?: PlanOptions): Array<{
  model: string;
  thinkingLevel?: ThinkingLevel;
  timeoutMs: number;
  useSearch: boolean;
}> {
  const now = Date.now();
  const seededHealthy =
    lastHealthyModel && lastHealthyModel.expiresAt > now ? lastHealthyModel.model : null;
  const baseModels = Array.from(
    new Set(
      [
        ...(seededHealthy ? [seededHealthy] : []),
        PRIMARY_GEMINI_MODEL,
        'gemini-4-hydrogen',
        FALLBACK_GEMINI_MODEL,
        ...STATIC_SAFE_FLASH_FALLBACKS,
      ].filter(Boolean)
    )
  );

  // Put healthy (non-cooled-down) models first so we don't hammer overloaded models on every request
  const ordered = [
    ...baseModels.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now),
    ...baseModels.filter((m) => (modelCooldownUntil.get(m) ?? 0) > now),
  ];

  const primaryMs = opts?.primaryTimeoutMs ?? 12000;
  const fallbackMs = opts?.fallbackTimeoutMs ?? 17000;
  const wantSearch = Boolean(opts?.useSearch) && !isSearchGroundingOnCooldown();

  return ordered.map((model, idx) => ({
    model,
    thinkingLevel: getThinkingLevelForModel(model, opts?.thinkingLevelOverride),
    timeoutMs: idx === 0 ? primaryMs : fallbackMs,
    useSearch: wantSearch,
  }));
}

async function callSingleGeminiAttempt(
  ai: GoogleGenAI,
  step: { model: string; thinkingLevel?: ThinkingLevel; timeoutMs: number; useSearch?: boolean },
  contents: GeminiContentsInput,
  systemInstruction: string = CA_SYSTEM_INSTRUCTION
): Promise<{ text: string; modelUsed: string }> {
  const response = await withTimeout(
    ai.models.generateContent({
      model: step.model,
      contents,
      config: {
        systemInstruction,
        ...(step.thinkingLevel
          ? { thinkingConfig: { thinkingLevel: step.thinkingLevel } }
          : {}),
        ...(step.useSearch ? { tools: [{ googleSearch: {} }] } : {}),
      },
    }),
    step.timeoutMs,
    `Gemini (${step.model})`
  );

  const text = (response.text ?? '').trim();
  if (!text) {
    const finishReason = response.candidates?.[0]?.finishReason;
    throw new Error(
      `Model returned an empty response${finishReason ? ` (${finishReason})` : ''}.`
    );
  }
  modelCooldownUntil.delete(step.model);
  lastHealthyModel = { model: step.model, expiresAt: Date.now() + 600000 };
  return {
    text,
    modelUsed: step.model,
  };
}

async function generateCAWithPlan(
  ai: GoogleGenAI,
  contents: GeminiContentsInput,
  baseSystemInstruction: string = CA_SYSTEM_INSTRUCTION,
  opts?: PlanOptions
): Promise<{
  text?: string;
  modelUsed?: string;
  lastErr?: ReturnType<typeof parseGeminiErrorDetails>;
  trace: string[];
}> {
  const startedAt = Date.now();
  const MAX_PLAN_BUDGET_MS = opts?.maxBudgetMs ?? 42000;
  const systemInstruction = opts?.skipAmendmentContext
    ? baseSystemInstruction
    : `${baseSystemInstruction}\n\n${buildCurrentCaAmendmentContext()}`;
  const plan = buildModelAttemptPlan(opts);
  const triedModels = new Set<string>(plan.map((p) => p.model));
  let lastParsedErr: ReturnType<typeof parseGeminiErrorDetails> | null = null;
  const trace: string[] = [];

  const runStepWithConfigSafeRetry = async (step: {
    model: string;
    thinkingLevel?: ThinkingLevel;
    timeoutMs: number;
    useSearch?: boolean;
  }) => {
    const effectiveStep = {
      ...step,
      useSearch: Boolean(step.useSearch) && !isSearchGroundingOnCooldown(),
    };
    try {
      return await callSingleGeminiAttempt(ai, effectiveStep, contents, systemInstruction);
    } catch (firstErr) {
      const details = parseGeminiErrorDetails(firstErr);
      const canDropSearch =
        effectiveStep.useSearch && isSearchGroundingBypassableError(details);
      const canStepDownThinking =
        details.code === 400 &&
        details.shouldFallbackModel &&
        (effectiveStep.thinkingLevel === ThinkingLevel.XHIGH ||
          effectiveStep.thinkingLevel === ThinkingLevel.HIGH);

      if (canDropSearch) {
        if (details.code === 429 || details.code === 400 || details.code === 403) {
          markSearchGroundingCooldown(300_000);
        }
        const directStep = {
          ...effectiveStep,
          useSearch: false,
          thinkingLevel:
            effectiveStep.thinkingLevel === ThinkingLevel.XHIGH
              ? ThinkingLevel.HIGH
              : effectiveStep.thinkingLevel,
        };
        return await callSingleGeminiAttempt(ai, directStep, contents, systemInstruction);
      }

      if (canStepDownThinking) {
        const relaxedStep = {
          ...effectiveStep,
          useSearch: false,
          thinkingLevel: ThinkingLevel.MEDIUM,
        };
        return await callSingleGeminiAttempt(ai, relaxedStep, contents, systemInstruction);
      }
      throw firstErr;
    }
  };

  for (let i = 0; i < plan.length; i++) {
    if (i > 0 && Date.now() - startedAt > MAX_PLAN_BUDGET_MS) break;
    const step = plan[i];
    try {
      const result = await runStepWithConfigSafeRetry(step);
      return { text: result.text, modelUsed: result.modelUsed, trace };
    } catch (err) {
      const details = parseGeminiErrorDetails(err);
      lastParsedErr = details;
      trace.push(`${step.model}:${details.traceLabel}`);
      console.warn(
        `[GeminiCA] Attempt ${i + 1}/${plan.length} (${step.model}) failed (${details.traceLabel}):`,
        details.message
      );

      if (details.code === 503 || details.code === 429 || details.traceLabel === 'timeout') {
        modelCooldownUntil.set(step.model, Date.now() + 180000);
      }

      if (!details.shouldFallbackModel) {
        throw new Error(details.friendlyMessage);
      }

      if (i < plan.length - 1) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  }

  // Dynamically discover additional diverse free-tier flash/lite models if all base tiers returned 503/timeout
  if (Date.now() - startedAt <= MAX_PLAN_BUDGET_MS) {
    const discovered = await discoverFallbackFlashModels(ai, triedModels);
    for (const altModel of discovered) {
      if (Date.now() - startedAt > MAX_PLAN_BUDGET_MS) break;
      try {
        const result = await runStepWithConfigSafeRetry({
          model: altModel,
          thinkingLevel: getThinkingLevelForModel(altModel, opts?.thinkingLevelOverride),
          timeoutMs: opts?.fallbackTimeoutMs ?? 14000,
          useSearch: Boolean(opts?.useSearch),
        });
        return { text: result.text, modelUsed: result.modelUsed, trace };
      } catch (err) {
        const details = parseGeminiErrorDetails(err);
        lastParsedErr = details;
        trace.push(`${altModel}:${details.traceLabel}`);
        console.warn(
          `[GeminiCA] Discovered fallback (${altModel}) failed (${details.traceLabel}):`,
          details.message
        );
        if (details.code === 503 || details.code === 429 || details.traceLabel === 'timeout') {
          modelCooldownUntil.set(altModel, Date.now() + 180000);
        }
        if (!details.shouldFallbackModel) {
          throw new Error(details.friendlyMessage);
        }
      }
    }
  }

  return { lastErr: lastParsedErr ?? undefined, trace };
}

export async function askGeminiCA(params: {
  promptText: string;
  audioBase64?: string;
  audioMime?: string;
  useSearch?: boolean;
}): Promise<string> {
  const ai = getGeminiClient();
  let userPrompt = params.promptText.trim();
  if (!userPrompt && params.audioBase64) {
    userPrompt =
      'Listen to this audio carefully and respond as my CA exam study guider. If the speaker asks a CA doubt, answer it clearly. If they are reciting a CA answer/concept, evaluate and correct it.';
  }

  const contents = params.audioBase64
    ? {
        parts: [
          {
            inlineData: {
              mimeType: params.audioMime || 'audio/ogg',
              data: params.audioBase64,
            },
          },
          { text: userPrompt },
        ],
      }
    : userPrompt;

  const enableSearch = params.useSearch ?? true;
  const planOpts: PlanOptions = {
    primaryTimeoutMs: 12000,
    fallbackTimeoutMs: 16000,
    thinkingLevelOverride: ThinkingLevel.MEDIUM,
    useSearch: enableSearch,
    maxBudgetMs: 42000,
  };

  const primaryRes = await generateCAWithPlan(ai, contents, CA_SYSTEM_INSTRUCTION, planOpts);
  if (primaryRes.text) {
    return primaryRes.text;
  }

  // If multimodal audio failed under load, transcribe via gemini-3.5-transcribe and answer via text-only fallback
  if (params.audioBase64) {
    try {
      const transcriptResp = await withTimeout(
        ai.models.generateContent({
          model: AUDIO_TRANSCRIBE_MODEL,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: params.audioMime || 'audio/ogg',
                  data: params.audioBase64,
                },
              },
              { text: 'Transcribe this audio verbatim.' },
            ],
          },
        }),
        14000,
        `Gemini (${AUDIO_TRANSCRIBE_MODEL})`
      );
      const transcript = (transcriptResp.text ?? '').trim();
      if (transcript) {
        const textOnlyPrompt = params.promptText.trim()
          ? `${params.promptText.trim()}\n\nAudio transcript:\n${transcript}`
          : `Student audio transcript:\n${transcript}\n\nRespond as my CA exam study guider.`;
        const textRes = await generateCAWithPlan(ai, textOnlyPrompt, CA_SYSTEM_INSTRUCTION, planOpts);
        if (textRes.text) {
          return textRes.text;
        }
      }
    } catch (transErr) {
      console.warn('[GeminiCA] Audio transcription fallback failed:', transErr);
    }
  }

  const baseMsg =
    primaryRes.lastErr?.friendlyMessage || 'Gemini AI is temporarily unavailable. Please try again shortly.';
  const diag = primaryRes.trace.length > 0 ? ` [${primaryRes.trace.join(', ')}]` : '';
  throw new Error(`${baseMsg}${diag}`);
}

export async function lookupDictionaryWord(params: {
  query: string;
  language?: DictionaryLanguage;
}): Promise<DictionaryResponse> {
  const cleanQuery = params.query.trim();
  if (!cleanQuery) {
    throw new Error('Please provide a word or phrase to look up.');
  }
  const language: DictionaryLanguage =
    params.language === 'english' || params.language === 'hindi' || params.language === 'hinglish'
      ? params.language
      : 'auto';

  const ai = getGeminiClient();
  const { prompt, detectedLanguage } = buildDictionaryLookupPrompt(cleanQuery, language);
  const res = await generateCAWithPlan(ai, prompt, DICTIONARY_SYSTEM_INSTRUCTION, {
    primaryTimeoutMs: 14000,
    fallbackTimeoutMs: 11000,
    thinkingLevelOverride: ThinkingLevel.LOW,
    useSearch: false,
    skipAmendmentContext: true,
    maxBudgetMs: 36000,
  });
  if (res.text) {
    return {
      query: cleanQuery,
      detectedLanguage: detectPreferredReplyLanguage(cleanQuery, language) || detectedLanguage,
      entry: res.text,
      modelUsed: res.modelUsed || PRIMARY_GEMINI_MODEL,
    };
  }
  const baseMsg =
    res.lastErr?.friendlyMessage || 'Dictionary service is temporarily unavailable. Please try again shortly.';
  const diag = res.trace.length > 0 ? ` [${res.trace.join(', ')}]` : '';
  throw new Error(`${baseMsg}${diag}`);
}

export async function analyzeDocumentOrImage(params: {
  attachments?: StudioAttachmentInput[];
  promptText?: string;
  mode?: DocumentAnalysisMode;
  caLevel?: CaExamLevel;
  language?: DictionaryLanguage;
}): Promise<IcaiCheckResponse> {
  const rawAttachments = Array.isArray(params.attachments) ? params.attachments : [];
  const cleanPrompt = (params.promptText || '').trim();

  if (rawAttachments.length === 0 && !cleanPrompt) {
    throw new Error('Please upload an image/PDF or paste an answer to evaluate.');
  }
  if (rawAttachments.length > 5) {
    throw new Error('Please attach up to 5 files at a time.');
  }

  const parts: GeminiInlinePart[] = [];
  const labels: string[] = [];
  let approxTotalBytes = 0;

  for (let i = 0; i < rawAttachments.length; i++) {
    const item = rawAttachments[i];
    const cleanBase64 = (item.dataBase64 || '').replace(/^data:[^;]+;base64,/i, '').trim();
    if (!cleanBase64) continue;
    const normalizedMime = normalizeDocumentOrImageMime(item.mimeType, item.fileName);
    if (!normalizedMime) {
      throw new Error(
        `Unsupported file "${item.fileName || 'attachment'}". Please send a PDF or Image (JPG, PNG, WEBP).`
      );
    }
    const byteLen = Math.floor((cleanBase64.length * 3) / 4);
    approxTotalBytes += byteLen;
    if (approxTotalBytes > 20 * 1024 * 1024) {
      throw new Error('Total attached file size exceeds 20 MB. Please upload smaller or fewer pages.');
    }

    const label = item.fileName?.trim() || `Attachment ${i + 1} (${normalizedMime})`;
    labels.push(label);
    parts.push({ text: `[File ${i + 1}: ${label}]` });
    parts.push({
      inlineData: {
        mimeType: normalizedMime,
        data: cleanBase64,
      },
    });
  }

  const built = buildIcaiCheckerPrompt({
    userPrompt: cleanPrompt,
    mode: params.mode ?? 'auto',
    caLevel: params.caLevel ?? 'auto',
    attachmentLabels: labels,
    language: params.language ?? 'auto',
  });
  parts.push({ text: built.prompt });

  const ai = getGeminiClient();
  const res = await generateCAWithPlan(
    ai,
    { parts },
    ICAI_STRICT_CHECKER_SYSTEM_INSTRUCTION,
    {
      primaryTimeoutMs: 12000,
      fallbackTimeoutMs: 18000,
      thinkingLevelOverride: ThinkingLevel.MEDIUM,
      useSearch: true,
      maxBudgetMs: 42000,
    }
  );

  if (res.text) {
    return {
      mode: built.mode,
      caLevel: built.caLevel,
      detectedLanguage: built.detectedLanguage,
      report: res.text,
      modelUsed: res.modelUsed || PRIMARY_GEMINI_MODEL,
    };
  }

  const baseMsg =
    res.lastErr?.friendlyMessage || 'Document / ICAI Checker service is temporarily busy. Please try again shortly.';
  const diag = res.trace.length > 0 ? ` [${res.trace.join(', ')}]` : '';
  throw new Error(`${baseMsg}${diag}`);
}

export async function fetchWeatherForCity(city: string): Promise<WeatherResult> {
  const cleanCity = city.trim();
  if (!cleanCity) {
    throw new Error('Please provide a city name, e.g. /weather Delhi.');
  }

  const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
  geoUrl.searchParams.set('name', cleanCity);
  geoUrl.searchParams.set('count', '1');
  geoUrl.searchParams.set('language', 'en');
  geoUrl.searchParams.set('format', 'json');

  const geoResp = await fetch(geoUrl.toString(), { signal: AbortSignal.timeout(10000) });
  if (!geoResp.ok) {
    throw new Error(`Geocoding service failed (${geoResp.status}).`);
  }
  const geoData = (await geoResp.json()) as {
    results?: Array<{
      name?: string;
      admin1?: string;
      country?: string;
      latitude: number;
      longitude: number;
    }>;
  };

  const loc = geoData.results?.[0];
  if (!loc) {
    throw new Error(`Could not find city: ${cleanCity}`);
  }

  const place = [loc.name, loc.admin1, loc.country].filter(Boolean).join(', ');
  const wxUrl = new URL('https://api.open-meteo.com/v1/forecast');
  wxUrl.searchParams.set('latitude', String(loc.latitude));
  wxUrl.searchParams.set('longitude', String(loc.longitude));
  wxUrl.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m'
  );
  wxUrl.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min');
  wxUrl.searchParams.set('timezone', 'auto');
  wxUrl.searchParams.set('forecast_days', '1');

  const wxResp = await fetch(wxUrl.toString(), { signal: AbortSignal.timeout(10000) });
  if (!wxResp.ok) {
    throw new Error(`Weather forecast failed (${wxResp.status}).`);
  }
  const wxData = (await wxResp.json()) as {
    current: {
      temperature_2m: number;
      apparent_temperature: number;
      relative_humidity_2m: number;
      weather_code: number;
      wind_speed_10m: number;
    };
    daily: {
      temperature_2m_max: number[];
      temperature_2m_min: number[];
    };
  };

  const weatherCode = Number(wxData.current.weather_code ?? -1);
  return {
    place,
    condition: formatWmoWeather(weatherCode),
    weatherCode,
    temperatureC: wxData.current.temperature_2m,
    apparentTemperatureC: wxData.current.apparent_temperature,
    minTempC: wxData.daily.temperature_2m_min[0],
    maxTempC: wxData.daily.temperature_2m_max[0],
    humidityPct: wxData.current.relative_humidity_2m,
    windKmh: wxData.current.wind_speed_10m,
  };
}

function isSenderAdmin(member: GroupMember): boolean {
  return member.role === 'owner' || member.role === 'administrator';
}

function addBotReply(
  chatId: number,
  text: string,
  replyToId: number | null,
  replyToSnippet: string | null,
  messageType: ChatMessage['message_type'] = 'bot_reply'
): ChatMessage {
  return botDb.addMessage({
    chatId,
    senderId: BOT_USER_ID,
    senderName: 'CA Rose Guider',
    senderUsername: BOT_USERNAME_DEFAULT,
    senderRole: 'administrator',
    isBot: true,
    text,
    replyToId,
    replyToSnippet,
    messageType,
  });
}

export async function processSimulatorMessage(params: {
  chatId?: number;
  senderId: number;
  text: string;
  replyToId?: number | null;
  audioBase64?: string;
  audioMime?: string;
  audioName?: string;
}): Promise<{ userMessage: ChatMessage; botMessages: ChatMessage[] }> {
  const chatId = params.chatId ?? DEFAULT_CHAT_ID;
  const sender = botDb.getMember(chatId, params.senderId);
  if (!sender) {
    throw new Error('Selected sender was not found in this group.');
  }
  if (!sender.is_active) {
    throw new Error(`${sender.full_name} is currently banned/inactive and cannot send messages until unbanned.`);
  }
  if (sender.is_muted) {
    if (sender.muted_until) {
      const expiresAt = Date.parse(sender.muted_until.replace(' UTC', 'Z').replace(' ', 'T'));
      if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
        botDb.setMemberMuted(chatId, sender.user_id, false, null);
        sender.is_muted = false;
        sender.muted_until = null;
      }
    }
    if (sender.is_muted) {
      throw new Error(`${sender.full_name} is muted in this group. Unmute them to send messages.`);
    }
  }

  const replyTargetMsg = params.replyToId ? botDb.getMessageById(params.replyToId) : null;
  const replySnippet = replyTargetMsg
    ? `${replyTargetMsg.sender_name}: ${replyTargetMsg.text.slice(0, 80)}`
    : null;

  const trimmedText = params.text.trim();
  const parsed = parseCommand(trimmedText);

  const updatedSender = botDb.upsertMember({
    chatId,
    userId: sender.user_id,
    username: sender.username,
    fullName: sender.full_name,
    role: sender.role,
    isBot: sender.is_bot,
    isActive: true,
    incrementMsg: true,
  });

  const userMessage = botDb.addMessage({
    chatId,
    senderId: updatedSender.user_id,
    senderName: updatedSender.full_name,
    senderUsername: updatedSender.username,
    senderRole: updatedSender.role,
    isBot: false,
    text: trimmedText || (params.audioName ? `[Voice/Audio: ${params.audioName}]` : ''),
    replyToId: replyTargetMsg?.id ?? null,
    replyToSnippet: replySnippet,
    audioName: params.audioName ?? null,
    audioMime: params.audioMime ?? null,
    messageType: parsed ? 'command' : 'chat',
  });

  const botMessages: ChatMessage[] = [];
  const settings = botDb.getGroupSettings(chatId);
  const allMembers = botDb.getMembers(chatId);

  if (parsed) {
    const cmd = parsed.command;
    const senderIsAdmin = isSenderAdmin(updatedSender);
    const replyUserId = replyTargetMsg ? replyTargetMsg.sender_id : null;
    const targetRes = resolveTargetWithArgs(parsed.args, replyUserId, allMembers, {
      botUsername: BOT_USERNAME_DEFAULT,
    });
    const targetMember = targetRes.member;
    const unresolvedMentionMsg = targetRes.mentionUsername
      ? `Could not find @${targetRes.mentionUsername} in this group's roster. Select an existing member or check their handle.`
      : null;
    const checkSimTarget = (action: 'ban' | 'unban' | 'kick' | 'mute' | 'unmute' | 'promote' | 'demote' | 'warn') => {
      if (!targetMember) {
        return { allowed: false, reason: unresolvedMentionMsg || `Reply to a user or provide @username/ID to ${action}.` };
      }
      const simStatus = !targetMember.is_active
        ? 'kicked'
        : targetMember.role === 'owner'
          ? 'creator'
          : targetMember.role === 'administrator'
            ? 'administrator'
            : 'member';
      return validateModerationTarget({
        action,
        actorId: updatedSender.user_id,
        botId: BOT_USER_ID,
        targetId: targetMember.user_id,
        targetName: targetMember.full_name,
        targetStatus: simStatus,
        targetIsBot: targetMember.is_bot,
        targetCanBeEdited: true,
      });
    };

    switch (cmd) {
      case 'start': {
        botMessages.push(
          addBotReply(
            chatId,
            `Hello! I am CA Rose Guider (@${BOT_USERNAME_DEFAULT}).\n\nI specialize in CA Foundation, CA Intermediate & CA Final studies, Image/PDF Doubt Solving (/solve, /doubt), Strict ICAI Answer Checking (/check), Multilingual Dictionary (/dict), Single-Message /tagall, Live /weather, and Group Management.\n\nUse /help to view all commands.`,
            userMessage.id,
            trimmedText
          )
        );
        break;
      }
      case 'help': {
        botMessages.push(
          addBotReply(
            chatId,
            `Bot Command Guide:\n• CA Foundation, Inter & Final Guider: Mention @${BOT_USERNAME_DEFAULT} with text, audio/voice, image, or PDF\n• /solve [doubt] (or /doubt, /read) — Read any question/notes image or PDF & solve doubts step-by-step\n• /check [level/notes] — Strict ICAI answer sheet checker (highlights major & micro mistakes)\n• /dict <word> (or /meaning, /define) — English, Hindi & Hinglish dictionary meaning\n• /tagall [note] — Tag all group members in one message (Admin)\n• /ban, /tban <time>, /unban, /kick, /mute [30m|2h|1d], /tmute, /unmute (Admin)\n• /promote [title], /demote, /adminlist (Admin)\n• /warn, /warns, /resetwarns, /del, /purge [count|all], /spurge, /stoppurge, /pin, /unpin (Admin)\n• /setwelcome <text>, /welcome on|off, /setrules <text>, /rules\n• /info (reply / @username / user_id) — Admin only\n• /weather <city> — Live Open-Meteo weather report\n• /id — Inspect Chat & User ID`,
            userMessage.id,
            trimmedText
          )
        );
        break;
      }
      case 'dict':
      case 'mean':
      case 'meaning':
      case 'define': {
        const targetText =
          parsed.rawArgs ||
          (replyTargetMsg && replyTargetMsg.text ? replyTargetMsg.text.trim() : '');
        if (!targetText) {
          botMessages.push(
            addBotReply(
              chatId,
              'Usage: /dict <word or phrase> (e.g. /dict indemnity or /dict ephemeral in hindi)',
              userMessage.id,
              trimmedText
            )
          );
          break;
        }
        try {
          const dictRes = await lookupDictionaryWord({ query: targetText });
          botMessages.push(addBotReply(chatId, dictRes.entry, userMessage.id, trimmedText, 'ca_ai'));
        } catch (err) {
          const msgErr = err instanceof Error ? err.message : 'Dictionary lookup failed.';
          botMessages.push(addBotReply(chatId, `Dictionary error: ${msgErr}`, userMessage.id, trimmedText));
        }
        break;
      }
      case 'id': {
        if (unresolvedMentionMsg && !targetMember) {
          botMessages.push(addBotReply(chatId, unresolvedMentionMsg, userMessage.id, trimmedText));
          break;
        }
        const who = targetMember ?? updatedSender;
        botMessages.push(
          addBotReply(
            chatId,
            `Chat ID: ${chatId}\nUser ID: ${who.user_id} (${who.full_name})`,
            userMessage.id,
            trimmedText,
            'info'
          )
        );
        break;
      }
      case 'weather': {
        if (!parsed.rawArgs) {
          botMessages.push(
            addBotReply(chatId, 'Usage: /weather Delhi', userMessage.id, trimmedText)
          );
          break;
        }
        try {
          const wx = await fetchWeatherForCity(parsed.rawArgs);
          const reply = `Weather in ${wx.place}\n• Condition: ${wx.condition}\n• Temperature: ${wx.temperatureC}°C (Feels like ${wx.apparentTemperatureC}°C)\n• Min / Max: ${wx.minTempC}°C / ${wx.maxTempC}°C\n• Humidity: ${wx.humidityPct}%\n• Wind: ${wx.windKmh} km/h`;
          botMessages.push(
            addBotReply(chatId, reply, userMessage.id, trimmedText, 'weather')
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Unable to fetch weather.';
          botMessages.push(addBotReply(chatId, `Weather error: ${message}`, userMessage.id, trimmedText));
        }
        break;
      }
      case 'tagall': {
        if (!senderIsAdmin) {
          botMessages.push(
            addBotReply(chatId, 'Only group admins can use /tagall.', userMessage.id, trimmedText)
          );
          break;
        }
        const chunked = buildTagAllChunks(allMembers, parsed.rawArgs);
        for (const chunk of chunked.chunks) {
          const footer =
            chunked.totalCount > 0
              ? `\n\n[Chunk ${chunk.chunkIndex}/${chunk.totalChunks} · ${chunk.count} mentions · ${chunk.htmlText.length}/4096 chars]`
              : '';
          botMessages.push(
            addBotReply(chatId, chunk.text + footer, userMessage.id, trimmedText, 'tagall')
          );
        }
        break;
      }
      case 'adminlist':
      case 'admins': {
        const admins = allMembers.filter((m) => !m.is_bot && (m.role === 'owner' || m.role === 'administrator'));
        const list = admins.map((a) => `• ${a.full_name} (${a.role})`).join('\n');
        botMessages.push(
          addBotReply(
            chatId,
            `Group Admins (${admins.length}):\n${list}\n\nBot Permissions: ✅ Admin Role · ✅ Delete Messages · ✅ Ban Users · ✅ Pin Messages · ✅ Add Admins`,
            userMessage.id,
            trimmedText,
            'info'
          )
        );
        break;
      }
      case 'info': {
        if (!senderIsAdmin) {
          botMessages.push(
            addBotReply(chatId, 'Only group admins can check member info.', userMessage.id, trimmedText)
          );
          break;
        }
        if (!targetMember) {
          botMessages.push(
            addBotReply(
              chatId,
              unresolvedMentionMsg || 'Usage: Reply to a user with /info or pass /info @username or /info 1001003.',
              userMessage.id,
              trimmedText
            )
          );
          break;
        }
        const statusText = !targetMember.is_active
          ? 'Banned / Left'
          : targetMember.is_muted
            ? `Muted${targetMember.muted_until ? ` until ${targetMember.muted_until}` : ''}`
            : 'Active';
        const infoText = `User Information\n• Name: ${targetMember.full_name}\n• User ID: ${targetMember.user_id}\n• Username: ${targetMember.username ? '@' + targetMember.username : 'None'}\n• Group Role: ${targetMember.role.charAt(0).toUpperCase() + targetMember.role.slice(1)}\n• Status: ${statusText}\n• Is Bot: ${targetMember.is_bot ? 'Yes' : 'No'}\n• Warnings: ${targetMember.warns}/${settings.max_warns}\n• Tracked Messages: ${targetMember.msg_count}\n• First Seen: ${targetMember.first_seen}\n• Last Seen: ${targetMember.last_seen}`;
        botMessages.push(
          addBotReply(chatId, infoText, userMessage.id, trimmedText, 'info')
        );
        break;
      }
      case 'ban':
      case 'tban': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, `You must be a group admin to use /${cmd}.`, userMessage.id, trimmedText));
          break;
        }
        const v = checkSimTarget('ban');
        if (!v.allowed || !targetMember) {
          botMessages.push(addBotReply(chatId, v.reason || 'Cannot ban target.', userMessage.id, trimmedText));
          break;
        }
        const mins = extractMuteMinutes(targetRes.remainingArgs, targetRes.resolvedFromReply, targetMember.user_id);
        if (cmd === 'tban' && !mins) {
          botMessages.push(
            addBotReply(
              chatId,
              'Usage: /tban @user <time> (e.g. 30m, 2h, 1d). Use /ban for a permanent ban.',
              userMessage.id,
              trimmedText
            )
          );
          break;
        }
        botDb.setMemberActive(chatId, targetMember.user_id, false);
        botMessages.push(
          addBotReply(
            chatId,
            `Banned ${targetMember.full_name}${mins ? ` for ${mins} min` : ''}.`,
            userMessage.id,
            trimmedText
          )
        );
        break;
      }
      case 'unban': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /unban.', userMessage.id, trimmedText));
          break;
        }
        const v = checkSimTarget('unban');
        if (!v.allowed || !targetMember) {
          botMessages.push(addBotReply(chatId, v.reason || 'Cannot unban target.', userMessage.id, trimmedText));
          break;
        }
        botDb.setMemberActive(chatId, targetMember.user_id, true);
        botMessages.push(addBotReply(chatId, `Unbanned ${targetMember.full_name}.`, userMessage.id, trimmedText));
        break;
      }
      case 'kick': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /kick.', userMessage.id, trimmedText));
          break;
        }
        const v = checkSimTarget('kick');
        if (!v.allowed || !targetMember) {
          botMessages.push(addBotReply(chatId, v.reason || 'Cannot kick target.', userMessage.id, trimmedText));
          break;
        }
        botDb.setMemberActive(chatId, targetMember.user_id, false);
        botMessages.push(addBotReply(chatId, `Kicked ${targetMember.full_name}.`, userMessage.id, trimmedText));
        break;
      }
      case 'mute':
      case 'tmute': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, `You must be a group admin to use /${cmd}.`, userMessage.id, trimmedText));
          break;
        }
        const v = checkSimTarget('mute');
        if (!v.allowed || !targetMember) {
          botMessages.push(addBotReply(chatId, v.reason || 'Cannot mute target.', userMessage.id, trimmedText));
          break;
        }
        const mins = extractMuteMinutes(targetRes.remainingArgs, targetRes.resolvedFromReply, targetMember.user_id);
        if (cmd === 'tmute' && !mins) {
          botMessages.push(
            addBotReply(
              chatId,
              'Usage: /tmute @user <time> (e.g. 30m, 2h, 1d). Use /mute for a permanent mute.',
              userMessage.id,
              trimmedText
            )
          );
          break;
        }
        const until = mins ? new Date(Date.now() + mins * 60000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : null;
        botDb.setMemberMuted(chatId, targetMember.user_id, true, until);
        botMessages.push(
          addBotReply(
            chatId,
            `Muted ${targetMember.full_name}${mins ? ` for ${mins} min` : ''}.`,
            userMessage.id,
            trimmedText
          )
        );
        break;
      }
      case 'unmute': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /unmute.', userMessage.id, trimmedText));
          break;
        }
        const v = checkSimTarget('unmute');
        if (!v.allowed || !targetMember) {
          botMessages.push(addBotReply(chatId, v.reason || 'Cannot unmute target.', userMessage.id, trimmedText));
          break;
        }
        botDb.setMemberMuted(chatId, targetMember.user_id, false, null);
        botMessages.push(addBotReply(chatId, `Unmuted ${targetMember.full_name}.`, userMessage.id, trimmedText));
        break;
      }
      case 'promote': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /promote.', userMessage.id, trimmedText));
          break;
        }
        const v = checkSimTarget('promote');
        if (!v.allowed || !targetMember) {
          botMessages.push(addBotReply(chatId, v.reason || 'Cannot promote target.', userMessage.id, trimmedText));
          break;
        }
        const customTitle = targetRes.remainingArgs.join(' ').trim().slice(0, 16);
        botDb.setMemberRole(chatId, targetMember.user_id, 'administrator');
        botMessages.push(
          addBotReply(
            chatId,
            `Promoted ${targetMember.full_name} to Administrator${customTitle ? ` (Title: ${customTitle})` : ''}.`,
            userMessage.id,
            trimmedText
          )
        );
        break;
      }
      case 'demote': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /demote.', userMessage.id, trimmedText));
          break;
        }
        const v = checkSimTarget('demote');
        if (!v.allowed || !targetMember) {
          botMessages.push(addBotReply(chatId, v.reason || 'Cannot demote target.', userMessage.id, trimmedText));
          break;
        }
        botDb.setMemberRole(chatId, targetMember.user_id, 'member');
        botMessages.push(addBotReply(chatId, `Demoted ${targetMember.full_name} to regular member.`, userMessage.id, trimmedText));
        break;
      }
      case 'del': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /del.', userMessage.id, trimmedText));
          break;
        }
        if (!replyTargetMsg) {
          botMessages.push(addBotReply(chatId, 'Reply to a message to delete it.', userMessage.id, trimmedText));
          break;
        }
        botMessages.push(addBotReply(chatId, `Deleted message #${replyTargetMsg.id} from ${replyTargetMsg.sender_name}.`, userMessage.id, trimmedText));
        break;
      }
      case 'ping':
      case 'purge':
      case 'spurge': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, `You must be a group admin to use /${cmd}.`, userMessage.id, trimmedText));
          break;
        }
        const plan = resolvePurgeRequest({
          commandMessageId: userMessage.id,
          repliedMessageId: replyTargetMsg ? replyTargetMsg.id : null,
          args: parsed.args,
          commandName: cmd,
        });
        if (!plan.ok) {
          botMessages.push(addBotReply(chatId, plan.error || 'Cannot purge this range.', userMessage.id, trimmedText));
          break;
        }
        botMessages.push(
          addBotReply(
            chatId,
            plan.silent
              ? `Silent purge complete! Cleaned ${plan.totalIds.toLocaleString('en-IN')} message ID(s) (#${plan.startId.toLocaleString('en-IN')} to #${plan.endId.toLocaleString('en-IN')}).`
              : `Purge complete! Cleaned ${plan.totalIds.toLocaleString('en-IN')} message ID(s) (#${plan.startId.toLocaleString('en-IN')} to #${plan.endId.toLocaleString('en-IN')}). Unlimited streaming enabled.`,
            userMessage.id,
            trimmedText
          )
        );
        break;
      }
      case 'stoppurge':
      case 'cancelpurge': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to stop a purge.', userMessage.id, trimmedText));
          break;
        }
        botMessages.push(addBotReply(chatId, 'Any active background purge for this chat has been signaled to stop.', userMessage.id, trimmedText));
        break;
      }
      case 'warn': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /warn.', userMessage.id, trimmedText));
          break;
        }
        const v = checkSimTarget('warn');
        if (!v.allowed || !targetMember) {
          botMessages.push(addBotReply(chatId, v.reason || 'Cannot warn target.', userMessage.id, trimmedText));
          break;
        }
        const warns = botDb.addWarn(chatId, targetMember.user_id);
        if (warns >= settings.max_warns) {
          botDb.resetWarns(chatId, targetMember.user_id);
          botDb.setMemberActive(chatId, targetMember.user_id, false);
          botMessages.push(
            addBotReply(
              chatId,
              `${targetMember.full_name} reached ${warns}/${settings.max_warns} warnings and has been banned.`,
              userMessage.id,
              trimmedText
            )
          );
        } else {
          botMessages.push(
            addBotReply(
              chatId,
              `${targetMember.full_name} has been warned (${warns}/${settings.max_warns}).`,
              userMessage.id,
              trimmedText
            )
          );
        }
        break;
      }
      case 'warns': {
        if (unresolvedMentionMsg && !targetMember) {
          botMessages.push(addBotReply(chatId, unresolvedMentionMsg, userMessage.id, trimmedText));
          break;
        }
        const who = targetMember ?? updatedSender;
        botMessages.push(
          addBotReply(
            chatId,
            `${who.full_name} has ${who.warns}/${settings.max_warns} warnings.`,
            userMessage.id,
            trimmedText
          )
        );
        break;
      }
      case 'resetwarns': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /resetwarns.', userMessage.id, trimmedText));
          break;
        }
        if (!targetMember) {
          botMessages.push(
            addBotReply(
              chatId,
              unresolvedMentionMsg || 'Reply to a user or provide ID/@username to reset warnings.',
              userMessage.id,
              trimmedText
            )
          );
          break;
        }
        botDb.resetWarns(chatId, targetMember.user_id);
        botMessages.push(addBotReply(chatId, `Warnings reset for ${targetMember.full_name}.`, userMessage.id, trimmedText));
        break;
      }
      case 'pin': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /pin.', userMessage.id, trimmedText));
          break;
        }
        if (!replyTargetMsg) {
          botMessages.push(addBotReply(chatId, 'Reply to a message to pin it.', userMessage.id, trimmedText));
          break;
        }
        botDb.updateGroupSettings(chatId, { pinned_message_id: replyTargetMsg.id });
        botMessages.push(addBotReply(chatId, `Pinned message #${replyTargetMsg.id}.`, userMessage.id, trimmedText));
        break;
      }
      case 'unpin': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'You must be a group admin to use /unpin.', userMessage.id, trimmedText));
          break;
        }
        botDb.updateGroupSettings(chatId, { pinned_message_id: null });
        botMessages.push(addBotReply(chatId, 'Unpinned group message successfully.', userMessage.id, trimmedText));
        break;
      }
      case 'setwelcome': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'Only admins can set the welcome message.', userMessage.id, trimmedText));
          break;
        }
        if (!parsed.rawArgs) {
          botMessages.push(
            addBotReply(
              chatId,
              'Usage: /setwelcome Hello {name}! How are you doing? Welcome to {chat_title}!',
              userMessage.id,
              trimmedText
            )
          );
          break;
        }
        botDb.updateGroupSettings(chatId, { welcome_text: parsed.rawArgs });
        botMessages.push(addBotReply(chatId, 'Welcome message updated.', userMessage.id, trimmedText));
        break;
      }
      case 'welcome': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'Only admins can toggle welcome messages.', userMessage.id, trimmedText));
          break;
        }
        const arg = parsed.args[0]?.toLowerCase();
        if (arg !== 'on' && arg !== 'off') {
          botMessages.push(addBotReply(chatId, 'Usage: /welcome on or /welcome off', userMessage.id, trimmedText));
          break;
        }
        const enabled = arg === 'on';
        botDb.updateGroupSettings(chatId, { welcome_enabled: enabled });
        botMessages.push(
          addBotReply(chatId, `Welcome messages turned ${enabled ? 'ON' : 'OFF'}.`, userMessage.id, trimmedText)
        );
        break;
      }
      case 'setrules': {
        if (!senderIsAdmin) {
          botMessages.push(addBotReply(chatId, 'Only admins can set rules.', userMessage.id, trimmedText));
          break;
        }
        if (!parsed.rawArgs) {
          botMessages.push(addBotReply(chatId, 'Usage: /setrules No spam, stay focused on CA prep!', userMessage.id, trimmedText));
          break;
        }
        botDb.updateGroupSettings(chatId, { rules_text: parsed.rawArgs });
        botMessages.push(addBotReply(chatId, 'Group rules updated.', userMessage.id, trimmedText));
        break;
      }
      case 'rules': {
        botMessages.push(
          addBotReply(chatId, `Group Rules:\n${settings.rules_text}`, userMessage.id, trimmedText)
        );
        break;
      }
      default: {
        botMessages.push(
          addBotReply(chatId, `Unknown command /${cmd}. Send /help to see supported commands.`, userMessage.id, trimmedText)
        );
      }
    }

    return { userMessage, botMessages };
  }

  // Non-command message: trigger Gemini CA Study Guider only when explicitly @mentioned or replying to a CA AI answer
  const isReplyToCaBot = Boolean(
    replyTargetMsg &&
      replyTargetMsg.sender_id === BOT_USER_ID &&
      replyTargetMsg.message_type === 'ca_ai'
  );
  const triggered = isBotMentionedOrReplied(trimmedText, BOT_USERNAME_DEFAULT, isReplyToCaBot, false);

  if (triggered) {
    let cleaned = stripBotMention(trimmedText, BOT_USERNAME_DEFAULT);
    if (replyTargetMsg && replyTargetMsg.sender_id !== BOT_USER_ID && replyTargetMsg.text) {
      cleaned = `Referenced message: ${replyTargetMsg.text}\n\nUser request: ${cleaned}`.trim();
    }

    const hasAudio = Boolean(params.audioBase64);
    if (!hasAudio && isCasualAckOrGreeting(cleaned)) {
      return { userMessage, botMessages };
    }

    if (!cleaned && !hasAudio) {
      if (!botDb.hasCaNoticeSent(chatId, updatedSender.user_id)) {
        botDb.markCaNoticeSent(chatId, updatedSender.user_id);
        botMessages.push(
          addBotReply(
            chatId,
            `${CA_ONE_TIME_NOTICE} Example: @${BOT_USERNAME_DEFAULT} Explain Section 44AD presumptive taxation.`,
            userMessage.id,
            trimmedText,
            'bot_reply'
          )
        );
      }
    } else {
      try {
        const answer = await askGeminiCA({
          promptText: cleaned,
          audioBase64: params.audioBase64,
          audioMime: params.audioMime,
        });
        if (isNonCaSentinelOrRefusal(answer)) {
          if (!botDb.hasCaNoticeSent(chatId, updatedSender.user_id)) {
            botDb.markCaNoticeSent(chatId, updatedSender.user_id);
            botMessages.push(
              addBotReply(chatId, CA_ONE_TIME_NOTICE, userMessage.id, trimmedText, 'bot_reply')
            );
          }
        } else {
          botMessages.push(addBotReply(chatId, answer, userMessage.id, trimmedText, 'ca_ai'));
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Gemini AI request failed.';
        botMessages.push(
          addBotReply(chatId, `CA Guider error: ${errMsg}`, userMessage.id, trimmedText, 'bot_reply')
        );
      }
    }
  }

  return { userMessage, botMessages };
}

export function simulateMemberJoin(params: {
  chatId?: number;
  fullName: string;
  username?: string;
}): { member: GroupMember; welcomeMessage: ChatMessage | null } {
  const chatId = params.chatId ?? DEFAULT_CHAT_ID;
  const uid = Math.floor(2000000 + Math.random() * 7000000);
  const cleanHandle = (params.username || params.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '_')).replace(/^@/, '');

  const member = botDb.upsertMember({
    chatId,
    userId: uid,
    username: cleanHandle,
    fullName: params.fullName.trim(),
    role: 'member',
    isBot: false,
    isActive: true,
    incrementMsg: false,
  });

  const settings = botDb.getGroupSettings(chatId);
  let welcomeMessage: ChatMessage | null = null;

  if (settings.welcome_enabled) {
    const rendered = renderWelcomeMessage(settings.welcome_text, member, settings.chat_title, 'plain');
    welcomeMessage = addBotReply(chatId, rendered, null, null, 'system');
  }

  return { member, welcomeMessage };
}
