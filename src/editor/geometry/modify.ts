import { ShapeUtils, Vector2 } from 'three';
import type { EditDelta, Entity, Point } from '../model';
import { canonical, makeEntity, signedArea } from './entities';
import { EPS, add, arcGeometry, checkSimple, cross, distance, distance3, dot, lines, normal,
  numberArg, planar, positive, sub, unit, z } from './math';
import { cut } from './cuts';
import { ellipseAxes, ellipsePoint, splinePoint, splineTangent } from './paths';

type Args=Record<string,any>;
function replaced(e:Entity,points:Point[]) {
  const next={...e,points};
  delete next.bounds;
  return canonical(next);
}
function requireLine(e:Entity) {
  if(e.type!=='line') throw new Error('请选择直线段');
  positive(distance(e.points[0],e.points[1]),'平面投影长度');
}
// A parallel of a non-circular ellipse or spline is generally not an ellipse or
// the original B-spline. Require an explicit polyline resolution from the caller.
function sampledOffset(e:Entity,d:number,segments:unknown):Entity {
  if(typeof segments!=='number'||!Number.isInteger(segments)||segments<8||segments>=100000)
    throw new Error('此曲线偏移将生成多段线，请指定近似分段数 segments（至少 8）');
  const points:Point[]=[];
  if(e.type==='ellipse') {
    const ellipse=ellipseAxes(e), {u,v}=ellipse;
    const a=Math.hypot(u.x,u.y),b=Math.hypot(v.x,v.y);
    if(d<=-b*b/a) throw new Error('向内偏移超过椭圆最小曲率半径');
    for(let i=0;i<segments;i++) {
      const t=i*2*Math.PI/segments;
      const nx=Math.cos(t)/(a*a),ny=Math.sin(t)/(b*b);
      points.push(add(ellipsePoint(ellipse,t),unit({x:u.x*nx+v.x*ny,y:u.y*nx+v.y*ny}),d));
    }
  } else {
    if(segments<e.points.length-3)throw new Error('近似分段数少于样条区间数');
    for(let i=0;i<=segments;i++) {
      const t=i/segments, tangent=unit(splineTangent(e.points,t));
      const q=add(splinePoint(e.points,t),normal(tangent),d);
      if(i>0 && dot(sub(q,points[i-1]),tangent)<=0)
        throw new Error('偏移后曲线可能折返，请减小距离或提高分段数');
      points.push(q);
    }
  }
  const closed=e.type==='ellipse';
  checkSimple(points,closed);
  return makeEntity('polyline',points,{...e,closed});
}
function offset(e:Entity,d:number,segments:unknown):Entity {
  if(Math.abs(d)<EPS) throw new Error('偏移距离不能为零');
  planar(e.points);
  if(e.type==='circle') return makeEntity('circle',e.points.slice(0,1),{...e,radius:e.radius!+d});
  if(e.type==='arc') {
    const {center,radius}=arcGeometry(e.points);
    const r=positive(radius+d,'偏移后的半径');
    return makeEntity('arc',e.points.map(p=>add(center,sub(p,center),r/radius)),e);
  }
  if(e.type==='ellipse'||e.type==='spline') return sampledOffset(e,d,segments);
  if(e.type!=='line'&&e.type!=='polyline') throw new Error('该图元不支持偏移');
  const p=e.points;
  const offsets=p.slice(e.closed?0:1).map((_,i)=>{
    const a=p[i],b=p[(i+1)%p.length],n=normal(unit(sub(b,a)));
    return {a:add(a,n,d),b:add(b,n,d)};
  });
  const shifted=p.map((_,i)=>{
    if(!e.closed && !i) return offsets[0].a;
    if(!e.closed && i===p.length-1) return offsets[i-1].b;
    const prev=offsets[(i+offsets.length-1)%offsets.length], next=offsets[i];
    const hit=lines(prev.a,prev.b,next.a,next.b);
    if(hit) return hit.point;
    if(dot(sub(prev.b,prev.a),sub(next.b,next.a))<0) throw new Error('无法偏移折返边');
    return next.a;
  });
  for(let i=0;i<offsets.length;i++) {
    const j=(i+1)%p.length;
    if(dot(sub(shifted[j],shifted[i]),sub(p[j],p[i]))<=0)
      throw new Error('偏移后边线折返，请减小偏移距离');
  }
  checkSimple(shifted,!!e.closed);
  return makeEntity(e.type,shifted,e);
}
function join(items:Entity[]) {
  if(items.some(e=>!['line','polyline'].includes(e.type)||e.closed)) throw new Error('只能合并直线或开放多段线');
  const rest=items.slice(1),p=items[0].points.slice();
  while(rest.length) {
    const near=(a:Point,b:Point)=>distance3(a,b)<=EPS;
    const index=rest.findIndex(e=>[p[0],p[p.length-1]].some(q=>near(q,e.points[0])||near(q,e.points[e.points.length-1])));
    if(index<0) throw new Error('所选图元的端点无法连续相接');
    const q=rest.splice(index,1)[0].points.slice();
    if(near(p[p.length-1],q[0])||near(p[p.length-1],q[q.length-1])) {
      if(!near(p[p.length-1],q[0])) q.reverse();
      for(let i=1;i<q.length;i++) p.push(q[i]);
    } else {
      if(!near(p[0],q[q.length-1])) q.reverse();
      p.unshift(...q.slice(0,-1));
    }
  }
  return makeEntity('polyline',p,items[0]);
}
function corner(first:Entity,second:Entity,args:Args,round:boolean) {
  requireLine(first);requireLine(second);
  const [a,b]=first.points,[c,d]=second.points;
  planar([a,b,c,d]);
  const hit=lines(a,b,c,d);
  if(!hit) throw new Error('平行直线无法形成拐角');
  const origin=hit.point;
  const firstStart=hit.t<.5,secondStart=hit.s<.5;
  const end1=firstStart?b:a,end2=secondStart?d:c;
  const u=unit(sub(end1,origin)),v=unit(sub(end2,origin));
  const half=Math.atan2(Math.abs(cross(u,v)),dot(u,v))/2;
  const radius=round?numberArg(args.radius,'半径'):0;
  if(radius<0) throw new Error('半径不能为负值');
  const length1=round?radius/Math.tan(half):positive(args.distance,'倒角距离');
  const length2=round?length1:positive(args.distance2??length1,'第二倒角距离');
  if(length1>=distance(end1,origin)-EPS || length2>=distance(end2,origin)-EPS)
    throw new Error('倒角或圆角超出可用线段长度');
  const p=add(origin,u,length1),q=add(origin,v,length2);
  const result=[replaced(first,firstStart?[p,b]:[a,p]),replaced(second,secondStart?[q,d]:[c,q])];
  if(!round) result.push(makeEntity('line',[p,q],first));
  else if(radius>0) {
    const bisector=unit(add(u,v));
    const mid=add(origin,bisector,radius/Math.sin(half)-radius);
    result.push(makeEntity('arc',[p,mid,q],first));
  }
  return result;
}

