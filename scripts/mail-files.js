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
export async function stage(file) {
  checkFileSize(file?.size);
  const key = [game.world.id, game.user.id, foundry.utils.randomID()].join(".");
  await stored("put", key, file);
  return {key, name: file.name || "Изображение.png", type: file.type || "application/octet-stream", size: file.size};
}
export const discard = ref => ref?.key ? stored("delete", ref.key) : Promise.resolve();
export async function pack(ref) {
  if (!ref) return null;
  const file = await stored("get", ref.key);
  if (!file) throw new Error("Временная копия вложения недоступна.");
  checkFileSize(file.size);
  const data = await new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",")+1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return { name:ref.name, type:ref.type, size:file.size, data, ...(ref.voice?{voice:true,duration:ref.duration}:{}) };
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

// Browser-private session cache. Journals contain the durable file; no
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
