import {MODULE as M,escapeHTML as esc} from "./special-materials.js";
import {saveDetails,verifiedSave} from "./blind-saves.js";
import {saves} from "./affliction-rules.js";
import {registerClock,setting,burning,effects,history,activeActors,request,act,guard} from "./affliction-engine.js";
import {installConditions,refreshConditionIcons,preserveManual,displayName,concealed,visibleStatus} from "./affliction-status.js";
import {candidates,droppedRow,ready,alchemicalEffect} from "./affliction-sources.js";

import {monitor as showMonitor,picker,targets,distribute,icons,icon,inDirectory,refreshMonitor} from "./affliction-ui.js";

function settings() {
  game.settings.register(M,"bleedRules",{scope:"world",config:true,type:String,default:"author",
    name:"Кровотечение · правила",choices:{author:"Авторский вариант",classic:"Классический вариант"},
    hint:"Авторский вариант добавляет урон при повторном попадании и испытание Стойкости в начале хода. СЛ равна 12 + половина КЗ источника с округлением вниз. При провале дополнительно наносится 1d2 урона Выносливости."});
  game.settings.register(M,"afflictionMode",{scope:"world",config:true,type:String,default:"manual",
    name:"Недуги · применение при попадании",choices:{manual:"Кнопкой в чате",auto:"Автоматически после применения урона"},
    hint:"При прямом попадании алхимическим огнём предложение потушить пламя появляется в обоих режимах. Для отслеживания времени нужен активный ГМ."});
  for(const key of ["afflictionStars","afflictionRecent","afflictionOverrides"])
    game.settings.register(M,key,{scope:key==="afflictionOverrides"?"world":"client",config:false,type:Array,default:[]});
}
function live(message) {
  const snapshot=message?.flags?.[M]?.damageSnapshot;
  if(!snapshot?.actor||!snapshot.itemId)return;
  const actor=fromUuidSync(snapshot.actor);
  const item=actor?.items?.get(snapshot.itemId);
  if(!actor||!item&&!snapshot.alchemicalFire)return;
  return {actor,item,snapshot};
}
function options(source,manual) {
  const src=live(source);
  if(!src)return;
  if(!manual&&!source.user?.isGM&&!src.actor.testUserPermission(source.user,"OWNER"))return;
  const choices=src.snapshot.alchemicalFire?[alchemicalEffect(src.item)]:candidates(src.item,src.snapshot.actionId);
  if(!choices.length)return;
  return {...src,choices};
}
const hitKey=(source,index)=>source.id+"/"+index;
function directHit(actors,config,event,choose=actors.length>1){
  if(!actors.length)return ui.notifications.warn("Выделите цель прямого попадания.");
  if(!choose)return distribute(actors,config,event);
  const options=actors.map((a,i)=>'<option value="'+i+'">'+esc(a.token?.name||a.name)+'</option>').join("");
  return new Dialog({title:"Алхимический огонь",
    content:'<p>В кого попали напрямую? От брызг цель не загорается.</p><select name="direct" style="width:100%;margin-bottom:8px">'+options+'</select>',
    buttons:{
      hit:{label:"Прямое попадание",callback:guard(html=>{
        const index=Number((html[0]??html).querySelector('[name="direct"]').value);
        if(actors[index])return distribute([actors[index]],config,event);
      })},
      cancel:{label:"Только брызги"}
    },default:"cancel"}).render(true);
}
async function afterHit(source,record,indices) {
  if(!game.user.isGM)return;
  const src=options(source,false);
  if(!src)return;
  const flask=src.choices[0].alchemicalFire;
  if(!flask&&setting("afflictionMode")!=="auto")return;
  if(flask&&(src.snapshot.attacks?.[record.index]?.healing||source.flags[M].templateWorkflow))return;
  const actors=[];
  for(const index of indices){
    const row=record.rows[index];
    if(!row||row.pending||row.error||["none","undo"].includes(row.mode))continue;
    const a=(await fromUuid(row.uuid))?.actor;
    if(a&&a.uuid===row.actorUuid)actors.push(a);
  }
  if(!actors.length||src.choices.every(c=>c.kind==="fire")&&actors.every(burning))return;
  const event=hitKey(source,record.index);
  if(flask)return directHit(actors,src.choices[0],event,record.rows.length>1);
  if(src.choices.length!==1||!ready(src.choices[0]))return picker(actors,src.choices,event,src.actor);
  await distribute(actors,src.choices[0],event);
}
function appendButton(parent,title,callback) {
  const b=document.createElement("button");
  b.type="button";b.className="pf1ru-aff-apply";b.textContent=title;
  b.addEventListener("click",ev=>{ev.preventDefault();ev.stopPropagation();guard(callback)();});
  parent.append(b);
}
function chat(message,html) {
  const root=html[0]??html;
  const ref=message.flags?.[M]?.playerSave;
  if(ref){
    if(!game.user.isGM||message.isContentVisible===false||ref.kind!=="affliction")return;
    const a=fromUuidSync(ref.uuid),roll=verifiedSave(message,a,ref);
    if(!roll)return;
    const e=effects(a).find(p=>p.id===ref.id&&p.rev===ref.rev&&p.submitted===message.id&&p.waiting&&!p.held&&!p.paused);
    const box=document.createElement("section");
    box.className="pf1ru-aff-decision";
    box.innerHTML=saveDetails(roll);
    if(e){
      box.dataset.pending=message.id;
      box.insertAdjacentHTML("afterbegin",'<strong>'+esc(e.name)+'</strong>');
      box.insertAdjacentHTML("beforeend",'<b>'+esc(saves[e.save])+' · СЛ '+e.dc+'</b><div class="aff-verdict"></div>');
      for(const [mode,label] of [["pass","Успех"],["fail","Провал"]])appendButton(box.lastElementChild,label,async()=>{
        await act(a,e.id,ref.rev,mode);
        box.querySelector(".aff-verdict")?.remove();
      });
    }
    (root.querySelector(".message-content")??root).append(box);
    return;
  }
  const info=message.flags?.[M]?.afflictionCheck;
  if(info) {
    const a=fromUuidSync(info.uuid);
    const record=history(a).find(row=>row.effectId===info.id&&row.rev===info.rev);
    const current=effects(a).find(row=>row.id===info.id)??record;
    const name=root.querySelector(".aff-name"),lines=root.querySelector(".aff-lines");
    if(current?.kind==="disease"&&!game.user.isGM){
      root.querySelector(".pf1ru-aff-report")?.remove();
      return;
    }
    if(current&&name)name.textContent=displayName(current,game.user.isGM);
    if(record&&lines&&game.user.isGM)lines.innerHTML=record.lines.map(line=>"<div>"+esc(line)+"</div>").join("");
    if(!game.user.isGM&&!lines){
      // Older reports could contain an unredacted title and free-form notes.
      if(name)name.textContent=current?displayName(current):"Недуг";
      if(!current||concealed(current)){
        for(const node of root.querySelectorAll(".pf1ru-aff-report > div:not(.aff-name)"))node.remove();
      }
    }
    const b=root.querySelector(".pf1ru-aff-roll");
    if(!b)return;
    const e=effects(a).find(row=>row.id===info.id&&row.rev===info.rev&&row.waiting&&!row.paused);
    if(!a?.isOwner||!e||e.submitted||e.held)return b.remove();
    if(game.user.isGM){b.textContent="Открыть недуг · СЛ "+e.dc;b.addEventListener("click",()=>monitor([a]));return;}
    if(e.alchemicalFire){
      const actions=document.createElement("div");
      actions.className="pf1ru-aff-roll pf1ru-flask-actions";
      b.replaceWith(actions);
      for(const [mode,label] of [["roll","Потушить"],["ground","Кататься +2"],["skip","Не тушить"]]){
        appendButton(actions,label,async()=>{
          if(actions.dataset.busy)return;
          actions.dataset.busy="1";
          try{if(await request(a,e,mode))actions.remove();}
          finally{delete actions.dataset.busy;}
        });
      }
    }else b.addEventListener("click",guard(async()=>{b.disabled=true;try{if(await request(a,e,"roll"))b.remove();}finally{b.disabled=false;}}));
    return;
  }
  const receipt=message.flags?.[M]?.damageReceipt;
  const source=receipt?game.messages.get(receipt.source):message;
  if(!source?.flags?.[M]?.damageSnapshot?.itemId)return;
  if(!game.user.isGM)return;
  const src=options(source,true);
  if(!src)return;
  const {choices}=src;
  const label=choices[0].alchemicalFire?"Прямое попадание · Горение":choices.length===1?"Применить · "+choices[0].name:"Выбрать недуг";
  if(receipt){
    root.querySelectorAll(".pf1ru-damage-target").forEach((el,i)=>{
      const row=receipt.rows[i];
      if(!row||row.pending||row.error||["undo","none"].includes(row.mode))return;
      appendButton(el,label,async()=>{
        const a=(await fromUuid(row.uuid))?.actor;
        if(!a||a.uuid!==row.actorUuid)throw Error("Получатель отсутствует.");
        if(choices[0].alchemicalFire)return distribute([a],choices[0],hitKey(source,receipt.index));
        picker([a],choices,hitKey(source,receipt.index),src.actor);
      });
    });
  }else{
    const applyHit=index=>choices[0].alchemicalFire?directHit(targets(),choices[0],hitKey(source,index)):
      picker(targets(),choices,hitKey(source,index),src.actor);
    const blocks=root.querySelectorAll(".chat-attack[data-index]");
    if(!blocks.length)appendButton(root.querySelector(".message-content")??root,label,()=>applyHit(0));
    else for(const block of blocks){
      const index=Number(block.dataset.index);
      if(src.snapshot.attacks[index]?.healing)continue;
      const area=document.createElement("div");
      block.after(area);
      appendButton(area,label,()=>applyHit(index));
    }
  }
}
function drop(canvas,data) {
  if(!game.user.isGM||data.type!=="Item")return;
  const token=canvas.tokens.placeables.find(t=>t.actor&&t.bounds.contains(data.x,data.y));
  if(!token)return;
  const known=droppedRow(data);
  const local=!known&&data.uuid&&!data.uuid.startsWith("Compendium.")?fromUuidSync(data.uuid):null;
  if(!known&&(!local||!candidates(local).length))return;
  guard(async()=>{
    const item=local??await Item.implementation.fromDropData(data);
    const choices=candidates(item);
    const add=()=>token.actor.sheet._onDropItem(new Event("drop"),data);
    if(!choices.length)return add();
    new Dialog({title:token.name,content:"<p>"+esc(item.name)+"</p>",buttons:{
      apply:{label:"Применить недуг",callback:()=>picker([token.actor],choices,"",item.actor)},
      item:{label:"Добавить в лист",callback:guard(add)},cancel:{label:"Отмена"}
    }}).render(true);
  })();
  return false;
}
let seen,reader,resize;
const exposureCount=a=>Number(a.flags?.[M]?.exposures)||0;
function readState(){
  const key=[M,"seen",game.world?.id,game.user.id].join("/");
  if(reader!==key){
    reader=key;
    try{seen=JSON.parse(localStorage.getItem(key))||{};}catch{seen={};}
  }
  return seen;
}
const unreadCount=a=>Math.max(0,exposureCount(a)-(readState()[a.uuid]||0));
function markRead(actors){
  const read=readState();
  for(const a of actors)read[a.uuid]=exposureCount(a);
  try{localStorage.setItem(reader,JSON.stringify(read));}catch{/* Session-only if storage is disabled. */}
  refreshBadge();
  refreshMonitor();
}
function monitor(list,recent=[]){
  return showMonitor(list,recent,game.user.isGM?{unreadCount,markRead}:null);
}
function notices(){
  const unread=[],kinds=new Set();
  let count=0;
  for(const a of activeActors(true)){
    if(game.user.isGM&&!inDirectory(a))continue;
    const diff=unreadCount(a);
    if(diff){count+=diff;unread.push(a);}
    if(!game.user.isGM)for(const e of effects(a))if(icons[e.kind]&&visibleStatus(e))kinds.add(e.kind);
  }
  return {count,unread,kinds:[...kinds]};
}
function refreshBadge(){
  const button=globalThis.document?.querySelector?.("#hotbar .pf1ru-aff-hotbar");
  if(!button)return;
  const {count,kinds}=notices();
  button.innerHTML='<i class="fas fa-heart-pulse"></i>'+
    (count?'<span class="pf1ru-aff-count">'+count+'</span>':"")+
    (kinds.length?'<span class="pf1ru-aff-symbols">'+kinds.map(icon).join("")+'</span>':"");
  button.title="Недуги и ранения"+(count?" · Новых воздействий "+count:"");
  button.setAttribute("aria-label",button.title);
}
function hotbar(app,html){
  const bar=html[0]??html;
  if(bar.querySelector(".pf1ru-aff-hotbar"))return;
  const button=document.createElement("button");
  button.type="button";button.className="pf1ru-aff-hotbar";
  button.addEventListener("click",ev=>{
    ev.stopPropagation();
    const selected=targets(),{unread}=notices();
    monitor(selected,unread);
    if(!game.user.isGM)markRead(selected.length?selected:unread);
  });
  if(getComputedStyle(bar).position==="static")bar.style.position="relative";
  bar.append(button);
  // A GM macro-folder button can make the controls wider than --hotbar-width.
  const align=()=>{
    if(!bar.isConnected)return;
    if(getComputedStyle(bar).position==="static")bar.style.position="relative";
    const controls=[...bar.querySelectorAll(":scope > :not(.pf1ru-aff-hotbar), .bar-controls, #macro-list")];
    const rect=bar.getBoundingClientRect(),scale=rect.width/bar.offsetWidth||1;
    const right=Math.max(rect.right,...controls.map(el=>el.getBoundingClientRect().right));
    button.style.left=Math.ceil((right-rect.left)/scale+10)+"px";
    refreshBadge();
  };
  resize?.disconnect();
  resize=new ResizeObserver(align);
  for(const el of [bar,...bar.querySelectorAll(":scope > :not(.pf1ru-aff-hotbar), .bar-controls, #macro-list")])resize.observe(el);
  align();
}
function refresh(a){
  refreshMonitor();
  refreshBadge();
  for(const b of document.querySelectorAll(".pf1ru-aff-roll")){
    const info=game.messages.get(b.closest("[data-message-id]")?.dataset.messageId)?.flags?.[M]?.afflictionCheck;
    if(info?.uuid===a.uuid&&!effects(a).some(e=>e.rev===info.rev&&e.waiting&&!e.submitted))b.remove();
  }
  for(const box of document.querySelectorAll(".pf1ru-aff-decision[data-pending]")){
    const ref=game.messages.get(box.dataset.pending)?.flags?.[M]?.playerSave;
    if(ref?.uuid===a.uuid&&!effects(a).some(e=>e.rev===ref.rev&&e.waiting&&!e.held))box.querySelector(".aff-verdict")?.remove();
  }
}
Hooks.on("init",()=>{
  if(game.system.id!=="pf1")return;
  settings();registerClock();
  Hooks.on("setup",installConditions);
  Hooks.on("ready",installConditions);
  Hooks.on("pf1PrepareDerivedActorData",refreshConditionIcons);
  Hooks.on("preUpdateActor",preserveManual);
  Hooks.on("renderHotbar",hotbar);
  for(const event of ["ready","canvasReady","deleteActor","deleteToken","updateUser"])Hooks.on(event,refreshBadge);
  for(const event of ["createActor","deleteActor","deleteToken","updateUser","createUser","deleteUser"])Hooks.on(event,refreshMonitor);
  Hooks.on("updateToken",(_token,change)=>{if(change.delta||change.actorLink!==undefined){refreshBadge();refreshMonitor();}});
  Hooks.on("getActorSheetHeaderButtons",(app,buttons)=>{
    if(app.actor?.isOwner&&!app.actor.pack)buttons.unshift({class:"pf1ru-afflictions",label:"Недуги",icon:"fas fa-heart-pulse",onclick:()=>monitor([app.actor])});
  });
  Hooks.on("getItemSheetHeaderButtons",(app,buttons)=>{
    if(!game.user.isGM||!app.item)return;
    const choices=candidates(app.item);
    if(choices.length)buttons.unshift({class:"pf1ru-afflictions",label:"Применить",icon:"fas fa-heart-pulse",onclick:()=>picker(targets(),choices,"",app.item.actor)});
  });
  Hooks.on("updateActor",(a,changed)=>{
    const flags=changed.flags?.[M];
    if(flags?.afflictions||flags?.afflictionLog||flags?.exposures)refresh(a);
    else if(changed.name||changed.img||changed.ownership||changed.flags?.["pf1e-party-folder"]){refreshMonitor();refreshBadge();}
  });
  Hooks.on("updateWorldTime",refreshMonitor);
  Hooks.on("renderChatMessage",chat);
  Hooks.on("dropCanvasData",drop);
  Hooks.on("pf1ruDamageApplied",guard(afterHit));
  Hooks.on("pf1ruMagicHealing",guard(async a=>{
    for(const e of effects(a).filter(e=>e.kind==="bleed"))await act(a,e.id,e.rev,"magic");
  }));
});
