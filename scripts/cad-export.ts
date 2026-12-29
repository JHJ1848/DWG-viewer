import express from 'express';
import { exportCopy } from './cad-io.cjs';

// The desktop service and local Vite preview use the same loopback-only writer.
// No file system paths or credentials are accepted by the API.
export function cadExport(){
  const api=express();
  api.disable('x-powered-by');
  api.post('/api/cad/export/:format',(req,res,next)=>{
    const host=req.headers.host??'';
    if(!/^(localhost|127\.0\.0\.1):[0-9]+$/.test(host) ||
      (req.headers.origin!==`http://${host}` && req.headers.origin!==`https://${host}`) ||
      !req.is('application/octet-stream')){res.sendStatus(403);return}
    next();
  },express.raw({type:'application/octet-stream',limit:'320mb'}),async(req,res)=>{
    const controller=new AbortController();
    const stop=()=>{if(!res.writableEnded)controller.abort()};
    res.once('close',stop);
    try{
      const format=req.params.format as 'dwg'|'dxf';
      const size=Number(req.get('x-cad-changes'));
      if(!['dwg','dxf'].includes(format)|| !Number.isInteger(size)|| size<=0 || size>64*1024*1024 || size>=req.body.length) {
        res.status(400).json({error:'INVALID_COPY_REQUEST'});return;
      }
      const source:Buffer=req.body.subarray(size);
      if(!/^AC10\d\d/.test(source.toString('ascii',0,6))){res.status(400).json({error:'INVALID_DWG'});return}
      const delta=JSON.parse(req.body.toString('utf8',0,size));
      const {bytes,report,warnings}=await exportCopy({source,format,delta,signal:controller.signal});
      if(controller.signal.aborted)return;
      const audit=Buffer.from(JSON.stringify({...report,warnings}));
      res.set({'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-CAD-Report':String(audit.length),'Content-Length':String(audit.length+bytes.length)});
      res.write(audit);res.end(bytes);
    }catch(err:any){
      if(controller.signal.aborted)return;
      const code=err?.code==='CAD_WRITER_UNAVAILABLE'?'CAD_IO_UNAVAILABLE':String(err?.message||'EXPORT_FAILED').slice(0,400);
      res.status(422).json({error:code});
    }finally{
      res.off('close',stop);
    }
  });
  return api;
}
