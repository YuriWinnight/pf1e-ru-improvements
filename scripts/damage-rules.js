// Pure PF1 damage rules. No documents or mutable actor data are used here.
export const PHYSICAL = ["slashing", "piercing", "bludgeoning"];
export const ENERGY = ["fire", "cold", "electric", "acid", "sonic", "earth", "water"];
const aliases = {
  earth: ["земля","землёй","земли"], water: ["вода","водой","воды"],
  slashing: ["режущий", "режущее", "рубящий", "s"], piercing: ["колющий", "колющее", "p"],
  bludgeoning: ["дробящий", "дробящее", "b"], fire: ["огонь", "огненный", "огню"],
  cold: ["холод", "холоду"], electric: ["electricity", "электричество", "электричеству"],
  acid: ["кислота", "кислоте"], sonic: ["звук", "звуковой", "звуку"],
  force: ["сила", "силовой"], positive: ["позитивный", "положительная энергия"],
  negative: ["негативный", "отрицательная энергия"], untyped: ["без типа"],
  precision: ["точный", "точный урон", "урон за точность", "точному урону", "precision damage", "precision-based damage"], nonlethal: ["нелетальный", "несмертельный"],
  coldIron: ["cold iron", "coldiron", "холодное железо", "холодным железом"],
  silver: ["серебро", "алхимическое серебро", "alchemical silver", "mithral", "мифрал"],
  adamantine: ["адамантин", "адамантиновый"], magic: ["магия", "магическое", "магический", "magical"],
  good: ["добро", "добром", "добрый"], evil: ["зло", "злом", "злой"],
  lawful: ["law", "порядок", "порядком", "закон", "принципиальность"],
  chaotic: ["chaos", "хаос", "хаосом", "хаотичность"],
  physical: ["физический", "физический урон"], energy: ["энергия", "стихии"],
  all: ["все", "любой урон"], "-": ["—", "–", "nothing", "ничем"]
};
const normalize = v => String(v ?? "").trim().toLowerCase().replaceAll("ё", "е").replaceAll("-", " ").replace(/\s+/g, " ");
export function damageKey(value) {
  if (["-", "—", "–"].includes(String(value).trim())) return "-";
  const n = normalize(value);
  for (const [key, names] of Object.entries(aliases)) if ([key, ...names].some(v => normalize(v) === n)) return key;
  return null;
}
const splitEntries = text => String(text ?? "").split(/[;,\n]+/).map(v => v.trim()).filter(Boolean);
export function expression(value) {
  const s = String(value ?? "").trim();
  if (!s) return [["-"]];
  // OR of AND groups: both qualities are needed for "cold iron AND good".
  return s.split(/\s+(?:or|или)\s+|\s*[|,]\s*/i).map(group => group.split(/\s+(?:and|и)\s+|\s*&\s*/i).map(part => {
    const key = damageKey(part);
    if (!key) throw new Error(`Не распознано свойство защиты: «${part}». Уточните запись или введите итоговый урон вручную.`);
    return key;
  }));
}
export function resistanceEntries(trait, kind = "dr") {
  const result = [];
  for (const row of (typeof trait === "object" && Array.isArray(trait?.value) ? trait.value : [])) {
    const amount = Number(row.amount);
    if (!Number.isFinite(amount) || amount < 0) throw new Error("Некорректное значение защиты.");
    if (!amount) continue;
    const types = (row.types ?? []).filter(Boolean);
    const groups = types.map(v => expression(v));
    const or = row.operator !== false && row.operator !== "false";
    let clauses = or ? groups.flat() : groups.reduce((a, b) => a.flatMap(x => b.map(y => [...x, ...y])), [[]]);
    if (!types.length) clauses = [["-"]];
    result.push({ amount, clauses });
  }
  const custom = typeof trait === "string" ? trait : trait?.custom;
  const entries = kind === "dr" ? String(custom ?? "").split(/[;\n]+|,(?=\s*(?:DR|СУ)?\s*\d+\s*\/)/i).map(s => s.trim()).filter(Boolean) : splitEntries(custom);
  for (const entry of entries) {
    let match = entry.match(/^(?:DR|СУ)?\s*(\d+)\s*\/\s*(.+)$/i);
    if (!match && kind !== "dr") {
      match = entry.match(/^(\d+)\s+(.+)$/);
      if (!match) { const m = entry.match(/^(.+?)\s+(\d+)$/); if (m) match = [m[0], m[2], m[1]]; }
    }
    if (!match) throw new Error(`Не распознана защита: «${entry}». Используйте, например, «10/холодное железо и добро» или «огонь 10».`);
    result.push({ amount: Number(match[1]), clauses: expression(match[2]) });
  }
  return result;
}
export function traitTypes(trait) {
  const values = [...(Array.isArray(trait?.value) ? trait.value : []), ...splitEntries(typeof trait === "string" ? trait : trait?.custom)];
  return new Set(values.map(v => {
    const key = damageKey(v);
    if (!key) throw new Error(`Не распознана невосприимчивость/уязвимость: «${v}». Введите итоговый урон вручную.`);
    return key;
  }));
}
export function bypassProperties(source = {}) {
  const props = new Set(source.alignments ?? []);
  const material = source.material;
  if (material === "cold-iron") props.add("coldIron");
  if (["silver", "mithral", "sunsilver", "singing-steel"].includes(material)) props.add("silver");
  if (material === "adamantine") props.add("adamantine");
  const enh = Number(source.enhancement) || 0;
  if (enh >= 1) props.add("magic");
  if (enh >= 3) { props.add("silver"); props.add("coldIron"); }
  if (enh >= 4) props.add("adamantine");
  if (enh >= 5) ["good", "evil", "lawful", "chaotic"].forEach(v => props.add(v));
  return props;
}
export const matches = (clauses, properties) => clauses.some(group => group.every(key => key !== "-" && properties.has(key)));
function rollTypes(r) {
  const type=r.options?.damageType??{};
  if(typeof type==="string")return splitEntries(type);
  const values=Array.isArray(type)?type:type.values;
  return [...(Array.isArray(values)||values instanceof Set?values:splitEntries(values)),...splitEntries(type.custom)];
}
export const hasRollType = (roll,type) => rollTypes(roll).some(v=>damageKey(v)===type);
export function componentsFromRolls(rolls, nonlethal = false, blockPrecision = false) {
  return rolls.map(r => {
    const types = blockPrecision && hasRollType(r,"precision") ? ["precision"] : rollTypes(r).map(v => {
      const k = damageKey(v);
      if (![...PHYSICAL, ...ENERGY, "force", "positive", "negative", "untyped", "precision", "nonlethal"].includes(k)) throw new Error(`Не распознан тип урона: «${v}». Введите итоговый урон вручную.`);
      return k;
    });
    const total = Number(r.total);
    if (!Number.isFinite(total)) throw new Error("В броске нет числового результата урона.");
    return { amount: total, types: types.length ? types : ["untyped"], nonlethal: nonlethal || types.includes("nonlethal") };
  });
}
function hasType(set, types) {
  return set.has("all") || types.some(t => set.has(t)) || (types.some(t => PHYSICAL.includes(t)) && set.has("physical"))
    || (types.some(t => ENERGY.includes(t)) && set.has("energy"));
}
const typeNames = { earth:'земля', water:'вода', slashing: 'режущий', piercing: 'колющий', bludgeoning: 'дробящий', fire: 'огонь', cold: 'холод',
  electric: 'электричество', acid: 'кислота', sonic: 'звук', force: 'сила', positive: 'положительная энергия',
  negative: 'отрицательная энергия', untyped: 'без типа', precision: 'точный урон', nonlethal: 'нелетальный урон',
  physical: 'физический урон', energy: 'энергия', all: 'любой урон' };
