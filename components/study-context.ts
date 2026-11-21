import type {Selection} from '../lib/workspace-model';
export type PageReader = {
 count:number;
 read:(page:number,includeImage?:boolean)=>Promise<Selection>;
};

export function isOverview(question:string){
 return /大纲|提纲|纲要|概览|全文|整份|整篇|全书|整本|知识框架|主要(内容|讲了什么)|总结.{0,10}(课件|讲义|资料|文档|ppt)|(?:课件|讲义|资料|文档|ppt).{0,8}(总结|讲了什么)/i.test(question);
}

function evenlySpaced(count:number,limit:number){
 const length=Math.min(count,limit);
 return Array.from({length},(_,i)=>length===1?1:1+Math.round(i*(count-1)/(length-1)));
}

export async function documentOverview(reader:PageReader){
 const pages=evenlySpaced(reader.count,120);
 const budget=Math.floor(30000/pages.length);
 const summary=[`资料共 ${reader.count} 页，以下为 ${pages.length} 页的正文摘录。`];
 const scanned:number[]=[];
 for(const n of pages){
   const page=await reader.read(n,false);
   if(page.text?.trim())summary.push(`第 ${n} 页：${page.text.trim().slice(0,budget)}`);
   else scanned.push(n);
 }
 const images:Selection[]=[];
 for(const i of evenlySpaced(scanned.length,6))images.push(await reader.read(scanned[i-1]));
 if(scanned.length)summary.push(`${scanned.length} 个抽取页面无可读文字，附代表页：${images.map(s=>s.page).join('、')}。请标明覆盖范围。`);
 return {text:summary.join('\n'),images};
}
export function requestedPages(question:string){
 const result=new Set<number>();
 const numberText=question.normalize('NFKC').replace(/[零〇一二两三四五六七八九十百千]+/g,token=>{
   const digits='零一二三四五六七八九';let total=0,value=0;
   for(const c of token){const unit=({十:10,百:100,千:1000} as Record<string,number>)[c];if(unit){total+=(value||1)*unit;value=0;}else value=value*10+(c==='两'?2:c==='〇'?0:digits.indexOf(c));}
   return String(total+value);
 });
 const normalized=numberText.replace(/(\d)\s*页\s*([至到\-–~])\s*第?\s*(?=\d)/g,'$1$2');
 for(const match of normalized.matchAll(/(?:第\s*)?(\d+(?:\s*[、,，至到\-–~和及]\s*\d+)*)\s*页/g)){
  for(const part of match[1].split(/[、,，和及]/)){
   const pair=part.trim().split(/[至到\-–~]/).map(Number);
   if(pair.some(n=>!Number.isSafeInteger(n)||n<1))throw Error('请输入有效的页码。');
   const end=pair[1]??pair[0];if(end<pair[0]||end-pair[0]>7)throw Error('每次最多引用 8 页，请分次提问。');
   for(let offset=0;offset<=end-pair[0];offset++)result.add(pair[0]+offset);
  }
 }
 if(result.size>8)throw Error('每次最多引用 8 页。');
 return [...result];
}
export async function combineImages(sources:string[]){
 if(!sources.length)return undefined;
 const images=await Promise.all(sources.map(async src=>{const im=new Image();im.src=src;await im.decode();return im}));
 const width=Math.min(1400,Math.max(...images.map(i=>i.naturalWidth)));
 const heights=images.map(i=>Math.min(1500,Math.round(i.naturalHeight*Math.min(1,width/i.naturalWidth))));
 const total=heights.reduce((a,b)=>a+b,0);const scale=Math.min(1,6800/total);
 const canvas=document.createElement('canvas');canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(total*scale);
 const ctx=canvas.getContext('2d')!;ctx.scale(scale,scale);ctx.fillStyle='white';ctx.fillRect(0,0,width,total);let y=0;
 images.forEach((im,i)=>{ctx.drawImage(im,0,y,im.naturalWidth*heights[i]/im.naturalHeight,heights[i]);y+=heights[i]});
 const encoded=canvas.toDataURL('image/jpeg',.78);if(encoded.length>2750000)throw Error('图片过大，请分次发送。');return encoded;
}
