import type { EditDelta, Entity, Point } from '../model';
import { canonical, makeEntity } from './entities';
import { EPS, TAU, arcGeometry, distance, distance3, mix, param, pointArg, polar, positive, sweep, wrap } from './math';
import { intersections, lineIntersections } from './query';

type Args=Record<string,any>;
type Interval=[start:number,end:number];
type Path={
  length:number;
  closed:boolean;
  position:(p:Point)=>number;
  hits:(boundary:Entity,extendEnd?:0|1)=>number[];
  segment:(start:number,end:number)=>Entity;
};

// Distances along an oriented path allow trim, extend and break to share one
// implementation. Splits keep exact source vertices and analytic circular arcs.
function circular(e:Entity):Path {
  const arc=e.type==='arc'?arcGeometry(e.points):null;
  const center=arc?.center??e.points[0],radius=arc?.radius??positive(e.radius,'圆半径');
  const start=arc?.start??0,dir=arc&&!arc.ccw?-1:1;
  const perimeter=TAU*radius,length=arc?Math.abs(sweep(arc))*radius:perimeter;
  const at=(s:number)=>polar(center,radius,start+dir*s/radius);
  function position(p:Point) {
    if(distance(p,center)<=EPS) throw new Error('圆心不能确定曲线方向');
    return wrap(dir*(Math.atan2(p.y-center.y,p.x-center.x)-start))*radius;
  }
  return {
    length,closed:!arc,position,
    hits(boundary,extendEnd){
      const circle:Entity={...e,type:'circle',points:[center],radius};
      const offsets=intersections(circle,boundary).map(position);
      return extendEnd===0 ? offsets.filter(s=>s>length+EPS).map(s=>s-perimeter) : offsets;
    },
    segment(lo,hi){
      return makeEntity('arc',[at(lo),at((lo+hi)/2),at(hi)],e);
    },
  };
}

