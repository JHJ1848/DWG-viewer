import {useLayoutEffect,useRef,useSyncExternalStore} from 'react';
import {FileCheck2, ShieldQuestion, X} from 'lucide-react';
import {tr,type ApplicationService} from './ApplicationService';
import type {Params} from './OperationRegistry';

export function CopyReport({report}:{report:Params}){
  const metrics=[
    ['version',tr('格式','Format')],['modelCount',tr('图元','Entities')],['layerCount',tr('图层','Layers')],
    ['blockCount',tr('图块','Blocks')],['layoutCount',tr('布局','Layouts')],['xDataEntities',tr('扩展数据','XData')],
    ['binaryBodies',tr('实体数据','ACIS bodies')],['externalReferences',tr('外部参照','References')],
  ];
  const rows=metrics.filter(([key])=>report.source?.[key]!=null||report.output?.[key]!=null);
  const notes=[...(report.differences||[]),...(report.warnings||[])];
  return <div className="cd-checks">
    {rows.length>0&&<table><thead><tr><th>{report.format?.toUpperCase()}</th>
      <th>{tr('原图','Original')}</th><th>{tr('预计','Expected')}</th><th>{tr('重开','Reopened')}</th>
    </tr></thead><tbody>{rows.map(([key,name])=><tr key={key} className={report.expected?.[key]!==report.output?.[key]?'is-different':''}>
      <td>{name}</td>{['source','expected','output'].map(group=><td key={group}>{report[group]?.[key]?.toLocaleString()??'—'}</td>)}
    </tr>)}</tbody></table>}
    {notes.length>0&&<details open><summary>{tr('需要复核','Review before use')} · {notes.length}</summary>
      <ul>{notes.map((n,i)=><li key={i}>{typeof n==='string'?n:JSON.stringify(n)}</li>)}</ul>
    </details>}
  </div>;
}

export function DecisionLayer({service:s}:{service:ApplicationService}){
  useSyncExternalStore(s.subscribe,s.snapshot);
  const dialog=useRef<HTMLDialogElement>(null);
  const item=s.decision;
  useLayoutEffect(()=>{
    const node=dialog.current;
    if(!node||!item)return;
    node.showModal();
    return ()=>node.close();
  },[item]);
  if(!item)return null;
  const close=()=>item.resolve(false);
  return <dialog ref={dialog} className="cd-decision" aria-labelledby="cd-ask-title"
    aria-describedby="cd-ask-text" onCancel={e=>{e.preventDefault();close()}}>
    <header>{item.report?<FileCheck2/>:<ShieldQuestion/>}<h2 id="cd-ask-title">{item.title}</h2>
      <button onClick={close} aria-label={tr('关闭','Close')}><X/></button></header>
    <div className="cd-decision-body">
      <p id="cd-ask-text">{item.detail}</p>
      {item.report&&<CopyReport report={item.report}/>}
    </div>
    <footer><button data-decision="deny" onClick={close}>{tr('取消','Cancel')}</button>
      <button data-decision="allow" className={item.danger?'is-danger':''} onClick={()=>item.resolve(true)}>{item.action}</button>
    </footer>
  </dialog>;
}
