import type {DwgLoadedMeta,DwgViewerEngine} from '../core/dwgViewerEngine';
import type {DwgAgentRequest,DwgAgentStatus} from '../types/agent';
import {OperationRegistry, check, OperationError, scopeOrder, listPage, type Caller, type Params} from './OperationRegistry';
import {EditModel, normalizedLayout, selectedBounds, validBox, validPoint, type Change} from './EditModel';
import {NativeDrawing} from './nativeDrawing';
import {parsePoint,geometryCommands} from './geometry';
import type {Bounds,Entity,Point,ReviewIssue} from './model';
import {notifyReviewHost,type ReviewSession} from './reviewHost';
import {localProject,drafts,type DraftInfo,checkIssue,restoreProject,makeCopy,download,pickProject,type Snapshot} from './DocumentFiles';

export type Panel='review'|'layers'|'properties'|'commands'|'batch'|'history'|'none';
export type Variant='A'|'B'|'C';
type Decision={title:string;detail:string;action:string;danger?:boolean;report?:Params};
export interface LogEntry {
  id:string; at:string; source:Caller; actor:string; operation:string; documentId:string|null;
  revision:number; version:string; layout:string; session?:string; result:'ok'|'failed'|'cancelled'|'preview';
  elapsed:number; code?:string; ids?:string[]; bounds?:Bounds; parameters?:Params;
  changes?:{id:string;before?:string;after?:string}[]; steps?:string[]; linked?:string;
}
export const drawCount:Record<string,number>={line:2,rectangle:2,circle:2,arc:3,ellipse:3,insert:1,text:1,dimension:3,point:1,solid:4,face:4};
export const drawingTools=[...Object.keys(drawCount),'polyline','spline','hatch','leader'];
export const isTransform=(tool:string)=>tool==='move'||tool==='copy';
export const isEditTool=(tool:string)=>drawingTools.includes(tool)||isTransform(tool);
export const interactionTools=['pan','select','review','measure','zoom','move','copy',...drawingTools];
export const panelNames=['review','layers','properties','commands','batch','history','none'];
const layoutModes=['A','B','C'];
const views=['top','bottom','left','right','front','back','iso-ne','iso-nw','iso-se','iso-sw'];
const shortSummary=(e?:Entity|null)=>e?[e.type,e.layer,...e.points.slice(0,4).map(p=>[p.x,p.y,p.z??0].map(n=>+n.toFixed(4)).join(',')),e.radius,e.color,e.lineWeight,e.lineType,e.height,e.rotation,e.scale].filter(x=>x!=null).join(' · '):undefined;
const isChinese=()=>document.documentElement.lang!=='en';
export const tr=(zh:string,en:string)=>isChinese()?zh:en;
const time=()=>new Date().toISOString();
function summary(args:Params){
  // Deliberate allowlist. Never serialize credentials, URLs, free text, raw files or arbitrary host data.
  const safe:Params={};
  for(const k of ['dx','dy','dz','angle','factor','rows','cols','height','distance','radius','index','width','roll','lineWeight','steps','points','ids']){
    const v=args[k];if(typeof v==='number'&&Number.isFinite(v))safe[k]=v;
    if(Array.isArray(v))safe[k]=v.length;
  }
  for(const k of ['tool','panel','type','status','format','variant','mode','target','source','reviewFilter'])if(typeof args[k]==='string'&&/^[A-Za-z0-9-]{1,24}$/.test(args[k]))safe[k]=args[k];
  return safe;
}
export function reason(e:unknown){
  const code=e instanceof OperationError?e.code:e instanceof Error?e.message:String(e);
  const map:Record<string,string>={
    OPEN_FAILED:tr('未能打开图纸，请检查文件来源。','Could not open the drawing. Check the source.'),
    INVALID_FILE:tr('请选择 DWG 图纸或预览缓存','Choose a DWG drawing or preview package'),
    COPY_FAILED:tr('无法访问剪贴板','Cannot access the clipboard'),
    SOURCE_REQUIRED:tr('当前图纸没有可用的原图链接，请导出副本。','This drawing has no source link. Export a copy.'),
    WORKSPACE_FAILED:tr('切换目录失败，请核对位置和访问权限。','Cannot switch folders. Check the location and access.'),
    INVALID_ARGUMENT:tr('参数格式有误，请检查数量和单位。','Check the number and format of the arguments.'),
    INVALID_COLOR:tr('颜色值无效','Invalid color'),
    INVALID_TEXT:tr('请检查文字内容和长度','Check the text and its length'),
    INVALID_TITLE:tr('请填写问题名称','Enter an issue title'),
    INVALID_STATUS:tr('问题状态已变化，请重新查看。','The issue status changed. Read the issue again.'),
    UNKNOWN_ISSUE:tr('未找到这条问题','Issue not found'),
    UNKNOWN_FILE:tr('未找到文件，请刷新目录。','File not found. Refresh the list.'),
    INVALID_SETTING:tr('设置组合无效','Invalid settings'),
    INVALID_GEOMETRY:tr('几何参数无效，请核对坐标与尺寸','Check coordinates and dimensions'),
    INVALID_TOOL:tr('请先选择绘制工具','Choose a drawing tool first'),
    INVALID_STEPS:tr('请提供 1 至 256 个操作','Enter 1 to 256 operations'),
    PERMISSION_REQUIRED:tr('当前连接没有此权限','Additional permission required'),
    NO_JOB:tr('当前没有可取消的任务','No cancellable job'),
    INVALID_PROPERTY:tr('请检查属性数值','Check the property value'),
    INVALID_VIEW:tr('不支持这个视角','Unsupported view'),
    NOT_ATOMIC:tr('批量编辑只支持绘制、修改和图层操作','Only drawing, editing and layer operations can be batched'),
    SELECTION_TOO_LARGE:tr('选区超出 5000 个图元，请缩小范围。原选区未变。','Over 5,000 objects. Narrow the region. Selection unchanged.'),
    INVALID_SELECTION:tr('选区无效，请缩小范围后重试','Invalid selection. Try a smaller area.'),
    UNKNOWN_CACHE:tr('找不到这个预览缓存','Preview package not found'),
    UNKNOWN_BLOCK:tr('这张图没有可插入的图块','No insertable blocks in this drawing'),
    NO_DOCUMENT:tr('请先打开图纸','Open a drawing first'),VERSION_CONFLICT:tr('图纸版本已变化，已停止操作。请重新核对源图。','Source revision changed. Check the drawing before continuing.'),
    WRONG_DOCUMENT:tr('当前图纸已切换','The drawing has changed'),READ_ONLY:tr('此视图仅允许查看。请打开原始 DWG。','Open the original DWG to edit.'),
    INVALID_LAYER:tr('图层名称或属性无效','Invalid layer'),LAYER_LOCKED:tr('图层已锁定、冻结或隐藏','Layer locked, frozen or hidden'),
    SELECT_ENTITY:tr('请先选择图元','Select geometry first'),INVALID_POINT:tr('请输入有效坐标','Enter valid coordinates'),
    EMPTY_HISTORY:tr('没有可恢复的操作','No more edits'),CANCELLED:tr('操作已取消','Cancelled'),INVALID_BOUNDS:tr('请框选有效范围','Choose a valid area'),
    READ_ONLY_ENTITY:tr('此图元只能查看，请改用独立批注','Read-only object. Use a review annotation.'),
    NO_PROJECT:tr('此版本尚无本地草稿','No local draft for this revision'),CAD_IO_UNAVAILABLE:tr('本机未启用 CAD 转换服务，仍可保存工程副本。','CAD service unavailable. You can still save a project.'),
    BUSY:tr('上一个操作尚未完成','Another operation is in progress'),REVIEW_MISMATCH:tr('问题与当前图纸不匹配','This issue belongs to another drawing'),
    MODEL_ONLY:tr('请先返回二维模型空间','Return to 2D model space'),PERMISSION_DENIED:tr('当前权限不允许此操作','Permission denied'),
    WRONG_LAYOUT:tr('请先切换到记录对应的布局','Switch to the recorded layout first'),INVALID_PROJECT:tr('无效的工程记录','Invalid project'),
    UNKNOWN_ENTITY:tr('当前文档中找不到图元','Entity not found'),ROLE_DENIED:tr('当前角色无法执行此操作','Not allowed for this role'),
  };
  return map[code]||String(e instanceof Error?e.message:e).slice(0,240);
}
function sampleIssues(revision:string,fileRef:string,units:string):ReviewIssue[]{
  if(revision!=='818f54cd3b413ce3ab00a6aa849bc29cd8cc8581a39fc31a723691f40141fdbc')return [];
  const list:[string,string,Bounds][]=[
    [tr('北侧入口台阶','North entrance steps'),tr('核对入口台阶与门洞的中心线，确认平台边界。','Check the alignment of the entrance and stair landing.'),[17300,20200,21800,24300]],
    [tr('后厨设备间距','Kitchen clearances'),tr('检查操作台与相邻设备的通行空间。','Check the clearance around the kitchen counter.'),[46900,7640,52600,13700]],
    [tr('东侧楼梯立面','East stair elevation'),tr('核对楼梯扶手和平台的连接位置。','Review where the handrail meets the landing.'),[85200,28100,91300,34700]],
    [tr('房间明细表','Room schedule'),tr('核对房间编号与平面图中的编号。','Match room numbers against the plan.'),[66400,17500,79600,22800]]];
  return list.map(([title,note,bounds],k)=>({id:'example-'+k,title,note,bounds,layout:'Model',units,fileRef,revision,author:tr('示例','Example'),log:[],status:'pending'}));
}

