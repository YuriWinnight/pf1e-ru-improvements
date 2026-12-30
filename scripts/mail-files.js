import {stickerData,expandSticker,isReference} from "./mail-sticker-store.js";
import {withMediaBudget} from "./mail-media.js";
const MODULE = "pf1e-ru-improvements";
const MiB=1024*1024;
// In Foundry 11 the socket accepts 100,000,000 bytes including the base64 envelope.
const maxMiB=71;
const fileRoles=[
  ["PLAYER","mailFileLimitPlayer","Игрок"],
  ["TRUSTED","mailFileLimitTrusted","Доверенный игрок"],
  ["ASSISTANT","mailFileLimitAssistant","Помощник ведущего"],
  ["GAMEMASTER","mailFileLimitGM","Ведущий"]
];
export function registerFileLimits(onChange) {
  for(const [,key,label] of fileRoles){
    game.settings.register(MODULE,key,{name:"Личные сообщения — размер файла · "+label,
      hint:"Максимальный размер одного вложения в МиБ (0–71). Можно вводить дробные значения. При 0 разрешены только текстовые сообщения.",
      scope:"world",restricted:true,config:true,type:Number,default:8,onChange});
  }
}
Hooks.on("renderSettingsConfig",(_app,html)=>{
  for(const [,key] of fileRoles){
    const field=(html[0]??html).querySelector('input[name="'+MODULE+'.'+key+'"]');
    if(field)Object.assign(field,{type:"number",min:"0",max:String(maxMiB),step:"any",required:true});
  }
});
export function fileLimit() {
  const role=fileRoles.find(([name])=>CONST.USER_ROLES[name]===game.user.role);
  if(!role)return 0;
  const value=Number(game.settings.get(MODULE,role[1]));
  return Number.isFinite(value)?Math.min(maxMiB,Math.max(0,value)):8;
}
export function checkFileSize(size) {
  const limit=fileLimit();
  if(!limit)throw new Error("Для вашей роли отправка вложений отключена.");
  if(!Number.isSafeInteger(size) || size<=0 || size>limit*MiB)throw new Error("Выберите непустой файл размером до "+limit.toLocaleString("ru",{maximumSignificantDigits:12})+" МиБ.");
}
let database;
function db() {
  if (!database) database = new Promise((resolve, reject) => {
    const req = indexedDB.open(MODULE + "-mail-outbox", 2);
    req.onupgradeneeded = () => {
      for (const name of ["files","previews"]) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { database = null; reject(req.error); };
  });
  return database;
}
async function stored(action, key, file, name="files") {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(name, action === "get" ? "readonly" : "readwrite");
    const store = tx.objectStore(name);
    const request = action === "put" ? store.put(file, key) : store[action](key);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error || request.error);
  });
}
// Separate durable key. Delivery and thumbnail cleanup only remove temporary keys.
export {stickerLibrary} from "./mail-library.js";
export function localStickers(packs) {
  const key = ["stickers", game.world.id, game.user.id].join("/");
  return packs ? stored("put", key, packs) : stored("get", key);
}
const stickerBackups = new Map();
const publishing = new Map();
export async function stage(file, collection) {
  checkFileSize(file?.size);
  const limit=fileLimit()*MiB;
  if(collection&&!collection.remote)for(const image of collection.images??[])if(image.size>limit)checkFileSize(image.size);
  const key = [game.world.id, game.user.id, foundry.utils.randomID()].join(".");
  // A published revision survives reloads on the server. Keep only the
  // selected sticker and its link in IndexedDB, not a new copy of every file.
  let staged=collection,backup;
  if(collection){
    const id=collection.id||collection.key||foundry.utils.randomID();
    staged={...collection,id,key:collection.key||id,owner:collection.owner||game.user.id};
    if(collection.remote||collection.fromShelf||collection.backup){
      if(collection.backup||(collection.images?.length && !collection.images.some(image=>image.size>limit)))backup=staged;
      staged={id,key:staged.key,owner:staged.owner,remote:!!collection.remote};
    }
  }
  await stored("put", key, staged?{file,collection:staged}:file);
  if(backup)stickerBackups.set(key,backup);
  return {key, name: file.name || "Изображение.png", type: file.type || "application/octet-stream", size: file.size};
}
export async function discard(ref) {
  if(!ref?.key)return;
  stickerBackups.delete(ref.key);
  await stored("delete",ref.key);
}
// Store one copy of each shared revision per conversation. Pages without a
// letter are not chat entries. Split large packs across independent socket writes.
function partsFor(journal,id,from){
  const parts=[];
  for(const page of journal.pages){
    const part=page.getFlag(MODULE,"stickerSet");
    if(part?.id===id && part.from===from)parts.push({page,part});
  }
  return parts.sort((a,b)=>a.part.index-b.part.index);
}
export async function publishSet(journal,collection){
  const {id,name,images}=collection,from=game.user.id;
  const existing=partsFor(journal,id,from);
  if(existing.length&&existing.every(({part},i)=>part.index===i&&part.total===existing.length))return id;
  const chunks=[];
  let bytes=0;
  for(const image of images){
    checkFileSize(image.size);
    if(!chunks.length||bytes+image.size>3*MiB){chunks.push([]);bytes=0;}
    chunks.at(-1).push(image);
    bytes+=image.size;
  }
  let offset=0;
  for(const [index,chunk] of chunks.entries()){
    const start=offset;offset+=chunk.length;
    if(existing.some(p=>p.part.index===index))continue;
    const stickers=[];
    for(const [i,image] of chunk.entries())stickers.push({uid:collection.uids?.[start+i],name:image.name,type:image.type,data:await stickerData(image,encodeFile)});
    const stickerSet={id,name,from,key:collection.key||id,owner:collection.owner||from,index,total:chunks.length,stickers};
    const created=await withMediaBudget(stickers,()=>journal.createEmbeddedDocuments("JournalEntryPage",[{
      type:"text",name:"Коллекция стикеров",flags:{[MODULE]:{stickerSet}}
    }],{renderSheet:false}));
    if(!created?.length)throw Error("Не удалось сохранить коллекцию стикеров.");
  }
  return id;
}
export async function sharedSet(row){
  const journal=row.page?.parent, file=row.attachment;
  if(!journal||!file?.sticker||!file.data)return;
  const original=await expandSticker(file);
  // Old letters only held the sticker itself. Reuse an exact match already
  // shared by this sender in this conversation, never a similarly named file.
  const ids=new Set();
  if(file.setId)ids.add(file.setId);
  else for(const page of journal.pages){
    const part=page.getFlag(MODULE,"stickerSet");
    if(part?.id&&part.from===row.from&&part.stickers?.some(s=>s.data===original.data||isReference(s.data)))ids.add(part.id);
  }
  for(const id of ids){
    const parts=partsFor(journal,id,row.from).map(p=>p.part);
    if(!parts.length||parts.some((p,i)=>p.index!==i||p.total!==parts.length||!Array.isArray(p.stickers)))continue;
    const stickers=[];
    for(const entry of parts.flatMap(p=>p.stickers))stickers.push(await expandSticker(entry));
    if(stickers.some(s=>s.data===original.data))return {id,key:parts[0].key||id,owner:parts[0].owner||row.from,name:parts[0].name,stickers};
  }
}
export async function removeUnusedSet(journal,id,from){
  if(!id||from!==game.user.id)return;
  for(const page of journal.pages){
    const letter=page.getFlag(MODULE,"letter");
    if(letter?.from===from&&letter.attachment?.setId===id)return;
  }
  const ids=partsFor(journal,id,from).map(p=>p.page.id);
  if(ids.length)await journal.deleteEmbeddedDocuments("JournalEntryPage",ids);
}
// Only one sender-side backup per conversation and revision, even on rapid taps.
function backupOnce(journal,set) {
  const key=[journal.id,game.user.id,set.owner,set.key,set.id].join("/");
  if(!publishing.has(key)){
    const task=(async()=>{
      const parts=partsFor(journal,set.id,game.user.id);
      if(parts.length&&parts.every(({part},i)=>part.index===i&&part.total===parts.length))return;
      let source=set;
      if(set.backup)source=await set.backup();
      else if(!set.images?.length&&!set.remote){
        // Restored outbox after a browser restart.
        const {stickerLibrary}=await import("./mail-library.js");
        source=(await stickerLibrary()).find(p=>p.id===set.id&&p.owner===set.owner&&p.key===set.key);
      }
      if(source?.images?.length)await publishSet(journal,source);
      else if(!set.remote)throw Error("Коллекция недоступна.");
    })().finally(()=>publishing.delete(key));
    publishing.set(key,task);
  }
  return publishing.get(key);
}
export async function pack(ref,journal,afterDelivery) {
  if (!ref) return null;
  const staged = await stored("get", ref.key);
  const file = staged?.file??staged;
  if (!file) throw new Error("Временная копия вложения недоступна.");
  checkFileSize(file.size);
  const data = await stickerData(file,encodeFile);
  const set=ref.sticker&&(stickerBackups.get(ref.key)??staged.collection);
  const setId=set?.id;
  if(setId&&(set.images?.length||set.backup||!set.remote)){
    const publish=()=>backupOnce(journal,set);
    if(afterDelivery)afterDelivery.push(publish);
    else await publish().catch(error=>{if(!set.remote)throw error;console.warn(MODULE,"Копия набора",error);});
  }
  const link=setId?{setId,setKey:set.key||setId,setOwner:set.owner||game.user.id,remote:!!set.remote,...(afterDelivery?.length?{backupPending:true}:{})}:{};
  return { name:ref.name, type:ref.type, size:file.size, data, ...(ref.voice?{voice:true,duration:ref.duration}:{}), ...(ref.sticker && category(file)==="image"?{sticker:true,...link}:{}) };
}
export function encodeFile(file) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",")+1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
export function category(file) {
  if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(file.type)) return "image";
  if (/^audio\/[\w.+-]+$/i.test(file.type)) return "audio";
  if (/^video\/(mp4|webm|ogg|quicktime)$/i.test(file.type)) return "video";
  return "file";
}
export function unpack(file) {
  if (!file || typeof file.data !== "string" || file.data.length > Math.ceil(maxMiB*MiB/3)*4) throw new Error("Вложение повреждено.");
  const raw = atob(file.data);
  const bytes = new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return new Blob([bytes], {type: category(file) === "file" ? "application/octet-stream" : file.type});
}

