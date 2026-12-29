import type { Entity, Point, EditDelta } from '../model';
import { canonical, makeEntity, newId } from './entities';
import { EPS, add, boundsOf, corners, distance, dot, numberArg, pointArg, positive, radians, rotate, sub, unit, z } from './math';
import { entityBounds, entityGrips } from './paths';
import { modify } from './modify';

type Args=Record<string,any>;
const number=(value:unknown)=>numberArg(value,'参数');
const unchanged=(e:Entity)=>({...e,points:e.points.map(p=>({...p}))});
function centerOf(entities:Entity[]) {
  const [l,b,r,t]=boundsOf(entities.flatMap(e=>corners(entityBounds(e))));
  let minZ=Infinity,maxZ=-Infinity;
  for(const e of entities) for(const p of e.points) {
    minZ=Math.min(minZ,z(p)); maxZ=Math.max(maxZ,z(p));
  }
  return {x:(l+r)/2,y:(b+t)/2,z:(minZ+maxZ)/2};
}
function checkedCount(value:unknown,label:string) {
  const n=positive(value,label);
  if(!Number.isSafeInteger(n)) throw new Error(label+'必须为整数');
  return n;
}
function transform(e:Entity,fn:(p:Point)=>Point,props:Partial<Entity>={},copy=false):Entity {
  const item:Entity={...e,...props,points:e.points.map(fn)};
  if(copy) {
    item.id=newId();
    delete item.handle; delete item.sourceType; delete item.readOnly;
  }
  if(e.type==='insert'&&e.bounds) item.bounds=boundsOf(corners(e.bounds).map(fn));
  else delete item.bounds;
  return canonical(item);
}
function translated(e:Entity,dx:number,dy:number,dz:number,copy:boolean) {
  return transform(e,p=>{
    const q={...p,x:p.x+dx,y:p.y+dy};
    if(dz) q.z=z(p)+dz;
    return q;
  },{},copy);
}
function axisVector(axis:string|Point) {
  if(axis==='x') return {x:1,y:0,z:0};
  if(axis==='y') return {x:0,y:1,z:0};
  if(axis==='z') return {x:0,y:0,z:1};
  if(typeof axis==='string') throw new Error('旋转轴应为 x、y、z 或方向向量');
  const p=pointArg(axis,'旋转轴'),len=positive(Math.hypot(p.x,p.y,z(p)),'旋转轴长度');
  return {x:p.x/len,y:p.y/len,z:z(p)/len};
}
function rotated(e:Entity,base:Point,angle:number,axis:string|Point='z',copy=false) {
  const n=axisVector(axis);
  if(!n.x&&!n.y) {
    const props:Partial<Entity>={};
    if(e.type==='text'||e.type==='insert') props.rotation=(e.rotation??0)+angle*n.z;
    return transform(e,p=>rotate(p,base,radians(angle*n.z)),props,copy);
  }
  if(!['line','polyline','point','face','spline'].includes(e.type))
    throw new Error('绕空间轴旋转仅适用于点、线、多段线、样条和三维面');
  // Rodrigues' rotation formula in local WCS coordinates.
  const cos=Math.cos(radians(angle)),sin=Math.sin(radians(angle));
  return transform(e,p=>{
    const x=p.x-base.x,y=p.y-base.y,h=z(p)-z(base), k=(n.x*x+n.y*y+n.z*h)*(1-cos);
    return {
      x:base.x+x*cos+(n.y*h-n.z*y)*sin+n.x*k,
      y:base.y+y*cos+(n.z*x-n.x*h)*sin+n.y*k,
      z:z(base)+h*cos+(n.x*y-n.y*x)*sin+n.z*k
    };
  },{},copy);
}
function scaled(e:Entity,base:Point,factor:number) {
  const extra:Partial<Entity>={};
  if(e.type==='circle') extra.radius=e.radius!*factor;
  if(e.type==='insert') extra.scale=(e.scale??1)*factor;
  if(e.height!==undefined) extra.height=e.height*factor;
  return transform(e,p=>{
    const q=add(p,sub(p,base),factor-1);
    if(p.z!==undefined||z(base)!==0) q.z=z(base)+(z(p)-z(base))*factor;
    return q;
  },extra);
}
function mirrored(e:Entity,a:Point,b:Point,copy:boolean) {
  if(e.type==='insert') throw new Error('镜像块需要独立轴向比例，当前不支持');
  const dir=unit(sub(b,a)),extra:Partial<Entity>={};
  if(e.type==='text') extra.rotation=2*Math.atan2(dir.y,dir.x)*180/Math.PI-(e.rotation??0);
  return transform(e,p=>{
    const foot=add(a,dir,dot(sub(p,a),dir));
    return add(p,sub(foot,p),2);
  },extra,copy);
}
function array(entities:Entity[],args:Args,polar:boolean):Entity[] {
  const copies:Entity[]=[];
  const rows=polar?1:checkedCount(args.rows,'行数'), cols=checkedCount(polar?args.count:args.cols,'列数');
  const levels=polar?1:checkedCount(args.levels??1,'层数');
  const count=rows*cols*levels;
  if(count<2) throw new Error('阵列至少需要两个位置');
  // Bound expansion of one atomic operation before allocating copies.
  if(entities.length*(count-1)>10000 || entities.reduce((n,e)=>n+e.points.length,0)*(count-1)>250000)
    throw new Error('阵列过大，请分批操作');
  if(polar) {
    const center=pointArg(args.center,'阵列中心'),angle=number(args.angle??360);
    if(Math.abs(angle)<=EPS||Math.abs(angle)>360) throw new Error('阵列角度须在正负 360° 内且不能为零');
    const step=angle/(Math.abs(angle)===360?cols:cols-1);
    for(let i=1;i<cols;i++) for(const e of entities) {
      if(args.rotate!==false) copies.push(rotated(e,center,step*i,'z',true));
      else {
        const base=centerOf([e]),target=rotate(base,center,radians(step*i));
        copies.push(translated(e,target.x-base.x,target.y-base.y,0,true));
      }
    }
  } else {
    const dx=number(args.dx??0),dy=number(args.dy??0),dz=number(args.dz??0);
    if((cols>1&&!dx)||(rows>1&&!dy)||(levels>1&&!dz)) throw new Error('阵列展开方向的间距不能为零');
    for(let k=0;k<levels;k++) for(let i=0;i<rows;i++) for(let j=0;j<cols;j++) {
      if(!i&&!j&&!k) continue;
      for(const e of entities) copies.push(translated(e,j*dx,i*dy,k*dz,true));
    }
  }
  return copies;
}
function grip(e:Entity,index:number,point:Point) {
  const points=e.points.slice();
  const old=entityGrips(e)[index];
  if(!Number.isInteger(index)||!old) throw new Error('夹点序号无效');
  const next=pointArg(point,'夹点坐标');
  if(next.z===undefined&&old.z!==undefined) next.z=old.z;
  if(e.type==='insert'||(e.type==='ellipse'&&index===0)||(e.type==='arc'&&index===3))
    return translated(e,next.x-old.x,next.y-old.y,z(next)-z(old),false);
  if((e.type==='line'||e.type==='polyline')&&index>=points.length) {
    const i=index-points.length, j=(i+1)%points.length;
    const dx=next.x-old.x,dy=next.y-old.y,dz=z(next)-z(old);
    return transform(e,p=>{
      if(p!==points[i]&&p!==points[j])return p;
      const q=add(p,{x:dx,y:dy});
      if(dz) q.z=z(p)+dz;
      return q;
    });
  }
  if(e.type==='circle'&&index>0) points[1]=next;
  else if(e.type==='ellipse') {
    const axis=index>2?index-2:index;
    const target=index>2?add(points[0],sub(points[0],next)):next;
    if(axis===1) {
      const h=distance(points[0],points[2]), dir=unit(sub(target,points[0]));
      points[2]=add(points[0],{x:-dir.y,y:dir.x},h);
    }
    points[axis]=target;
  } else points[index]=next;
  const updated={...e,points};
  delete updated.bounds;
  return canonical(updated);
}

