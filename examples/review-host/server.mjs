// Local-only business host. No project directories, provider credentials or real users.
import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = fileURLToPath(new URL('.', import.meta.url));
const web = path.resolve(here, '../../dist');
const port = Number(process.env.REVIEW_HOST_PORT || 5196);
const origin = 'http://127.0.0.1:' + port;
const app = express();
const fileRef = 'project-dining-01';
const fileName = 'canteen.dwg';
const revision = 'R03';
const actors = { inspector: '林宁', reviewer: '陈宇' };
const source = readFileSync(path.resolve(here, '../../public/samples/canteen.dwg'));
// The sample issue is anchored to these exact bytes. A replacement with the same name is a different revision.
const sourceSha256 = '818f54cd3b413ce3ab00a6aa849bc29cd8cc8581a39fc31a723691f40141fdbc';
const matchesPinnedVersion = createHash('sha256').update(source).digest('hex') === sourceSha256;
if (!existsSync(path.join(web, 'index.html'))) throw new Error('请先在仓库根目录执行 npm run build');

const example = {
  id: randomUUID(), fileRef, revision, layout: 'Model', units: 'mm',
  bounds: [17300, 20200, 21800, 24300], title: '北侧入口台阶',
  note: '核对入口台阶与平台中心线，确认定位无误后交回复核结果。',
  author: actors.inspector, status: 'pending',
  log: [{ actor: actors.inspector, action: 'pending', at: new Date().toISOString() }],
};
const records = new Map([[example.id, example]]);
const grants = new Map();
const grantLifetime = 30 * 60 * 1000;
setInterval(() => {
  for (const [key, grant] of grants) if (grant.until <= Date.now()) grants.delete(key);
}, 60_000).unref();

const deny = (res, error, status = 403) => res.status(status).json({ error });
app.disable('x-powered-by');
app.use((req, res, next) => {
  if (req.headers.host !== '127.0.0.1:' + port) return deny(res, 'BAD_ORIGIN');
  res.set({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
    // Embind generates JS wrappers at runtime. Restrict that permission to the dedicated parser worker.
    'Content-Security-Policy': /^\/assets\/libredwgParserWorker[-\w]*\.js$/.test(req.path)
      ? "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self'; worker-src 'none'"
      : req.path.startsWith('/review-host/')
      ? "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
      : "default-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:",
  });
  next();
});
app.use('/review-host/api', (req, res, next) => {
  if (req.method !== 'POST' || req.get('origin') !== origin || !req.is('application/json')) {
    return deny(res, 'BAD_ORIGIN');
  }
  next();
}, express.json({ limit: '128kb' }));

// Only this endpoint simulates sign-in. Replace it with the host's identity provider.
app.post('/review-host/api/grant', (req, res) => {
  const role = req.body?.role;
  if (role !== 'inspector' && role !== 'reviewer') return deny(res, 'DENIED');
  if (!matchesPinnedVersion || req.body.revision !== revision || req.body.fileRef !== fileRef) {
    return deny(res, 'VERSION_CONFLICT', 409);
  }
  const key = randomUUID();
  const session = { sessionId: randomUUID(), fileName, fileRef, revision, sourceSha256, role, actor: actors[role], canEdit: false };
  grants.set(key, { session, until: Date.now() + grantLifetime });
  res.json({ key, session, expiresIn: grantLifetime, issues: [...records.values()] });
});

app.use('/review-host/api', (req, res, next) => {
  const key = req.get('X-Review-Ticket');
  const grant = grants.get(key);
  if (!grant || grant.until <= Date.now() || req.body?.sessionId !== grant.session.sessionId) {
    return deny(res, 'REVOKED');
  }
  if (req.body.fileRef !== fileRef || req.body.revision !== revision) return deny(res, 'VERSION_CONFLICT', 409);
  res.locals.key = key;
  res.locals.session = grant.session;
  next();
});

