import {
  Activity,
  Map as MapIcon,
  RefreshCw,
  Search,
  ShieldAlert,
  Square,
  Terminal,
} from 'lucide-react';

interface ToolbarProps {
  workspaceName: string;
  nodeCount: number;
  isPlaceholder?: boolean;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  traceActive: boolean;
  tracePort?: number;
  securityCount: number | null;
  isScanningSecurity: boolean;
  onRefresh: () => void;
  onToggleTrace: () => void;
  onOpenTraceSetup: () => void;
  onScanSecurity: () => void;
  onToggleSecurityPanel: () => void;
}

export function Toolbar({
  workspaceName,
  nodeCount,
  isPlaceholder,
  searchQuery,
  onSearchChange,
  traceActive,
  tracePort,
  securityCount,
  isScanningSecurity,
  onRefresh,
  onToggleTrace,
  onOpenTraceSetup,
  onScanSecurity,
  onToggleSecurityPanel,
}: ToolbarProps) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/95 px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
            <MapIcon className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-slate-100">
            CodeMap
          </span>
        </div>

        <span className="hidden truncate rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-xs text-slate-300 sm:inline">
          {workspaceName}
        </span>

        <span className="text-xs text-slate-500">{nodeCount} files</span>

        {isPlaceholder && (
          <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] text-sky-300">
            Preview Graph
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <div className="relative hidden md:block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter files or layers..."
            className="h-7 w-44 rounded-lg border border-slate-800 bg-slate-900 pl-8 pr-2.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-sky-500/60 focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={onRefresh}
          title="Rescan static AST dependency map"
          className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Refresh</span>
        </button>

        <button
          type="button"
          onClick={onToggleTrace}
          className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
            traceActive
              ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
          }`}
        >
          {traceActive ? (
            <>
              <Square className="h-3 w-3 fill-current" />
              Stop Trace ({tracePort})
            </>
          ) : (
            <>
              <Activity className="h-3.5 w-3.5" />
              Start Live Trace
            </>
          )}
        </button>

        {traceActive && (
          <button
            type="button"
            onClick={onOpenTraceSetup}
            title="Show instrumentation snippets & simulator"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2 text-xs font-medium text-cyan-300 transition hover:bg-cyan-500/20"
          >
            <Terminal className="h-3.5 w-3.5" />
            Hook
          </button>
        )}

        <button
          type="button"
          disabled={isScanningSecurity}
          onClick={onScanSecurity}
          className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          {isScanningSecurity ? 'Scanning...' : 'Scan Security & Leaks'}
        </button>

        {securityCount !== null && (
          <button
            type="button"
            onClick={onToggleSecurityPanel}
            className={`inline-flex h-7 items-center rounded-lg border px-2 text-xs font-semibold transition ${
              securityCount > 0
                ? 'border-rose-500/60 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
            }`}
          >
            {securityCount > 0 ? `${securityCount} Alerts` : '0 Leaks'}
          </button>
        )}
      </div>
    </header>
  );
}
