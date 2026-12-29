import type { Bounds, Entity, Point } from '../model';
import { isPolygon } from './entities';
import { EPS, TAU, add, arcGeometry, closest, corners, distance, dot, lines, mix, normal, onArc,
  param, polar, sub, sweep, unit, z } from './math';
import { ellipseAxes, ellipsePoint, entityBounds, entityPath, splinePoint } from './paths';

const within=(t:number)=>t>=-EPS && t<=1+EPS;
const inside=(p:Point,[l,b,r,t]:Bounds)=>p.x>=l-EPS&&p.x<=r+EPS&&p.y>=b-EPS&&p.y<=t+EPS;
function inPolygon(points:Point[],p:Point) {
  let hit=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++) {
    const a=points[i],b=points[j];
    if((a.y>p.y)!==(b.y>p.y) && p.x-a.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)) hit=!hit;
  }
  return hit;
}
const filled=(e:Entity)=>isPolygon(e.type)||e.type==='text'||((e.type==='insert'||e.type==='unknown')&&!!e.bounds);

function radial(e:Entity) {
  if(e.type==='circle') return {center:e.points[0],radius:e.radius!,arc:null};
  if(e.type==='arc') {
    const arc=arcGeometry(e.points);
    return {center:arc.center,radius:arc.radius,arc};
  }
  return null;
}
type Round=NonNullable<ReturnType<typeof radial>>;
const roundContains=(curve:Round,p:Point)=> !curve.arc ||
  onArc(curve.arc,Math.atan2(p.y-curve.center.y,p.x-curve.center.x));
/** Find line / circle intersections without squaring the absolute drawing coordinates. */
function lineRound(a:Point,b:Point,curve:Round,extend:boolean,project=false) {
  const t=param(a,b,curve.center), foot=mix(a,b,t), d=distance(foot,curve.center);
  const len=distance(a,b),r=curve.radius;
  if(len<=EPS||d>r+EPS) return [];
  const offset=Math.sqrt(Math.max(0,(r-d)*(r+d)))/len;
  const parameters=offset>EPS?[t-offset,t+offset]:[t];
  return parameters.filter(u=>extend||within(u)).map(u=>mix(a,b,u))
    .filter(p=>roundContains(curve,p)&&(project||Math.abs(z(p)-z(curve.center))<=EPS));
}
function lineEllipse(a:Point,b:Point,e:Entity,extend:boolean,project=false) {
  const {center,u,v}=ellipseAxes(e);
  const local=(p:Point)=>({x:dot(sub(p,center),u)/dot(u,u),y:dot(sub(p,center),v)/dot(v,v)});
  const A=local(a),B=local(b);
  return lineRound(A,B,{center:{x:0,y:0},radius:1,arc:null},extend)
    .map(p=>mix(a,b,param(A,B,p))).filter(p=>project||Math.abs(z(p)-z(center))<=EPS);
}
/** Intersections with a target segment or an infinite target line, in world coordinates. */
export function lineIntersections(a:Point,b:Point,e:Entity,extend=false,project=false):Point[] {
  const curve=radial(e);
  if(curve) return lineRound(a,b,curve,extend,project);
  if(e.type==='ellipse') return lineEllipse(a,b,e,extend,project);
  const path=entityPath(e), points:Point[]=[];
  for(let i=1;i<path.length;i++) {
    const hit=lines(a,b,path[i-1],path[i]);
    if(!hit||!within(hit.s)||(!extend&&!within(hit.t))) continue;
    if(project||Math.abs(z(hit.point)-z(mix(path[i-1],path[i],hit.s)))<=EPS) points.push(hit.point);
  }
  return points;
}
// For conic pairs, two half-angle charts keep t in [-1,1]. Isolate the
// roots between consecutive stationary points so tangencies are not lost.
function roots(coeffs:number[]):number[] {
  const scale=Math.max(...coeffs.map(Math.abs));
  if (scale<=Number.EPSILON*64) return [];
  const c=coeffs.map(v=>v/scale);
  while(c.length>1&&Math.abs(c[c.length-1])<1e-14)c.pop();
  if(c.length===1)return [];
  if(c.length===2) {
    const t=-c[0]/c[1];
    return Math.abs(t)<=1?[t]:[];
  }
  const evaluate=(t:number)=>c.reduceRight((r,v)=>r*t+v,0);
  const limits=[-1,...roots(c.slice(1).map((v,i)=>(i+1)*v)),1];
  const result:number[]=[];
  for(let i=0;i<limits.length;i++) {
    let low=limits[i],high=limits[i+1];
    const x=evaluate(low);
    if(Math.abs(x)<1e-13) result.push(low);
    if(i===limits.length-1||x*evaluate(high)>=0) continue;
    for(let j=0;j<55;j++) {
      const mid=(low+high)/2;
      if(x*evaluate(mid)<=0)high=mid;else low=mid;
    }
    result.push((low+high)/2);
  }
  return result;
}
function ellipseIntersections(a:Entity,b:Entity,round:Round|null) {
  const one=ellipseAxes(a), two=round ? {
    center:round.center,u:{x:round.radius,y:0},v:{x:0,y:round.radius}
  } : ellipseAxes(b);
  if(Math.abs(z(one.center)-z(two.center))>EPS) return [];
  const normalize=(v:Point)=>({x:dot(v,two.u)/dot(two.u,two.u),y:dot(v,two.v)/dot(two.v,two.v)});
  const m=normalize(sub(one.center,two.center)),u=normalize(one.u),v=normalize(one.v);
  const result:Point[]=[];
  for(const sign of [1,-1]) {
    const p=add(m,u,sign), q={x:v.x*2*sign,y:v.y*2*sign},r=add(m,u,-sign);
    const ts=roots([dot(p,p)-1,2*dot(p,q),dot(q,q)+2*dot(p,r)-2,2*dot(q,r),dot(r,r)-1]);
    for(const t of ts) {
      const pt=ellipsePoint(one,2*Math.atan(t)+(sign<0?Math.PI:0));
      if((!round||roundContains(round,pt))&&!result.some(v=>distance(v,pt)<EPS)) result.push(pt);
    }
  }
  return result;
}
export function intersections(a:Entity,b:Entity):Point[] {
  const first=radial(a),second=radial(b);
  if(a.type==='ellipse'&&(second||b.type==='ellipse'))return ellipseIntersections(a,b,second);
  if(b.type==='ellipse'&&first)return ellipseIntersections(b,a,first);
  if(first&&second) {
    const u=first.center,v=second.center,r=first.radius,s=second.radius,d=distance(u,v);
    if(Math.abs(z(u)-z(v))>EPS||d<EPS||d>r+s+EPS||d<Math.abs(r-s)-EPS) return [];
    const x=(d*d+(r-s)*(r+s))/(2*d),y=Math.sqrt(Math.max(0,(r-x)*(r+x)));
    const base=mix(u,v,x/d),n=normal(unit(sub(v,u)));
    return [add(base,n,y),add(base,n,-y)].filter(p=>roundContains(first,p)&&roundContains(second,p));
  }
  // Keep the analytic conic as the second operand when only one side is curved.
  if(first||a.type==='ellipse') [a,b]=[b,a];
  const path=entityPath(a),out:Point[]=[];
  for(let i=1;i<path.length;i++) out.push(...lineIntersections(path[i-1],path[i],b));
  return out;
}

