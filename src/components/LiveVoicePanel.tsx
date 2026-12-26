import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Radio, Send } from 'lucide-react';
import { formatDurationClock } from '../lib/botLogic';
import type { LiveVoiceName } from '../types';

const VOICE_OPTIONS: LiveVoiceName[] = ['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir'];

interface LiveTranscriptItem {
  id: string;
  speaker: 'You' | 'Gemini';
  text: string;
}

function downsampleTo16k(float32: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / 16000;
  const newLength = Math.round(float32.length / ratio);
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const srcIdx = Math.min(float32.length - 1, Math.round(i * ratio));
    const s = Math.max(-1, Math.min(1, float32[srcIdx]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm16: Int16Array): string {
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodePcm24kToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(bytes.length / 2);
  const float32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function LiveVoicePanel() {
  const [voice, setVoice] = useState<LiveVoiceName>('Zephyr');
  const [systemInstruction, setSystemInstruction] = useState(
    'You are a natural, friendly real-time CA study voice partner. Keep responses clear, conversational, and concise.'
  );
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected'>('idle');
  const [muted, setMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [transcripts, setTranscripts] = useState<LiveTranscriptItem[]>([]);
  const [nudgeText, setNudgeText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const mutedRef = useRef(false);
  const statusRef = useRef<'idle' | 'connecting' | 'connected'>('idle');
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const clearPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const stopSession = useCallback(() => {
    statusRef.current = 'idle';
    setStatus('idle');
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    clearPlaybackQueue();
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
  }, [clearPlaybackQueue]);

  useEffect(() => {
    return () => {
      stopSession();
    };
  }, [stopSession]);

  const appendTranscript = (speaker: 'You' | 'Gemini', chunk: string) => {
    const clean = chunk;
    if (!clean) return;
    setTranscripts((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.speaker === speaker) {
        return [...prev.slice(0, -1), { ...last, text: last.text + clean }];
      }
      return [...prev, { id: `lt_${Date.now()}_${prev.length}`, speaker, text: clean }];
    });
  };

  const playOutputAudio = (base64Audio: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    const samples = decodePcm24kToFloat32(base64Audio);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
    };
  };

  const startSession = async () => {
    if (statusRef.current !== 'idle') return;
    setErrorMsg(null);
    setTranscripts([]);
    setDurationSec(0);
    setStatus('connecting');
    statusRef.current = 'connecting';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      await outputCtx.resume();
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        voice,
        systemInstruction: systemInstruction.trim(),
      });
      const ws = new WebSocket(`${proto}//${location.host}/api/live?${qs.toString()}`);
      wsRef.current = ws;

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (ev) => {
        if (mutedRef.current) return;
        const activeWs = wsRef.current;
        if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;
        const floatSamples = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16k(floatSamples, inputCtx.sampleRate);
        activeWs.send(JSON.stringify({ audio: int16ToBase64(pcm16) }));
      };

      source.connect(processor);
      processor.connect(inputCtx.destination);

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            audio?: string;
            text?: string;
            error?: string;
          };
          if (msg.type === 'ready') {
            statusRef.current = 'connected';
            setStatus('connected');
            timerRef.current = setInterval(() => {
              setDurationSec((s) => s + 1);
            }, 1000);
          } else if (msg.type === 'audio' && msg.audio) {
            playOutputAudio(msg.audio);
          } else if (msg.type === 'input_transcript' && msg.text) {
            appendTranscript('You', msg.text);
          } else if (msg.type === 'output_transcript' && msg.text) {
            appendTranscript('Gemini', msg.text);
          } else if (msg.type === 'interrupted') {
            clearPlaybackQueue();
          } else if (msg.type === 'error') {
            setErrorMsg(msg.error || 'Live API connection error.');
            stopSession();
          } else if (msg.type === 'closed') {
            stopSession();
          }
        } catch {
          // ignore malformed event
        }
      };

      ws.onerror = () => {
        setErrorMsg('WebSocket connection to Gemini Live API failed.');
        stopSession();
      };

      ws.onclose = () => {
        if (statusRef.current !== 'idle') {
          stopSession();
        }
      };
    } catch {
      setErrorMsg('Microphone permission or Live Audio setup failed.');
      stopSession();
    }
  };

  const handleSendNudge = (e: FormEvent) => {
    e.preventDefault();
    const clean = nudgeText.trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    appendTranscript('You', clean);
    setNudgeText('');
  };

  return (
    <div className="space-y-6">
      <section aria-label="Real-Time Voice Controls" className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-blue-700 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900">Real-Time Live Voice</h2>
          </div>

          <div className="flex items-center gap-2 text-xs font-medium">
            {status === 'connected' ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" aria-hidden="true" />
                <span>Live Connected</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatDurationClock(durationSec)}</span>
              </span>
            ) : status === 'connecting' ? (
              <span className="text-amber-700">Connecting Live session...</span>
            ) : (
              <span className="text-slate-500">gemini-3.8-live · Ready</span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[200px_minmax(0,1fr)] gap-4">
          <div className="space-y-1.5">
            <label htmlFor="live-voice-select" className="block text-xs font-medium text-slate-600">
              Voice Persona
            </label>
            <select
              id="live-voice-select"
              value={voice}
              disabled={status !== 'idle'}
              onChange={(e) => setVoice(e.target.value as LiveVoiceName)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="live-role-input" className="block text-xs font-medium text-slate-600">
              Conversation Instruction
            </label>
            <textarea
              id="live-role-input"
              rows={3}
              value={systemInstruction}
              disabled={status !== 'idle'}
              onChange={(e) => setSystemInstruction(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60 resize-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {status === 'idle' ? (
            <button
              type="button"
              onClick={() => void startSession()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Phone className="w-4 h-4" />
              <span>Start Live Session</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={stopSession}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" />
                <span>End Session</span>
              </button>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {muted ? <MicOff className="w-4 h-4 text-red-600" /> : <Mic className="w-4 h-4" />}
                <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
              </button>
            </>
          )}
        </div>
      </section>

      {errorMsg && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      <section aria-label="Live Conversation Transcript" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h3 className="text-sm font-semibold text-slate-900">Live Voice Transcript</h3>
          <span className="text-xs text-slate-500">16 kHz input · 24 kHz audio playback</span>
        </div>

        <div className="p-6 space-y-4 min-h-[220px] max-h-[380px] overflow-y-auto">
          {transcripts.length === 0 ? (
            <p className="text-xs text-slate-500">
              Start a Live Session and speak naturally — real-time speech responses play automatically through your speakers and appear here.
            </p>
          ) : (
            transcripts.map((item) => (
              <div key={item.id} className="space-y-1">
                <div className="text-xs font-semibold text-slate-600">{item.speaker}</div>
                <p className="text-sm text-slate-900 leading-relaxed whitespace-pre-wrap">{item.text}</p>
              </div>
            ))
          )}
        </div>

        {status === 'connected' && (
          <form onSubmit={handleSendNudge} className="p-4 border-t border-slate-200 flex items-center gap-3">
            <label htmlFor="live-text-nudge" className="sr-only">
              Send text prompt to live session
            </label>
            <input
              id="live-text-nudge"
              type="text"
              value={nudgeText}
              onChange={(e) => setNudgeText(e.target.value)}
              placeholder="Optional: type a quick question or topic mid-conversation..."
              className="flex-1 px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              disabled={!nudgeText.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
