import {tr, type LogEntry} from './ApplicationService';
import {label} from './ToolPalette';

const names:Record<string,[string,string]>={
  'document.loaded':['已载入图纸','Drawing loaded'],'document.open':['打开图纸','Open drawing'],
  'document.new':['新建图纸','New drawing'],'document.choose':['选择本地图纸','Choose drawing'],
  'document.save':['保存草稿','Save draft'],'document.saveAs':['另存副本','Save a copy'],
  'document.restore':['恢复草稿','Restore draft'],'document.import':['导入记录','Import records'],
  'document.print':['打印视图','Print view'],'document.share':['复制图纸链接','Copy drawing link'],
  'document.reload':['重新解析','Reload drawing'],'review.focus':['定位问题','Locate issue'],
  'review.create':['提报问题','Report issue'],'review.update':['复核结论','Review decision'],
  'review.import':['接收复核记录','Receive issues'],'review.list':['读取问题','Read issues'],
  'ui.show':['切换工具面板','Toggle utility'],'ui.capture':['截取视图','Capture view'],
  'workspace.list':['读取图纸目录','Read workspace'],'workspace.refresh':['刷新目录','Refresh workspace'],
  'workspace.switch':['切换工作区','Switch workspace'],'workspace.history':['读取最近目录','Recent folders'],
  'workspace.configure':['打开连接设置','Open connection settings'],'minio.connection':['管理对象存储连接','Manage storage connection'],
  'minio.open':['打开对象','Open object'],'minio.history.remove':['清理最近访问','Clear recent objects'],
  'navigation.home':['返回工作区','Return home'],'navigation.resume':['继续查看','Resume drawing'],
  'settings.update':['更改设置','Change settings'],'settings.read':['读取设置','Read settings'],
  'cache.list':['读取缓存','Read cache'],'cache.export':['导出缓存','Export cache'],'cache.remove':['删除缓存','Remove cache'],
  'system.metrics':['读取资源使用情况','Read resource usage'],'job.cancel':['取消任务','Cancel job'],
  'tool.set':['切换工具','Change tool'],'tool.point':['指定点','Specify point'],'tool.finish':['完成命令','Finish command'],
  'tool.cancel':['退出工具','Exit tool'],'selection.set':['选择图元','Select geometry'],'layout.set':['切换布局','Switch layout'],
  'entity.query':['查找图元','Find geometry'],'entity.measure':['测量图元','Measure geometry'],
  'layer.list':['读取图层','Read layers'],'layer.set':['调整图层','Change layer'],'panel.set':['切换面板','Change panel'],
  'history.focus':['定位操作','Locate action'],'history.undo':['撤销','Undo'],'history.redo':['重做','Redo'],
  'transaction.apply':['批量编辑','Batch edit'],'viewport.orientation':['切换视角','Change view'],
  'viewport.navigate':['平移与缩放','Pan and zoom'],'viewport.fit':['显示全图','Fit drawing'],
  'viewport.setBounds':['定位区域','Frame region'],'draw.create':['绘制','Draw'],
};
export function actionName(entry:Pick<LogEntry,'operation'|'parameters'>){
  const {operation,parameters:p}=entry;
  if(operation.startsWith('edit.'))return label(operation.slice(5));
  const title=names[operation];
  if(!title)return operation;
  let detail='';
  if(operation==='panel.set')detail=p?.variant||({review:tr('图纸复核','Review'),commands:tr('命令','Commands'),layers:tr('图层','Layers'),
    properties:tr('属性','Properties'),batch:tr('批量编辑','Batch edit'),history:tr('操作日志','Activity'),none:tr('收起','Close')} as Record<string,string>)[p?.panel];
  if(operation==='review.update')detail=p?.status==='confirmed'?tr('通过','Approved'):p?.status==='pending'?tr('重新提交','Resubmitted'):p?.status==='rejected'?tr('退回','Returned'):'';
  if(operation==='document.saveAs')detail=p?.format?.toUpperCase();
  if(operation==='draw.create'||operation==='tool.finish'||operation==='tool.set')detail=p?.type||p?.tool?label(p.type||p.tool):'';
  return [tr(...title),detail].filter(Boolean).join(' · ');
}
export const resultName=(value:string)=>({ok:tr('完成','Done'),failed:tr('失败','Failed'),cancelled:tr('已取消','Cancelled'),preview:tr('预览','Preview')} as Record<string,string>)[value]||value;
