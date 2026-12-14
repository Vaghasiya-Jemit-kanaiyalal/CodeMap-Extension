import type { WebviewToExtensionMessage } from '../types/graph';

interface VsCodeApi {
  postMessage: (message: WebviewToExtensionMessage) => void;
  getState: <T>() => T | undefined;
  setState: <T>(state: T) => void;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

let cachedApi: VsCodeApi | null = null;

function getVsCodeApi(): VsCodeApi | null {
  if (cachedApi) {
    return cachedApi;
  }
  if (typeof window !== 'undefined' && typeof window.acquireVsCodeApi === 'function') {
    cachedApi = window.acquireVsCodeApi();
    return cachedApi;
  }
  return null;
}

export function isRunningInVsCode(): boolean {
  return getVsCodeApi() !== null;
}

export function postMessageToExtension(message: WebviewToExtensionMessage): void {
  const api = getVsCodeApi();
  if (api) {
    api.postMessage(message);
  }
}
