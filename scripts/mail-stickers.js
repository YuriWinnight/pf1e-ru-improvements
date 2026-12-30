import {expandSticker,keepReference,serverCollection} from "./mail-sticker-store.js";
import {checkSubscriptions} from "./mail-library.js";
import {esc} from "./mail-ui.js";
import {stickerLibrary,encodeFile,unpack,category,sharedSet,checkFileSize} from "./mail-files.js";

const format="pf1ru-stickers";
const types="image/png,image/webp,image/gif,image/jpeg,image/avif,image/bmp";
const label=value=>typeof value==="string"?value.trim().slice(0,64):"";

async function validate(file){
  if(!file?.size || category(file)!=="image")throw Error("Выберите изображение PNG, WebP, GIF, JPEG, AVIF или BMP.");
  const img=new Image(),url=URL.createObjectURL(file);
  try {img.src=url;await img.decode();}
  catch {throw Error("Не удалось открыть стикер. Проверьте формат изображения.");}
  finally {URL.revokeObjectURL(url);}
}

async function importPack(file){
  let pack;
  try {pack=JSON.parse(await file.text());}catch {throw Error("Не удалось прочитать файл коллекции.");}
  if(pack?.format!==format||pack.version!==1||!label(pack.name)||!Array.isArray(pack.stickers))
    throw Error("Выберите JSON-файл коллекции стикеров модуля.");
  return {name:label(pack.name),images:await decodeStickers(pack.stickers)};
}
async function decodeStickers(stickers){
  const images=[];
  for(const entry of stickers){
    if(!entry||category(entry)!=="image"||typeof entry.data!=="string")throw Error("В коллекции есть неподдерживаемый файл.");
    const source=await expandSticker(entry);
    const image=new File([unpack(source)],label(entry.name)||"Стикер",{type:entry.type});
    await validate(image);
    images.push(keepReference(image,source));
  }
  return images;
}

async function exportPack(pack){
  const stickers=[];
  for(const image of pack.images)stickers.push({name:image.name,type:image.type,data:await encodeFile(image)});
  const filename=pack.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_")+".stickers.json";
  saveDataToFile(JSON.stringify({format,version:1,name:pack.name,stickers}),"application/json",filename);
}

async function snapshot(row){
  const part=await sharedSet(row);
  if(!part)return;
  return {id:part.id,key:part.key,owner:part.owner,name:label(part.name),
    uids:part.stickers.map(s=>s.uid),images:await decodeStickers(part.stickers)};
}

