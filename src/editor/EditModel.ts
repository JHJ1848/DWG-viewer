import {editGeometry, entityBounds, entityInBounds, geometryCommands, makeEntity, measureEntity} from './geometry';
import type {Bounds, Entity, Layer, Point} from './model';
import type {NativeDrawing} from './nativeDrawing';
import {check, listPage,type Params} from './OperationRegistry';

export const drawingTypes=['point','line','polyline','rectangle','circle','arc','ellipse','spline','hatch','text','dimension','leader','insert','solid','face'];
export function validBox(b:unknown):asserts b is Bounds{
  check(Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[2]>b[0]&&b[3]>b[1],'INVALID_BOUNDS');
}
export function validPoint(p:Point) {
  check(p && [p.x,p.y,p.z??0].every(n=>Number.isFinite(n)&&Math.abs(n)<1e15),'INVALID_POINT');
  return p;
}
export function union(boxes:Bounds[]):Bounds | undefined {
  if(!boxes.length)return;
  const b=boxes.reduce((u,v):Bounds=>[Math.min(u[0],v[0]),Math.min(u[1],v[1]),Math.max(u[2],v[2]),Math.max(u[3],v[3])],[...boxes[0]]);
  const min=Math.max(b[2]-b[0], b[3]-b[1],1)*0.08;
  return [b[0]-min,b[1]-min,b[2]+min,b[3]+min];
}
export function selectedBounds(items:Entity[]) {return union(items.map(e=>e.bounds??entityBounds(e)))}
export function normalizedLayout(s:string){return /^(\*?model[_ ]?space|model)$/i.test(s)?'Model':s}
export type Patch={objects:Map<string,Entity|null>;layers:Layer[];active:string;selection:string[]};
export type Change={operation:string;before:Patch;after:Patch;ids:string[];bounds?:Bounds;steps:string[];ref:string};
const props=['layer','color','lineType','lineWeight','text','height','radius','rotation','scale','pattern','block','attributes','closed'];
const pickProps=(a:Params)=>Object.fromEntries(props.filter(k=>a[k]!==undefined).map(k=>[k,a[k]]));
function validateProperties(a:Params){
  if(a.color!==undefined)check(/^#[0-9a-fA-F]{6}$/.test(a.color),'INVALID_COLOR');
  for(const k of ['lineWeight','height','radius','scale','rotation'])if(a[k]!==undefined)
    check(Number.isFinite(a[k])&&(k==='rotation'||a[k]>0||k==='lineWeight'&&a[k]===0),'INVALID_PROPERTY',k);
  if(a.text!==undefined)check(typeof a.text==='string'&&a.text.length<=8192,'INVALID_TEXT');
  if(a.attributes!==undefined)check(a.attributes && typeof a.attributes==='object'&&!Array.isArray(a.attributes)&&Object.values(a.attributes).every(v=>typeof v==='string'),'INVALID_ATTRIBUTES');
}
export class EditModel {
  native:NativeDrawing;
  originalLayers:Layer[];
  state:Patch;
  undo:Change[]=[];
  redo:Change[]=[];
  constructor(native:NativeDrawing){
    this.native=native;
    this.originalLayers=native.layers();
    if(!this.originalLayers.length)this.originalLayers=[{name:'0',visible:true,color:'#ffffff',locked:false,frozen:false}];
    this.state={objects:new Map(),layers:this.originalLayers,active:this.originalLayers.find(l=>l.name==='0')?.name??this.originalLayers[0].name,selection:[]};
  }
  get selection(){return this.state.selection}
  get entities(){return [...this.state.objects.values()].filter((e):e is Entity=>!!e)}
  get delta(){
    const {objects,layers}=this.state;
    return {upserts:this.entities,removed:[...objects].filter(([k,v])=>k.startsWith('src:')&&!v).map(([k])=>k.slice(4)),
      layers:layers.filter(l=>JSON.stringify(l)!==JSON.stringify(this.originalLayers.find(o=>o.name===l.name)))};
  }
  get(id:string):Entity|undefined{
    if(/^(src:)?[a-f0-9]+$/i.test(id))id='src:'+id.replace(/^src:/i,'').toUpperCase();
    return this.state.objects.has(id)?this.state.objects.get(id)??undefined:this.native.get(id);
  }
  visible(e:Entity){
    const l=this.state.layers.find(l=>l.name===e.layer);
    return !l||l.visible&&!l.frozen;
  }
  validate(e:Entity){
    check(e && typeof e.id==='string' && drawingTypes.includes(e.type) && Array.isArray(e.points)&&e.points.length&&e.points.length<=100000,'INVALID_ENTITY');
    e.points.forEach(validPoint);
    check(this.state.layers.some(l=>l.name===e.layer),'LAYER_NOT_FOUND');
    check(!e.handle || e.id==='src:'+e.handle,'INVALID_HANDLE');
    validateProperties(e);
    if(e.type==='insert')check(e.block&&this.native.info().blocks.includes(e.block),'UNKNOWN_BLOCK');
  }
  editable(layer:string){
    const l=this.state.layers.find(i=>i.name===layer);
    check(l,'LAYER_NOT_FOUND',layer);
    check(!l.locked&&!l.frozen&&l.visible,'LAYER_LOCKED',layer);
  }
  query(opts:Params={}){
    if(opts.bounds)validBox(opts.bounds);
    if(opts.ids){
      check(Array.isArray(opts.ids)&&opts.ids.length<=5000,'INVALID_SELECTION');
      return listPage<Entity>(opts.ids.map((id:string)=>this.get(id)).filter((e):e is Entity=>!!e),opts);
    }
    const size=Math.min(500,Math.max(1,Math.trunc(opts.limit||100)));
    const offset=Math.max(0,Math.trunc(opts.offset||0));
    const matches=(e:Entity)=>(!opts.layer||opts.layer===e.layer)&&(!opts.type||opts.type===e.type)
      &&(!opts.text||(e.text||'').toLowerCase().includes(opts.text.toLowerCase()))&&(!opts.bounds||entityInBounds(e,opts.bounds,opts.crossing!==false));
    const edits=this.entities.filter(matches);
    const base=this.native.query({...opts,excludeIds:new Set(this.state.objects.keys()),offset:Math.max(0,offset-edits.length),limit:size});
    const items=[...edits.slice(offset,offset+size),...base.items].slice(0,size);
    return {items,total:base.total+edits.length,offset,limit:size};
  }
  select(a:Params){
    let ids=a.ids;
    if(a.bounds){
      validBox(a.bounds);
      const base=this.native.query({bounds:a.bounds,crossing:a.crossing!==false,excludeIds:new Set(this.state.objects.keys()),limit:5001});
      check(base.total<=5000,'SELECTION_TOO_LARGE');
      ids=base.items.concat(this.entities.filter(e=>entityInBounds(e,a.bounds,a.crossing!==false)))
        .filter(e=>this.visible(e)).map(e=>e.id);
    }
    check(Array.isArray(ids)&&ids.length<=5000,'INVALID_SELECTION');
    const set=new Set<string>(a.mode==='add'||a.mode==='toggle'?this.selection:[]);
    for(const raw of ids){const id=this.get(raw)?.id;check(id,'UNKNOWN_ENTITY',String(raw));if(a.mode==='toggle'&&set.has(id))set.delete(id);else set.add(id)}
    check(set.size<=5000,'SELECTION_TOO_LARGE');
    this.state={...this.state,selection:[...set]};
    this.syncSelection();
    return {ids:this.selection};
  }
  measure(a:Params) {
    const ids=a.ids??this.selection;
    check(Array.isArray(ids)&&ids.length<=5000,'SELECTION_TOO_LARGE');
    return ids.map((id:string)=>{const e=this.get(id);check(e,'UNKNOWN_ENTITY');return {id:e.id,...measureEntity(e)}});

  }
  syncSelection(){
    this.native.highlight(this.selection.filter(id=>id.startsWith('src:')&&!this.state.objects.has(id)));
  }
  sync(previous:Patch){
    if(previous.layers!==this.state.layers)this.native.applyLayers(this.state.layers);
    this.native.hide([...this.state.objects.keys()].filter(k=>k.startsWith('src:')));
    this.syncSelection();
  }
  private step(op:string,a:Params,affected:Set<string>){
    if(op==='layer.set'){
      const name=String(a.name||'').trim();
      check(name&&name.length<=255&&!/[<>/\\":;?*|=]/.test(name),'INVALID_LAYER');
      const old=this.state.layers.find(l=>l.name===name);
      check(old||!this.state.layers.some(l=>l.name.toLowerCase()===name.toLowerCase()),'DUPLICATE_LAYER');
      const next:Layer={name,color:'#e6e6e6',visible:true,locked:false,frozen:false,...old};
      for(const k of ['visible','locked','frozen'] as const)if(a[k]!==undefined){check(typeof a[k]==='boolean','INVALID_PROPERTY');next[k]=a[k]}
      validateProperties(a);
      for(const k of ['lineType','color','lineWeight'])if(a[k]!==undefined)Object.assign(next,{[k]:a[k]});
      this.state.layers=old?this.state.layers.map(l=>l===old?next:l):[...this.state.layers,next];
      if(a.active)this.state.active=name;
      this.state.selection=this.selection.filter(id=>{const e=this.get(id);return e&&this.visible(e)});
      return;
    }
    let result:{upserts:Entity[],removed:string[]};
    if(op==='draw.create'){
      check(drawingTypes.includes(a.type)&&Array.isArray(a.points)&&a.points.length>0&&a.points.length<=100000,'INVALID_GEOMETRY');
      a.points.forEach(validPoint);
      const layer=String(a.layer||this.state.active);
      this.editable(layer);
      validateProperties(a);
      const e=makeEntity(a.type,a.points,{...pickProps(a),layer,id:crypto.randomUUID()});
      result={upserts:[e],removed:[]};
    }else{
      const cmd=op.slice(5);
      check(op.startsWith('edit.')&&Object.hasOwn(geometryCommands,cmd),'NOT_ATOMIC',op);
      const ids=a.ids??this.selection;
      check(Array.isArray(ids)&&ids.length>0&&ids.length<=5000,'SELECT_ENTITY');
      const input=Array.from(new Set<string>(ids)).map(id=>{
        const e=this.get(id);
        check(e,'UNKNOWN_ENTITY',id);this.editable(e.layer);
        check(!e.readOnly,'READ_ONLY_ENTITY',e.sourceType||e.type);
        return structuredClone(e);
      });
      if(a.layer)this.editable(a.layer);
      result=editGeometry(cmd,input,cmd==='properties'?pickProps(a):a);
    }
    for(const id of result.removed){
      if(id.startsWith('src:'))this.state.objects.set(id,null);
      else this.state.objects.delete(id);
      affected.add(id);
    }
    for(const e of result.upserts){
      delete e.bounds;
      this.validate(e);
      this.state.objects.set(e.id,e);affected.add(e.id);
    }
    this.state.selection=result.upserts.map(e=>e.id);
  }
  change(operation:string,args:Params,ref:string):Change{
    const before=this.state;
    const steps=operation==='transaction.apply'?args.steps:[{operation,args}];
    check(Array.isArray(steps)&&steps.length>0&&steps.length<=256,'INVALID_STEPS');
    this.state={...before,objects:new Map(before.objects)};
    const touched=new Set<string>();
    try{
      for(const step of steps)this.step(step.operation,step.args??{},touched);
      const ids=[...touched];
      const boxes=ids.flatMap(id=>[before.objects.has(id)?before.objects.get(id):this.native.get(id),this.get(id)]).filter((e):e is Entity=>!!e);
      const entry={operation,ref,before,after:this.state,ids,bounds:selectedBounds(boxes),steps:steps.map(s=>s.operation)};
      if(args.preview===true){this.state=before;return entry}
      this.sync(before);
      this.undo.push(entry);
      if(this.undo.length>100)this.undo.shift();
      this.redo=[];
      return entry;
    }catch(error){
      const attempted=this.state;this.state=before;
      try{this.sync(attempted)}catch{}
      throw error;
    }
  }
  reverse(redo:boolean){
    const from=redo?this.redo:this.undo,to=redo?this.undo:this.redo;
    const entry=from.at(-1);check(entry,'EMPTY_HISTORY');
    const prev=this.state;
    this.state=redo?entry.after:entry.before;
    try{this.sync(prev)}catch(e){this.state=prev;this.sync(redo?entry.after:entry.before);throw e}
    to.push(from.pop()!);
    return entry;
  }
}
