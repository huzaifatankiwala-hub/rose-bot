import { Bot, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { Avatar } from './Avatar';
import type { TelegramBridgeStatus } from '../types';

interface BotStatusPanelProps {
  telegram: TelegramBridgeStatus | null;
  loading: boolean;
  errorMsg: string | null;
}

export function BotStatusPanel({ telegram, loading, errorMsg }: BotStatusPanelProps) {
  const isActive = Boolean(telegram?.running);

  return (
    <div className="space-y-6">
      {loading && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">
          Connecting to Telegram Bot runtime...
        </div>
      )}

      {!loading && errorMsg && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {!loading && telegram && (
        <section
          aria-label="Telegram Bot Identity and Status"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar
                src="/src/assets/images/avatar_ca_bot_1794835035532.jpg"
                name={telegram.botFirstName || 'CA Rose Bot'}
                sizeClass="h-9 w-9"
                isBot
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-blue-700 shrink-0" />
                  <h2 className="text-sm font-semibold text-slate-900 truncate">
                    {telegram.botFirstName || 'CA Rose Bot'}
                  </h2>
                </div>
                <p className="text-xs font-mono text-slate-500 truncate">
                  @{telegram.botUsername || 'CA_Rose_Bot'}
                </p>
              </div>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 whitespace-nowrap ${
                isActive ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {isActive ? (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{telegram.mode === 'webhook' ? 'Active (24/7 Always-On)' : 'Active (Live Polling)'}</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>Inactive</span>
                </>
              )}
            </div>
          </div>

          {telegram.publicAccessWarning && (
            <div
              role="alert"
              className="mx-6 mt-4 px-4 py-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg leading-relaxed"
            >
              {telegram.publicAccessWarning}
            </div>
          )}

          <dl className="divide-y divide-slate-100 px-6 text-sm">
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Telegram API Token</dt>
              <dd className={`font-medium ${telegram.configured ? 'text-emerald-700' : 'text-red-700'}`}>
                {telegram.configured
                  ? 'Configured (via Secrets)'
                  : 'Missing — Add TELEGRAM_BOT_TOKEN in Secrets'}
              </dd>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Bot ID</dt>
              <dd className="font-mono tabular-nums font-semibold text-slate-900">
                {telegram.botId ?? 'Unavailable'}
              </dd>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Bot Username</dt>
              <dd className="font-mono text-slate-900">
                {telegram.configured ? `@${telegram.botUsername}` : '—'}
              </dd>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Group Privacy Mode</dt>
              <dd
                className={
                  telegram.canReadAllGroupMessages === null
                    ? 'font-medium text-slate-500'
                    : telegram.canReadAllGroupMessages
                      ? 'font-medium text-emerald-700'
                      : 'font-medium text-amber-700'
                }
              >
                {telegram.canReadAllGroupMessages === null
                  ? 'Unknown'
                  : telegram.canReadAllGroupMessages
                    ? 'OFF (Ready for groups)'
                    : 'ON (Make Bot Admin or turn OFF in @BotFather)'}
              </dd>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Old-Message Purge (&gt;48h)</dt>
              <dd className={`font-medium text-right ${telegram.mtprotoConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                {telegram.mtprotoConfigured
                  ? 'Enabled (MTProto Admin Session)'
                  : telegram.mtprotoDetails
                    ? `Bot API only (<48h) — API_ID: ${telegram.mtprotoDetails.hasApiId ? 'OK' : 'Missing'} · HASH: ${telegram.mtprotoDetails.hasApiHash ? 'OK' : 'Missing'} · SESSION: ${telegram.mtprotoDetails.hasSession ? 'OK' : 'Missing'}`
                    : 'Bot API only (<48h) — Optional MTProto Secrets not set'}
              </dd>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Updates Processed</dt>
              <dd className="font-mono tabular-nums text-slate-900">{telegram.updatesProcessed}</dd>
            </div>

            {telegram.lastEvent && (
              <div className="py-3.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 shrink-0">Last Event</dt>
                <dd className="text-xs font-mono text-slate-700 text-right break-all">
                  {telegram.lastEvent}
                </dd>
              </div>
            )}

            {telegram.lastError && (
              <div className="py-3.5 flex items-center justify-between gap-4">
                <dt className="text-red-600 shrink-0">Last Error</dt>
                <dd className="text-xs text-red-700 text-right break-all">{telegram.lastError}</dd>
              </div>
            )}
          </dl>
        </section>
      )}

      <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 flex items-start gap-3 text-xs text-slate-600 leading-relaxed">
        <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        <p>
          Configure <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">TELEGRAM_BOT_TOKEN</code> in Secrets and deploy with <strong>public (unauthenticated) access enabled</strong> so Telegram webhooks keep the bot active 24/7. To purge messages older than Telegram&apos;s 48-hour Bot limit, also add <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">TELEGRAM_API_ID</code>, <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">TELEGRAM_API_HASH</code>, and <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">TELEGRAM_SESSION</code> in Secrets.
        </p>
      </div>
    </div>
  );
}