const allowed:Record<string,Entity['type'][]> = {
  layer:[],color:[],lineType:[],lineWeight:[],
  text:['leader','dimension','text'],height:['leader','dimension','text'],
  radius:['circle'],rotation:['text','insert'],scale:['insert'],pattern:['hatch'],attributes:['insert'],
};
function properties(e:Entity,args:Args) {
  const result=unchanged(e);
  let changed=false;
  for(const [key,value] of Object.entries(args)) {
    if(!Object.hasOwn(allowed,key)) continue;
    const types=allowed[key];
    if(types.length&&!types.includes(e.type)) throw new Error('图元不支持此属性 '+key);
    if(value===undefined||value===null) throw new Error('缺少属性值 '+key);
    if(key==='attributes') {
      if(typeof value!=='object'||Array.isArray(value)) throw new Error('图块属性须为对象');
      result.attributes={...e.attributes,...value};
    } else Object.assign(result,{[key]:value});
    changed=true;
  }
  if(!changed) throw new Error('未指定可修改的属性');
  if(e.type==='insert'&&e.bounds) {
    const origin=e.points[0], factor=(result.scale??1)/(e.scale??1), angle=radians((result.rotation??0)-(e.rotation??0));
    result.bounds=boundsOf(corners(e.bounds).map(p=>rotate(add(origin,sub(p,origin),factor),origin,angle)));
  } else delete result.bounds;
  return canonical(result);
}

