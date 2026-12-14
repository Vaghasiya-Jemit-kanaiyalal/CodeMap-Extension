import { useCallback, useEffect, useMemo, useState } from 'react';
import { Canvas } from './components/Canvas';
import { InspectorDrawer } from './components/InspectorDrawer';
import { SecurityPanel } from './components/SecurityPanel';
import { TimelineScrubber } from './components/TimelineScrubber';
import { Toolbar } from './components/Toolbar';
import { TraceModal } from './components/TraceModal';
import type {
  ExtensionToWebviewMessage,
  FileExplanation,
  GraphPayload,
  SecurityFinding,
  SecurityScanResult,
  TraceEvent,
} from './types/graph';
import { buildLayeredFlowElements } from './utils/layout';
import { isRunningInVsCode, postMessageToExtension } from './utils/vscode';

const DEV_FALLBACK_GRAPH: GraphPayload = {
  workspaceName: 'local-browser-preview',
  isPlaceholder: true,
  nodes: [
    {
      id: 'src/components/LoginForm.tsx',
      label: 'LoginForm.tsx',
      relativePath: 'src/components/LoginForm.tsx',
      layer: 'client',
      importsCount: 1,
      exportsCount: 1,
    },
    {
      id: 'src/routes/api/login.ts',
      label: 'login.ts',
      relativePath: 'src/routes/api/login.ts',
      layer: 'api',
      importsCount: 1,
      exportsCount: 1,
    },
    {
      id: 'src/services/authService.ts',
      label: 'authService.ts',
      relativePath: 'src/services/authService.ts',
      layer: 'logic',
      importsCount: 1,
      exportsCount: 2,
    },
    {
      id: 'src/models/User.ts',
      label: 'User.ts',
      relativePath: 'src/models/User.ts',
      layer: 'data',
      importsCount: 0,
      exportsCount: 1,
    },
  ],
  edges: [
    {
      id: 'e-1',
      source: 'src/components/LoginForm.tsx',
      target: 'src/routes/api/login.ts',
      label: 'POST /api/login',
    },
    {
      id: 'e-2',
      source: 'src/routes/api/login.ts',
      target: 'src/services/authService.ts',
      label: 'verifyUser',
    },
    {
      id: 'e-3',
      source: 'src/services/authService.ts',
      target: 'src/models/User.ts',
      label: 'findOne',
    },
  ],
};

