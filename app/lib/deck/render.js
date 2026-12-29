

const endpoint=(process.env.NEXT_PUBLIC_BASE_PATH || "")+"/api/local-preview";
export async function renderer(count) {
  const native=["localhost","127.0.0.1"].includes(location.hostname) &&
    (await fetch(endpoint,{cache:"no-store"}).catch(()=>null))?.status===204;
  if(!native)return null;
  return async data=>{
    const response=await fetch(endpoint,{method:"POST",redirect:"error",headers:{
      "Content-Type":"application/octet-stream","X-Pages":String(count)
    },body:data});
    if(!response.ok)throw Error("PowerPoint could not export all slides. Check PowerPoint for a dialog or hidden slides.");
    const buffer=await response.arrayBuffer();
    const view=new DataView(buffer);
    const pages=[];
    let offset=0;
    for(let i=0;i<count;i++){
      const length=view.getUint32(offset);
      offset+=4;
      pages.push(new Blob([new Uint8Array(buffer,offset,length)],{type:"image/png"}));
      offset+=length;
    }
    return pages;
  };
}
