// Read the live target, but only modify the defense snapshot for this hit.
const normal = value => String(value ?? "").toLowerCase().replaceAll("ё","е").trim().replace(/\s+/g," ");
const list = value => Array.isArray(value) || value instanceof Set ? [...value] : [value];
const split = value => list(value).flatMap(v => String(v ?? "").split(/[,;\n/]+/)).map(normal).filter(Boolean);
const ooze = /^(?:ooze|жижа|слизь)$/;
const elemental = /^(?:elemental|элементаль|элементальный|стихийный)(?: subtype| подтип)?$/;
const incorporeal = /^(?:incorporeal|бестелесн(?:ый|ое|ая)|бесплотн(?:ый|ое|ая))(?: subtype| подтип)?$/;
const traitsName = /^(?:(?:ooze|elemental) traits|(?:особенности|особенностей|черты|свойства) (?:жиж[иаы]?|элементалей|элементаля))$/;
const precision = /^(?:(?:immune to |immunity to )?precision(?:[- ]based)?(?: damage)?|(?:невосприимчивость к |иммунитет к )?(?:точный(?: урон)?|точн(?:ому урону|ого урона)|урон[ау]? за точность))$/;
const criticalOnly = /^(?:криты|крит(?:ические|\.) (?:удары|попадания)|critical hits?)$/;
const incorporealNames = new Set(["бестелесность","бесплотность","incorporeal","бестелесный подтип","подтип бестелесный","incorporeal subtype"]);
const permanent = new Set([
  "аморфный","аморфная","аморфное","аморфность","amorphous",
  "элементальный подтип","подтип элементаля","подтип элементаль",
  "elemental subtype","morphic anatomy",
  "последнее откровение стихий","elemental final revelation",
  "невосприимчивость к точному урону","иммунитет к точному урону","невосприимчивость к урону за точность",
  "precision immunity","immunity to precision damage","immune to precision damage"
]);
// Stable IDs in Перевод под пыво also work on renamed copies.
const library = new Set(["8NGD56VIUtPWU4cx","L0nJgpANyqK8VKjA","wMMo5q4SnyqZhRsS","nUFQzsBF5Ui72nKY"]);
function namedDefense(sources, item, temporary=false) {
  const source=item.flags?.core?.sourceId??item._stats?.compendiumSource??"";
  const match=source.match(/^Compendium\.perevod-pod-pyvo\.features\.(?:Item\.)?(\w+)$/);
  if(match?.[1]==="TtzwvuwoGqTBcAUi")sources.add("incorporeal");
  if(match && library.has(match[1]))sources.add("immune");
  const s=item.system??{};
  if(s.tag==="classFeat_elementalFinalRevelation")sources.add("immune");
  const names=normal(item.name??item.label).replace(/\s*\((?:\d+ круг|эффект)\)\s*/g,"").split(/\s*\/\s*/);
  for(const name of names){
    const key=name.replace(/^(?:defensive ability|special quality|защитная способность)\s*:\s*/,"")
      .replace(/\s*\((?:ex|su|экс|эк|св|amorphous|incorporeal|elemental subtype|incorporeal subtype)\)$/,"").trim();
    if(incorporealNames.has(key))sources.add("incorporeal");
    if(permanent.has(key)||traitsName.test(key))sources.add("immune");
    if(temporary && /^(?:рассеивание золы|cinder dispersal|ash dispersal)$/.test(key))sources.add("immune");
    // The feature named Brittle is not unique. Check its actual clause.
    if(["хрупкость","brittle"].includes(key)&&/к урону за точность[^.]{0,100}невосприимчив|immune to precision[- ]based damage/i.test(s.description?.value??""))sources.add("immune");
  }
}
// Several independent defenses may apply to the same target. Ghost Touch
// bypasses only incorporeality, regardless of how many places record it.
function protectionSources(actor,races) {
  const sources=new Set();
  const system=actor.system, traits=system.traits??{};
  const checkType=(type,subTypes)=>{
    if(ooze.test(normal(type)))sources.add("immune");
    for(const key of split(subTypes)){
      if(elemental.test(key))sources.add("immune");
      if(incorporeal.test(key))sources.add("incorporeal");
    }
  };
  if(system.attributes?.conditions?.incorporeal===true||actor.statuses?.has?.("incorporeal"))sources.add("incorporeal");
  checkType(traits.type,traits.subTypes);
  for(const race of races)checkType(race.system?.creatureType,race.system?.subTypes);
  for(const item of actor.items??[]){
    const s=item.system??{};
    if(s.disabled||s.active===false)continue;
    // Some imported corporeal undead reuse a racial HD class called
    // "Undead (Incorporeal)". Never override an actual race with its class label.
    if(!races.length&&!traits.type&&item.type==="class"&&s.subType==="racial"){
      const name=normal(item.name);
      if(ooze.test(normal(s.tag))||/^(?:ooze|жижа|слизь)(?:$|[ (\/])/.test(name))sources.add("immune");
      for(const match of name.matchAll(/\(([^()]*)\)/g))checkType(null,match[1]);
    }
    if(item.type==="feat")namedDefense(sources,item);
    if(item.type==="buff"&&s.active)namedDefense(sources,item,true);
  }
  for(const effect of actor.effects??[]){
    if(effect.disabled||effect.isSuppressed||effect.active===false)continue;
    if(effect.statuses?.has?.("incorporeal"))sources.add("incorporeal");
    namedDefense(sources,effect,true);
  }
  return sources;
}
export function preparePrecisionDefense(actor,traits,races) {
  const ci=traits.ci, di=traits.di;
  const marks=split([...list(ci?.value),typeof ci==="string"?ci:ci?.custom]);
  const sources=protectionSources(actor,races);
  if(marks.some(v=>precision.test(v)||traitsName.test(v)))sources.add("immune");
  // Imports sometimes put condition immunities and damage types on the same line.
  const keep=value=>{
    const key=normal(value);
    if(!key||criticalOnly.test(key))return false;
    if(precision.test(key)||traitsName.test(key)){sources.add("immune");return false;}
    return true;
  };
  const value=list(di?.value).filter(keep);
  const custom=String(typeof di==="string"?di:di?.custom??"").split(/[,;\n]+/).filter(keep).join("; ");
  if(sources.size)value.push("precision");
  if(di||sources.size)traits.di={value,custom};
  return sources.size===1 && sources.has("incorporeal");
}