/** Extrude a simple planar contour to individually editable faces, not a BREP solid. */
function extrude(e:Entity,height:number):Entity[] {
  if(e.type!=='polyline'||!e.closed) throw new Error('请选择闭合多段线');
  if(Math.abs(height)<=EPS) throw new Error('拉伸高度不能为零');
  planar(e.points);
  const p=e.points.slice();
  const area=signedArea(p);
  positive(Math.abs(area),'轮廓面积');
  checkSimple(p,true);
  if(area*height<0) p.reverse();
  const top=p.map(pt=>({...pt,z:z(pt)+height}));
  const faces:Entity[]=[];
  const face=(points:Point[])=>faces.push(makeEntity('face',points,e));
  const base=p[0];
  const triangles=ShapeUtils.triangulateShape(p.map(pt=>new Vector2(pt.x-base.x,pt.y-base.y)),[]);
  let covered=0;
  for(const [i,j,k] of triangles) {
    const tri=[p[i],p[j],p[k]];
    const oriented=signedArea(tri);
    if(Math.abs(oriented)<=EPS) continue;
    covered+=Math.abs(oriented);
    const order=oriented*height>0?[i,j,k]:[k,j,i];
    face(order.map(i=>top[i]));
    face(order.reverse().map(i=>p[i]));
  }
  if(!covered||Math.abs(covered-Math.abs(area))>Math.max(EPS,Math.abs(area)*1e-8))
    throw new Error('轮廓无法完整三角化');
  for(let i=0;i<p.length;i++) {
    const j=(i+1)%p.length;
    face([p[i],p[j],top[j],top[i]]);
  }
  return faces;
}
export function modify(command:string,entities:Entity[],args:Args):EditDelta {
  const [a,b]=entities;
  const n=entities.length;
  const result=(upserts:Entity[],remove=false)=>({upserts,removed:remove?entities.map(e=>e.id):[]});
  switch(command) {
    case 'offset': return result(entities.map(e=>offset(e,numberArg(args.distance,'偏移距离'),args.segments)));
    case 'trim':
    case 'extend':
    case 'break':
      return cut(command,entities,args);
    case 'join':
      if(n<2) throw new Error('至少选择两条相接的线');
      return result([join(entities)],true);
    case 'fillet':
    case 'chamfer':
      if(n!==2) throw new Error('请选择两条直线');
      return result(corner(a,b,args,command==='fillet'));
    case 'extrude':
      return result(entities.flatMap(e=>extrude(e,numberArg(args.height,'拉伸高度'))),args.keep===false);
    default: throw new Error('未知几何操作 '+command);
  }
}