function nearestPoint(e:Entity,p:Point) {
  const curve=radial(e);
  if(curve) {
    const a=Math.atan2(p.y-curve.center.y,p.x-curve.center.x);
    if(!curve.arc||onArc(curve.arc,a)) return polar(curve.center,curve.radius,a);
    return distance(e.points[0],p)<distance(e.points[2],p)?e.points[0]:e.points[2];
  }
  if(e.type==='ellipse'||e.type==='spline') {
    // Refine the nearest sampled interval on the actual parametric curve.
    const axes=e.type==='ellipse'?ellipseAxes(e):null;
    const at=(t:number)=>axes?ellipsePoint(axes,t*TAU):splinePoint(e.points,t);
    const n=axes?48:Math.max(32,8*(e.points.length-3));
    let k=0,d=distance(p,at(0));
    for(let i=1;i<=n;i++) {
      const di=distance(p,at(i/n));
      if(di<d) { d=di;k=i }
    }
    let l=(k-1)/n,r=(k+1)/n;
    for(let i=0;i<48;i++) {
      const u=(2*l+r)/3,v=(l+2*r)/3;
      if(distance(p,at(u))<distance(p,at(v))) r=v; else l=u;
    }
    const q=at((l+r)/2);
    return distance(p,q)<d?q:at(k/n);
  }
  const pts=entityPath(e);
  let best=pts[0];
  for(let i=1;i<pts.length;i++) {
    const candidate=closest(pts[i-1],pts[i],p);
    if(distance(p,candidate)<distance(p,best)) best=candidate;
  }
  return best;
}

