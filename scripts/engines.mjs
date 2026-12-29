import {mkdirSync,copyFileSync,cpSync,readdirSync} from "node:fs";
const out="public/engines";

mkdirSync(out+"/vendor",{recursive:true});
const base="node_modules/pptx-wasm/";
for(const name of readdirSync(base+"dist")) {
  if (/^(index\.js|presentation-.+\.js|pptx\.js|pptx_bg\.wasm)$/.test(name))
    copyFileSync(base+"dist/"+name,out+"/vendor/"+name);
}
copyFileSync(base+"LICENSE",out+"/vendor/LICENSE");

copyFileSync("node_modules/pdfjs-dist/build/pdf.worker.min.mjs",out+"/pdf.worker.min.mjs");
for (const name of ["standard_fonts","cmaps","wasm"]) cpSync("node_modules/pdfjs-dist/"+name,out+"/"+name,{recursive:true});
