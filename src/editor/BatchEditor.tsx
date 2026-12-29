import {useEffect,useState} from 'react';
import {Crosshair, Eye, Play, X} from 'lucide-react';
import {reason,tr} from './ApplicationService';
import {parseInstruction} from './ToolPalette';
import type {UI} from './Studio';
import type {Bounds} from './model';
import {check,type Params} from './OperationRegistry';

type Step={operation:string;args:Params};
type Proposal={steps:Step[]; count:number;revision:number;bounds?:Bounds;documentId:string|null};
const example='layer Outline\nrectangle 50,50 200,140\ncopy 160 0\nmove 0 25';
export function BatchEditor({service:s}:UI){
  const [text,write]=useState(s.batch);
  const [result,show]=useState<Proposal>();
  const [error,warn]=useState('');
  useEffect(()=>()=>s.clearPreview(),[s]);
  const clear=()=>{s.clearPreview();show(undefined);warn('')};
  const change=(v:string)=>{clear();write(v);s.batch=v};
  const valid=result&&result.revision===s.revision&&result.documentId===s.documentId;
  const preview=async()=>{
    clear();
    try{
      const steps=text.trim().startsWith('[')?JSON.parse(text):text.split(/\r?\n/).map(t=>t.trim()).filter(Boolean).map((line,index)=>{
        try{return parseInstruction(line)}catch(e){throw Error(tr('第 '+(index+1)+' 行','Line '+(index+1))+' · '+reason(e))}
      });
      check(Array.isArray(steps)&&steps.length>0&&steps.length<=256,'INVALID_STEPS');
      const id=s.documentId,revision=s.revision;
      const draft=await s.execute('transaction.apply',{steps,preview:true});
      show({steps,count:draft.ids.length,bounds:draft.bounds,revision,documentId:id});
    }catch(e){warn(e instanceof SyntaxError?tr('请检查命令数组的格式','Check the command array format'):reason(e))}
  };
  const apply=async()=>{
    if(!valid)return;
    try{
      await s.execute('transaction.apply',{steps:result.steps});
      clear();s.message(tr('已应用，撤销可还原整组修改','Applied. Undo restores the whole batch.'));
    }catch(e){warn(reason(e))}
  };
  return <div className="cd-inset cd-batch">
    <div className="cd-meta"><span>{tr('一行一条命令','One command per line')}</span>
      <button onClick={()=>change(example)}>{tr('填入示例','Use example')}</button></div>
    <textarea aria-label={tr('批量命令','Batch commands')} spellCheck={false} value={text} maxLength={260000}
      placeholder={example} onChange={e=>change(e.target.value)}/>
    <div className="cd-buttons">
      <button data-batch="preview" onClick={preview} disabled={!text.trim()}><Eye/>{tr('预览','Preview')}</button>
      <button className="cd-action" data-batch="apply" onClick={apply} disabled={!valid}><Play/>{tr('应用','Apply')}</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {result&&(valid?<div className="cd-meta"><code>{result.steps.length} {tr('步','steps')}</code><code>{result.count} {tr('个对象','objects')}</code>
      {result.bounds&&<button onClick={()=>s.run('viewport.setBounds',{bounds:result.bounds})} title={tr('定位预览','Find preview')}><Crosshair/></button>}
      <button onClick={clear} title={tr('取消预览','Clear preview')}><X/></button></div>:
      <p>{tr('图纸或选区已变更，请重新预览。','Drawing or selection changed. Preview again.')}</p>)}
    <small>{tr('每一步使用上一步的选区。全部成功后一起生效，可一次撤销。','Each step uses the previous selection. All changes are applied and undone together.')}</small>
  </div>;
}
