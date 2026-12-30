import {archiveSticker,expandSticker,isReference} from "./mail-sticker-store.js";
const M="pf1e-ru-improvements";
const limit=128_000_000;
const estimates=new WeakMap();
function estimate(page){
  const f=page.flags?.[M];
  if(!f||!(f.letter||f.stickerFile||f.stickerSet||f.stickerShelf||f.conversation))return 0;
  if(estimates.has(f))return estimates.get(f);
  const n=JSON.stringify(f).length+1200;
  estimates.set(f,n);
  return n;
}
for(const type of ["JournalEntryPage","JournalEntry"])Hooks.on("update"+type,p=>{
  if(p.flags?.[M])estimates.delete(p.flags[M]);
});
const records=flags=>[flags?.stickerFile,...(flags?.stickerSet?.stickers??[])].filter(x=>x?.data);
const count=f=>typeof f?.data==="string"&&!isReference(f.data)?f.data.length:0;
function used(){
  let total=0;
  for(const journal of game.journal??[]){
    total+=estimate(journal);
    for(const page of journal.pages??[])total+=estimate(page);
  }
  return total;
}
// Keep a bound even if uploads are forbidden or the storage server is offline.
let reserved=0;
export async function withMediaBudget(files,create){
  const n=files.reduce((sum,file)=>sum+count(file),0);
  if(n&&used()+reserved+n>limit)
    throw Error("Достигнут общий лимит встроенных вложений. Проверьте папку стикеров и права загрузки. Текстовые сообщения доступны.");
  reserved+=n;
  try{return await create();}finally{reserved-=n;}
}

// Players without upload rights can use the bounded journal fallback. Only
// the active GM offloads those copies. No extra module socket is needed.
async function verifiedRef(data){
  if(isReference(data))return data;
  const ref=await archiveSticker(data);
  if(!isReference(ref)||(await expandSticker({data:ref})).data!==data)
    throw Error("Не удалось проверить сохранённый файл.");
  return ref;
}
const pending=new Set();
let busy=false;
function active(){
  return game.user.isGM&&game.user.id===game.users.activeGM?.id&&game.user.can?.("FILES_UPLOAD")&&globalThis.FilePicker?.upload;
}
function enqueue(page){
  if(!active()||!(count(page.flags?.[M]?.letter?.attachment)||records(page.flags?.[M]).some(count)))return;
  pending.add(page);
  if(!busy)void drain();
}
async function drain(){
  busy=true;
  try{
    while(pending.size&&active()){
      const [page]=pending;
      pending.delete(page);
      const old=page.flags?.[M];
      if(!old)continue;
      const changes={};
      if(count(old.letter?.attachment))changes["flags."+M+".letter.attachment.data"]=await verifiedRef(old.letter.attachment.data);
      const items=old.stickerSet?.stickers;
      if(items?.some(count)){
        const next=[];
        for(const entry of items)next.push({...entry,data:await verifiedRef(entry.data)});
        changes["flags."+M+".stickerSet.stickers"]=next;
      }
      if(count(old.stickerFile))changes["flags."+M+".stickerFile.data"]=await verifiedRef(old.stickerFile.data);
      if(active()&&page.parent?.pages?.get?.(page.id)===page&&page.flags[M]===old&&Object.keys(changes).length)
        await page.update(changes,{render:false,pf1ruArchiveMedia:true});
    }
  }catch{
    pending.clear();
    console.warn(M,"Хранилище вложений недоступно. Исходные данные сохранены в журнале.");
  }finally{busy=false;}
}
Hooks.once("ready",()=>{
  if(active())for(const journal of game.journal)for(const page of journal.pages)enqueue(page);
});
Hooks.on("createJournalEntryPage",enqueue);

// Backstop for text, dice, edits, subscriptions, transcripts and reactions too.
// Use individual sizes: never allocate a JSON string containing the whole world.
function permit(growth){
  if(growth<=0||used()+growth<160_000_000)return;
  ui.notifications.warn("Журнал мессенджера достиг защитного предела. Сохраните резервную копию и освободите место перед отправкой.");
  return false;
}
for(const type of ["JournalEntryPage","JournalEntry"]){
  Hooks.on("preCreate"+type,doc=>{
    const size=estimate(doc);
    if(size)return permit(size);
  });
  Hooks.on("preUpdate"+type,(doc,delta,options)=>{
    if(!estimate(doc)||options?.pf1ruArchiveMedia)return;
    const patch=foundry.utils.expandObject(delta).flags?.[M];
    if(!patch)return;
    const old=doc.flags[M];
    const next=foundry.utils.mergeObject(old,patch,{inplace:false,performDeletions:true});
    return permit(JSON.stringify(next).length+1200-estimate(doc));
  });
}