// Browser-private session cache. Journals retain the durable reference; no
// player-uploaded private media is served from Foundry's public Data paths.
let cacheWork = Promise.resolve();
const cacheDir = () => MODULE + "-mail-" + game.world.id + "-" + game.user.id;
function withCache(task, fallback) {
  if (!game.user.isGM) return;
  cacheWork = cacheWork.then(async () => {
    if (navigator.storage?.getDirectory) {
      try { await task(await navigator.storage.getDirectory()); return; } catch {}
    }
    await fallback();
  }).catch(() => {});
}
export function cachePreview(id, blob) {
  if (!/^[\w-]+$/.test(id)) return;
  withCache(async root => {
    const dir = await root.getDirectoryHandle(cacheDir(), {create:true});
    const handle = await dir.getFileHandle(id, {create:true});
    const writer = await handle.createWritable(); await writer.write(blob); await writer.close();
  },()=>stored("put",cacheDir()+"/"+id,blob,"previews"));
}
export function clearPreviewCache() {
  const prefix=cacheDir()+"/";
  const clearFallback=()=>stored("delete",IDBKeyRange.bound(prefix,prefix+"\uffff"),undefined,"previews");
  withCache(async root=>{
    try { await root.removeEntry(cacheDir(), {recursive:true}); }
    finally { await clearFallback(); }
  },clearFallback);
}
export async function clipboardImage(data) {
  const binary = [...(data?.files ?? [])][0] ?? [...(data?.items ?? [])].find(i => i.kind === "file")?.getAsFile();
  if (binary) return binary;
  const html = data?.getData("text/html");
  if (!html) return null;
  const t = document.createElement("template"); t.innerHTML = html;
  const src = t.content.querySelector("img")?.getAttribute("src");
  if (!src || !/^(?:https?:\/\/|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(src)) return null;
  const response = await fetch(src, {credentials:"omit",referrerPolicy:"no-referrer"});
  if (!response.ok) throw new Error("Браузер не смог получить картинку. Скопируйте само изображение или выберите файл.");
  const blob = await response.blob();
  if (category(blob) !== "image") throw new Error("В буфере обмена нет поддерживаемого изображения.");
  return new File([blob], "Изображение." + blob.type.split("/")[1], {type:blob.type});
}
