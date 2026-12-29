import type { Entity, EntityType, Point } from '../model';
import { EPS, add, arcGeometry, checkSimple, cross, distance, distance3, dot, normal, numberArg,
  planar, pointArg, positive, sub, unit } from './math';

export const isPolygon=(type:EntityType)=>type==='face'||type==='solid'||type==='hatch';
export const isClosed=(e:Entity)=>isPolygon(e.type)||e.closed || e.type==='circle'||e.type==='ellipse';
export const newId=()=>crypto.randomUUID();

function count(points:Point[],min:number,max=Infinity) {
  if (points.length<min || points.length>max)
    throw new Error(min===max ? '需要 '+min+' 个坐标点' :
      Number.isFinite(max)?'需要 '+min+' 到 '+max+' 个坐标点':'至少需要 '+min+' 个坐标点');
}
export function signedArea(points:Point[]) {
  let twice=0;
  for(let k=2;k<points.length;k++)
    twice+=cross(sub(points[k-1],points[0]),sub(points[k],points[0]));
  return twice/2;
}
function assertText(value:unknown,label:string) {
  if(typeof value!=='string' || !value.trim()) throw new Error('缺少'+label);
}
function validateStyle(e:Entity) {
  assertText(e.layer,'图层名称');
  if(e.color!==undefined && !/^#[a-f\d]{6}$/i.test(e.color)) throw new Error('颜色格式应为 #RRGGBB');
  if(e.lineType!==undefined) assertText(e.lineType,'线型');
  if(e.lineWeight!==undefined && numberArg(e.lineWeight,'线宽') < 0) throw new Error('线宽不能为负值');
  if(e.rotation!==undefined) numberArg(e.rotation,'旋转角度');
  if(e.height!==undefined) positive(e.height,'字高');
  if(e.scale!==undefined) positive(e.scale,'比例');
  if(e.text!==undefined && typeof e.text!=='string') throw new Error('文字内容必须是字符串');
  if(e.attributes!==undefined && (!e.attributes || typeof e.attributes!=='object' ||
    Array.isArray(e.attributes) || Object.values(e.attributes).some(v=>typeof v!=='string')))
    throw new Error('图块属性须为名称及文本值');
}
// Validate both user input and modified geometry. Object identities and source
// handles are assigned by the caller, never inferred from displayed coordinates.
export function canonical(e:Entity):Entity {
  const p=e.points.map(v=>pointArg(v));
  const result={...e,points:p};
  validateStyle(result);
  const [a,b,c]=p;
  switch(result.type) {
    case 'point':
      count(p,1,1);
      break;
    case 'line':
      count(p,2,2);
      positive(distance3(a,b),'线段长度');
      break;
    case 'hatch':
    case 'polyline':
    case 'solid':
    case 'face': {
      if(isPolygon(e.type)) result.closed=true;
      if(p.length>2 && (e.closed||!e.handle) && distance3(a,p[p.length-1])<=EPS) {
        p.pop();
        result.closed=true;
      }
      count(p,result.closed?3:2, e.type==='face'||e.type==='solid' ? 4 : Infinity);
      for(let i=1;i<p.length;i++)
        if(distance3(p[i-1],p[i])<=EPS) throw new Error('相邻顶点不能重合');
      if(e.type==='hatch'||e.type==='solid') {
        planar(p);
        checkSimple(p,true);
        positive(Math.abs(signedArea(p)),'区域面积');
      }
      if(e.type==='hatch') {
        result.pattern=(e.pattern||'SOLID').toUpperCase();
        if (!['SOLID','ANSI31'].includes(result.pattern))
          throw new Error('填充图案支持 SOLID 和 ANSI31');
      }
      if(e.type==='face') {
        const u=sub(b,a),v=sub(c,a),dz1=(b.z??0)-(a.z??0),dz2=(c.z??0)-(a.z??0);
        positive(Math.hypot(cross(u,v),u.x*dz2-v.x*dz1,u.y*dz2-v.y*dz1),'三维面面积');
      }
      break;
    }
    case 'spline':
      count(p,2);
      if(!p.some(v=>distance3(v,a)>EPS)) throw new Error('样条控制点不能全部重合');
      if(e.closed) throw new Error('当前样条仅支持开曲线');
      break;
    case 'circle':
      count(p,1,2);
      planar(p);
      result.radius=positive(b ? distance(a,b) : e.radius,'圆半径');
      p.length=1;
      break;
    case 'arc':
      count(p,3,3);
      arcGeometry(p);
      break;
    case 'ellipse': {
      count(p,3,3);
      planar(p);
      const n=normal(unit(sub(b,a))), h=dot(sub(c,a),n);
      positive(Math.abs(h),'椭圆次轴半径');
      const projected=add(a,n,h);
      // DWG and DXF both expect the major axis first.
      if(Math.abs(h)>distance(a,b)) {p[1]=projected; p[2]=b}
      else p[2]=projected;
      break;
    }
    case 'dimension':
      count(p,3,3); planar(p);
      positive(distance(a,b),'标注长度');
      break;
    case 'leader':
      count(p,2);
      positive(distance3(a,b),'引线长度');
      break;
    case 'text':
      count(p,1,1); assertText(e.text,'文字');
      if(e.text!.includes('\0')) throw new Error('文字不能包含空字符');
      result.height=e.height??2.5;
      break;
    case 'insert':
      count(p,1,1); assertText(e.block,'图块名称');
      break;
    default: throw new Error('暂不支持编辑该图元类型');
  }
  return result;
}

/** A rectangle is persisted as an ordinary, editable closed polyline. */
export function makeEntity(type:EntityType|'rectangle',points:Point[],props:Partial<Entity>={}):Entity {
  if(!Array.isArray(points)) throw new Error('请提供坐标列表');
  let p=points.map(v=>pointArg(v));
  if(type==='rectangle') {
    planar(p);
    if(p.length===2) {
      const [a,b]=p;
      p=[a,{...a,x:b.x},b,{...b,x:a.x}];
    }
    count(p,4,4);
    for(let i=0;i<4;i++) {
      const u=unit(sub(p[(i+1)%4],p[i])),v=unit(sub(p[(i+3)%4],p[i]));
      if(Math.abs(dot(u,v))>1e-7) throw new Error('矩形的四个顶点应按边界顺序排列，邻边垂直');
    }
  }
  const e:Entity={id:newId(),type:type==='rectangle'?'polyline':type,points:p,layer:props.layer??'0'};
  for (const key of ['layout','color','lineType','lineWeight'] as const)
    if(props[key]!==undefined) Object.assign(e,{[key]:props[key]});
  if(type==='rectangle') e.closed=true;
  if(type==='polyline'||type==='spline') {
    if(props.closed!==undefined&&typeof props.closed!=='boolean') throw new Error('闭合标记必须是布尔值');
    e.closed=!!props.closed;
  }
  if(type==='circle' && p.length===1) e.radius=props.radius;
  if(type==='hatch') e.pattern=props.pattern;
  if(type==='insert') {
    e.block=props.block; e.scale=props.scale??1;
    if(props.attributes!==undefined) {
      if(!props.attributes||typeof props.attributes!=='object'||Array.isArray(props.attributes))
        throw new Error('图块属性须为名称及文本值');
      e.attributes={...props.attributes};
    }
  }
  if(type==='text'||type==='leader'||type==='dimension') {
    if(props.text!==undefined) e.text=props.text;
    if(props.height!==undefined) e.height=props.height;
  }
  if(type==='insert'||type==='text') e.rotation=props.rotation??0;
  return canonical(e);
}
