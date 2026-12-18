// Load roll modifiers through an established entry point as well: a running
// Foundry server may still serve the manifest from before this file was added.
import {compactTargets} from "./target-window.js";
import "./silver-weapon-damage.js";
import { spellResistanceSource, checkSpellResistance, resistanceLabel } from './spell-resistance.js';
import { MODULE, ALIGNMENTS, materialConfig, escapeHTML as esc } from "./special-materials.js";
import { MATERIALS } from "./special-materials-data.js";
import { preparePrecisionDefense } from "./precision-immunity.js";
import { calculateDamage, componentsFromRolls, applyToHealth, hasRollType } from "./damage-rules.js";
import { focusToken, bindTokenHover } from "./token-navigation.js";
import { activeWards, addWardTraits, pools, poolChanges } from "./spell-wards.js";
import "./afflictions.js";
import { alchemicalHit } from "./affliction-rules.js";
import { fireOrigin } from "./fire-damage.js";

const clone = value => foundry.utils.deepClone(value);
const flag = (doc, key) => doc?.getFlag(MODULE, key);
const pendingClicks = new Set();
const damageJobs = new Map();
Hooks.on("init", () => {
  if (game.system.id !== "pf1") return;
  for (const [key, name] of [['damageReceiptGMOnly', 'Итоговый урон виден только ГМ'], ['templateSavesGMOnly', 'Испытания шаблонов видны только ГМ']]) {
    game.settings.register(MODULE, key, { name, hint: 'Применяется к новым сообщениям. Приватность исходного броска сохраняется.', scope: 'world', config: true, type: Boolean, default: false });
  }
  game.settings.register(MODULE, "damageCalculationGMOnly", {
    name: "Расчёт урона виден только ГМ",
    hint: "Показывает подробный раздел «Расчёт», включая условия преодолённого СУ, только мастеру. Если выключить, расчёт смогут видеть все участники, которым доступно сообщение. Итог урона остаётся видимым.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => globalThis.ui?.chat?.render(true)
  });
});
const modes = { none: "Без урона", full: "Полный урон", half: "Половина исходного урона", oneAndHalf: "Урон ×1,5", criticalOneAndHalf: "Критический урон ×1,5", criticalHalf: "Половина критического урона", critical: "Критический урон", manual: "Итоговый урон вручную", undo: "Урон отменён" };
const gm = () => game.users.activeGM ?? game.users.find(u => u.active && u.isGM);
const canProcess = user => gm() ? gm().id === game.user.id : user?.id === game.user.id;
const authorized = (user, source) => Boolean(user && source && (user.isGM || (!source.blind && (!source.whisper?.length || source.whisper.includes(user.id) || source.user?.id === user.id))));
const owns = (user, actor) => Boolean(user?.isGM || actor?.testUserPermission(user, 'OWNER'));
export function messageAudience(source, key) {
  if (game.settings.get(MODULE, key) === true) return { whisper: game.users.filter(u => u.isGM).map(u => u.id), blind: !game.user.isGM };
  const original = flag(source, 'templateWorkflow')?.source;
  if (original) source = game.messages.get(original) ?? source;
  return { whisper: [...(source?.whisper ?? [])], blind: Boolean(source?.blind) };
}
// An ongoing effect can belong to a world actor with no token on this scene.
async function recipient(source,uuid){
  const bound=flag(source,"damageSnapshot")?.ongoingTarget;
  const doc=await fromUuid(uuid);
  if(!bound)return doc;
  if(doc?.actor?.uuid===bound)return doc;
  if(doc?.uuid===bound&&doc.documentName==="Actor")return {actor:doc,name:doc.name,uuid};
  return null;
}
async function ownsTargets(user, source, receipt = null, row = null, targets = []) {
  if (user?.isGM) return true;
  const uuids = receipt ? [flag(receipt, 'damageReceipt')?.rows?.[row]?.uuid] : targets;
  for (const uuid of uuids) if (uuid && owns(user, (await recipient(source,uuid))?.actor)) return true;
  return false;
}
const health = actor => {
  const hp = actor.system.attributes.hp;
  return { value: Number(hp.value), temp: Number(hp.temp) || 0, nonlethal: Number(hp.nonlethal) || 0, max: Number(hp.max) };
};
const sameHealth = (a, b) => ["value", "temp", "nonlethal", "max"].every(k => a[k] === b[k]);
const healthUpdate = hp => Object.fromEntries(["value", "temp", "nonlethal"].map(k => [`system.attributes.hp.${k}`, hp[k]]));

const ghostTouchNames = new Set(["призрачное касание", "призрачного касания", "ghost touch"]);
function hasGhostTouch(weapon) {
  const effects = materialConfig(weapon).otherEffects;
  return Array.isArray(effects) && effects.some(effect =>
    String(effect?.name ?? "").toLowerCase().split("/").some(part =>
      ghostTouchNames.has(part.trim().replace(/\s+/g, " "))));
}

function usesGhostTouch(item, actor) {
  if (item.type === "weapon") return hasGhostTouch(item);
  if (item.type !== "attack" || item.system?.subType !== "weapon" || !item.id) return false;
  // PF1 records the link on the weapon when it creates a separate attack.
  for (const weapon of actor.items ?? []) {
    if (weapon.type !== "weapon") continue;
    const links = weapon.system?.links?.children;
    if (links?.some(link => link.id === item.id || (item.uuid && link.uuid === item.uuid)) && hasGhostTouch(weapon)) return true;
  }
  return false;
}

