import { Copy, Play, Radio, X } from 'lucide-react';
import { useState } from 'react';

interface TraceModalProps {
  wsUrl: string;
  httpUrl: string;
  onClose: () => void;
  onSimulateTrace: () => void;
}

export function TraceModal({
  wsUrl,
  httpUrl,
  onClose,
  onSimulateTrace,
}: TraceModalProps) {
  const [copied, setCopied] = useState(false);

  const snippet = `// CodeMap Express / Browser Trace Helper (${httpUrl})
export function traceStep(file, stage, label, payload) {
  fetch('${httpUrl}', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file, stage, label, payload })
  }).catch(() => {});
}`;

  const copySnippet = () => {
    void navigator.clipboard?.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 animate-pulse text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Live Runtime Tracer Active
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trace setup"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-3 text-xs text-slate-300">
          Send live execution &amp; data lineage events via WebSocket (
          <code className="text-emerald-300">{wsUrl}</code>) or HTTP POST (
          <code className="text-emerald-300">{httpUrl}</code>).
        </p>

        <div className="relative rounded-xl border border-slate-800 bg-slate-950 p-3">
          <button
            type="button"
            onClick={copySnippet}
            className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-800"
          >
            <Copy className="h-3 w-3" />
            {copied ? 'Copied' : 'Copy'}
          </button>
          <pre className="overflow-x-auto pr-16 font-mono text-[11px] leading-relaxed text-slate-300">
            {snippet}
          </pre>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">
            Want to preview data lineage right away?
          </span>
          <button
            type="button"
            onClick={() => {
              onSimulateTrace();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/30"
          >
            <Play className="h-3.5 w-3.5" />
            Simulate Auth Flow
          </button>
        </div>
      </div>
    </div>
  );
}