export function App() {
  const [graph, setGraph] = useState<GraphPayload>(() =>
    isRunningInVsCode()
      ? { workspaceName: 'Loading workspace...', nodes: [], edges: [] }
      : DEV_FALLBACK_GRAPH
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);

  // Day 3: On-demand AI explanations keyed by relativePath
  const [explanations, setExplanations] = useState<Record<string, FileExplanation>>({});
  const [explainLoadingFile, setExplainLoadingFile] = useState<string | null>(null);
  const [explainErrors, setExplainErrors] = useState<Record<string, string>>({});

  // Day 4 & 6: Live trace state + timeline replay
  const [traceStatus, setTraceStatus] = useState<{
    active: boolean;
    port?: number;
    wsUrl?: string;
    httpUrl?: string;
  }>({ active: false });
  const [showTraceModal, setShowTraceModal] = useState(false);
  const [traceEvents, setTraceEvents] = useState<TraceEvent[]>([]);
  const [selectedTraceId, setSelectedTraceId] = useState<string>('');
  const [stepIndex, setStepIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);

  // Day 5: Lazy security scan state
  const [isScanningSecurity, setIsScanningSecurity] = useState(false);
  const [securityResult, setSecurityResult] = useState<SecurityScanResult | null>(null);
  const [showSecurityPanel, setShowSecurityPanel] = useState(false);

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtensionToWebviewMessage>) => {
      const message = event.data;
      if (!message) {
        return;
      }

      switch (message.type) {
        case 'graph:init':
          setGraph(message.payload);
          break;

        case 'ai:explainResult':
          setExplanations((prev) => ({
            ...prev,
            [message.payload.relativePath]: message.payload,
          }));
          setExplainErrors((prev) => {
            const next = { ...prev };
            delete next[message.payload.relativePath];
            return next;
          });
          setExplainLoadingFile((cur) =>
            cur === message.payload.relativePath ? null : cur
          );
          break;

        case 'ai:explainError':
          setExplainErrors((prev) => ({
            ...prev,
            [message.payload.relativePath]: message.payload.message,
          }));
          setExplainLoadingFile((cur) =>
            cur === message.payload.relativePath ? null : cur
          );
          break;

        case 'trace:status':
          setTraceStatus(message.payload);
          if (message.payload.active) {
            setShowTraceModal(true);
          }
          break;

        case 'trace:event':
          setTraceEvents((prev) => {
            const next = [...prev, message.payload];
            const traceStepCount = next.filter(
              (ev) => ev.traceId === message.payload.traceId
            ).length;
            setStepIndex(traceStepCount - 1);
            return next;
          });
          setSelectedTraceId(message.payload.traceId);
          setIsPlaying(false);
          break;

        case 'security:result':
          setSecurityResult(message.payload);
          setIsScanningSecurity(false);
          setShowSecurityPanel(true);
          break;

        case 'status:info':
          setIsScanningSecurity(false);
          break;
      }
    };

    window.addEventListener('message', onMessage);
    postMessageToExtension({ type: 'webview:ready' });

    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, []);

  const traceIds = useMemo(() => {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const ev of traceEvents) {
      if (!seen.has(ev.traceId)) {
        seen.add(ev.traceId);
        ids.push(ev.traceId);
      }
    }
    return ids;
  }, [traceEvents]);

  const activeTraceSteps = useMemo(() => {
    const targetId = selectedTraceId || traceIds[traceIds.length - 1] || '';
    return traceEvents.filter((ev) => ev.traceId === targetId);
  }, [traceEvents, selectedTraceId, traceIds]);

  // Replay timer when Play is active
  useEffect(() => {
    if (!isPlaying || activeTraceSteps.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setStepIndex((prev) => {
        if (prev >= activeTraceSteps.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 750);
    return () => window.clearInterval(timer);
  }, [isPlaying, activeTraceSteps.length]);

  const findingsByFile = useMemo(() => {
    const map = new Map<string, SecurityFinding[]>();
    if (!securityResult) {
      return map;
    }
    for (const f of securityResult.findings) {
      const list = map.get(f.file) ?? [];
      list.push(f);
      map.set(f.file, list);
    }
    return map;
  }, [securityResult]);

  const { nodes, edges } = useMemo(
    () =>
      buildLayeredFlowElements(graph, {
        searchQuery,
        findingsByFile,
        activeTraceSteps,
        currentStepIndex: stepIndex,
      }),
    [graph, searchQuery, findingsByFile, activeTraceSteps, stepIndex]
  );

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.relativePath === selectedFile) ?? null,
    [graph.nodes, selectedFile]
  );

  const handleToggleTrace = useCallback(() => {
    if (traceStatus.active) {
      postMessageToExtension({ type: 'trace:stop' });
    } else {
      postMessageToExtension({ type: 'trace:start' });
    }
  }, [traceStatus.active]);

  const handleScanSecurity = useCallback(() => {
    setIsScanningSecurity(true);
    postMessageToExtension({ type: 'security:scan' });
  }, []);

  const handleExplainRole = useCallback((relativePath: string, forceRefresh?: boolean) => {
    setExplainLoadingFile(relativePath);
    postMessageToExtension({
      type: 'ai:explain',
      payload: { relativePath, forceRefresh },
    });
  }, []);

  const handleOpenFile = useCallback((relativePath: string, line?: number) => {
    postMessageToExtension({
      type: 'node:openFile',
      payload: { relativePath, line },
    });
  }, []);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <Toolbar
        workspaceName={graph.workspaceName}
        nodeCount={graph.nodes.length}
        isPlaceholder={graph.isPlaceholder}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        traceActive={traceStatus.active}
        tracePort={traceStatus.port}
        securityCount={securityResult ? securityResult.findings.length : null}
        isScanningSecurity={isScanningSecurity}
        onRefresh={() => postMessageToExtension({ type: 'graph:refresh' })}
        onToggleTrace={handleToggleTrace}
        onOpenTraceSetup={() => setShowTraceModal(true)}
        onScanSecurity={handleScanSecurity}
        onToggleSecurityPanel={() => setShowSecurityPanel((prev) => !prev)}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Canvas
            initialNodes={nodes}
            initialEdges={edges}
            onNodeClick={(nodeData) => setSelectedFile(nodeData.relativePath)}
            onNodeDoubleClick={(nodeData) => handleOpenFile(nodeData.relativePath)}
          >
            <TimelineScrubber
              traceIds={traceIds}
              selectedTraceId={selectedTraceId || traceIds[traceIds.length - 1] || ''}
              steps={activeTraceSteps}
              currentStepIndex={stepIndex}
              isPlaying={isPlaying}
              onSelectTrace={(id) => {
                setSelectedTraceId(id);
                setIsPlaying(false);
                setStepIndex(0);
              }}
              onStepChange={(idx) => {
                setIsPlaying(false);
                setStepIndex(idx);
              }}
              onTogglePlay={() => {
                if (stepIndex >= activeTraceSteps.length - 1) {
                  setStepIndex(0);
                }
                setIsPlaying((prev) => !prev);
              }}
              onClearTraces={() => {
                setTraceEvents([]);
                setSelectedTraceId('');
                setStepIndex(-1);
                setIsPlaying(false);
              }}
            />
          </Canvas>

          {showSecurityPanel && securityResult && (
            <SecurityPanel
              result={securityResult}
              onClose={() => setShowSecurityPanel(false)}
              onJumpToFinding={handleOpenFile}
            />
          )}
        </div>

        {selectedNode && (
          <InspectorDrawer
            node={selectedNode}
            edges={graph.edges}
            explanation={explanations[selectedNode.relativePath]}
            explainLoading={explainLoadingFile === selectedNode.relativePath}
            explainError={explainErrors[selectedNode.relativePath]}
            securityFindings={findingsByFile.get(selectedNode.relativePath) ?? []}
            traceEvents={traceEvents.filter((ev) => ev.file === selectedNode.relativePath)}
            onClose={() => setSelectedFile(null)}
            onSelectNode={(path) => setSelectedFile(path)}
            onOpenFile={handleOpenFile}
            onExplainRole={handleExplainRole}
          />
        )}
      </div>

      {showTraceModal && traceStatus.wsUrl && traceStatus.httpUrl && (
        <TraceModal
          wsUrl={traceStatus.wsUrl}
          httpUrl={traceStatus.httpUrl}
          onClose={() => setShowTraceModal(false)}
          onSimulateTrace={() => postMessageToExtension({ type: 'trace:simulate' })}
        />
      )}
    </div>
  );
}

export default App;
