import {MODULE as M,escapeHTML as esc} from "./special-materials.js";
import {diceOK} from "./affliction-rules.js";
import {speakerFor} from "./blind-saves.js";

function damageType(types){
  const known=types.filter(t=>t?.values?.length||t?.custom);
  // A hit can contain physical damage as well as a separate fire component.
  const part=known.find(t=>t.values?.includes("fire"))??known.find(t=>t.values?.some(k=>k!=="untyped")||t.custom);
  return part?{values:[...(part.values??[])],custom:part.custom??""}:null;
}
export function fireOrigin(item,action){
  const data=action?.data??action;
  return {img:item?.img||"icons/svg/fire.svg",type:item?.type||"feat",
    damageType:damageType((data?.damage?.parts??[]).map(p=>p.type))};
}
export function captureFire(e,event){
  const match=event?.match(/^([^/]+)\/(\d+)\|fire$/);
  const snapshot=match&&game.messages?.get(match[1])?.flags?.[M]?.damageSnapshot;
  const attack=snapshot?.attacks?.[Number(match?.[2])];
  const origin=snapshot?.fireOrigin??e.fireOrigin;
  const rolled=damageType((attack?.damage??[]).map(r=>r.options?.damageType));
  e.fireOrigin={...origin,damageType:rolled??origin?.damageType??{values:["fire"],custom:""}};
}

// Use the system's damage-only attack table without invoking an item use
// (no attack roll, charge consumption, critical roll or new on-hit effects).
export async function fireCard(actor,e){
  const formula=e.damage[0].dice;
  if(!diceOK(formula))throw Error("Проверьте формулу урона горения.");
  const origin=e.fireOrigin??{};
  const type=origin.damageType??{values:["fire"],custom:""};
  const roll=await new CONFIG.Dice.rolls.DamageRoll(formula,{},{
    damageType:type,type:"normal"
  }).evaluate({async:true});
  const token=actor.token;
  const title=e.name||"Горение";
  const content=await renderTemplate("systems/pf1/templates/chat/attack-roll.hbs",{
    actor:{_id:actor.id},tokenUuid:token?.uuid,
    item:{img:origin.img||"icons/svg/fire.svg",type:origin.type||"feat"},
    name:title,identified:true,damageTypes:pf1.registry.damageTypes.toObject(),
    description:"<strong>"+esc(actor.name)+"</strong> · "+(e.alchemicalFire?"Последний урон от пламени":"Горение"),
    attacks:[{hasAttack:false,hasDamage:true,hasCritConfirm:false,
      damage:{total:roll.total,flavor:"Урон"},damageRows:[{normal:roll}]}]
  });
  const snapshot={version:1,actor:actor.uuid,ongoingTarget:actor.uuid,targets:[token?.uuid??actor.uuid],
    attacks:[{weapon:false,healing:false,nonlethal:false,damage:[roll.toJSON()],critDamage:[]}]};
  return {type:CONST.CHAT_MESSAGE_TYPES.ROLL,user:game.user.id,speaker:speakerFor(actor),
    content,rolls:[roll],blind:false,whisper:[],flags:{pf1:{noRollRender:true},[M]:{damageSnapshot:snapshot}}};
}
