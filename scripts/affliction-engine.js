import {MODULE as M,escapeHTML as esc} from "./special-materials.js";
import {captureFire,fireCard} from "./fire-damage.js";
import {applyToHealth} from "./damage-rules.js";
import {owners,openSaves,rollAffliction,verifiedSave,readSave,afflictionMode,publishRoll,includePoisonOwners,speakerFor} from "./blind-saves.js";
import {conditionChanges,displayName,concealed,hiddenName} from "./affliction-status.js";
import {step,valid,equivalent,average,saves,stats,diceOK} from "./affliction-rules.js";

const path="flags."+M+".";
const jobs=new Map(), tracked=new Map();
const copy=x=>foundry.utils.deepClone(x);
const uid=()=>foundry.utils.randomID();
export const time=()=>Number(game.time.worldTime);
export const setting=k=>game.settings.get(M,k);
export const authored=()=>setting("bleedRules")!=="classic";
export const effects=a=>a?.flags?.[M]?.afflictions??[];
export const history=a=>a?.flags?.[M]?.afflictionLog??[];
export const master=()=>game.users.activeGM??game.users.find(u=>u.active&&u.isGM);
const primary=()=>game.user.isGM&&game.user.id===master()?.id;
const turn=c=>c?.started?[c.id,c.round,c.combatant?.id].join("/"):"";
const combatOf=a=>game.combats.find(c=>c.started&&c.combatants.some(b=>b.actor?.uuid===a.uuid));
const needsSave=e=>e.kind!=="bleed"||authored();
const own=(a,u)=>a?.testUserPermission(u,"OWNER");
const prompt=(a,e)=>e.kind!=="disease"&&needsSave(e)&&owners(a).length>0;
export const report=error=>{console.error(M,"Недуги",error);ui.notifications.error(error.message??String(error));};
export const guard=fn=>(...args)=>{Promise.resolve().then(()=>fn(...args)).catch(report);};
export function track(a) {
  if(!a?.uuid)return;
  if(effects(a).length||a.flags?.[M]?.exposures)tracked.set(a.uuid,a);else tracked.delete(a.uuid);
}
export const activeActors=(all=false)=>[...tracked.values()].filter(a=>a.isOwner&&(all||effects(a).length));
function enqueue(a,operation) {
  const prior=jobs.get(a.uuid)??Promise.resolve();
  const next=prior.catch(()=>{}).then(()=>operation());
  jobs.set(a.uuid,next);
  const clear=()=>{if(jobs.get(a.uuid)===next)jobs.delete(a.uuid);};
  next.then(clear,clear);
  return next;
}
async function number(dice,a,e,label) {
  if(!diceOK(dice))throw Error("Проверьте формулу урона.");
  if(/^\d+$/.test(dice))return +dice;
  const roll=await new Roll(dice).evaluate({async:true});
  const title=displayName(e)+" · "+label;
  const data=await roll.toMessage({flavor:esc(title)},{create:false,rollMode:afflictionMode(e.kind)});
  await publishRoll(a,e.kind,data);
  return Math.max(0,roll.total);
}
async function healCheck(healer,a,log) {
  const data=await healer.rollSkill("hea",{skipDialog:true,chatMessage:false,rollMode:"publicroll"});
  const roll=readSave(data);
  if(!roll)throw Error("Не удалось выполнить проверку Лечения.");
  await publishRoll(healer,"bleed",data,"Остановка кровотечения · "+a.name);
  log.push(healer.name+" · Лечение "+roll.total+" против СЛ 15");
  return roll.total>=15;
}
async function harm(a,e,parts,log) {
  const updates={};
  let lethal=0,nonlethal=0;
  for(const p of parts) {
    const n=await number(p.dice,a,e,stats[p.stat]);
    log.push(stats[p.stat]+(p.drain?" (потеря)":"")+" −"+n+" ("+p.dice+")");
    if(p.stat==="hp")lethal+=n;
    else if(p.stat==="nonlethal")nonlethal+=n;
    else {
      const field="system.abilities."+p.stat+(p.drain?".drain":".damage");
      const ability=a.system.abilities[p.stat];
      if(!ability||ability.total===null||ability.total===undefined||ability.disabled){log.push("Характеристика отсутствует");continue;}
      updates[field]=(updates[field]??Number(foundry.utils.getProperty(a,field)??0))+n;
    }
  }
  if(lethal||nonlethal) {
    if(game.settings.get("pf1","healthConfig")?.variants?.[a.type==="character"?"pc":"npc"]?.useWoundsAndVigor)
      throw Error("При варианте ран и бодрости спишите урон вручную.");
    const hp=a.system.attributes.hp;
    const after=applyToHealth({value:hp.value,max:hp.max,temp:hp.temp||0,nonlethal:hp.nonlethal||0},{lethal,nonlethal});
    for(const k of ["value","temp","nonlethal"])updates["system.attributes.hp."+k]=after[k];
  }
  return updates;
}
function fingerprint(a) {
  const {hp}=a.system.attributes;
  return JSON.stringify([effects(a),hp.value,hp.max,hp.temp,hp.nonlethal,a.flags?.[M]?.wardPools,poisonBlock(a,{kind:"poison"}),
    Object.values(a.system.abilities??{}).map(v=>[v.damage,v.drain])]);
}
async function message(a,e,log) {
  const recipients=game.users.filter(u=>u.isGM||e.kind!=="disease"&&own(a,u)).map(u=>u.id);
  const waiting=e.waiting&&!e.held&&!e.paused&&!e.submitted;
  const visibility=e.kind==="poison"&&!openSaves()?"Бросок видите вы и ГМ.":e.kind==="disease"?"Закрытый бросок ГМ.":"Открытый бросок.";
  const action=waiting?'<button type="button" class="pf1ru-aff-roll"><i class="fas fa-dice-d20"></i> Бросить · '+saves[e.save]+'</button><small>'+visibility+' Исход определит ГМ.</small>':"";
  const icon={bleed:"droplet",fire:"fire",disease:"virus",poison:"skull-crossbones"}[e.kind];
  const title=waiting?(e.alchemicalFire?"Можно потушить пламя":"Требуется испытание"):e.held?"Действие заблокировано":e.paused?"Пауза":"Результат";
  const body=publicLog(e,log).map(s=>'<div>'+esc(s)+'</div>').join("");
  await ChatMessage.create({speaker:speakerFor(a),whisper:recipients,content:'<section class="pf1ru-aff-report"><small><i class="fas fa-'+icon+'"></i> '+title+
    '</small><strong>'+esc(a.name)+'</strong><div class="aff-name">'+esc(displayName(e))+'</div><div class="aff-lines">'+body+'</div>'+action+'</section>',
    flags:{[M]:{afflictionCheck:{uuid:a.uuid,id:e.id,rev:e.rev}}}});
}
export function publicLog(e,lines){
  if(e.kind==="disease")return ["Подробности проверки доступны только ГМ."];
  if(!concealed(e))return lines;
  return lines.filter(s=>!s.startsWith("Вручную · ")).map(s=>e.name?s.replaceAll(e.name,hiddenName(e)):s);
}
export function reveal(a,id){
  return enqueue(a,async()=>{
    if(!game.user.isGM)return;
    const list=copy(effects(a)),log=copy(history(a));
    const target=list.find(x=>x.id===id)??log.find(x=>(x.effectId??x.id)===id);
    if(!target||!concealed(target))return;
    const undo=copy(a.flags?.[M]?.afflictionUndo??[]);
    for(const e of [...list,...log,...(undo[0]?.before??[])])if((e.effectId??e.id)===id)e.revealed=true;
    await a.update({[path+"afflictions"]:list,[path+"afflictionLog"]:log,[path+"afflictionUndo"]:undo});
    await message(a,{...target,id,waiting:false,held:false,paused:false,rev:uid()},["Ведущий раскрыл название."]);
  });
}
export function clearHistory(a,ids){
  return enqueue(a,async()=>{
    if(!game.user.isGM||!Array.isArray(ids)||!ids.length)return;
    const kept=history(a).filter((x,i)=>!ids.includes(x.id??("legacy-"+i)));
    const data={[path+"afflictionLog"]:kept};
    if(ids.includes(a.flags?.[M]?.afflictionUndo?.[0]?.id))data[path+"afflictionUndo"]=[];
    await a.update(data);
  });
}
export async function receiveAfflictionSave(message){
  const ref=message.flags?.[M]?.playerSave;
  if(!primary()||ref?.kind!=="affliction"||message.user?.isGM)return;
  const a=await fromUuid(ref.uuid);
  if(!a||!verifiedSave(message,a,ref))return;
  await enqueue(a,async()=>{
    const list=copy(effects(a)),e=list.find(p=>p.id===ref.id&&p.rev===ref.rev);
    if(!e?.waiting||e.paused||e.submitted||e.held||e.save!==ref.save||e.kind==="disease"||ref.affliction!==e.kind||poisonBlock(a,e))return;
    e.submitted=message.id;
    await a.update({[path+"afflictions"]:list});
    // Re-render after reserving the check, so the GM can decide on the roll card.
    await message.setFlag(M,"saveReceived",true);
  });
}
function transaction(a,exposure=false) {
  const before=copy(effects(a)), snapshot=fingerprint(a);
  const list=copy(before),log=[];
  async function commit(e,changes={},event="",card=null) {
    if(snapshot!==fingerprint(a))throw Error("Состояние персонажа изменилось. Повторите действие.");
    const oldLog=history(a);
    const undo=Object.entries(changes).map(([field,value])=>({field,value,previous:foundry.utils.getProperty(a,field)??null}));
    const entry={id:uid(),effectId:e.id,rev:e.rev,revealed:!!e.revealed,kind:e.kind,name:e.name,lines:[...log],text:e.name+" · "+log.join(" · "),at:time()};
    const data={...changes,...conditionChanges(a,list),[path+"afflictions"]:list,[path+"afflictionLog"]:[entry,...oldLog.slice(0,11)],
      [path+"afflictionUndo"]:[{id:entry.id,before,undo}]};
    if(exposure){
      data[path+"exposures"]=(a.flags?.[M]?.exposures??0)+1;
      data[path+"lastExposureAt"]=Date.now();
    }
    if(event)data[path+"afflictionHits"]=[event,...(a.flags?.[M]?.afflictionHits??[]).slice(0,49)];
    await a.update(data);
    track(a);
    if(card)await ChatMessage.create(card,{rollMode:"publicroll"});
    else if((e.waiting||log.length)&&!e.paused&&!e.submitted)await message(a,e,log);
  }
  return {list,log,commit};
}
export function undo(a,id) {
  return enqueue(a,async()=>{
    const last=a.flags?.[M]?.afflictionUndo?.[0];
    if(!game.user.isGM||!last||last.id!==id)return;
    const changes={};
    for(const {field,value,previous} of last.undo) {
      if(!/^(?:system\.abilities\.(?:str|dex|con|int|wis|cha)\.(?:damage|drain)|system\.attributes\.hp\.(?:value|temp|nonlethal)|flags\.pf1e-ru-improvements\.wardPools\.[a-zA-Z0-9]+)$/.test(field)||
         JSON.stringify(foundry.utils.getProperty(a,field))!==JSON.stringify(value))throw Error("Значения уже изменились. Отмена не выполнена.");
      if(previous===null&&field.startsWith("flags."))changes[field.replace(/\.([^.]+)$/,".-=$1")]=null;
      else changes[field]=previous??0;
    }
    const prior=history(a)[0];
    await a.update({...changes,...conditionChanges(a,last.before),[path+"afflictions"]:last.before.map(e=>({...e,rev:uid(),submitted:null})),[path+"afflictionUndo"]:[],
      [path+"afflictionLog"]:[{...prior,id:uid(),at:time(),lines:["Последнее изменение отменено"],text:"Отменено · "+prior.text},...history(a).slice(1)]});
    track(a);
  });
}
function remove(list,e){list.splice(list.indexOf(e),1);}
function advance(a,e,seconds) {
  e.due=time()+seconds;
  const combat=combatOf(a);
  e.lastTurn=combat?.combatant?.actor?.uuid===a.uuid?turn(combat):"";
}
async function resolve(a,tx,e,mode,event="") {
  const {list,log,commit}=tx;
  const other=e.initial&&list.find(p=>p!==e&&!p.initial&&equivalent(e,p));
  if(needsSave(e)&&!["pass","fail","skip"].includes(mode)){
    if(!game.user.isGM)return;
    e.waiting=true;
    e.rev=uid();
    const card=await rollAffliction(a,e,displayName(e),mode==="ground",mode==="due"||!!event||!e.alchemicalFire&&mode==="roll");
    if(!card)return;
    e.submitted=card.id;
    log.push("Испытание · "+saves[e.save]+". Ожидается решение ГМ.");
    await commit(e,{},event);
    await card.setFlag(M,"saveReceived",true);
    return;
  }
  const ok=mode==="pass"||!needsSave(e);
  if(mode==="pass"||mode==="fail")log.push(ok?"ГМ подтвердил успех":"ГМ отметил провал");
  delete e.submitted;
  if(e.alchemicalFire){
    if(ok){
      remove(list,e);
      log.push("Пламя потушено. Дополнительного урона нет.");
      return commit({...e,waiting:false},{},event);
    }
    if(mode==="skip")log.push("Цель не тушит пламя.");
    e.waiting=false;e.rev=uid();
    const combat=combatOf(a);
    if(combat&&combat.id===e.fireCombat?combat.round<=e.hitRound:time()<e.due){
      log.push("В следующем раунде в чате появится бросок дополнительного урона · "+e.damage[0].dice);
      return commit(e,{},event);
    }
    return finishFlask(a,tx,e);
  }
  if(other) {
    remove(list,e);
    if(!ok&&e.kind==="poison") {
      if(e.viaItem)other.viaItem=true;
      other.dc+=2; other.passed=0;
      if(other.limit)other.limit+=Math.ceil(e.limit/2);
      other.rev=uid();
      log.push("Дополнительная доза · СЛ "+other.dc+" · длительность увеличена на половину исходной");
    }else log.push("Повторное воздействие не изменило недуг");
    return commit({...e,waiting:false},{},event);
  }
  const first=e.initial;
  const {next,damage,end,note}=step(e,ok,authored());
  const card=e.kind==="fire"&&damage.length?await fireCard(a,e):null;
  const changes=card?{}:await harm(a,e,damage,log);
  if(card)log.push("Бросок урона в чате · "+card.rolls[0].total+". Примените урон кнопкой.");
  if(note)log.push("Вручную · "+note);
  const delay=e.initial&&!ok&&e.delay!=="0"?await number(e.delay,a,e,"Скрытый период")*Number(e.unit):0;
  if(delay)log.push("Скрытый период · "+delay/e.unit+" "+({6:"раунд.",60:"мин.",3600:"ч.",86400:"дн.",604800:"нед."})[e.unit]);
  const base=e.initial||mode==="ground"||e.interval===6&&combatOf(a)?time():Math.min(e.due,time());
  Object.assign(e,next,{rev:uid()});
  e.incubating=delay>0;
  advance(a,e,delay||Number(e.interval));
  if(!delay)e.due=base+Number(e.interval);
  if(end){
    remove(list,e);
    if(e.kind==="fire")log.push(first?"Персонаж не загорелся.":"Горение потушено.");
    else if(first&&ok)log.push(e.kind==="poison"?"Яд не подействовал.":"Заражения удалось избежать.");
    else log.push(e.kind==="poison"?"Действие яда завершено.":"Болезнь отступила.");
  }else if(!delay&&["poison","disease"].includes(e.kind)){
    log.push("Проверки "+e.ticks+"/"+(e.limit||"∞")+(e.cure?" · Успехи "+e.passed+"/"+e.cure:""));
  }
  return commit(e,changes,event,card);
}
const temporaryPoison=new WeakSet();
function delaysPoison(a) {
  return Array.from(a.items??[]).some(item=>{
    const w=item.flags?.[M]?.ward;
    return item.type==="buff"&&item.system?.active&&w?.enabled&&w.spell==="delayPoison";
  });
}
// PF1 rebuilds traits from the source each preparation. Mark only our own
// derived list, so an actual immunity still takes precedence over a delay.
function showPoisonProtection(a){
  const ci=a.system.traits?.ci;
  if(!ci||!Array.isArray(ci.value))return;
  if(temporaryPoison.has(ci.value))ci.value=ci.value.filter(k=>k!=="poison");
  if(!ci.value.includes("poison")&&delaysPoison(a)){
    ci.value=[...ci.value,"poison"];
    temporaryPoison.add(ci.value);
  }
}
function showPoisonCheck(app,html){
  if(app.attribute!=="system.traits.ci")return;
  const a=app.object,values=a.system.traits?.ci?.value;
  if(!temporaryPoison.has(values)&& (values?.includes("poison")||!delaysPoison(a)))return;
  const box=(html[0]??html).querySelector('input[name="poison"]');
  if(!box)return;
  box.checked=true;
  box.disabled=true;
  // The trait selector persists every checked field by name.
  box.removeAttribute("name");
  box.parentElement.title="Временно · Приостановка действия яда";
  box.parentElement.insertAdjacentHTML("beforeend",' <i class="fas fa-hourglass-half"></i>');
}
async function finishFlask(a,tx,e){
  const card=await fireCard(a,e);
  remove(tx.list,e);
  tx.log.push("Алхимический огонь погас. Бросок урона в чате · "+card.rolls[0].total+". Примените урон кнопкой.");
  return tx.commit(e,{},"",card);
}
function immune(a,kind) {
  const alias={poison:["poison","poisoned","яд","яды","яду","отравление","невосприимчивость к яду"],disease:["disease","болезнь","болезни"],bleed:["bleed","кровотечение"]}[kind];
  if(!alias)return false;
  const t=a.system.traits;
  return [t?.ci,t?.di].some(v=>{
    const keys=Array.from(v?.value??[]).filter(k=>k!=="poison"||!temporaryPoison.has(v.value));
    const custom=String(typeof v==="string"?v:v?.custom??"").split(/[,;]/);
    return [...keys,...custom].some(x=>alias.includes(String(x).trim().toLowerCase()));
  });
}
export function poisonBlock(a,e) {
  if(e.kind!=="poison")return "";
  if(immune(a,"poison"))return "Невосприимчивость к яду";
  return delaysPoison(a)?"Приостановка действия яда":"";
}
export function syncPoison(a) {
  if(!primary()||!effects(a).some(e=>e.kind==="poison"&&(e.held||"")!==poisonBlock(a,e)))return;
  return enqueue(a,async()=>{
    const list=copy(effects(a)),changed=[];
    for(const e of list){
      if(e.kind!=="poison")continue;
      const block=poisonBlock(a,e);
      if((e.held||"")===block)continue;
      if(!e.held&&!e.paused)e.left=Math.max(0,e.due-time());
      e.held=block;e.rev=uid();delete e.submitted;
      if(!block&&!e.paused)advance(a,e,e.left??0);
      changed.push(e);
    }
    if(!changed.length)return;
    await a.update({...conditionChanges(a,list),[path+"afflictions"]:list});
    for(const e of changed){
      if(!e.held&&!e.paused&&e.initial&&!e.waiting){
        // Queue after leaving this actor's update, not inside the same lock.
        act(a,e.id,e.rev,"due").catch(report);
      }else await message(a,e,[e.held?e.held+" · яд не действует.":"Защита снята. "+(e.paused?"Сохранена ручная пауза.":"Действие яда возобновлено.")]);
    }
  });
}
export const burning=a=>!!a.system?.attributes?.conditions?.pf1ruBurning||effects(a).some(e=>e.kind==="fire");
export function apply(a,c,event="") {
  return enqueue(a,async()=>{
    if(!game.user.isGM||!valid(c))throw Error("Проверьте параметры недуга и права ведущего.");
    if(event&&a.flags?.[M]?.afflictionHits?.includes(event))return;
    // Serialize the check with writes, including pending and paused fire.
    if(c.kind==="fire"&&burning(a))return;
    if(immune(a,c.kind)){
      if(c.kind==="poison")return message(a,{...c,id:uid(),rev:uid(),held:true},["Невосприимчивость к яду. Яд не наложен."]);
      return ui.notifications.info(a.name+" · невосприимчивость · "+c.name);
    }
    const tx=transaction(a,true),{list,log,commit}=tx;
    const old=list.find(e=>equivalent(c,e));
    const e={...copy(c),initial:c.kind!=="bleed",waiting:false,paused:false,ticks:0,passed:0,id:uid(),rev:uid()};
    if(e.kind==="fire")captureFire(e,event);
    e.incubating=!!hiddenName(e)&&e.delay!=="0";
    e.revealed=false;
    advance(a,e,e.initial?0:e.interval);
    if(old&&c.kind==="bleed") {
      if(c.viaItem)old.viaItem=true;
      const triggered=old.damage;
      if(average(e.damage[0].dice)>average(old.damage[0].dice)) {
        old.damage=e.damage;old.dc=e.dc;old.name=e.name;
      }
      old.rev=uid();
      if(authored()&&!old.paused) {
        log.push("Повторное попадание");
        return commit({...old,waiting:false},await harm(a,old,triggered,log),event);
      }
      log.push("Сохранено сильнейшее кровотечение");
      return commit(old,{},event);
    }
    if(old&&c.kind!=="poison"){
      if(c.viaItem&&!old.viaItem){
        old.viaItem=true;
        log.push("Недуг уже действует. Повторно урон не наносится.");
        return commit({...old,waiting:false},{},event);
      }
      return ui.notifications.info(a.name+" · уже действует «"+old.name+"»");
    }
    list.push(e);
    if(e.alchemicalFire){
      // The hit already paid its own damage. Only the next round's damage is at stake.
      e.initial=false;e.waiting=true;
      advance(a,e,6);
      const combat=combatOf(a);
      if(combat){e.fireCombat=combat.id;e.hitRound=combat.round;}
      log.push("Прямое попадание. В следующем раунде ещё "+e.damage[0].dice+" урона.",
        "Потушить пламя можно действием полного хода. "+saves[e.save]+" · СЛ "+e.dc+". Если кататься по земле, бонус +2.");
      return commit(e,{},event);
    }
    e.held=poisonBlock(a,e);
    if(e.held){e.left=0;log.push(e.held+" · первое испытание отложено до снятия защиты.");return commit(e,{},event);}
    if(e.initial&&!prompt(a,e))return resolve(a,tx,e,"roll",event);
    e.waiting=e.initial;
    log.push(e.initial?"Проверьте, подействует ли эффект.":"Первый урон в начале хода.");
    return commit(e,{},event);
  });
}
export function act(a,id,rev,mode,helper=null) {
  return enqueue(a,async()=>{
    const tx=transaction(a),{list,log,commit}=tx;
    const e=list.find(p=>p.id===id&&p.rev===rev);
    if(!e||!a.isOwner)return;
    if(!game.user.isGM&&!["roll","ground","heal","water","magic","skip"].includes(mode))return;
    if(mode==="stop"||mode==="water"&&e.kind==="fire"||mode==="magic"&&e.kind==="bleed") {
      remove(list,e);
      log.push(mode==="water"?"Потушено в воде":mode==="magic"?"Магическое лечение":"Снято");
      return commit({...e,waiting:false});
    }
    if(e.held||poisonBlock(a,e))return;
    if(mode==="pause"){
      e.paused=!e.paused;e.rev=uid();
      if(e.paused)e.left=Math.max(0,e.due-time());else advance(a,e,e.left);
      log.push(e.paused?"Приостановлено":"Возобновлено");return commit(e);
    }
    if(e.paused||!valid(e))return;
    if(e.alchemicalFire&&!e.waiting){
      if(game.user.isGM&&(mode==="early"||mode==="due"&&primary()&&due(e,time(),combatOf(a),a)))return finishFlask(a,tx,e);
      return;
    }
    if(mode==="skip"){
      if(e.alchemicalFire&&e.waiting&&!e.submitted)return resolve(a,tx,e,mode);
      return;
    }
    if(mode==="heal"&&e.kind==="bleed"){
      if(!helper?.isOwner)return;
      if(await healCheck(helper,a,log)){remove(list,e);log.push("Кровотечение остановлено");}
      e.rev=uid();return commit({...e,waiting:false});
    }
    if((e.submitted||e.waiting&&prompt(a,e))&&!["pass","fail"].includes(mode))return;
    if(mode==="due"||mode==="early"){
      if(mode==="due"&&!primary()||e.waiting)return;
      if(!e.initial)e.incubating=false;
      if(prompt(a,e)){e.waiting=true;e.rev=uid();log.push(e.initial?"Защита снята. Первое испытание.":"Очередная проверка недуга.");return commit(e);}
    }
    if(!["pass","fail","roll","ground","early","due"].includes(mode)||mode==="ground"&&e.kind!=="fire"||!game.user.isGM&&!e.waiting)return;
    return resolve(a,tx,e,mode);
  });
}
export async function request(a,e,mode,helper) {
  if(!game.user.isGM&&["roll","ground"].includes(mode)){
    if(!e.waiting||e.submitted||e.paused||e.held||poisonBlock(a,e))return;
    return rollAffliction(a,e,displayName(e),mode==="ground");
  }
  if(game.user.isGM||!master())return act(a,e.id,e.rev,mode,helper);
  // An array is replaced atomically. Foundry otherwise omits identical object keys from updateUser.
  await game.user.setFlag(M,"afflictionRequest",[{uuid:a.uuid,id:e.id,rev:e.rev,mode,helper:helper?.uuid??"",nonce:uid()}]);
}
export function due(e,now,combat,a) {
  if(e.waiting||e.paused||e.held||e.incubating&&e.due>now)return false;
  if(combat&&e.alchemicalFire&&combat.id===e.fireCombat&&combat.round<=e.hitRound)return false;
  if(combat&&e.interval===6&&!e.initial&&e.due<=now+6)
    return combat.combatant?.actor?.uuid===a.uuid&&e.lastTurn!==turn(combat);
  return !combat&&e.due<=now;
}
export function registerClock() {
  Hooks.on("preCreateChatMessage",includePoisonOwners);
  Hooks.on("pf1PrepareDerivedActorData",showPoisonProtection);
  Hooks.on("renderActorTraitSelector",showPoisonCheck);
  function index() {
    tracked.clear();
    for(const a of game.actors)track(a);
    for(const s of game.scenes)for(const t of s.tokens)
      if(!t.actorLink&&(t.delta?.flags?.[M]?.afflictions?.length||t.delta?.flags?.[M]?.exposures))track(t.actor);
  }
  Hooks.on("ready",index);
  Hooks.on("ready",()=>{for(const a of activeActors())syncPoison(a)?.catch(report);});
  for(const name of ["updateItem","createItem","deleteItem"])Hooks.on(name,item=>{
    if(item.actor)syncPoison(item.actor)?.catch(report);
  });
  Hooks.on("updateActor",a=>syncPoison(a)?.catch(report));
  Hooks.on("createChatMessage",guard(receiveAfflictionSave));
  Hooks.on("updateActor",track);
  Hooks.on("createActor",track);
  Hooks.on("deleteActor",a=>tracked.delete(a.uuid));
  Hooks.on("deleteToken",t=>{if(!t.actorLink&&t.actor)tracked.delete(t.actor.uuid);});
  Hooks.on("updateToken",t=>{if(!t.actorLink&&t.actor)track(t.actor);});
  Hooks.on("updateUser",guard(async(user,changed,options,by)=>{
    const req=changed.flags?.[M]?.afflictionRequest?.[0];
    if(!primary()||by!==user.id||!req?.nonce||!["water","heal","skip"].includes(req.mode))return;
    const a=await fromUuid(req.uuid);
    if(!a||a.documentName!=="Actor"||!own(a,user))return;
    const e=effects(a).find(p=>p.id===req.id&&p.rev===req.rev&&!p.paused);
    if(!e||(!e.waiting&&["roll","ground"].includes(req.mode)))return;
    const healer=req.mode==="heal"&&req.helper?await fromUuid(req.helper):null;
    if(healer&&(!own(healer,user)||healer.documentName!=="Actor"))return;
    await act(a,e.id,e.rev,req.mode,healer);
  }));
  Hooks.on("updateCombat",(combat,change)=>{
    const a=combat.combatant?.actor;
    if(!a||!primary()||!combat.started||!("turn" in change||"round" in change))return;
    for(const e of effects(a))if(due(e,time(),combat,a))act(a,e.id,e.rev,"due").catch(report);
  });
  // A time jump queues one step, never hundreds of unattended rolls.
  Hooks.on("updateWorldTime",(now,delta)=>{
    if(!primary()||delta<=0)return;
    for(const a of activeActors())for(const e of effects(a)){
      if(!due(e,now,null,a)||e.interval===6&&!e.incubating&&combatOf(a))continue;
      act(a,e.id,e.rev,"due").catch(report);
    }
  });
}