app.post('/review-host/api/revoke', (_req, res) => {
  grants.delete(res.locals.key);
  res.json({ revoked: true });
});
app.post('/review-host/api/content', (_req, res) => res.type('application/octet-stream').send(source));
app.post('/review-host/api/focus', (req, res) => {
  const issue = records.get(req.body.id);
  if (!issue || issue.fileRef !== fileRef || issue.revision !== revision) return deny(res, 'UNKNOWN_ISSUE', 404);
  if (issue.log.length !== req.body.version) return deny(res, 'STALE_ISSUE', 409);
  res.json({ id: issue.id, fileRef, revision });
});
const text = (s, max = 256) => typeof s === 'string' && !!s.trim() && s.length <= max;
app.post('/review-host/api/change', (req, res) => {
  const { actor, role } = res.locals.session;
  const i = req.body.issue;
  if (!i || !text(i.id) || i.fileRef !== fileRef || i.revision !== revision || !Array.isArray(i.log)
      || !Array.isArray(i.bounds) || i.bounds.length !== 4 || !i.bounds.every(Number.isFinite)
      || i.bounds[0] >= i.bounds[2] || i.bounds[1] >= i.bounds[3]
      || !text(i.title) || typeof i.note !== 'string' || i.note.length > 4000 || !text(i.layout) || !text(i.units)) {
    return deny(res, 'INVALID_ISSUE', 400);
  }
  const previous = records.get(i.id);
  if (!isDeepStrictEqual(i.log.slice(0, -1), previous?.log ?? [])) return deny(res, 'STALE_ISSUE', 409);
  const row = i.log.at(-1);
  if (row?.actor !== actor || row.action !== i.status || !text(row.at) || !Number.isFinite(Date.parse(row.at))
      || (i.status === 'rejected' && !text(row.comment, 1500))
      || (row.comment != null && (typeof row.comment !== 'string' || row.comment.length > 4000))) {
    return deny(res, 'INVALID_LOG', 400);
  }
  const submit = role === 'inspector' && (!previous || previous.status === 'rejected') &&
    i.status === 'pending' && i.author === actor && (!previous || previous.author === actor);
  const review = role === 'reviewer' && previous?.status === 'pending' && previous.author !== actor &&
    (i.status === 'confirmed' || i.status === 'rejected') && previous.author === i.author;
  if (!submit && !review) return deny(res, 'ROLE_DENIED');
  const { id, layout, units, bounds, title, note, author, status } = i;
  const details = { id, fileRef, revision, layout, units, bounds, title, note, author };
  if (review && !Object.entries(details).every(([field, val]) => isDeepStrictEqual(previous[field], val))) {
    return deny(res, 'ISSUE_CHANGED', 409);
  }
  const log = [...(previous?.log ?? []), { actor, at: row.at, action: row.action }];
  if (row.comment != null) log.at(-1).comment = row.comment;
  const record = { ...details, status, log };
  records.set(id, record);
  res.json({ issue: record });
});

// Never expose the repository, the sample directory, or the viewer's workspace/cache APIs.
app.get('/review-host/', (_, res) => res.sendFile(path.join(here, 'index.html')));
for (const name of ['host.js', 'host.css']) {
  app.get('/review-host/' + name, (_, res) => res.sendFile(path.join(here, name)));
}
app.get('/', (req, res) => req.query.reviewHost === '1'
  ? res.sendFile(path.join(web, 'index.html')) : res.redirect('/review-host/'));
for (const dir of ['assets', 'fonts', 'icons', 'templates', 'wasm', 'workers']) {
  app.use('/' + dir, express.static(path.join(web, dir), { index: false, redirect: false, cacheControl: false }));
}
for (const name of ['favicon.ico', 'logo.jpg', 'logo.png']) app.get('/' + name, (_, res) => res.sendFile(path.join(web, name)));
app.use((_, res) => deny(res, 'NOT_FOUND', 404));
app.use((err, _req, res, _next) => deny(res, 'REQUEST_FAILED', err.status || 500));
app.listen(port, '127.0.0.1', () => console.log('Review host  ' + origin + '/review-host/'));
