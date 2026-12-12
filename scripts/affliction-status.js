const M="pf1e-ru-improvements";
const conditions={
  poison:["pf1ruPoisoned","Отравлен","modules/"+M+"/assets/conditions/poisoned.svg"],
  fire:["pf1ruBurning","Горит","icons/svg/fire.svg"],
  disease:["pf1ruSick","Болен","modules/"+M+"/assets/conditions/sick.svg"]
};
// PF1 stores the texture when a condition starts. Update the prepared view
// of existing effects without rewriting world documents or custom icons.
export function refreshConditionIcons(actor){
  for(const effect of actor.effects??[]){
    const row=effect.icon==="icons/svg/poison.svg"?conditions.poison:
      effect.icon==="icons/svg/biohazard.svg"?conditions.disease:null;
    if(row&&effect.statuses?.has(row[0]))effect.icon=row[2];
  }
}
export function installConditions(){
  const cfg=globalThis.pf1?.config;
  if(!cfg?.conditions||!cfg.conditionTextures||!cfg.conditionMechanics)return;
  CONFIG.statusEffects??=[];
  for(const [id,name,icon] of Object.values(conditions)){
    cfg.conditions[id]=name;
    cfg.conditionTextures[id]=icon;
    cfg.conditionMechanics[id]={changes:[]};
    const current=CONFIG.statusEffects.find(x=>x?.id===id);
    const data={id,name,label:name,icon};
    if(current)Object.assign(current,data);
    else CONFIG.statusEffects.push(data);
  }
}
export const hiddenName=e=>e?.kind==="poison"?"Неизвестный яд":e?.kind==="disease"?"Неизвестная болезнь":"";
export const concealed=e=>!!hiddenName(e)&&!e.revealed;
export const displayName=(e,gm=false)=>!gm&&concealed(e)?hiddenName(e):e.name;
export const visibleStatus=e=>!e.held&&!e.incubating;
const idOf=e=>e.kind==="bleed"?"bleed":conditions[e.kind]?.[0];
function wanted(list){
  return new Set(list.filter(e=>e.viaItem&&visibleStatus(e)).map(idOf).filter(Boolean));
}
// Only claim conditions switched on by the module. Native PF1 maintains the
// matching ActiveEffects, including linked tokens, from attributes.conditions.
export function conditionChanges(a,list){
  const flags=a.flags?.[M]??{},prior=wanted(flags.afflictions??[]),next=wanted(list);
  const owned=new Set(flags.afflictionConditions??[]);
  const changes={},current=a.system.attributes.conditions??{};
  for(const id of owned)if(!next.has(id)){
    if(current[id])changes["system.attributes.conditions."+id]=false;
    owned.delete(id);
  }
  for(const id of next)if(!prior.has(id)&&!current[id]){
    changes["system.attributes.conditions."+id]=true;
    owned.add(id);
  }
  if(JSON.stringify([...owned])!==JSON.stringify(flags.afflictionConditions??[]))
    changes["flags."+M+".afflictionConditions"]=[...owned];
  return changes;
}
export function preserveManual(a,change){
  const conditions=change.system?.attributes?.conditions;
  const managed=a.flags?.[M]?.afflictionConditions;
  if(!conditions||!managed?.length||change.flags?.[M]?.afflictions)return;
  const rest=managed.filter(id=>!Object.hasOwn(conditions,id)&&!Object.hasOwn(conditions,"-="+id));
  if(rest.length!==managed.length)foundry.utils.setProperty(change,"flags."+M+".afflictionConditions",rest);
}