export class ApplicationService {
  engine!:DwgViewerEngine;
  model!:EditModel;
  meta?:DwgLoadedMeta;
  grant?:ReviewSession;
  documentId:string|null=null;
  fileRef='';
  version='';
  revision=0;
  panel:Panel='review';
  variant:Variant='A';
  width=342;
  tool='pan';
  lastDrawing='';
  reviewFilter='';
  points:Point[]=[];
  toolProps:Params={};
  activeReview='';
  issues:ReviewIssue[]=[];
  logs:LogEntry[]=[];
  options={snap:true,ortho:false,polar:false,grid:false,motion:true};
  bridge?:DwgAgentStatus;
  dirty=false;
  saved=false;
  drafts:DraftInfo[]=[];
  draftId='';
  draftSavedAt?:string;
  private workspaceSession='';
  private get revisionKey(){return this.workspaceSession||this.fileRef}
  loading=false;
  revoked=false;
  busy='';
  gesture?:Bounds;
  lastChange?:Change;
  batch='';
  preview?:{change:Change;revision:number};
  clearPreview(){if(this.preview){this.preview=undefined;this.notify()}}
  private explicitGrid=false;
  lastExport?:Params;
  private listeners=new Set<(row:LogEntry)=>void>();
  observe(cb:(row:LogEntry)=>void){this.listeners.add(cb);return ()=>{this.listeners.delete(cb)}}
  private record(row:LogEntry){
    this.logs=[row,...this.logs].slice(0,1000);
    for(const cb of this.listeners){try{cb(row)}catch{/* Visual observers must never change operation results. */}}
  }
  recordView(before:Bounds,started:number){
    const bounds=this.viewport();
    if(!bounds||this.revoked||this.loading||bounds.every((n,i)=>Math.abs(n-before[i])<1e-8))return;
    const parameters={dx:(bounds[0]+bounds[2]-before[0]-before[2])/2,dy:(bounds[1]+bounds[3]-before[1]-before[3])/2,
      factor:(before[2]-before[0])/(bounds[2]-bounds[0])};
    this.record({...this.optionsForAudit,id:crypto.randomUUID(),operation:'viewport.navigate',actor:this.actor,source:'user',
      at:time(),result:'ok',bounds,parameters,elapsed:Math.round(performance.now()-started)});
    this.notify();
  }
  toast?:{text:string;error:boolean};
  measurement?:{a:Point;b:Point};
  app:(op:string,args:Params,actor:Caller)=>any=()=>{throw new OperationError('NOT_READY')};
  private tick=0;
  private busyId='';
  private aborter?:AbortController;
  private subscribers=new Set<()=>void>();
  private toastTimer?:number;
  private switchConsent?:number;
  private detached?:Pick<EditModel,'state'|'undo'|'redo'>;
  private priorView?:Bounds;
  recovering=false;
  subscribe=(cb:()=>void)=>{this.subscribers.add(cb);return ()=>{this.subscribers.delete(cb)}};
  snapshot=()=>this.tick;
  notify=()=>{this.tick++;for(const cb of this.subscribers)cb()};
  message=(text:string,error=false)=>{
    this.toast={text,error};this.notify();
    window.clearTimeout(this.toastTimer);
    this.toastTimer=window.setTimeout(()=>{this.toast=undefined;this.notify()},error?5500:2700);
  };
  get review(){return this.issues.find(i=>i.id===this.activeReview)}
  get reviewList(){return this.reviewFilter?this.issues.filter(i=>i.status===this.reviewFilter):this.issues}
  stepReview(direction:number){
    const list=this.reviewList;
    if(!list.length)return;
    const pos=list.findIndex(i=>i.id===this.activeReview);
    const index=pos<0?(direction>0?0:list.length-1):(pos+direction+list.length)%list.length;
    this.run('review.focus',{id:list[index].id});
  }
  get name(){return this.meta?.fileName||''}
  get layout(){return normalizedLayout(this.loading?'Model':this.model?.native.info().layout||'Model')}
  get units(){return !this.loading&&this.model?.native.info().units||'unit'}
  get template(){return this.meta?.sourceUrl==='/templates/studio-blank.dwg'}
  get editable(){return !!this.meta?.original&&!this.grant&&!!this.documentId&&!this.loading}
  get onModel(){return this.layout==='Model'&&this.engine.getOrientationState().dimensionMode==='2d'}
  get inHost(){return !!this.grant}
  get actor(){return this.grant?.actor||tr('本机用户','Local user')}
  get projectKey(){return this.revisionKey+'@'+this.version}
  get draft(){return this.points.length>0||!!this.gesture}
  get pendingEdit():string|undefined{return this.tool==='select'?this.toolProps.forEdit:undefined}
  get pending(){return this.issues.filter(i=>i.status==='pending').length}
  viewport():Bounds|undefined{
    const canvas=document.querySelector<HTMLElement>('[data-testid=mlightcad-viewport]');
    if(this.loading||!this.model||!canvas||!canvas.clientWidth)return;
    const p=this.model.native.screenToWorld({x:0,y:0});
    const q=this.model.native.screenToWorld({x:canvas.clientWidth,y:canvas.clientHeight});
    return [Math.min(p.x,q.x),Math.min(p.y,q.y),Math.max(p.x,q.x),Math.max(p.y,q.y)];
  }
  decision?:Decision & {resolve:(allowed:boolean)=>void; request?:string};
  private interactiveRequest?:string;
  ask(options:Decision,signal?:AbortSignal){
    if(this.decision||this.revoked||signal?.aborted)return Promise.resolve(false);
    const doc=this.documentId,rev=this.revision;
    return new Promise<boolean>(done=>{
      const cancel=()=>resolve(false);
      const resolve=(allow:boolean)=>{
        if(this.decision?.resolve!==resolve)return;
        signal?.removeEventListener('abort',cancel);
        this.decision=undefined;this.notify();
        done(allow&&!this.revoked&&!signal?.aborted&&doc===this.documentId&&rev===this.revision);
      };
      this.decision={...options,resolve,request:this.interactiveRequest};
      signal?.addEventListener('abort',cancel,{once:true});
      this.notify();
    });
  }
  async allowSwitch(){
    if(this.busy||this.recovering||this.loading){this.message(reason(new OperationError('BUSY')),true);return false}
    if(!this.dirty&&!this.draft)return true;
    if(!await this.ask({title:tr('有未保存的修改','Unsaved changes'),
      detail:this.name+' · '+tr('切换图纸将放弃未保存的修改。','Switching drawings discards unsaved work.'),
      action:tr('放弃并切换','Discard and switch'),danger:true}))return false;
    this.switchConsent=this.revision;
    return true;
  }
  async beforeLoad(){
    if(this.recovering)return true;
    if(this.switchConsent!==this.revision&&!await this.allowSwitch())return false;
    this.switchConsent=undefined;
    this.priorView=this.model&&this.onModel?this.viewport():undefined;
    this.loading=true;this.notify();
    return true;
  }
  // Keep a working drawing intact through the fetch and header checks. Once WebGL is released,
  // retain just the source blob and edit state, never a second live CAD scene.
  releaseScene(){
    if(!this.model)return;
    const {state,undo,redo}=this.model;
    if(this.meta?.original&&!this.inHost)this.detached={state,undo,redo};
    this.model.native.dispose();
    this.model=undefined!;
  }
  recover(){
    this.switchConsent=undefined;
    if(!this.recovering&&this.model&&this.documentId){
      this.loading=false;this.notify();return true;
    }
    if(!this.recovering&&this.detached&&this.meta?.original){
      const previous=this.meta;
      this.recovering=true;
      void previous.original!.arrayBuffer()
        .then(data=>this.engine.loadFromBuffer(previous.fileName,data,previous.sourceUrl))
        .catch(()=>this.engineFailed());
      return true;
    }
    this.engineFailed();
    return false;
  }
  private engineFailed(){
    this.loading=false;this.recovering=false;this.detached=undefined;
    this.meta=undefined;this.documentId=null;this.model=undefined!;
    this.fileRef='';this.version='';this.dirty=false;this.points=[];this.gesture=undefined;
    this.issues=[];this.activeReview='';this.drafts=[];this.draftId='';
    this.lastChange=undefined;this.lastExport=undefined;
    window.dwgAgent?.documentChanged(null);this.notify();
  }
  attach(meta:DwgLoadedMeta){
    const next=new EditModel(new NativeDrawing());
    if(this.recovering&&this.detached){
      check(meta.sourceRevision===this.version,'VERSION_CONFLICT');
      const before=next.state;
      Object.assign(next,this.detached);next.sync(before);
      this.detached=undefined;this.model=next;this.meta=meta;
      this.recovering=false;this.loading=false;this.revision++;
      if(this.priorView)this.focus(this.priorView,1);
      this.notify();return;
    }
    this.detached=undefined;
    this.loading=false;
    this.meta=meta;
    this.documentId=crypto.randomUUID();
    this.revision=0;
    this.version=this.grant?.revision||meta.sourceRevision||'';
    this.fileRef=this.grant?.fileRef||meta.fileName;
    this.workspaceSession=meta.sourceUrl?.startsWith('/api/workspace/file')?meta.sourceUrl:this.fileRef;
    this.draftId=crypto.randomUUID();this.draftSavedAt=undefined;this.drafts=[];
    this.model=next;
    this.preview=undefined;this.batch='';
    if(!this.explicitGrid)this.options.grid=meta.sourceUrl==='/templates/studio-blank.dwg';
    this.tool='pan';this.points=[];this.toolProps={};this.gesture=undefined;this.measurement=undefined;
    this.lastDrawing='';this.reviewFilter='';
    this.dirty=false;this.saved=false;this.lastChange=undefined;this.lastExport=undefined;
    this.issues=this.inHost?[]:sampleIssues(this.version,this.fileRef,this.units);
    this.activeReview=this.issues[0]?.id||'';
    const requested=new URLSearchParams(location.search).get('variant');
    this.variant=layoutModes.includes(requested||'')?requested as Variant:'A';
    this.panel=this.inHost||requested||this.issues.length?'review':'none';
    if(this.template){this.panel='properties';this.tool='select'}
    this.logs=[{...this.optionsForAudit,id:crypto.randomUUID(),operation:'document.loaded',actor:this.actor,at:time(),result:'ok',elapsed:meta.cacheInfo?.totalElapsedMs||0,source:this.inHost?'host':'user'}];
    window.dwgAgent?.documentChanged(this.documentId);
    const current=this.documentId;
    window.clearTimeout(this.toastTimer);this.toast=undefined;
    if(this.version&&!this.inHost)void drafts(this.projectKey).then(all=>{if(current===this.documentId){this.drafts=all;this.saved=all.length>0;this.notify()}}).catch(()=>{});
    const target=this.review;
    if(!this.inHost&&requested&&target)window.setTimeout(()=>{
      if(this.documentId===current&&this.activeReview===target.id&&!this.dirty)this.focus(target.bounds,3.9);
    },230);
    if(this.template)window.setTimeout(()=>{if(this.documentId===current)this.focus([0,0,420,297],1.14)},180);
    this.notify();
  }
  revoke(){
    this.revoked=true;this.decision?.resolve(false);
    this.aborter?.abort();
    this.model?.native.dispose();
    this.meta=undefined;this.documentId=null;this.issues=[];this.logs=[];this.points=[];
    this.lastChange=undefined;this.lastExport=undefined;
    this.engine?.destroy();this.notify();
  }
  focus(bounds:Bounds,margin=1.45){
    validBox(bounds);check(Number.isFinite(margin)&&margin>=1&&margin<=100,'INVALID_BOUNDS');
    this.engine.cancelPendingRefit();this.model.native.zoom(bounds,margin);
  }
  asSnapshot(reviewOnly=false):Snapshot{
    const {objects,layers,active}=this.model.state;
    return {schema:'dwg-workbench/1',revision:this.version,fileRef:this.fileRef,issues:this.issues,
      edits:reviewOnly?undefined:{objects:[...objects],layers,active}};
  }
  state(){
    return {documentId:this.documentId,revision:this.revision,fileName:this.name,displayName:this.template?tr('未命名图纸','Untitled drawing'):this.name,version:this.version,editable:this.editable,dirty:this.dirty,
      layout:this.layout,units:this.units,viewport:this.viewport(),panel:this.panel,variant:this.variant,
      selection:this.model?.selection??[],layer:this.model?.state.active,tool:this.tool,points:this.points,pendingEdit:this.pendingEdit,issue:this.activeReview,reviewFilter:this.reviewFilter,
      drafts:this.drafts,draftId:this.draftId,pending:this.pending,undo:this.model?.undo.length||0,redo:this.model?.redo.length||0,loading:this.loading,busy:this.busy,
      orientation:this.engine?.getOrientationState(),options:this.options,...this.app('page.state',{},'user')};
  }
  private get optionsForAudit(){return {documentId:this.documentId,version:this.version,layout:this.layout,revision:this.revision}}
  private async updateIssue(op:string,a:Params,caller:Caller){
    check(this.version,'READ_ONLY');
    const author=caller==='agent'?'Agent':this.actor;
    let next:ReviewIssue;
    if(op==='review.create'){
      check(this.grant?.role!=='reviewer','ROLE_DENIED');validBox(a.bounds);
      check(typeof a.title==='string'&&a.title.trim()&&a.title.length<=128,'INVALID_TITLE');
      next={id:crypto.randomUUID(),title:a.title.trim(),note:String(a.note||'').slice(0,4000),
        author,status:'pending',bounds:a.bounds,units:this.units,layout:this.layout,fileRef:this.fileRef,revision:this.version,log:[]};
    }else{
      const issue=this.issues.find(i=>i.id===a.id);
      check(issue,'UNKNOWN_ISSUE');checkIssue(issue,this.version,this.fileRef);
      check((issue.status==='pending'&&['confirmed','rejected'].includes(a.status))||
        (issue.status!=='pending'&&a.status==='pending'),'INVALID_STATUS');
      if(this.grant)check(a.status==='pending'
        ? this.grant.role==='inspector'&&issue.author===author&&issue.status==='rejected'
        : this.grant.role==='reviewer'&&issue.author!==author,'ROLE_DENIED');
      next={...issue,status:a.status};
    }
    const comment=String(a.comment||'').trim().slice(0,1500);
    check(next.status!=='rejected'||comment,'COMMENT_REQUIRED',tr('请填写退回原因','Give a reason for returning this issue'));
    next.log=[...next.log,{actor:author,at:time(),action:next.status,...(comment?{comment}:{})}];
    const current=this.documentId;
    await notifyReviewHost('review.changed',next);
    check(current===this.documentId,'WRONG_DOCUMENT');
    const listIndex=this.reviewList.findIndex(i=>i.id===next.id);
    this.issues=op==='review.create'?[next,...this.issues]:this.issues.map(i=>i.id===next.id?next:i);
    this.activeReview=next.id;this.panel='review';this.revision++;this.gesture=undefined;
    if(op==='review.create')this.reviewFilter='';
    if(this.reviewFilter&&next.status!==this.reviewFilter){
      const remaining=this.reviewList;
      this.activeReview=remaining[Math.max(0,Math.min(listIndex,remaining.length-1))]?.id??'';
      if(this.review&&this.review.layout===this.layout)this.focus(this.review.bounds,3.1);
    }
    if(!this.inHost)this.dirty=true;
    if(op==='review.create'&&this.tool==='review')this.setTool('pan');
    return next;
  }
  private focusIssue(id:string){
    const i=this.issues.find(q=>q.id===id);check(i,'UNKNOWN_ISSUE');checkIssue(i,this.version,this.fileRef);
    check(normalizedLayout(i.layout)===this.layout&&i.units===this.units,'WRONG_LAYOUT');
    this.panel='review';this.activeReview=i.id;
    if(this.reviewFilter&&i.status!==this.reviewFilter)this.reviewFilter='';
    this.focus(i.bounds,3.1);
    return i;
  }
  private setTool(tool:string,props:Params={},points:Point[]=[]){
    check(interactionTools.includes(tool),'INVALID_TOOL');
    if(isEditTool(tool)){check(this.editable,'READ_ONLY');check(this.onModel,'MODEL_ONLY')}
    if(tool==='review'){check(this.version,'READ_ONLY');check(this.grant?.role!=='reviewer','ROLE_DENIED')}
    check(Array.isArray(points)&&points.length<=10000,'INVALID_POINT');
    const prepared=points.map(validPoint);
    check(props&&typeof props==='object'&&!Array.isArray(props)&&props.preview===undefined,'INVALID_ARGUMENT');
    if(props.forEdit!==undefined){
      check(this.editable&&this.onModel,'READ_ONLY');
      check(tool==='select'&&typeof props.forEdit==='string'&&Object.hasOwn(geometryCommands,props.forEdit),'INVALID_TOOL');
    }
    if(isTransform(tool)&&points.length)check(this.model.selection.length,'SELECT_ENTITY');
    this.tool=tool;this.toolProps=props;this.points=prepared;this.gesture=undefined;this.measurement=undefined;
    this.engine.setViewMode('pan');
    return {tool,points};
  }
  private finish(ref:string){
    const type=this.tool;
    if(isTransform(type)){
      check(this.points.length===2,'INVALID_POINT');
      const [base,end]=this.points;
      const result=this.modify('edit.'+type,{dx:end.x-base.x,dy:end.y-base.y,dz:(end.z??0)-(base.z??0)},ref);
      this.setTool('select');
      return result;
    }
    check(drawingTools.includes(type),'INVALID_TOOL');
    const args={...this.toolProps,type,points:this.points};
    const result=this.modify('draw.create',args,ref);
    this.setTool('select');return result;
  }
  private modify(operation:string,args:Params,ref:string){
    check(this.editable,'READ_ONLY');
    check(this.onModel,'MODEL_ONLY');
    const entry=operation==='history.undo'||operation==='history.redo'
      ?this.model.reverse(operation==='history.redo'):this.model.change(operation,args,ref);
    if(args.preview!==true){
      this.revision++;this.dirty=true;this.lastChange=entry;this.preview=undefined;
    }else this.preview={change:entry,revision:this.revision};
    return {ids:entry.ids,selection:entry.after.selection,revision:this.revision,bounds:entry.bounds,
      preview:args.preview===true,steps:entry.steps,ref:entry.ref,
      changes:entry.ids.slice(0,100).map(id=>{
        const before=entry.before.objects.has(id)?entry.before.objects.get(id):this.model.native.get(id);
        const after=entry.after.objects.has(id)?entry.after.objects.get(id):this.model.native.get(id);
        return {id,before:shortSummary(operation==='history.undo'?after:before),after:shortSummary(operation==='history.undo'?before:after)};
      })};
  }

