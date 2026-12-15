import type {Selection} from '../lib/workspace-model';
import {MAX_OVERVIEW_PAGES} from '../lib/workspace-sources.ts';
export {isOverview, planQuestionSources, requestedPages} from '../lib/page-references.ts';

export type ReaderLocation={page:number;scrollTop:number;anchorPage:number;fraction:number;layout:'continuous'|'single';zoom:number;textReading?:boolean};
export type PageReader = {
 count:number;
 read:(page:number,includeImage?:boolean)=>Promise<Selection>;
 getLocation:()=>ReaderLocation;
 restoreLocation:(location:ReaderLocation)=>void;
};

function evenlySpaced(count:number,limit:number){
 const length=Math.min(count,limit);
 return Array.from({length},(_,i)=>length===1?1:1+Math.round(i*(count-1)/(length-1)));
}

export async function documentOverview(reader: PageReader, preloaded?: ReadonlyMap<number, Selection>) {
 const pages = evenlySpaced(reader.count, MAX_OVERVIEW_PAGES);
 const budget = Math.floor(30000 / Math.max(1, pages.length));
 const header = `资料共 ${reader.count} 页，本次抽查 ${pages.length} 页。`;
 const summary = [header];
 const pageExcerpts: Array<{ page: number; excerpt: string }> = [];
 const scanned: number[] = [];
 const evidence = new Set<number>();
 for (const page of pages) {
   const cached = preloaded?.get(page);
   const {text} = cached ?? await reader.read(page, false);
   const excerpt = text?.trim().slice(0, budget);
   if (excerpt) {
     summary.push(`第 ${page} 页：${excerpt}`);
     pageExcerpts.push({ page, excerpt });
     evidence.add(page);
   } else {
     scanned.push(page);
   }
 }
 const images: Selection[] = [];
 for (const index of evenlySpaced(scanned.length, 6)) {
   const targetPage = scanned[index - 1];
   const cached = preloaded?.get(targetPage);
   const selection = cached?.image?.trim() ? cached : await reader.read(targetPage);
   if (selection.image?.trim()) {
     images.push(selection);
     evidence.add(selection.page);
   }
 }
 let footer = '';
 if (scanned.length) {
   const attached = images.length ? `附代表页：${images.map(image => image.page).join('、')}。` : '未取得代表页图像。';
   footer = `${scanned.length} 个抽取页面无可读文字。${attached}请标明覆盖范围。`;
   summary.push(footer);
 }
 return {
   text: summary.join('\n'),
   header,
   footer,
   pageExcerpts,
   images,
   evidencePages: pages.filter(page => evidence.has(page)),
 };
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
