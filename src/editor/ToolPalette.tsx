import {useEffect,useRef,useState} from 'react';
import { ArrowUp, ArrowUpRight, Box, Check, ChevronDown, Circle, CircleDashed, Command, Copy, CornerDownLeft, Crosshair, FlipHorizontal, Grid2X2, Group, Hexagon, Layers, Minus, Move, Pencil, Pentagon, Plus, Redo2, RotateCw, Ruler, Scaling, Scissors, Shapes, Slash, Sparkles, Spline, Square, StretchHorizontal, Trash2, Triangle, Type, X, Keyboard, Delete, type LucideIcon } from 'lucide-react';
import {ApplicationService, drawingTools, isEditTool, isTransform, reason, tr} from './ApplicationService';
import {awaitingSelection,canFinish,pointLimit,rewindPoint,shortcuts,toolHint,undoInput} from './interaction';
import type {UI} from './Studio';
import {geometryCommands,parsePoint} from './geometry';
import {type Bounds,type Point} from './model';
import {check,type Params} from './OperationRegistry';
export type Modal={kind:'keys'}|{kind:'issue';bounds:Bounds}|{kind:'edit'|'tool';name:string}|{kind:'reject';id:string}|null;
const labels:Record<string,string>={
  pan:'平移',select:'选择',zoom:'框选缩放',review:'框选提报',measure:'量距',point:'点',line:'直线',polyline:'多段线',rectangle:'矩形',arc:'三点圆弧',
  circle:'圆',ellipse:'椭圆',spline:'样条曲线',hatch:'填充',text:'文字',dimension:'线性标注',leader:'引线',insert:'插入图块',solid:'实心面',face:'三维面',
  move:'移动',copy:'复制',rotate:'旋转',scale:'缩放',mirror:'镜像',offset:'偏移',array:'矩形阵列',polarArray:'环形阵列',grip:'夹点',properties:'属性',
  trim:'修剪',extend:'延伸',break:'打断',join:'合并',fillet:'倒圆角',chamfer:'倒角',explode:'分解',reverse:'反转',close:'闭合',extrude:'拉伸成面',delete:'删除',
  radius:'半径',scaleFactor:'比例',angle:'角度',height:'高度',layer:'图层',lineWeight:'线宽',color:'颜色',rotation:'旋转角',distance:'距离',distance2:'第二距离',point2:'终止点',
  rows:'行数',cols:'列数',levels:'层数',dx:'X 位移',dy:'Y 位移',dz:'Z 位移',factor:'比例',axis:'轴向',base:'基点',a:'起点',b:'终点',count:'数量',center:'中心',index:'索引',pattern:'图案',block:'图块',end:'端点',segments:'拟合分段',attributes:'属性值',
};
export const label=(name:string)=>tr(labels[name]||name,name.replace(/^./,s=>s.toUpperCase()).replace(/([a-z])([A-Z])/g,'$1 $2'));
const icons:Record<string,LucideIcon>={point:Plus,line:Slash,polyline:Pentagon,rectangle:Square,circle:Circle,arc:CircleDashed,ellipse:StretchHorizontal,spline:Spline,hatch:Grid2X2,text:Type,dimension:Ruler,leader:ArrowUpRight,insert:Group,solid:Triangle,face:Box,
  move:Move,copy:Copy,rotate:RotateCw,scale:Scaling,mirror:FlipHorizontal,offset:Layers,array:Grid2X2,polarArray:Sparkles,grip:Crosshair,properties:Pencil,trim:Scissors,extend:ArrowUp,break:Scissors,join:Group,fillet:CircleDashed,chamfer:Triangle,explode:Shapes,reverse:Redo2,close:Hexagon,extrude:Box,delete:Trash2};
