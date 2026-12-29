// The viewer receives only the current grant's public metadata and authorized DWG bytes.
const node = id => document.getElementById(id);
const role = node('role'), revision = node('revision'), issues = node('issue'), stage = node('stage');
const fileRef = 'project-dining-01';
const origin = location.origin;
let active = null;
let generation = 0;
let selectedId;
const en = localStorage.getItem('dwg-viewer.language') === 'en';
const tr = (zh, english) => en ? english : zh;
if (en) {
  document.documentElement.lang = 'en';
  document.title = 'Canteen · Drawing review';
  document.querySelector('h1').lastChild.textContent = 'Drawing review';
  document.querySelector('.subject').textContent = 'Canteen';
  document.querySelector('.tag').textContent = 'Local demo';
  role.options[0].textContent = 'Reviewer · Chen Yu';
  role.options[1].textContent = 'Inspector · Lin Ning';
  revision.options[0].textContent = 'R03 · Pinned version';
  revision.options[1].textContent = 'R04 · Version test';
  node('focus').lastChild.textContent = 'Locate';
  for (const [element, description] of [[role, 'Demo role'], [revision, 'Source version'], [issues, 'Issue'],
    [node('revoke'), 'Revoke access'], [node('refresh'), 'Reload drawing and sync issues']]) {
    element.title = description;
    element.setAttribute('aria-label', description);
  }
}
const messages = en ? {
  VERSION_CONFLICT: ['Source version changed', 'This issue is pinned to R03. R04 was not loaded and the old location was not applied.', 'Return to R03'],
  SOURCE_MISMATCH: ['Drawing does not match R03', 'The file bytes do not match the signed-off revision. Verify the original file.', 'Try again'],
  REVOKED: ['Access revoked', 'The drawing and issue list have been closed.', 'Authorize again'],
  TIMEOUT: ['Viewer unavailable', 'Check that the viewer supports work orders and WebGL is enabled.', 'Try again'],
  OPEN_FAILED: ['Unable to open', 'Verify the drawing and issue data.', 'Try again'],
  SAVE_REJECTED: ['Update rejected', 'Check your role and refresh the latest issue status.', 'Sync issues'],
  STALE_ISSUE: ['Issue changed', 'Another person updated the issue. Sync it before continuing.', 'Sync issues'],
} : {
  VERSION_CONFLICT: ['图纸版本已变化', '这条工单记录在 R03。当前选择了 R04，未读取图纸，也未套用旧位置。', '回到 R03'],
  SOURCE_MISMATCH: ['图纸与 R03 不一致', '文件内容与工单记录不符，请核对原始版本。', '重新检查'],
  REVOKED: ['访问权限已收回', '图纸和问题列表已关闭。重新授权后才能继续。', '重新授权'],
  TIMEOUT: ['预览器未就绪', '请确认已构建支持工单的预览器，并检查浏览器 WebGL 支持。', '重新打开'],
  OPEN_FAILED: ['无法打开图纸', '图纸或工单记录未能通过验证，请重新取图。', '重新打开'],
  SAVE_REJECTED: ['工单更新未保存', '请重新读取工单，检查身份和最新的问题状态。', '同步工单'],
  STALE_ISSUE: ['已有新的处理记录', '另一位人员更新了工单。同步后再继续，避免覆盖他人的处理结果。', '同步工单'],
};
function status(message, kind) {
  node('online').textContent = message;
  node('online').toggleAttribute('data-ready', kind === 'ok');
  node('online').toggleAttribute('data-alert', kind === 'alert');
}
function notice(title, detail = '', retry = '') {
  node('headline').textContent = title;
  node('detail').textContent = detail;
  node('retry').textContent = retry;
  node('retry').hidden = !retry;
  node('notice').hidden = false;
}
async function api(endpoint, grant, data = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const session = grant?.session;
  if (grant) headers['X-Review-Ticket'] = grant.key;
  const body = JSON.stringify({
    sessionId: session?.sessionId, fileRef, revision: session?.revision || revision.value, ...data,
  });
  const response = await fetch('/review-host/api/' + endpoint, {
    method: 'POST', headers, body, cache: 'no-store', keepalive: endpoint === 'revoke',
  });
  if (!response.ok) throw new Error((await response.json()).error);
  return endpoint === 'content' ? response.arrayBuffer() : response.json();
}
function post(grant, type, fields = {}, transfer = []) {
  if (grant !== active || !grant.frame?.contentWindow || !grant.channel) return;
  grant.frame.contentWindow.postMessage({
    type, channel: grant.channel, sessionId: grant.session.sessionId, ...fields,
  }, origin, transfer);
}
function stop() {
  const old = active;
  generation++;
  if (old) {
    clearTimeout(old.timeout);
    clearTimeout(old.expiration);
    post(old, 'DWG_REVIEW_REVOKE');
    active = null;
    void api('revoke', old).catch(() => {});
  }
  stage.replaceChildren();
  issues.replaceChildren();
  issues.disabled = node('focus').disabled = node('revoke').disabled = true;
}
function blocked(reason) {
  if (reason === 'VERSION_CONFLICT' && revision.value === 'R03') reason = 'SOURCE_MISMATCH';
  stop();
  status(tr('已停止访问', 'Access stopped'), 'alert');
  notice(...(messages[reason] ?? messages[reason === 'ROLE_DENIED' ? 'SAVE_REJECTED' : 'OPEN_FAILED']));
}
function refreshList(grant, chosen) {
  const names = en ? { pending: 'Pending', confirmed: 'Confirmed', rejected: 'Returned' }
    : { pending: '待复核', confirmed: '已复核', rejected: '已退回' };
  issues.replaceChildren(...grant.issues.map(i => new Option(names[i.status] + '　' + i.title, i.id)));
  if (grant.issues.some(i => i.id === chosen)) issues.value = chosen;
  selectedId = issues.value;
  issues.disabled = node('focus').disabled = !selectedId;
}
async function focusIssue() {
  const grant = active;
  if (!grant?.ready) return;
  selectedId = issues.value;
  const current = grant.issues.find(issue => issue.id === selectedId);
  if (!current) return;
  const requestId = grant.target = crypto.randomUUID();
  status(tr('核对位置', 'Checking location'));
  try {
    const record = await api('focus', grant, { id: current.id, version: current.log.length });
    if (grant === active && requestId === grant.target) post(grant, 'DWG_REVIEW_FOCUS', { ...record, requestId });
  } catch (e) {
    if (grant === active && requestId === grant.target) blocked(e.message);
  }
}
async function open() {
  stop();
  const attempt = generation;
  status(tr('连接中', 'Connecting'));
  notice(tr('正在打开工单', 'Opening work order'), tr('正在核对图纸版本与访问权限。', 'Checking source version and access.'));
  try {
    const grant = await api('grant', null, { role: role.value });
    if (attempt !== generation) {
      void api('revoke', grant).catch(() => {});
      return;
    }
    active = grant;
    grant.expiration = setTimeout(() => { if (active === grant) blocked('REVOKED'); }, grant.expiresIn);
    node('revoke').disabled = false;
    const frame = grant.frame = document.createElement('iframe');
    frame.title = tr('成果图纸复核', 'Review workspace');
    frame.src = origin + '/?reviewHost=1';
    grant.timeout = setTimeout(() => { if (active === grant) blocked('TIMEOUT'); }, 90000);
    stage.append(frame);
    setTimeout(() => {
      if (active === grant && !grant.channel) blocked('TIMEOUT');
    }, 18000);
  } catch (e) {
    if (attempt === generation) blocked(e.message);
  }
}
window.addEventListener('message', async event => {
  const grant = active;
  if (!grant || event.origin !== origin || event.source !== grant.frame.contentWindow) return;
  const data = event.data;
  if (!data || typeof data.channel !== 'string' || !data.channel) return;
  try {
    if (data.type === 'DWG_REVIEW_READY' && !grant.channel) {
      grant.channel = data.channel;
      const buffer = await api('content', grant);
      if (grant !== active) return;
      post(grant, 'DWG_REVIEW_OPEN', { session: grant.session, issues: grant.issues, buffer }, [buffer]);
      status(tr('加载图纸', 'Loading'));
      notice(tr('正在加载图纸', 'Loading drawing'), 'canteen.dwg · ' + grant.session.revision);
      return;
    }
    if (grant.channel !== data.channel || grant.session.sessionId !== data.sessionId) return;
    if (data.type === 'DWG_REVIEW_CLOSED') return blocked(data.reason);
    if (data.type === 'DWG_REVIEW_OPENED' && !grant.ready) {
      clearTimeout(grant.timeout);
      grant.ready = true;
      node('notice').hidden = true;
      refreshList(grant, selectedId);
      return focusIssue();
    }
    if (!grant.ready || typeof data.requestId !== 'string') return;
    if (data.type === 'DWG_REVIEW_FOCUSED' && data.requestId === grant.target) {
      status(data.ok ? tr('已定位', 'Located') : tr('位置不可用', 'Location unavailable'), data.ok ? 'ok' : 'alert');
    } else if (data.type === 'DWG_REVIEW_CHANGED') {
      const { issue } = await api('change', grant, { issue: data.issue });
      if (grant !== active) return;
      grant.issues = [issue, ...grant.issues.filter(i => i.id !== issue.id)];
      refreshList(grant, issue.id);
      post(grant, 'DWG_REVIEW_ACK', { requestId: data.requestId, ok: true });
      status(tr('工单已更新', 'Issue updated'), 'ok');
    }
  } catch (e) {
    if (grant === active) blocked(e.message);
  }
});
node('retry').onclick = () => { revision.value = 'R03'; void open(); };
node('revoke').onclick = () => blocked('REVOKED');
node('focus').onclick = issues.onchange = focusIssue;
node('refresh').onclick = role.onchange = revision.onchange = open;
window.addEventListener('pagehide', stop);
window.addEventListener('pageshow', event => { if (event.persisted) void open(); });
void open();
