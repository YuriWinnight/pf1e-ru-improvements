const MODULE = "pf1e-ru-improvements";
const VALUE = "system.attributes.hp.value";
const NONLETHAL = "system.attributes.hp.nonlethal";

function usesHitPoints(actor) {
  const type = { character: "pc", npc: "npc" }[actor?.type];
  return type && !game.settings.get("pf1", "healthConfig").variants[type]?.useWoundsAndVigor;
}

export function healingUpdate(actor, amount) {
  const hp = actor.system.attributes.hp;
  const update = { [VALUE]: Math.max(hp.value, Math.min(hp.max, hp.value + amount)) };
  if (hp.nonlethal > 0 && usesHitPoints(actor)) {
    update[NONLETHAL] = Math.max(0, hp.nonlethal - amount);
  }
  return update;
}

// PF1 9.6 rolls the dialog's final formula, applies its multiplier and caps HP
// before calling update. Give this calculation a local view with room for both
// pools, then cap each separately in the single write to the real actor.
function healingTarget(target, magical=false) {
  const token = target instanceof Token;
  const actor = token ? target.actor : target;
  if (!(actor instanceof Actor) || (!magical && !(actor.system.attributes?.hp?.nonlethal > 0)) || !usesHitPoints(actor)) return target;
  const view = Object.create(actor, {
    id: { value: actor.id },
    name: { value: actor.name },
    type: { value: actor.type },
    isOwner: { get: () => actor.isOwner },
    system: { get() {
      const { attributes, traits } = actor.system;
      const hp = attributes.hp;
      const max = Math.max(hp.max, hp.value + (hp.nonlethal || 0));
      return { traits, attributes: { ...attributes, hp: { ...hp, max } } };
    } },
    update: { value(changes, options) {
      const amount = changes[VALUE] - actor.system.attributes.hp.value;
      if (amount > 0) Object.assign(changes, healingUpdate(actor, amount));
      const updated=actor.update(changes, options);
      if (magical && amount > 0) return Promise.resolve(updated).then(result=>{
        if(result) Hooks.callAll?.("pf1ruMagicHealing",actor);
        return result;
      });
      return updated;
    } }
  });
  return token ? Object.create(target, {
    id: { value: target.id }, name: { value: target.name }, actor: { value: view }
  }) : view;
}

// PF1 awaits the card actor before dispatching the action. Scope the marker
// to the actual synchronous applyDamage call, not the earlier DOM click.
let spellClick=false;
function healingCard(wrapped,action,options,...args) {
  const previous=spellClick,item=options?.item;
  spellClick=action==="applyDamage"&&Number(options?.button?.dataset?.value)<0&&
    (item?.type==="spell"||item?.type==="consumable"&&["potion","scroll","wand"].includes(item.system?.consumableType));
  try{return wrapped(action,options,...args);}
  finally{spellClick=previous;}
}
function applyHealing(wrapped, value, options = {}) {
  if (!(value < 0)) return wrapped(value, options);
  const targets = Array.isArray(options.targets) ? options.targets : canvas.tokens.controlled;
  return wrapped(value, { ...options, targets: targets.map(target=>healingTarget(target,spellClick&&
    (target.actor??target).flags?.[MODULE]?.afflictions?.some(e=>e.kind==="bleed"))) });
}

function changeTokenHealth(wrapped, attribute, value, isDelta = false, isBar = true) {
  const hp = this.system.attributes?.hp;
  if (attribute === "attributes.hp" && hp?.nonlethal > 0 && usesHitPoints(this)) {
    const amount = isDelta ? Number(value) : value - hp.value - (hp.temp || 0);
    if (amount > 0 && Number.isFinite(amount)) {
      const updates = healingUpdate(this, amount);
      const allowed = Hooks.call("modifyTokenAttribute", { attribute, value: amount, isDelta, isBar }, updates);
      return allowed === false ? Promise.resolve(this) : this.update(updates);
    }
  }
  return wrapped(attribute, value, isDelta, isBar);
}

// PF1 stores current HP as max + offset. Foundry 11 removes unchanged raw
// fields BEFORE PF1._preUpdate, so a return to a stale raw value can be lost
// after changing classes. Supply the offset with the same write in that case.
function updateHealth(wrapped, data, options, ...args) {
  const block=data?.system?.attributes?.hp??data?.["system.attributes.hp"];
  const value=data?.[VALUE]??block?.value;
  const hp=this.system?.attributes?.hp;
  if(!Number.isFinite(value)||!Number.isFinite(hp?.max)||value===hp.value||
    options?.recursive===false||["offset","base","max"].some(k=>block?.[k]!==undefined||
      data["system.attributes.hp."+k]!==undefined))return wrapped(data,options,...args);
  const stale=this._source?.system?.attributes?.hp?.value===value;
  if(!stale&&this._initialized&&!this.items?.some?.(zeroClass))return wrapped(data,options,...args);

  const update={...data};
  // Keep the requested value available to preUpdateActor for nonlethal healing
  // even when Foundry emits only the offset in the diff.
  const patch={offset:value-hp.max};
  if(stale&&value>hp.value&&hp.nonlethal>0&&block?.nonlethal===undefined&&data[NONLETHAL]===undefined&&
     !data["flags."+MODULE+".lastDamageReceipt"]&&!data.flags?.[MODULE]?.lastDamageReceipt&&usesHitPoints(this)){
    const healing=healingUpdate(this,value-hp.value);
    patch.nonlethal=healing[NONLETHAL];
    patch.value=healing[VALUE];
    patch.offset=patch.value-hp.max;
  }
  if(data.system?.attributes?.hp)update.system={...data.system,attributes:{...data.system.attributes,hp:{...block,...patch}}};
  else if(data["system.attributes.hp"])update["system.attributes.hp"]={...block,...patch};
  else for(const [k,v] of Object.entries(patch))update["system.attributes.hp."+k]=v;
  return wrapped(update,options,...args);
}

