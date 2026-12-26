import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { BotStatusPanel } from './components/BotStatusPanel';
import { ChatPanel } from './components/ChatPanel';
import { DictionaryPanel } from './components/DictionaryPanel';
import { IcaiCheckerPanel } from './components/IcaiCheckerPanel';
import { LiveVoicePanel } from './components/LiveVoicePanel';
import { SearchPanel } from './components/SearchPanel';
import { TranscribePanel } from './components/TranscribePanel';
import { WordSeekPanel } from './components/WordSeekPanel';
import type { AppStateResponse, StudioTab, TelegramBridgeStatus } from './types';

const NAV_TABS: Array<{ id: StudioTab; label: string }> = [
  { id: 'status', label: 'Bot Status' },
  { id: 'chat', label: 'AI Chat' },
  { id: 'checker', label: 'Checker & Solver' },
  { id: 'dictionary', label: 'Dictionary' },
  { id: 'wordseek', label: 'WordSeek' },
  { id: 'search', label: 'Web Search' },
  { id: 'transcribe', label: 'Transcribe' },
  { id: 'live', label: 'Live Voice' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>('status');
  const [telegram, setTelegram] = useState<TelegramBridgeStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as AppStateResponse;
      setTelegram(data.telegram);
      setErrorMsg(null);
    } catch {
      setErrorMsg('Unable to reach bot server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const timer = setInterval(() => {
      void fetchStatus();
    }, 10000);
    return () => clearInterval(timer);
  }, [fetchStatus]);

  const handleRefreshBot = async () => {
    setReconnecting(true);
    setErrorMsg(null);
    try {
      if (!telegram?.configured) {
        await fetchStatus();
        return;
      }
      const res = await fetch('/api/bot/reconnect', { method: 'POST' });
      const data = (await res.json()) as { telegram?: TelegramBridgeStatus; error?: string };
      if (data.telegram) {
        setTelegram(data.telegram);
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Reconnect failed.');
      }
    } catch {
      setErrorMsg('Network error while refreshing bot.');
    } finally {
      setReconnecting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <h1 className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            CA Rose Studio
          </h1>

          <nav aria-label="Studio Workspace" className="hidden md:flex items-center gap-5 h-full">
            {NAV_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={selected ? 'page' : undefined}
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-full inline-flex items-center text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'border-blue-700 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            disabled={reconnecting}
            onClick={() => void handleRefreshBot()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
            <span>{reconnecting ? 'Checking...' : 'Refresh Bot'}</span>
          </button>
        </div>

        <nav
          aria-label="Mobile Studio Navigation"
          className="md:hidden border-t border-slate-100 px-4 flex items-center gap-5 overflow-x-auto"
        >
          {NAV_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={selected ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`py-2.5 text-xs border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selected
                    ? 'border-blue-700 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 px-4 sm:px-6 py-8 max-w-6xl w-full mx-auto">
        {activeTab === 'status' && (
          <BotStatusPanel telegram={telegram} loading={loading} errorMsg={errorMsg} />
        )}
        {activeTab === 'chat' && <ChatPanel />}
        {activeTab === 'checker' && <IcaiCheckerPanel />}
        {activeTab === 'dictionary' && <DictionaryPanel />}
        {activeTab === 'wordseek' && <WordSeekPanel />}
        {activeTab === 'search' && <SearchPanel />}
        {activeTab === 'transcribe' && <TranscribePanel />}
        {activeTab === 'live' && <LiveVoicePanel />}
      </main>
    </div>
  );
}
