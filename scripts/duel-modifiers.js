// IDs from «Перевод под Пыво». Retain aliases for imported and user-created items.
// Keep "+" significant: Рассеивающая магия and Рассеивающая магия + stack.
const normalize = s => String(s || "").toLowerCase().replace(/ё/g,"е").replace(/[^\p{L}\d+]/gu,"");
const definitions = [
  ["focus","B80lpUbVpWIfZbcn","Рассеивающая магия","Dispel Focus"],
  ["greater","Z9dpZAxJunuJl4ag","Рассеивающая магия +","Greater Dispel Focus","Рассеивающая магия, высшая"],
  ["penetration","bH5hsO3By9X7ptMu","Проникновение магии","Magic Penetration"],
  ["sage","cRPirO9nozvmig0X","Мудрое заклинание (Охотник на ведьм)","Spell Sage (Witch Hunter)","Мудрое заклинание"],
  ["signature","ZklwWQCaXVWyRkD3","Мастерство (Колдовство)","Signature Skill (Spellcraft)"],
  ["defense","OFgRJvHMFn0AzhYw","Знающая защита (Охотник на ведьм)","Knowledgeable Defense (Witch Hunter)","Знающая защита"],
  ["feedback","noBQFQLqmBOZJ4P7","Необузданный отклик","Wild Feedback"],
  ["parry","KCBRlDnGUwETayeP","Парирование заклинания","Parry Spell"],
  ["loophole","qLKajGjRnJikIu7g","Ответная ловушка","Countering Loophole"],
  ["kimono","nK5IEVfdaXUc58zo","Кимоно иных миров","Otherworldly Kimono"],
  ["scepter","auzXTbmjtDuFz9QQ","Скипетр небес","Scepter of Heaven"],
  ["blessed","16iAjib4eK1iWsVK","Благословлённый","Blessed"],
  ["sr","Eox51HasxEIRUxGQ","Преодолевающая магия","Spell Penetration","Greater Spell Penetration","Преодолевающая магия +"],
  ["improved","BYQYt0IwaQeyUInS","Мастер контрзаклинаний","Improved Counterspell"],
  ["mastery","neZeDXTiCMIrkehi","Мастерство контрзаклинаний","Counterspell Mastery"],
  ["exploit","u5P7HCfXumP5xjBD","Контрзаклинание","Counterspell"],
  ["destructive","AARN2zKKZLwHmNyE","Разрушительное рассеивание","Destructive Dispel"]
];
const byId = new Map(), byName = new Map();
for (const [key,id,...names] of definitions) {
  byId.set(id,key);
  for (const name of names) byName.set(normalize(name),key);
}
function featureKey(item) {
  const uuid = item.flags?.core?.sourceId || item._stats?.compendiumSource || "";
  const from = byId.get(uuid.split(".").pop()) ?? byId.get(item.id);
  if (from) return from;
  for (const name of item.name.split("/")) {
    const key = byName.get(normalize(name));
    if (key) return key;
  }
}
function activeFeatures(actor) {
  const found = new Map();
  for (const item of actor.items) {
    if (!["feat","buff","equipment","weapon","trait"].includes(item.type)) continue;
    const sys = item.system;
    if (item.isActive === false || sys.disabled || sys.active === false) continue;
    if (item.type === "buff" && !sys.active) continue;
    if (["equipment","weapon"].includes(item.type) && !sys.equipped) continue;
    const key = featureKey(item);
    if (key && !found.has(key)) found.set(key,item);
  }
  return found;
}
const signed = n => n >= 0 ? "+" + n : String(n);
function sheetSources(actor, path) {
  return (actor.sourceDetails?.[path] || []).filter(x => x.name && Number(x.value));
}
function hasSource(list, item) {
  const name = normalize(item.name);
  return list.some(x => {
    const source = normalize(x.name);
    const end = source.indexOf(name) + name.length;
    return end >= name.length && source[end] !== "+";
  });
}
function opponent(target) {
  const speaker = target.id && game.messages.get(target.id)?.speaker;
  const token = speaker && game.scenes?.get(speaker.scene)?.tokens?.get(speaker.token);
  return {actor:token?.actor || (speaker && game.actors.get(speaker.actor)), token};
}
function feedbackRange(actor, token) {
  const board = globalThis.canvas;
  if (!board?.ready || !token?.object || token.parent !== board.scene) return null;
  const own = actor.token?.object ? [actor.token.object] : actor.getActiveTokens?.() ?? [];
  if (own.length !== 1 || !own[0].center || !token.object.center) return null;
  const units = String(board.scene.grid?.units ?? "").toLowerCase();
  const feet = ["ft","feet","фт","фт.","футы","фут"].includes(units);
  const meters = ["m","м","метры"].includes(units);
  if (!feet && !meters) return null;
  const d = board.grid.measureDistance(own[0].center, token.object.center, {gridSpaces:true});
  if (!Number.isFinite(d)) return null;
  return Math.hypot(d,(own[0].document.elevation ?? 0)-(token.elevation ?? 0)) <= (feet ? 100 : 30.48);
}