export function snapshotAction(use) {
  const action = use.action, item = use.item;
  const ghostTouch = usesGhostTouch(item, use.actor);
  const align = action._pf1ruAlignments ?? flag(item, "alignments") ?? {};
  const enhancementChanges = item.getContextChanges?.("wdamage")?.filter(c => c.modifier === "enh").map(c => Number(c.value) || 0) ?? [];
  return {
    version: 1, actor: use.actor.uuid, itemId: item.id, actionId: action.id ?? action.data?._id,
    ...(alchemicalHit(item,action.data) ? {alchemicalFire:true,fireOrigin:fireOrigin(item,action.data)} : {}),
    targets: Array.from(game.user.targets).map(t => t.document.uuid),
    spell: spellResistanceSource(use),
    attacks: use.shared.chatAttacks.map(atk => {
      const ammo = atk.ammo?.id ? use.actor.items.get(atk.ammo.id) : null;
      const ammoAlign = flag(ammo, "alignments") ?? {};
      return {
        weapon: ["mwak", "rwak"].includes(action.data.actionType) && item.type !== "spell",
        ranged: action.data.actionType === "rwak",
        ...(ghostTouch ? { ghostTouch: true } : {}),
        healing: Boolean(atk.isHealing), nonlethal: Boolean(atk.nonlethal),
        enhancement: Math.max(Number(action.enhancementBonus) || 0, Number(ammo?.system.enh) || 0, ...enhancementChanges),
        material: materialConfig(ammo ?? item).id ?? "",
        alignments: Object.keys(ALIGNMENTS).filter(k => align[k] || ammoAlign[k]),
        criticalMultiplier: Number(action.data.ability?.critMult) || 2,
        damage: atk.damage.rolls.map(r => r.toJSON()), critDamage: atk.critDamage.rolls.map(r => r.toJSON())
      };
    })
  };
}
Hooks.on("pf1PreActionUse", use => {
  if (game.system.id === "pf1" && use.actor) use._pf1ruDamageSnapshot = snapshotAction(use);
});
Hooks.on("pf1PreDisplayActionUse", use => {
  if (game.system.id !== "pf1" || !use.actor) return;
  const snapshot = use._pf1ruDamageSnapshot ?? snapshotAction(use);
  // Script calls can modify the rolled damage after the earlier hook. Keep the final rolls,
  // while preserving the weapon properties and marked targets captured for this attack.
  let finalSnapshot;
  snapshot.attacks = use.shared.chatAttacks.map((atk, i) => {
    const attack = snapshot.attacks[i] ?? (finalSnapshot ??= snapshotAction(use)).attacks[i];
    const final = { ...attack, damage: atk.damage.rolls.map(r => r.toJSON()), critDamage: atk.critDamage.rolls.map(r => r.toJSON()),
      healing: Boolean(atk.isHealing), nonlethal: Boolean(atk.nonlethal) };
    if (use.action?.data?.pf1ruHalfDamage === true && ["weapon","attack"].includes(use.item.type) &&
        !final.healing && final.damage.length) {
      final.halfWeapon = true;
      // Resolve minimum damage independently for the hit and the confirmed critical.
      final.nonlethal = Boolean(atk.rollData?.action?.nonlethal || use.action.data.nonlethal || use.item.system?.properties?.nnl);
      const card = use.shared.templateData?.attacks?.[i] ?? atk;
      for (const critical of [false,true]) {
        if (critical && !final.critDamage.length) continue;
        const group = critical ? card.critDamage : card.damage;
        const hit = weaponDamageParts(critical ? [...final.damage,...final.critDamage] : final.damage);
        group.total = hit.total;
        const key = hit.minimum || final.nonlethal ? "PF1.Nonlethal" : critical ? "PF1.DamageCritical" : "PF1.Damage";
        group.flavor = game.i18n.localize(key)+" ×½";
      }
    }
    return final;
  });
  use.shared.chatData[`flags.${MODULE}.damageSnapshot`] = snapshot;
});

export function actorDefenses(actor) {
  const traits = clone(actor.system.traits ?? {});
  const races = actor.race ? [actor.race] : [...(actor.items ?? [])].filter(i => i.type === "race");
  const isUndead = value => ["undead", "нежить"].includes(String(value ?? "").trim().toLowerCase());
  const undead = isUndead(traits.type) || races.some(r => isUndead(r.system.creatureType) || (Array.isArray(r.system.subTypes) ? r.system.subTypes : [r.system.subTypes]).some(isUndead));
  if (undead) {
    if (typeof traits.di === "string") traits.di = { value: [], custom: traits.di };
    traits.di ??= { value: [], custom: "" }; traits.di.value ??= [];
    if (!traits.di.value.includes("nonlethal")) traits.di.value.push("nonlethal");
  }
  // Material defenses coexist with sheet defenses. The calculator takes the strongest,
  // so a manually entered copy of the same resistance does not stack.
  for (const item of actor.items ?? []) {
    if (item.type !== "equipment" || !item.system.equipped || item.system.melded) continue;
    const material = MATERIALS.find(m => m.id === materialConfig(item).id);
    const category = { lightArmor: 1, mediumArmor: 2, heavyArmor: 3 }[item.system.equipmentSubtype];
    if (!category) continue;
    const append = (key, entry) => {
      if (typeof traits[key] === "string") traits[key] = { value: [], custom: traits[key] };
      traits[key] ??= { value: [], custom: "" }; traits[key].value ??= [];
      traits[key].value.push(entry);
    };
    if (material?.id === "adamantine") append("dr", { amount: category, types: [], operator: true });
    if (material?.resistance) append("eres", { amount: 2, types: [material.resistance], operator: true });
  }
  addWardTraits(traits,activeWards(actor));
  const precisionOnlyFromIncorporeal = preparePrecisionDefense(actor,traits,races);
  return { dr: traits.dr, eres: traits.eres, di: traits.di, dv: traits.dv,
    ...(precisionOnlyFromIncorporeal ? { precisionOnlyFromIncorporeal: true } : {}),
    wardBonus:traits.wardBonus, halfTypes:traits.halfTypes, nonlethalImmune: undead, wards:pools(actor) };
}

