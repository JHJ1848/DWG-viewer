import {useEffect,useRef} from 'react';
import {MousePointer2} from 'lucide-react';
import type {ApplicationService,LogEntry} from './ApplicationService';
import {actionName} from './operationText';
import {OperationRegistry} from './OperationRegistry';
import {projectPoint} from './graphics/projection';

const toolbar:Record<string,string>={
  'document.share':'share-route-url-btn','document.choose':'source-tab-local','document.open':'source-tab-builtin',
  'navigation.home':'nav-home-btn','workspace.configure':'toggle-workspace-config-btn','cache.remove':'toggle-gzip-cache-panel',
  'cache.export':'export-gzip-btn','minio.open':'source-tab-minio','document.reload':'reset-viewport-btn',
};
function anchor(s:ApplicationService,row:LogEntry){
  const {operation:op,parameters:p}=row;
  let action=op;
  if(op==='tool.set')action=p?.tool==='select'?'selection.set':'tool.'+p?.tool;
  if(op==='panel.set')action=({history:'panel.history',properties:'edit.properties',review:'review.focus',layers:'layer.set'} as Record<string,string>)[p?.panel]||'panel.set';
  const find=(selector:string)=>document.querySelector<HTMLElement>(selector);
  const exact=op==='document.new'?find('.cad-new-file'):op.startsWith('review.')&&s.activeReview?
    find('[data-review-id="'+CSS.escape(s.activeReview)+'"]'):null;
  const element=exact||find('[data-action="'+CSS.escape(action)+'"]')||
    (toolbar[op]?find('[data-testid="'+toolbar[op]+'"]'):null);
  const surface=find('[data-cad-surface]');
  if(row.bounds&&surface&&s.model&&s.documentId===row.documentId&&!s.loading){
    const [x,y,r,b]=row.bounds,box=surface.getBoundingClientRect();
    const hit=projectPoint({x:(x+r)/2,y:(y+b)/2},s.model.native,s.engine.getOrientationState().dimensionMode==='3d');
    if(hit.x>=0&&hit.x<box.width&&hit.y>=0&&hit.y<box.height)
      return {x:box.left+hit.x,y:box.top+hit.y};
  }
  const rect=element?.getBoundingClientRect();
  if(element&&rect?.width&&rect.height){
    element.animate([{boxShadow:'0 0 0 2px #a1e6cb',backgroundColor:'#284039'},{boxShadow:'0 0 0 6px transparent'}],{duration:850});
    return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
  }
  return null;
}

// This view only observes completed operations. It never injects clicks or alters the system cursor.
export function OperationFeedback({service:s}:{service:ApplicationService}){
  const dot=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    let timer=0,frame=0;
    const off=s.observe(row=>{
      const node=dot.current;
      if(!node||row.source!=='agent'||!s.options.motion||row.result==='failed'||row.result==='cancelled'||
        OperationRegistry.get(row.operation)?.scope==='read'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        if(s.revoked||s.loading||!s.options.motion||s.decision||row.documentId!==s.documentId)return;
        const pos=anchor(s,row);
        if(!pos)return;
        const x=Math.max(3,Math.min(innerWidth-23,pos.x)),y=Math.max(3,Math.min(innerHeight-29,pos.y));
        node.style.transform='translate3d('+x+'px,'+y+'px,0)';
        node.dataset.left=String(x>innerWidth-182);
        node.dataset.up=String(y>innerHeight-78);
        node.querySelector('span')!.textContent='Agent · '+actionName(row);
        node.classList.add('is-active');
        node.querySelector('i')?.animate([{opacity:0.85,transform:'scale(.15)'},{opacity:0,transform:'scale(1.45)'}],{duration:480,delay:150});
        clearTimeout(timer);
        timer=window.setTimeout(()=>node.classList.remove('is-active'),1700);
      });
    });
    return ()=>{off();cancelAnimationFrame(frame);clearTimeout(timer)};
  },[s]);
  return <div ref={dot} aria-hidden="true" className="cd-operation-cue"><i/><MousePointer2/><span/></div>;
}
