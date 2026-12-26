import { type FormEvent, useState } from 'react';
import { BookOpen, Check, Copy, Search } from 'lucide-react';
import { FormattedMarkdown } from './FormattedMarkdown';
import type { DictionaryLanguage, DictionaryResponse } from '../types';

const SAMPLE_WORDS: Array<{ label: string; query: string }> = [
  { label: 'Indemnity (in Hindi)', query: 'Indemnity in Hindi' },
  { label: 'Ephemeral', query: 'Ephemeral' },
  { label: 'अभिप्राय (Hindi)', query: 'अभिप्राय का अर्थ' },
  { label: 'Estoppel', query: 'Estoppel ka matlab kya hai' },
  { label: 'Uberrima fides', query: 'Uberrima fides' },
];

const LANGUAGE_LABELS: Record<DictionaryResponse['detectedLanguage'], string> = {
  english: 'English',
  hindi: 'Hindi (हिन्दी)',
  hinglish: 'Hinglish / Hindi',
  other: 'Matched Query Language',
};

export function DictionaryPanel() {
  const [query, setQuery] = useState('');
  const [language, setLanguage] = useState<DictionaryLanguage>('auto');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DictionaryResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const lookupWord = async (rawQuery?: string) => {
    const clean = (rawQuery ?? query).trim();
    if (!clean || loading) return;
    if (rawQuery) setQuery(rawQuery);

    setLoading(true);
    setErrorMsg(null);
    setCopied(false);
    try {
      const resp = await fetch('/api/studio/dictionary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: clean, language }),
      });
      const data = (await resp.json()) as DictionaryResponse & { error?: string };
      if (!resp.ok || !data.entry) {
        throw new Error(data.error || `Lookup failed (HTTP ${resp.status})`);
      }
      setResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch word meaning.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void lookupWord();
  };

  const handleCopy = async () => {
    if (!result?.entry) return;
    await navigator.clipboard.writeText(result.entry);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <section aria-label="Bilingual Dictionary" className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-700 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Word Dictionary (English / Hindi / Hinglish)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ask any word or CA term in English, Hindi, or Hinglish — answers match the language you ask in.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="dict-language-select" className="text-xs font-medium text-slate-600 whitespace-nowrap">
              Reply Language
            </label>
            <select
              id="dict-language-select"
              value={language}
              onChange={(e) => setLanguage(e.target.value as DictionaryLanguage)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="auto">Auto (Match Query)</option>
              <option value="english">English</option>
              <option value="hindi">Hindi (हिन्दी)</option>
              <option value="hinglish">Hinglish</option>
            </select>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <label htmlFor="dictionary-word-input" className="sr-only">
            Word or phrase to define
          </label>
          <input
            id="dictionary-word-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type any word or ask e.g. 'Indemnity', 'Ephemeral ka matlab', or 'अभिप्राय'..."
            className="flex-1 px-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{loading ? 'Looking up...' : 'Get Meaning'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
          <span>Try:</span>
          {SAMPLE_WORDS.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => void lookupWord(item.query)}
              className="text-left text-blue-700 hover:underline cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {errorMsg && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {loading && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">
          Looking up dictionary definition...
        </div>
      )}

      {!loading && result && (
        <section aria-label="Dictionary Entry" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{result.query}</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {LANGUAGE_LABELS[result.detectedLanguage]}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <div className="p-6">
            <FormattedMarkdown text={result.entry} />
          </div>
        </section>
      )}
    </div>
  );
}
