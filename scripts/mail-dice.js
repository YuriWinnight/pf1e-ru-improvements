// Store only the parts used by PF1's tooltip, never the actor's roll data.
export function diceInfo(name,input){
  const r=typeof input==="string"?JSON.parse(input):input;
  if(!Number.isFinite(r?.total))throw Error("Не удалось прочитать результат броска.");
  const parts=[],terms=r.terms??[];
  for(const d of r.dice??terms){
    if(!d.faces||!d.results?.length)continue;
    const t=d.getTooltipData?.();
    parts.push({formula:t?.formula??((d.number??d.results.length)+"d"+d.faces),label:t?.flavor||d.options?.flavor||"",
      total:t?.total??d.results.reduce((n,x)=>n+(x.active===false?0:x.result),0),
      rolls:d.results.map((x,i)=>({value:x.result,faces:Number(d.faces),discarded:x.active===false||x.discarded===true,
        cls:String(t?.rolls?.[i]?.classes??"").split(" ").filter(c=>["max","min","discarded","rerolled","success","failure","exploded"].includes(c)).join(" ")}))});
  }
  for(const [i,t] of terms.entries()){
    if(!Number.isFinite(t.number)||t.faces||t.results||t.operator)continue;
    parts.push({label:t.options?.flavor||t.flavor||"Модификатор",total:(terms[i-1]?.operator==="-"?-1:1)*t.number});
  }
  return {name,total:r.total,formula:r.formula??r._formula??"",parts,origin:game.user.id,gm:game.user.isGM===true,
    critical:r.isNat20===true,fumble:r.isNat1===true};
}
function restrict(d,user){
  if(d.redacted)return true;
  if(!user||user.isGM||user.id===d.origin)return false;
  const gm=d.gm||game.users.get(d.origin)?.isGM;
  if(gm&&game.modules.get("hide-gm-rolls")?.active&&game.settings.get("hide-gm-rolls","sanitize-rolls"))return true;
  if(d.actor&&game.settings.get("pf1","obscureInlineRolls")){
    if(user.id==="future-member")return true;
    const a=game.actors.get?.(d.actor);
    if(!a?.testUserPermission?.(user,"OBSERVER"))return true;
  }
  return false;
}
function totalOnly(d){
  return {name:d.name,total:d.total,redacted:true};
}
export function forReaders(row,readers){
  if(!row.dice)return;
  return row.dice.map(d=>{
    const origin=d.origin??row.from??game.user.id;
    const meta={...d,origin,actor:d.actor??row.persona?.actor,gm:d.gm??game.users.get(origin)?.isGM};
    // A group may gain other players after the roll was sent.
    if(readers.some(u=>restrict(meta,u)))return totalOnly(meta);
    return meta;
  });
}
export function displayDice(row){
  return forReaders(row,[game.user]);
}
export function rollBlock(row,esc){
  const dice=displayDice(row);
  return '<div class="mail-roll-result">'+dice.map(d=>{
    const detail=!d.redacted&&(d.formula||d.parts?.length||d.faces);
    const breakdown=detail?(d.parts??[]).map(t=>'<section class="tooltip-part"><div class="dice"><header class="part-header flexrow">'+
      '<span class="part-formula">'+esc(t.formula)+'</span><span class="part-flavor">'+esc(t.label)+'</span><span class="part-total">'+esc(t.total)+'</span></header>'+
      (t.rolls?'<div class="dice-rolls">'+t.rolls.map(x=>'<span class="roll die d'+Number(x.faces)+' '+esc(x.cls)+(x.discarded?" discarded":"")+'">'+esc(x.value)+'</span>').join("")+'</div>':"")+'</div></section>').join(""):"";
    return '<div class="flavor-text">'+esc(d.name)+'</div><div class="dice-roll"><div class="dice-result">'+
      '<h4 class="dice-total'+(d.critical?" success":d.fumble?" failure":"")+'"'+(detail?' role="button" tabindex="0" aria-expanded="false" title="Показать подробности броска"':'')+'>'+esc(d.total)+'</h4>'+
      (detail?'<div class="dice-tooltip">'+(d.formula?'<div class="dice-formula">'+esc(d.formula)+'</div>':"")+breakdown+esc(d.faces)+'</div>':"")+'</div></div>';
  }).join("")+'</div>';
}
