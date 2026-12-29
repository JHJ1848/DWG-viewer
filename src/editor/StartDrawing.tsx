import {useSyncExternalStore} from 'react';
import {ArrowUpRight, BookOpenCheck, DraftingCompass, FolderOpen, RotateCcw} from 'lucide-react';
import type {ApplicationService} from './ApplicationService';
import {tr} from './ApplicationService';
import {ValueTag} from '../components/WorkspaceUI';
import plan from './canteen-plan.svg';

export function StartDrawing({service:s,active}:{service:ApplicationService;active:boolean}){
  useSyncExternalStore(s.subscribe,s.snapshot);
  const current=active&&!!s.documentId;
  const sample=!current||s.version==='818f54cd3b413ce3ab00a6aa849bc29cd8cc8581a39fc31a723691f40141fdbc';
  return <section className="desk-start">
    <div className="desk-spot">
      <div className="desk-context">{current?<RotateCcw/>:<BookOpenCheck/>}{current?tr('继续工作','Continue working'):tr('示例图纸','Example drawing')}</div>
      <div className="desk-file"><ValueTag>{current?s.template?tr('未命名图纸','Untitled drawing'):s.name:'canteen.dwg'}</ValueTag>
        {current&&s.dirty&&<ValueTag tone="warning">{tr('未保存','Unsaved')}</ValueTag>}</div>
      <div className="desk-actions">
        <button onClick={()=>s.run(current?'navigation.resume':'document.open',current?{}:{ref:'sample:canteen.dwg'})}>{current?tr('返回图纸','Resume'):tr('打开示例','Open example')} <ArrowUpRight/></button>
        {current&&<span>{tr('待复核','Pending')} <b>{s.pending}</b> · {tr('操作','Actions')} <b>{s.logs.length}</b></span>}
      </div>
    </div>
    <div className="desk-blueprint">{sample?<img src={plan} alt=""/>:<DraftingCompass strokeWidth={0.6}/>}</div>
    <div className="desk-start-buttons"><button onClick={()=>s.run('document.choose')}><FolderOpen/>{tr('打开文件','Open file')}</button></div>
  </section>
}
