import {drawCount, isTransform, tr, type ApplicationService} from './ApplicationService';
import type {Point} from './model';
import {selectedBounds} from './EditModel';

export const shortcuts:Record<string,string>={
  line:'L',rectangle:'R',circle:'C',polyline:'P',text:'T',move:'M',copy:'Shift+C',delete:'Del',
  select:'S',pan:'H',measure:'D',review:'I',zoom:'Z',properties:'Ctrl+1',
};
export const pointLimit=(name:string)=>isTransform(name)?2:drawCount[name];
export function canFinish(s:ApplicationService){
  const min=pointLimit(s.tool)??({hatch:3,polyline:2,leader:2,spline:2} as Record<string,number>)[s.tool];
  return !!min&&s.points.length>=min;
}
export const awaitingSelection=(s:ApplicationService)=>isTransform(s.tool)&&!s.model.selection.length;

/** Shared between the pointer, the command field and keyboard feedback. */
export function toolHint(s:ApplicationService){
  const i=s.points.length;
  if(s.pendingEdit)return s.model.selection.length?tr('Shift 加减选 · 点击上方操作','Shift toggles · Use the action above'):tr('点选或框选对象','Select objects');
  if(awaitingSelection(s))return tr('点选或框选对象','Select objects');
  if(isTransform(s.tool))return i?tr('指定目标点','Pick the destination'):tr('指定基点','Pick the base point');
  switch(s.tool){
    case 'pan': return tr('单击选择 · 拖动平移 · 滚轮缩放','Click to select · Drag to pan · Scroll to zoom');
    case 'select': return tr('单击或框选 · Shift 加减选','Click or drag · Shift to toggle');
    case 'zoom': return tr('拖框放大','Drag to zoom in');
    case 'review': return tr('拖框标记问题','Drag over the issue');
    case 'line': case 'measure': return i?tr('指定终点','Pick the end point'):tr('指定起点','Pick the start point');
    case 'rectangle': return i?tr('指定对角点','Pick the opposite corner'):tr('指定第一个角点','Pick the first corner');
    case 'circle': return i?tr('指定半径','Set the radius'):tr('指定圆心','Pick the center');
    case 'ellipse': return !i?tr('指定中心','Pick the center'):i===1?tr('指定长轴端点','Pick the first axis'):tr('指定短轴端点','Pick the second axis');
    case 'arc': return !i?tr('指定起点','Pick the start'):i===1?tr('指定经过点','Pick a point on the arc'):tr('指定终点','Pick the end');
    case 'dimension':return !i?tr('指定第一端点','Pick the first end'):i===1?tr('指定第二端点','Pick the second end'):tr('放置标注','Place the dimension');
    case 'text':case 'insert':return tr('指定插入点','Pick an insertion point');
    case 'point':return tr('指定位置','Pick a location');
    default:return !i?tr('指定起点','Pick the first point'):canFinish(s)?tr('下一点 · 回车完成','Next point · Enter to finish'):tr('指定下一点','Pick the next point');
  }
}

export function liveDimension(s:ApplicationService,p:Point,prev=s.points.at(-1)){
  if(!prev)return '';
  const x=p.x-prev.x,y=p.y-prev.y;
  const fmt=(n:number)=>Number(n.toFixed(3)).toString();
  const length=fmt(Math.hypot(x,y))+' '+s.units;
  if(s.tool==='rectangle')return fmt(Math.abs(x))+' × '+fmt(Math.abs(y))+' '+s.units;
  if(s.tool==='circle')return 'R '+length;
  return length+'  ·  '+Number((Math.atan2(y,x)*180/Math.PI).toFixed(1))+'°';
}
export function snapLabel(mode:string){
  const zh:Record<string,string>={ortho:'正交',polar:'极轴',endpoint:'端点',midpoint:'中点',intersection:'交点',center:'圆心',quadrant:'象限点'};
  return tr(zh[mode]||mode,mode);
}
export function zoomSelection(s:ApplicationService){
  const bounds=selectedBounds(s.model.selection.flatMap(id=>s.model.get(id)??[]));
  if(bounds)s.run('viewport.setBounds',{bounds,margin:1.55});
}
export function rewindPoint(s:ApplicationService){
  s.run('tool.set',{tool:s.tool,props:s.toolProps,points:s.points.slice(0,-1)});
}
export function undoInput(s:ApplicationService){
  if(s.points.length)rewindPoint(s);
  else if(s.model.undo.length&&s.editable&&s.onModel)s.run('history.undo');
}
