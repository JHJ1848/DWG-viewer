import {useEffect,useMemo,useRef,useState} from 'react';
import type {UI} from './Studio';
import type {Point,Bounds,Entity} from './model';
import {entityGrips,hitTest,makeEntity,snapPoint} from './geometry';
import {EntityGraphic} from './EntityGraphic';
import {projectPoint} from './graphics/projection';
import {drawingTools,isTransform,tr} from './ApplicationService';
import {awaitingSelection,canFinish,liveDimension,snapLabel,toolHint} from './interaction';
import {selectedBounds} from './EditModel';
import {commitPoint} from './ToolPalette';
const rect=(p:Point,q:Point):Bounds=>[Math.min(p.x,q.x),Math.min(p.y,q.y),Math.max(p.x,q.x),Math.max(p.y,q.y)];
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
type Drag={start:Point;origin:Point;id:number;grip?:number;entity?:Entity};
type Hover={p:Point;mode?:string};

export function CanvasTools({service:s,space,modal,contextMenu}:UI&{space:boolean;contextMenu:(p:Point)=>void}){
  const svg=useRef<SVGSVGElement>(null);
  const [hover,updateHover]=useState<Hover>();
  const [drag,setDrag]=useState<Drag>();
  const [,paint]=useState(0);
  const spaceHeld=useRef(space);spaceHeld.current=space;
  const m=s.model,n=m.native,three=s.engine.getOrientationState().dimensionMode==='3d';
  const project=(p:Point)=>projectPoint(p,n,three);
  const world=(p:Point)=>n.screenToWorld(p);
  const selected=useMemo(()=>m.selection.length===1?m.get(m.selection[0]):undefined,[m,m.state]);
  const transform=isTransform(s.tool);
  const picking=s.tool==='select'||awaitingSelection(s);
  const click=useRef<{time:number;x:number;y:number;tool:string}|undefined>(undefined);
  const handles=useMemo(()=>{
    if(!transform||!m.selection.length)return;
    const all=m.selection.flatMap(id=>m.get(id)??[]);
    // Bound SVG work while moving a dense selection. The edit still uses every selected ID.
    return all.length>100?{bounds:selectedBounds(all)}:{items:all};
  },[transform,m,m.state]);
  const gripPoints=selected&&!selected.readOnly&&s.editable&&s.onModel&&s.tool==='select'?entityGrips(selected):[];
  const drawing=drawingTools.includes(s.tool);
  const area=svg.current?.getBoundingClientRect();
  const [sx,sy]=[area?.width??0,area?.height??0];
  const display=!!sx&&!!sy&&!s.loading;
  useEffect(()=>{
    let frameId=0,signature='';
    function camera(){
      if(!s.loading&&svg.current){
        const v=svg.current;
        try{
          const a=project({x:0,y:0}),b=project({x:1,y:3,z:1});
          const key=[a.x,a.y,b.x,b.y,v.clientWidth,v.clientHeight].join('/');
          if(key!==signature){signature=key;paint(i=>i+1)}
        }catch{}
      }
      frameId=requestAnimationFrame(camera);
    }
    camera();return ()=>cancelAnimationFrame(frameId);
  },[m,three]);
  useEffect(()=>{
    const root=svg.current!.closest('main')!;
    const node=root.querySelector<HTMLElement>('[data-testid="mlightcad-viewport"]')!;
    let timer=0,from:Bounds|undefined,started=0;
    const begin=()=>{
      if(from||s.loading||three)return;
      from=s.viewport();started=performance.now();
    };
    const end=()=>{
      if(!from)return;
      clearTimeout(timer);
      timer=window.setTimeout(()=>{
        if(from&&s.model===m&&!s.loading&&!s.revoked)s.recordView(from,started);
        from=undefined;
      },190);
    };
    const wheel=()=>{begin();end()};
    const down=(e:PointerEvent)=>{if(spaceHeld.current||s.tool==='pan'||e.button===1){clearTimeout(timer);begin()}};
    node.addEventListener('wheel',wheel,{capture:true,passive:true});
    node.addEventListener('pointerdown',down,true);
    window.addEventListener('pointerup',end,true);
    window.addEventListener('pointercancel',end,true);
    return ()=>{
      clearTimeout(timer);
      node.removeEventListener('wheel',wheel,true);
      node.removeEventListener('pointerdown',down,true);
      window.removeEventListener('pointerup',end,true);
      window.removeEventListener('pointercancel',end,true);
    };
  },[s,m,three]);
  useEffect(()=>{
    const target=svg.current!.closest('main')!;
    const screen=target.querySelector<HTMLElement>('[data-testid="mlightcad-viewport"]')!;
    const coords=target.querySelector<HTMLElement>('[data-cad-coords]');
    let held:Drag|undefined,panStart:Point|undefined,middle:Point|undefined;
    let raf=0;
    const clearFrame=()=>{cancelAnimationFrame(raf);raf=0};
    function pick(q:Point){
      const px=project(q),tol=dist(q,world({x:px.x+6,y:px.y}));
      return m.entities.reverse().find(o=>m.visible(o)&&hitTest(o,q,tol))||n.pick(q,6);
    }
    function select(q:Point,toggle:boolean){
      const found=pick(q);
      if(!found&&(!m.selection.length||toggle))return;
      s.run('selection.set',{ids:found?[found.id]:[],mode:toggle?'toggle':'replace'});
    }
    const screenPoint=(e:MouseEvent)=>{const b=screen.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top}};
    const onCanvas=(e:Event)=>screen.contains(e.target as Node);
    function cursor(e:PointerEvent):Hover {
      const css=screenPoint(e),p=world(css);
      if(held?.grip===undefined&&!drawing&&s.tool!=='measure'&&(!transform||picking))return {p};
      if(s.options.snap&&!e.altKey){
        const r=dist(p,world({x:css.x+10,y:css.y}));
        if(r>0){
          const nearby=m.query({bounds:[p.x-r,p.y-r,p.x+r,p.y+r],limit:50}).items.filter(o=>o.id!==held?.entity?.id&&m.visible(o));
          const snap=snapPoint(p,nearby,r,['endpoint','midpoint','intersection','center','quadrant']);
          if(snap)return {p:snap.point,mode:snap.mode};
        }
      }
      const last=s.points.at(-1)??(held&&['line','measure','move','copy'].includes(s.tool)?held.start:undefined);
      if(last&&(s.options.ortho||s.options.polar||e.shiftKey)){
        const step=s.options.polar?Math.PI/4:Math.PI/2;
        const angle=Math.round(Math.atan2(p.y-last.y,p.x-last.x)/step)*step;
        const d=(p.x-last.x)*Math.cos(angle)+(p.y-last.y)*Math.sin(angle);
        return {p:{x:last.x+d*Math.cos(angle),y:last.y+d*Math.sin(angle)},mode:s.options.polar?'polar':'ortho'};
      }
      return {p};
    }
    function doubleClick(e:PointerEvent,key:string){
      const prev=click.current;
      const match=prev&&prev.tool===key&&e.timeStamp-prev.time<380&&Math.hypot(prev.x-e.clientX,prev.y-e.clientY)<5;
      click.current=match?undefined:{x:e.clientX,y:e.clientY,time:e.timeStamp,tool:key};
      return !!match;
    }
    function down(e:PointerEvent){
      if(!onCanvas(e)||s.loading||three||!e.isPrimary)return;
      if(e.button===1){middle=screenPoint(e);updateHover(undefined);return}
      if(e.button!==0)return;
      if(document.activeElement instanceof HTMLElement&&document.activeElement.closest('.cad-studio'))document.activeElement.blur();
      const xy=screenPoint(e);
      if(space||s.tool==='pan'&&!e.shiftKey){
        if(!space)panStart=xy;
        return;
      }
      e.preventDefault();e.stopPropagation();
      const index=gripPoints.findIndex(p=>dist(project(p),xy)<8);
      const h=cursor(e);
      held={start:h.p,origin:xy,id:e.pointerId,...(index>=0?{grip:index,entity:selected}:{})};
      screen.setPointerCapture(e.pointerId);
      setDrag(held);updateHover(h);
    }
    function move(e:PointerEvent){
      if(!onCanvas(e)||s.loading||three||!e.isPrimary)return;
      if(e.buttons&4||middle||space||panStart){
        if(panStart&&dist(panStart,screenPoint(e))>4)panStart=undefined;
        if(middle&&dist(middle,screenPoint(e))>4)middle=undefined;
        return;
      }
      const active=s.tool!=='pan'||!!held;
      if(active)e.stopPropagation();
      clearFrame();
      raf=requestAnimationFrame(()=>{
        if(s.loading||m!==s.model)return;
        const h=cursor(e);
        if(coords)coords.textContent='X '+h.p.x.toFixed(2)+'   Y '+h.p.y.toFixed(2);
        if(active)updateHover(h);
      });
    }
    function cancel(){
      clearFrame();
      if(held&&screen.hasPointerCapture(held.id))screen.releasePointerCapture(held.id);
      held=undefined;panStart=undefined;middle=undefined;
      setDrag(undefined);updateHover(undefined);
    }
    function up(e:PointerEvent){
      if(s.loading||three||!e.isPrimary)return;
      if(e.button===1){
        if(middle&&dist(middle,screenPoint(e))<=4&&doubleClick(e,'middle'))s.run('viewport.fit');
        middle=undefined;return;
      }
      if(e.button!==0)return;
      if(panStart){
        const xy=screenPoint(e);
        if(!space&&onCanvas(e)&&dist(panStart,xy)<=4){
          select(world(xy),e.shiftKey);
          if(doubleClick(e,'pan')&&m.selection.length&&!s.inHost)s.run('panel.set',{panel:'properties'});
        }
        panStart=undefined;return;
      }
      if(!held||held.id!==e.pointerId)return;
      e.stopPropagation();e.preventDefault();
      const d=held,h=cursor(e),q=h.p,box=rect(d.start,q);
      const a=project(d.start),b=project(q);
      const extended=Math.abs(b.x-a.x)>4&&Math.abs(b.y-a.y)>4;
      const moved=dist(d.origin,screenPoint(e))>5;
      cancel();
      if(d.grip!==undefined&&d.entity){
        if(moved&&dist(a,b)>2)s.run('edit.grip',{ids:[d.entity.id],index:d.grip,point:q});return;
      }
      if(picking||s.tool==='pan'||transform&&e.shiftKey&&!s.points.length){
        if(extended){s.run('selection.set',{bounds:box,crossing:b.x<a.x,mode:e.shiftKey?'toggle':'replace'});return}
        select(q,e.shiftKey);
        if(!transform&&doubleClick(e,'select')&&m.selection.length&&!s.inHost)s.run('panel.set',{panel:'properties'});
      }else if(s.tool==='review'){
        if(extended){s.gesture=box;modal({kind:'issue',bounds:box})}
        else s.message(tr('请按住并拖动框出问题范围','Drag to mark an issue area'));
      }else if(s.tool==='zoom'){
        if(extended){
          s.run('viewport.setBounds',{bounds:box,margin:1.1});
          s.run('tool.cancel');
        }else s.message(tr('拖动框选要放大的区域','Drag over the area to zoom in'));
      }else if(drawing||transform||s.tool==='measure'){
        if(['rectangle','circle','line','measure','move','copy'].includes(s.tool)&&!s.points.length&&moved&&dist(a,b)>5){
          s.run('tool.point',{point:d.start});
        }
        if(['polyline','spline','leader','hatch'].includes(s.tool)&&doubleClick(e,s.tool)){
          if(canFinish(s))s.run('tool.finish');
        }else void commitPoint(s,q);
      }
    }
    function context(e:MouseEvent){
      if(!onCanvas(e)||three)return;
      e.preventDefault();e.stopPropagation();
      if(canFinish(s))s.run('tool.finish');
      else if(s.pendingEdit)s.run('tool.set',{tool:'select'});
      else if(['pan','select'].includes(s.tool)){
        const p=screenPoint(e),found=pick(world(p));
        if(found&&!m.selection.includes(found.id))s.run('selection.set',{ids:[found.id]});
        contextMenu(p);
      }
      else if(s.tool!=='pan')s.run('tool.cancel');
    }
    function leave(){if(!held){clearFrame();updateHover(undefined)}}
    function key(e:KeyboardEvent){if(e.key==='Escape')cancel()}
    screen.addEventListener('pointerleave',leave);
    window.addEventListener('blur',cancel);
    window.addEventListener('keydown',key,true);
    const active=!space&&s.tool!=='pan'&&!three;
    screen.classList.toggle('cd-precision',active);
    target.addEventListener('pointerdown',down,true);target.addEventListener('pointermove',move,true);
    target.addEventListener('pointerup',up,true);target.addEventListener('pointercancel',cancel,true);
    target.addEventListener('contextmenu',context,true);
    return ()=>{
      clearFrame();
      if(held&&screen.hasPointerCapture(held.id))screen.releasePointerCapture(held.id);
      screen.removeEventListener('pointerleave',leave);
      window.removeEventListener('blur',cancel);window.removeEventListener('keydown',key,true);
      screen.classList.remove('cd-precision');target.removeEventListener('pointerdown',down,true);target.removeEventListener('pointermove',move,true);
      target.removeEventListener('pointerup',up,true);target.removeEventListener('pointercancel',cancel,true);
      target.removeEventListener('contextmenu',context,true);
    };
  },[s.tool,space,three,s.points,s.model.selection,selected,s.panel,m]);
  useEffect(()=>{setDrag(undefined);updateHover(undefined)},[s.tool,space]);
  if(!display)return <svg ref={svg} data-cad-overlay/>;
  const mouse=hover?project(hover.p):undefined;
  let ghost:Entity|undefined;
  const dragging=drag&&mouse&&dist(drag.origin,mouse)>5;
  const dragAnchor=drag&&dragging&&!s.points.length&&['rectangle','circle','line','measure','move','copy'].includes(s.tool)&&!picking?drag.start:undefined;
  const draft=dragAnchor?[dragAnchor]:s.points;
  if(hover&&drawing){
    try{ghost=makeEntity(s.tool as Entity['type'],[...draft,hover.p],{...s.toolProps,layer:m.state.active})}catch{}
  }
  const sel=drag&&mouse?rect(project(drag.start),mouse):undefined;
  const gap=dist(project({x:0,y:0}),project({x:1,y:0}))||1;
  const step=gap*Math.pow(10,Math.ceil(Math.log10(18/gap)));
  const origin=project({x:0,y:0});
  const measure=s.measurement;
  const drawItems=s.layout==='Model'?m.entities.filter(e=>m.visible(e)):[];
  const previews=s.panel==='review'&&!three?s.reviewList.filter(i=>i.layout===s.layout):[];
  const cursor=draft.at(-1);
  const selecting=picking||s.tool==='pan';
  const crossing=drag&&mouse&&mouse.x<project(drag.start).x;
  const showingBox=sel&&dragging&&drag?.grip===undefined&&(selecting||s.tool==='review'||s.tool==='zoom');
  const helper=showingBox&&selecting?(crossing?tr('相交选择','Crossing'):tr('框内选择','Window')):toolHint(s);
  const showHint=hover&&mouse&&!space&&!three&&!s.busy&&!s.decision&&(
    showingBox||drawing||transform||['measure','review','zoom'].includes(s.tool));
  const delta=cursor&&mouse&&transform?{x:mouse.x-project(cursor).x,y:mouse.y-project(cursor).y}:undefined;
  const hull=handles?.bounds;
  const frameBox=hull?rect(project({x:hull[0],y:hull[1]}),project({x:hull[2],y:hull[3]})):undefined;
  const hintLeft=mouse&&mouse.x>Math.max(sx/2,sx-232);
  const hintAbove=mouse&&mouse.y>sy-104;

  return <>
    <svg ref={svg} data-cad-overlay aria-hidden="true">
      {s.options.grid&&!three&&<g data-no-print><defs><pattern id="cd-grid" x={origin.x%step} y={origin.y%step} width={step} height={step} patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#929ead" opacity=".55"/></pattern></defs><rect width="100%" height="100%" fill="url(#cd-grid)"/></g>}
      {drawItems.map(e=>{
        const layer=m.state.layers.find(l=>l.name===e.layer),active=m.selection.includes(e.id);
        return <EntityGraphic key={e.id} entity={{...e,lineType:e.lineType??layer?.lineType,lineWeight:e.lineWeight??layer?.lineWeight}} selected={active} color={active?undefined:e.color??layer?.color} project={project} units={s.units}/>
      })}
      {s.preview&&s.preview.revision===s.revision&&s.onModel&&<g data-no-print opacity=".86">
        {s.preview.change.ids.map(id=>{
          const e=s.preview?.change.after.objects.get(id);
          const prior=s.preview?.change.before.objects.get(id)||m.get(id);
          const item=e||prior;
          return item?<EntityGraphic key={id} entity={item} preview color={e?'#a5e5ce':'#fb938a'} project={project} units={s.units}/>:null;
        })}
      </g>}
      {measure&&<g stroke="#a1ebd7" strokeWidth={1.5}>
        <line x1={project(measure.a).x} y1={project(measure.a).y} x2={project(measure.b).x} y2={project(measure.b).y}/>
        <text x={(project(measure.a).x+project(measure.b).x)/2} y={(project(measure.a).y+project(measure.b).y)/2-8} textAnchor="middle" stroke="#141414" strokeWidth={4} paintOrder="stroke" fill="#a1ebd7">{+dist(measure.a,measure.b).toFixed(4)} {s.units}</text>
      </g>}
      <g data-no-print>
        {gripPoints.map((p,i)=><rect key={i} x={project(p).x-4} y={project(p).y-4} width={8} height={8} fill="#8de4cf" stroke="#0c302b"/>)}
        {showingBox&&<rect x={sel[0]} y={sel[1]} width={sel[2]-sel[0]} height={sel[3]-sel[1]}
          strokeDasharray={selecting&&crossing?'6 3':undefined}
          fill={s.tool==='review'?'#ffc48322':selecting&&crossing?'#88dfc529':'#82b9f324'}
          stroke={s.tool==='review'?'#ffc483':selecting&&crossing?'#8de4cf':'#91caff'}/>}
        {mouse&&drag?.grip!==undefined&&<path d={'M'+project(drag.start).x+' '+project(drag.start).y+'L'+mouse.x+' '+mouse.y} stroke="#a9f5d3" strokeDasharray="4 2"/>}
        {delta&&<g transform={'translate('+delta.x+' '+delta.y+')'} opacity=".92">
          {handles?.items?.map(entity=><EntityGraphic key={entity.id} preview entity={entity} project={project} units={s.units}/>)}
          {frameBox&&<rect x={frameBox[0]} y={frameBox[1]} width={frameBox[2]-frameBox[0]} height={frameBox[3]-frameBox[1]} fill="#8de4cf16" stroke="#8de4cf" strokeDasharray="6 3"/>}
        </g>}
        {ghost?<EntityGraphic entity={ghost} preview project={project}/>:draft.length>0&&<polyline fill="none" stroke="#a6e4cc" strokeDasharray="5 3" points={[...draft.map(project),...(mouse?[mouse]:[])].map(p=>p.x+','+p.y).join(' ')}/>}
        {cursor&&<circle cx={project(cursor).x} cy={project(cursor).y} r="3.5" fill="#b2efdd" stroke="#102922"/>}
        {mouse&&hover?.mode&&<rect x={mouse.x-6} y={mouse.y-6} width="12" height="12" fill="none" stroke="#ffce82" strokeWidth="2"/>}
      </g>
    </svg>
    {previews.map(i=>{
      const [x,y,r,t]=i.bounds,[l,top,right,bottom]=rect(project({x,y}),project({x:r,y:t}));
      if(right<0||bottom<0||l>sx||top>sy)return null;
      return <div key={i.id} className={'cd-marker '+i.status+(i===s.review?' chosen':'')} style={{left:l,top,width:right-l,height:bottom-top}}>
        <button disabled={!["pan","select"].includes(s.tool)} title={i.title} aria-label={i.title} onClick={()=>s.run('review.focus',{id:i.id})}>{String(s.issues.indexOf(i)+1).padStart(2,'0')}</button>
      </div>;
    })}
    {showHint&&mouse&&hover&&<div className="cd-pointer" data-no-print
      style={{left:mouse.x+(hintLeft?-16:16),top:mouse.y+(hintAbove?-16:17),
        transform:'translate('+(hintLeft?'-100%':'0')+','+(hintAbove?'-100%':'0')+')'}}>
      <div>{hover.mode&&<strong>{snapLabel(hover.mode)}</strong>}{helper}</div>
      {cursor&&<output>{liveDimension(s,hover.p,cursor)}</output>}
    </div>}
  </>
}
