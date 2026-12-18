import {resistanceEntries,resistanceFor} from "./damage-rules.js";
import {registerWardEditor, resolveSpell, targets, isPool} from "./ward-editor.js";
const MODULE = "pf1e-ru-improvements";

function currentPool(item,config,actor=item.actor) {
  const saved=actor?.flags?.[MODULE]?.wardPools?.[item.id];
  const activation=config.activation ?? "initial";
  const balance=saved?.activation===activation ? saved.value : config.initial;
  return Number.isFinite(balance) ? Math.max(0,Math.min(config.value,balance)) : config.value;
}

registerWardEditor(currentPool);

// A deliberately set starting balance survives the first activation. Recasts refill.
Hooks.on("preUpdateItem",(item,change)=>{
  if(item.type!=="buff" || !item.flags?.[MODULE]?.ward?.enabled)return;
  const next=change.system?.active ?? change["system.active"];
  if(typeof next!=="boolean" || item.system.active===next)return;
  const path="flags."+MODULE+".ward.";
  foundry.utils.setProperty(change,path+"activation",foundry.utils.randomID());
  if(!next)foundry.utils.setProperty(change,path+"initial",null);
});

export function activeWards(actor){
  const wards=[];
  for(const item of actor.items ?? []){
    const config=item.flags?.[MODULE]?.ward;
    if(item.type!=="buff" || !item.system.active || !config?.enabled)continue;
    const spell=resolveSpell(config);
    if(!spell || !Number.isSafeInteger(config.value) || config.value<1 || (spell.energy && !Object.hasOwn(spell.energy,config.energy)))continue;
    const max=config.value,activation=config.activation ?? "initial";
    const current=currentPool(item,config,actor);
    wards.push({...spell,id:item.id,activation,max,current,energy:spell.energy?config.energy:null});
  }
  return wards;
}

// Apply temporary defenses to the damage snapshot, never to the editable base traits.
export function addWardTraits(traits,wards){
  function add(key,entry){
    const original=traits[key];
    const value=Array.isArray(original?.value)?original.value:[];
    if(value.some(v=>JSON.stringify(v)===JSON.stringify(entry)))return;
    traits[key]={custom:typeof original==="string"?original:original?.custom ?? "",value:[...value,entry]};
  }
  for(const w of wards){
    if(w.kind==="resist"){
      traits.wardBonus ??= {};
      traits.wardBonus[w.energy]=(traits.wardBonus[w.energy] ?? 0)+w.max;
    }
    if(w.kind==="half")(traits.halfTypes ??= []).push(w.energy);
    if(w.kind==="vulnerable")add("dv",w.energy);
    if(w.kind==="immune")add("di",w.energy);
    if(w.kind==="dr" || w.dr)add("dr",{amount:w.kind==="resist"?w.dr:w.max,types:["magic"],operator:true});
  }
}
Hooks.on("renderActorSheet",(sheet,html)=>{
  const actor=sheet.actor ?? sheet.object;
  if(game.system.id!=="pf1" || !actor?.items)return;
  const root=html[0] ?? html;
  function tag(key,text,spell){
    for(const label of root.querySelectorAll('label[for="system.traits.'+key+'.value"],label[for="system.traits.'+key+'"]')){
      const group=label.closest(".form-group") ?? label.closest(["di","dv"].includes(key)?".tooltip":"li.attribute");
      const list=group?.querySelector(group.matches("li.attribute")?".resistance-list":".traits-list");
      if(!list)continue;
      if(!list.children.length)list.textContent="";
      const node=document.createElement("li");
      node.className="tag pf1ru-ward-tag";
      node.textContent=text;
      node.title=spell;
      group.classList.remove("inactive");
      list.append(node);
    }
  }
  const active=activeWards(actor);
  const bonus={};
  for(const w of active){
    if(w.kind==="resist")bonus[w.energy]=(bonus[w.energy] ?? 0)+w.max;
    if(w.kind==="immune")tag("di",w.energy==="precision"?"Точный урон":targets[w.energy],w.name);
    if(w.kind==="vulnerable")tag("dv",targets[w.energy],w.name);
    if(w.kind==="half")tag("eres",targets[w.energy]+" × ½",w.name);
    if(w.kind==="dr" || w.dr)tag("dr",(w.kind==="resist"?w.dr:w.max)+"/магия",w.name);
  }
  if(!Object.keys(bonus).length)return;
  let base;
  try {base=resistanceEntries(actor.system.traits?.eres,"energy");} catch {base=null;}
  for(const type of Object.keys(bonus)){
    const total=base?resistanceFor(base,type,bonus):"+"+bonus[type];
    tag("eres",targets[type]+" "+total+(base?" (итого)":""),active.filter(w=>w.kind==="resist" && w.energy===type).map(w=>w.name+" +"+w.max).join(", "));
  }
});