const defaults:Record<string,Params>={
  text:{text:'',height:2.5,rotation:0},dimension:{height:2.5,text:''},leader:{text:'',height:2.5},insert:{block:'',scale:1,rotation:0,attributes:''},hatch:{pattern:'ANSI31'},
  move:{dx:0,dy:0,dz:0},copy:{dx:10,dy:0,dz:0},rotate:{angle:90,axis:'z',base:''},scale:{factor:2,base:''},
  mirror:{a:'0,0',b:'0,1',copy:true},array:{rows:2,cols:2,dx:10,dy:10,levels:1,dz:0},polarArray:{center:'0,0',count:6,angle:360,rotate:true},
  offset:{distance:1,segments:''},grip:{index:0,point:''},trim:{end:1,point:''},extend:{end:1,point:''},break:{point:'',point2:''},
  fillet:{radius:5},chamfer:{distance:5,distance2:5},extrude:{height:10,keep:true}
};
const aliases:Record<string,string>={l:'line',rec:'rectangle',r:'rectangle',pl:'polyline',c:'circle',a:'arc',m:'move',co:'copy',ro:'rotate',sc:'scale',mi:'mirror',tr:'trim',ex:'extend',o:'offset',t:'text',e:'delete',di:'measure'};
const names=[...drawingTools,...Object.keys(geometryCommands)];
const resolveName=(word:string)=>{
  const token=word.toLowerCase();
  return names.find(n=>n.toLowerCase()===token||labels[n]===word)??(Object.hasOwn(aliases,token)?aliases[token]:undefined);
};
export function choose(ui:UI,name:string){
  const {service:s,modal}=ui;
  if(isTransform(name)||name==='measure'){s.run('tool.set',{tool:name});return}
  if(drawingTools.includes(name)){
    if(name==='insert'&&!s.model.native.info().blocks.length){s.message(reason(new Error('UNKNOWN_BLOCK')),true);return}
    if(defaults[name])modal({kind:'tool',name});else s.run('tool.set',{tool:name});
  }else if(name==='properties')s.run('panel.set',{panel:'properties'});
  else if(!s.model.selection.length)s.run('tool.set',{tool:'select',props:{forEdit:name}});
  else if(defaults[name])modal({kind:'edit',name});
  else s.run('edit.'+name);
}
export function continueEdit(ui:UI){
  const s=ui.service,cmd=s.pendingEdit;
  if(!cmd||!s.model.selection.length)return;
  s.run('tool.set',{tool:'select'});
  choose(ui,cmd);
}
export function ToolPalette(props:UI&{close?:()=>void}){
  const [search,setSearch]=useState(''),[active,setActive]=useState(0);
  const input=useRef<HTMLInputElement>(null);
  const q=search.trim().toLowerCase();
  const exact=resolveName(q);
  const groups=[drawingTools,Object.keys(geometryCommands)].map(group=>group.filter(n=>
    exact?exact===n:(n+' '+labels[n]).toLowerCase().includes(q)));
  const results=groups.flat();
  const pick=(name:string)=>{choose(props,name);props.close?.();input.current?.blur()};
  const focus=(index:number)=>{
    if(!results.length)return;
    const next=(index+results.length)%results.length;
    setActive(next);
    input.current?.closest('.cd-palette')?.querySelectorAll('[data-cad-command]')[next]?.scrollIntoView({block:'nearest'});
  };
  return <div className={props.close?'cd-pop cd-palette':'cd-palette'}>
    <div className="cd-field"><input ref={input} autoFocus={!!props.close} type="search"
      aria-label={tr('查找命令','Find a tool')} placeholder={tr('查找命令','Find a tool')} value={search}
      onChange={e=>{setSearch(e.target.value);setActive(0)}} onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();focus(active+(e.key==='ArrowDown'?1:-1))}
        if(e.key==='Enter'&&results.length){e.preventDefault();pick(results[active])}
      }}/>
      <button className="cd-subtle" data-action="transaction.apply" onClick={()=>{props.close?.();props.service.run('panel.set',{panel:'batch'})}}>
        <Layers/>{tr('批量编辑','Batch edit')}</button></div>
    {groups.map((group,j)=>group.length>0&&<section key={j}>
      <h4>{j?tr('修改','Modify'):tr('绘制','Draw')}</h4>
      <div>{group.map(name=>{
        const Icon=icons[name]||Command;
        return <button key={name} title={name} aria-pressed={props.service.tool===name}
          className={q&&name===results[active]?'cd-match':''} data-cad-command={name}
          onClick={()=>pick(name)}><Icon/>{label(name)}{shortcuts[name]&&<kbd>{shortcuts[name]}</kbd>}</button>
      })}</div></section>)}
    {!results.length&&<p className="cd-no-match">{tr('未找到命令','No matching tools')}</p>}
  </div>;
}

