import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowDownToLine, Check, ChevronLeft, ChevronRight, CircleCheck, CircleDot, Clock3, CornerDownLeft, Crosshair, Eye, EyeOff, History, Layers3, ListChecks, LocateFixed, LockKeyhole, LockKeyholeOpen, MousePointer2, Plus, RotateCcw, Search, Settings2, Snowflake, Sun, Undo2, X} from 'lucide-react';
import type {UI} from './Studio';
import {tr,type LogEntry} from './ApplicationService';
import {ToolPalette,choose,label} from './ToolPalette';
import {actionName,resultName} from './operationText';
import {CopyReport} from './DecisionLayer';
import {BatchEditor} from './BatchEditor';
import {measureEntity} from './geometry';
import type {ReviewIssue} from './model';
const fmt=(v:number)=>Number(v.toFixed(3)).toLocaleString('en-US',{maximumFractionDigits:3});
const textStatus=(status:string)=>status==='confirmed'?tr('已复核','Verified'):status==='rejected'?tr('待整改','Returned'):tr('待复核','Pending');
const at=(s:string)=>new Date(s).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
function Status({value}:{value:ReviewIssue['status']}){
  const Icon=value==='pending'?Clock3:value==='rejected'?Undo2:CircleCheck;
  return <span className={'cd-pill '+value}><Icon/>{textStatus(value)}</span>
}
function Detail({service:s,modal}:UI){
  const [history,show]=useState(false);
  const i=s.review;
  if(!i)return <div className="cd-empty"><LocateFixed/>{s.reviewFilter&&!s.reviewList.length?tr('此状态没有问题','No matching issues'):s.issues.length?tr('选择问题，定位到图纸','Select an issue to locate it'):tr('暂无复核记录','No issues yet')}
    {s.reviewFilter&&<button className="cd-subtle" onClick={()=>s.run('panel.set',{reviewFilter:''})}>{tr('查看全部','Show all')}</button>}
    {s.grant?.role!=='reviewer'&&s.version&&<button onClick={()=>s.run('tool.set',{tool:'review'})}><Plus/>{tr('框选提报','Mark an issue')}</button>}</div>;
  const [l,b,r,t]=i.bounds;
  const canReview=!s.grant||s.grant.role==='reviewer'&&s.grant.actor!==i.author;
  const canReturn=!s.grant||s.grant.role==='inspector'&&s.grant.actor===i.author&&i.status==='rejected';
  return <article className="cd-detail">
    <div className="cd-row"><code className="cd-index">#{String(s.issues.indexOf(i)+1).padStart(2,'0')}</code><h3>{i.title}</h3>
      <button title={tr('回到问题位置','Locate issue')} aria-label={tr('定位问题','Locate')} onClick={()=>s.run('review.focus',{id:i.id})}><LocateFixed/></button></div>
    <div className="cd-meta"><Status value={i.status}/><span>{i.author}</span><code title={i.revision}>{i.revision.slice(0,8)}</code></div>
    <div className="cd-tabs"><button aria-pressed={!history} onClick={()=>show(false)}>{tr('问题描述','Description')}</button><button aria-pressed={history} onClick={()=>show(true)}><History/>{tr('流转记录','Timeline')} {i.log.length}</button></div>
    <div className="cd-note">{history?
      (i.log.length?[...i.log].reverse().map((event,j)=><p key={j}><small>{at(event.at)} · {event.actor}</small> {textStatus(event.action)} {event.comment}</p>):tr('还没有流转记录','No events yet')):
      <><p>{i.note||i.title}</p>{i.log.at(-1)?.comment&&<p className="cd-return">{i.log.at(-1)?.comment}</p>}
      <div className="cd-meta"><Crosshair/><code>{fmt((r+l)/2)} · {fmt((b+t)/2)}</code><span>{i.units}</span></div></>}
    </div>
    {i.status==='pending'&&canReview?<div className="cd-buttons">
      <button onClick={()=>modal({kind:'reject',id:i.id})}><Undo2/>{tr('退回','Return')}</button>
      <button className="cd-action" data-action="review.update" disabled={!!s.busy}
        onClick={event=>{if(event.detail<=1)s.run('review.update',{id:i.id,status:'confirmed'})}}><Check/>{tr('确认复核','Confirm')}</button>
    </div>:i.status!=='pending'&&canReturn?<button className="cd-subtle" onClick={()=>s.run('review.update',{id:i.id,status:'pending'})}><RotateCcw/>{i.status==='confirmed'?tr('重新打开','Reopen'):tr('重新提交','Resubmit')}</button>:null}
  </article>
}
function Review(ui:UI){
  const s=ui.service;
  const filter=s.reviewFilter,items=s.reviewList;
  const list=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    list.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  },[s.activeReview,filter,s.variant]);
  if(s.variant==='B')return <Detail key={s.activeReview} {...ui}/>;
  return <>
    <div className="cd-list-part">
      <div className="cd-tabs">{['','pending','rejected','confirmed'].map(k=><button key={k} aria-pressed={filter===k} onClick={()=>s.run('panel.set',{reviewFilter:k})}>
        {k?textStatus(k):tr('全部','All')} <small>{s.issues.filter(i=>!k||i.status===k).length}</small>
      </button>)}</div>
      <div className="cd-scroll cd-list" ref={list}>{items.map(i=>
        <button key={i.id} data-review-id={i.id} className="cd-issue" aria-pressed={s.review===i} onClick={()=>s.run('review.focus',{id:i.id})}>
          <span className="cd-serial">{String(s.issues.indexOf(i)+1).padStart(2,'0')}</span>
          <strong title={i.title}>{i.title}</strong>
          {s.variant==='C'&&<><span>{i.author}</span><code>{i.layout}</code><code>{i.revision.slice(0,8)}</code></>}
          <Status value={i.status}/>
        </button>)}
      </div>
    </div>
    <Detail key={s.activeReview} {...ui}/>
  </>
}
function Layers({service:s}:UI){
  const {layers,active}=s.model.state;
  const [q,set]=useState('');
  return <div className="cd-inset">
    <form className="cd-field" onSubmit={e=>{e.preventDefault();const input=e.currentTarget.querySelector('input')!;if(input.value.trim()){s.run('layer.set',{name:input.value,active:true});input.value=''}}}>
      <input aria-label={tr('新图层','Layer name')} placeholder={tr('新图层名称','New layer')} required maxLength={100}/>
      <button title={tr('添加图层','Add layer')}><Plus/></button>
    </form>
    <input type="search" value={q} onChange={e=>set(e.target.value)} placeholder={tr('查找图层','Find layer')}/>
    <div className="cd-scroll">
      {layers.filter(l=>l.name.toLowerCase().includes(q.toLowerCase())).map(l=>{
        const update=(patch:object)=>s.run('layer.set',{name:l.name,...patch});
        return <div className={'cd-layer'+(l.name===active?' is-active':'')} key={l.name}>
          <input type="color" title={label('color')} value={l.color} onChange={e=>update({color:e.target.value})}/>
          <button className="cd-layer-name" title={l.name} onClick={()=>update({active:true})}>{l.name}</button>
          <button title={tr('显示或隐藏','Toggle visibility')} onClick={()=>update({visible:!l.visible})}>{l.visible?<Eye/>:<EyeOff/>}</button>
          <button title={tr('冻结或解冻','Freeze or thaw')} aria-pressed={l.frozen} onClick={()=>update({frozen:!l.frozen})}>{l.frozen?<Snowflake/>:<Sun/>}</button>
          <button title={tr('锁定或解锁','Toggle lock')} aria-pressed={l.locked} onClick={()=>update({locked:!l.locked})}>{l.locked?<LockKeyhole/>:<LockKeyholeOpen/>}</button>
        </div>
      })}
    </div>
    <div className="cd-meta">{tr('当前图层','Active layer')} <code>{active}</code></div>
  </div>
}
function Properties(ui:UI){
  const s=ui.service, m=s.model, ids=m.selection;
  const entity=ids.length?m.get(ids[0]):undefined;
  const keys=['move','copy','rotate','scale','mirror','offset','array','trim','extend','fillet','chamfer','delete'];
  if(!entity&&s.editable&&s.onModel&&s.template&&!m.entities.length)return <div className="cd-inset cd-quick">
    <h4>{tr('开始绘制','Start drawing')}</h4>
    {['line','rectangle','circle','polyline','text'].map((name,k)=>
      <button key={name} aria-pressed={s.tool===name} data-cad-command={name} onClick={()=>choose(ui,name)}>
        {label(name)}<kbd>{['L','R','C','P','T'][k]}</kbd></button>)}
    <hr/><button onClick={()=>s.run('panel.set',{panel:'commands'})}>{tr('全部命令','All commands')}<Search/></button>
    <button onClick={()=>s.run('panel.set',{panel:'layers'})}>{tr('管理图层','Manage layers')}<Layers3/></button>
    <p>{tr('按 / 输入坐标，按空格拖动画布。','Press / for coordinates. Hold Space to pan.')}</p>
  </div>;
  if(!entity)return <div className="cd-empty"><MousePointer2/>{tr('选择图元以查看属性','Select an object to inspect it')}
    <button className="cd-action" onClick={()=>s.run('tool.set',{tool:'select'})}>{tr('选择图元','Select geometry')}</button></div>;
  const stats=measureEntity(entity);
  const ro=entity.readOnly||!s.editable||!s.onModel;
  return <div className="cd-inset cd-scroll">
    <div className="cd-meta"><code>{ids.length>1?ids.length+' '+tr('个图元','entities'):label(entity.type)}</code><code>{entity.handle||entity.id.slice(0,8)}</code>{ro&&<code>{tr('只读','Read only')}</code>}</div>
    {ids.length===1&&<div className="cd-meta">
      {stats.length>0&&<span>{tr('长度','Length')} <code>{fmt(stats.length)} {s.units}</code></span>}
      {stats.area>0&&<span>{tr('面积','Area')} <code>{fmt(stats.area)} {s.units}²</code></span>}
    </div>}
    {ro?<p>{tr('保留源对象，可框选添加复核意见。','Preserve this source object. Mark it for review instead.')}</p>:<>
      <form key={s.revision+ids.join()} className="cd-form" onSubmit={e=>{
        e.preventDefault();const fields=new FormData(e.currentTarget);const a:Record<string,any>={};
        for(const [k,v] of fields.entries()){
          if(v===''||String(v)===String((entity as any)[k]??''))continue;
          if(k==='color'&&!entity.color&&v==='#ffffff')continue;
          a[k]=['radius','rotation','lineWeight','height','scale'].includes(k)?Number(v):v;
        }
        if(Object.keys(a).length)s.run('edit.properties',a);
      }}>
        <label>{label('layer')}<select name="layer" defaultValue={entity.layer}>{m.state.layers.map(l=><option key={l.name}>{l.name}</option>)}</select></label>
        <label>{label('color')}<input name="color" type="color" defaultValue={entity.color||'#ffffff'}/></label>
        <label>{tr('线型','Line type')}<select name="lineType" defaultValue={entity.lineType||''}><option value="">{tr('随图层','By layer')}</option>{[...new Set([entity.lineType,'Continuous','DASHED','CENTER','HIDDEN'].filter(Boolean))].map(k=><option key={k}>{k}</option>)}</select></label>
        <label>{label('lineWeight')} · mm<input type="number" step="any" min={0} name="lineWeight" defaultValue={entity.lineWeight}/></label>
        {ids.length===1&&(['text','height','rotation','radius','scale'] as const).map(k=>entity[k]!=null&&<label key={k}>{label(k)}<input step="any" type={k==='text'?'text':'number'} name={k} defaultValue={entity[k]}/></label>)}
        <button className="cd-action">{tr('应用属性','Apply properties')}</button>
      </form>
      <div className="cd-transforms">{keys.map(k=><button key={k} onClick={()=>choose(ui,k)}>{label(k)}</button>)}</div>
      <button onClick={()=>s.run('panel.set',{panel:'commands'})}>{tr('更多修改命令','All commands')}</button>
    </>}
    {ids.length===1&&<><h4>{tr('坐标','Coordinates')}</h4>{entity.points.slice(0,60).map((p,i)=><code key={i}>{i+1}　{[p.x,p.y,p.z??0].map(n=>+n.toFixed(4)).join(' , ')}</code>)}</>}
  </div>
}
function Log({service:s}:UI){
  const [filter,search]=useState(''),[source,set]=useState(''),[status,setStatus]=useState('');
  const list=s.logs.filter(i=>(!source||i.source===source)&&(!status||i.result===status)&&[actionName(i),i.id,i.operation,i.actor,i.version,i.documentId,i.at,i.ids?.join(',')].join(' ').toLowerCase().includes(filter.toLowerCase()));
  return <div className="cd-inset">
    <input type="search" placeholder={tr('命令、对象、版本、日期…','Command, object, version, date…')} value={filter} onChange={e=>search(e.target.value)}/>
    <div className="cd-meta">
      <select aria-label={tr('来源','Source')} value={source} onChange={e=>set(e.target.value)}><option value="">{tr('全部来源','All sources')}</option><option value="agent">Agent</option><option value="user">{tr('人工','Human')}</option><option value="host">{tr('业务系统','Host')}</option></select>
      <select value={status} aria-label={tr('结果','Result')} onChange={e=>setStatus(e.target.value)}><option value="">{tr('全部结果','All results')}</option>{['ok','failed','cancelled','preview'].map(k=><option key={k} value={k}>{resultName(k)}</option>)}</select>
      {!s.inHost&&<button onClick={()=>s.run('document.saveAs',{format:'log'})} title={tr('导出日志','Export log')}><ArrowDownToLine/></button>}
    </div>
    <div className="cd-scroll cd-log">
      {s.lastExport&&<details className="cd-copy-report"><summary>{tr('最近的副本检查','Latest copy check')}</summary><CopyReport report={s.lastExport}/></details>}
      {list.map(i=><details key={i.id}>
        <summary><span className={'cd-dot '+i.result}/><strong title={i.operation}>{actionName(i)}</strong><small>{at(i.at)}</small><span>{i.actor} · v{i.revision} · {i.elapsed} ms</span></summary>
        <div className="cd-log-info"><div className="cd-meta"><code>{i.operation}</code><code>{resultName(i.result)} {i.code}</code></div><small>{i.at}</small>
          <code>{i.id}</code><span>{i.layout} · {i.version.slice(0,8)}</span>
          {!!Object.keys(i.parameters||{}).length&&<code>{JSON.stringify(i.parameters)}</code>}
          {i.steps&&i.steps.length>1&&<span>{i.steps.join(' → ')}</span>}
          {i.linked&&<code>↪ {i.linked}</code>}
          {Array.isArray(i.changes)&&i.changes.map(c=><div key={c.id}><small>{c.id}</small>{c.before&&<code className="cd-minus">− {c.before}</code>}{c.after&&<code className="cd-plus">+ {c.after}</code>}</div>)}
          {i.bounds&&<button onClick={()=>s.run('history.focus',{id:i.id})}><Crosshair/>{tr('定位到图纸','Locate on drawing')}</button>}
        </div>
      </details>)}
      {!list.length&&<small>{tr('暂无匹配记录','No matching activity')}</small>}
    </div>
    <button className="cd-subtle" onClick={()=>s.run('settings.update',{motion:!s.options.motion})}>{tr('操作动效','Motion')} · {s.options.motion?tr('开','On'):tr('关','Off')}</button>
  </div>
}

