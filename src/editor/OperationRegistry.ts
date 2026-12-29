import { geometryCommands } from './geometry';

export type Scope = 'read' | 'view' | 'edit';
export type Params = Record<string, any>;
export type Caller = 'user'|'agent'|'host';
export type Operation = {id:string; scope:Scope; description:string; args:string; target:'app'|'document'; approval?:boolean};
export const OperationRegistry = new Map<string,Operation>();
const add = (id:string,scope:Scope,description:string,args='',target:Operation['target']='document', approval=false)=>{
  OperationRegistry.set(id,{id,scope,description,args,target,...(approval?{approval:true}:{})});
};
const app = (id:string,scope:Scope,description:string,args='',approval=false)=>add(id,scope,description,args,'app',approval);
app('operations.list','read','Discover supported commands and authorization requirements');
app('session.state','read','Read active document, revision, selection, tool, layout and status');
app('workspace.list','read','List available DWG files by reference','source?:workspace|minio|cache, offset?, limit?');
app('document.open','view','Open an authorized file from workspace.list or sample:canteen.dwg','ref');
app('document.new','view','Create a blank metric model');
app('document.choose','view','Request a user-selected local drawing','',true);
app('navigation.home','view','Return to workspace without dropping the current drawing');
app('navigation.resume','view','Return to current drawing');
app('settings.read','read','Read language, memory profile and display options');
app('settings.update','edit','Set application preferences','language?:zh|en, defense?:boolean, saveToWorkspace?:boolean, motion?:boolean, snap?:boolean, ortho?:boolean, polar?:boolean, grid?:boolean');
app('workspace.history','read','List known workspace or object-store locations by opaque reference','source:workspace|minio');
app('workspace.switch','edit','Ask the user to choose a folder or switch to a known workspace','ref?:default|folder reference',true);
app('minio.open','view','Open a previously visited or listed object','ref');
app('minio.history.remove','edit','Remove one recent object or clear the recent list','ref or all:true',true);
app('minio.connection','edit','Test current user-entered configuration or reset it','action:test|reset',true);
app('ui.show','view','Show or close app utilities','target:cache|gpu|about|workspace|local|minio|none');
app('workspace.refresh','view','Rescan workspace or object store','source?:workspace|minio');
app('workspace.configure','edit','Ask user to select workspace or edit connection settings','source:workspace|minio',true);
app('cache.list','read','Read cached drawings and sizes');
app('cache.export','edit','Download a preview package','fingerprint',true);
app('cache.remove','edit','Delete one or all preview caches with approval','fingerprint or all:true',true);
app('system.metrics','read','Read application and graphics information');
app('history.list','read','Read operation records, newest first','operation?,actor?,source?,documentId?,result?,after?,before?,offset?,limit?');
app('ui.capture','read','Capture approved visible region on Electron','target?:canvas|toolbar|review|history|properties, rect?:{x,y,width,height}');
app('job.cancel','view','Stop an active cancellable request','requestId?');
add('document.share','view','Copy accessible route to clipboard','','document',true);
add('document.reload','view','Reload the authorized source and rebuild preview','','document',true);
add('document.save','edit','Save local editable project snapshot without changing DWG');
add('document.saveAs','edit','Save a copy or portable changeset','format:dwg|dxf|project|review|log','document',true);
add('document.restore','edit','Restore a local draft from session.state for this exact source revision','id? (defaults to most recent)','document',true);
add('document.import','edit','Request a user-selected project or issue package','','document',true);
add('document.print','view','Open the system print dialog for this view','','document',true);
add('viewport.fit','view','Fit drawing to current viewport');
add('viewport.setBounds','view','Frame a WCS rectangle','bounds:[xmin,ymin,xmax,ymax], margin?');
add('viewport.navigate','view','Pan or zoom relative to current view','dx?,dy? (model units), factor?');
add('viewport.orientation','view','Set top/orthographic/isometric CAD view','mode?:2d|3d, preset?:top|bottom|left|right|front|back|iso-ne|iso-nw|iso-se|iso-sw, projection?:orthographic|perspective, roll?');
add('layout.set','view','Switch to an available layout','name');
add('panel.set','view','Open a workspace or change review layout','panel?:review|layers|properties|history|commands|batch|none, variant?:A|B|C, width?, reviewFilter? (pending, rejected, confirmed or empty string)');
add('tool.set','view','Choose a tool or start point input','tool (drawing tools, move and copy require edit), props?, points?');
add('tool.point','view','Add a precise world point to current draft','point:{x,y,z?} or relative expression');
add('tool.cancel','view','Discard incomplete gesture');
add('tool.finish','edit','Commit draft geometry or a two-point move/copy');
add('selection.set','view','Replace, add or toggle entity selection','ids? or bounds?, mode?:replace|add|toggle, crossing?');
add('entity.query','read','Page through current geometry including edits','ids?,layer?,type?,text?,bounds?,offset?,limit?');
add('entity.measure','read','Measure lengths and areas of selected geometry','ids?');
add('layer.list','read','Read layers, current layer and available blocks');
add('layer.set','edit','Create, update or activate a layer','name, active?, visible?, locked?, frozen?, color?, lineType?, lineWeight?');
add('draw.create','edit','Create one entity in model coordinates','type:point|line|polyline|rectangle|circle|arc|ellipse|spline|hatch|text|leader|dimension|insert|solid|face,points:[{x,y,z?}],layer?,closed?,radius?,color?,text?,height?,block?,attributes?,rotation?,scale?,pattern?');
for(const [name,usage] of Object.entries(geometryCommands))add('edit.'+name,'edit','Modify selected geometry: '+name,'ids? (defaults to selection), '+usage);
add('transaction.apply','edit','Atomic drawing and layer operations, one undo','steps:[{operation,args}], preview?:boolean');
add('history.undo','edit','Revert the latest editing transaction');
add('history.redo','edit','Reapply a reverted transaction');
add('history.focus','view','Locate a past operation without repeating it','id');
add('review.list','read','List issues for the current source revision','id?,status?,layout?,offset?,limit?');
add('review.create','edit','Anchor a new question to model coordinates','title,note?,bounds');
add('review.focus','view','Return to a verified issue on the same revision','id');
add('review.update','edit','Review, return or resubmit with a comment','id,status:pending|confirmed|rejected,comment?','document',true);
export const scopeOrder:Record<Scope,number> = {read:0,view:1,edit:2};
export class OperationError extends Error {
  constructor(public code:string,message=code){super(message)}
}
export function check(value:unknown,code:string,message?:string): asserts value{
  if(!value)throw new OperationError(code,message);
}
export function listPage<T>(list:T[],options:Params){
  const offset=Math.max(0, Math.trunc(options.offset||0));
  const limit=Math.max(1,Math.min(500,Math.trunc(options.limit||100)));
  return {items:list.slice(offset,offset+limit),total:list.length,offset,limit};
}
