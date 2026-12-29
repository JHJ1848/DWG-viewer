#!/usr/bin/env node
'use strict';
// Standalone MCP stdio adapter. No Electron import, fixed TCP port or SDK needed.
// stdout carries only newline-delimited JSON-RPC. See docs/agent-bridge.md.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { randomUUID } = require('node:crypto');

const versions = ['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const ok = data => ({ok:true,data});
const fail = (code,message) => ({ok:false,error:{code,message}});
const disconnected = () => fail('NOT_CONNECTED','Start DWG-viewer and request a new session with dwg_connect.');
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const object = (properties={},required=[]) => ({type:'object',properties,required,additionalProperties:false});
const idString = {type:'string',minLength:1,maxLength:256};
const revision = {anyOf:[{type:'number'},idString]};
const scopes = ['read','view','edit'];
const targets = ['canvas','toolbar','review','history','properties'];
const guards = {
  documentId:{...idString,description:'ID from session.state. Required for drawing edits.'},
  expectedRevision:{...revision,description:'Exact revision from session.state. Required for drawing edits.'},
  requestId:{...idString,description:'Unique action ID. Reuse only to retry the identical command in this session.'},
};
const tools = [
  {name:'dwg_windows',description:'Find this user’s local DWG-viewer window. Returns an opaque ID only.',inputSchema:object()},
  {name:'dwg_connect',description:'Ask the user to authorize access to the selected window for this client. Defaults to read access. Never retry a denial automatically.',
    inputSchema:object({windowId:idString,scope:{type:'string',enum:scopes,default:'read'}})},
  {name:'dwg_operations',description:'Discover the application operation IDs, descriptions and required permissions. Use before dwg_execute.',inputSchema:object()},
  {name:'dwg_execute',description:'Invoke one discovered semantic operation. Use session.state to read the active document and revision. Edit permission never bypasses file confirmation.',
    inputSchema:object({operation:idString,args:{type:'object',additionalProperties:true},...guards},['operation'])},
  {name:'dwg_capture',description:'Capture a visible application target. Returns a session-local temporary PNG path. Crop coordinates are CSS pixels relative to the visible target.',
    inputSchema:object({target:{type:'string',enum:targets,default:'canvas'},
      rect:object({x:{type:'integer',minimum:0},y:{type:'integer',minimum:0},width:{type:'integer',minimum:1},height:{type:'integer',minimum:1}},
        ['x','y','width','height']),...guards})},
  {name:'dwg_disconnect',description:'End this Agent session and delete its temporary captures.',inputSchema:object()},
];

function locator() {
  const config = process.platform === 'win32' ? process.env.APPDATA
    : process.platform === 'darwin' ? path.join(os.homedir(),'Library','Application Support')
      : process.env.XDG_CONFIG_HOME || path.join(os.homedir(),'.config');
  const profile = process.env.DWG_MCP_PROFILE || (config && path.join(config,'DWG-viewer'));
  if (!profile) return;
  try {
    const value = JSON.parse(fs.readFileSync(path.join(profile,'agent-v1.json'),'utf8'));
    if (!/^[0-9a-f-]{36}$/.test(value.windowId) || !/^[0-9a-f]{64}$/.test(value.token)) return;
    const local = process.platform==='win32' ? '\\\\.\\pipe\\dwg-viewer-'+value.windowId : path.join(profile,value.windowId+'.sock');
    if (local===value.endpoint) return value;
  } catch {}
}

let client;
function connectPipe(endpoint) {
  const socket = net.createConnection(endpoint);
  const replies = new Map();
  socket.setEncoding('utf8');
  socket.on('error',()=>socket.destroy());
  socket.once('close',()=>{
    if(client?.socket === socket) client = null;
    for (const done of replies.values()) done(disconnected());
  });
  let buffer = '';
  socket.on('data',chunk=>{
    buffer += chunk;
    let end;
    while((end = buffer.indexOf('\n'))!==-1) {
      let response;
      try {response = JSON.parse(buffer.slice(0,end));} catch {return socket.destroy();}
      buffer = buffer.slice(end+1);
      if (response?.type === 'revoked') {
        if (client?.socket===socket) client=null;
        return socket.destroy();
      }
      if (!record(response?.result)) return socket.destroy();
      replies.get(response.id)?.(response.result);
    }
    if (buffer.length>8*1024*1024) socket.destroy();
  });
  const request = (msg,signal) => new Promise(resolve=>{
    if (signal.aborted || socket.destroyed) return resolve(disconnected());
    const id = randomUUID();
    const packet = JSON.stringify({...msg,id});
    if (Buffer.byteLength(packet)>1024*1024) return resolve(fail('TOO_LARGE','Split this command into smaller requests.'));
    function done(value) {
      replies.delete(id);
      signal.removeEventListener('abort',cancel);
      clearTimeout(timeout);
      resolve(value);
    }
    function cancel() {
      if (socket.writable) socket.write(JSON.stringify({type:'cancel',id})+'\n');
      done(fail('CANCELLED','Check the latest state before retrying.'));
    }
    const timeout = setTimeout(()=>{
      done(fail('TIMEOUT','Check the latest drawing state before retrying.'));
      socket.destroy();
    },msg.type==='connect'?90000:180000);
    signal.addEventListener('abort',cancel,{once:true});
    replies.set(id,done);
    socket.write(packet+'\n');
  });
  return {socket,request,authorized:false};
}

function disconnect() {
  client?.socket.destroy();
  client = null;
}

async function call(name, args, signal) {
  if (name==='dwg_windows') {
    const entry = locator();
    return ok({windows:entry?[{windowId:entry.windowId}]:[]});
  }
  if (name==='dwg_disconnect') {
    disconnect();
    return ok({connected:false});
  }
  if (name==='dwg_connect') {
    if (client) return fail('ALREADY_CONNECTED','Disconnect the existing session before requesting another grant.');
    const profile = locator();
    if (!profile) return disconnected();
    if (args.windowId && args.windowId !== profile.windowId) return fail('WINDOW_CHANGED','List the current window and request permission again.');
    const pipe = connectPipe(profile.endpoint);
    client = pipe;
    const result = await pipe.request({type:'connect',token:profile.token,windowId:profile.windowId,scope:args.scope || 'read',clientName},signal);
    if (result.ok) pipe.authorized = true;
    else if (client===pipe) disconnect();
    return result;
  }
  if (!client?.authorized) return disconnected();
  const {documentId,expectedRevision,requestId=randomUUID()} = args;
  let {operation,args:params={}} = args;
  if (name==='dwg_operations') operation = 'operations.list';
  if (name==='dwg_capture') {
    operation = 'ui.capture';
    params = {target:args.target || 'canvas',rect:args.rect};
  }
  const result = await client.request({type:'execute',operation,args:params,documentId,expectedRevision,requestId},signal);
  return {...result,requestId};
}

function conforms(value,schema) {
  if (schema.anyOf) return schema.anyOf.some(part=>conforms(value,part));
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (schema.type==='object') {
    if (!record(value)) return false;
    if (schema.additionalProperties) return true;
    return schema.required.every(k=>Object.hasOwn(value,k)) &&
      Object.keys(value).every(k=>Object.hasOwn(schema.properties,k) && conforms(value[k],schema.properties[k]));
  }
  if (schema.type==='integer') return Number.isSafeInteger(value) && value>=schema.minimum;
  if (schema.type==='number') return Number.isFinite(value);
  return typeof value==='string' && value.length>=(schema.minLength??0) && value.length<=(schema.maxLength??Infinity);
}

let version,clientName,ready=false,ended=false;
const calls=new Map();
const send=(id,response)=>{
  if(!ended) process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...response})+'\n');
};
const rpcError=(id,code,message)=>send(id,{error:{code,message}});
async function receive(msg) {
  if (!record(msg) || msg.jsonrpc!=='2.0' || typeof msg.method!=='string' ||
      ('id' in msg && typeof msg.id!=='string' && !Number.isSafeInteger(msg.id))) {
    return rpcError(null,-32600,'Invalid Request');
  }
  const {id,method,params={}}=msg;
  if (id===undefined) {
    if (method==='notifications/initialized' && version) ready=true;
    if (method==='notifications/cancelled') calls.get(params?.requestId)?.abort();
    return;
  }
  if (!record(params)) return rpcError(id,-32602,'Invalid params');
  if (method==='ping') return send(id,{result:{}});
  if (method==='initialize') {
    if (version || typeof params.protocolVersion!=='string') return rpcError(id,-32602,'Invalid initialization');
    version = versions.includes(params.protocolVersion)?params.protocolVersion:versions[0];
    clientName = typeof params.clientInfo?.name === 'string' ? params.clientInfo.name.slice(0,80) : undefined;
    return send(id,{result:{protocolVersion:version,capabilities:{tools:{}},
      serverInfo:{name:'dwg-viewer',version:'0.0.2'},
      instructions:'Discover the window, call dwg_connect with the minimum permission and await desktop approval. Consult dwg_operations and session.state. Never automatically retry a rejected request.'}});
  }
  if (!ready) return rpcError(id,-32002,'Server not initialized');
  if (method==='tools/list') return send(id,{result:{tools}});
  if (method!=='tools/call') return rpcError(id,-32601,'Method not found');
  const tool=tools.find(t=>t.name===params.name);
  const args=params.arguments===undefined?{}:params.arguments;
  if (!tool) return rpcError(id,-32602,'Unknown tool');
  if (calls.has(id)) return rpcError(id,-32600,'Request ID is already in progress');
  const controller=new AbortController();
  calls.set(id,controller);
  try {
    const value = conforms(args,tool.inputSchema)
      ? await call(tool.name,args,controller.signal)
      : fail('INVALID_ARGUMENTS','Arguments do not match the tool input schema.');
    if (controller.signal.aborted) return;
    const result = {isError:!value.ok,content:[{type:'text',text:JSON.stringify(value)}]};
    if (version >= '2025-06-18') result.structuredContent = value;
    send(id,{result});
  } catch {
    if(!controller.signal.aborted)rpcError(id,-32603,'The application bridge request failed');
  } finally {calls.delete(id);}
}

function end() {
  ended=true;
  for (const controller of calls.values()) controller.abort();
  disconnect();
}
let input='',discarding=false;
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{
  input+=chunk;
  let eol;
  while ((eol=input.indexOf('\n'))!==-1) {
    const line=input.slice(0,eol);
    input=input.slice(eol+1);
    if (discarding) {discarding=false;continue;}
    if (Buffer.byteLength(line)>1024*1024){rpcError(null,-32600,'Request too large');continue;}
    try { void receive(JSON.parse(line)); }
    catch {rpcError(null,-32700,'Parse error');}
  }
  if (input.length>1024*1024) {
    if (!discarding) rpcError(null,-32600,'Request too large');
    input='';discarding=true;
  }
});
process.stdin.once('end',end);
process.stdin.once('error',end);
process.stdout.once('error',()=>{end();process.stdin.destroy();});