export function modifiers(actor, entry, target, recognized) {
  const features = activeFeatures(actor);
  const skill = [...sheetSources(actor,"system.skills.spl.mod"),...sheetSources(actor,"system.skills.spl.changeBonus")];
  const book = entry?.item.system.spellbook || "primary";
  const cl = entry ? sheetSources(actor,`system.attributes.spells.spellbooks.${book}.cl.total`) : [];
  const result = {identify:[],counter:[],included:[],notes:[],success:[],failure:[]};
  const dispel = !!entry?.special;
  const level = Number(actor.system.attributes?.hd?.total ?? actor.system.details?.level?.value ?? 0);
  const {actor:enemy,token} = opponent(target);
  const evilOutsider = enemy?.system?.traits?.type === "outsider" && /^(le|ne|ce)$/i.test(enemy.system.details?.alignment);
  for (const [key,item] of features) {
    const name = item.name.split("/")[0].trim();
    const note = text => result.notes.push(name + " · " + text);
    const add = (value, phase="counter") => {
      if (!Number.isFinite(value) || !value) return;
      if (hasSource(phase === "counter" ? cl : skill, item)) return;
      result[phase].push({name,value});
    };
    switch (key) {
      case "sage":
        if (!dispel) add(Number(actor.system.abilities?.wis?.mod),"identify");
        break;
      case "focus":
      case "greater":
      case "penetration":
        if (dispel) add(key === "penetration" && level >= 9 ? 4 : 2);
        else note("только для проверки рассеивания");
        break;
      case "kimono": if (entry) add(4); break;
      case "blessed":
        if (evilOutsider) add(2);
        else if (!enemy) note("+2 к УЗ против злого потустороннего существа, проверьте цель");
        break;
      case "scepter":
        if (dispel && /^(lg|ng|cg)$/i.test(actor.system.details?.alignment)) {
          if (evilOutsider || target.evil) add(2);
          else note("+2 только против злого потустороннего существа или магии с дескриптором «Зло»");
        }
        break;
      case "signature":
        if (Number(actor.system.skills?.spl?.rank) >= 20) {
          result.signature = true;
          note("Колдовство −20 против той же СЛ даёт +2 к УЗ при успехе");
        } else note("дополнительная проверка доступна с 20 пунктов Колдовства");
        break;
      case "parry":
        note("при успехе проверьте возможность отражения");
        result.success.push("Парирование заклинания · Отразите заклинание в противника, если оно допускает отражение. Лучи, области и касание не отражаются.");
        break;
      case "loophole":
        if (target.school === "enc") {
          note("при успехе можно вернуть обольщение или принуждение");
          result.success.push("Ответная ловушка · Если это обольщение или принуждение доступного вам круга, перенаправьте его на заклинателя.");
        }
        break;
      case "feedback": {
        const near = feedbackRange(actor,token);
        result.feedback = near === true;
        note(near === false ? "заклинатель дальше 100 футов" : "при успехе 1d6 + круг в пределах 100 футов");
        if (near === null) result.success.push("Необузданный отклик · Если заклинатель в пределах 100 футов, нанесите 1d6 + " + target.level + " урона.");
        break;
      }
      case "defense": {
        const levels = actor.getRollData?.().classes?.inquisitor?.level;
        if (levels >= 2 && (!dispel || recognized)) {
          const value = Math.min(5,1+Math.floor((levels-2)/4));
          const text = "+" + value + " к испытаниям или КБ против распознанного заклинания";
          note(text);
          result.failure.push(name + " · " + text + ".");
        }
        break;
      }
      case "sr": note("действует при преодолении УкМ, здесь бонуса нет"); break;
      case "improved": note("обычное контрзаклинание, без прибавки к дуэльной проверке"); break;
      case "mastery": note("отдельное прерывающее действие, использование не тратится"); break;
      case "exploit": note("техника арканиста требует отдельного расхода мистерии, здесь не применяется"); break;
      case "destructive": if (dispel) note("только при прицельном рассеивании"); break;
    }
  }
  for (const [label,details] of [["Колдовство",skill],["УЗ",cl]]) {
    for (const src of details) result.included.push(`${label} · ${src.name} ${signed(Number(src.value))}`);
  }
  result.included = [...new Set(result.included)];
  return result;
}

