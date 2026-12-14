import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import type { SecurityScanResult } from '../types/graph';

interface SecurityPanelProps {
  result: SecurityScanResult;
  onClose: () => void;
  onJumpToFinding: (file: string, line: number) => void;
}

const SEVERITY_BADGE = {
  critical: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
  high: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
  medium: 'bg-yellow-500/20 text-yellow-200 border-yellow-500/40',
};

export function SecurityPanel({
  result,
  onClose,
  onJumpToFinding,
}: SecurityPanelProps) {
  return (
    <section className="max-h-60 shrink-0 overflow-y-auto border-t border-slate-800 bg-slate-950/95 px-4 py-3 text-xs">
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          {result.findings.length > 0 ? (
            <ShieldAlert className="h-4 w-4 text-rose-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          )}
          <span className="font-semibold text-slate-100">
            Security &amp; Data Leak Report
          </span>
          <span className="text-slate-400">
            ({result.findings.length} issues across {result.scannedFiles} files)
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close security panel"
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {result.findings.length === 0 ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-emerald-200">
          No hardcoded secrets, exposed .env files, sensitive response leaks, or unprotected write
          routes detected.
        </div>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {result.findings.map((finding) => (
            <button
              key={finding.id}
              type="button"
              onClick={() => onJumpToFinding(finding.file, finding.line)}
              className="flex flex-col gap-1 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5 text-left transition hover:border-rose-500/50"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 truncate">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  <span className="truncate font-semibold text-slate-100">{finding.title}</span>
                </div>
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${SEVERITY_BADGE[finding.severity]}`}
                >
                  {finding.severity}
                </span>
              </div>

              <div className="font-mono text-[10px] text-slate-400">
                {finding.file}:{finding.line}
              </div>
              <p className="text-[11px] text-slate-300">{finding.description}</p>
              <p className="text-[10px] text-emerald-300">Fix: {finding.fixHint}</p>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