function linear(e:Entity):Path {
  const closed=!!e.closed;
  const vertices=closed?[...e.points,e.points[0]]:e.points;
  const offsets=[0];
  for(let i=1;i<vertices.length;i++) {
    const a=vertices[i-1],b=vertices[i];
    positive(distance(a,b),'线段的 XY 投影长度');
    offsets.push(offsets[i-1]+distance3(a,b));
  }
  const last=vertices.length-1,length=offsets[last];
  const local=(i:number,p:Point)=>param(vertices[i-1],vertices[i],p);
  const along=(i:number,t:number)=>offsets[i-1]+t*(offsets[i]-offsets[i-1]);
  const at=(s:number)=>{
    if(closed && s>length) s-=length;
    let i=1;
    while(i<last && offsets[i]<s) i++;
    return mix(vertices[i-1],vertices[i],(s-offsets[i-1])/(offsets[i]-offsets[i-1]));
  };
  return {
    length,closed,
    position(p) {
      let best=Infinity,s=0;
      for(let i=1;i<=last;i++) {
        const t=Math.max(0,Math.min(1,local(i,p)));
        const q=mix(vertices[i-1],vertices[i],t);
        const d=p.z===undefined?distance(p,q):distance3(p,q);
        if(d<best) {best=d;s=along(i,t)}
      }
      return s;
    },
    hits(boundary,extendEnd) {
      const found:number[]=[];
      for(let i=1;i<=last;i++) {
        if(extendEnd===0&&i!==1||extendEnd===1&&i!==last) continue;
        for(const p of lineIntersections(vertices[i-1],vertices[i],boundary,extendEnd!==undefined)) {
          found.push(along(i,local(i,p)));
        }
      }
      return found;
    },
    segment(lo,hi){
      const points=[at(lo)];
      for(let turn=0;turn<=(closed&&hi>length?1:0);turn++)
        // Extending a path moves its old endpoint. Only a closed path has a
        // genuine vertex at the seam when a retained section wraps around.
        for(let i=1;i<last+(closed?1:0);i++) {
          const s=offsets[i]+turn*length;
          if(s>lo+EPS&&s<hi-EPS) points.push(vertices[i]);
        }
      points.push(at(hi));
      return makeEntity(e.type,points,{...e,closed:false});
    },
  };
}
function pieces(e:Entity,path:Path,ranges:Interval[]):EditDelta {
  const upserts=ranges.map(([a,b])=>path.segment(a,b));
  // A circle becoming an arc must be replaced, not patched on the original
  // handle. A newly split-off piece never inherits another object's handle.
  if(upserts[0].type!==e.type)return {upserts,removed:[e.id]};
  const updated={...e,points:upserts[0].points,closed:false};
  delete updated.bounds;
  upserts[0]=canonical(updated);
  return {upserts,removed:[]};
}
function split(e:Entity,path:Path,args:Args) {
  const s=path.position(pointArg(args.point)), t=args.point2===undefined?s:path.position(pointArg(args.point2));
  const L=path.length;
  if(path.closed) {
    if(Math.abs(s-t)<EPS||Math.abs(Math.abs(s-t)-L)<EPS)
      throw new Error('打断闭合图元需指定两个不同的位置');
    return pieces(e,path,[[t,s>t?s:s+L]]);
  }
  if(Math.min(s,t)<=EPS||Math.max(s,t)>=L-EPS) throw new Error('打断点须在曲线内部');
  return pieces(e,path,[[0,Math.min(s,t)],[Math.max(s,t),L]]);
}
export function cut(mode:'break'|'trim'|'extend',items:Entity[],args:Args):EditDelta {
  const [e,boundary]=items;
  if(mode==='break'&&items.length!==1) throw new Error('请选择单个图元打断');
  if(mode!=='break'&&items.length!==2) throw new Error('依次选择目标曲线、边界');
  if(!['line','polyline','arc','circle'].includes(e.type)) throw new Error('目标应为直线、多段线、圆弧或圆');
  const path=e.type==='arc'||e.type==='circle'?circular(e):linear(e);
  if(mode==='break') return split(e,path,args);
  if(!['line','polyline','arc','circle','ellipse','solid','face','hatch'].includes(boundary.type))
    throw new Error('请选择有效的修剪边界');
  if(args.end!==undefined&&args.end!==0&&args.end!==1) throw new Error('端点序号应为 0 或 1');
  const L=path.length;
  const s=args.point===undefined?undefined:path.position(pointArg(args.point));
  // A picked location is more specific than the form's default end selector.
  const end:0|1=s===undefined?(args.end??1):(s<L/2?0:1);
  if(mode==='extend') {
    if(path.closed) throw new Error('闭合曲线没有可延伸的端点');
    const hits=path.hits(boundary,end).filter(t=>end===0?t<-EPS:t>L+EPS);
    if(!hits.length) throw new Error('延伸方向没有相交边界');
    const nearest=hits.reduce((x,y)=>end===0?Math.max(x,y):Math.min(x,y));
    return pieces(e,path,[end===0?[nearest,L]:[0,nearest]]);
  }
  const hits=path.hits(boundary)
    .map(t=>path.closed&&Math.abs(t-L)<=EPS?0:t)
    .filter(t=>path.closed?t>=-EPS&&t<L-EPS:t>EPS&&t<L-EPS)
    .sort((a,b)=>a-b).filter((t,i,list)=>!i||t-list[i-1]>EPS);
  if(!hits.length) throw new Error('曲线内部没有相交边界');
  if(path.closed) {
    if(hits.length<2)throw new Error('修剪闭合图元至少需要两个交点');
    if(s===undefined)throw new Error('请指定要剪除的区域内一点');
    const left=hits.filter(t=>t<s).pop()??hits[hits.length-1]-L;
    const right=hits.find(t=>t>=s)??hits[0]+L;
    if(Math.min(s-left,right-s)<=EPS)throw new Error('请选择两个交点之间的位置');
    const start=right>=L?right-L:right;
    return pieces(e,path,[[start,start+L-(right-left)]]);
  }
  if(s===undefined)
    return pieces(e,path,[end===0?[hits[0],L]:[0,hits[hits.length-1]]]);
  if(s>L+EPS) throw new Error('指定点不在当前圆弧的范围内');
  if(hits.some(t=>Math.abs(t-s)<=EPS)) throw new Error('指定点恰好位于交点，请点选待移除的一侧');
  const ranges:Interval[]=[];
  const left=hits.filter(t=>t<s).pop(),right=hits.find(t=>t>s);
  if(left!==undefined)ranges.push([0,left]);
  if(right!==undefined)ranges.push([right,L]);
  return pieces(e,path,ranges);
}