function matchingTypes(set, types) {
  return [...set].filter(type => hasType(new Set([type]), types)).map(type => typeNames[type] ?? type).join(', ');
}
export function describeDR(entry) {
  const names = { coldIron: "холодное железо", silver: "серебро", adamantine: "адамантин", magic: "магия",
    good: "добро", evil: "зло", lawful: "порядок", chaotic: "хаос", slashing: "режущий", piercing: "колющий", bludgeoning: "дробящий", "-": "—" };
  const condition = entry.clauses.map(group => {
    const text = group.map(type => names[type] ?? type).join(" и ");
    return group.length > 1 && entry.clauses.length > 1 ? `(${text})` : text;
  }).join(" или ");
  return `СУ ${entry.amount}/${condition}`;
}
export function resistanceFor(entries, type, bonuses = {}) {
  const props = new Set([type, ...(ENERGY.includes(type) ? ["energy"] : [])]);
  return Math.max(0, ...entries.filter(r => matches(r.clauses, props)).map(r => r.amount)) + (bonuses[type] ?? 0);
}
export function calculateDamage({ components, source = {}, traits = {}, half = false, multiplier = 1 }) {
  const dr = resistanceEntries(traits.dr), resistance = resistanceEntries(traits.eres, "energy");
  const immune = traitTypes(traits.di), vulnerable = traitTypes(traits.dv);
  const bypass = bypassProperties(source);
  const wards = (traits.wards ?? []).filter(w => w.current > 0);
  const strongestWard = list => list.reduce((best,w) => !best || w.current > best.current ? w : best, null);
  const wave = strongestWard(wards.filter(w => w.kind === "wave"));
  const spent = {};
  const groups = new Map();
  // Precision is a modifier on one damage row. It cannot supply a damage
  // type for DR bypass or consume a shield when the target ignores that row.
  let blocked=0;
  if(immune.has("precision"))components=components.filter(p=>{
    if(!p.types?.includes("precision"))return true;
    blocked+=Math.max(0,p.amount);
    return false;
  });
  const primaryTypes = components.find(p => p.types?.some(t => PHYSICAL.includes(t)))?.types.filter(t => PHYSICAL.includes(t)) ?? [];
  for (const part of components) {
    const types = [...new Set(part.types ?? ["untyped"])];
    if (types.every(t => ["precision", "nonlethal"].includes(t))) types.push(...(primaryTypes.length ? primaryTypes : ["untyped"]));
    const base = types.filter(t => !["precision", "nonlethal"].includes(t));
    if (base.length > 1 && !base.every(t => PHYSICAL.includes(t))) {
      throw new Error("В одной строке смешаны разные энергии или энергия с физическим уроном. Разделите формулы по типам либо введите итоговый урон вручную.");
    }
    const key = [...types].sort().join("|") + Boolean(part.nonlethal);
    const group = groups.get(key) ?? { types, nonlethal: Boolean(part.nonlethal), amount: 0 };
    group.amount += part.amount;
    groups.set(key, group);
  }
  const parts = [...groups.values()];
  if (source.weapon && (dr.length || wards.some(w=>w.kind==="physical")) && parts.some(p => p.types.includes("untyped") && p.amount > 0)) {
    throw new Error("Для физического урона оружия не указан тип. Выберите режущий, колющий или дробящий тип либо введите итог вручную.");
  }
  let original = parts.reduce((n, p) => n + p.amount, 0);
  // PF1's minimum weapon damage is one point of nonlethal damage.
  if (parts.length && original < 1 && source.weapon) {
    parts.splice(0, parts.length, { amount: 1, types: parts[0]?.types ?? ["untyped"], nonlethal: true }); original = 1;
  }
  for (const p of parts) p.amount = Math.max(0, p.amount);
  // Scale the combined rolled total once, distributing rounding deterministically.
  const scale = half ? 0.5 : multiplier;
  if (scale !== 1) {
    let carry = 0;
    for (const p of parts) { const v = p.amount * scale + carry; p.amount = Math.floor(v); carry = v - p.amount; }
  }
  const details = [];
  function spend(ward,amount) {
    if (!amount) return;
    spent[ward.id] = amount;
    details.push(`${ward.name} · −${amount}, осталось ${ward.current-amount} из ${ward.max}`);
  }
  if (scale === 1.5) details.push('Исходный урон умножен на 1,5 с округлением вниз до применения защит.');
  const precisionAbsorbed=Math.floor((original+blocked)*scale)-Math.floor(original*scale);
  if(precisionAbsorbed)details.push(`Невосприимчивость к точному урону · −${precisionAbsorbed}`);
  let absorbed = precisionAbsorbed, drBypassed = false;
  // Halve a matching damage type once, carrying fractions across dice of that type.
  const halves = new Set(traits.halfTypes ?? []);
  const fractions = new Map();
  for (const p of parts) {
    const type = p.types.find(t => halves.has(t)) ?? (halves.has("physical") && p.types.some(t=>PHYSICAL.includes(t)) ? "physical" : null);
    if (!type || !p.amount) continue;
    const before = p.amount, scaled = before/2 + (fractions.get(type) ?? 0);
    p.amount = Math.floor(scaled);
    fractions.set(type,scaled-p.amount);
    absorbed += before-p.amount;
    details.push(`Половина урона (${typeNames[type]}) · −${before-p.amount}`);
  }
  // Consume the matching pool before any immunity or per-hit resistance.
  for (const shield of wards.filter(w=>w.kind==="energy")) {
    let left = shield.current;
    const covered = new Set([shield.energy]);
    for (const p of parts) {
      if (!hasType(covered,p.types)) continue;
      const amount = Math.min(left,p.amount);
      left -= amount;
      p.amount -= amount;
      absorbed += amount;
    }
    spend(shield,shield.current-left);
  }
  for (const p of parts) {
    const before = p.amount;
    if (hasType(immune, p.types) || (p.nonlethal && immune.has("nonlethal"))) p.amount = 0;
    if (p.amount !== before) { absorbed += before; details.push(`Сработала невосприимчивость (${matchingTypes(immune, [...p.types, ...(p.nonlethal ? ['nonlethal'] : [])])}): −${before}`); }
  }
  // One resistance budget per energy per attack, even when separate damage dice have the same type.
  const energyTypes = [...new Set(parts.flatMap(p => p.types).filter(t => !PHYSICAL.includes(t) && !["precision", "nonlethal", "untyped"].includes(t)))];
  for (const type of energyTypes) {
    const hits = parts.filter(p => p.types.includes(type));
    let remaining = resistanceFor(resistance,type,traits.wardBonus);
    if (type === "fire" && wave && hits.some(p=>p.amount>0)) {
      remaining = Math.max(remaining,wave.current);
      spend(wave,wave.current);
    }
    const rating = remaining;
    let reduced = 0;
    for (const p of hits) { const n = Math.min(remaining, p.amount); p.amount -= n; remaining -= n; reduced += n; }
    if (reduced) { absorbed += reduced; details.push(`Сопротивление ${rating} (${typeNames[type] ?? type}): −${reduced}`); }
  }
  // Apply DR once to the physical attack, not separately to every damage row.
  if (source.weapon) {
    const physical = parts.filter(p => p.types.some(t => PHYSICAL.includes(t)));
    const properties = new Set([...bypass, ...physical.flatMap(p => p.types)]);
    const bypassed = physical.some(p => p.amount > 0) ? dr.filter(r => matches(r.clauses, properties)) : [];
    for (const entry of bypassed) details.push(`Преодолено ${describeDR(entry)}`);
    const blocking = dr.filter(r => !matches(r.clauses, properties));
    let remaining = Math.max(0, ...blocking.map(r => r.amount));
    const strongest = blocking.filter(r => r.amount === remaining);
    let shield = null;
    if (physical.some(p=>p.amount>0)) {
      if (wave) {
        remaining = Math.max(remaining,wave.current);
        if (!spent[wave.id]) spend(wave,wave.current);
      }
      for (const w of wards) {
        if (w.kind !== "physical" || (w.ranged && !source.ranged)) continue;
        if (properties.has(w.bypass)) {
          details.push(`Преодолена защита «${w.name}»`);
          drBypassed = true;
          continue;
        }
        const rating = Math.min(w.limit,w.current);
        if (rating > remaining) { remaining = rating; shield = w; }
      }
    }
    const rating = remaining;
    let reduced = 0;
    for (const p of physical) { const n = Math.min(remaining, p.amount); p.amount -= n; remaining -= n; reduced += n; }
    if (reduced) {
      absorbed += reduced;
      if (shield) spend(shield,reduced);
      else if (strongest[0]?.amount === rating) details.push(`Сработало ${strongest.map(describeDR).join('; ')}: −${reduced}`);
      else details.push(`Волновой щит · СУ −${reduced}`);
    }
    if (dr.length && bypassed.length === dr.length) drBypassed = true;
  }
  // Chosen PF1 table convention: resistance before vulnerability; see the documented
  // Paizo discussion and its D&D 3.5 precedent in MATERIALS-AND-DAMAGE.md.
  const remainders = new Map();
  for (const p of parts) if (hasType(vulnerable, p.types)) {
    const key = p.types.filter(t => !["precision", "nonlethal"].includes(t)).sort().join("|");
    const before = p.amount, value = p.amount * 1.5 + (remainders.get(key) ?? 0);
    p.amount = Math.floor(value); remainders.set(key, value - p.amount);
    if (p.amount !== before) details.push(`Задета уязвимость (${matchingTypes(vulnerable, p.types)}): +${p.amount - before}`);
  }
  return { original: original+blocked, absorbed, ...(precisionAbsorbed?{precisionAbsorbed}:{}), drBypassed, ...(Object.keys(spent).length ? {spent} : {}), lethal: parts.filter(p => !p.nonlethal).reduce((n, p) => n + p.amount, 0),
    nonlethal: parts.filter(p => p.nonlethal).reduce((n, p) => n + p.amount, 0), details };
}
export function applyToHealth(hp, damage) {
  const nonlethal = Math.min(Math.max(0, hp.max - hp.nonlethal), damage.nonlethal);
  const lethal = damage.lethal + damage.nonlethal - nonlethal;
  const absorbed = Math.min(hp.temp, lethal);
  return { value: hp.value - lethal + absorbed, temp: hp.temp - absorbed, nonlethal: hp.nonlethal + nonlethal, max: hp.max };
}
