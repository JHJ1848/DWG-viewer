/** JSON contract for WCS geometry, UI, transactions, MCP, and copy export. */
export type Point = {x:number;y:number;z?:number};
export type Bounds = [number, number, number, number];
export type EntityType = 'line'|'polyline'|'circle'|'arc'|'ellipse'|'spline'|'hatch'|'text'|'dimension'|'leader'|'insert'|'point'|'solid'|'face'|'unknown';
export interface Entity {
  id:string; type:EntityType; points:Point[]; layer:string;
  handle?:string; closed?:boolean; radius?:number; rotation?:number;
  text?:string; height?:number; color?:string; lineType?:string; lineWeight?:number;
  block?:string; attributes?:Record<string,string>; scale?:number; pattern?:string;
  textWidthFactor?:number; textAttachment?:number;
  layout?:string; sourceType?:string; bounds?:Bounds; readOnly?:boolean;
}
export interface Layer {
  name:string; color:string; visible:boolean; locked:boolean; frozen:boolean;
  lineType?:string; lineWeight?:number;
}
export interface EditDelta {upserts:Entity[]; removed:string[]; layers?:Layer[]}

export type ReviewIssue = {
  id:string; fileRef:string; revision:string; layout:string; units:string; bounds:Bounds;
  title:string; note:string; author:string; status:'pending'|'rejected'|'confirmed';
  log:{actor:string;at:string;action:string;comment?:string}[];
};
