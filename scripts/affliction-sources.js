import {catalog} from "./affliction-catalog.js";
import {plain,recognize,kinds,defaults,saveDC,valid,bleedDC,diceOK,alchemicalHit} from "./affliction-rules.js";
import {setting} from "./affliction-engine.js";
import {fireOrigin} from "./fire-damage.js";

export const normalize=s=>String(s??"").toLowerCase().replace(/ё/g,"е").replace(/\s+/g," ").trim();
const short=s=>normalize(s).split(" / ")[0];
export const keyFor=r=>[r.pack,r.owner,r.id].filter(Boolean).join(".");
// An embedded item id is local to its actor. Some monster variants reuse ids.
const ids=new Map();
for(const r of catalog){
  if(!ids.has(r.id))ids.set(r.id,[]);
  ids.get(r.id).push(r);
}
function matchId(id,uuid="",actor=null){
  const rows=ids.get(id);
  if(!rows)return;
  if(rows.length===1)return rows[0];
  return rows.find(r=>uuid.includes(r.owner)||actor?.id===r.owner||actor?.flags?.core?.sourceId?.endsWith(r.owner))??
    rows.find(r=>short(actor?.name)===short(r.actor));
}
const corrections=()=>setting("afflictionOverrides")??[];
const corrected=c=>{
  const saved=corrections().find(x=>x.key===c.key);
  return saved?{...c,...saved,review:false,saved:true}:c;
};
export function preset(r) {
  return corrected({...r.c,key:keyFor(r),name:r.actor?r.name.split(" / ")[0]+" · "+r.actor.split(" / ")[0]:r.name});
}
export function ready(c){return valid(c)&&!c.review;}
export const templates=()=>{
  const base=Object.keys(kinds).map(kind=>({id:kind,c:defaults(kind),name:["bleed","fire"].includes(kind)?kinds[kind]:"Своё · "+kinds[kind],pack:"own"}));
  const custom=corrections().filter(c=>!catalog.some(r=>keyFor(r)===c.key)).map(c=>({id:c.key,c,pack:"saved",name:c.name}));
  return [...base,...custom,...catalog].map(r=>({...r,config:{...(r.pack==="saved"||r.pack==="own"?r.c:preset(r)),viaItem:false}}));
};
export async function readSource(c) {
  const r=catalog.find(row=>keyFor(row)===c.key);
  let item;
  if(r) {
    const pack=game.packs.get("perevod-pod-pyvo."+r.pack);
    const doc=await pack?.getDocument(r.owner||r.id);
    item=r.owner?doc?.items?.get(r.id):doc;
  }
  if(!item&&c.uuid)item=await fromUuid(c.uuid);
  if(!item)return ui.notifications.warn("Источник недоступен. Проверьте библиотеку «Перевод под пыво».");
  item.sheet.render(true);
}
function rowFor(item) {
  const uuid=item.flags?.core?.sourceId??item.uuid??"";
  const direct=matchId(item.id,item.uuid,item.actor)??matchId(uuid.split(".").at(-1),uuid,item.actor);
  if(direct)return direct;
  if(!["consumable","equipment","loot","feat","buff","attack"].includes(item.type))return;
  const found=catalog.filter(r=>short(r.name)===short(item.name)&&(!r.owner||
    item.actor?.flags?.core?.sourceId?.endsWith(r.owner)||short(item.actor?.name)===short(r.actor)));
  if(found.length===1)return found[0];
  return found.find(r=>r.owner&&r.id===item.id);
}
const patterns={
  bleed:/(?:^|[^а-яёa-z])(?:кровотечени[ея]|bleed)(?![а-яёa-z])/i,
  fire:/(?:^|[^а-яёa-z])(?:горение|поджог|загорается|burn|catch(?:es)? fire)(?![а-яёa-z])/i,
  poison:/(?:^|[^а-яёa-z])(?:яд|отравление|poison)(?![а-яёa-z])/i,
  disease:/(?:^|[^а-яёa-z])(?:болезнь|disease)(?![а-яёa-z])/i
};
function actions(item){return Array.from(item.system?.actions??[]);}
function fromItem(item,kind,r=rowFor(item),act=actions(item)[0],context=item.actor) {
  const text=item.system?.description?.value??"";
  let c=r?preset(r):{...recognize(kind,text,act,context),key:"item."+String(item.flags?.core?.sourceId||item.uuid||item.id),name:item.name};
  if(!r)c=corrected(c);
  if(!c.saved) {
    const dc=saveDC(act?.save?.dc,context);
    if(dc&&kind!=="bleed")c.dc=dc;
    if(kind==="bleed"){
      c.dc=bleedDC(context?.system?.attributes?.hd?.total);
      // The generic rule description is often identical on all monsters.
      // Use the damage of the Bleed feature, never the damage of the bite.
      const parts=act?.damage?.parts??[];
      const part=parts.find(p=>patterns.bleed.test(p.type?.custom))??
        (item.type==="feat"&&/^\s*(кровотечение|bleed)(\s*\/|$)/i.test(item.name)&&parts.length===1?parts[0]:null);
      if(part&&diceOK(part.formula)){
        c.damage=[{stat:"hp",dice:String(part.formula)}];
        c.review=false;
      }
    }
    if(!r&&kind==="bleed"&&!context)c.review=true;
    if(!r&&kind==="fire"&&!/^горение(?: |$)|^burn$/i.test(item.name))c.review=true;
  }
  return {...c,uuid:item.uuid};
}
export function alchemicalEffect(item){
  return {...corrected({...defaults("fire"),name:"Алхимический огонь",key:"alchemicalFire"}),
    alchemicalFire:true,viaItem:true,uuid:item?.uuid,fireOrigin:fireOrigin(item,item&&actions(item)[0])};
}
export function candidates(item,actionId) {
  if(!item)return [];
  const rows=actions(item);
  const act=rows.find(a=>(a._id??a.id)===actionId)??rows[0];
  if(alchemicalHit(item,act))return [{...alchemicalEffect(item),fireOrigin:fireOrigin(item,act)}];
  const found=new Map(),add=c=>found.set(c.key,c);
  const own=rowFor(item);
  if(own)add(fromItem(item,own.c.kind,own));
  const notes=[act?.effectNotes,act?.attackNotes,item.system?.effectNotes].flat(2).filter(Boolean).join(" ");
  const named=["feat","buff","attack","consumable"].includes(item.type);
  const text=plain([notes,act?.name,named?item.name:""].filter(Boolean).join(" "));
  const unsafe=!/^(?:яд|болезнь|кровотечение|горение|poison|disease|bleed|burn)$/i.test(item.name.trim())&&
    /невосприимчив|иммунитет|защита от|нейтрализац|лечение (?:яда|болезн)|снять (?:яд|болезн)|resist |immunity|remove |cure |neutralize /i.test(text);
  if(unsafe&&!own)return [];
  for(const [uuid,id] of notes.matchAll(/@(?:Compendium|UUID)\[[^\]]+\.([a-z0-9]{16})\]/gi)){
    const r=matchId(id,uuid,item.actor);
    if(r)add(preset(r));
  }
  for(const [kind,re] of Object.entries(patterns)) {
    if(!re.test(text)||[...found.values()].some(c=>c.kind===kind))continue;
    if(!own&&named&&re.test(item.name)&&item.type!=="attack") {
      const c=fromItem(item,kind,undefined,act);
      if(!c.saved&&!re.test(item.name.split(" / ")[0].split(" ")[0]))c.review=true;
      add(c);continue;
    }
    const inline=kind==="bleed"?recognize(kind,notes,act,item.actor):null;
    const related=Array.from(item.actor?.items??[]).filter(f=>f.id!==item.id&&f.type==="feat"&&re.test(f.name)&&
      !/защита от|невосприимчив|иммунитет|лечение|сопротивление/i.test(f.name));
    for(const f of related) {
      const c=fromItem(f,kind);
      if(inline&&!inline.review&&!c.saved){c.damage=inline.damage;c.review=!item.actor;}
      if(!c.saved&&!re.test(plain(notes)))c.review=true;
      add(c);
    }
    if(related.length)continue;
    const c=recognize(kind,text,act,item.actor);
    c.key="attack."+(item.flags?.core?.sourceId||item.uuid)+"."+(act?._id||"base")+"."+kind;
    c.name=kinds[kind]+" · "+item.name;
    c.uuid=item.uuid;
    // A name alone (e.g. immunity to poison) is not proof of an on-hit effect.
    if(!re.test(plain(notes))||!item.actor||/иммунитет|защита от|нейтрализац|невосприимчив/i.test(text))c.review=true;
    add(corrected(c));
  }
  return [...found.values()].map(c=>({...c,viaItem:true,...(c.kind==="fire"?{fireOrigin:fireOrigin(item,act)}:{})}));
}
export const droppedRow=data=>matchId(data.uuid?.split(".").at(-1)??data.id,data.uuid);