export function pools(actor){
  return activeWards(actor).filter(isPool).map(({id,activation,kind,energy,name,current,max,limit,bypass,ranged})=>
    ({id,activation,kind,energy,name,current,max,limit,bypass,ranged}));
}
export function poolChanges(actor,original=[],previous={},next={}){
  const live=pools(actor);
  const changes={};
  for(const ward of original){
    const used=previous[ward.id] ?? 0,spend=next[ward.id] ?? 0;
    if(!used && !spend)continue;
    const actual=live.find(w=>w.id===ward.id);
    if(!actual || actual.activation!==ward.activation || actual.current!==ward.current-used)
      throw new Error("Запас щита уже изменился. Проверьте защиту перед повторным списанием.");
    if(used!==spend)changes["flags."+MODULE+".wardPools."+ward.id]={activation:ward.activation,value:ward.current-spend};
  }
  return changes;
}
const hues={fire:"#ed352c",cold:"#51d9ff",water:"#40bfff",electric:"#ffdf25",earth:"#55bb49",acid:"#74e436",sonic:"#17bfdb",stone:"#a46a40",force:"#ae7deb",positive:"#faec70",negative:"#9777c9"};
const symbols={fire:"ra ra-fire",cold:"ra ra-frost-emblem",electric:"ra ra-lightning-bolt",acid:"ra ra-acid",sonic:"ra ra-horn-call",water:"fas fa-droplet",earth:"fas fa-mountain",arrows:"fas fa-feather"};
function shieldIcon(label,ward){
  const type=ward.energy ?? (ward.ranged?"arrows":ward.kind==="wave"?"water":"stone");
  const entry=globalThis.pf1?.registry?.damageTypes?.get(type);
  const hue=hues[type] ?? "#a9bacc";
  label.style.setProperty("--ward-color",hue);
  if(type==="stone"){
    const icon=document.createElement("span");
    icon.innerHTML='<svg width="30" height="30" viewBox="0 0 32 32" fill="#d89a64" stroke="#38251a" stroke-width="1.2" stroke-linejoin="round"><path d="M3 9 10 3 19 5 20 12 12 15 3 13Z"/><path d="M19 5 24 4 30 11 28 17 20 12Z" fill="#f3bf85"/><path d="M3 13 12 15 14 23 7 26 1 21Z" fill="#b57546"/><path d="M12 15 20 12 28 17 22 24 14 23Z"/><path d="M7 26 14 23 22 24 28 17 30 23 23 29 11 30Z" fill="#935930"/></svg>';
    return icon;
  }
  if(!entry?.icon && entry?.img){
    const img=document.createElement("img");
    img.src=entry.img;img.alt=targets[type]??ward.name;
    return img;
  }
  const icon=document.createElement("i");
  icon.className=entry?.icon || symbols[type] || "fas fa-shield-alt";
  icon.style.color=entry?.color || hue;
  return icon;
}
function renderPools(hud,html){
  const actor=hud.object?.actor;
  if(game.system.id!=="pf1" || !actor?.isOwner)return;
  const middle=(html[0] ?? html).querySelector(".col.middle");
  if(!middle)return;
  middle.querySelector(".pf1ru-token-wards")?.remove();
  const active=pools(actor);
  if(!active.length)return;
  const panel=document.createElement("div");
  panel.className="pf1ru-token-wards";
  panel.classList.toggle("has-bar2",Boolean(middle.querySelector(".bar2 input")));
  if(active.length>1){
    panel.classList.add("compact");
    panel.style.setProperty("--ward-columns",Math.min(active.length,3));
  }
  for(const w of active){
    const label=document.createElement("label");
    const icon=shieldIcon(label,w);
    label.title=w.name+(w.energy?" · "+targets[w.energy]:"")+" · Введите остаток или изменение со знаком + или −";
    const input=document.createElement("input");
    input.type="text";input.value=w.current;input.setAttribute("aria-label",label.title);
    const max=document.createElement("small");
    max.textContent="/ "+w.max;
    input.addEventListener("focus",()=>input.select());
    input.addEventListener("keydown",event=>{
      event.stopPropagation();
      if(event.key==="Enter"){event.preventDefault();input.blur();}
      if(event.key==="Escape"){input.value=w.current;input.blur();}
    });
    input.addEventListener("change",async event=>{
      event.stopPropagation();
      const raw=input.value.trim().replace("−","-");
      if(!/^[+-]?\d+$/.test(raw)){input.value=w.current;return;}
      const value=Math.max(0,Math.min(w.max,Number(raw)+(/^[+-]/.test(raw)?w.current:0)));
      const live=pools(actor).find(p=>p.id===w.id);
      if(!live || live.activation!==w.activation || live.current!==w.current){hud.render();return;}
      input.disabled=true;
      try{
        await actor.update({["flags."+MODULE+".wardPools."+w.id]:{activation:w.activation,value}});
        w.current=value;
      }catch(error){ui.notifications.warn(error.message);}
      finally{input.value=w.current;input.disabled=false;}
    });
    label.append(icon,input,max);
    panel.append(label);
  }
  middle.append(panel);
}
Hooks.on("renderTokenHUD",renderPools);
function refreshHud(actor){
  const hud=globalThis.canvas?.hud?.token ?? globalThis.canvas?.tokens?.hud;
  if(actor && hud?.object?.actor?.uuid===actor.uuid && hud.rendered)hud.render();
}
Hooks.on("updateActor",(actor,change)=>{
  const changed=change.flags?.[MODULE]?.wardPools;
  if(!changed)return;
  refreshHud(actor);
  for(const id of Object.keys(changed)){
    const item=actor.items?.get?.(id);
    for(const app of Object.values(item?.apps ?? {})){
      if(app.rendered && app.element?.[0]?.querySelector(".pf1ru-wards"))app.render(false);
    }
  }
});
for(const event of ["createItem","updateItem","deleteItem"])Hooks.on(event,item=>{
  if(item.type==="buff")refreshHud(item.actor);
});