/**
 * Pure operation on an ordered selection. No database writes, no in-place
 * mutations. Replacement entities retain source handles, copies never do.
 */
export function editGeometry(command:string,entities:Entity[],args:Args={}):EditDelta {
  if(!entities.length) throw new Error('请选择要编辑的图元');
  if(new Set(entities.map(e=>e.id)).size!==entities.length) throw new Error('选择包含重复图元');
  for(const [i,e] of entities.entries()) {
    const boundary=i===1&&(command==='trim'||command==='extend');
    if((e.readOnly&&!boundary)||e.type==='unknown') throw new Error('选择中包含只读图元');
  }
  const result=(upserts:Entity[],remove=false)=>({upserts,removed:remove?entities.map(e=>e.id):[]});
  const base=()=>{
    if(args.base===undefined)return centerOf(entities);
    const p=pointArg(args.base,'基点');
    // A two-coordinate base belongs to the editing plane, not world Z=0.
    if(p.z===undefined)p.z=centerOf(entities).z;
    return p;
  };
  switch(command) {
    case 'delete':return result([],true);
    case 'move':
    case 'copy':{
      const dx=number(args.dx??0),dy=number(args.dy??0),dz=number(args.dz??0);
      if(!dx&&!dy&&!dz) throw new Error('位移不能为零');
      return result(entities.map(e=>translated(e,dx,dy,dz,command==='copy')));
    }
    case 'rotate':{
      const origin=base();
      return result(entities.map(e=>rotated(e,origin,number(args.angle),args.axis)));
    }
    case 'scale':{
      const origin=base();
      return result(entities.map(e=>scaled(e,origin,positive(args.factor,'比例'))));
    }
    case 'mirror':return result(entities.map(e=>mirrored(e,pointArg(args.a),pointArg(args.b),args.copy===true)));
    case 'array':
    case 'polarArray':return result(array(entities,args,command==='polarArray'));
    case 'grip':{
      if(entities.length!==1) throw new Error('夹点操作仅能选择单个图元');
      return result([grip(entities[0],number(args.index),args.point)]);
    }
    case 'properties':return result(entities.map(e=>properties(e,args)));
    case 'reverse':return result(entities.map(e=>{
      if(!['polyline','line','arc','spline'].includes(e.type)) throw new Error('该图元不能反转');
      return canonical({...e,points:[...e.points].reverse()});
    }));
    case 'close':return result(entities.map(e=>{
      if(e.type!=='polyline'||e.closed) throw new Error('请选择开放多段线');
      return canonical({...e,closed:true});
    }));
    case 'explode':return result(entities.flatMap(e=>{
      if(e.type!=='polyline') throw new Error('当前仅支持分解多段线');
      const p=e.closed?[...e.points,e.points[0]]:e.points;
      return p.slice(1).map((q,i)=>makeEntity('line',[p[i],q],e));
    }),true);
    default:return modify(command,entities,args);
  }
}
