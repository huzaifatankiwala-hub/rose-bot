import { type FormEvent, useState } from 'react';
import { ExternalLink, Globe, Search } from 'lucide-react';
import type { SearchGroundingResponse } from '../types';

const SAMPLE_SEARCHES = [
  'Latest ICAI CA Final and Inter exam schedule 2026',
  'Current GST slab rates and recent CBIC circulars in India',
  'Income Tax Act Section 115BAC new tax regime slabs FY 2026-27',
];

export function SearchPanel() {
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState<'ca_icai' | 'general'>('ca_icai');
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<SearchGroundingResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runSearch = async (rawQuery?: string) => {
    const clean = (rawQuery ?? query).trim();
    if (!clean || searching) return;
    if (rawQuery) setQuery(rawQuery);

    setSearching(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/studio/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: clean, focus }),
      });
      const data = (await resp.json()) as SearchGroundingResponse & { error?: string };
      if (!resp.ok || !data.answer) {
        throw new Error(data.error || `Search failed (HTTP ${resp.status})`);
      }
      setResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete web search.');
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch();
  };

  return (
    <div className="space-y-6">
      <section aria-label="Google Search Grounding" className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-blue-700 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900">Google Search Grounding</h2>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setFocus('ca_icai')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                focus === 'ca_icai'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              CA & Finance Focus
            </button>
            <button
              type="button"
              onClick={() => setFocus('general')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                focus === 'general'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              General Web
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <label htmlFor="search-grounding-input" className="sr-only">
            Search query
          </label>
          <input
            id="search-grounding-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask anything requiring current web facts, dates, circulars, or news..."
            className="flex-1 px-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={searching || !query.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{searching ? 'Searching...' : 'Search Web'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
          <span>Try:</span>
          {SAMPLE_SEARCHES.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => void runSearch(sample)}
              className="text-left text-blue-700 hover:underline cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>
      </section>

      {errorMsg && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {searching && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">
          Querying live Google Search results via gemini-4-hydrogen...
        </div>
      )}

      {!searching && result && (
        <section aria-label="Search Result" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">Grounded Answer</h3>
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <span className="font-mono">{result.modelUsed}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{result.sources.length} web sources</span>
            </div>
          </div>

          <div className="p-6 text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
            {result.answer}
          </div>

          {result.webSearchQueries.length > 0 && (
            <div className="px-6 py-3 border-t border-slate-100 text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-600">Search Queries:</span>
              <span>{result.webSearchQueries.join(' · ')}</span>
            </div>
          )}

          {result.sources.length > 0 && (
            <div className="px-6 py-4 border-t border-slate-200 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-700">Verified Web Sources</h4>
              <ol className="divide-y divide-slate-100">
                {result.sources.map((src, idx) => (
                  <li key={src.uri} className="py-2 flex items-start justify-between gap-4">
                    <a
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-blue-700 hover:underline font-medium inline-flex items-center gap-1.5 break-all"
                    >
                      <span className="font-mono tabular-nums text-slate-400">{idx + 1}.</span>
                      <span>{src.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
