// A user's journal is a private subscription list and offline recovery copy.
// The shared pack itself lives in Data and can be updated by its author alone.
import {available,uploadCollection,serverCollection,collectionPath} from "./mail-sticker-store.js";
import {localStickers,encodeFile,unpack} from "./mail-files.js";
const M="pf1e-ru-improvements",flag=(doc,key)=>doc?.getFlag(M,key);
const random=()=>foundry.utils.randomID();
const ownerOf=j=>flag(j,"stickerVault");
const vaultFor=id=>game.journal.find(j=>ownerOf(j)===id&&j.ownership?.default===0&&j.ownership[id]===3);
const shelf=j=>flag(j,"stickerShelf")??[];
const files=j=>Array.from(j.pages,p=>flag(p,"stickerFile")).filter(Boolean).sort((a,b)=>a.order-b.order);
const same=(a,b)=>a.owner===b.owner&&a.key===b.key;
const belongs=(item,pack)=>same(item,pack)&&!pack.removed?.includes(item.uid);
const warn=e=>{console.warn(M,e);ui.notifications.warn("Стикеры · "+e.message);};
let pending=Promise.resolve(),provisioning,refreshTimer,updateTimer;
const queue=task=>{
  const result=pending.then(task);
  pending=result.catch(()=>{});
  return result;
};
async function createVault(id){
  if(vaultFor(id))return;
  return JournalEntry.create({name:"Стикеры · "+game.users.get(id).name,
    ownership:{default:0,[id]:3},flags:{[M]:{stickerVault:id,stickerShelf:[]}}},{renderSheet:false});
}
async function personalVault(){
  const mine=vaultFor(game.user.id);
  if(mine||!(game.user.isGM||JournalEntry.canUserCreate?.(game.user)))return mine;
  if(!provisioning)provisioning=createVault(game.user.id).finally(()=>provisioning=null);
  return provisioning;
}
async function insert(j,file){
  const created=await j.createEmbeddedDocuments("JournalEntryPage",[{
    type:"text",name:"Стикер",flags:{[M]:{stickerFile:file}}
  }],{renderSheet:false});
  if(!created?.length)throw Error("Не удалось записать стикер в мир.");
}
// Cloud-backed sets use a private bookmark, not another copy of the media.
const cache=new Map();
async function read(j,refreshRemote=false){
  const items=files(j),packs=[];
  for(const pack of shelf(j)){
    const images=[],uids=[];
    for(const file of items){
      if(!belongs(file,pack)||uids.includes(file.uid))continue;
      images.push(new File([unpack(file)],file.name,{type:file.type}));
      uids.push(file.uid);
    }
    const last=uids.at(-1);
    let value={...pack,images,uids,id:last&&last!==pack.tail?last:pack.id};
    if(pack.remote){
      const path=collectionPath(pack);
      let stored=cache.get(path);
      if(!stored||refreshRemote){
        try{
          const remote=await serverCollection(pack,stored||value);
          if(remote){cache.set(path,remote);stored=remote;}
        }catch(error){console.warn(M,error);}
      }
      if(stored)value={...pack,...stored,remoteId:stored.id};
      else if(!images.length)value.offline=true;
    }
    packs.push(value);
  }
  return packs;
}
async function write(j,packs){
  const next=[],present=files(j),published=[];
  let order=present.at(-1)?.order??0;
  for(const pack of packs){
    if(pack.offline){
      const saved=shelf(j).find(p=>same(p,pack));
      if(saved)next.push(saved);
      continue;
    }
    const owner=pack.owner||game.user.id,key=pack.key||pack.id||random();
    const meta={owner,key,name:pack.name,id:pack.id||key,shared:!!pack.shared,removed:pack.removed??[]};
    const old=shelf(j).find(p=>same(p,meta)),uids=[];
    for(const [index,image] of pack.images.entries()){
      const uid=pack.uids?.[index]||random();
      if(image.size>71*1024*1024)throw Error("Стикер превышает 71 МиБ.");
      meta.tail=uid;uids.push(uid);
    }
    if(owner===game.user.id&&uids.length){
      if(!old&&pack.remote){
        meta.revision=meta.id;meta.uploaded=uids;
      }else if(old?.revision===meta.id&&old.uploaded?.length===uids.length&&old.uploaded.every((id,i)=>id===uids[i])){
        meta.revision=old.revision;meta.uploaded=old.uploaded;
      }else{
        try{
          const upload=await uploadCollection({...meta,images:pack.images,uids,uploaded:old?.uploaded});
          if(upload){meta.revision=meta.id;meta.uploaded=upload.uploaded;published.push(upload.path);}
        }catch(error){warn(error);}
      }
      meta.remote=meta.revision===meta.id;
    }else meta.remote=!!pack.remote&&(!old||pack.id===pack.remoteId||!!pack.pulled);
    if(meta.remote){
      cache.set(collectionPath(meta),{owner,key,id:meta.id,name:meta.name,images:pack.images,uids,remote:true});
    }else{
      // Users without file permissions retain the existing journal transport.
      for(const [index,image] of pack.images.entries()){
        const uid=uids[index];
        if(!present.some(f=>same(f,meta)&&f.uid===uid)){
          await insert(j,{owner,key,uid,order:++order,name:image.name,type:image.type,data:await encodeFile(image)});
        }
      }
    }
    next.push(meta);
  }
  await j.setFlag(M,"stickerShelf",next);
  if(shelf(j).length!==next.length||next.some((p,i)=>shelf(j)[i]?.id!==p.id))
    throw Error("Сервер не подтвердил сохранение коллекции.");
  const obsolete=Array.from(j.pages).filter(page=>{
    const file=flag(page,"stickerFile");
    return file&&!next.some(p=>belongs(file,p));
  }).map(p=>p.id);
  if(obsolete.length)await j.deleteEmbeddedDocuments("JournalEntryPage",obsolete);
  for(const path of published)game.socket?.emit("module."+M,{type:"stickerRevision",path});
  return read(j);
}
function legacy(pack){
  if(pack.owner&&pack.key)return pack;
  const key=pack.id||random();
  let first;
  if(pack.id)for(const j of game.journal){
    if(!flag(j,"conversation")?.includes(game.user.id))continue;
    for(const page of j.pages){
      const part=flag(page,"stickerSet");
      if(part?.id===pack.id&&(!first||page._stats?.createdTime<first.time))
        first={owner:part.owner||part.from,key:part.key||key,time:page._stats?.createdTime};
    }
  }
  return {...pack,key:first?.key||key,owner:first?.owner||game.user.id,shared:!!first||pack.share===true};
}
async function migrate(j){
  const local=await localStickers().catch(e=>{console.warn(M,e);return null;});
  if(!local?.length)return;
  const packs=await read(j);
  for(const old of local){
    const pack=legacy(old);
    const existing=packs.find(p=>same(p,pack)||old.id&&p.id===old.id);
    if(!existing)packs.push(pack);
    else if(existing.images.length<old.images.length){
      // A local edit made while disconnected must not be discarded on reconnect.
      packs.push({...pack,id:random(),key:random(),owner:game.user.id,shared:false,name:pack.name+" (с устройства)"});
    }
  }
  if(packs.length!==shelf(j).length){
    const saved=await write(j,packs);
    if(packs.some((p,i)=>p.images.length>saved[i].images.length))throw Error("Перенос набора не завершён. Оригинал сохранён на устройстве.");
    ui.notifications.info("Коллекции с этого устройства перенесены на сервер.");
  }
  await localStickers([]);
}
export function stickerLibrary(packs){
  return queue(async()=>{
    const j=await personalVault();
    if(!packs&&!j)return (await localStickers()??[]).map(legacy);
    if(!j){
      const saved=packs.map(legacy);
      await localStickers(saved);
      ui.notifications.warn("Нет прав для создания личной библиотеки. Временная копия осталась на этом устройстве.");
      return saved;
    }
    await migrate(j);
    return packs?write(j,packs):read(j);
  });
}

