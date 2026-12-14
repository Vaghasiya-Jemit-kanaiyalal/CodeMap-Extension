import {
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Loader2,
  Radio,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  FileExplanation,
  GraphEdgeData,
  GraphNodeData,
  SecurityFinding,
  TraceEvent,
} from '../types/graph';

interface InspectorDrawerProps {
  node: GraphNodeData;
  edges: GraphEdgeData[];
  explanation?: FileExplanation;
  explainLoading: boolean;
  explainError?: string;
  securityFindings: SecurityFinding[];
  traceEvents: TraceEvent[];
  onClose: () => void;
  onSelectNode: (relativePath: string) => void;
  onOpenFile: (relativePath: string, line?: number) => void;
  onExplainRole: (relativePath: string, forceRefresh?: boolean) => void;
}

export function InspectorDrawer({
  node,
  edges,
  explanation,
  explainLoading,
  explainError,
  securityFindings,
  traceEvents,
  onClose,
  onSelectNode,
  onOpenFile,
  onExplainRole,
}: InspectorDrawerProps) {
  const incoming = edges.filter((e) => e.target === node.relativePath).map((e) => e.source);
  const outgoing = edges.filter((e) => e.source === node.relativePath).map((e) => e.target);

  return (
    <aside className="flex h-full w-96 shrink-0 flex-col border-l border-slate-800 bg-slate-950 text-slate-100">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800 px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-slate-100">{node.label}</h2>
          <p className="truncate font-mono text-[11px] text-slate-400" title={node.relativePath}>
            {node.relativePath}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpenFile(node.relativePath)}
            title="Open in VS Code editor"
            className="rounded-md border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {/* AI Role Explanation (Lazy-Loaded) */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-sky-300">
              <Sparkles className="h-3.5 w-3.5" />
              AI Role Summary
            </span>
            <div className="flex items-center gap-1.5">
              {explanation && (
                <button
                  type="button"
                  disabled={explainLoading}
                  onClick={() => onExplainRole(node.relativePath, true)}
                  title="Regenerate bypassing cache"
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                >
                  <RotateCw className="h-2.5 w-2.5" />
                  Refresh
                </button>
              )}
              <button
                type="button"
                disabled={explainLoading}
                onClick={() => onExplainRole(node.relativePath, false)}
                className="inline-flex items-center gap-1 rounded-md bg-sky-500/20 px-2.5 py-1 text-[11px] font-medium text-sky-200 transition hover:bg-sky-500/30 disabled:opacity-50"
              >
                {explainLoading ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Explaining...
                  </>
                ) : (
                  'Explain Role'
                )}
              </button>
            </div>
          </div>

          {!explanation && !explainLoading && !explainError && (
            <p className="text-[11px] leading-relaxed text-slate-400">
              Click <span className="font-medium text-slate-200">Explain Role</span> to send only
              this file to your local Ollama or configured LLM and cache the summary locally.
            </p>
          )}

          {explainError && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-200">
              {explainError}
            </div>
          )}

          {explanation && (
            <div className="space-y-2.5 text-[11px] leading-relaxed">
              <p className="text-slate-200">{explanation.summary}</p>

              {explanation.inputsOutputs.length > 0 && (
                <div>
                  <div className="mb-1 font-semibold text-slate-300">Inputs &amp; Outputs</div>
                  <ul className="list-disc space-y-0.5 pl-4 text-slate-300">
                    {explanation.inputsOutputs.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-2">
                <div className="font-semibold text-rose-300">If Deleted</div>
                <p className="text-slate-300">{explanation.deleteImpact}</p>
              </div>

              <div className="flex items-center justify-between text-[10px] text-slate-500">
                <span>{explanation.provider}</span>
                <span>{explanation.cached ? 'Loaded from .codemap/cache.json' : 'Fresh'}</span>
              </div>
            </div>
          )}
        </section>

        {/* Security Findings for this file */}
        {securityFindings.length > 0 && (
          <section className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-3">
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              Security &amp; Leak Alerts ({securityFindings.length})
            </div>
            <div className="space-y-2">
              {securityFindings.map((finding) => (
                <button
                  key={finding.id}
                  type="button"
                  onClick={() => onOpenFile(finding.file, finding.line)}
                  className="block w-full rounded-lg border border-rose-500/30 bg-slate-900/90 p-2 text-left transition hover:border-rose-400"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-rose-200">{finding.title}</span>
                    <span className="font-mono text-[10px] text-slate-400">
                      L{finding.line}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-300">{finding.description}</p>
                  <p className="mt-1 text-[10px] text-emerald-300">Fix: {finding.fixHint}</p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Connections */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-3">
          <div className="mb-2 font-semibold text-slate-300">Connections</div>
          <div className="space-y-2.5 text-[11px]">
            <div>
              <div className="mb-1 text-slate-400">Called / Imported By ({incoming.length})</div>
              {incoming.length === 0 ? (
                <span className="text-slate-500">Entry point or unused</span>
              ) : (
                <div className="flex flex-col gap-1">
                  {incoming.map((src) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => onSelectNode(src)}
                      className="flex items-center gap-1.5 truncate rounded border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-left text-slate-300 hover:border-sky-500/50"
                    >
                      <ArrowRight className="h-3 w-3 shrink-0 text-slate-500" />
                      <span className="truncate">{src}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="mb-1 text-slate-400">Imports / Calls ({outgoing.length})</div>
              {outgoing.length === 0 ? (
                <span className="text-slate-500">Leaf module</span>
              ) : (
                <div className="flex flex-col gap-1">
                  {outgoing.map((dst) => (
                    <button
                      key={dst}
                      type="button"
                      onClick={() => onSelectNode(dst)}
                      className="flex items-center gap-1.5 truncate rounded border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-left text-slate-300 hover:border-sky-500/50"
                    >
                      <ArrowRight className="h-3 w-3 shrink-0 text-sky-400" />
                      <span className="truncate">{dst}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Live Trace / Data Lineage events for this file */}
        {traceEvents.length > 0 && (
          <section className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3">
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-emerald-300">
              <Radio className="h-3.5 w-3.5" />
              Data Lineage Events ({traceEvents.length})
            </div>
            <div className="space-y-1.5">
              {traceEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg border border-slate-800 bg-slate-900/90 p-2 text-[11px]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-emerald-200">{ev.label}</span>
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] uppercase text-emerald-300">
                      {ev.stage}
                    </span>
                  </div>
                  {ev.payloadPreview && (
                    <pre className="mt-1 overflow-x-auto font-mono text-[10px] text-slate-400">
                      {ev.payloadPreview}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
