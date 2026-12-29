const path = require('node:path');
const {ipcMain, WebContentsView} = require('electron');

// Each decision originates in an isolated view inside the desktop window. Neither
// the drawing page nor an MCP call can send a consent event on the user's behalf.
const cards = new WeakMap();
const escape = text => String(text).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nameOf = value => typeof value === 'string'
  ? value.replace(/[^\p{L}\p{N}_. -]/gu,'').trim().slice(0,48) : '';
const actions = {
  'document.choose':['选择本地图纸','Choose a local drawing'],
  'document.share':['复制图纸链接','Copy drawing link'],
  'document.reload':['重新解析原图','Reload source drawing'],
  'document.saveAs':['导出副本','Export a copy'],
  'document.restore':['恢复本地草稿','Restore a local draft'],
  'document.import':['导入工程记录','Import project records'],
  'document.print':['打印当前视图','Print the current view'],
  'workspace.switch':['切换工作区','Switch workspace'],
  'workspace.configure':['打开连接设置','Open connection settings'],
  'minio.history.remove':['移除最近访问记录','Remove recent objects'],
  'minio.connection':['测试对象存储连接','Test storage connection'],
  'cache.export':['导出预览缓存','Export a preview package'],
  'cache.remove':['删除图纸缓存','Delete drawing cache'],
  'review.update':['更新复核结论','Change review decision'],
  'settings.update':['更改本地文件保存选项','Change local file storage'],
};

function cardMarkup({en,scope,clientName,action,args={},state={},status,muted}){
  const t=(zh,eng)=>en?eng:zh;
  const client=nameOf(clientName);
  const names={read:t('只读','Read'),view:t('视图控制','View controls'),edit:t('编辑','Edit')};
  const permission={
    read:t('可读取文件列表、图纸和历史，截取可见图纸和面板。','Read file lists, drawing data and history, and capture visible views.'),
    view:t('可读取、截图、定位图纸和更改选区。','Read, capture, navigate and change the selection.'),
    edit:t('可读取、截图和编辑图纸。导出、打印和复核另行确认。','Read, capture and edit. Exports, printing and review decisions require confirmation.'),
  };
  let title=status?(scope?t('已连接','Connected'):muted?t('已暂停','Paused'):t('未连接','Disconnected'))
    :action?(actions[action]?.[en?1:0]||t('确认操作','Confirm action')):t('请求连接','Connection request');
  let detail=permission[scope]||(muted?t('暂停期间会自动拒绝新连接。','New connections are declined while paused.'):t('本机应用请求访问时，可在这里决定是否允许。','Review access requests from local apps here.'));
  let hint=t('仅限本次连接。切换图纸后需重新授权。','This session only. Switching drawings requires a new grant.');
  if(status)hint=muted?t('已暂停接收新连接。','New requests are paused.'):scope?t('断开后自动清理临时截图。','Disconnecting clears temporary captures.'):'';
  if(action){
    if(action==='cache.remove'&&args.all===true)title=t('清空所有预览缓存','Clear all preview caches');
    if(action==='minio.history.remove'&&args.all===true)title=t('清空最近访问记录','Clear recent objects');
    if(action==='minio.connection'&&args.action==='reset')title=t('重置对象存储连接','Reset storage connection');
    if(action==='settings.update')title=args.saveToWorkspace?t('启用自动保存至工作区','Enable saving to workspace'):t('关闭自动保存至工作区','Disable saving to workspace');
    const statuses={confirmed:t('确认通过','Confirm'),pending:t('重新提交','Resubmit'),rejected:t('退回','Return')};
    const target=action==='review.update'?statuses[args.status]:action==='document.saveAs'?nameOf(args.format).toUpperCase():'';
    detail=[state.fileName, state.issue, target].filter(Boolean).join('  ·  ').slice(0,330)||t('当前工作区','Current workspace');
    if(action==='settings.update'){
      const labels={saveToWorkspace:t('自动保存','Auto-save'),language:t('语言','Language'),defense:t('内存优化','Memory saving'),
        motion:t('操作动效','Motion'),grid:t('网格','Grid'),ortho:t('正交','Ortho'),polar:t('极轴','Polar'),snap:t('捕捉','Snap')};
      detail=Object.entries(args).filter(([key])=>Object.hasOwn(labels,key)).map(([key,val])=>
        labels[key]+' '+(key==='language'?(val==='zh'?'简体中文':'English'):val?t('开','On'):t('关','Off'))).join(' · ');
    }
    if(action==='cache.remove'&&!args.all)detail=t('缓存标识','Cache ID')+'  ·  '+nameOf(args.fingerprint).slice(-12);
    hint=action==='review.update'?t('操作结果将记入本次复核记录。','This decision will be recorded in the issue history.'):
      action==='document.share'?t('链接将复制到系统剪贴板。','The link will be copied to your clipboard.'):
      action==='cache.remove'?t('再次打开时需要重新解析原图。','Reopen the original to rebuild the preview.'):
      t('本次允许仅对这项操作有效。','Approval applies to this action only.');
  }
  const button=(key,label,style='')=>'<button type="button" class="'+style+'" data-consent="'+key+'">'+label+'</button>';
  const primary=status?scope?button('revoke',t('断开连接','Disconnect'),'danger'):muted?button('resume',t('恢复接收','Resume'),'primary'):button('mute',t('暂停 10 分钟','Pause 10 min'))
    :button('allow',action?t('允许一次','Allow once'):t('允许连接','Connect'),'primary');
  const secondary=!status&&!action?button('mute',t('暂停 10 分钟','Pause 10 min'),'link'):'';
  return `<!doctype html><html lang="${en?'en':'zh-CN'}"><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <style>
    *{box-sizing:border-box}html,body{margin:0;background:transparent;color:#f4f4f5;font:13px/1.55 "Segoe UI","Microsoft YaHei",sans-serif}
    main{padding:16px 17px;border:1px solid #48494b;border-radius:13px;background:#202123}
    header,footer{display:flex;align-items:center;gap:9px}header{margin-bottom:12px}
    h1{margin:0;font-size:15px;font-weight:600}svg{stroke:#afe2d0;stroke-width:1.7;fill:none;width:19px;height:19px}
    span{color:#c5e6dc;padding:2px 8px;border-radius:5px;background:#2d403a;font-size:12px}
    time{margin-left:auto;color:#b6b7bb;font-variant-numeric:tabular-nums}
    section{padding:9px 11px;background:#17181a;border-radius:7px;overflow-wrap:anywhere;color:#e4e4e5;user-select:text}
    small{display:block;color:#b9bbbf;font-size:12px;margin:7px 0;overflow-wrap:anywhere}b{color:#f1f1f1}
    footer{justify-content:flex-end;margin-top:15px}
    button{cursor:pointer;border:1px solid #48494c;background:#2c2d30;color:#e4e5e7;font:inherit;font-weight:500;border-radius:7px;padding:5px 14px}
    button:hover{background:#414246}button:focus-visible{outline:2px solid #92d5c1;outline-offset:2px}
    .primary{background:#eee;color:#151617;border-color:#eee}.primary:hover{background:white}
    .link{padding-inline:0;border-color:transparent;background:transparent;margin-right:auto;color:#b0b2b7;font-size:12px}.link:hover{color:#fff;background:none}
    .danger{background:#50272c;color:#ffc9cf}
  </style><main aria-label="Agent">
  <header><svg viewBox="0 0 24 24"><path d="M12 2 3 6v6c0 5 5 8 9 10 4-2 9-5 9-10V6Z"/><path d="m8 12 3 3 5-6"/></svg>
  <h1>Agent · ${escape(title)}</h1>${scope?'<span>'+names[scope]+'</span>':''}${status?'':'<time>60 s</time>'}</header>
  ${client?'<small>'+t('客户端自报名称','Client-reported name')+'　<b>'+escape(client)+'</b></small>':''}
  <section>${escape(detail)}</section>${hint?'<small>'+escape(hint)+'</small>':''}
  <footer>${secondary}${button('deny',status?t('关闭','Close'):t('拒绝','Deny'))}${primary}</footer>
  </main></html>`;
}