// Round the combined hit once. Keep the original dice available for inspection.
function weaponDamageParts(rolls) {
  const raw = rolls.reduce((n,r)=>n+Number(r.total),0);
  const half = Math.floor(raw / 2);
  if (half < 1) return {total:1,minimum:true,rolls:[{...rolls[0],total:1}]};
  let running = 0, assigned = 0;
  const parts = rolls.map(roll=>{
    running += Math.max(0,Number(roll.total));
    const next = Math.min(half,Math.floor(running / 2));
    const total = next - assigned;
    assigned = next;
    return {...roll,total};
  });
  return {total:half,minimum:false,rolls:parts};
}

export function resultFor(attack, traits, mode, amount) {
  if (mode === "manual") {
    if (!Number.isInteger(amount) || amount < 0 || amount > 1000000) throw new Error("Введите целое неотрицательное число урона.");
    return { original: amount, lethal: amount, nonlethal: 0, details: ["Итог введён вручную; защиты повторно не применялись."] };
  }
  if (mode === "none") return { original: 0, lethal: 0, nonlethal: 0, details: ["Урон обнулён по результату испытания или решению мастера."] };
  if (mode === "undo") return { original: 0, lethal: 0, nonlethal: 0, details: [] };
  const critical = ["critical", "criticalHalf", "criticalOneAndHalf"].includes(mode);
  if (critical && !attack.critDamage.length) throw new Error("В этой атаке нет броска критического урона.");
  const original = critical ? [...attack.damage, ...attack.critDamage] : attack.damage;
  if (attack.ghostTouch && traits.precisionOnlyFromIncorporeal) {
    traits = { ...traits, di: { ...traits.di, value: traits.di.value.filter(type => type !== "precision") } };
  }
  const blockPrecision=traits.di?.value?.includes("precision");
  // Keep the fractional carry from blocked dice out of the weapon's ordinary damage.
  const ordered=blockPrecision&&attack.halfWeapon ? [...original].sort((a,b)=>Number(hasRollType(a,"precision"))-Number(hasRollType(b,"precision"))) : original;
  const reduced = attack.halfWeapon && !attack.healing ? weaponDamageParts(ordered) : null;
  const rolls = reduced?.rolls ?? original;
  const nonlethal = attack.nonlethal || Boolean(reduced?.minimum);
  const multiplier = ["oneAndHalf", "criticalOneAndHalf"].includes(mode) ? 1.5 : 1;
  try {
    const result = calculateDamage({ components: componentsFromRolls(rolls, nonlethal, blockPrecision), source: attack, traits, half: ["half", "criticalHalf"].includes(mode), multiplier });
    if (reduced) result.details.unshift(reduced.minimum ? "Половина урона · минимум 1 нелетального урона." : "Половина урона до защиты цели · "+reduced.total);
    return result;
  } catch (error) {
    const totals = rolls.map(r => Number(r.total));
    if (totals.some(n => !Number.isFinite(n))) throw error;
    // An unsupported defense must never reintroduce a blocked precision row.
    const components = rolls.map((roll,i)=>({amount:totals[i],types:blockPrecision&&hasRollType(roll,"precision")?["precision"]:["untyped"],nonlethal:nonlethal||hasRollType(roll,"nonlethal")}));
    const value = [...(traits.nonlethalImmune?["nonlethal"]:[]),...(blockPrecision?["precision"]:[])];
    const result = calculateDamage({ components, source: attack, traits:{di:{value}}, half: ["half", "criticalHalf"].includes(mode), multiplier });
    result.details.unshift("Некоторые типы урона или защиты не распознаны. Проверьте итог списания.");
    return result;
  }
}