// Notes may describe unrelated checks. Keep them separate from numerical changes.
export function sheetNotes(actor, book) {
  const notes = new Set();
  for (const [label,path] of [["Колдовство","skill.spl"],["УЗ","spell.cl."+book]]) {
    if (label === "УЗ" && !book) continue;
    if (label === "Колдовство" && !actor.system.skills?.spl) continue;
    try {
      for (const src of actor.getContextNotes?.(path) ?? []) {
        for (const text of src.notes || []) {
          if (typeof text !== "string" || !text.trim()) continue;
          notes.add([label,src.item?.name?.split("/")[0].trim(),text.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim()].filter(Boolean).join(" · "));
        }
      }
    } catch { /* Older sheets may omit notes for a skill or book. */ }
  }
  return [...notes];
}

const PARTY = "pf1e-party-folder";
const flag = (doc,name) => doc?.getFlag?.(PARTY,name);
export function heroState(actor) {
  if (!game.modules.get(PARTY)?.active || game.settings.get(PARTY,"heroPointsEnabled") === false) return null;
  const seen = new Set();
  let folder = actor.folder;
  while (folder) {
    if (typeof folder === "string") folder = game.folders?.get(folder);
    if (!folder || seen.has(folder.id)) return null;
    seen.add(folder.id);
    if (flag(folder,"isPartyFolder")) break;
    folder = folder.folder;
  }
  if (!folder) return null;
  const party = game.actors.find(a=>flag(a,"isParty") && (flag(a,"partyKey") || "main") === (flag(folder,"partyKey") || "main"));
  if (!party) return null;
  const count = Number(flag(party,"heroPoints")?.[actor.id] ?? 0);
  const allowed = actor.isOwner && party.testUserPermission(game.user,"OWNER");
  return {party,count,allowed:allowed && Number.isInteger(count) && count>0,reason:allowed ? "Нет геройских очков" : "Недостаточно прав в Party Folder"};
}

// Update just this member. Do not write a stale copy of the entire party balance.
export async function payHero(actor) {
  const state = heroState(actor);
  if (!state?.allowed) throw Error(state?.reason ?? "Геройские очки недоступны.");
  const {party,count} = state;
  const path = `flags.${PARTY}.heroPoints.${actor.id}`;
  const balance = () => flag(party,"heroPoints")?.[actor.id];
  await party.update({[path]:count-1},{render:false});
  if (balance() !== count-1) throw Error("Не удалось подтвердить расход геройского очка.");
  return async () => {
    if (balance() !== count-1) throw Error("Запас партии изменился. Проверьте возврат геройского очка.");
    await party.update({[path]:count},{render:false});
    if (balance() !== count) throw Error("Проверьте возврат геройского очка в партии.");
  };
}
