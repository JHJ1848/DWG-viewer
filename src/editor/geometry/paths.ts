import type { Entity, Bounds, Point } from '../model';
import { isClosed, signedArea } from './entities';
import { EPS, TAU, add, arcGeometry, boundsOf, corners, cross, distance, distance3, dot,
  mix, normal, numberArg, onArc, polar, radians, rotate, sub, sweep, unit, z } from './math';

/** Open clamped uniform B-spline. Matches the control points exported to CAD. */
function evaluateSpline(points:Point[],t:number,derivative:boolean):Point {
  if(points.length<2) throw new Error('样条至少需要两个控制点');
  const order=Math.min(3,points.length-1), spans=points.length-order;
  const degree=derivative?order-1:order;
  const u=Math.min(1,Math.max(0,numberArg(t,'样条参数')))*spans;
  const span=Math.min(spans-1,Math.floor(u));
  const knot=(i:number)=>Math.max(0,Math.min(i-degree,spans));
  const d=points.slice(span,span+degree+1);
  if(derivative) for(let j=0;j<=degree;j++) {
    const i=span+j, a=points[i], b=points[i+1];
    const factor=order*spans/(knot(i+order)-knot(i));
    d[j]={x:(b.x-a.x)*factor,y:(b.y-a.y)*factor,z:(z(b)-z(a))*factor};
  }
  for(let r=1;r<=degree;r++) {
    for(let j=degree;j>=r;j--) {
      const i=span+j, left=knot(i), right=knot(i+degree-r+1);
      d[j]=mix(d[j-1],d[j],(u-left)/(right-left));
    }
  }
  return d[degree];
}
export const splinePoint=(points:Point[],t:number)=>evaluateSpline(points,t,false);
export const splineTangent=(points:Point[],t:number)=>evaluateSpline(points,t,true);
export function ellipseAxes(e:Entity) {
  const [center,p,q]=e.points,u=sub(p,center);
  const n=normal(unit(u)),h=dot(sub(q,center),n);
  return {center,u,v:{x:n.x*h,y:n.y*h}};
}
export function ellipsePoint(ellipse:ReturnType<typeof ellipseAxes>,t:number) {
  return add(add(ellipse.center,ellipse.u,Math.cos(t)),ellipse.v,Math.sin(t));
}
export function ellipseExtrema(e:Entity) {
  const ellipse=ellipseAxes(e),{u,v}=ellipse;
  const ax=Math.atan2(v.x,u.x),ay=Math.atan2(v.y,u.y);
  return [ax,ay,ax+Math.PI,ay+Math.PI].map(a=>ellipsePoint(ellipse,a));
}
/** Vertex grips first. Supplementary grips do not change stored point indices. */
export function entityGrips(e:Entity):Point[] {
  if(e.readOnly) return [];
  const p=e.points.slice();
  switch(e.type) {
    case 'line': case 'polyline': {
      const end=e.closed?e.points.length:e.points.length-1;
      for(let i=0;i<end;i++) p.push(mix(e.points[i],e.points[(i+1)%e.points.length],.5));
      break;
    }
    case 'arc':p.push(arcGeometry(p).center);break;
    case 'circle':
      for(let i=0;i<4;i++)p.push(polar(p[0],e.radius!,i*Math.PI/2));
      break;
    case 'ellipse':p.push(add(p[0],sub(p[0],p[1])),add(p[0],sub(p[0],p[2])));break;
  }
  return p;
}
function textOutline(e:Entity) {
  if(e.bounds) return corners(e.bounds);
  const [a]=e.points, h=e.height??2.5;
  const lines=(e.text??'').replace(/\\P/g,'\n').replace(/\\~/g,' ').split(/\r?\n/);
  const w=h*(e.textWidthFactor??1)*Math.max(1,...lines.map(str=>Array.from(str).reduce((width,c)=>width+(c.charCodeAt(0)>127?1:.62),0)));
  const height=h*(1+1.52*(lines.length-1));
  const x=a.x-(e.textAttachment ? ((e.textAttachment-1)%3)*w/2 : 0);
  const y=a.y+(e.textAttachment ? Math.floor((e.textAttachment-1)/3)*height/2 : h);
  return corners([x,y-height,x+w,y])
    .map(p=>rotate({...a,...p},a,radians(e.rotation??0)));
}
function sample(n:number,point:(t:number)=>Point):Point[] {
  return Array.from({length:n+1},(_,i)=>point(i/n));
}
/** Display polyline. Analytic entities keep their original primitives in the model. */
export function entityPath(e:Entity,segments=64):Point[] {
  const [a,b,c]=e.points;
  const n=Math.max(8,Math.round(segments));
  if(e.type==='circle') return sample(n,t=>polar(a,e.radius!,t*TAU));
  if(e.type==='arc') {
    const arc=arcGeometry(e.points), angle=sweep(arc);
    return sample(Math.max(4,Math.ceil(n*Math.abs(angle)/TAU)),
      t=>polar(arc.center,arc.radius,arc.start+t*angle));
  }
  if(e.type==='ellipse') {
    const ellipse=ellipseAxes(e);
    return sample(n,t=>ellipsePoint(ellipse,t*TAU));
  }
  if(e.type==='spline')
    return sample(Math.max(n,8*(e.points.length-3)),t=>splinePoint(e.points,t));
  if(e.type==='dimension'&&a&&b&&c&&distance(a,b)>EPS) {
    const v=normal(unit(sub(b,a))), h=dot(v,sub(c,a));
    return [a,add(a,v,h),add(b,v,h),b];
  }
  if(e.type==='text' || (e.bounds && ['unknown','insert'].includes(e.type))) {
    const p=e.type==='text'?textOutline(e):corners(e.bounds!);
    return [...p,p[0]];
  }
  if(isClosed(e)&&a) return [...e.points,a];
  return e.points;
}
export function entityBounds(e:Entity):Bounds {
  if(e.bounds) return [...e.bounds];
  const [a]=e.points;
  if(e.type==='circle') {
    const r=e.radius!;
    return [a.x-r,a.y-r,a.x+r,a.y+r];
  }
  if(e.type==='arc') {
    const arc=arcGeometry(e.points);
    const extrema=[0,Math.PI/2,Math.PI,Math.PI*1.5].filter(angle=>onArc(arc,angle))
      .map(angle=>polar(arc.center,arc.radius,angle));
    return boundsOf([...e.points,...extrema]);
  }
  if(e.type==='ellipse') return boundsOf(ellipseExtrema(e));
  if(e.type==='spline') {
    // Compute extrema of each cubic (or lower degree) span in Bernstein form.
    const spans=Math.max(1,e.points.length-3);
    const pts:Point[]=[a,e.points[e.points.length-1]];
    for(let i=0;i<spans;i++) {
      const at=(u:number)=>splinePoint(e.points,(i+u)/spans);
      const p=at(0), q=at(1/3), r=at(2/3), s=at(1);
      pts.push(p);
      for(const axis of ['x','y'] as const) {
        const v1=q[axis]-p[axis],v2=r[axis]-p[axis],v3=s[axis]-p[axis];
        const A=13.5*(3*v1-3*v2+v3),B=-9*(5*v1-4*v2+v3),C=.5*(18*v1-9*v2+2*v3);
        const disc=B*B-4*A*C;
        const roots=Math.abs(A)<EPS ? [-C/B] : disc>=0 ?
          [(-B+Math.sqrt(disc))/(2*A),(-B-Math.sqrt(disc))/(2*A)] : [];
        for(const t of roots) if(t>0&&t<1) pts.push(at(t));
      }
    }
    return boundsOf(pts);
  }
  return boundsOf(entityPath(e));
}
function planarArea3(points:Point[]) {
  let x=0,y=0,n=0;
  const a=points[0];
  for(let i=2;i<points.length;i++) {
    const b=points[i-1],c=points[i],u=sub(b,a),v=sub(c,a),ub=z(b)-z(a),vc=z(c)-z(a);
    x+=u.y*vc-ub*v.y; y+=ub*v.x-u.x*vc; n+=cross(u,v);
  }
  return Math.hypot(x,y,n)/2;
}
// Integrate speed rather than summing display chords. Split a spline at its
// knots so repeated variations of the derivative cannot cancel between spans.
function integral(fn:(t:number)=>number,lo:number,hi:number) {
  function refine(a:number,b:number,x:number,y:number,w:number,s:number,tol:number,depth:number):number {
    const m=(a+b)/2, u=fn((a+m)/2),v=fn((m+b)/2);
    const left=(m-a)*(x+4*u+y)/6, right=(b-m)*(y+4*v+w)/6;
    const error=left+right-s;
    if(!depth||Math.abs(error)<=15*tol) return left+right+error/15;
    return refine(a,m,x,u,y,left,tol/2,depth-1)+refine(m,b,y,v,w,right,tol/2,depth-1);
  }
  const x=fn(lo),y=fn((lo+hi)/2),w=fn(hi),s=(hi-lo)*(x+4*y+w)/6;
  return refine(lo,hi,x,y,w,s,Math.max(1,s)*1e-10,14);
}

