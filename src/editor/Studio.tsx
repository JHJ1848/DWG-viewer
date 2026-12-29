import React, {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {ArrowDownToLine, ChevronDown, ChevronLeft, ChevronRight, Circle, Command, DraftingCompass, Expand, Eye, FilePlus2, FileStack, FolderOpen, Hand, History, Layers3, ListChecks, LocateFixed, Maximize, MousePointer2, PanelRight, PanelRightClose, PencilRuler, Plus, Redo2, Ruler, Save, ScanLine, Settings2, Slash, Square, Table2, Undo2, X, Zap, type LucideIcon} from 'lucide-react';
import {ApplicationService, tr, type Panel, type Variant} from './ApplicationService';
import {useLanguage} from '../utils/language';
import {CanvasTools} from './CanvasTools';
import {Inspector} from './Inspector';
import {CommandLine, ToolPalette, useEditorKeys, type Modal, ModalLayer,choose,continueEdit,label} from './ToolPalette';
import {Copy,Keyboard,Move,ScanSearch,Trash2,Plug,PauseCircle} from 'lucide-react';
import {undoInput,zoomSelection} from './interaction';
import type {Point} from './model';
import './Studio.css';

export type UI={service:ApplicationService;modal:(m:Modal)=>void};
function Icon({label,icon:Glyph,active,disabled,action,k,anchor}:{label:string;icon:LucideIcon;active?:boolean;disabled?:boolean;action:()=>void;k?:string;anchor?:string}){
  return <button type="button" className="cd-icon" data-action={anchor} title={label+(k?' · '+k:'')} aria-label={label} aria-pressed={active} disabled={disabled} onClick={action}><Glyph/></button>
}
function Frame({service:s}: {service:ApplicationService}){
  const current=s.review;
  const list=s.reviewList,n=list.indexOf(current!);
  return <div className="cd-row cd-pager">
    <Icon icon={ChevronLeft} label={tr('上一条','Previous')} k="↑" disabled={!list.length} action={()=>s.stepReview(-1)}/>
    <span>{Math.max(0,n+1)} / {list.length}</span>
    <Icon icon={ChevronRight} label={tr('下一条','Next')} k="↓" disabled={!list.length} action={()=>s.stepReview(1)}/>
  </div>;
}
function SelectionActions(ui:UI){
  const s=ui.service;
  const ids=s.model.selection;
  if(!ids.length||!['pan','select'].includes(s.tool)||s.preview||s.busy||s.inHost||!s.onModel)return null;
  const first=s.model.get(ids[0]);
  const editable=s.editable&&!first?.readOnly;
  return <div className="cd-selection" role="toolbar" aria-label={tr('选中对象','Selection')}>
    <span>{tr('已选','Selected')} {ids.length}</span>
    {s.pendingEdit&&<button className="cd-action" onClick={()=>continueEdit(ui)}>{label(s.pendingEdit)}{s.pendingEdit!=='delete'&&<kbd>↵</kbd>}</button>}
    {editable&&!s.pendingEdit&&<>
      <button title={tr('移动 · M','Move · M')} onClick={()=>s.run('tool.set',{tool:'move'})}><Move/>{tr('移动','Move')}</button>
      <button title={tr('复制 · Shift+C','Copy · Shift+C')} onClick={()=>s.run('tool.set',{tool:'copy'})}><Copy/>{tr('复制','Copy')}</button>
    </>}
    <Icon icon={Settings2} label={tr('对象属性','Object properties')} k="Ctrl+1" action={()=>s.run('panel.set',{panel:'properties'})}/>
    <Icon icon={ScanSearch} label={tr('放大到选区','Zoom to selection')} action={()=>zoomSelection(s)}/>
    {editable&&!s.pendingEdit&&<Icon icon={Trash2} label={tr('删除所选对象','Delete selection')} k="Del" action={()=>s.run('edit.delete')}/>}
    <span className="cd-rule"/><Icon icon={X} label={tr('取消选择','Deselect')} k="Esc" action={()=>s.run('selection.set',{ids:[]})}/>
  </div>
}

function CanvasMenu({ui,point,close}:{ui:UI;point:Point;close:()=>void}){
  const {service:s}=ui,ref=useRef<HTMLDivElement>(null);
  const selected=s.model.selection.length>0,edit=s.editable&&s.onModel;
  useLayoutEffect(()=>{
    const menu=ref.current!,area=menu.parentElement!;
    const place=()=>{
      menu.style.left=Math.max(6,Math.min(point.x,area.clientWidth-menu.offsetWidth-6))+'px';
      menu.style.top=Math.max(6,Math.min(point.y,area.clientHeight-menu.offsetHeight-6))+'px';
    };
    place();menu.focus({preventScroll:true});
    const obs=new ResizeObserver(place);obs.observe(area);
    return ()=>obs.disconnect();
  },[point]);
  const item=(Icon:LucideIcon,text:string,fn:()=>void,key?:string)=>
    <button role="menuitem" onClick={()=>{close();fn()}}><Icon/>{text}{key&&<kbd>{key}</kbd>}</button>;
  return <div role="menu" aria-label={tr('画布操作','Canvas actions')} ref={ref} tabIndex={-1} className="cd-pop cd-context"
    onContextMenu={e=>e.preventDefault()} onKeyDown={event=>{
      if(event.key==='Tab'){close();return}
      if(!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      const items=Array.from(ref.current!.querySelectorAll('button'));
      const current=items.indexOf(document.activeElement as HTMLButtonElement);
      const next=event.key==='ArrowDown'?current+1:current<=0?items.length-1:current-1;
      items[next%items.length]?.focus();
    }}>
    {selected?<>{!s.inHost&&item(Settings2,tr('属性','Properties'),()=>s.run('panel.set',{panel:'properties'}),'Ctrl+1')}
      {item(ScanSearch,tr('放大到选区','Zoom to selection'),()=>zoomSelection(s))}
      {edit&&<><hr/>
        {item(Move,label('move'),()=>choose(ui,'move'),'M')}
        {item(Copy,label('copy'),()=>choose(ui,'copy'),'Shift+C')}
        {item(Trash2,label('delete'),()=>s.run('edit.delete'),'Del')}
      </>}<hr/>{item(X,tr('取消选择','Deselect'),()=>s.run('selection.set',{ids:[]}),'Esc')}
    </>:<>
      {edit&&s.lastDrawing&&item(Redo2,tr('重复','Repeat')+' · '+label(s.lastDrawing),()=>choose(ui,s.lastDrawing),'Enter')}
      {item(Maximize,tr('显示全图','Fit drawing'),()=>s.run('viewport.fit'),'F')}
      {item(LocateFixed,label('zoom'),()=>s.run('tool.set',{tool:'zoom'}),'Z')}
      {item(Ruler,label('measure'),()=>s.run('tool.set',{tool:'measure'}),'D')}
      {s.grant?.role!=='reviewer'&&s.version&&item(Plus,label('review'),()=>s.run('tool.set',{tool:'review'}),'I')}
      <hr/>{item(Keyboard,tr('操作速查','Quick reference'),()=>ui.modal({kind:'keys'}),'?')}
    </>}
  </div>;
}

export function Studio({service:s}:{service:ApplicationService}){
  useLanguage();
  useSyncExternalStore(s.subscribe,s.snapshot);
  if(s.loading||s.revoked||!s.model||!s.documentId)return null;
  return <ActiveStudio key={s.documentId} service={s}/>;
}
function ActiveStudio({service:s}:{service:ApplicationService}){
  const [modal,setModal]=useState<Modal>(null);
  const [files,showFiles]=useState(false);
  const [palette,showPalette]=useState(false);
  const [context,showContext]=useState<Point>();
  const [space,setSpace]=useState(false);
  const menuRef=useRef<HTMLDivElement>(null);
  const stage=useRef<HTMLDivElement>(null);
  const params={service:s,modal:(m:Modal)=>{if(!m)s.gesture=undefined;setModal(m)}};
  const mode=s.panel==='review'?s.variant:'A';
  const open=s.panel!=='none';
  const panel=(panel:Panel)=>{showPalette(false);showFiles(false);s.run('panel.set',{panel:s.panel===panel?'none':panel})};
  const tool=(tool:string)=>{showPalette(false);s.run('tool.set',{tool})};
  const setVariant=(variant:Variant)=>s.run('panel.set',{variant});
  const openCommands=()=>{showContext(undefined);showPalette(true);showFiles(false)};
  const dismiss=()=>{showFiles(false);showPalette(false);showContext(undefined)};
  useEditorKeys(s,params.modal,setSpace,dismiss,openCommands);
  useEffect(()=>{
    if(!files&&!palette&&!context)return;
    const cb=(e:PointerEvent)=>{
      if(!(e.target as Element).closest('.cd-pop,.cd-pop-trigger'))dismiss();
      else if(!(e.target as Element).closest('.cd-context'))showContext(undefined);
    };
    document.addEventListener('pointerdown',cb,true);return ()=>document.removeEventListener('pointerdown',cb,true);
  },[files,palette,context]);
  useLayoutEffect(()=>{
    const host=stage.current?.parentElement;
    if(!host)return;
    host.style.setProperty('--cad-width',s.width+'px');
    return ()=>{host.style.removeProperty('--cad-width')};
  },[s.width]);
  const compact=!!s.grant;
  const edit=s.editable&&s.onModel;
  const addIssue=()=>s.run('tool.set',{tool:'review'});
  const pickFile=(operation:string,args={})=>{showFiles(false);s.run(operation,args)};
  const layoutOptions:[Variant,LucideIcon,string][]=[['A',PanelRight,tr('问题侧栏','Issue panel')],['B',Expand,tr('专注复核','Focus')],['C',Table2,tr('复核台账','Register')]];
  const info=s.model.native.info();
  const three=s.engine.getOrientationState().dimensionMode==='3d';
  const connection=s.bridge?.paused?tr('已暂停','Paused'):!s.bridge?.connected?'':s.bridge.scope==='edit'?tr('编辑','Edit'):s.bridge.scope==='view'?tr('视图','View'):tr('只读','Read');
  const agentTitle=tr('Agent 会话授权','Agent permissions')+(connection?' · '+connection:'');
  return <div className={'cad-studio cd-mode-'+mode+(open?' cd-open':'')+(compact?' cd-embed':'')} data-cad-studio ref={stage}>
    <div className="cd-bar">
      <div className="cd-row">
        {!compact&&<div ref={menuRef} className="cd-pop-trigger">
          <button className="cd-textbtn" aria-expanded={files} onClick={()=>{showFiles(!files);showPalette(false)}}><FileStack/>{tr('文件','File')}<ChevronDown/></button>
          {files&&<div className="cd-pop cd-filemenu">
            <button onClick={()=>pickFile('document.new')}><FilePlus2/>{tr('新建图纸','New drawing')}</button>
            <button onClick={()=>pickFile('document.choose')}><FolderOpen/>{tr('打开本地文件','Open file')}</button>
            <hr/>
            <button disabled={!s.version} onClick={()=>pickFile('document.save')}><Save/>{tr('保存本地草稿','Save local draft')}<kbd>Ctrl S</kbd></button>
            {s.drafts.length>0&&<details className="cd-drafts"><summary>{tr('本地草稿','Local drafts')} · {s.drafts.length}</summary>
              {s.drafts.map(d=><button key={d.id} title={d.id} onClick={()=>pickFile('document.restore',{id:d.id})}><History/>{d.at?new Date(d.at).toLocaleString():tr('早期草稿','Legacy draft')} · {d.changes} {tr('项','edits')}</button>)}
            </details>}
            <button disabled={!s.version} onClick={()=>pickFile('document.import')}><FolderOpen/>{tr('导入工程或问题记录','Import project or issues')}</button>
            <hr/>
            {['dwg','dxf','project','review','log'].map((format,i)=><button key={format} onClick={()=>pickFile('document.saveAs',{format})} disabled={i<2?!edit:i<4&&!s.version}><ArrowDownToLine/>{[tr('另存 DWG 副本','Export DWG copy'),tr('另存 DXF 副本','Export DXF copy'),tr('导出工程记录','Export project'),tr('导出复核记录','Export issues'),tr('导出操作日志','Export log')][i]}</button>)}
            <button onClick={()=>pickFile('document.print')}><ScanLine/>{tr('打印当前视图','Print view')}<kbd>Ctrl P</kbd></button>
          </div>}
        </div>}
        {compact&&<><DraftingCompass/><strong>{s.name}</strong><code>{s.actor}</code></>}
        {!compact&&<><Icon icon={Save} label={tr('保存本地草稿','Save local draft')} k="Ctrl S" action={()=>s.run('document.save')} disabled={!s.version} anchor="document.save"/>
          <span className="cd-rule"/><Icon icon={Undo2} label={s.points.length?tr('退回上一点','Undo point'):tr('撤销','Undo')} k="Ctrl Z" disabled={!s.points.length&&(!s.model.undo.length||!edit)} action={()=>undoInput(s)} anchor="history.undo"/>
          <Icon icon={Redo2} label={tr('重做','Redo')} k="Ctrl Y" disabled={!!s.points.length||!s.model.redo.length||!edit} action={()=>s.run('history.redo')} anchor="history.redo"/>
          <span className="cd-rule"/><button className="cd-textbtn cd-pop-trigger" title={tr('查找命令 · Ctrl+K','Find a tool · Ctrl+K')} data-action="draw.create" aria-expanded={palette} disabled={!edit} onClick={()=>{showPalette(!palette);showFiles(false)}}><PencilRuler/>{tr('绘制与修改','Draw & edit')}<ChevronDown/></button>
        </>}
        {!compact&&<Icon icon={Layers3} label={tr('图层','Layers')} active={s.panel==='layers'} action={()=>panel('layers')} anchor="layer.set"/>}
        {!compact&&<Icon icon={Settings2} label={tr('属性','Properties')} active={s.panel==='properties'} action={()=>panel('properties')} anchor="edit.properties"/>}
        <span className="cd-rule"/>
        <code className="cd-rev" title={s.version}>{s.version?s.version.slice(0,8):tr('缓存预览','Cached')}</code>
        {s.dirty&&<span className="cd-dirty">{tr('未保存','Unsaved')}</span>}
        {!s.dirty&&s.saved&&!compact&&!s.draftSavedAt&&<button className="cd-link" onClick={()=>showFiles(true)}>{tr('本地草稿','Drafts')} {s.drafts.length}</button>}
      </div>
      <div className="cd-row">
        {window.dwgAgent?.showSession&&!compact&&<button className={'cd-connection'+(s.bridge?.connected?' cd-agent':'')} onClick={()=>void window.dwgAgent?.showSession()} aria-label={agentTitle} title={agentTitle}>
          {s.bridge?.paused?<PauseCircle/>:s.bridge?.connected?<Zap/>:<Plug/>}
          <span>Agent{connection?' · '+connection:''}</span>
        </button>}
        {s.panel==='review'&&mode==='B'&&<Frame service={s}/>}
        {s.grant?.role!=='reviewer'&&<button className="cd-action" title={tr('框选提报 · I','New issue · I')} disabled={!s.version||three} data-action="review.create" aria-pressed={s.tool==='review'} onClick={addIssue}><Plus/>{tr('框选提报','New issue')}</button>}
        <Icon icon={ListChecks} label={tr('图纸复核','Review')} action={()=>panel('review')} active={s.panel==='review'} anchor="review.focus"/>
        <Icon icon={History} label={tr('操作日志','Activity log')} action={()=>panel('history')} active={s.panel==='history'} anchor="panel.history"/>
        <span className="cd-rule"/><Icon icon={open?PanelRightClose:PanelRight} label={open?tr('收起面板','Close panel'):tr('展开面板','Open panel')} action={()=>s.run('panel.set',{panel:open?'none':'review'})}/>
      </div>
    </div>
    <div className="cd-surface" data-cad-surface>
      <CanvasTools {...params} space={space} contextMenu={showContext}/>
      <div className="cd-strip">
        <Icon icon={Hand} label={tr('平移','Pan')} k="H" action={()=>tool('pan')} active={s.tool==='pan'||space} anchor="tool.pan"/>
        <Icon icon={MousePointer2} label={tr('选择','Select')} k="S" action={()=>tool('select')} active={s.tool==='select'} anchor="selection.set"/>
        <Icon icon={Maximize} label={tr('显示全图','Fit drawing')} k="F" action={()=>s.run('viewport.fit')} anchor="viewport.fit"/>
        <Icon icon={LocateFixed} label={tr('框选缩放','Window zoom')} k="Z" action={()=>tool('zoom')} active={s.tool==='zoom'} anchor="tool.zoom"/>
        <Icon icon={Ruler} label={tr('量距','Distance')} k="D" action={()=>tool('measure')} active={s.tool==='measure'} anchor="tool.measure"/>
        {edit&&<><hr/><Icon icon={Slash} label={tr('直线','Line')} k="L" action={()=>tool('line')} active={s.tool==='line'} anchor="tool.line"/>
          <Icon icon={Square} label={tr('矩形','Rectangle')} k="R" action={()=>tool('rectangle')} active={s.tool==='rectangle'} anchor="tool.rectangle"/>
          <Icon icon={Circle} label={tr('圆','Circle')} k="C" action={()=>tool('circle')} active={s.tool==='circle'} anchor="tool.circle"/>
          <Icon icon={Command} label={tr('全部命令','All commands')} k="Ctrl+K" action={openCommands} active={palette}/></>}
      </div>
      {!palette&&!files&&!context&&<SelectionActions {...params}/>}
      {context&&<CanvasMenu ui={params} point={context} close={dismiss}/>}
      {palette&&<ToolPalette {...params} close={()=>showPalette(false)}/>}
      {s.panel==='review'&&mode==='B'&&<Inspector {...params}/>}
      {s.preview&&s.panel!=='batch'&&!s.busy&&!s.toast&&<div className="cd-toast cd-proposal">
        <Eye/>{tr('预览','Preview')} · {s.preview.change.ids.length} {tr('个对象','objects')}
        <button onClick={()=>s.run('tool.cancel')} aria-label={tr('关闭预览','Close preview')}><X/></button></div>}
      {!s.decision&&(s.toast||s.busy)&&<div className={'cd-toast'+(s.toast?.error?' cd-error':'')} role="status">{s.busy?tr('处理中…','Working…'):s.toast?.text}
        {s.busy==='document.saveAs'&&<button onClick={()=>s.run('job.cancel')}>{tr('取消','Cancel')}</button>}</div>}
      <CommandLine {...params}/>
    </div>
    {open&&mode!=='B'&&<Inspector {...params}/>}
    <div className="cd-status">
      <div className="cd-row">
        <select aria-label={tr('布局','Layout')} value={info.layout} onChange={e=>s.run('layout.set',{name:e.target.value})}>
          {info.layouts.map(l=><option key={l}>{l}</option>)}
        </select>
        <span>{info.units}</span>
        {!compact&&<>
          <button disabled={!s.onModel&&s.layout!=='Model'} aria-pressed={three} onClick={()=>s.run('viewport.orientation',{mode:three?'2d':'3d',preset:three?'top':'iso-ne'})}>{three?'3D':'2D'}</button>
          {three&&<><select aria-label={tr('视角','View')} defaultValue="iso-ne" onChange={e=>s.run('viewport.orientation',{preset:e.target.value})}>{['iso-ne','iso-nw','iso-se','iso-sw','front','back','left','right','top','bottom'].map(v=><option key={v}>{v}</option>)}</select>
          <button onClick={()=>s.run('viewport.orientation',{projection:s.engine.getOrientationState().projectionMode==='perspective'?'orthographic':'perspective'})}>{s.engine.getOrientationState().projectionMode==='perspective'?tr('透视','Perspective'):tr('正交','Parallel')}</button></>}
        </>}
        {!compact&&edit&&(['grid','snap','ortho','polar'] as const).map((key,i)=><button key={key} title={['F7','F3','F8','F10'][i]} aria-pressed={s.options[key]} onClick={()=>s.run('settings.update',{[key]:!s.options[key]})}>{[tr('网格','Grid'),tr('捕捉','Snap'),tr('正交','Ortho'),tr('极轴','Polar')][i]}</button>)}
        <span data-cad-coords/>
      </div>
      <div className="cd-row">
        <span className="cd-count">{tr('选中','Selected')} {s.model.selection.length}</span>
        {layoutOptions.map(([k,icon,label])=><Icon key={k} icon={icon} label={label} active={open&&mode===k&&s.panel==='review'} action={()=>setVariant(k)}/>)}
        <span className="cd-rule"/><Icon icon={Keyboard} label={tr('操作速查','Quick reference')} k="?" action={()=>setModal({kind:'keys'})}/>
      </div>
    </div>
    <ModalLayer {...params} current={modal}/>
  </div>;
}
