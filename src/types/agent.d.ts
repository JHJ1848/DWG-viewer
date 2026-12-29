/** The same document service handles UI, Web host and authorized native commands. */
export type DwgAgentScope = 'read' | 'view' | 'edit';
export interface DwgAgentRequest {
  /** Opaque, per-invocation IPC correlation key. */
  id: string;
  sessionId: string;
  scope: DwgAgentScope;
  operation: string;
  args: Record<string, unknown>;
  documentId?: string;
  expectedRevision?: string | number;
  requestId: string;
  /** Internal state and permissions check. Do not add to the operation history. */
  probe?: boolean;
  /** Decided by an isolated in-window view in the main process. Never accepted from MCP arguments. */
  approved?: boolean;
  /** Preflight failure to record without ever dispatching the operation. */
  bridgeError?: {code: string; message: string};
}

export type DwgAgentResult =
  | { ok: true; data: unknown }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export interface DwgAgentStatus {
  connected: boolean;
  paused?: boolean;
  windowId: string;
  scope?: DwgAgentScope;
  sessionId?: string;
  documentId?: string;
}

export interface DwgAgentBridge {
  onRequest(callback: (request: DwgAgentRequest) => void): () => void;
  onCancel(callback: (requestId: string) => void): () => void;
  respond(id: string, result: DwgAgentResult): void;
  status(): Promise<DwgAgentStatus>;
  showSession(): Promise<void>;
  onStatus(callback: (status: DwgAgentStatus) => void): () => void;
  /** Bind the first open drawing and revoke the grant on a subsequent change. */
  documentChanged(documentId: string | null): void;
  revoke(): Promise<void>;
}

declare global {
  interface Window {
    dwgAgent?: DwgAgentBridge;
  }
}