function present(parent,props,signal){
  return new Promise(resolve=>{
    if(signal?.aborted||parent.isDestroyed())return resolve('deny');
    const current=cards.get(parent);
    if(current){
      if(!current.status)return resolve('deny');
      current.close();
    }
    const view=new WebContentsView({webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,
      preload:path.join(__dirname,'agent-consent.cjs'),devTools:false}});
    const content=view.webContents;
    let finished=false,attached=false,height=254;
    view.setBackgroundColor('#00000000');
    view.setBorderRadius?.(13);
    const trusted=event=>!finished&&!content.isDestroyed()&&event.sender===content&&event.senderFrame===content.mainFrame;
    const layout=()=>{
      if(finished||parent.isDestroyed())return;
      const [w,h]=parent.getContentSize(),width=Math.min(408,Math.max(100,w-32));
      view.setBounds({x:w-width-16,y:62,width,height:Math.min(height,Math.max(80,h-78))});
    };
    function resize(event,value,width){
      if(trusted(event)&&Number.isFinite(value)&&Math.abs(width-view.getBounds().width)<=1){height=Math.min(470,Math.max(130,value));layout()}
    }
    const deny=()=>finish('deny');
    function decide(event,choice){
      if(!trusted(event))return;
      if(!parent.isVisible()||parent.isMinimized())return deny();
      if(['allow','deny','mute','revoke','resume'].includes(choice))finish(choice);
    }
    function finish(choice){
      if(finished)return;
      finished=true;
      clearTimeout(timer);
      cards.delete(parent);
      ipcMain.removeListener('agent:consent',decide);
      ipcMain.removeListener('agent:card-height',resize);
      signal?.removeEventListener('abort',deny);
      parent.removeListener('resize',layout);
      for(const key of ['hide','minimize','closed'])parent.removeListener(key,deny);
      if(attached&&!parent.isDestroyed())parent.contentView.removeChildView(view);
      if(!content.isDestroyed())content.close({waitForBeforeUnload:false});
      resolve(choice);
    }
    const timer=setTimeout(deny,60000);
    cards.set(parent,{status:props.status,close:deny});
    content.setWindowOpenHandler(()=>({action:'deny'}));
    content.on('will-navigate',event=>event.preventDefault());
    content.once('render-process-gone',deny);
    content.once('destroyed',deny);
    ipcMain.on('agent:consent',decide);
    ipcMain.on('agent:card-height',resize);
    signal?.addEventListener('abort',deny,{once:true});
    parent.on('resize',layout);
    for(const key of ['hide','minimize','closed'])parent.once(key,deny);
    layout();
    content.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(cardMarkup(props))).then(()=>{
      if(finished||parent.isDestroyed())return;
      parent.contentView.addChildView(view);attached=true;layout();content.send('agent:layout');
    }).catch(deny);
  });
}
module.exports = { present, closeCard:parent=>cards.get(parent)?.close() };
