import type {LogEntry} from './ApplicationService';
import type { Entity, Layer, ReviewIssue } from './model';
import {type EditModel,validBox} from './EditModel';
import {canonical} from './geometry/entities';
import {check} from './OperationRegistry';

export type DraftInfo={id:string;at:string;changes:number;issues:number};
export interface Snapshot {
  savedAt?:string; journal?:LogEntry[]; draftRevision?:number;
  schema:'dwg-workbench/1'; revision:string; fileRef:string; issues:ReviewIssue[];
  edits?:{objects:[string,Entity|null][];layers:Layer[];active:string};
}
export function checkIssue(i:ReviewIssue,revision:string,fileRef:string){
  check(i&&i.revision===revision&&i.fileRef===fileRef,'VERSION_CONFLICT');
  validBox(i.bounds);
  check([i.id,i.title,i.author,i.layout,i.units,i.note].every(x=>typeof x==='string') &&
    ['pending','rejected','confirmed'].includes(i.status)&&Array.isArray(i.log)&&
    i.log.every(r=>r&&[r.actor,r.at,r.action,r.comment||''].every(t=>typeof t==='string')),'INVALID_ISSUE');
}
export function restoreProject(model:EditModel,s:Snapshot,revision:string,fileRef:string){
  check(s?.schema==='dwg-workbench/1'&&s.revision===revision&&s.fileRef===fileRef,'VERSION_CONFLICT');
  check(Array.isArray(s.issues)&&s.issues.length<=10000,'INVALID_PROJECT');
  for(const i of s.issues)checkIssue(i,revision,fileRef);
  check(new Set(s.issues.map(i=>i.id)).size===s.issues.length,'INVALID_PROJECT');
  const next=s.edits;
  if(next){
    check(Array.isArray(next.objects)&&next.objects.length<=100000&&Array.isArray(next.layers)&&next.layers.length<10000,'INVALID_PROJECT');
    for(const layer of next.layers){
      check(layer&&typeof layer.name==='string'&&typeof layer.color==='string'&&
        [layer.visible,layer.frozen,layer.locked].every(v=>typeof v==='boolean'),'INVALID_LAYER');
    }
    check(next.layers.some(l=>l.name===next.active)&&model.originalLayers.every(l=>next.layers.some(c=>l.name===c.name)),'INVALID_LAYER');
    const before=model.state;
    try{
      model.state={...next,objects:new Map(),selection:[]};
      for(const [id,e] of next.objects){
        check(typeof id==='string'&&(e===null||e.id===id),'INVALID_ENTITY');
        if(id.startsWith('src:')){
          const original=model.native.get(id);
          check(original&&!original.readOnly&&(!e||e.handle===original.handle),'UNKNOWN_ENTITY');
        }else check(e&&!e.handle,'INVALID_ENTITY');
        if(e){model.validate(e);canonical(e)}
        model.state.objects.set(id,e);
      }
      model.sync(before);
      model.undo=[];model.redo=[];
    }catch(e){
      const attempted=model.state;
      model.state=before;model.sync(attempted);
      throw e;
    }
  }
  return s.issues;
}
async function database(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('dwg-studio-local',2);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains('projects'))db.createObjectStore('projects');
      if(!db.objectStoreNames.contains('index'))db.createObjectStore('index');
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
export async function drafts(key:string):Promise<DraftInfo[]>{
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['index','projects'],'readonly');
    const request=tx.objectStore('index').get(key);
    const legacy=tx.objectStore('projects').getKey(key);
    tx.oncomplete=()=>{db.close();const all:DraftInfo[]=request.result||[];
      if(legacy.result&&!all.some(d=>d.id==='legacy'))all.push({id:'legacy',at:'',issues:0,changes:0});
      resolve(all)};
    tx.onabort=()=>{db.close();reject(tx.error)};
  });
}
export async function localProject(key:string,id:string,value?:Snapshot,previousAt?:string):Promise<Snapshot|undefined>{
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['projects','index'],value?'readwrite':'readonly');
    const store=tx.objectStore('projects'), index=tx.objectStore('index');
    const path=id==='legacy'?key:[key,id];
    const request=store.get(path);
    let conflict=false;
    if(value)request.onsuccess=()=>{
      if(request.result?.savedAt!==previousAt){conflict=true;tx.abort();return}
      const read=index.get(key);
      read.onsuccess=()=>{
        const info={id,at:value.savedAt,changes:value.edits?.objects.length||0,issues:value.issues.length};
        store.put(value,path);
        index.put([info,...(read.result||[]).filter((d:DraftInfo)=>d.id!==id)],key);
      };
    };
    tx.oncomplete=()=>{db.close();resolve(value??request.result)};
    tx.onabort=()=>{db.close();reject(conflict?new Error('VERSION_CONFLICT'):tx.error)};
  });
}
export function download(blob:Blob,name:string) {
  const a=document.createElement('a');
  const url=URL.createObjectURL(blob);
  a.href=url;
  a.download=name.replace(/[\\/:*?"<>|]/g,'_');
  document.body.append(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export async function pickProject(signal:AbortSignal):Promise<Snapshot>{
  if(window.electronAPI?.openFilesDialog){
    const files=await window.electronAPI.openFilesDialog({multiSelections:false,filters:[{name:'CAD project',extensions:['json']}]});
    check(files?.[0]&&!signal.aborted,'CANCELLED');
    check(files[0].byteLength<=32000000,'INVALID_PROJECT');
    return JSON.parse(new TextDecoder().decode(files[0].buffer));
  }
  check(navigator.userActivation?.isActive!==false,'USER_GESTURE_REQUIRED');
  const input=document.createElement('input');
  input.type='file';input.accept='.json';
  return new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(new Error('CANCELLED')),{once:true});
    input.onchange=async()=>{
      try{
        const file=input.files?.[0];check(file&&file.size<=32000000,'INVALID_PROJECT');
        resolve(JSON.parse(await file.text()));
      }catch(e){reject(e)}
    };
    input.oncancel=()=>reject(new Error('CANCELLED'));
    input.click();
  });
}
export async function makeCopy(original:Blob,model:EditModel,format:'dwg'|'dxf',signal:AbortSignal){
  const header=new TextEncoder().encode(JSON.stringify(model.delta));
  const response=await fetch('/api/cad/export/'+format,{method:'POST',signal,
    headers:{'Content-Type':'application/octet-stream','X-CAD-Changes':String(header.length)},
    body:new Blob([header, original])});
  if(!response.ok)throw new Error((await response.json().catch(()=>null))?.error||'CAD_IO_UNAVAILABLE');
  check(response.headers.has('X-CAD-Report'),'CAD_IO_UNAVAILABLE');
  const bytes=await response.arrayBuffer();
  const n=Number(response.headers.get('X-CAD-Report'));
  check(n>0&&n<bytes.byteLength,'INVALID_COPY');
  const report=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,0,n)));
  const blob=new Blob([new Uint8Array(bytes,n)],{type:'application/octet-stream'});
  return {blob,report};
}