export function Inspector(ui:UI){
  const s=ui.service,p=s.panel;
  const names={review:tr('图纸复核','Review'),layers:tr('图层','Layers'),properties:tr('属性','Properties'),history:tr('操作日志','Activity'),commands:tr('命令','Commands'),batch:tr('批量编辑','Batch edit'),none:''};
  const Icon=p==='review'?ListChecks:p==='layers'?Layers3:p==='history'?History:Settings2;
  return <aside data-cad-panel={p} className="cd-inspector">
    {(s.variant!=='B'||p!=='review')&&<header><Icon/><h3>{names[p]}</h3>
      {p==='review'&&<>
        <span className="cd-pending">{s.pending} {tr('待复核','pending')}</span>
        <div className="cd-next-issue">
          <button aria-label={tr('上一条问题','Previous issue')} title={tr('上一条问题 · ↑','Previous issue · ↑')} disabled={s.reviewList.length<2} onClick={()=>s.stepReview(-1)}><ChevronLeft/></button>
          <button aria-label={tr('下一条问题','Next issue')} title={tr('下一条问题 · ↓','Next issue · ↓')} disabled={s.reviewList.length<2} onClick={()=>s.stepReview(1)}><ChevronRight/></button>
        </div>
      </>}
      <button onClick={()=>s.run('panel.set',{panel:'none'})} aria-label={tr('收起','Close')}><X/></button></header>}
    <div className="cd-resize" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{
      if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.closest('main')!.style.setProperty('--cad-width',Math.max(300,Math.min(560,innerWidth-e.clientX))+'px');
    }} onPointerUp={e=>s.run('panel.set',{width:innerWidth-e.clientX})}/>
    {p==='review'?<Review {...ui}/>:p==='history'?<Log {...ui}/>:p==='layers'?<Layers {...ui}/>:p==='commands'?<ToolPalette {...ui}/>:p==='batch'?<BatchEditor {...ui}/>:<Properties {...ui}/>}
  </aside>
}
