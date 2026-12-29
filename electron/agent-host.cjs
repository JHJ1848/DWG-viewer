/**
 * Local-only desktop endpoint for the stdio adapter. No HTTP route or renderer
 * command can grant a session. All authority belongs to a specific pipe client,
 * top-level frame, document and explicitly approved scope.
 */
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { randomBytes, randomUUID } = require('node:crypto');
const { app, ipcMain } = require('electron');
const { present, closeCard } = require('./agent-prompt.cjs');
const { captureRegion, temporaryImages, targets } = require('./agent-capture.cjs');

const scopes = ['read', 'view', 'edit'];
const replacesDocument = new Set(['document.new','document.open','document.choose','document.reload','minio.open']);
const MAX_COMMAND = 1024 * 1024;
const MAX_RESULT = 8 * 1024 * 1024;
const success = data => ({ok:true, data});
const fail = (code, message) => ({ok:false, error:{code, message}});
const unavailable = () => fail('SESSION_ENDED','Reconnect to the desktop window and ask for permission.');
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const cleanId = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
const documentChanged = () => fail('DOCUMENT_CHANGED','The drawing changed. Reconnect before proceeding.');

function installAgentBridge(window, serverUrl, getLanguage) {
  const origin = new URL(serverUrl);
  if (origin.protocol !== 'http:' || !['localhost','127.0.0.1','[::1]'].includes(origin.hostname)) {
    return null;
  }
  const root = app.getPath('userData');
  const locator = path.join(root, 'agent-v1.json');
  const windowId = randomUUID();
  const endpoint = process.platform === 'win32'
    ? '\\\\.\\pipe\\dwg-viewer-' + windowId
    : path.join(root, windowId + '.sock');
  const descriptor = {windowId, endpoint, token: randomBytes(32).toString('hex')};
  const contents = window.webContents;
  let current, pendingConsent, closed = false, mutedUntil = 0, muteTimer;
  function pauseRequests(paused){
    clearTimeout(muteTimer);
    mutedUntil=paused?Date.now()+600000:0;
    if(paused)muteTimer=setTimeout(()=>pauseRequests(false),600000);
    publish();
  }
  async function showSession(){
    if(!trusted()||pendingConsent)return;
    const session=current;
    const choice=await present(window,{en:getLanguage()==='en',scope:session?.scope,
      clientName:session?.clientName,status:true,muted:Date.now()<mutedUntil});
    if(!current&&!session&&(choice==='resume'||choice==='mute'))pauseRequests(choice==='mute');
    if(choice==='revoke'&&current===session)revoke();
  }
  const pending = new Map();
  const sockets = new Set();

  function trusted(event) {
    if (closed || window.isDestroyed() || contents.isDestroyed()) return false;
    if (event && (event.sender !== contents || event.senderFrame !== contents.mainFrame)) return false;
    try {
      const url = new URL(event ? event.senderFrame.url : contents.getURL());
      return url.protocol === origin.protocol && url.origin === origin.origin;
    } catch {return false;}
  }
  const active = s => !!s && s === current && trusted() && window.isVisible() && !s.socket.destroyed;
  function status() {
    if (!current || !current.ready) return {connected:false,windowId,paused:Date.now()<mutedUntil};
    return {connected:true,windowId,sessionId:current.id,scope:current.scope,documentId:current.documentId || undefined};
  }
  function publish() {
    if (trusted()) contents.send('agent:statusChanged', status());
  }
  function revoke(notify = true) {
    pendingConsent?.abort();
    closeCard(window);
    const s = current;
    if (!s) return;
    current = undefined;
    for (const request of pending.values()) request.abort();
    void s.images.close();
    if (notify) publish();
    // A half-close on Windows named pipes can leave the stdio adapter waiting
    // indefinitely for EOF. Flush queued responses, then close both directions.
    if (s.socket.writable) s.socket.write('{"type":"revoked"}\n');
    if (!s.socket.destroyed) s.socket.destroySoon();
  }

  function onResult(event, id, result) {
    if (!trusted(event) || !isObject(result) || typeof result.ok !== 'boolean') return;
    pending.get(id)?.finish(result);
  }
  function onDocument(event, documentId) {
    if (!trusted(event)) return;
    if(pendingConsent)pendingConsent.abort();
    if(!current?.ready)return;
    if (current.documentId && current.documentId !== documentId) {
      if (!current.switching) return revoke();
      // Drop all access immediately, keeping only the in-flight switch's
      // acknowledgement. It must never return data about the new document.
      current.ready = false;
      current.replaced = true;
      void current.images.close();
      publish();
      return;
    }
    if (!current.documentId && cleanId(documentId)) {
      current.documentId = documentId;
      publish();
    }
  }
  function renderer(s, command, signal, probe=false, target, bridgeError) {
    if (!active(s) || signal.aborted) return Promise.resolve(unavailable());
    const id = randomUUID();
    return new Promise(resolve => {
      const abort = () => {
        if (trusted()) contents.send('agent:cancel',command.requestId || id);
        finish(fail('CANCELLED','The request was cancelled. Check the drawing state before retrying.'));
      };
      const finish = result => {
        clearTimeout(timer);
        signal.removeEventListener('abort',abort);
        pending.delete(id);
        resolve(result);
      };
      const timer = setTimeout(() => {
        if (trusted()) contents.send('agent:cancel',command.requestId || id);
        finish(fail('TIMEOUT','No response from the window. Check the operation log before retrying.'));
      }, probe || target ? 10000 : 120000);
      signal.addEventListener('abort',abort,{once:true});
      pending.set(id,{finish,abort});
      if (target) {
        contents.send('agent:target',id,target);
      } else {
        contents.send('agent:request',{
          id, sessionId:s.id, scope:s.scope, operation:command.operation,
          args:command.args || {}, documentId:s.documentId || undefined,
          requestId:command.requestId || id, expectedRevision:command.expectedRevision,
          probe,bridgeError,approved:command.approved===true,
        });
      }
    });
  }

  async function state(s, signal) {
    const result = await renderer(s, {operation:'session.state'}, signal, true);
    if (!result.ok) return result;
    if (!active(s)) return unavailable();
    const id = result.data?.documentId;
    if (id !== null && !cleanId(id)) return fail('NO_DOCUMENT_STATE','The application has no valid document state.');
    if (s.documentId && s.documentId !== id) return documentChanged();
    if (id && !s.documentId) {
      s.documentId = id;
      if (s.ready) publish();
    }
    return result;
  }

  async function connect(socket, message, signal) {
    const {windowId:requested, scope} = message;
    if (requested !== windowId) return fail('WINDOW_CHANGED','The selected application window is no longer available.');
    if (!scopes.includes(scope)) return fail('INVALID_SCOPE','Choose read, view or edit.');
    if (Date.now()<mutedUntil) return fail('PAUSED','The user has paused connection requests.');
    if (pendingConsent || current) return fail('BUSY','An Agent is already connected or awaiting permission.');
    if (!trusted() || !window.isVisible() || window.isMinimized() || contents.isLoadingMainFrame()) {
      return fail('WINDOW_NOT_READY','Show DWG-viewer and wait for the application to finish loading.');
    }
    const controller = new AbortController();
    pendingConsent = controller;
    const cancel = () => controller.abort();
    signal.addEventListener('abort',cancel,{once:true});
    let approved;
    try {
      const decision=await present(window,{scope,en:getLanguage()==='en',clientName:message.clientName},controller.signal);
      if(decision==='mute')pauseRequests(true);
      approved=decision==='allow';
    } finally {
      pendingConsent = undefined;
      signal.removeEventListener('abort',cancel);
    }
    if (!approved) return fail('PERMISSION_DENIED','The window did not grant access.');
    if (signal.aborted || controller.signal.aborted || socket.destroyed || !trusted()) return unavailable();
    const s = {id:randomUUID(),scope,socket,images:temporaryImages(root),documentId:null,ready:false,
      clientName:message.clientName,approvals:new Set(),permissions:new Map(),results:new Map(),resultSize:0};
    current = s;
    const attached = await state(s,signal);
    if (!attached.ok) return attached;
    const list = await renderer(s,{operation:'operations.list'},signal,true);
    if (!list.ok) return list;
    if (!Array.isArray(list.data?.operations)) return fail('NO_CATALOG','The viewer did not return an operation catalog.');
    for (const op of list.data.operations) {
      if (cleanId(op?.id) && scopes.includes(op.scope)) {
        s.permissions.set(op.id,op.scope);
        if(op.approval)s.approvals.add(op.id);
      }
    }
    if (!active(s) || signal.aborted) return unavailable();
    s.ready = true;
    publish();
    return success({...status(),revision:attached.data.revision});
  }

  async function capture(s, args, signal, before) {
    const target = args.target || 'canvas';
    const result = await renderer(s,{},signal,false,target);
    if (!result.ok) return result;
    if (!active(s)) return unavailable();
    if (!result.data) return fail('NOT_VISIBLE','Show the target in the current application window.');
    const rect = captureRegion(result.data,args.rect,contents.getZoomFactor());
    if (!rect) return fail('OUT_OF_BOUNDS','The crop must fit inside the visible target in CSS pixels.');
    const image = await contents.capturePage(rect);
    if (!active(s) || signal.aborted) return unavailable();
    if (image.isEmpty()) return fail('EMPTY_CAPTURE','The target is not visible.');
    const verify = await renderer(s,{},signal,false,target);
    if (!verify.ok) return verify;
    const after = await state(s,signal);
    if (!after.ok) return after;
    if (JSON.stringify(result.data)!==JSON.stringify(verify.data) || before.documentId!==after.data.documentId ||
        before.revision!==after.data.revision || !active(s) || signal.aborted) {
      return fail('CAPTURE_CHANGED','The target or revision changed during capture. Request the area again.');
    }
    const png = image.toPNG();
    const file = await s.images.save(png);
    if (!file || !active(s) || signal.aborted) return unavailable();
    return success({path:file,mimeType:'image/png',target,rect:args.rect || {x:0,y:0,width:result.data.width,height:result.data.height},
      width:png.readUInt32BE(16),height:png.readUInt32BE(20),documentId:s.documentId,revision:before.revision});
  }

  async function execute(s, command, signal) {
    if (!active(s) || !s.ready) return unavailable();
    const {operation,documentId,expectedRevision,args,requestId} = command;
    if (!cleanId(operation) || !cleanId(requestId) || !isObject(args)) {
      return fail('INVALID_REQUEST','Expected an operation, request ID and arguments object.');
    }
    if (!s.permissions.has(operation)) return fail('UNKNOWN_OPERATION','Read dwg_operations before calling the tool.');
    const rejected = async (code,message) => {
      // Pass only the action ID for audit. Never forward untrusted parameters
      // from a rejected call, and never run the corresponding command.
      if (active(s) && !signal.aborted) {
        await renderer(s,{operation,requestId,args:{}},signal,false,undefined,{code,message});
      }
      return fail(code,message);
    };
    const permission = s.permissions.get(operation);
    if (scopes.indexOf(permission)>scopes.indexOf(s.scope)) {
      return rejected('PERMISSION_REQUIRED','This operation requires '+permission+' permission.');
    }
    const snapshot = await state(s,signal);
    if (!snapshot.ok) return snapshot;
    if (documentId !== undefined && documentId !== s.documentId) {
      return rejected('WRONG_DOCUMENT','The operation targets a different document.');
    }
    if (operation === 'ui.capture' && (!targets.has(args.target ?? 'canvas') ||
        Object.keys(args).some(k=>k!=='target' && k!=='rect'))) {
      return rejected('INVALID_TARGET','Use a named application target and an optional rect.');
    }
    if (permission === 'edit' && s.documentId && (!documentId || expectedRevision === undefined)) {
      return rejected('PRECONDITION_REQUIRED','Pass documentId and expectedRevision from session.state.');
    }
    const key = JSON.stringify([operation,args,documentId,expectedRevision]);
    const previous = s.results.get(requestId);
    if (previous) return previous.key === key ? previous.result
      : rejected('REQUEST_CONFLICT','The request ID already identifies another operation.');
    if (expectedRevision !== undefined && expectedRevision !== snapshot.data.revision) {
      return rejected('VERSION_CONFLICT','Read session.state again. The revision has changed.');
    }
    function remember(result) {
      if(operation!=='ui.capture'&&permission!=='read'){
        const size=Buffer.byteLength(key)+Buffer.byteLength(JSON.stringify(result));
        s.results.set(requestId,{key,result,size});
        s.resultSize+=size;
        while(s.results.size>128||s.resultSize>MAX_RESULT){
          const first=s.results.keys().next().value;
          s.resultSize-=s.results.get(first).size;
          s.results.delete(first);
        }
      }
      return result;
    }
    // A pipe client cannot supply its own approval. Commands are serialized per session,
    // and retries above return the result of the original request without another prompt.
    command.approved=false;
    if(s.approvals.has(operation)||(operation==='settings.update'&&args.saveToWorkspace!==undefined)){
      const summary={fileName:snapshot.data.displayName||snapshot.data.fileName};
      if(operation==='review.update'){
        const list=await renderer(s,{operation:'review.list',args:{id:args.id,limit:1}},signal,true);
        const issue=list.data?.items?.[0];
        if(!list.ok||!issue||issue.id!==args.id)return rejected('UNKNOWN_ISSUE','Check the issue identifier.');
        summary.issue=issue.title;
      }
      const decision=await present(window,{scope:s.scope,en:getLanguage()==='en',clientName:s.clientName,
        action:operation,args,state:summary},signal);
      if(!active(s)||signal.aborted)return unavailable();
      if(decision!=='allow')return remember(await rejected('CANCELLED','The operation was not approved.'));
      const afterApproval=await state(s,signal);
      if(!afterApproval.ok)return afterApproval;
      if(afterApproval.data.documentId!==snapshot.data.documentId||afterApproval.data.revision!==snapshot.data.revision)
        return rejected('VERSION_CONFLICT','Drawing changed while awaiting approval.');
      command.approved=true;
    }
    const capturing = operation === 'ui.capture';
    const switching = !!s.documentId && replacesDocument.has(operation);
    if (switching) s.switching = true;
    let result;
    try {
      result = await renderer(s,command,signal,capturing);
    } finally {
      if (switching) s.switching = false;
    }
    if (s.replaced) return result.ok ? success({documentChanged:true,reconnect:true}) : documentChanged();
    if (!active(s) || signal.aborted) return unavailable();
    if (capturing) {
      try {
        if (result.ok) result = await capture(s,args,signal,snapshot.data);
      } catch {
        result = fail('CAPTURE_FAILED','The application could not save this capture.');
      }
      if (!result.ok) return rejected(result.error.code,result.error.message);
      const record = await renderer(s,command,signal);
      if (!record.ok) return record;
    } else if (result.ok) {
      const after = await state(s,signal);
      if (!after.ok) return after;
    }
    // Retrying a single request cannot repeat approvals or effects.
    return remember(result);
  }

  function onSocket(socket) {
    sockets.add(socket);
    const jobs = new Map();
    let buffer = '', authenticated = false, unreliable = false;
    let queue = Promise.resolve();
    socket.setEncoding('utf8');
    socket.setTimeout(5000,()=>socket.destroy());
    socket.on('error',()=>socket.destroy());
    socket.once('close',()=>{
      sockets.delete(socket);
      for (const controller of jobs.values()) controller.abort();
      if (current?.socket === socket) revoke();
    });
    const send = (id,result) => {
      if (!socket.writable) return;
      let body;
      try { body = JSON.stringify({id,result}); } catch {}
      if (!body || Buffer.byteLength(body)>MAX_RESULT) {
        body = JSON.stringify({id,result:fail('RESULT_TOO_LARGE','Request a smaller, paged result.')});
      }
      socket.write(body+'\n');
    };
    const accept = line => {
      let msg;
      try {msg = JSON.parse(line);} catch {return socket.destroy();}
      if (!isObject(msg) || !cleanId(msg.id)) return socket.destroy();
      if (!authenticated) {
        if (msg.token !== descriptor.token || msg.type !== 'connect') return socket.destroy();
        authenticated = true;
        socket.setTimeout(0);
      } else if (msg.type === 'cancel') {
        jobs.get(msg.id)?.abort();
        return;
      } else if (msg.type !== 'execute') return socket.destroy();
      if (jobs.size >= 16 || jobs.has(msg.id)) return send(msg.id,fail('BUSY','Wait for earlier commands to complete.'));
      const controller = new AbortController();
      jobs.set(msg.id,controller);
      const run = async()=>{
        if (socket.destroyed || unreliable || controller.signal.aborted) return;
        let result;
        try {
          result = msg.type === 'connect' ? await connect(socket,msg,controller.signal)
            : current?.socket===socket ? await execute(current,msg,controller.signal) : unavailable();
        } catch {
          result = fail('BRIDGE_ERROR','The application could not finish this request. Check the current state.');
        }
        if (!controller.signal.aborted) send(msg.id,result);
        if ((current?.socket===socket && current.replaced) ||
            (msg.type==='connect' && !result.ok) || (!controller.signal.aborted &&
            ['DOCUMENT_CHANGED','SESSION_ENDED'].includes(result.error?.code))) {
          unreliable = true;
          if (current?.socket === socket) revoke();
          else socket.destroySoon();
        }
      };
      // Do not queue cancellation behind the job it is meant to interrupt.
      if (msg.type==='execute' && msg.operation==='job.cancel' && current?.socket===socket) {
        void run().finally(()=>jobs.delete(msg.id));
      } else {
        queue = queue.then(run).finally(()=>jobs.delete(msg.id));
      }
    };
    socket.on('data', chunk=>{
      buffer += chunk;
      let end;
      while ((end=buffer.indexOf('\n'))!==-1) {
        if (end>MAX_COMMAND || Buffer.byteLength(buffer.slice(0,end))>MAX_COMMAND) return socket.destroy();
        accept(buffer.slice(0,end));
        if (socket.destroyed) return;
        buffer=buffer.slice(end+1);
      }
      if (buffer.length>MAX_COMMAND) socket.destroy();
    });
  }

  const server = net.createServer(onSocket);
  server.maxConnections = 8;
  server.on('error', () => { console.warn('[DWG-viewer] Local Agent transport is unavailable.'); });
  server.listen(endpoint, () => {
    if (closed) return;
    const temp = locator+'.'+windowId;
    try {
      fs.writeFileSync(temp,JSON.stringify(descriptor),{mode:0o600,flag:'wx'});
      fs.renameSync(temp,locator);
    } catch {
      try {fs.unlinkSync(temp);} catch {}
      server.close();
      console.warn('[DWG-viewer] Failed to publish local Agent transport.');
    }
  });

  const hide = () => revoke();
  const navigating = (_event, _url, isSameDocument, isMainFrame) => {
    if (isMainFrame && !isSameDocument) revoke(false);
  };
  ipcMain.on('agent:result',onResult);
  ipcMain.on('agent:document',onDocument);
  ipcMain.handle('agent:status',event=>trusted(event) ? status() : {connected:false,windowId:''});
  ipcMain.handle('agent:showSession',event=>{if(trusted(event)&&window.isVisible())return showSession();});
  ipcMain.handle('agent:revoke',event=>{if(trusted(event)) revoke();});
  contents.on('did-start-navigation',navigating);
  contents.on('render-process-gone',hide);
  window.on('hide',hide);
  window.once('closed',close);
  app.once('before-quit',close);
  function close() {
    if (closed) return;
    closed = true;
    revoke(false);
    ipcMain.removeListener('agent:result',onResult);
    ipcMain.removeListener('agent:document',onDocument);
    clearTimeout(muteTimer);
    ipcMain.removeHandler('agent:status');
    ipcMain.removeHandler('agent:showSession');
    ipcMain.removeHandler('agent:revoke');
    app.removeListener('before-quit',close);
    for(const socket of sockets) socket.destroy();
    server.close();
    try {
      if (JSON.parse(fs.readFileSync(locator,'utf8')).windowId===windowId) fs.unlinkSync(locator);
    } catch {}
  }
  return {status,revoke,close,showSession};
}

module.exports = { installAgentBridge };