const targetImage = row => {
  const src = row.img || "icons/svg/mystery-man.svg";
  return /\.(webm|mp4)(?:[?#]|$)/i.test(src)
    ? `<video src="${esc(src)}" aria-label="${esc(row.name)}" autoplay loop muted playsinline></video>`
    : `<img src="${esc(src)}" alt="${esc(row.name)}">`;
};
const damageSummary = row => {
  if (!row.result || row.mode === "undo") return "";
  const r = row.result;
  return `<div class="pf1ru-damage-summary">${r.drBypassed ? '<div>СУ <span class="pf1ru-damage-bypassed">преодолено</span></div>' : ''}<div>Нанесено урона: <strong>${Math.max(0, r.lethal + r.nonlethal - (r.tempAbsorbed ?? 0))}</strong>${r.nonlethal ? ` (нелетальный: ${r.nonlethal})` : ''}</div>${r.absorbed > 0 ? `<div><span class="pf1ru-damage-absorbed">Поглощено</span>: ${r.absorbed}${r.precisionAbsorbed ? ` (точный урон: ${r.precisionAbsorbed})` : ""}</div>` : ''}${r.tempAbsorbed > 0 ? `<div><span class="pf1ru-damage-absorbed">Поглощено</span> временными ОЗ: ${r.tempAbsorbed}</div>` : ''}</div>`;
};
export const receiptContent = record => `<section class="pf1ru-damage-receipt"><h3>Урон по целям</h3>
  ${record.rows.map((row, i) => `<div class="pf1ru-damage-target"><div class="pf1ru-damage-heading">${targetImage(row)}<span><strong>${esc(row.name)}</strong>: ${row.error ? esc(row.error) + (row.result ? ` Последнее подтверждённое списание: ${row.result.lethal + row.result.nonlethal}.` : "") : esc(modes[row.mode])}</span></div>
  ${damageSummary(row)}
  <div class="pf1ru-damage-buttons">${Object.entries({ ...(row.pending ? { full: "Списать урон" } : {}), undo: "Отменить", manual: "Ввести итог", half: "Вернуть и списать половину", ...(record.hasCritical ? { critical: "Вернуть и списать критический" } : {}) }).map(([mode, title]) => `<button type="button" data-pf1ru-damage="${mode}" data-row="${i}"><i class="fas fa-${{full:"check",undo:"undo",manual:"edit",half:"adjust",critical:"bolt"}[mode]}" aria-hidden="true"></i> ${title}</button>`).join("")}</div></div>`).join("")}
  </section>`;

async function feedback(text, source = null) {
  return ChatMessage.create({ content: `<p class="pf1ru-damage-feedback">${esc(text)}</p>`,
    whisper: [...new Set([game.user.id, ...(source?.user?.id ? [source.user.id] : []), ...game.users.filter(u => u.isGM).map(u => u.id)])] });
}
function manualDialog(callback) {
  new Dialog({ title: "Итоговый урон", content: '<p>Окончательный летальный урон: СУ, сопротивления и уязвимости повторно не применяются. Временные ОЗ поглощают его обычным образом.</p><input name="damage" type="number" min="0" max="1000000" step="1" value="0">',
    buttons: { apply: { label: "Применить", callback: html => {
      const input = html[0].querySelector("input"); if (input.reportValidity()) callback(Number(input.value));
    } }, cancel: { label: "Отмена" } }, default: "apply" }).render(true);
}
async function chooseTemplateRecipients(source) {
  const snapshot = flag(source, "damageSnapshot");
  const area = flag(source, "templateSource") ?? (snapshot && "templateWorkflowSource" in snapshot ? snapshot : null);
  if (!area?.targets?.length) return null;
  const choices = [];
  for (const uuid of new Set(area.targets)) {
    const token = await fromUuid(uuid);
    if (token?.actor && owns(game.user, token.actor) && (game.user.isGM || !token.hidden)) choices.push({ uuid, name: token.name });
  }
  if (!choices.length) return null;
  return new Promise(resolve => new Dialog({
    title: "Кому применить урон?",
    content: '<fieldset><legend>Цели шаблона</legend>' + choices.map((target, i) =>
      '<label style="display:block"><input type="checkbox" name="recipient" value="' + i + '">' + esc(target.name) + '</label>').join("") + '</fieldset>',
    buttons: {
      apply: { label: "Применить", callback: html => resolve([...html[0].querySelectorAll('input:checked')].map(input => choices[input.value].uuid)) },
      cancel: { label: "Отмена", callback: () => resolve([]) }
    }, close: () => resolve([])
  }).render(true));
}
export async function requestDamage(source, index, mode, amount, receipt = null, row = null) {
  if (!source || !authorized(game.user, receipt ?? source)) return;
  // Freeze the recipient selection at click time, before any asynchronous work.
  // Old attack targets remain available for SR/template automation only.
  const snapshot=flag(source,"damageSnapshot");
  let targets = receipt ? [] : snapshot?.ongoingTarget ? snapshot.targets : [...new Set((globalThis.canvas?.tokens?.controlled ?? [])
    .map(token => token.document?.uuid).filter(uuid => typeof uuid === 'string'))];
  const key = `${source.id}:${index}:${receipt?.id ?? ""}:${row ?? ""}`;
  if (pendingClicks.has(key)) return;
  pendingClicks.add(key);
  try {
    if (!receipt && !targets.length) {
      targets = await chooseTemplateRecipients(source);
      if (!targets) ui.notifications.warn('Выделите на карте токен, которому нужно применить урон.');
      if (!targets?.length) return;
    }
    if (!await ownsTargets(game.user, source, receipt, row, targets)) {
      ui.notifications.warn('У вас нет прав владельца выбранной цели.');
      return;
    }
    const id = foundry.utils.randomID();
    const command = { source: source.id, index, mode, amount: amount ?? null, receipt: receipt?.id ?? null, row, targets,
      revision: receipt ? flag(receipt, "damageReceipt").revision : null };
    if (gm()) await game.user.setFlag(MODULE, `damageRequests.${id}`, command);
    else await queueDamageRequest({ id, user: game.user, getFlag: (m, k) => k === 'damageRequest' ? command : undefined,
      delete: async () => {}, update: async data => feedback(data.content.replace(/<[^>]*>/g, ''), source) });
  } finally { pendingClicks.delete(key); }
}

export async function processRequest(request) {
  const command = flag(request, "damageRequest");
  if (!command || flag(request, "damageRequestDone") || !canProcess(request.user)) return;
  const source = game.messages.get(command.source), snapshot = flag(source, "damageSnapshot"), user = request.user;
  // Without a GM, owners can write their own user flags, but not another
  // player's attack message. Each application has its own recovery record.
  const storage = game.user.isGM ? source : game.user;
  const storageKey = game.user.isGM ? command.index : request.id;
  try {
    if (!authorized(user, command.receipt ? game.messages.get(command.receipt) : source) || !snapshot || !Object.hasOwn(modes, command.mode)) throw new Error("Нет доступа к этой атаке.");
    if (!Number.isInteger(command.index) || !snapshot.attacks[command.index]) throw new Error("Атака не найдена.");
    const templateWorkflow = flag(source, "templateWorkflow"), templatePlan = flag(source, "templateDamagePlan");
    const targets = templateWorkflow||snapshot.ongoingTarget ? snapshot.targets : command.targets;
    if(snapshot.ongoingTarget&&(!source.user?.isGM||targets?.length!==1))throw new Error("Не удалось определить цель горения.");
    if(snapshot.ongoingTarget&&!command.receipt&&flag(source,"damageReceipts")?.[command.index]){
      throw new Error("Урон уже применён. Для изменения используйте «Урон по целям».");
    }
    if (!command.receipt && (!Array.isArray(targets) || targets.some(uuid => typeof uuid !== 'string'))) throw new Error('Получатели урона не указаны. Выделите токен и нажмите кнопку урона снова.');
    if (!await ownsTargets(user, source, command.receipt ? game.messages.get(command.receipt) : null, command.row, targets ?? [])) { await request.delete(); return; }
    if (templateWorkflow && (!source.user?.isGM || (!command.receipt && templateWorkflow.status !== "applying"))) throw new Error("Список целей ещё не подтверждён или уже обработан.");
    const attack = snapshot.attacks[command.index];
    if (attack.healing) throw new Error("Эта карточка содержит лечение, а не урон.");
    let receipt = command.receipt ? game.messages.get(command.receipt) : null;
    const history = flag(storage, 'damageRequestHistory') ?? [];
    if (history.includes(request.id)) { await request.delete(); return; }
    let record;
    if (receipt) {
      record = clone(flag(receipt, "damageReceipt"));
      if (!record || record.source !== source.id || record.index !== command.index) throw new Error("Неверная ссылка на атаку.");
      if (record.revision !== command.revision) throw new Error("Это списание уже изменилось. Используйте обновлённое сообщение.");
      if (!Number.isInteger(command.row) || !record.rows[command.row]) throw new Error("Цель не найдена.");
      const target = record.rows[command.row];
      const token = await recipient(source,target.uuid);
      const actor = token?.actor?.uuid === target.actorUuid ? token.actor : null;
      if (!receipt.user?.isGM && !owns(receipt.user, actor)) throw new Error('Автор уведомления не владеет этой целью.');
      // A player cannot edit a GM-authored message while the GM is offline.
      // Publish the replacement as a new own message; the actor marker makes
      // the previous revision obsolete for this target.
      if (!game.user.isGM && receipt.user?.id !== game.user.id) { record.replacesReceipt = receipt.id; receipt = null; }
    } else {
      if (!targets.length) throw new Error('Выделите на карте токен, которому нужно применить урон.');
      record = { largeTemplate:templateWorkflow?.rows?.length>4, source: source.id, index: command.index, applicationId: request.id, revision: 0, mode: command.mode, hasCritical: attack.critDamage.length > 0, rows: [] };
      const seen = new Set();
      for (const uuid of targets) {
        const token = await recipient(source,uuid), actor = token?.actor;
        if(snapshot.ongoingTarget&&!actor)throw new Error("Персонаж с горением больше недоступен.");
        if (!owns(user, actor)) continue;
        if (!actor) { record.rows.push({ uuid, name: "Удалённая цель", error: "Токен или актёр больше не существует." }); continue; }
        // Two linked tokens can share the same HP document; do not damage it twice for one hit.
        if (seen.has(actor.uuid)) continue;
        seen.add(actor.uuid);
        record.rows.push({ uuid, actorUuid: actor.uuid, name: token.name, img: token.texture?.src ?? actor.img, before: health(actor), after: health(actor), traits: actorDefenses(actor) });
      }
      // Reserve the attack before any HP write. Recovery state lives on the source,
      // so only the completed receipt creates a chat message.
      if (!record.rows.length) { await request.delete(); return; }
    }
    await storage.setFlag(MODULE, 'damageRequestHistory', [...history.slice(-99), request.id]);
    if (!receipt) await storage.setFlag(MODULE, `damagePending.${storageKey}`, record);
    const indices = command.receipt ? [command.row] : record.rows.map((_, i) => i);
    const newHits = [];
    for (const i of indices) {
      const row = record.rows[i];
      try {
        const token = row.actorUuid && await recipient(source,row.uuid);
        const actor = token?.actor?.uuid === row.actorUuid ? token.actor : null;
        if (!actor) throw new Error("Цель больше не существует; её ОЗ не изменены.");
        if (!owns(user, actor)) { row.pending = true; row.error = 'Ожидает ГМ или владельца этого актёра.'; continue; }
        if (!command.receipt || row.pending) { row.before = health(actor); row.after = health(actor); row.traits = actorDefenses(actor); }
        const config = game.settings.get("pf1", "healthConfig");
        if (config?.variants?.[actor.type === "character" ? "pc" : "npc"]?.useWoundsAndVigor) throw new Error("Вариант ран и бодрости требует штатного расчёта PF1; ОЗ не изменены.");
        if (!sameHealth(health(actor), row.after)) throw new Error("ОЗ уже изменились после этого списания. Автоматическая замена отменена, чтобы сохранить последующее лечение или урон.");
        if (row.result && record.applicationId) {
          const marker = flag(actor, 'lastDamageReceipt');
          if (marker?.id !== record.applicationId || marker.revision !== row.appliedRevision) throw new Error('После этого уведомления уже было другое списание. Используйте последнее уведомление.');
        }
        const planned = templateWorkflow && !command.receipt
          ? (Array.isArray(templatePlan) ? templatePlan.find(p => p.uuid === row.uuid)
            : templatePlan?.[row.uuid] ?? foundry.utils.getProperty(templatePlan ?? {}, row.uuid)) : null;
        if (templateWorkflow && !command.receipt && !["full", "half", "none"].includes(planned?.mode)) throw new Error("Для цели не подтверждена доля урона.");
        const mode = planned?.mode ?? (command.mode === "half" && row.basis === "critical" ? "criticalHalf" : command.mode);
        const resistance = !['manual', 'undo'].includes(mode) ? await checkSpellResistance(source, row.uuid) : null;
        const result = resultFor(attack, row.traits, resistance?.success === false ? 'none' : mode, command.amount);
        if (resistance && !resistance.skipped) result.details.unshift(resistanceLabel(resistance));
        if (planned?.note) result.details.unshift(planned.note);
        const after = command.mode === "undo" ? clone(row.before) : applyToHealth(row.before, result);
        if (mode === "undo") result.details.push("Восстановлены ОЗ, временные ОЗ и нелетальный урон до этого списания.");
        else if (row.before.temp > after.temp) { result.tempAbsorbed = row.before.temp - after.temp; result.details.push(`Поглощено временными ОЗ: ${result.tempAbsorbed}`); }
        // Persist a recovery record before the actor update, and a marker atomically with HP.
        // On an interrupted write this is evidence for the GM, never a reason to apply it twice.
        record.inProgress = { row: i, before: row.after, after };
        if (receipt) await receipt.setFlag(MODULE, "damageReceipt", record);
      else await storage.setFlag(MODULE, `damagePending.${storageKey}`, record);
        if (!canProcess(user) || !owns(user, actor) || !sameHealth(health(actor), row.after)) throw new Error("ОЗ, права или активный мастер изменились во время расчёта. Это списание не выполнено.");
        const protection = poolChanges(actor,row.traits.wards,row.result?.spent,result.spent);
        if(snapshot.ongoingTarget&&!command.receipt){
          const used=flag(actor,"appliedBurns")??[];
          if(used.includes(source.id))throw new Error("Этот урон от горения уже применён.");
          protection[`flags.${MODULE}.appliedBurns`]=[source.id,...used.slice(0,49)];
        }
        await actor.update({ ...healthUpdate(after), ...protection, [`flags.${MODULE}.lastDamageReceipt`]: { id: record.applicationId ?? receipt?.id ?? request.id, revision: record.revision + 1 } });
        if (!sameHealth(health(token.actor), after)) throw new Error("Итоговые ОЗ цели отличаются от расчёта. Проверьте лист перед повторным списанием.");
        if (!row.result && !["none","undo"].includes(mode) && resistance?.success !== false) newHits.push(i);
        row.after = after; row.result = result; row.error = null; row.mode = mode; row.pending = false;
        row.appliedRevision = record.revision + 1;
        if (["critical", "criticalHalf", "criticalOneAndHalf"].includes(mode)) row.basis = "critical";
      } catch (error) { row.error = error.message; }
      record.inProgress = null;
      if (receipt) await receipt.setFlag(MODULE, "damageReceipt", record);
      else await storage.setFlag(MODULE, `damagePending.${storageKey}`, record);
    }
    record.mode = command.mode; record.revision++;
    if (receipt) await receipt.update({ content: receiptContent(record), [`flags.${MODULE}.damageReceipt`]: record });
    else {
      receipt = await ChatMessage.create({ content: receiptContent(record), ...messageAudience(source, 'damageReceiptGMOnly'), flags: { [MODULE]: { damageReceipt: record } } });
      if(!snapshot.ongoingTarget||record.rows.some(r=>r.result&&!r.error))await storage.setFlag(MODULE, `damageReceipts.${storageKey}`, receipt.id);
      await storage.unsetFlag(MODULE, `damagePending.${storageKey}`);
    }
    if (newHits.length&&!snapshot.ongoingTarget) globalThis.Hooks?.callAll?.("pf1ruDamageApplied", source, record, newHits, receipt);
    await request.delete();
    return receipt;
  } catch (error) {
    await request.update({ content: `<p>${esc(error.message)}</p>`, [`flags.${MODULE}.damageRequestDone`]: true });
  }
}
export function queueDamageRequest(request) {
  const command = flag(request, "damageRequest");
  if (!command) return Promise.resolve();
  const source = game.messages.get(command.source);
  const receipt = command.receipt && flag(game.messages.get(command.receipt), "damageReceipt");
  const targets = receipt ? [receipt.rows?.[command.row]?.uuid] : flag(source, "templateWorkflow")||flag(source,"damageSnapshot")?.ongoingTarget
    ? flag(source, "damageSnapshot")?.targets : command.targets;
  const keys = new Set(["source:" + command.source]);
  if (!game.user.isGM) keys.add("writer:" + game.user.id);
  for (const uuid of Array.isArray(targets) ? targets : []) {
    if (typeof uuid !== "string") continue;
    const actor = globalThis.fromUuidSync?.(uuid, {strict: false})?.actor;
    keys.add(actor?.uuid ?? uuid);
  }
  const prior = [...keys].map(key => damageJobs.get(key)).filter(Boolean);
  const result = Promise.allSettled(prior).then(() => processRequest(request)).finally(() => {
    for (const key of keys) if (damageJobs.get(key) === result) damageJobs.delete(key);
  });
  for (const key of keys) damageJobs.set(key, result);
  return result;
}
Hooks.on('updateUser', (document, change, options, userId) => {
  if (game.system.id !== 'pf1' || gm()?.id !== game.user.id || document.id !== userId) return;
  const commands = foundry.utils.getProperty(foundry.utils.expandObject(change), `flags.${MODULE}.damageRequests`);
  for (const [id, command] of Object.entries(commands ?? {})) {
    if (id.startsWith('-=') || !command) continue;
    const user = game.users.find(u => u.id === userId);
    queueDamageRequest({ id, user, getFlag: (m, k) => k === 'damageRequest' ? command : undefined,
      delete: () => document.unsetFlag(MODULE, `damageRequests.${id}`),
      update: async data => { await feedback(data.content.replace(/<[^>]*>/g, ''), game.messages.get(command.source)); await document.unsetFlag(MODULE, `damageRequests.${id}`); } });
  }
});
// The server supplies userId for this document update. Never trust a sender ID
// inside the flag payload. Existing authorization checks still run on the GM.
Hooks.on("updateChatMessage", (source, change, options, userId) => {
  if (game.system.id !== "pf1" || gm()?.id !== game.user.id) return;
  const requests = foundry.utils.getProperty(foundry.utils.expandObject(change), `flags.${MODULE}.damageRequests`);
  for (const [id, command] of Object.entries(requests ?? {})) {
    if (id.startsWith("-=") || !command || command.source !== source.id) continue;
    const user = game.users.find(u => u.id === userId);
    const request = { id, user, getFlag: (module, key) => key === "damageRequest" ? command : undefined,
      delete: () => source.unsetFlag(MODULE, `damageRequests.${id}`),
      update: async data => { await feedback(data.content.replace(/<[^>]*>/g, ""), source); await source.unsetFlag(MODULE, `damageRequests.${id}`); } };
    queueDamageRequest(request);
  }
});

function colorVisibleAttackResults(message, root) {
  const selector = '.chat-attack[data-index] > table > tbody > tr.attack';
  if (!root.querySelector(selector + ' > td.roll > span:only-child:not([class])')) return;
  const template = document.createElement('template');
  template.innerHTML = message.content;
  const original = new Map(Array.from(template.content.querySelectorAll(selector), row =>
    [row.closest('.chat-attack').dataset.index, row]));
  for (const row of root.querySelectorAll(selector)) {
    const source = original.get(row.closest('.chat-attack').dataset.index);
    if (!source || row.cells.length !== source.cells.length) continue;
    for (const cell of row.cells) {
      const total = cell.querySelector(':scope > span:only-child:not([class])');
      const roll = source.cells[cell.cellIndex].querySelector(':scope > a.inline-roll');
      if (!total || !roll || total.textContent.trim() !== roll.textContent.trim()) continue;
      // Same precedence as PF1. Copy only the visual state to the sanitized number.
      const color = ['failure', 'success', 'critical-threat'].find(state => roll.classList.contains(state));
      if (color) total.dataset.pf1ruRollColor = color;
    }
  }
}

Hooks.on("renderChatMessage", async (message, html) => {
  if (game.system.id !== "pf1") return;
  const root = html[0] ?? html, receipt = flag(message, "damageReceipt"), snapshot = flag(message, "damageSnapshot");
  if(snapshot?.ongoingTarget){
    root.querySelector(".pf1.chat-card")?.classList.add("pf1ru-ongoing-damage");
  }
  if (!game.user.isGM && message.isContentVisible && typeof message.content === 'string'
    && (!message.whisper?.length || message.whisper.includes(game.user.id) || (message.isAuthor && !message.blind))) {
    // Let PF1 finish replacing the original links regardless of hook registration order.
    queueMicrotask(() => colorVisibleAttackResults(message, root));
  }
  if (receipt) {
    root.querySelectorAll('.pf1ru-damage-receipt > p.notes').forEach(note => note.remove());
    // Also enhance old receipts, without rewriting their saved HTML or HP.
    root.querySelectorAll('.pf1ru-damage-heading').forEach((heading, index) => {
      const picture = heading.querySelector('img, video');
      if (!picture || picture.closest('[data-pf1ru-focus]')) return;
      const button = document.createElement('button'); button.type = 'button';
      button.className = 'pf1ru-damage-token'; button.dataset.pf1ruFocus = String(index);
      button.title = 'Найти токен: ' + (receipt.rows[index]?.name ?? '');
      button.setAttribute('aria-label', button.title);
      picture.replaceWith(button); button.append(picture);
      const uuid=receipt.rows[index]?.uuid;
      const target=uuid?.startsWith("Actor.")?globalThis.canvas?.tokens?.placeables?.find(t=>t.actor?.uuid===uuid)?.document?.uuid:uuid;
      if(!target){button.replaceWith(picture);return;}
      bindTokenHover(button, target);
      button.addEventListener('click', async () => {
        try { await focusToken(target); }
        catch (error) { ui.notifications.warn(error.message); }
      });
    });
    // Shared HTML contains only the summary. Add details for this viewer, so the
    // GM's rendered view is never saved into the content seen by everyone else.
    const showCalculation = game.user.isGM || game.settings.get(MODULE, "damageCalculationGMOnly") === false;
    root.querySelectorAll(".pf1ru-damage-target").forEach((target, index) => {
      for (const old of target.querySelectorAll(":scope > details")) old.remove();
      const details = receipt.rows?.[index]?.result?.details;
      if (!showCalculation || !details?.length) return;
      const element = document.createElement("details"); element.className = "pf1ru-damage-calculation";
      element.innerHTML = `<summary>Расчёт</summary>${details.map(text => `<div>${esc(text)}</div>`).join("")}`;
      const buttons = target.querySelector(".pf1ru-damage-buttons");
      if (buttons) buttons.before(element); else target.append(element);
    });
    const source = game.messages.get(receipt.source);
    if(flag(source,"damageSnapshot")?.ongoingTarget){
      root.querySelectorAll(".pf1ru-damage-target").forEach((el,i)=>{
        if(receipt.rows[i]?.mode!=="undo"||el.querySelector('[data-pf1ru-damage="full"]'))return;
        const button=document.createElement("button");
        button.type="button";button.dataset.pf1ruDamage="full";button.dataset.row=String(i);
        button.textContent="Применить полный урон";
        el.querySelector(".pf1ru-damage-buttons")?.prepend(button);
      });
    }
    for (const button of root.querySelectorAll("[data-pf1ru-damage]")) {
      button.hidden = !source || !authorized(game.user, message);
      if (!game.user.isGM) { button.hidden = true; button.hidden = !source || !authorized(game.user, message) || !await ownsTargets(game.user, source, message, Number(button.dataset.row)); }
      button.addEventListener("click", () => {
        const mode = button.dataset.pf1ruDamage, row = Number(button.dataset.row);
        const execute = amount => requestDamage(source, receipt.index, mode, amount, message, row);
        if (mode === "manual") manualDialog(execute); else execute();
      });
    }
    if(receipt.largeTemplate || flag(source,"templateWorkflow"))compactTargets(message,root,receipt,true);
    return;
  }
  for (const container of root.querySelectorAll(".chat-attack[data-index]")) {
    // Native buttons also cover healing and older cards without our snapshot.
    for (const heading of container.querySelectorAll('th')) {
      const buttons = [...heading.querySelectorAll('[data-action="applyDamage"]')];
      if (!buttons.length || heading.querySelector('[data-pf1ru-multiplier]')) continue;
      const total = Number(buttons[0].dataset.value);
      if (!Number.isFinite(total)) continue;
      const button = buttons[0].cloneNode(true);
      button.dataset.value = String(Math.trunc(total * 1.5));
      button.dataset.pf1ruMultiplier = '1.5';
      button.dataset.tooltip = total < 0 ? 'Применить лечение ×1,5' : 'Применить урон ×1,5';
      button.title = button.dataset.tooltip;
      button.setAttribute('aria-label', button.dataset.tooltip);
      button.classList.add('pf1ru-damage-one-and-half');
      button.innerHTML = '<i class="fas fa-hammer"></i><i class="absolute">1,5</i>';
      heading.classList.add('pf1ru-damage-actions');
      if (heading.parentElement.querySelectorAll('th [data-action="applyDamage"]').length > buttons.length) {
        const actions = document.createElement('span');
        actions.className = 'pf1ru-critical-actions';
        buttons[0].before(actions);
        actions.append(...buttons, button);
      } else buttons.at(-1).after(button);
    }
    const index = Number(container.dataset.index), attack = snapshot?.attacks[index];
    if (!attack || attack.healing || !attack.damage.length) continue;
    for (const button of container.querySelectorAll('[data-action="applyDamage"]')) button.hidden = false;
    if (container.dataset.pf1ruDamageBound) continue;
    container.dataset.pf1ruDamageBound = 'true';
    // Capture before PF1's delegate so the same click cannot apply damage twice.
    container.addEventListener("click", event => {
      const button = event.target.closest('[data-action="applyDamage"]');
      if (!button || !container.contains(button)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (!authorized(game.user, message)) return;
      const th = button.closest("th"), critical = th?.parentElement.classList.contains("damage") && th.cellIndex > 0;
      const half = button.querySelector("i.absolute")?.textContent.trim() === "½";
      const oneAndHalf = button.dataset.pf1ruMultiplier === '1.5';
      requestDamage(message, index, critical ? (oneAndHalf ? 'criticalOneAndHalf' : half ? "criticalHalf" : "critical") : oneAndHalf ? 'oneAndHalf' : half ? "half" : "full");
    }, true);
  }
});
