export const kinds = {bleed:"Кровотечение",fire:"Горение",poison:"Яд",disease:"Болезнь"};
export const stats = {hp:"ОЗ",nonlethal:"Нелетальный",str:"Сила",dex:"Ловкость",con:"Выносливость",int:"Интеллект",wis:"Мудрость",cha:"Харизма"};
export const units = {6:"раунд",60:"минута",3600:"час",86400:"день",604800:"неделя"};
export const saves = {fort:"Стойкость",ref:"Реакция",will:"Воля"};
export const bleedDC = hd => 12 + Math.floor(Math.max(0,Number(hd)||0)/2);
export const groundBonus=e=>e.alchemicalFire?2:4;
export function alchemicalHit(item,action={}){
  if(!item||!["weapon","attack","consumable","loot"].includes(item.type))return false;
  const named=s=>String(s??"").split("/").some(part=>/^(?:алхимический огонь|alchemist['’]s fire|alchemical fire)$/i.test(part.trim()));
  const label=action.name??action.data?.name??"";
  if(/брызг|всплеск|splash|второй раунд|следующ(?:ий|ем) раунд|потуш|extinguish|ongoing/i.test(label+" "+item.name))return false;
  const id="JDRK5sE1uoWaM6y7";
  return item.id===id||item.flags?.core?.sourceId?.endsWith("."+id)||named(item.name)||named(item.flags?.babele?.originalName)||named(label);
}
export const diceOK = x => /^(?:[1-9]\d{0,3}|(?:[1-9]|[1-4]\d|50)d(?:[1-9]\d?|100)(?:[+-]\d{1,3})?)$/i.test(String(x));
export function defaults(kind,hd=0) {
  return {kind,name:kinds[kind],key:kind,save:kind==="fire"?"ref":"fort",dc:kind==="bleed"?bleedDC(hd):15,
    damage:kind==="fire"||kind==="bleed"?[{stat:"hp",dice:kind==="fire"?"1d6":"1d4"}]:[],
    delay:"0",unit:6,interval:kind==="disease"?86400:6,limit:kind==="poison"?6:0,
    cure:kind==="disease"?2:1,consecutive:true,note:"",review:kind==="disease"||kind==="poison"};
}
export function plain(text) {
  return String(text??"").replace(/<[^>]*>|&nbsp;|\u00a0/g," ").replace(/@(?:Compendium|UUID)\[[^\]]+\]\{([^}]+)\}/gi,"$1")
    .replace(/\[\[\s*(?:\/[a-z]*\s*)?([^\]]+)\]\]/gi,"$1").replace(/\s+/g," ").trim();
}
const unitOf = word => /^раунд|^round/i.test(word)?6:/^мин|min/i.test(word)?60:/^час|hour/i.test(word)?3600:/^д[ен]|day/i.test(word)?86400:/^нед|week/i.test(word)?604800:0;
const ability = word => ({сил:"str",лвк:"dex",лов:"dex",вын:"con",инт:"int",мдр:"wis",муд:"wis",хар:"cha"})[word.toLowerCase().slice(0,3)];
export function saveDC(dc,actor) {
  const f=String(dc??"").replace(/\s/g,"");
  if (/^\d+$/.test(f)) return Number(f);
  const m=f.match(/^(\d+)\+floor\(@attributes\.hd\.total\/2\)\+@abilities\.(str|dex|con|int|wis|cha)\.mod([+-]\d+)?$/);
  const hd=actor?.system?.attributes?.hd?.total, mod=actor?.system?.abilities?.[m?.[2]]?.mod;
  if (m && Number.isFinite(hd) && Number.isFinite(mod)) return +m[1]+Math.floor(hd/2)+mod+Number(m[3]||0);
  return 0;
}
export function parseDamage(text) {
  const damage=[];
  // Only accept unconditional numeric terms at the beginning of the effect.
  let rest=plain(text);
  while (rest && damage.length<8) {
    const m=rest.match(/^(\d+(?:d\d+(?:[+-]\d+)?)?)\s+(?:(несмертельн[а-я]*|нелетальн[а-я]*)\s+)?(?:урона?\s*|постоянн[а-я]*\s+потер[а-я]*\s+)(сил|лвк|лов|вын|инт|мдр|муд|хар)?[а-яё]*/i);
    if (!m || !diceOK(m[1])) break;
    if(!m[2]&&!m[3]&&!/^\d+(?:d\d+)? урона?(?:$|[.,;])/i.test(rest))break;
    damage.push({stat:m[3]?ability(m[3]):m[2]?"nonlethal":"hp",dice:m[1],drain:/потер/i.test(m[0])});
    rest=rest.slice(m[0].length).replace(/^[\s,;.]*?(?: и )|^[\s,;.]+/,"").trim();
  }
  return {damage,rest};
}
export function recognize(kind,raw,action={},actor) {
  const c=defaults(kind,actor?.system?.attributes?.hd?.total);
  const text=plain(raw).split(/(?:Формат|Пример|Format|Example)\s*:/i)[0];
  const notes=plain([action?.effectNotes??[]].flat().join(" "));
  if(kind==="fire") return c;
  if(kind==="bleed") {
    const hit=(notes+" "+text).match(/(?:кровотечени[ея]|bleed)\s*[:(–-]?\s*(\d+(?:d\d+(?:[+-]\d+)?)?)(?:\s+(?:урона\s+)?(сил|лвк|лов|вын|инт|мдр|муд|хар))?/i);
    if(hit&&diceOK(hit[1])) c.damage=[{stat:hit[2]?ability(hit[2]):"hp",dice:hit[1]}];
    else c.review=true;
    return c;
  }
  const last=[...text.matchAll(/(?:Испытание|Стойкости|Fortitude)[^;]{0,40}?(?:СЛ|DC)\s*=?\s*(\d+)(?!\d|\s*\+)/gi)].at(-1);
  c.dc=saveDC(action?.save?.dc,actor)||Number(last?.[1]||0);
  c.save=Object.hasOwn(saves,action?.save?.type)?action.save.type:/Испытание:?\s+Воли/i.test(text)?"will":/Испытание:?\s+Реакции/i.test(text)?"ref":"fort";
  const duration=text.match(/(?:Частота|Frequency)\s*[:;]?\s*(?:1\s*\/|раз в |once per )\s*([а-яёa-z]+)\.?(?:\s+(?:до|for|в течение)\s+(\d+)\s+([а-яёa-z]+))?/i);
  const interval=duration&&unitOf(duration[1]);
  if(interval)c.interval=interval;
  c.limit=duration?.[2]?Math.ceil(+duration[2]*unitOf(duration[3])/c.interval):0;
  const delay=text.match(/(?:скрытый период|инкубационный период|onset)\s*[:;]?\s*([^;]{1,36})/i)?.[1];
  const onset=delay?.match(/^(\d+(?:d\d+(?:[+-]\d+)?)?)\s*([а-яёa-z]+)/i);
  if(onset&&unitOf(onset[2])&&diceOK(onset[1])) {c.delay=onset[1]; c.unit=unitOf(onset[2]);}
  const cure=text.match(/(?:Лечение|Cure)\s*[:;]?\s*(\d+)\s*(?:успешн[а-я]+\s+)?(?:испытан|save)([а-яa-z]*\s*(?:подряд|consecutive)?)/i);
  c.cure=Number(cure?.[1]||0);
  c.consecutive=c.cure<=1||/подряд|consecutive/i.test(cure?.[2]);
  const effect=text.match(/(?:Действие|Эффект|Effect)\s*[:;]\s*(.+?)(?=\s*(?:Лечение|Cure)\s*[:;]|$)/i)?.[1] || notes;
  const [first,secondary]=effect.split(/\s*вторичн[а-яё]+\s+(?:действие|эффект)\s*[:;]\s*/i,2);
  const parsed=parseDamage(first);
  if(secondary){
    const later=parseDamage(secondary);
    c.follow={damage:later.damage,note:later.rest.slice(0,320)};
  }
  c.damage=parsed.damage;
  c.note=(parsed.rest||(!effect?"Проверьте действие в источнике.":"")).slice(0,320);
  c.review=!!(c.note||!c.dc||!interval||!c.cure||!c.damage.length||(kind==="poison"&&!c.limit)||
    (delay&&c.delay==="0"&&!/немедленно|сразу|нет|immediate/i.test(delay))||/Формат\s*:|первичн|вторичн|см\. текст/i.test(plain(raw)));
  return c;
}
export function valid(c) {
  const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
  return Object.hasOwn(kinds,c.kind)&&Object.hasOwn(saves,c.save)&&int(c.dc,1,999)&&
    Object.hasOwn(units,c.unit)&&Object.hasOwn(units,c.interval)&&(c.delay==="0"||diceOK(c.delay))&&
    int(c.limit,0,9999)&&int(c.cure,0,99)&&Array.isArray(c.damage)&&c.damage.length<=8&&
    validEffect(c)&&(!c.follow||validEffect(c.follow));
}
const validEffect=c=>Array.isArray(c.damage)&&c.damage.length<=8&&
  c.damage.every(p=>diceOK(p.dice)&&Object.hasOwn(stats,p.stat))&&!!(c.damage.length||c.note?.trim());
export function equivalent(a,b) {
  if(a.kind!==b.kind)return false;
  if(a.kind==="fire")return !!a.alchemicalFire===!!b.alchemicalFire;
  if(a.kind==="bleed")return a.damage[0]?.stat===b.damage[0]?.stat;
  return a.key===b.key;
}
export function average(dice) {
  const m=String(dice).match(/^(\d+)d(\d+)([+-]\d+)?$/i);
  return m?Number(m[1])*(Number(m[2])+1)/2+Number(m[3]||0):Number(dice)||0;
}
// Pure transition. Caller owns rolls, time and the single actor update.
export function step(e,success,author=true) {
  const next={...e,waiting:false,initial:false};
  const damage=[];
  let end=false,note="";
  if(e.kind==="bleed") {
    damage.push(...e.damage);
    if(author&&!success)damage.push({stat:"con",dice:"1d2"});
  } else if(e.kind==="fire") {
    end=success;
    if(!success)damage.push(...e.damage);
  } else if(e.initial&&success)end=true;
  else if(!e.initial||e.delay==="0") {
    if(!success){
      const effect=e.affected&&e.follow?e.follow:e;
      damage.push(...effect.damage);
      note=effect.note;
      next.affected=true;
    }
    next.passed=success?(e.passed||0)+1:e.consecutive?0:e.passed||0;
    next.ticks=(e.ticks||0)+1;
    end=!!((e.cure&&next.passed>=e.cure)||(e.limit&&next.ticks>=e.limit));
  }
  return {next,damage,end,note};
}
