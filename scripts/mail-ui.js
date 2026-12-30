import {rollBlock} from "./mail-dice.js";
import {expandSticker,isReference} from "./mail-sticker-store.js";
import { category, unpack, cachePreview } from "./mail-files.js";
export const tones = { soft:"Мягкий колокольчик", drop:"Капля", wood:"Деревянный щелчок", sao:"SAO · кристалл", native:"Сигнал Foundry" };
import {emojis,picture,illustrate,emojiButtons} from "./mail-emoji.js";
export {emojis,emojiButtons};
export const esc = text => String(text ?? "").replace(/[<>&"']/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&#39;"}[c]));
function formatted(text) {
  // Escape every literal before introducing the two allowed inline elements.
  return illustrate(esc(text)).replace(/\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g,
    (_,both,bold,italic)=>both ? "<strong><em>"+both+"</em></strong>" : bold ? "<strong>"+bold+"</strong>" : "<em>"+italic+"</em>");
}
export function avatar(src, color="", cls="") {
  const valid = typeof src === "string" && !/^\s*(?:javascript|data:(?!image\/(?:png|jpeg|webp|gif);))/i.test(src);
  return '<img class="mail-avatar '+cls+'" alt="" src="'+esc(valid && src || "icons/svg/mystery-man.svg")+'" style="border-color:'+(/^#[\da-f]{3,8}$/i.test(color)?color:"#888")+'">';
}
export function who(row) {
  const user=game.users.get(row.from);
  return row.persona ?? {name:user?.name ?? "Игрок", img:user?.avatar};
}
export function summary(row) {
  return (row?.body || row?.dice?.[0]?.name || row?.attachment?.name || "Сообщение").slice(0,120);
}
export function picker(people,title="Кому переслать?") {
  return new Promise(resolve => {
    const content='<div class="mail-destinations"><input type="search" placeholder="Найти собеседника">'+people.map(u=>'<button type="button" data-peer="'+esc(u.id)+'">'+avatar(u.avatar,u.color?.toString())+esc(u.name)+'</button>').join("")+'</div>';
    const dialog=new Dialog({title,content,buttons:{cancel:{label:"Отмена"}},render:html=>{
      const root=html[0]??html,options=root.querySelectorAll("[data-peer]");
      root.querySelector("input").oninput=e=>{for(const b of options)b.hidden=!b.textContent.toLowerCase().includes(e.target.value.trim().toLowerCase());};
      options.forEach(b=>b.onclick=()=>{resolve(b.dataset.peer);dialog.close();});
    },close:()=>resolve(null)});
    dialog.render(true);
  });
}
const mediaCache = new Map();
export function releaseMedia(key) {
  if (mediaCache.has(key)) URL.revokeObjectURL(mediaCache.get(key).url);
  mediaCache.delete(key);
}
export function clearMedia() { for (const key of mediaCache.keys()) releaseMedia(key); }
export function attachmentBlob(row) {
  return mediaCache.get(row.key)?.blob ?? unpack(row.attachment);
}
export async function fetchBlob(row){
  return mediaCache.get(row.key)?.blob ?? unpack(await expandSticker(row.attachment));
}
// Load only visible messages and the next screen. Leave the journal untouched.
const loading=[];
let inFlight=0;
function pump(){
  while(loading.length&&inFlight<3){
    const node=loading.shift();
    if(!node.isConnected)continue;
    inFlight++;
    loadMedia(node).finally(()=>{inFlight--;pump();});
  }
}
async function loadMedia(node){
  const row=node._row;
  try{
    const blob=await fetchBlob(row);
    if(!node.isConnected)return;
    const history=node.closest("ol");
    const bottom=history&&history.scrollHeight-history.scrollTop-history.clientHeight<4;
    if(!mediaCache.has(row.key))mediaCache.set(row.key,{blob,url:URL.createObjectURL(blob)});
    const container=node.parentElement;
    node.outerHTML=media(row);
    if(bottom){
      history.scrollTop=history.scrollHeight;
      const pos=history.scrollTop;
      container.querySelector("img[loading]")?.addEventListener("load",()=>{
        if(Math.abs(history.scrollTop-pos)<4)history.scrollTop=history.scrollHeight;
      },{once:true});
    }
  }catch{
    node.textContent="Повторить загрузку";
    node.disabled=false;
  }
}
export function attachMedia(li,row){
  const node=li.querySelector("[data-load-media]");
  if(!node)return;
  node._row=row;
  const start=()=>{
    li._mediaObserver?.disconnect();
    node.disabled=true;
    node.textContent="Загрузка…";
    loading.push(node);pump();
  };
  node.onclick=start;
  if(!globalThis.IntersectionObserver)return start();
  li._mediaObserver=new IntersectionObserver(entries=>{
    if(entries.some(entry=>entry.isIntersecting))start();
  },{root:li.closest("ol"),rootMargin:"450px"});
  li._mediaObserver.observe(node);
}
export function voiceTime(seconds){
  const total=Number.isFinite(seconds)?Math.max(0,Math.floor(seconds)):0;
  return Math.floor(total/60)+":"+String(total%60).padStart(2,"0");
}
function media(row) {
  const file=row.attachment;
  if (!file) return "";
  if (row.pending || !file.data) return '<small>'+esc(file.name)+'</small>';
  if(isReference(file.data)&&!mediaCache.has(row.key))
    return '<button type="button" data-load-media>'+esc(file.name||"Загрузить")+'</button>';
  if (!mediaCache.has(row.key)) {
    try {
      const blob=unpack(file);
      mediaCache.set(row.key,{blob,url:URL.createObjectURL(blob)});
      if (category(file)==="image") cachePreview(row.id,blob);
    } catch {return '<small>Не удалось открыть вложение</small>';}
  }
  const url=esc(mediaCache.get(row.key).url), kind=category(file);
  if (kind==="image" && file.sticker) return '<button type="button" class="mail-sticker" data-act="preview"><img draggable="false" loading="lazy" src="'+url+'" alt="'+esc(file.name)+'"></button>';
  let preview="";
  if (kind==="image") preview='<button type="button" class="mail-image" data-act="preview"><img loading="lazy" src="'+url+'" alt="'+esc(file.name)+'"></button>';
  if (kind==="audio" || kind==="video") preview='<'+kind+' controls preload="none" src="'+url+'"></'+kind+'>';
  if(kind==="audio" && file.voice){
    const duration=Number.isFinite(file.duration)?file.duration:0;
    return '<div class="mail-voice-player" data-duration="'+duration+'"><audio preload="metadata" src="'+url+'"></audio>'+
      '<button type="button" data-act="playVoice" aria-label="Воспроизвести голосовое сообщение"><i class="fas fa-play"></i></button>'+
      '<input type="range" data-voice-seek aria-label="Позиция воспроизведения" min="0" max="'+(duration||1)+'" step="0.05" value="0" '+(duration?"":"disabled")+'>'+
      '<time>'+voiceTime(duration)+'</time><button type="button" data-act="download" title="Скачать голосовое сообщение" aria-label="Скачать голосовое сообщение"><i class="fas fa-download"></i></button></div>'+
      '<div class="mail-voice-text"><button type="button" class="mail-transcribe" data-act="transcribe">Расшифровать</button></div>';
  }
  return preview+'<button type="button" class="mail-download" data-act="download" title="Скачать файл" aria-label="Скачать файл «'+esc(file.name)+'»"><i class="fas fa-download" aria-hidden="true"></i> '+esc(file.name)+'</button>';
}
export function showTranscript(container,words){
  if(!container || !Array.isArray(words) || container._words===words)return;
  const tokens=words.filter(w=>typeof w?.word==="string" && Number.isFinite(w.start) && Number.isFinite(w.end))
    .map(w=>'<button type="button" data-word-start="'+w.start+'" data-word-end="'+w.end+'">'+esc(w.word)+'</button>');
  container.innerHTML='<details class="mail-transcript" open><summary>Расшифровка</summary><div>'+(tokens.join(" ") || "Речь не распознана.")+'</div></details>';
  container._words=words;
}
// A buttonless v11 Dialog otherwise tries to submit a missing default on Enter.
class MailImageViewer extends Dialog {
  _onKeyDown(event) {
    if(ui.activeWindow!==this)return;
    if(event.key==="Escape")return super._onKeyDown(event);
    if(event.key==="Tab" && !this.element[0].contains(document.activeElement)){
      event.preventDefault();this.element[0].querySelector(".mail-image-stage")?.focus();
    }
  }
}
export function preview(row) {
  const url=URL.createObjectURL(attachmentBlob(row));
  let observer;
  new MailImageViewer({
    title:esc(row.attachment.name), buttons:{},
    content:'<div class="mail-image-stage" tabindex="0"><img draggable="false" class="mail-enlarged" src="'+esc(url)+'" alt="'+esc(row.attachment.name)+'"></div>',
    render:html=>{
      const stage=html[0].querySelector(".mail-image-stage"),img=stage.firstElementChild;
      if(row.attachment.sticker)stage.addEventListener("contextmenu",event=>event.preventDefault());
      let scale=1, x=0, y=0, drag;
      function draw() {
        const clamp=(offset,length)=>scale<1 ? length*(1-scale)/2 : Math.max(length*(1-scale),Math.min(0,offset));
        x=clamp(x,stage.clientWidth);y=clamp(y,stage.clientHeight);
        img.style.transform="translate("+x+"px,"+y+"px) scale("+scale+")";
        stage.style.cursor=scale>1 ? (drag?"grabbing":"grab") : "zoom-in";
      }
      stage.addEventListener("wheel",e=>{
        e.preventDefault();e.stopPropagation();
        const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?stage.clientHeight:1);
        const next=Math.max(.25,Math.min(8,scale*Math.exp(-Math.max(-180,Math.min(180,delta))*.002)));
        const rect=stage.getBoundingClientRect(),px=e.clientX-rect.left,py=e.clientY-rect.top;
        x=px-(px-x)*next/scale;y=py-(py-y)*next/scale;scale=next;draw();
      },{passive:false});
      stage.onpointerdown=e=>{
        if(scale<=1 || e.button!==0)return;
        drag={id:e.pointerId,x:e.clientX-x,y:e.clientY-y};stage.setPointerCapture(e.pointerId);draw();
      };
      stage.onpointermove=e=>{if(drag?.id===e.pointerId){x=e.clientX-drag.x;y=e.clientY-drag.y;draw();}};
      stage.onlostpointercapture=()=>{drag=null;draw();};
      observer?.disconnect();
      observer=new ResizeObserver(()=>draw());
      observer.observe(stage);
    },
    close:()=>{observer?.disconnect();URL.revokeObjectURL(url);}
  },{classes:["dialog","pf1ru-mail-viewer"],width:Math.min(innerWidth-32,760),height:Math.min(innerHeight-48,600),resizable:true}).render(true);
}
export function bubble(row, all) {
  const author=who(row), owner=game.users.get(row.from), own=row.from===game.user.id;
  const target=row.reply && all.get(row.reply);
  const quote=target ? '<button type="button" class="mail-quote" data-act="jump" data-ref="'+esc(row.reply)+'"><b>'+esc(who(target).name)+'</b> '+esc(row.quote || summary(target))+'</button>' : "";
  const source=typeof row.forward==="string"?{name:row.forward}:row.forward;
  const portrait=source && (source.img || game.actors?.get?.(source.actor)?.img ||
    game.users.get(source.user)?.avatar || game.users.find(u=>u.name===source.name)?.avatar ||
    game.actors?.find(a=>a.name===source.name)?.img);
  const forward=source ? '<small class="mail-source">'+avatar(portrait)+'Переслано от '+esc(source.name)+'</small>' : "";
  const counts=new Map();
  for (const emoji of Object.values(row.reactions??{})) if(emojis.includes(emoji)) counts.set(emoji,(counts.get(emoji)||0)+1);
  const reactions=[...counts].map(([e,n])=>'<button type="button" data-reaction="'+e+'" aria-pressed="'+(row.reactions?.[game.user.id]===e)+'">'+picture(e)+' '+n+'</button>').join("");
  const stamp=new Date(row.time).toLocaleString("ru",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  const status=(row.edited?'<small>Изменено</small> ':"")+(row.pending ? '<small>'+(row.overLimit?"Ожидает увеличения лимита вложений":"Ожидает отправки")+'</small>' : own ? '<span class="mail-check '+(row.read?"read":"")+'" title="'+(row.read?"Прочитано":"Отправлено")+'" aria-label="'+(row.read?"Прочитано":"Отправлено")+'">'+(row.read?"✓✓":"✓")+'</span>' : "");
  return avatar(author.img,owner?.color?.toString())+'<div class="mail-bubble"><header><strong>'+esc(author.name)+'</strong><time>'+esc(stamp)+'</time>'+(row.pinned?'<i class="fas fa-thumbtack" title="Закреплено"></i>':"")+
    '</header>'+forward+quote+
    (row.dice?rollBlock(row,esc):"")+(row.body?'<p>'+formatted(row.body)+'</p>':"")+media(row)+(reactions?'<div class="mail-reactions">'+reactions+'</div>':"")+(status?'<footer>'+status+'</footer>':"")+'</div>';
}
export function messageActions(row, selection) {
  const options = [["reply","fa-reply","Ответить"]];
  if (selection) options.push(["quote","fa-quote-left","Цитировать выделенное"]);
  if (row.body) options.push(["copy","fa-copy",selection ? "Копировать выделенное" : "Копировать текст"]);
  options.push(["forward","fa-share","Переслать"],["react","fa-smile","Реакция"],
    ["pin","fa-thumbtack",row.pinned?"Открепить":"Закрепить"],["select","fa-check-circle","Выделить сообщение"]);
  if(row.attachment?.sticker)
    options.push(["addStickerSet","fa-folder-plus","Добавить коллекцию"]);
  if(row.from===game.user.id){
    if(!row.dice&&!row.attachment?.sticker)options.push(["edit","fa-pen","Изменить"]);
    options.push(["delete","fa-trash","Удалить у всех"]);
  }
  return options.map(([id,icon,label])=>'<button type="button" data-act="'+id+'"><i class="fas '+icon+'"></i>'+label+'</button>').join("");
}
// Each mask owns a different subset of the original pixels. At rest the layers
// line up exactly, then drift apart without taking a screenshot of the canvas.
let dustMasks;
export async function scatterLetter(li) {
  const rect=li.getBoundingClientRect(),list=li.parentElement,viewport=list.getBoundingClientRect();
  if(!rect.width || rect.bottom<=viewport.top || rect.top>=viewport.bottom ||
    matchMedia("(prefers-reduced-motion: reduce)").matches || list.querySelectorAll(".vanishing").length>=6)return;
  dustMasks ??= makeDustMasks();
  const original=[...li.children];
  const animations=[];
  li.classList.add("vanishing");
  li.inert=true;
  for(const [i,mask] of dustMasks.entries()){
    const layer=document.createElement("div");
    layer.className="mail-fragment";
    layer.setAttribute("aria-hidden","true");
    layer.style.webkitMaskImage=mask;
    for(const node of original)layer.append(node.cloneNode(true));
    for(const player of layer.querySelectorAll("audio,video")){
      // Avoid loading a second player per fragment.
      const box=li.querySelector(player.localName).getBoundingClientRect();
      const placeholder=document.createElement("div");
      placeholder.style.cssText="background:#464646;width:"+box.width+"px;height:"+box.height+"px";
      player.replaceWith(placeholder);
    }
    li.append(layer);
    const dx=8+Math.random()*32,dy=-3-Math.random()*22;
    animations.push(layer.animate([{opacity:1,transform:"translate(0,0)"},{opacity:0,transform:"translate("+dx+"px,"+dy+"px)"}],
      {duration:330+i*19,delay:i*8,easing:"ease-out",fill:"both"}).finished);
  }
  await Promise.allSettled(animations);
}
function makeDustMasks() {
  const paths=Array.from({length:8},()=>"");
  for(let y=0;y<32;y+=2)for(let x=0;x<32;x+=2){
    paths[Math.floor(Math.random()*paths.length)]+="M"+x+" "+y+"h2v2h-2z";
  }
  return paths.map(path=>'url("data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="white" d="'+path+'"/></svg>')+'")');
}
export function positionLauncher(button, state, size) {
  const dim=Math.min(100,Math.max(32,Number(size)||52));
  button.style.setProperty("--mail-size",dim+"px");
  let {x, y} = state.position ?? {};
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    const bar = document.getElementById("hotbar")?.getBoundingClientRect();
    const sidebar = document.getElementById("sidebar")?.getBoundingClientRect();
    const right = sidebar?.width ? sidebar.left : innerWidth;
    const fps=document.getElementById("fps")?.getBoundingClientRect();
    x=right-dim-18;
    y=Math.min(innerHeight-48,fps?.height?fps.top-6:innerHeight)-dim;
    if(bar?.width && x<bar.right+60 && y+dim>bar.top-8)y=bar.top-dim-8;
  }
  button.style.left = Math.max(0, Math.min(innerWidth - dim, x)) + "px";
  button.style.top = Math.max(0, Math.min(innerHeight - dim, y)) + "px";
}
export function dragLauncher(button,state,save,locked) {
  let drag, skipClick=false;
  button.addEventListener("pointerdown",e=>{
    if (e.button!==0 || locked()) return;
    const rect=button.getBoundingClientRect();
    drag={x:e.clientX,y:e.clientY,dx:e.clientX-rect.left,dy:e.clientY-rect.top};
    button.setPointerCapture(e.pointerId);
  });
  button.addEventListener("pointermove",e=>{
    if (!drag || (!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)) return;
    drag.moved=true;
    state.position={x:e.clientX-drag.dx,y:e.clientY-drag.dy};
    positionLauncher(button,state,button.offsetWidth);
  });
  const finish=()=>{if(drag?.moved){save();skipClick=true;setTimeout(()=>skipClick=false,0);}drag=null;};
  button.addEventListener("pointerup",finish);
  button.addEventListener("pointercancel",finish);
  button.addEventListener("click",e=>{if(skipClick){e.preventDefault();e.stopImmediatePropagation();}},true);
}
