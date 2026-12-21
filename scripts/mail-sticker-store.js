// The same Data folder is available across restarts and module upgrades.
// Never put raw private artwork, names or invitation keys in browsable files.
import nacl from "./vendor/tweetnacl.js";
const folder="pf1ru-stickers";
const utf8=new TextEncoder(),text=new TextDecoder();
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const hash=s=>nacl.hash(utf8.encode(s));
const valid=id=>typeof id==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(id);
const route=file=>foundry.utils.getRoute?.(folder+"/"+file)??folder+"/"+file;
export const available=()=>typeof globalThis.FilePicker?.upload==="function";
const canWrite=()=>available()&&game.user.can("FILES_UPLOAD");
let directory;
async function ensureDirectory(){
  if(!directory)directory=(async()=>{
    if(!game.user.can("FILES_BROWSE"))return;
    const exists=async()=>(await FilePicker.browse("data","",{extensions:[".json"]})).dirs.some(d=>d.replace(/^\/+|\/+$/g,"")===folder);
    if(await exists())return;
    try{await FilePicker.createDirectory("data",folder);}
    catch(e){if(!await exists())throw e;}
  })().catch(error=>{directory=null;throw error;});
  return directory;
}
function locationFor({owner,key}){
  if(!valid(owner)||!valid(key))throw Error("Некорректная ссылка на набор.");
  const root=owner+"/"+key;
  return {path:hex(hash("stickers/path/"+root).slice(0,20)),secret:hash("stickers/files/"+root).slice(0,32)};
}
function base64(bytes){
  const blocks=[];
  for(let i=0;i<bytes.length;i+=24576)blocks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  return blocks.join("");
}
function unbase64(s){
  const raw=atob(s),bytes=new Uint8Array(raw.length);
  for(let i=0;i<bytes.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}
async function put(name,bytes,secret){
  const nonce=nacl.randomBytes(nacl.secretbox.nonceLength);
  const box=nacl.secretbox(bytes,nonce,secret);
  const file=new File([JSON.stringify({nonce:base64(nonce),box:base64(box)})],name,{type:"application/json"});
  const result=await FilePicker.upload("data",folder,file,{}, {notify:false});
  if(!result?.path||result.path.split("/").pop()!==name)throw Error("Сервер не подтвердил загрузку набора.");
}
async function get(name,secret){
  const response=await fetch(route(name),{cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(20000)});
  if(response.status===404)return;
  if(!response.ok)throw Error("Сервер не отдал файл коллекции.");
  const data=await response.json();
  const raw=nacl.secretbox.open(unbase64(data.box),unbase64(data.nonce),secret);
  if(!raw)throw Error("Повреждён файл коллекции.");
  return raw;
}
const fileName=(path,uid)=>path+"-"+hex(hash(uid).slice(0,16))+".json";
export async function uploadCollection(pack){
  if(!canWrite()||pack.owner!==game.user.id||!pack.images.length)return;
  await ensureDirectory();
  const {path,secret}=locationFor(pack);
  const entries=[];
  for(const [i,image] of pack.images.entries()){
    const uid=pack.uids[i];
    if(!valid(uid))throw Error("Неверный номер стикера.");
    if(!pack.uploaded?.includes(uid))await put(fileName(path,uid),new Uint8Array(await image.arrayBuffer()),secret);
    entries.push({uid,type:image.type,name:image.name});
  }
  // Publish last so that nobody sees a partially uploaded revision.
  const index={version:1,id:pack.id,name:pack.name,entries};
  await put(path+".json",utf8.encode(JSON.stringify(index)),secret);
  return {path,uploaded:entries.map(e=>e.uid)};
}
export async function serverCollection(link,local){
  if(!available()||!link?.key||!link.owner)return;
  const {path,secret}=locationFor(link);
  const bytes=await get(path+".json",secret);
  if(!bytes)return;
  const index=JSON.parse(text.decode(bytes));
  if(index.version!==1||!valid(index.id)||!Array.isArray(index.entries)||!index.entries.length)return;
  const images=[],uids=[];
  for(const entry of index.entries){
    if(!valid(entry.uid)||!/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(entry.type)||uids.includes(entry.uid))
      throw Error("Неверный формат набора.");
    const cached=local?.uids?.indexOf(entry.uid)??-1;
    let image=local?.images[cached];
    if(!image){
      const content=await get(fileName(path,entry.uid),secret);
      if(!content?.length||content.length>71*1024*1024)throw Error("Файл стикера недоступен.");
      image=new File([content],String(entry.name||"Стикер").slice(0,128),{type:entry.type});
    }
    images.push(image);uids.push(entry.uid);
  }
  return {id:index.id,owner:link.owner,key:link.key,name:String(index.name||"Стикеры").slice(0,64),images,uids,remote:true};
}
export function collectionPath(pack){return locationFor(pack).path;}