// Pull only subscriptions belonging to the signed-in user. On reconnect
// the catalogue supplies everything missed while their client was offline.
async function sync(j){
  if(!available()||!j||!shelf(j).length)return;
  const packs=await read(j,true);
  let changed=false;
  for(const [i,pack] of packs.entries()){
    if(pack.remote||pack.offline)continue;
    if(pack.owner===game.user.id){
      if(pack.images.length&&pack.revision!==pack.id&&game.user.can("FILES_UPLOAD"))changed=true;
      continue;
    }
    try{
      const latest=await serverCollection(pack,pack);
      if(!latest)continue;
      const images=[...pack.images],uids=[...pack.uids];
      for(const [k,uid] of latest.uids.entries()){
        if(uids.includes(uid)||pack.removed?.includes(uid))continue;
        const image=latest.images[k];
        // Early versions didn't preserve each sticker's UID across copies.
        let duplicate=false;
        for(const current of pack.images){
          if(current.size===image.size&&await encodeFile(current)===await encodeFile(image)){duplicate=true;break;}
        }
        if(!duplicate){images.push(image);uids.push(uid);}
      }
      const remote=uids.length===latest.uids.length&&uids.every(uid=>latest.uids.includes(uid));
      if(images.length===pack.images.length&&!!pack.remote===remote)continue;
      packs[i]={...pack,images,uids,id:remote?latest.id:random(),remote,pulled:true};
      changed=true;
    }catch(error){console.warn(M,"Обновление стикеров отложено",error);}
  }
  if(changed)await write(j,packs);
  refresh(j);
}
export function checkSubscriptions(){
  clearTimeout(updateTimer);
  updateTimer=setTimeout(()=>queue(()=>sync(vaultFor(game.user.id))).catch(warn),180);
}
function refresh(j){
  if(!j||ownerOf(j)!==game.user.id)return;
  clearTimeout(refreshTimer);
  if(!document.querySelector(".pf1ru-inbox .mail-stickers")?.syncSets)return;
  refreshTimer=setTimeout(()=>{
    const panel=document.querySelector(".pf1ru-inbox .mail-stickers");
    if(panel?.syncSets)stickerLibrary().then(sets=>panel.syncSets(sets)).catch(warn);
  },120);
}
async function start(){
  const j=vaultFor(game.user.id);
  if(!j&&!(await localStickers().catch(()=>null))?.length)return;
  const mine=j??await personalVault();
  if(!mine)return;
  await queue(async()=>{await migrate(mine);await sync(mine);});
  refresh(mine);
}
Hooks.once("ready",()=>{
  start().catch(warn);
  game.socket?.on("module."+M,msg=>{
    if(msg?.type!=="stickerRevision"||!/^[a-f0-9]{40}$/.test(msg.path))return;
    const j=vaultFor(game.user.id);
    if(j&&shelf(j).some(p=>p.owner!==game.user.id&&collectionPath(p)===msg.path))checkSubscriptions();
  });
  game.socket?.on("connect",checkSubscriptions);
});
Hooks.on("updateJournalEntry",j=>{if(ownerOf(j))refresh(j);});
Hooks.on("createJournalEntryPage",p=>{if(flag(p,"stickerFile"))refresh(p.parent);});