type Measurement={
  length:number;area:number;measurable?:boolean;approximate?:boolean;
  radius?:number;diameter?:number;center?:Point;angle?:number;
  majorRadius?:number;minorRadius?:number;lengthXY?:number;deltaZ?:number;
  areaKind?:'vector';perimeter?:number;
};
export function measureEntity(e:Entity):Measurement {
  const unavailable:Measurement={length:0,area:0,measurable:false};
  if(!e.points.length||['text','insert','unknown','point'].includes(e.type)) return unavailable;
  // Bulges, non-uniform knots, tilted curves and complex hatch loops cannot
  // be reconstructed from the read-only preview grips alone.
  if(e.readOnly&&!['line','leader','solid','face','dimension'].includes(e.type))return unavailable;
  const [a,b]=e.points;
  if(e.type==='circle') {
    const r=e.radius!;
    return {length:TAU*r,perimeter:TAU*r,area:Math.PI*r*r,radius:r,diameter:2*r,center:{...a}};
  }
  if(e.type==='arc') {
    const arc=arcGeometry(e.points),angle=sweep(arc);
    return {length:Math.abs(angle)*arc.radius,area:0,angle:angle*180/Math.PI,
      radius:arc.radius,diameter:arc.radius*2,center:arc.center};
  }
  if(e.type==='ellipse') {
    const {u,v}=ellipseAxes(e),majorRadius=Math.hypot(u.x,u.y),minorRadius=Math.hypot(v.x,v.y);
    const length=4*integral(t=>Math.hypot(majorRadius*Math.sin(t),minorRadius*Math.cos(t)),0,Math.PI/2);
    return {length,perimeter:length,area:Math.PI*majorRadius*minorRadius,approximate:true,
      center:{...a},majorRadius,minorRadius};
  }
  if(e.type==='spline') {
    const spans=Math.max(1,e.points.length-3);
    const speed=(t:number)=>{
      const d=splineTangent(e.points,t);
      return Math.hypot(d.x,d.y,z(d));
    };
    let length=0;
    for(let i=0;i<spans;i++) length+=integral(speed,i/spans,(i+1)/spans);
    return {length,area:0,approximate:true};
  }
  if(e.type==='dimension'||e.type==='line') {
    if(!b)return unavailable;
    const lengthXY=distance(a,b),deltaZ=z(b)-z(a);
    return {length:distance3(a,b),area:0,lengthXY,deltaZ,
      angle:lengthXY>EPS?Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI:undefined};
  }
  const pts=entityPath(e);
  let length=0;
  for(let i=1;i<pts.length;i++) length+=distance3(pts[i-1],pts[i]);
  if(!isClosed(e)) return {length,area:0};
  if(e.points.some(p=>Math.abs(z(p)-z(a))>EPS))
    return {length,perimeter:length,area:planarArea3(e.points),areaKind:'vector'};
  return {length,perimeter:length,area:Math.abs(signedArea(e.points))};
}
