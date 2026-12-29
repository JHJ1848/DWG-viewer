import type { Bounds, Point } from '../model';

// Work in model units. Subtract nearby coordinates before products so large
// survey eastings/northings do not swamp small dimensions.
export const EPS = 1e-9;
export const TAU = 2 * Math.PI;
export const radians = (angle:number) => angle * Math.PI / 180;
export const wrap = (angle:number) => ((angle % TAU) + TAU) % TAU;
export const z = (p:Point) => p.z ?? 0;
export const distance = (a:Point, b:Point) => Math.hypot(a.x-b.x, a.y-b.y);
export const distance3 = (a:Point, b:Point) => Math.hypot(a.x-b.x,a.y-b.y,z(a)-z(b));
export const dot = (a:Point,b:Point) => a.x*b.x+a.y*b.y;
export const cross = (a:Point,b:Point) => a.x*b.y-a.y*b.x;
export const sub = (a:Point,b:Point):Point => ({x:a.x-b.x,y:a.y-b.y});
export const unit = (a:Point):Point => {
  const len = Math.hypot(a.x,a.y);
  if (len<=EPS) throw new Error('方向向量长度为零');
  return {x:a.x/len,y:a.y/len};
};
export const normal = (a:Point):Point => ({x:-a.y,y:a.x});
export const add = (a:Point,dir:Point,t=1):Point => ({...a,x:a.x+t*dir.x,y:a.y+t*dir.y});
export const polar = (center:Point,radius:number,a:number):Point =>
  add(center,{x:Math.cos(a),y:Math.sin(a)},radius);
export const mix = (a:Point,b:Point,t:number):Point => {
  const p = add(a,sub(b,a),t);
  if (a.z!==undefined || b.z!==undefined) p.z=z(a)+(z(b)-z(a))*t;
  return p;
};
export function rotate(p:Point,origin:Point,angle:number):Point {
  const v=sub(p,origin), cos=Math.cos(angle), sin=Math.sin(angle);
  return {...p,x:origin.x+cos*v.x-sin*v.y,y:origin.y+sin*v.x+cos*v.y};
}
export const param = (a:Point,b:Point,p:Point) => {
  const v=sub(b,a), len2=dot(v,v);
  return len2<EPS*EPS ? 0 : dot(sub(p,a),v)/len2;
};
export const closest = (a:Point,b:Point,p:Point) => mix(a,b,Math.max(0,Math.min(1,param(a,b,p))));
export function corners([l,b,r,t]:Bounds):Point[] {
  return [{x:l,y:b},{x:r,y:b},{x:r,y:t},{x:l,y:t}];
}
export function boundsOf(points:Point[]):Bounds {
  if (!points.length) throw new Error('图元没有可用坐标');
  let l=Infinity,b=Infinity,r=-Infinity,t=-Infinity;
  for (const p of points) {
    l=Math.min(l,p.x); b=Math.min(b,p.y);
    r=Math.max(r,p.x); t=Math.max(t,p.y);
  }
  return [l,b,r,t];
}
export function numberArg(n:unknown,label:string):number {
  if (typeof n!=='number' || !Number.isFinite(n)) throw new Error(label+'必须是有限数字');
  return n;
}
export function positive(n:unknown,label:string) {
  const value=numberArg(n,label);
  if (value<=EPS) throw new Error(label+'必须大于零');
  return value;
}
export function pointArg(p:Point,label='坐标'):Point {
  if (!p || typeof p!=='object') throw new Error('缺少'+label);
  const result:Point={x:numberArg(p.x,label+' X'),y:numberArg(p.y,label+' Y')};
  if (p.z!==undefined) result.z=numberArg(p.z,label+' Z');
  return result;
}
export function planar(points:Point[]) {
  if(points.some(p=>Math.abs(z(p)-z(points[0]))>EPS)) throw new Error('此操作要求图元位于同一 XY 平面');
}