  private async file(op:string,a:Params,signal:AbortSignal){
    const form=a.format;
    const base=this.template?tr('未命名','Untitled'):this.name.replace(/\.dwg$/i,'');
    const doc=this.documentId;
    const guard=()=>{check(!signal.aborted,'CANCELLED');check(this.documentId===doc,'WRONG_DOCUMENT')};
    check(!this.inHost,'PERMISSION_DENIED');
    if(op==='document.print'){
      const {printView}=await import('./graphics/print');guard();await printView(guard);return {requested:true};
    }
    if(form==='log'){
      download(new Blob([JSON.stringify(this.logs,null,2)],{type:'application/json'}),base+'.operations.json');
      return {requested:true};
    }
    check(this.version,'READ_ONLY');
    if(op==='document.save'){
      const savedAt=time();
      const draft={...this.asSnapshot(),savedAt,journal:this.logs.slice(0,1000),draftRevision:this.revision};
      await localProject(this.projectKey,this.draftId,draft,this.draftSavedAt);guard();
      this.draftSavedAt=savedAt;this.dirty=false;this.saved=true;
      this.drafts=await drafts(this.projectKey);guard();
      this.message(tr('本地草稿已保存，原图未改动','Local draft saved. Source unchanged.'));
      return {saved:true,revision:this.revision};
    }
    if(op==='document.restore'||op==='document.import'){
      const draftId=a.id??this.drafts[0]?.id;
      if(op==='document.restore')check(this.drafts.some(d=>d.id===draftId),'NO_PROJECT');
      const data=op==='document.restore'?await localProject(this.projectKey,draftId):await pickProject(signal);guard();
      check(data,'NO_PROJECT');
      if(this.dirty||this.draft)check(await this.ask({title:tr('恢复记录','Restore record'),
        detail:tr('当前未保存的修改将被替换。','This will replace your unsaved changes.'),danger:true,
        action:tr('替换','Replace')},signal),'CANCELLED');
      guard();
      const issues=restoreProject(this.model,data,this.version,this.fileRef);
      this.issues=issues;this.activeReview=issues[0]?.id||'';this.reviewFilter='';
      if(op==='document.restore'){
        this.draftId=draftId;this.draftSavedAt=data.savedAt;
        this.revision=Math.max(this.revision,data.draftRevision||0);
        const keep=this.logs.filter(r=>r.operation==='document.loaded'||r.operation==='document.open');
        const seen=new Set(keep.map(r=>r.id));
        this.logs=[...keep,...(data.journal??[]).filter(r=>r.version===this.version&&!seen.has(r.id))].slice(0,1000);
      }else if(data.edits){
        this.draftId=crypto.randomUUID();this.draftSavedAt=undefined;
      }
      this.dirty=op==='document.import';this.revision++;this.setTool('pan');
      if(issues.length){this.panel='review';if(this.layout===issues[0].layout)this.focusIssue(this.activeReview)}
      this.message(tr('已恢复同版记录','Restored matching revision'));
      return {issues:issues.length,changes:this.model.state.objects.size};
    }
    if(form==='project'||form==='review'){
      const data=this.asSnapshot(form==='review');
      download(new Blob([JSON.stringify(data)],{type:'application/json'}),base+'.'+form+'.json');
      return {requested:true};
    }
    check(this.editable,'READ_ONLY');
    check(form==='dwg'||form==='dxf','INVALID_FORMAT');
    check(this.onModel,'MODEL_ONLY');
    const {blob,report}=await makeCopy(this.meta!.original!,this.model,form,signal);
    guard();this.lastExport=report;
    const warnings=report.warnings||[];
    check(await this.ask({title:tr('核对副本','Review copy')+' · '+form.toUpperCase(),
      detail:tr('原图保持不变。请用专业 CAD 复核副本的关键内容。','The original stays unchanged. Check key details in a professional CAD reader.'),
      action:tr('另存副本','Save copy'),report},signal),'CANCELLED');
    guard();
    const name=base+'-v'+this.revision+'-copy.'+form;
    if(window.electronAPI?.saveCadCopy){
      const r=await window.electronAPI.saveCadCopy({defaultFileName:name,buffer:await blob.arrayBuffer(),format:form});
      check(r.ok,r.canceled?'CANCELLED':'SAVE_FAILED',r.error);
    }else download(blob,name);
    this.message(tr('副本已交给系统保存，原图未改动','Copy sent to the system. Source unchanged.'));
    return {format:form,bytes:blob.size,warningCount:warnings.length,lossless:false,requested:true};
  }
  private async dispatch(op:string,a:Params,caller:Caller,id:string,signal:AbortSignal):Promise<any>{
    const m=this.model;
    switch(op){
      case 'operations.list':return {operations:[...OperationRegistry.values()],geometry:geometryCommands};
      case 'session.state':return this.state();
      case 'ui.capture':return {target:a.target||'canvas'};
      case 'history.list':return listPage(this.logs.filter(r=>
        (!a.operation||r.operation===a.operation)&&(!a.result||r.result===a.result)&&(!a.source||r.source===a.source)
        &&(!a.actor||r.actor===a.actor)&&(!a.documentId||r.documentId===a.documentId)
        &&(!a.after||r.at>=a.after)&&(!a.before||r.at<=a.before)),a);
      case 'settings.read':return {...this.options,...await this.app(op,a,caller)};
      case 'settings.update':{
        const next={...this.options};
        for(const [key,value] of Object.entries(a)){
          if(key==='language'){check(value==='zh'||value==='en','INVALID_SETTING');continue}
          check((Object.hasOwn(next,key)||['defense','saveToWorkspace'].includes(key))&&typeof value==='boolean','INVALID_SETTING');
          if(Object.hasOwn(next,key))next[key as keyof typeof next]=value;
        }
        check(!(a.ortho&&a.polar),'INVALID_SETTING');
        if(a.ortho)next.polar=false;
        if(a.polar)next.ortho=false;
        const appOptions=await this.app(op,a,caller);
        if(a.grid!==undefined)this.explicitGrid=true;
        this.options=next;
        return {...this.options,...appOptions};
      }
      case 'panel.set':
        if(a.panel!==undefined)check(panelNames.includes(a.panel),'UNKNOWN_PANEL');
        if(a.variant!==undefined)check(layoutModes.includes(a.variant),'UNKNOWN_VARIANT');
        if(a.width!==undefined)check(Number.isFinite(a.width),'INVALID_WIDTH');
        if(a.panel==='batch')check(this.editable&&this.onModel,'READ_ONLY');
        if(a.reviewFilter!==undefined){
          check(['','pending','rejected','confirmed'].includes(a.reviewFilter),'INVALID_STATUS');
          this.reviewFilter=a.reviewFilter;
          if(!this.reviewList.some(i=>i.id===this.activeReview)){
            const first=this.reviewList[0];
            this.activeReview=first?.id??'';
            if(first&&first.layout===this.layout)this.focus(first.bounds,3.1);
            this.revision++;
          }
        }
        if(a.panel!==undefined)this.panel=a.panel;
        if(a.variant!==undefined){
          this.variant=a.variant;this.panel='review';
          if(!this.inHost){const url=new URL(location.href);url.searchParams.set('variant',a.variant);history.replaceState(history.state,'',url)}
        }
        if(a.width!==undefined)this.width=Math.max(300,Math.min(560,a.width));
        return {panel:this.panel,variant:this.variant,width:this.width,reviewFilter:this.reviewFilter};
      case 'viewport.fit':{
        const ext=selectedBounds(m.entities);
        if(this.template)this.focus(ext||[0,0,420,297],1.12);else await this.engine.fitToView();
        return {bounds:this.viewport()};
      }
      case 'viewport.setBounds':this.focus(a.bounds,a.margin);return {bounds:a.bounds};
      case 'viewport.navigate':{
        const b=this.viewport();check(b,'NO_DOCUMENT');
        const f=Number(a.factor??1);check(Number.isFinite(f)&&f>0,'INVALID_ZOOM');
        const x=(b[0]+b[2])/2+Number(a.dx??0),y=(b[1]+b[3])/2+Number(a.dy??0);
        const w=Math.abs(b[2]-b[0])/2/f,h=Math.abs(b[3]-b[1])/2/f;
        const next:Bounds=[x-w,y-h,x+w,y+h];this.focus(next,1);return {bounds:next};
      }
      case 'viewport.orientation':{
        if(a.mode!==undefined)check(['2d','3d'].includes(a.mode),'INVALID_VIEW');
        if(a.preset!==undefined)check(views.includes(a.preset),'INVALID_VIEW');
        if(a.projection!==undefined)check(['orthographic','perspective'].includes(a.projection),'INVALID_VIEW');
        if(a.roll!==undefined)check(Number.isFinite(a.roll),'INVALID_VIEW');
        if(a.mode)this.engine.setDimensionMode(a.mode);
        if(a.preset)this.engine.setViewPreset(a.preset);
        if(a.projection)this.engine.setProjectionMode(a.projection);
        if(a.roll!==undefined)this.engine.setPlanarRoll(a.roll);
        if(!this.onModel)this.setTool('pan');
        return this.engine.getOrientationState();
      }
      case 'layout.set':{
        check(m.native.info().layouts.includes(a.name),'WRONG_LAYOUT');
        this.setTool('pan');m.select({ids:[]});await m.native.setLayout(a.name);
        m.native.hide(this.layout==='Model'?[...m.state.objects.keys()].filter(id=>id.startsWith('src:')):[]);
        this.activeReview='';return m.native.info();
      }
      case 'tool.set':return this.setTool(a.tool,a.props,a.points);
      case 'tool.cancel':this.preview=undefined;return this.setTool('pan');
      case 'tool.point':{
        check(isEditTool(this.tool)||this.tool==='measure','INVALID_TOOL');
        if(isTransform(this.tool))check(m.selection.length,'SELECT_ENTITY');
        const p=typeof a.point==='string'?parsePoint(a.point,this.points.at(-1)):validPoint(a.point);
        this.points=[...this.points,p];
        if(this.tool==='measure'&&this.points.length===2){
          this.measurement={a:this.points[0],b:p};this.points=[];return this.measurement;
        }
        return {points:this.points};
      }
      case 'tool.finish':return this.finish(id);
      case 'selection.set':{
        const result=m.select(a);
        if(isTransform(this.tool))this.points=[];
        return result;
      }
      case 'entity.query':return m.query(a);
      case 'entity.measure':return m.measure(a);
      case 'layer.list':return {...m.native.info(),layers:m.state.layers,active:m.state.active};
      case 'history.focus':{
        const row=this.logs.find(r=>r.id===a.id);
        check(row&&row.version===this.version,'VERSION_CONFLICT');
        check(row.layout===this.layout,'WRONG_LAYOUT');
        check(row.bounds,'INVALID_BOUNDS');this.focus(row.bounds,2);return {bounds:row.bounds};
      }
      case 'review.list':return listPage(this.issues.filter(i=>
        (!a.id||i.id===a.id)&&(!a.status||i.status===a.status)&&(!a.layout||i.layout===a.layout)),a);
      case 'review.import':{
        check(caller==='host'&&!!this.grant,'PERMISSION_DENIED');
        for(const issue of a.issues)checkIssue(issue,this.version,this.fileRef);
        this.issues=a.issues;this.activeReview='';this.reviewFilter='';this.panel='review';return {count:this.issues.length};
      }
      case 'review.focus':return this.focusIssue(a.id);
      case 'review.create':case 'review.update':return this.updateIssue(op,a,caller);
      case 'document.save':case 'document.saveAs':case 'document.import':case 'document.restore':case 'document.print':
        return this.file(op,a,signal);
      default:
        if(op==='layer.set'||op==='transaction.apply'||op==='draw.create'||op.startsWith('edit.')||op==='history.undo'||op==='history.redo')
          return this.modify(op,a,id);
        return await this.app(op,a,caller);
    }
  }
  async execute(operation:string,a:Params={},caller:Caller='user',request?:DwgAgentRequest):Promise<any>{
    const start=performance.now(),id=crypto.randomUUID();
    const spec=OperationRegistry.get(operation);
    const record:LogEntry={id,operation,source:caller,at:time(),actor:caller==='agent'?'Agent':this.actor,
      ...this.optionsForAudit,session:request?.sessionId,result:'ok',elapsed:0,parameters:summary(a)};
    if(operation==='tool.finish')record.parameters={...record.parameters,type:this.tool,points:this.points.length};
    const controller=new AbortController();
    let exclusive=false;
    try{
      if(request?.bridgeError)throw new OperationError(request.bridgeError.code,request.bridgeError.message);
      check(spec||(caller==='host'&&operation==='review.import'),'UNKNOWN_OPERATION');
      check(!this.revoked,'PERMISSION_DENIED');
      if(a.preview!==undefined)check(typeof a.preview==='boolean'&&
        (operation==='draw.create'||operation==='transaction.apply'||operation==='layer.set'||operation.startsWith('edit.')),'INVALID_ARGUMENT');
      if(caller==='agent'){
        check(request&&spec&&scopeOrder[request.scope]>=scopeOrder[spec.scope],'PERMISSION_DENIED');
        if(request.documentId!==undefined)check(request.documentId===this.documentId,'WRONG_DOCUMENT');
        if(operation==='tool.set'&&(isEditTool(a.tool)||a.props?.forEdit))check(request.scope==='edit','PERMISSION_DENIED');
        if(operation==='tool.point'&&isEditTool(this.tool))check(request.scope==='edit','PERMISSION_DENIED');
        if(spec.target==='document'&&spec.scope==='edit'){
          check(request.documentId===this.documentId,'WRONG_DOCUMENT');
          check(String(request.expectedRevision)===String(this.revision),'VERSION_CONFLICT');
        }
      }
      if(operation==='job.cancel'){
        check(this.aborter&&(!a.requestId||a.requestId===this.busyId),'NO_JOB');
        this.aborter.abort();return {requested:true};
      }
      if(spec?.target==='document')check(this.documentId&&this.model&&!this.loading,'NO_DOCUMENT');
      if(this.inHost){
        check(caller!=='agent'&&!/^(document|workspace|cache|navigation|system)\./.test(operation)&&(!spec||spec.scope!=='edit'||operation.startsWith('review.')),'PERMISSION_DENIED');
      }
      if(spec?.scope!=='read'){
        check(!this.busy&&!this.decision,'BUSY');
        if(caller==='agent'&&(spec?.approval||(operation==='settings.update'&&a.saveToWorkspace!==undefined)))
          check(request?.approved,'PERMISSION_DENIED');
        if(['document.saveAs','document.save','document.import','document.restore','document.print','review.create','review.update','layout.set'].includes(operation)){
          exclusive=true;this.busy=operation;this.aborter=controller;this.busyId=request?.requestId||id;this.notify();
        }
      }
      if(caller==='agent'&&request&&!request.probe&&spec?.scope!=='read')this.interactiveRequest=request.requestId;
      const out=await this.dispatch(operation,a,caller,id,controller.signal);
      if(caller==='user'&&operation==='tool.finish'&&drawingTools.includes(record.parameters?.type))this.lastDrawing=record.parameters!.type;
      // Selection and in-progress geometry are shared input. Invalidate stale Agent intent even before an edit.
      if(['selection.set','tool.set','tool.point','tool.cancel','layout.set','review.focus'].includes(operation))this.revision++;
      if(this.preview&&this.preview.revision!==this.revision)this.preview=undefined;
      if(out?.preview===true)record.result='preview';
      record.revision=this.revision;
      if(operation.startsWith('document.')&&this.documentId)Object.assign(record,this.optionsForAudit);
      if(out?.bounds&&Array.isArray(out.bounds))record.bounds=out.bounds;
      if(out?.ids&&Array.isArray(out.ids))record.ids=out.ids.slice(0,100);
      if(operation==='selection.set'&&record.ids?.length)record.bounds=selectedBounds(this.model.query({ids:record.ids}).items);
      if(Array.isArray(out?.changes)){record.changes=out.changes;record.steps=out.steps;record.linked=out.ref!==id?out.ref:undefined}
      return out??{ok:true};
    }catch(e){
      record.result=controller.signal.aborted||(e as any)?.code==='CANCELLED'||(e as any)?.name==='AbortError'||(e as any)?.message==='CANCELLED'?'cancelled':'failed';
      record.code=e instanceof OperationError?e.code:record.result==='cancelled'?'CANCELLED':'FAILED';
      if(record.result==='cancelled')throw new OperationError('CANCELLED');
      throw e;
    }finally{
      if(request&&this.interactiveRequest===request.requestId)this.interactiveRequest=undefined;
      if(exclusive){this.busy='';this.aborter=undefined;this.busyId=''}
      if(!request?.probe&&!this.revoked){
        record.elapsed=Math.round(performance.now()-start);
        if(!['history.list','session.state','operations.list'].includes(operation)||record.result==='failed'){
          this.record(record);
        }
        this.notify();
      }
    }
  }
  run=(op:string,args:Params={})=>{void this.execute(op,args).catch(e=>this.message(reason(e),true))};
  connect(){
    const bridge=window.dwgAgent;
    if(!bridge||this.inHost)return ()=>{};
    const off=bridge.onRequest(async request=>{
      try{
        const data=await this.execute(request.operation,request.args,'agent',request);
        bridge.respond(request.id,{ok:true,data});
      }catch(e){
        bridge.respond(request.id,{ok:false,error:{code:e instanceof OperationError?e.code:'FAILED',message:reason(e)}});
      }
    });
    const offStatus=bridge.onStatus(s=>{
      if(!s.connected&&this.decision?.request)this.decision.resolve(false);
      this.bridge=s;this.notify()
    });
    const offCancel=bridge.onCancel(id=>{
      if(this.decision?.request===id)this.decision?.resolve(false);
      if(id===this.busyId)this.aborter?.abort()
    });
    void bridge.status().then(s=>{this.bridge=s;this.notify()});
    return ()=>{off();offStatus();offCancel()};
  }
}
