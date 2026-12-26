import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { ExternalLink, Globe, MessageSquare, RotateCcw, Send } from 'lucide-react';
import { FormattedMarkdown } from './FormattedMarkdown';
import type { FreeChatModel, GroundingSource, StudioChatMessage } from '../types';

const ROLE_PRESETS: Array<{ id: string; label: string; prompt: string }> = [
  {
    id: 'ca_mentor',
    label: 'CA Foundation, Inter & Final',
    prompt:
      'You are an expert ICAI Chartered Accountancy Mentor specializing in CA Foundation, CA Intermediate, and CA Final. Explain provisions clearly with sections, Accounting Standards / Ind AS, SAs, and ICAI exam-writing tips. Always reply in the same language (English, Hindi, or Hinglish) the user asks in, and help with any word meaning or dictionary queries accurately.',
  },
  {
    id: 'ca_foundation',
    label: 'CA Foundation Specialist',
    prompt:
      'You are a CA Foundation Specialist (Accounting, Business Laws, Quantitative Aptitude, Business Economics). Give clear step-by-step explanations and beginner-friendly ICAI exam tips in the same language (English, Hindi, or Hinglish) the user asks in.',
  },
  {
    id: 'ca_inter',
    label: 'CA Intermediate Specialist',
    prompt:
      'You are a CA Intermediate Specialist (Advanced Accounting, Corporate & Other Laws, Direct Tax & GST, Cost & Management Accounting, Auditing & Ethics, FM & SM). Cite sections/AS cleanly with practical examples in the same language the user asks in.',
  },
  {
    id: 'ca_final',
    label: 'CA Final Specialist',
    prompt:
      'You are a CA Final Specialist (Financial Reporting / Ind AS, AFM, Advanced Auditing & SAs, Direct & International Tax, Indirect Tax / GST, IBS). Give structured, high-scoring ICAI presentation and case-law insights in the language the user asks in.',
  },
  {
    id: 'dictionary',
    label: 'Dictionary (English / Hindi)',
    prompt:
      'You are an accurate Bilingual Dictionary (English, Hindi, Hinglish, and any language). Give clear word meanings, parts of speech, example sentences, synonyms, and any CA/legal usage strictly in the language the user asked in.',
  },
  {
    id: 'custom',
    label: 'Custom Role',
    prompt: '',
  },
];

const STARTER_PROMPTS = [
  'Compare Ind AS 116 lessee accounting vs AS 19 with a quick journal entry example.',
  'CA Foundation Law: Explain Offer vs Invitation to Offer with Indian Contract Act cases.',
  'Indemnity word ka meaning Hindi mai examples ke saath batao.',
];

