export async function pdfSource(file,name,initialOrder,saveOrder){
  const pdf=await import("pdfjs-dist");
  const assets=(process.env.NEXT_PUBLIC_BASE_PATH || "")+"/engines/";
  pdf.GlobalWorkerOptions.workerSrc=assets+"pdf.worker.min.mjs";
  const task=pdf.getDocument({data:file.slice(),standardFontDataUrl:assets+"standard_fonts/",
    cMapUrl:assets+"cmaps/",cMapPacked:true,wasmUrl:assets+"wasm/",isEvalSupported:false});
  task.onPassword=()=>{task.destroy()};
  const doc=await task.promise;
  const first=(await doc.getPage(1)).getViewport({scale:1});
  const ratio=first.width/first.height;
  let pageOrder=Array.isArray(initialOrder)&&initialOrder.length===doc.numPages
    ? [...initialOrder]
    : Array.from({length:doc.numPages},(_,i)=>i);
  return {
    name,ratio,count:doc.numPages,edit:null,videos:null,
    reorder:saveOrder?async nextZeroBased=>{
      const mapped=nextZeroBased.map(pos=>pageOrder[pos]);
      await saveOrder(mapped);
      pageOrder=mapped;
    }:null,
    dispose:()=>task.destroy(),download:async()=>file,
    async paint(n,canvas,small){
      const orig=pageOrder[n]??n;
      const page=await doc.getPage(orig+1);
      const size=page.getViewport({scale:1});
      canvas.width=small?320:1600;
      canvas.height=Math.round(canvas.width/ratio);
      const viewport=page.getViewport({scale:Math.min(canvas.width/size.width,canvas.height/size.height)});
      await page.render({canvas,viewport,transform:[1,0,0,1,(canvas.width-viewport.width)/2,(canvas.height-viewport.height)/2]}).promise;
    }
  };
}