const zeroClass=item=>item.type==="class"&&(item.system.level===0||item.system.level==="0");
// Manual PF1 health adds class HP and the favoured-class value before
// rounding. A placeholder class can have blank fields. Repair prepared data
// only, leaving valid manual HP, custom hit dice and the source item intact.
Hooks.on("pf1PrepareBaseActorData", actor=>{
  for(const item of actor.items??[]){
    if(!zeroClass(item))continue;
    const s=item.system;
    if(s.level==="0")s.level=0;
    if(!Number.isFinite(s.hp))s.hp=Number.isFinite(Number(s.hp))?Number(s.hp):0;
    for(const key of ["hp","skill","alt"]){
      const bonus=s.fc?.[key]?.value;
      if(!Number.isFinite(bonus))s.fc={...s.fc,[key]:{...s.fc?.[key],value:Number.isFinite(Number(bonus))?Number(bonus):0}};
    }
  }
});

// LevelUpForm parses this text field with parseFloat on change. Normalize
// before its handler runs, including the blur caused by switching to Roll.
Hooks.on("renderLevelUpForm",(app,html)=>{
  const field=(html?.[0]??html)?.querySelector?.('input[name="health:manualValue"]');
  if(!field)return;
  const normalize=()=>{
    const n=Number(field.value.trim().replace(",","."));
    field.value=String(Number.isFinite(n)?n:0);
  };
  const health=app._sections?.find(s=>s.name==="health");
  if(health&&!Number.isFinite(health.manualValue)){
    normalize();
    health.manualValue=Number(field.value);
  }
  field.addEventListener("change",normalize,true);
});

Hooks.once("setup", () => {
  if (game.system.id !== "pf1") return;
  const ActorPF = pf1.documents.actor.ActorPF;
  const ItemPF=globalThis.CONFIG?.Item?.documentClass;
  if (game.modules.get("lib-wrapper")?.active && globalThis.libWrapper) {
    libWrapper.register(MODULE, "pf1.documents.actor.ActorPF.prototype.update", updateHealth, "WRAPPER");
    libWrapper.register(MODULE, "pf1.documents.actor.ActorPF.applyDamage", applyHealing, "WRAPPER");
    libWrapper.register(MODULE, "pf1.documents.actor.ActorPF.prototype.modifyTokenAttribute", changeTokenHealth, "MIXED");
    if(ItemPF?._onChatCardAction)libWrapper.register(MODULE,"CONFIG.Item.documentClass._onChatCardAction",healingCard,"WRAPPER");
  } else {
    if(ItemPF?._onChatCardAction){
      const card=ItemPF._onChatCardAction;
      ItemPF._onChatCardAction=function(...args){return healingCard(card.bind(this),...args);};
    }
    const update=ActorPF.prototype.update;
    if(update)ActorPF.prototype.update=function(...args){return updateHealth.call(this,update.bind(this),...args);};
    const apply = ActorPF.applyDamage, modify = ActorPF.prototype.modifyTokenAttribute;
    ActorPF.applyDamage = function(...args) { return applyHealing.call(this, apply.bind(this), ...args); };
    ActorPF.prototype.modifyTokenAttribute = function(...args) { return changeTokenHealth.call(this, modify.bind(this), ...args); };
  }
});

// PF1 normally discards the part of a "+5" entry above max before submitting.
// Let the full amount reach preUpdateActor when there is nonlethal damage.
Hooks.on("renderActorSheet", (sheet, html) => {
  const actor = sheet.actor ?? sheet.object;
  if (game.system.id !== "pf1" || !(actor?.system?.attributes?.hp?.nonlethal > 0) || !usesHitPoints(actor)) return;
  for (const field of (html[0] ?? html).querySelectorAll('span.text-box.allow-relative[name="system.attributes.hp.value"]')) {
    field.classList.add("no-value-cap");
  }
});

// Direct sheet edits and external healing that only write current HP.
// Rest and damage corrections already provide their own nonlethal totals.
Hooks.on("preUpdateActor", (actor, changed) => {
  const hp = changed.system?.attributes?.hp;
  if (game.system.id !== "pf1" || hp?.value == null || hp.nonlethal !== undefined
    || hp.max !== undefined || hp.base !== undefined || changed.flags?.[MODULE]?.lastDamageReceipt) return;
  const current = actor.system.attributes?.hp;
  if (!(current?.nonlethal > 0) || !usesHitPoints(actor)) return;
  const amount = hp.value - current.value;
  if (!(amount > 0) || !Number.isFinite(amount)) return;
  const update = healingUpdate(actor, amount);
  hp.nonlethal = update[NONLETHAL];
  if (hp.value !== update[VALUE]) {
    hp.value = update[VALUE];
    // PF1._preUpdate has already derived the offset from the uncapped value.
    if (hp.offset !== undefined) hp.offset = hp.value - current.max;
  }
});