export function ChatPanel() {
  const [model, setModel] = useState<FreeChatModel>('gemini-4-hydrogen');
  const [rolePresetId, setRolePresetId] = useState<string>('ca_mentor');
  const [systemInstruction, setSystemInstruction] = useState<string>(ROLE_PRESETS[0].prompt);
  const [useSearch, setUseSearch] = useState<boolean>(true);
  const [messages, setMessages] = useState<StudioChatMessage[]>([]);
  const [inputText, setInputText] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handlePresetChange = (id: string) => {
    setRolePresetId(id);
    const preset = ROLE_PRESETS.find((p) => p.id === id);
    if (preset && preset.id !== 'custom') {
      setSystemInstruction(preset.prompt);
    }
  };

  const sendMessage = async (rawPrompt?: string) => {
    const text = (rawPrompt ?? inputText).trim();
    if (!text || sending) return;

    const userMsg: StudioChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!rawPrompt) setInputText('');
    setSending(true);
    setErrorMsg(null);

    try {
      const resp = await fetch('/api/studio/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: messages.map((m) => ({ role: m.role, text: m.text })),
          model,
          systemInstruction,
          useSearch,
        }),
      });
      const data = (await resp.json()) as {
        text?: string;
        model?: string;
        sources?: GroundingSource[];
        error?: string;
      };
      if (!resp.ok || !data.text) {
        throw new Error(data.error || `Request failed (HTTP ${resp.status})`);
      }

      const modelMsg: StudioChatMessage = {
        id: `m_${Date.now()}`,
        role: 'model',
        text: data.text,
        model: data.model,
        sources: data.sources,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, modelMsg]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Gemini chat.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const handleReset = () => {
    setMessages([]);
    setErrorMsg(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-6 items-start">
      <aside className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Assistant Settings</h2>
          <button
            type="button"
            onClick={handleReset}
            disabled={messages.length === 0 || sending}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>New Thread</span>
          </button>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-slate-600">Model</span>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setModel('gemini-4-hydrogen')}
              disabled={useSearch}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                model === 'gemini-4-hydrogen' || useSearch
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hydrogen
            </button>
            <button
              type="button"
              onClick={() => setModel('gemini-3.1-flash-lite')}
              disabled={useSearch}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                model === 'gemini-3.1-flash-lite' && !useSearch
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Flash Lite
            </button>
          </div>
          <p className="text-xs text-slate-500">
            {useSearch
              ? 'Using gemini-4-hydrogen (XHigh/High thinking + live Finance Act search)'
              : model === 'gemini-4-hydrogen'
                ? 'Deep reasoning & CA/Tax amendment awareness'
                : 'Low-latency fast responses'}
          </p>
        </div>

        <div className="space-y-2 pt-3 border-t border-slate-100">
          <label htmlFor="chat-role-preset" className="block text-xs font-medium text-slate-600">
            System Role
          </label>
          <select
            id="chat-role-preset"
            value={rolePresetId}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {ROLE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <label htmlFor="chat-system-instruction" className="sr-only">
            System instruction
          </label>
          <textarea
            id="chat-system-instruction"
            rows={4}
            value={systemInstruction}
            onChange={(e) => {
              setRolePresetId('custom');
              setSystemInstruction(e.target.value);
            }}
            placeholder="Define assistant role and rules..."
            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
          />
        </div>

        <div className="pt-3 border-t border-slate-100">
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useSearch}
              onChange={(e) => setUseSearch(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span className="text-xs text-slate-700 leading-relaxed">
              <span className="font-medium text-slate-900 inline-flex items-center gap-1">
                <Globe className="w-3.5 h-3.5 text-blue-700" />
                Google Search Grounding
              </span>
              <span className="block text-slate-500 mt-0.5">
                Cite live web sources on recent amendments and news.
              </span>
            </span>
          </label>
        </div>
      </aside>

      <section
        aria-label="Multi-turn Gemini Chatbot"
        className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[540px] max-h-[72vh]"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="w-4 h-4 text-blue-700 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 truncate">Multi-Turn Gemini Chat</h2>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
            {messages.length} {messages.length === 1 ? 'turn' : 'messages'}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {messages.length === 0 ? (
            <div className="py-8 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Start a conversation</h3>
                <p className="text-xs text-slate-500 mt-1">
                  History is preserved across turns so you can ask follow-up questions cleanly.
                </p>
              </div>
              <div className="space-y-2">
                {STARTER_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => void sendMessage(sample)}
                    className="block w-full text-left px-4 py-2.5 text-xs text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <article
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
                  <span className="font-medium text-slate-700">
                    {msg.role === 'user' ? 'You' : 'Gemini'}
                  </span>
                  {msg.model && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{msg.model}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{msg.createdAt}</span>
                </div>

                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-slate-900 text-white whitespace-pre-wrap'
                      : 'bg-white border border-slate-200 text-slate-900'
                  }`}
                >
                  {msg.role === 'user' ? msg.text : <FormattedMarkdown text={msg.text} />}
                </div>

                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-2 max-w-[85%] space-y-1">
                    <p className="text-xs font-medium text-slate-500">Sources</p>
                    <ul className="space-y-1">
                      {msg.sources.map((src) => (
                        <li key={src.uri}>
                          <a
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs text-blue-700 hover:underline break-all"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span>{src.title}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Generating response...</span>
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 flex items-end gap-3">
          <label htmlFor="studio-chat-input" className="sr-only">
            Chat message
          </label>
          <textarea
            id="studio-chat-input"
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question or follow up... (Enter to send, Shift+Enter for new line)"
            className="flex-1 px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
          />
          <button
            type="submit"
            disabled={sending || !inputText.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </section>
    </div>
  );
}