/** Absolute or relative WCS, with optional Z. A polar input is in degrees. */
export function parsePoint(text:string,base:Point={x:0,y:0}):Point {
  const token=text.trim().replace(/，/g,',').replace(/＜/g,'<');
  const relative=token.startsWith('@');
  const input=(relative?token.slice(1):token).trim();
  const origin=relative ? pointArg(base) : {x:0,y:0};
  const parse=(s:string) => {
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s.trim()))
      throw new Error('请输入 X,Y 或 @距离<角度');
    return numberArg(Number(s),'坐标');
  };
  let result:Point;
  if (input.includes('<')) {
    const angle=input.split('<');
    if(angle.length!==2) throw new Error('极坐标格式应为 距离<角度');
    result=polar(origin,parse(angle[0]),radians(parse(angle[1].replace(/°$/,''))));
  } else {
    const fields=input.includes(',') ? input.split(',') : input.split(/\s+/);
    if(fields.length<2 || fields.length>3) throw new Error('坐标格式应为 X,Y 或 X,Y,Z');
    result={x:origin.x+parse(fields[0]),y:origin.y+parse(fields[1])};
    if(fields.length===3) result.z=z(origin)+parse(fields[2]);
  }
  if(result.z===undefined && base.z!==undefined) result.z=base.z;
  return pointArg(result);
}

/** Intersection parameters on the two infinite lines. Callers choose extents. */
export function lines(a:Point,b:Point,c:Point,d:Point) {
  const u=sub(b,a), v=sub(d,c), w=sub(c,a), det=cross(u,v);
  if (Math.abs(det)<=Number.EPSILON*32*Math.hypot(u.x,u.y)*Math.hypot(v.x,v.y)) return null;
  const t=cross(w,v)/det, s=cross(w,u)/det;
  return {point:mix(a,b,t), t, s};
}
export type Arc = {center:Point;radius:number;start:number;end:number;ccw:boolean};
export function arcGeometry(points:Point[]):Arc {
  const [a,b,c]=points;
  if (!a || !b || !c) throw new Error('圆弧需依次指定起点、经过点、终点');
  planar(points);
  const u=sub(b,a),v=sub(c,a),den=2*cross(u,v);
  if (Math.abs(den)<=EPS*Math.max(distance(a,b),distance(b,c),distance(c,a)))
    throw new Error('圆弧的三个点不能重合或共线');
  const center=add(a,{x:(dot(u,u)*v.y-dot(v,v)*u.y)/den,y:(dot(v,v)*u.x-dot(u,u)*v.x)/den});
  const angle=(p:Point)=>Math.atan2(p.y-center.y,p.x-center.x);
  return {center,radius:distance(a,center),start:angle(a),end:angle(c),ccw:den>0};
}
export function sweep(arc:Arc) {
  return arc.ccw ? wrap(arc.end-arc.start) : -wrap(arc.start-arc.end);
}
export function onArc(arc:Arc,angle:number) {
  const a=wrap(arc.ccw ? angle-arc.start : arc.start-angle);
  return a<=Math.abs(sweep(arc))+EPS || TAU-a<EPS;
}

export function checkSimple(p:Point[],closed:boolean) {
  // Sort by projected extent so disjoint segments need no intersection test.
  const edges=p.slice(closed?0:1).map((_,i)=>{
    const a=p[i],b=p[(i+1)%p.length];
    return {a,b,i,min:Math.min(a.x,b.x),max:Math.max(a.x,b.x)};
  }).sort((a,b)=>a.min-b.min);
  for(let i=0;i<edges.length;i++) {
    const a=edges[i];
    for(let j=i+1;j<edges.length && edges[j].min<=a.max+EPS;j++) {
      const b=edges[j],diff=Math.abs(a.i-b.i);
      if(diff===1 || (closed&&diff===edges.length-1)) continue;
      const hit=lines(a.a,a.b,b.a,b.b);
      if(hit ? hit.s>=-EPS && hit.s<=1+EPS && hit.t>=-EPS && hit.t<=1+EPS :
        distance(a.a,closest(b.a,b.b,a.a))<=EPS || distance(b.a,closest(a.a,a.b,b.a))<=EPS)
        throw new Error('轮廓存在交叉或重叠');
    }
  }
}