export function useEditorKeys(s:ApplicationService,modal:UI['modal'],space:(v:boolean)=>void,dismiss:()=>void,commands:()=>void){
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.isComposing||e.defaultPrevented||document.querySelector('dialog[open],[aria-modal="true"],[data-utility-trigger][aria-expanded="true"],[data-testid^="source-tab-"][aria-expanded="true"]'))return;
      if(e.key==='Escape'&&document.querySelector('.cd-pop')){
        e.preventDefault();e.stopPropagation();dismiss();return;
      }
      const target=e.target instanceof HTMLElement?e.target:null;
      if(target?.closest('.cd-context'))return;
      if(target?.isContentEditable||target?.closest('input,textarea,select,[role=dialog],dialog'))return;
      const command=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey,canEdit=s.editable&&s.onModel;
      if(e.altKey||e.code==='Space'&&target?.closest('button:focus-visible,summary'))return;
      if(e.code==='Space'){space(true);e.preventDefault();e.stopPropagation();return}
      if(!ctrl&&command==='escape'){
        dismiss();
        if(s.pendingEdit)s.run('tool.set',{tool:'select'});
        else if(s.tool!=='pan'&&s.tool!=='select'||s.preview||s.measurement||s.points.length)s.run('tool.cancel');
        else if(s.model.selection.length)s.run('selection.set',{ids:[]});
        else if(s.tool==='select')s.run('tool.cancel');
        else return;
      }
      else if(!ctrl&&command==='?')modal({kind:'keys'});
      else if(!ctrl&&command==='/')document.querySelector<HTMLInputElement>('[data-command-line]')?.focus();
      else if(!ctrl&&command==='enter'){
        if(target?.closest('button:focus-visible,summary'))return;
        if(s.pendingEdit){
          if(s.pendingEdit!=='delete')continueEdit({service:s,modal});
        }
        else if(canFinish(s))s.run('tool.finish');
        else if(canEdit&&s.lastDrawing&&['pan','select'].includes(s.tool))choose({service:s,modal},s.lastDrawing);
        else return;
      }
      else if(!ctrl&&command==='backspace'&&s.points.length)rewindPoint(s);
      else if(!ctrl&&command==='f')s.run('viewport.fit');
      else if(!ctrl&&['s','h','d','z'].includes(command))s.run('tool.set',{tool:({s:'select',h:'pan',d:'measure',z:'zoom'} as Params)[command]});
      else if(!ctrl&&command==='i'&&s.version&&s.grant?.role!=='reviewer'&&s.engine.getOrientationState().dimensionMode==='2d')s.run('tool.set',{tool:'review'});
      else if(!ctrl&&['arrowup','arrowdown'].includes(command)&&s.panel==='review')s.stepReview(command==='arrowup'?-1:1);
      else if(!ctrl&&['arrowleft','arrowright'].includes(command)&&s.panel==='review'){
        const modes=['A','B','C'];s.run('panel.set',{variant:modes[(modes.indexOf(s.variant)+(command==='arrowleft'?2:1))%3]});
      }else if(s.inHost)return;
      else if(ctrl&&command==='s')s.run('document.save');
      else if(ctrl&&command==='p')s.run('document.print');
      else if(ctrl&&command==='1')s.run('panel.set',{panel:s.panel==='properties'?'none':'properties'});
      else if(ctrl&&command==='k'&&canEdit)commands();
      else if(ctrl&&command==='z'&&!e.shiftKey)undoInput(s);
      else if(!canEdit)return;
      else if(ctrl&&(command==='y'||command==='z'&&e.shiftKey)&&!s.points.length)s.run('history.redo');
      else if(!ctrl&&command==='delete'&&s.model.selection.length&&['pan','select'].includes(s.tool))s.run('edit.delete');
      else if(!ctrl&&['f3','f7','f8','f10'].includes(command)){
        const k=({f3:'snap',f7:'grid',f8:'ortho',f10:'polar'} as const)[command as 'f3'|'f7'|'f8'|'f10'];
        s.run('settings.update',{[k]:!s.options[k]});
      }
      else if(!ctrl&&['r','l','c','m','t','p'].includes(command))choose({service:s,modal},e.shiftKey&&command==='c'?'copy':({r:'rectangle',l:'line',c:'circle',m:'move',t:'text',p:'polyline'} as Params)[command]);
      else if(!ctrl&&/^[+0-9.@-]$/.test(command)&&(isEditTool(s.tool)||s.tool==='measure')){
        const input=document.querySelector<HTMLInputElement>('[data-command-line]');
        input?.focus();
        e.stopPropagation();return;
      }else return;
      e.stopPropagation();e.preventDefault();
    }
    const release=(e:KeyboardEvent)=>{if(e.code==='Space')space(false)};
    const blur=()=>space(false);
    window.addEventListener('keydown',key,true);window.addEventListener('keyup',release,true);window.addEventListener('blur',blur);
    return ()=>{window.removeEventListener('keydown',key,true);window.removeEventListener('keyup',release,true);window.removeEventListener('blur',blur)};
  });
}
export async function commitPoint(s:ApplicationService,point:Point|string){
  const name=s.tool;
  try{
    await s.execute('tool.point',{point});
    if(name===s.tool&&s.points.length===pointLimit(name)){
      const draft=s.points;
      try{await s.execute('tool.finish')}
      catch(error){
        // Keep the accepted base points so a mistaken click can be corrected immediately.
        if(name===s.tool&&s.points===draft)rewindPoint(s);
        throw error;
      }
    }
  }catch(e){s.message(reason(e),true)}
}
export function parseInstruction(line:string){
  const [word,...tokens]=line.trim().split(/\s+/),command=word.toLowerCase();
  if(command==='layer'||word==='图层')return {operation:'layer.set',args:{name:tokens.join(' '),active:true}};
  const name=resolveName(word);
  check(name,'UNKNOWN_OPERATION',tr('没有匹配的绘制或修改命令','Unknown drawing or modification command'));
  if(drawingTools.includes(name)){
    const points:Point[]=[];
    const text=name==='text'?tokens.slice(1).join(' '):undefined;
    for(const token of text!==undefined?tokens.slice(0,1):tokens)points.push(parsePoint(token,points.at(-1)));
    return {operation:'draw.create',args:{type:name,points,...(text!==undefined?{text,height:2.5}:{})}};
  }
  const keys=name==='rotate'?['angle','base','axis']:Object.keys(defaults[name]||{}),args:Params={};
  tokens.forEach((v,i)=>{
    const key=keys[i];
    check(key,'INVALID_ARGUMENT');
    if(v.includes(','))args[key]=parsePoint(v);
    else if(key==='axis')args[key]=v.toLowerCase();
    else if(typeof defaults[name]?.[key]==='boolean'){
      check(['true','false','1','0'].includes(v),'INVALID_ARGUMENT');args[key]=v==='true'||v==='1';
    }else{check(Number.isFinite(Number(v)),'INVALID_ARGUMENT');args[key]=Number(v)}
  });
  return {operation:'edit.'+name,args};
}
export function CommandLine(ui:UI){
  const {service:s}=ui;
  const [input,set]=useState('');
  const previous=useRef('');
  const field=useRef<HTMLInputElement>(null);
  const takingPoints=(isEditTool(s.tool)||s.tool==='measure')&&!awaitingSelection(s);
  const finishable=canFinish(s),prompt=toolHint(s);
  const submit=()=>{
    const line=input.trim();
    if(!line){
      if(finishable){field.current?.blur();s.run('tool.finish')}
      else field.current?.focus();
      return;
    }
    previous.current=line;set('');
    if(/^[+\d.@-]/.test(line)){
      void commitPoint(s,line).then(()=>{if(!s.points.length)field.current?.blur()});return;
    }
    field.current?.blur();
    const [word,...tokens]=line.split(/\s+/),command=word.toLowerCase();
    if(command==='undo'){undoInput(s);return}
    if(command==='redo'){s.run('history.redo');return}
    if(command==='fit'){s.run('viewport.fit');return}
    if(command==='batch'||word==='批量编辑'){s.run('panel.set',{panel:'batch'});return}
    const name=resolveName(word);
    if(name&&!tokens.length){choose(ui,name);return}
    try{
      const step=parseInstruction(line);
      s.run(step.operation,step.args);
    }catch(e){s.message(reason(e),true);set(line);field.current?.focus()}
  };
  return <div className="cd-command">
    <span className="cd-toolname">{label(s.pendingEdit??s.tool)}{s.points.length>0?' · '+s.points.length:''}</span>
    <input ref={field} data-command-line value={input} onChange={e=>set(e.target.value)} autoComplete="off" aria-label={tr('命令或坐标','Command or coordinates')}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Enter'){e.preventDefault();submit()}
        else if(e.key==='ArrowUp'){e.preventDefault();set(previous.current)}
        else if(e.key==='Escape'){set('');e.currentTarget.blur();if(!input)s.run('tool.cancel')}
      }} placeholder={prompt} title={takingPoints?tr('输入 X,Y 或 @距离<角度','Enter X,Y or @distance<angle'):tr('输入命令 · /','Type a command · /')}/>
    {isTransform(s.tool)&&!awaitingSelection(s)&&<button className="cd-numeric" title={tr('输入位移','Enter displacement')} onClick={()=>ui.modal({kind:'edit',name:s.tool})}>{tr('数值','Values')}</button>}
    {s.points.length>0&&<button aria-label={tr('退回上一点','Undo point')} title={tr('退回上一点 · Backspace','Undo point · Backspace')} onClick={()=>rewindPoint(s)}><Delete/></button>}
    {finishable&&!input?<button className="cd-finish" onClick={submit}><Check/>{tr('完成','Finish')}</button>:
      input?<button aria-label={tr('执行','Run')} title={tr('执行 · Enter','Run · Enter')} onClick={submit}><CornerDownLeft/></button>:
        <button className="cd-command-key" title={tr('输入命令或坐标','Enter a command or coordinates')} aria-label={tr('输入命令或坐标','Enter a command or coordinates')} onClick={()=>field.current?.focus()}><kbd>/</kbd></button>}
    {s.tool!=='pan'&&<button aria-label={tr('退出工具','Exit tool')} title={tr('取消 · Esc','Cancel · Esc')} onClick={()=>s.run('tool.cancel')}><X/></button>}
  </div>
}
function ShortcutSheet({service:s,modal}:UI){
  const group=(title:string,rows:string[][])=><section>
    <h4>{title}</h4>
    {rows.map(([key,action])=><div key={key}><span>{action}</span><kbd>{key}</kbd></div>)}
  </section>;
  return <>
    <header><Keyboard/><h3>{tr('操作速查','Quick reference')}</h3><button type="button" autoFocus onClick={()=>modal(null)} aria-label={tr('关闭','Close')}><X/></button></header>
    <div className="cd-key-grid">
      {group(tr('浏览与选择','Navigate & select'),[
        ['H / S',tr('平移 / 选择','Pan / Select')],[tr('中键拖动','Middle drag'),tr('临时平移','Pan in any tool')],
        [tr('双击中键','Double middle'),tr('显示全图','Fit drawing')],['F / Z',tr('全图 / 框选缩放','Fit / Window zoom')],
        [tr('左 → 右','Left → right'),tr('框内全选','Fully inside')],[tr('右 → 左','Right → left'),tr('选中相交对象','Crossing selection')],
        ['Shift',tr('加选或减选','Toggle selection')]])}
      {group(tr('复核与测量','Review & inspect'),[
        ['D',tr('测量距离','Measure distance')],...(s.grant?.role!=='reviewer'?[['I',tr('框选提报','Mark an issue')]]:[]),
        ['↑ / ↓',tr('上一条 / 下一条','Previous / Next issue')],['← / →',tr('切换复核布局','Review layout')],
        ['Esc',tr('取消当前操作','Cancel current action')],['?',tr('操作速查','Quick reference')]])}
      {s.editable&&s.onModel&&<>
        {group(tr('绘制与修改','Draw & edit'),[
          ['L / P',tr('直线 / 多段线','Line / Polyline')],['R / C',tr('矩形 / 圆','Rectangle / Circle')],
          ['M / Shift+C',tr('移动 / 复制','Move / Copy')],['Ctrl+1',tr('属性','Properties')],
          ['Ctrl+K',tr('查找命令','Find a tool')],['Ctrl+Z / Y',tr('撤销 / 重做','Undo / Redo')]])}
        {group(tr('精确输入','Precision'),[
          ['/',tr('输入坐标或命令','Enter a point or command')],['Enter',tr('完成或重复绘制','Finish or repeat drawing')],
          ['Backspace',tr('退回上一点','Undo point')],['F3 / F7',tr('捕捉 / 网格','Snap / Grid')],
          ['F8 / F10',tr('正交 / 极轴','Ortho / Polar')],['Alt',tr('临时忽略捕捉','Bypass snap')]])}
      </>}
    </div>
  </>;
}
export function ModalLayer({current,modal,service:s}:UI&{current:Modal}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [error,fail]=useState('');
  useEffect(()=>{if(current){fail('');dialog.current?.showModal()}},[current]);
  if(!current)return null;
  if(current.kind==='keys')return <dialog ref={dialog} className="cd-modal cd-keys" aria-label={tr('操作速查','Quick reference')} onCancel={()=>modal(null)}><ShortcutSheet service={s} modal={modal}/></dialog>;
  const name='name'in current?current.name:'';
  const formValues={...defaults[name]};
  if('height'in formValues&&current.kind==='tool'){
    const b=s.viewport();if(b)formValues.height=+(Math.max(0.01,Math.abs(b[2]-b[0])*.016)).toPrecision(3);
  }
  const title=current.kind==='issue'?tr('提交问题','Report issue'):current.kind==='reject'?tr('退回整改','Request changes'):label(name);
  const submit=async(data:FormData)=>{
    try{
      if(current.kind==='issue')await s.execute('review.create',{bounds:current.bounds,title:data.get('title'),note:data.get('note')});
      else if(current.kind==='reject')await s.execute('review.update',{id:current.id,status:'rejected',comment:data.get('note')});
      else{
        const fields:Params={};
        for(const [k,def] of Object.entries(formValues)){
          const v=String(data.get(k)||'').trim();
          if(typeof def==='boolean'){fields[k]=data.has(k);continue}
          if(!v)continue;
          if(['base','center','point','point2','a','b'].includes(k))fields[k]=parsePoint(v);
          else if(k==='attributes')fields[k]=Object.fromEntries(v.split(/[,，]/).map(pair=>pair.split('=').map(x=>x.trim())));
          else fields[k]=typeof def==='number'||k==='segments'?Number(v):v;
        }
        if(current.kind==='tool')await s.execute('tool.set',{tool:name,props:fields});
        else{
          await s.execute('edit.'+name,fields);
          if(isTransform(name)&&s.tool===name)s.run('tool.set',{tool:'select'});
        }
      }
      modal(null);
    }catch(e){fail(reason(e))}
  };
  return <dialog ref={dialog} className="cd-modal" aria-label={title} onCancel={()=>modal(null)}>
    <form onSubmit={e=>{e.preventDefault();void submit(new FormData(e.currentTarget))}}>
      <header><h3>{title}</h3><button type="button" onClick={()=>modal(null)} aria-label={tr('关闭','Close')}><X/></button></header>
      {current.kind==='issue'&&<><div className="cd-meta"><code>{s.version.slice(0,8)}</code><code>{current.bounds.map(x=>+x.toFixed(1)).join(' · ')}</code></div>
        <input name="title" autoFocus required maxLength={128} placeholder={tr('问题名称','Issue title')} aria-label={tr('问题名称','Issue title')}/></>}
      {(current.kind==='issue'||current.kind==='reject')&&<textarea name="note" autoFocus={current.kind==='reject'} required={current.kind==='reject'} maxLength={1500} rows={4} placeholder={current.kind==='reject'?tr('退回原因','Reason for return'):tr('需要核对什么？','What needs checking?')}/>}
      {['extend','trim','fillet','chamfer'].includes(name)&&<small>{tr('按选择顺序处理目标和边界','Selection order determines target and boundary')}</small>}
      {Object.entries(formValues).map(([k,v],i)=><label key={k}>{label(k)}
        {k==='block'?<select name={k} required>{s.model.native.info().blocks.map(b=><option key={b}>{b}</option>)}</select>
          :k==='pattern'||k==='axis'?<select name={k}>{(k==='axis'?['z','x','y']:['ANSI31','SOLID']).map(p=><option key={p}>{p}</option>)}</select>
          :typeof v==='boolean'?<input name={k} type="checkbox" defaultChecked={v}/>
          :<input name={k} type={typeof v==='number'?'number':'text'} step="any" autoFocus={!i} defaultValue={v} required={k==='text'&&name==='text'||k==='point'&&['grip','break'].includes(name)}
            placeholder={k==='attributes'?'ID=1, NAME=A':k==='segments'?tr('可选，曲线近似','Optional approximation'):k==='text'?'':'X,Y[,Z]'}/>}
      </label>)}
      {error&&<p role="alert">{error}</p>}
      <button type="submit" className="cd-action" disabled={!!s.busy}><Check/>{current.kind==='issue'?tr('提交复核','Submit'):current.kind==='reject'?tr('退回','Return'):current.kind==='tool'?tr('指定位置','Place on drawing'):tr('应用','Apply')}</button>
    </form>
  </dialog>;
}
