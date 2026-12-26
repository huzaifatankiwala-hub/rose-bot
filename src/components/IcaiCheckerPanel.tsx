import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';
import { Check, Copy, FileCheck2, FileText, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { FormattedMarkdown } from './FormattedMarkdown';
import { normalizeDocumentOrImageMime } from '../lib/botLogic';
import type {
  CaExamLevel,
  DictionaryLanguage,
  DocumentAnalysisMode,
  IcaiCheckResponse,
  StudioAttachmentInput,
} from '../types';

interface AttachedPreview extends StudioAttachmentInput {
  id: string;
  sizeBytes: number;
}

const MODE_LABELS: Record<DocumentAnalysisMode, string> = {
  auto: 'Auto (Solve Doubt or Check Answer)',
  strict_check: 'Strict ICAI Examiner Check',
  solve_read: 'Solve Doubt / Question (Image & PDF)',
};

const LEVEL_LABELS: Record<CaExamLevel, string> = {
  auto: 'Auto-Detect CA Level',
  foundation: 'CA Foundation',
  intermediate: 'CA Intermediate',
  final: 'CA Final',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function generateSampleCaAnswerSheetPng(): StudioAttachmentInput {
  const canvas = document.createElement('canvas');
  canvas.width = 920;
  canvas.height = 520;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas unavailable');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  for (let y = 76; y < canvas.height - 24; y += 34) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(canvas.width - 40, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#FCA5A5';
  ctx.beginPath();
  ctx.moveTo(96, 20);
  ctx.lineTo(96, canvas.height - 20);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText('CA Foundation - Business Laws (Mock Test Q2 - 5 Marks)', 116, 48);

  ctx.fillStyle = '#1E293B';
  ctx.font = '18px Georgia, serif';
  const lines = [
    'Ans 2(a): Contract of Indemnity & Minor Agreement',
    '1. Under Section 126 of Indian Contract Act 1872, a contract by a',
    '   minor is voidable at the option of minor.',
    '2. Case Law: In Mohori Bibee v. Dharmodas Ghose, minor had to',
    '   refund the loan amount to lender with 12% interest.',
    '3. Therefore in this case, Ramesh (aged 17) is personally liable',
    '   to pay Rs. 50,000 back from his personal salary.',
    '4. Working / Accounting Entry if paid:',
    '   Cash A/c  Dr.  50,000',
    '      To Ramesh A/c   50,000   (No narration written)',
  ];
  lines.forEach((line, idx) => {
    ctx.fillText(line, 116, 102 + idx * 34);
  });

  const dataUrl = canvas.toDataURL('image/png');
  return {
    fileName: 'sample-ca-answer-sheet.png',
    mimeType: 'image/png',
    dataBase64: dataUrl.replace(/^data:image\/png;base64,/, ''),
  };
}

function generateSampleCaDoubtQuestionPng(): StudioAttachmentInput {
  const canvas = document.createElement('canvas');
  canvas.width = 920;
  canvas.height = 460;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas unavailable');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 24, canvas.width - 56, canvas.height - 48);

  ctx.fillStyle = '#1E3A8A';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText('CA Intermediate - Direct Tax (PGBP Depreciation Doubt)', 54, 66);

  ctx.fillStyle = '#0F172A';
  ctx.font = '18px Georgia, serif';
  const lines = [
    'Q3. Mr. Arjun purchased Plant & Machinery worth Rs. 10,00,000 on',
    '    15th November 2025 and put it to use on 20th December 2025.',
    '    Opening WDV of the 15% block on 01.04.2025 was Rs. 4,00,000.',
    '    He also sold an old machine from the same block for Rs. 2,50,000.',
    '',
    '    Calculate allowable Normal Depreciation & Additional Depreciation',
    '    under Section 32 of the Income-tax Act, 1961 for A.Y. 2026-27',
    '    assuming he is engaged in manufacturing business (Normal Regime).',
  ];
  lines.forEach((line, idx) => {
    ctx.fillText(line, 54, 118 + idx * 36);
  });

  const dataUrl = canvas.toDataURL('image/png');
  return {
    fileName: 'sample-ca-doubt-question.png',
    mimeType: 'image/png',
    dataBase64: dataUrl.replace(/^data:image\/png;base64,/, ''),
  };
}

export function IcaiCheckerPanel() {
  const [attachments, setAttachments] = useState<AttachedPreview[]>([]);
  const [mode, setMode] = useState<DocumentAnalysisMode>('auto');
  const [caLevel, setCaLevel] = useState<CaExamLevel>('auto');
  const [language, setLanguage] = useState<DictionaryLanguage>('auto');
  const [promptText, setPromptText] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<IcaiCheckResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : '';
        const base64 = res.includes(',') ? res.split(',')[1] : res;
        resolve(base64);
      };
      reader.onerror = () => reject(new Error(`Failed to read ${file.name}.`));
      reader.readAsDataURL(file);
    });

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    setErrorMsg(null);
    const nextList = [...attachments];

    for (const file of fileList) {
      if (nextList.length >= 5) {
        setErrorMsg('You can attach up to 5 images/PDFs at a time.');
        break;
      }
      const mime = normalizeDocumentOrImageMime(file.type, file.name);
      if (!mime) {
        setErrorMsg(`Unsupported file "${file.name}". Upload a PDF or Image (JPG, PNG, WEBP).`);
        continue;
      }
      const currentTotal = nextList.reduce((acc, f) => acc + f.sizeBytes, 0);
      if (currentTotal + file.size > 18 * 1024 * 1024) {
        setErrorMsg('Total attached file size exceeds 18 MB.');
        break;
      }
      const dataBase64 = await readFileAsBase64(file);
      nextList.push({
        id: `${file.name}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fileName: file.name,
        mimeType: mime,
        dataBase64,
        sizeBytes: file.size,
      });
    }

    setAttachments(nextList);
  };

  const handleRemoveFile = (id: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const handleLoadSampleAnswer = () => {
    try {
      const sample = generateSampleCaAnswerSheetPng();
      const sizeBytes = Math.floor((sample.dataBase64.length * 3) / 4);
      setAttachments([
        {
          ...sample,
          id: `sample_${Date.now()}`,
          sizeBytes,
        },
      ]);
      setMode('strict_check');
      setCaLevel('foundation');
      setPromptText('Check this CA Foundation Business Laws answer strictly as ICAI Examiner for 5 marks and list every big and small mistake.');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate sample answer sheet.');
    }
  };

  const handleLoadSampleDoubt = () => {
    try {
      const sample = generateSampleCaDoubtQuestionPng();
      const sizeBytes = Math.floor((sample.dataBase64.length * 3) / 4);
      setAttachments([
        {
          ...sample,
          id: `sample_doubt_${Date.now()}`,
          sizeBytes,
        },
      ]);
      setMode('solve_read');
      setCaLevel('intermediate');
      setPromptText('Ye question solve krke doubt clear krdo — 180 days wala rule step-by-step working note ke saath samjhao.');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate sample doubt image.');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading || (attachments.length === 0 && !promptText.trim())) return;

    setLoading(true);
    setErrorMsg(null);
    setCopied(false);

    try {
      const resp = await fetch('/api/studio/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attachments: attachments.map(({ fileName, mimeType, dataBase64 }) => ({
            fileName,
            mimeType,
            dataBase64,
          })),
          promptText,
          mode,
          caLevel,
          language,
        }),
      });
      const data = (await resp.json()) as IcaiCheckResponse & { error?: string };
      if (!resp.ok || !data.report) {
        throw new Error(data.error || `Evaluation failed (HTTP ${resp.status})`);
      }
      setResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to evaluate document right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result?.report) return;
    await navigator.clipboard.writeText(result.report);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <section aria-label="ICAI Paper Checker and PDF Reader" className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-2.5 flex-1 min-w-0">
            <FileCheck2 className="w-4 h-4 text-blue-700 mt-1 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">
                ICAI Doubt Solver, PDF/Image Reader &amp; Strict Answer Checker
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload any question/doubt image or PDF to solve it step-by-step, OR upload an answer sheet (CA Foundation, Intermediate &amp; Final) for strict ICAI checking highlighting every major and minor mistake — verified with deep reasoning &amp; live Finance Act / Tax / Law amendment grounding.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0 self-start">
            <button
              type="button"
              onClick={handleLoadSampleDoubt}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              Sample: Doubt Question
            </button>
            <button
              type="button"
              onClick={handleLoadSampleAnswer}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              Sample: Answer Sheet
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="checker-mode-select" className="block text-xs font-medium text-slate-600 mb-1.5">
                Evaluation Mode
              </label>
              <select
                id="checker-mode-select"
                value={mode}
                onChange={(e) => setMode(e.target.value as DocumentAnalysisMode)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="auto">Auto (Solve Doubt or Check Answer)</option>
                <option value="solve_read">Solve Doubt / Question (Image &amp; PDF)</option>
                <option value="strict_check">Strict ICAI Examiner Check</option>
              </select>
            </div>

            <div>
              <label htmlFor="checker-level-select" className="block text-xs font-medium text-slate-600 mb-1.5">
                CA Specialization Level
              </label>
              <select
                id="checker-level-select"
                value={caLevel}
                onChange={(e) => setCaLevel(e.target.value as CaExamLevel)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="auto">Auto-Detect CA Level</option>
                <option value="foundation">CA Foundation</option>
                <option value="intermediate">CA Intermediate</option>
                <option value="final">CA Final</option>
              </select>
            </div>

            <div>
              <label htmlFor="checker-lang-select" className="block text-xs font-medium text-slate-600 mb-1.5">
                Reply Language
              </label>
              <select
                id="checker-lang-select"
                value={language}
                onChange={(e) => setLanguage(e.target.value as DictionaryLanguage)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="auto">Auto (Match Query)</option>
                <option value="english">English</option>
                <option value="hindi">Hindi (हिन्दी)</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </div>
          </div>

          <div className="border border-dashed border-slate-300 bg-slate-50 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                Attach Images (JPG, PNG, WEBP) or PDFs (up to 5 files, 18 MB total). You can also attach both a Question Paper and your Answer Sheet together.
              </div>
              <input
                ref={fileInputRef}
                id="checker-file-input"
                type="file"
                accept="image/*,application/pdf,.pdf"
                multiple
                onChange={(e) => void handleFileSelect(e)}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-blue-700" />
                <span>Upload Image / PDF</span>
              </button>
            </div>

            {attachments.length > 0 && (
              <ul className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg">
                {attachments.map((file) => (
                  <li key={file.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {file.mimeType === 'application/pdf' ? (
                        <FileText className="w-4 h-4 text-red-600 shrink-0" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-blue-700 shrink-0" />
                      )}
                      <span className="font-medium text-slate-900 truncate">{file.fileName}</span>
                      <span className="text-slate-400 shrink-0 font-mono">{formatFileSize(file.sizeBytes)}</span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${file.fileName}`}
                      onClick={() => handleRemoveFile(file.id)}
                      className="text-slate-400 hover:text-red-600 p-1 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <label htmlFor="checker-prompt-input" className="block text-xs font-medium text-slate-600 mb-1.5">
              Question / Checking Instructions (optional if file is self-explanatory)
            </label>
            <textarea
              id="checker-prompt-input"
              rows={3}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="e.g. 'Check Q2(a) strictly for 5 marks', 'Solve Question 3 in Hindi', or paste a typed CA answer here to check..."
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Telegram tip: Send any photo or PDF with <code className="font-mono text-slate-700">/solve</code> / <code className="font-mono text-slate-700">/doubt</code> (to solve) or <code className="font-mono text-slate-700">/check</code> (strict ICAI check).
            </p>
            <button
              type="submit"
              disabled={loading || (attachments.length === 0 && !promptText.trim())}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>{loading ? 'Analyzing...' : 'Solve / Check File'}</span>
            </button>
          </div>
        </form>
      </section>

      {errorMsg && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {loading && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">
          Analyzing attached pages like a strict ICAI examiner...
        </div>
      )}

      {!loading && result && (
        <section aria-label="ICAI Evaluation Report" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Evaluation &amp; Reading Report</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {MODE_LABELS[result.mode]} · {LEVEL_LABELS[result.caLevel]}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Report'}</span>
            </button>
          </div>
          <div className="p-6">
            <FormattedMarkdown text={result.report} />
          </div>
        </section>
      )}
    </div>
  );
}
