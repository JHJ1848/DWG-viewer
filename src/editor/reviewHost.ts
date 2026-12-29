import type { ReviewIssue } from './model';

/** The business host authenticates the user. Never place credentials in this object. */
export interface ReviewSession {
  sessionId: string;
  fileRef: string;
  fileName: string;
  revision: string;
  sourceSha256: string;
  actor: string;
  role: 'inspector' | 'reviewer';
  canEdit: false;
}

export function isReviewFrame() {
  return window.parent !== window && new URLSearchParams(location.search).get('reviewHost') === '1';
}

interface ReviewBinding {
  origins: Set<string>;
  open(session: ReviewSession, bytes: ArrayBuffer): Promise<boolean>;
  invoke(operation: string, args: Record<string, any>): Promise<unknown>;
  revoke(): void;
}

const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 256;
function validSession(value: ReviewSession) {
  return value && [value.sessionId, value.fileRef, value.fileName, value.revision, value.actor].every(text)
    && /\.dwg$/i.test(value.fileName) && /^[a-f0-9]{64}$/.test(value.sourceSha256) && value.canEdit === false
    && (value.role === 'inspector' || value.role === 'reviewer');
}

function matches(issue: ReviewIssue, session: ReviewSession) {
  return issue && text(issue.id) && issue.fileRef === session.fileRef && issue.revision === session.revision
    && text(issue.layout) && text(issue.units) && text(issue.title) && text(issue.author)
    && typeof issue.note === 'string' && Array.isArray(issue.bounds) && issue.bounds.length === 4
    && issue.bounds.every(Number.isFinite) && issue.bounds[0] < issue.bounds[2] && issue.bounds[1] < issue.bounds[3]
    && ['pending', 'rejected', 'confirmed'].includes(issue.status) && Array.isArray(issue.log)
    && issue.log.every(row => row && text(row.actor) && text(row.at) && text(row.action));
}

let publish: ((issue: ReviewIssue) => Promise<void>) | undefined;

/** Standalone use never sends issue details to a parent window. */
export async function notifyReviewHost(operation: 'review.changed', issue: ReviewIssue) {
  if (!isReviewFrame()) return;
  if (!publish || operation !== 'review.changed') throw new Error('REVIEW_UNAVAILABLE');
  await publish(issue);
}

/** One frame, one approved parent origin, one document grant. Reopen by replacing the frame. */
export function bindReviewHost({ origins, open, invoke, revoke }: ReviewBinding) {
  if (!isReviewFrame()) return () => {};
  const channel = crypto.randomUUID();
  let origin = '';
  let session: ReviewSession | undefined;
  let closed = false;
  let ready = false;
  let ids = new Set<string>();
  const pending = new Map<string, { resolve(): void; reject(error: Error): void }>();
  function send(type: string, body: Record<string, unknown> = {}) {
    if (origin && !closed) window.parent.postMessage({ type, channel, sessionId: session?.sessionId, ...body }, origin);
  }
  function close(reason?: string) {
    if (closed) return;
    if (reason) send('DWG_REVIEW_CLOSED', { reason });
    closed = true;
    window.removeEventListener('message', receive);
    publish = undefined;
    for (const entry of pending.values()) entry.reject(new Error(reason || 'REVIEW_CLOSED'));
    pending.clear();
    ids.clear();
    if (reason) revoke();
  }
  async function receive(event: MessageEvent) {
    if (closed || event.source !== window.parent || event.origin === 'null' || !origins.has(event.origin)) return;
    const data = event.data;
    if (!data || data.channel !== channel || (origin && event.origin !== origin)) return;
    if (!session) {
      if (data.type !== 'DWG_REVIEW_OPEN') return;
      origin = event.origin;
      if (!validSession(data.session) || !(data.buffer instanceof ArrayBuffer) ||
          !Array.isArray(data.issues) || !data.issues.every((i: ReviewIssue) => matches(i, data.session))) {
        close('INVALID_GRANT');
        return;
      }
      session = Object.freeze(data.session as ReviewSession);
      ids = new Set(data.issues.map((i: ReviewIssue) => i.id));
      if (ids.size !== data.issues.length) return close('DUPLICATE_ISSUE');
      try {
        const hash = await crypto.subtle.digest('SHA-256', data.buffer);
        if (closed) return;
        if (Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('') !== session.sourceSha256) {
          return close('VERSION_CONFLICT');
        }
        const ok = await open(session, data.buffer);
        if (closed) return;
        if (!ok) return close('OPEN_FAILED');
        await invoke('review.import', { issues: data.issues });
        if (closed) return;
        publish = issue => new Promise<void>((resolve, reject) => {
          if (closed || !session || !matches(issue, session)) return reject(new Error('REVIEW_MISMATCH'));
          const requestId = crypto.randomUUID();
          const timer = window.setTimeout(() => close('HOST_TIMEOUT'), 15000);
          pending.set(requestId, {
            resolve() { clearTimeout(timer); ids.add(issue.id); resolve(); },
            reject(err) { clearTimeout(timer); reject(err); },
          });
          send('DWG_REVIEW_CHANGED', { requestId, issue });
        });
        ready = true;
        send('DWG_REVIEW_OPENED');
      } catch {
        close('OPEN_FAILED');
      }
      return;
    }
    if (data.sessionId !== session.sessionId) return;
    if (data.type === 'DWG_REVIEW_REVOKE') return close('REVOKED');
    if (!ready) return;
    if (data.type === 'DWG_REVIEW_ACK') {
      const entry = pending.get(data.requestId);
      if (!entry) return;
      if (data.ok !== true) return close('SAVE_REJECTED');
      pending.delete(data.requestId);
      entry.resolve();
    } else if (data.type === 'DWG_REVIEW_FOCUS' && text(data.requestId)) {
      const reply = (ok: boolean) => send('DWG_REVIEW_FOCUSED', { requestId: data.requestId, ok });
      if (data.revision !== session.revision || data.fileRef !== session.fileRef || !ids.has(data.id)) {
        return reply(false);
      }
      try {
        await invoke('review.focus', { id: data.id });
        reply(true);
      } catch { reply(false); }
    }
  }
  window.addEventListener('message', receive);
  for (const allowed of origins) {
    if (/^https?:\/\//.test(allowed)) {
      window.parent.postMessage({ type: 'DWG_REVIEW_READY', channel }, allowed);
    }
  }
  return () => close();
}