export function hitTest(e:Entity,p:Point,tolerance:number) {
  if(!e.points.length&&!e.bounds) return false;
  const [l,b,r,t]=entityBounds(e);
  if(!inside(p,[l-tolerance,b-tolerance,r+tolerance,t+tolerance])) return false;
  if(filled(e)&&inPolygon(entityPath(e),p)) return true;
  const q=nearestPoint(e,p);
  return !!q && distance(p,q)<=tolerance+EPS;
}
export function entityInBounds(e:Entity,[x1,y1,x2,y2]:Bounds,crossing=false):boolean {
  if(!e.points.length&&!e.bounds) return false;
  const l=Math.min(x1,x2),r=Math.max(x1,x2),b=Math.min(y1,y2),t=Math.max(y1,y2);
  const [left,bottom,right,top]=entityBounds(e);
  if(left>=l-EPS&&bottom>=b-EPS&&right<=r+EPS&&top<=t+EPS) return true;
  if(!crossing||right<l-EPS||left>r+EPS||top<b-EPS||bottom>t+EPS) return false;
  const box:Bounds=[l,b,r,t],pts=corners(box);
  if(entityPath(e).some(p=>inside(p,box))) return true;
  if(filled(e)&&inPolygon(entityPath(e),pts[0])) return true;
  return pts.some((p,i)=>lineIntersections(p,pts[(i+1)%4],e,false,true).length>0);
}

/** Discard off-cursor segments once, before pairwise intersections. This avoids
 * scanning two complete survey polylines against each other on every move. */
function localCurves(e:Entity,p:Point,tolerance:number):Entity[] {
  if(['text','insert','point'].includes(e.type)) return [];
  if(['line','arc','circle','ellipse'].includes(e.type))return [e];
  const path=entityPath(e),result:Entity[]=[];
  for(let i=1;i<path.length;i++) {
    const a=path[i-1], b=path[i];
    if(distance(closest(a,b,p),p)<=tolerance+EPS)
      result.push({type:'line',id:e.id,layer:e.layer,points:[a,b]});
  }
  return result;
}

export function snapPoint(p:Point,entities:Entity[],tolerance:number,
  modes=['endpoint','midpoint','center','quadrant','intersection','nearest']):{point:Point;mode:string}|null {
  const enabled=new Set(modes.map(m=>m.toLowerCase()));
  let best:{point:Point;mode:string}|null=null, shortest=Infinity;
  function offer(q:Point,mode:string) {
    if(!enabled.has(mode)||!q) return;
    const d=distance(p,q);
    if(d<=tolerance+EPS&&d<shortest-EPS) {
      best={point:{...q},mode};shortest=d;
    }
  }
  const nearby:{entity:Entity;point:Point}[]=[];
  for(const e of entities) {
    if(!e.points.length||e.type==='unknown') continue;
    // Do not invent snap points from the grips of a read-only NURBS, a
    // bulged polyline, a partial ellipse or a hatch with missing inner loops.
    if(e.readOnly&&!['line','point','insert','text','leader','face','solid'].includes(e.type)) continue;
    const [l,b,r,t]=entityBounds(e);
    if(!inside(p,[l-tolerance,b-tolerance,r+tolerance,t+tolerance])) continue;
    const curve=radial(e);
    if(curve) {
      offer(curve.center,'center');
      if(curve.arc) {
        offer(e.points[0],'endpoint');offer(e.points[2],'endpoint');
        offer(polar(curve.center,curve.radius,curve.arc.start+sweep(curve.arc)/2),'midpoint');
      }
      for(let i=0;i<4;i++) {
        const q=polar(curve.center,curve.radius,i*Math.PI/2);
        if(roundContains(curve,q)) offer(q,'quadrant');
      }
    } else if(e.type==='ellipse') {
      const axes=ellipseAxes(e);
      offer(axes.center,'center');
      for(let i=0;i<4;i++) offer(ellipsePoint(axes,i*Math.PI/2),'quadrant');
    } else if(e.type==='spline') {
      offer(e.points[0],'endpoint');offer(e.points[e.points.length-1],'endpoint');
      offer(splinePoint(e.points,.5),'midpoint');
    } else if(e.type==='insert'||e.type==='text'||e.type==='point') offer(e.points[0],'endpoint');
    else {
      const path=entityPath(e);
      for(let i=0;i<path.length;i++) {
        offer(path[i],'endpoint');
        if(i) offer(mix(path[i-1],path[i],.5),'midpoint');
      }
    }
    if(enabled.has('intersection')||enabled.has('nearest')) {
      const q=nearestPoint(e,p);
      if(q&&distance(p,q)<=tolerance+EPS) nearby.push({entity:e,point:q});
    }
  }
  if(enabled.has('intersection')&&shortest>EPS) {
    const curves=nearby.map(item=>localCurves(item.entity,p,Math.min(shortest,tolerance)));
    for(let i=0;i<curves.length&&shortest>EPS;i++) for(let j=0;j<i&&shortest>EPS;j++)
      for(const a of curves[i]) for(const b of curves[j])
        for(const q of intersections(a,b)) offer(q,'intersection');
  }
  // Nearest is a fallback. It must not mask endpoints or intersections on the curve.
  if(!best&&enabled.has('nearest')) for(const item of nearby) offer(item.point,'nearest');
  return best;
}
