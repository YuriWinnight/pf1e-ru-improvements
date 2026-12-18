import {MODULE as M,escapeHTML as esc} from "./special-materials.js";
import {saves,groundBonus} from "./affliction-rules.js";

const pending=new Set();
export const openSaves=()=>game.settings.get(M,"publicPlayerSaves")!==false;
const invitedMode=(kind,user)=>!user.isGM&&openSaves()&&kind!=="disease"?"publicroll":afflictionMode(kind);
export function owners(actor){
  return game.users.filter(u=>u.active&&!u.isGM&&actor.testUserPermission?.(u,"OWNER"));
}
export function readSave(message){
  let roll=message?.rolls?.[0];
  if(typeof roll==="string")roll=JSON.parse(roll);
  if(!Number.isFinite(roll?.total))return null;
  const die=roll.terms?.find(t=>t.faces===20)??roll.dice?.find(d=>d.faces===20);
  const natural=roll.natural??die?.results?.find(r=>r.active!==false&&!r.discarded)?.result??null;
  return {total:roll.total,natural,formula:String(roll.formula??roll._formula??"")};
}
export function verifiedSave(message,actor,ref){
  const u=message.user;
  if(!actor||!u||message.speaker?.actor!==actor.id||ref.uuid!==actor.uuid||
    message.flags?.pf1?.subject?.save!==ref.save)return null;
  if(ref.kind==="affliction"&&ref.affliction){
    if(!u.isGM&&(!actor.testUserPermission?.(u,"OWNER")||ref.affliction==="disease"))return null;
    const mode=invitedMode(ref.affliction,u);
    if(mode==="publicroll"?message.blind||message.whisper?.length:
      !!message.blind!==(mode==="blindroll")||!message.whisper?.includes(game.user.id))return null;
  }else if(u.isGM||!actor.testUserPermission?.(u,"OWNER")||
    (openSaves()?message.blind||message.whisper?.length:!message.blind||!message.whisper?.includes(game.user.id)))return null;
  return readSave(message);
}
export const afflictionMode=kind=>kind==="disease"?"blindroll":kind==="poison"?"gmroll":"publicroll";
export function speakerFor(actor){
  const token=actor.token;
  return {actor:actor.id,alias:actor.name,scene:token?.parent?.id??null,token:token?.id??null};
}
// Core resets gmroll recipients before preCreate. Keep the affected player
// in the audience for poison dice rolled by the GM (damage or offline save).
export function includePoisonOwners(doc,data,options){
  if(!game.user.isGM||!options?.pf1ruPoisonOwners?.length||options.rollMode!=="gmroll")return;
  doc.updateSource({whisper:[...new Set([...doc.whisper,...options.pf1ruPoisonOwners])]});
}
export function rollOptions(actor,kind){
  const options={rollMode:afflictionMode(kind)};
  if(kind==="poison"&&game.user.isGM)options.pf1ruPoisonOwners=game.users
    .filter(u=>!u.isGM&&actor.testUserPermission?.(u,"OWNER")).map(u=>u.id);
  return options;
}
export async function publishRoll(actor,kind,data,label,ref=null){
  const options=rollOptions(actor,kind);
  if(ref)options.rollMode=invitedMode(kind,game.user);
  data.user=game.user.id;
  data.speaker=speakerFor(actor);
  data.type=globalThis.CONST?.CHAT_MESSAGE_TYPES?.ROLL??5;
  data.blind=options.rollMode==="blindroll";
  data.whisper=options.rollMode==="publicroll"?[]:game.users.filter(u=>u.isGM).map(u=>u.id);
  if(ref){
    data.flags??={};
    data.flags[M]={...data.flags[M],playerSave:ref};
  }
  // Keep plain numeric damage content intact so core renders the actual dice.
  if(label)data.content='<section class="pf1ru-aff-dice"><strong>'+esc(label)+'</strong>'+(data.content??"")+'</section>';
  return ChatMessage.create(data,options);
}
export async function rollAffliction(actor,e,label,ground=false,automatic=false){
  if(!actor.isOwner||!Object.hasOwn(saves,e.save)||e.kind==="disease"&&!game.user.isGM)return;
  const key=[actor.uuid,e.id,e.rev].join("/");
  if(pending.has(key))return;
  if(!game.user.isGM&&!game.users.some(u=>u.active&&u.isGM))throw Error("Для испытания нужен ведущий в игре.");
  pending.add(key);
  try{
    const options={skipDialog:automatic,chatMessage:false,rollMode:invitedMode(e.kind,game.user),token:actor.token?.object??actor.token};
    if(ground)options.bonus=String(groundBonus(e));
    const data=await actor.rollSavingThrow(e.save,options);
    if(!data)return;
    if(!readSave(data))throw Error("PF1 не вернул результат испытания.");
    const ref={kind:"affliction",affliction:e.kind,uuid:actor.uuid,id:e.id,rev:e.rev,save:e.save,ground};
    return await publishRoll(actor,e.kind,data,label,ref);
  }finally{pending.delete(key);}
}
// PF1 supplies the dice and modifiers. Publish once with the world's audience.
export async function sendRequestedSave(actor,ref,label,token=null){
  if(game.user.isGM||!actor?.isOwner||actor.uuid!==ref.uuid||!Object.hasOwn(saves,ref.save))return;
  const key=JSON.stringify(ref);
  if(pending.has(key))return;
  if(!game.users.some(u=>u.active&&u.isGM))throw Error("Для испытания нужен ведущий в игре.");
  pending.add(key);
  try{
    const open=openSaves(),rollMode=open?"publicroll":"blindroll";
    const options={skipDialog:false,chatMessage:false,rollMode,noSound:true,token:token?.object??token??actor.token};
    if(ref.ground)options.bonus=String(groundBonus(ref));
    const data=await actor.rollSavingThrow(ref.save,options);
    if(!data)return;
    const roll=readSave(data);
    if(!roll)throw Error("PF1 не вернул результат испытания.");
    data.user=game.user.id;
    data.speaker={...data.speaker,actor:actor.id,alias:actor.name};
    data.blind=!open;
    data.whisper=open?[]:game.users.filter(u=>u.isGM).map(u=>u.id);
    data.type=globalThis.CONST?.CHAT_MESSAGE_TYPES?.ROLL??5;
    data.flags??={};data.flags[M]={...data.flags[M],playerSave:ref};
    data.content='<section class="pf1ru-blind-save"><strong><i class="fas fa-'+(open?'dice-d20':'eye-slash')+'" ></i> '+esc(label)+'</strong>'+
      (data.content??"")+'</section>';
    return await ChatMessage.create(data,{rollMode});
  }finally{pending.delete(key);}
}
export function saveDetails(roll){
  return '<details class="pf1ru-breakdown"><summary><i class="fas fa-dice-d20"></i> Бросок '+esc(roll.total)+
    (roll.natural==null?"":" · на кости "+esc(roll.natural)+" · модификатор "+(roll.total>=roll.natural?"+":"")+(roll.total-roll.natural))+
    '</summary><div>'+esc(roll.formula||"Подробности в карточке броска")+'</div></details>';
}