// Handle saves and re-forwards made while the original sender is still
// copying the set. This wait only runs for collection work, never for a letter.
async function pendingSnapshot(row) {
  const created=row.page?._stats?.createdTime??row.time;
  if(!row.attachment?.backupPending||!(Date.now()-created<30000))return;
  for(let i=0;i<60;i++){
    const copy=await snapshot(row);
    if(copy)return copy;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  return snapshot(row);
}

async function remoteOrCopy(link,row){
  try{
    const pack=await serverCollection(link);
    if(pack){
      for(const image of pack.images)await validate(image);
      return pack;
    }
  }catch(error){console.warn("pf1e-ru-improvements","Чтение набора",error);}
  try{return await snapshot(row)??link;}
  catch(error){console.warn("pf1e-ru-improvements","Копия набора",error);return link;}
}

// Retain the original author's link across forwards. Use only a revision
// shared in this thread, never a private pack with a similar name.
export async function forwardedSet(row,forSend=false){
  const file=row.attachment;
  if(forSend&&file.setId&&file.setKey&&file.setOwner){
    return {id:file.setId,key:file.setKey,owner:file.setOwner,remote:!!file.remote,
      backup:async()=>await snapshot(row)??await pendingSnapshot(row)??(file.remote?undefined:forwardedSet(row))};
  }
  if(file?.remote&&file.setKey&&file.setOwner)
    return remoteOrCopy({id:file.setId,key:file.setKey,owner:file.setOwner,remote:true},row);
  try{
    const pack=await snapshot(row);
    if(pack)return pack;
  }catch(error){console.warn("pf1e-ru-improvements","Копия набора",error);}
  if(!file?.setKey&&row.page?.parent){
    for(const page of row.page.parent.pages){
      const other=page.getFlag("pf1e-ru-improvements","letter"),a=other?.attachment;
      if(other?.from===row.from&&a?.sticker&&a.remote&&a.setKey&&a.setOwner&&a.data===file.data)
        return remoteOrCopy({id:a.setId,key:a.setKey,owner:a.setOwner,remote:true},{...other,page});
    }
  }
  for(const local of await stickerLibrary()){
    if(!local.shared&&local.owner===game.user.id)continue;
    if(file.setKey&&(file.setKey!==local.key||file.setOwner!==local.owner))continue;
    for(const image of local.images)if((!file.size||image.size===file.size)&&await encodeFile(image)===(await expandSticker(file)).data)return local;
  }
}

// Old letters may predate collection links, or have lost the backing
// folder. Retain the actual sticker and collect other known members of
// the same set. Never mix unrelated images from a conversation.
async function receivedCopy(row){
  const f=row.attachment,owner=f.setOwner||row.from,key=f.setKey||f.setId;
  const stickers=[f],seen=new Set([f.data]);
  if(key)for(const page of row.page?.parent?.pages??[]){
    const other=page.getFlag("pf1e-ru-improvements","letter"),a=other?.attachment;
    if(!a?.sticker||!a.data||seen.has(a.data)||(a.setOwner||other.from)!==owner||(a.setKey||a.setId)!==key)continue;
    stickers.push(a);seen.add(a.data);
  }
  return {owner,key:key||row.page?.id||foundry.utils.randomID(),id:foundry.utils.randomID(),partial:true,
    name:"Полученные стикеры",images:await decodeStickers(stickers)};
}

export async function addReceivedSet(row,host){
  const source=await forwardedSet(row);
  const set=source?.images?.length?source:await pendingSnapshot(row)??await receivedCopy(row);
  let index,added=false;
  // Read and merge inside the same queue slot, including rapid consecutive saves.
  const updated=await stickerLibrary(async packs=>{
    index=packs.findIndex(p=>p.key===set.key&&p.owner===set.owner);
    const old=packs[index];
    if(old&&!old.offline){
      if(!set.partial&&old.id===set.id&&old.images.length===set.images.length)return packs;
      if(!set.partial&&!set.remote&&(old.remote||old.images.length>set.images.length))return packs;
      if(set.partial){
        const known=new Set(await Promise.all(old.images.map(encodeFile)));
        const extra=[];
        for(const image of set.images)if(!known.has(await encodeFile(image)))extra.push(image);
        if(!extra.length)return packs;
        set.images=old.images.concat(extra);set.uids=old.uids;set.name=old.name;
      }
    }
    const next=[...packs];
    if(index<0)index=next.length;
    next[index]={...set,name:label(set.name)||"Коллекция стикеров"};
    added=true;
    return next;
  });
  const saved=updated[index];
  if(!saved?.images?.length)throw Error("Не удалось сохранить коллекцию стикеров.");
  if(host?.reloadSets)host.reloadSets(updated,index);
  else if(host)host.preferredSet={owner:saved.owner,key:saved.key};
  checkSubscriptions();
  if(set.partial&&added)return ui.notifications.warn("Полного набора нет в переписке. Сохранены доступные стикеры · "+saved.images.length);
  ui.notifications.info(added?"Коллекция добавлена.":"Эта коллекция уже добавлена.");
}
export async function openStickers(host,send,signal,currentPeer){
  checkSubscriptions();
  if(host.dataset.loaded)return;
  host.dataset.loaded="true";
  let packs;
  try {packs=await stickerLibrary()??[];}
  catch(error){delete host.dataset.loaded;throw error;}
  if(signal.aborted)return;
  let index=Math.max(0,packs.findIndex(p=>p.owner===host.preferredSet?.owner&&p.key===host.preferredSet?.key));
  delete host.preferredSet;
  let edit=!packs.length,urls=[],busy=false;
  const revoke=()=>{for(const url of urls)URL.revokeObjectURL(url);urls=[];};
  signal.addEventListener("abort",revoke,{once:true});
  const button=(key,icon,title,show=false)=>'<button type="button" data-sticker-action="'+key+'" title="'+title+'" aria-label="'+title+'"><i class="fas fa-'+icon+'"></i>'+(show?" "+title:"")+'</button>';
  function paint(){
    if(signal.aborted)return;
    revoke();
    const pack=packs[index];
    const grid=pack?.images.map((image,i)=>{
      const url=URL.createObjectURL(image);urls.push(url);
      return '<button type="button" data-image="'+i+'" title="'+(edit?"Убрать · ":"Отправить · ")+esc(image.name)+'"><img loading="lazy" src="'+url+'" alt="'+esc(image.name)+'">'+(edit?'<i class="fas fa-times"></i>':"")+'</button>';
    }).join("");
    host.innerHTML='<div class="sticker-toolbar">'+
      (pack?'<select aria-label="Коллекция">'+packs.map((p,i)=>'<option value="'+i+'" '+(i===index?"selected":"")+'>'+esc(p.name)+' ('+p.images.length+')</option>').join("")+'</select>':'<strong>Мои коллекции</strong>')+
      button("new","plus","Новая коллекция")+button("import","file-import","Импортировать коллекцию")+
      (pack?button("export","file-export","Экспортировать коллекцию")+button("edit",edit?"times":"pen",edit?"Отменить изменения":"Изменить коллекцию"):"")+'</div>'+
      (edit?'<div class="sticker-toolbar"><input type="text" maxlength="64" placeholder="Название коллекции" aria-label="Название коллекции" value="'+esc(pack?.name)+'">'+button("save","check",pack?"Сохранить":"Создать",true)+(pack?button("remove","trash","Удалить коллекцию"):packs.length?button("cancel","times","Отмена"):"")+'</div>':"")+
      (pack?'<div class="sticker-grid">'+(grid||'<p>Добавьте несколько изображений сразу или по одному. Для прозрачного фона подойдут PNG и WebP.</p>')+'</div><div class="sticker-toolbar">'+button("add","images","Добавить стикеры",true)+'<small>'+(edit?"Нажмите на стикер, чтобы убрать его из набора.":"ЛКМ — отправить, ПКМ — скачать.")+'</small></div>':
      '<p>Создайте коллекцию или импортируйте её из файла JSON. Коллекции сохраняются на сервере.</p>')+
      '<input type="file" data-import hidden accept=".json,application/json"><input type="file" data-add hidden multiple accept="'+types+'">';
    if(pack?.offline){
      host.querySelector(".sticker-grid").textContent="Не удалось загрузить коллекцию. Откройте стикеры ещё раз.";
      for(const key of ["add","edit","export"])host.querySelector('[data-sticker-action="'+key+'"]').disabled=true;
    }else if(pack){
      const note=document.createElement("small");
      note.textContent=pack.owner===game.user.id?"По отправленному стикеру можно сохранить набор. Новые стикеры появятся у подписчиков.":"Новые стикеры автора добавляются автоматически.";
      host.querySelector(".sticker-grid").after(note);
    }
    if(edit)host.querySelector('input[type=text]').focus();
  }
  async function change(next,selected,editing=false){
    packs=await stickerLibrary(next);
    index=selected;edit=editing||!packs.length;paint();
  }
  host.reloadSets=(updated,selected)=>{packs=updated;index=selected;edit=false;paint();};
  host.syncSets=updated=>{
    if(busy||edit||signal.aborted)return;
    const old=packs[index];
    const selected=updated.findIndex(p=>old?.key===p.key&&old?.owner===p.owner);
    if(updated.length===packs.length&&updated.every((p,i)=>p.id===packs[i].id&&p.images.length===packs[i].images.length&&!!p.offline===!!packs[i].offline))return;
    host.reloadSets(updated,Math.max(0,selected));
  };
  const replace=pack=>packs.map((p,i)=>i===index?pack:p);
  async function perform(task){
    if(busy||signal.aborted)return;
    busy=true;host.setAttribute("aria-busy","true");
    try {await task();}
    catch(e){ui.notifications.warn(esc(e.message));}
    finally {busy=false;host.removeAttribute("aria-busy");}
  }
  host.oncontextmenu=e=>{
    const tile=e.target.closest(".sticker-grid button[data-image]");
    if(!tile)return;
    e.preventDefault();e.stopPropagation();
    const image=packs[index]?.images[Number(tile.dataset.image)];
    if(!image||busy||signal.aborted)return;
    host.querySelector(".sticker-download")?.remove();
    const action=document.createElement("button");
    action.type="button";
    action.className="sticker-download";
    action.innerHTML='<i class="fas fa-download" aria-hidden="true"></i> Скачать стикер';
    action.title=image.name;
    action.onblur=()=>queueMicrotask(()=>action.remove());
    action.onkeydown=event=>{
      if(event.key!=="Escape")return;
      event.preventDefault();event.stopPropagation();
      tile.focus({preventScroll:true});
    };
    action.onclick=event=>{
      event.stopPropagation();
      action.remove();
      tile.focus({preventScroll:true});
      saveDataToFile(image,image.type,image.name);
    };
    host.append(action);
    const box=host.getBoundingClientRect(),rect=tile.getBoundingClientRect();
    const x=(e.clientX||rect.left)-box.left,y=(e.clientY||rect.bottom)-box.top;
    action.style.left=Math.max(2,Math.min(x,host.clientWidth-action.offsetWidth-2))+"px";
    action.style.top=host.scrollTop+Math.max(2,Math.min(y,host.clientHeight-action.offsetHeight-2))+"px";
    action.focus({preventScroll:true});
  };
  host.onkeydown=e=>{
    if(e.key==="Enter"&&e.target.type==="text"){e.preventDefault();e.stopPropagation();host.querySelector('[data-sticker-action="save"]').click();}
  };
  host.onchange=e=>perform(async()=>{
    const input=e.target;
    if(input.matches("select")){index=Number(input.value);edit=false;paint();return;}
    if(!input.files?.length)return;
    const files=[...input.files];input.value="";
    if(input.hasAttribute("data-import")){
      const pack=await importPack(files[0]);
      for(const image of pack.images)checkFileSize(image.size);
      return change([...packs,pack],packs.length);
    }
    for(const file of files){checkFileSize(file.size);await validate(file);}
    const pack=packs[index];
    await change(replace({...pack,id:foundry.utils.randomID(),images:pack.images.concat(files)}),index);
  });
  host.onclick=e=>{
    const b=e.target.closest("button");if(!b)return;
    perform(async()=>{
      const pack=packs[index],action=b.dataset.stickerAction;
      if(b.hasAttribute("data-image")){
        const n=Number(b.dataset.image);
        if(!edit){
          const dest=currentPeer();
          if(signal.aborted||dest!==currentPeer())return;
          await send(pack.images[n],{...pack,fromShelf:true});
          if(!pack.shared&&pack.owner===game.user.id){
            pack.shared=true;
            void stickerLibrary(current=>current.map(p=>p.key===pack.key&&p.owner===pack.owner?{...p,shared:true}:p))
              .catch(error=>{pack.shared=false;console.warn("pf1e-ru-improvements",error);});
          }
          host.closest(".mail-emoji").hidden=true;return;
        }
        if(await Dialog.confirm({title:"Убрать стикер?",content:"<p>Отправленные стикеры останутся в переписке.</p>",defaultYes:false}))
          await change(replace({...pack,id:foundry.utils.randomID(),removed:[...(pack.removed??[]),pack.uids?.[n]].filter(Boolean),uids:pack.uids?.filter((_,i)=>i!==n),images:pack.images.filter((_,i)=>i!==n)}),index,true);
        return;
      }
      switch(action){
        case "new": index=packs.length;edit=true;paint();break;
        case "cancel": index=0;edit=false;paint();break;
        case "edit": edit=!edit;paint();break;
        case "save":{
          const name=label(host.querySelector('input[type=text]').value);
          if(!name)throw Error("Введите название коллекции.");
          await change(pack?replace({...pack,name,id:name===pack.name&&pack.id?pack.id:foundry.utils.randomID()}):[...packs,{name,images:[]}],index);break;
        }
        case "remove":
          if(await Dialog.confirm({title:"Удалить коллекцию?",content:"<p>Коллекция «"+esc(pack.name)+"» исчезнет из вашей библиотеки во всём мире. Отправленные стикеры останутся в чатах.</p>",defaultYes:false}))
            await change(packs.filter((_,i)=>i!==index),0);
          break;
        case "export": await exportPack(pack);break;
        case "add": host.querySelector("[data-add]").click();break;
        case "import": host.querySelector("[data-import]").click();break;
      }
    });
  };
  paint();
}
