type Reply = { id:string; status?:number; type?:string; chunk?:string; end?:boolean; error?:boolean };
declare global {
  interface Window {
    ipc?: { postMessage(data:string):void };
    linguaReply?: (reply:Reply)=>void;
  }
}
export function connectDesktop() {
  const ipc=window.ipc;
  if (!ipc) return;
  const pending=new Map<string,(reply:Reply)=>void>();
  window.linguaReply = reply=>pending.get(reply.id)?.(reply);
  const original=window.fetch.bind(window);
  window.fetch=async (input,init)=>{
    if(typeof input!=='string'||!input.startsWith('/api/')) return original(input,init);
    const id=crypto.randomUUID();
    const body=init?.body instanceof Blob ? await init.body.text() : init?.body;
    const signal=init?.signal;
    signal?.throwIfAborted();
    return new Promise<Response>((resolve,reject)=>{
      let output:ReadableStreamDefaultController<Uint8Array>;
      const stream=new ReadableStream<Uint8Array>({start(controller){output=controller;}});
      const finish=()=>{pending.delete(id);signal?.removeEventListener('abort',abort);};
      const abort=()=>{
        finish(); ipc.postMessage(JSON.stringify({id,cancel:true}));
        const error=new DOMException('Cancelled','AbortError');
        output.error(error); reject(error);
      };
      signal?.addEventListener('abort',abort,{once:true});
      pending.set(id,r=>{
        if(r.error){finish();const e=Error('Desktop request failed');output.error(e);reject(e);return;}
        if(r.status) resolve(new Response(r.status===204?null:stream,{status:r.status,headers:{'Content-Type':r.type||'application/json'}}));
        if(r.chunk){
          const raw=atob(r.chunk), bytes=new Uint8Array(raw.length);
          for(let i=0;i<bytes.length;i++) bytes[i]=raw.charCodeAt(i);
          output.enqueue(bytes);
        }
        if(r.end){finish();output.close();}
      });
      ipc.postMessage(JSON.stringify({id,url:input,method:init?.method||'GET',body}));
    });
  };
}
