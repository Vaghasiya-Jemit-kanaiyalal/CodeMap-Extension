import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Trash2,
} from 'lucide-react';
import type { TraceEvent } from '../types/graph';

interface TimelineScrubberProps {
  traceIds: string[];
  selectedTraceId: string;
  steps: TraceEvent[];
  currentStepIndex: number;
  isPlaying: boolean;
  onSelectTrace: (traceId: string) => void;
  onStepChange: (index: number) => void;
  onTogglePlay: () => void;
  onClearTraces: () => void;
}

export function TimelineScrubber({
  traceIds,
  selectedTraceId,
  steps,
  currentStepIndex,
  isPlaying,
  onSelectTrace,
  onStepChange,
  onTogglePlay,
  onClearTraces,
}: TimelineScrubberProps) {
  if (steps.length === 0) {
    return null;
  }

  const safeIndex = Math.min(Math.max(currentStepIndex, 0), steps.length - 1);
  const current = steps[safeIndex];

  return (
    <div className="pointer-events-auto absolute bottom-3 left-1/2 z-20 w-[min(760px,calc(100%-2rem))] -translate-x-1/2 rounded-2xl border border-slate-700/80 bg-slate-950/95 p-3 shadow-2xl backdrop-blur">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
            title={isPlaying ? 'Pause replay' : 'Play trace replay'}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            disabled={safeIndex <= 0}
            onClick={() => onStepChange(safeIndex - 1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            title="Previous step"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={safeIndex >= steps.length - 1}
            onClick={() => onStepChange(safeIndex + 1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            title="Next step"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          <span className="text-xs font-medium text-slate-200">
            Step {safeIndex + 1} / {steps.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {traceIds.length > 1 && (
            <select
              value={selectedTraceId}
              onChange={(e) => onSelectTrace(e.target.value)}
              className="h-7 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-slate-200"
            >
              {traceIds.map((id, idx) => (
                <option key={id} value={id}>
                  Trace #{idx + 1} ({id.slice(0, 10)})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={onClearTraces}
            title="Clear recorded traces"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-slate-400 hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={steps.length - 1}
        value={safeIndex}
        onChange={(e) => onStepChange(Number(e.target.value))}
        className="mb-2 h-1.5 w-full cursor-pointer accent-emerald-400"
      />

      {current && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-[11px]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
              {current.stage}
            </span>
            <span className="truncate font-mono text-sky-300">{current.file}</span>
            <span className="truncate text-slate-300">&mdash; {current.label}</span>
          </div>
          {current.payloadPreview && (
            <code className="max-w-full truncate font-mono text-[10px] text-amber-300">
              {current.payloadPreview}
            </code>
          )}
        </div>
      )}
    </div>
  );
}
