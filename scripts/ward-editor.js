const MODULE="pf1e-ru-improvements";
const elements={fire:"Огонь",cold:"Холод",electric:"Электричество",acid:"Кислота",sonic:"Звук"};
const energies={...elements,earth:"Земля",water:"Вода",force:"Сила",positive:"Положительная энергия",negative:"Отрицательная энергия"};
export const targets={...energies,physical:"Физический урон",slashing:"Режущий",piercing:"Колющий",bludgeoning:"Дробящий"};
const dragon={...elements};
delete dragon.sonic;
const presets={
  delayPoison:{id:"8LEtVcd8OP9fSkaY",kind:"delayPoison",name:"Приостановка действия яда",value:1,note:"Приостанавливает действие уже наложенных и новых ядов. После отключения защиты отсчёт продолжится с оставшегося времени."},
  resist:{id:"BSaMnlTTdn2YmwMq",kind:"resist",name:"Устойчивость к стихии",energy:elements,value:10,note:"Прибавляется к постоянной защите от выбранной стихии. Обычно 10, с 7-го УЗ — 20, с 11-го — 30."},
  protect:{id:"ZPmvwtDCnlY7VWIR",kind:"energy",name:"Защита от стихии",energy:elements,value:60,note:"Поглощает урон выбранной стихии до применения устойчивости и иммунитета. Запас 12 за УЗ, максимум 120."},
  fireShield:{id:"TqaYrO8mnUOijnkL",kind:"half",name:"Огненный щит",energy:{fire:"Огонь",cold:"Холод"},value:1,note:"Выберите тип входящего урона, который нужно уменьшить вдвое. Запас не расходуется."},
  stone:{id:"YnRVh6SsufqSGiio",kind:"physical",name:"Каменная кожа",limit:10,bypass:"adamantine",value:70,note:"Снижает физический урон на 10 за удар. Адамантин обходит защиту. Запас 10 за УЗ, максимум 150."},
  clay:{id:"j6Qdj8XUdFHC5zDE",kind:"physical",name:"Глиняная кожа",limit:5,bypass:"adamantine",value:25,note:"Снижает физический урон на 5 за удар. Адамантин обходит защиту. Запас 5 за УЗ, максимум 50."},
  arrows:{id:"bo0dRVjUQNe5cZJG",kind:"physical",name:"Защита от стрел",limit:10,bypass:"magic",ranged:true,value:30,note:"СУ 10/магия от дистанционного оружия. Запас 10 за УЗ, максимум 100."},
  wave:{id:"zl6IWHjcRrvMD7FZ",kind:"wave",name:"Волновой щит",value:1,note:"На одну физическую или огненную атаку. СУ без обхода и устойчивость к огню равны половине УЗ, минимум 1."},
  gas:{id:"5zbVAsqv3RCeVo4y",kind:"dr",name:"Газообразность",value:10,note:"Снижает физический урон от каждого удара. Магическое оружие обходит защиту."},
  dragon1:{id:"BBxJRhih9LxDzfcf",kind:"resist",name:"Облик дракона I",energy:dragon,value:20,note:"Устойчивость к выбранной стихии."},
  dragon2:{id:"6UDnzHxsXtjeL2YC",kind:"resist",name:"Облик дракона II",energy:dragon,value:20,dr:5,note:"Устойчивость к выбранной стихии и СУ 5/магия."},
  dragon3:{id:"2GiKeVOGBs71esKm",kind:"immune",name:"Облик дракона III",energy:dragon,dr:10,value:10,note:"Иммунитет к выбранной стихии и СУ/магия."},
  custom:{name:"Своё",kind:"energy",energy:targets,value:10,note:"Выберите тип урона и свой эффект. Для расходуемого щита укажите максимум и остаток."}
};
const kinds={energy:"Расходуемый щит",resist:"Устойчивость",half:"Половина урона",immune:"Иммунитет",vulnerable:"Уязвимость"};
const customNotes={energy:"Сначала расходуется щит, затем применяется постоянная защита.",resist:"Прибавляется к постоянной защите от выбранного типа урона.",half:"Вдвое уменьшает урон выбранного типа.",immune:"Точный урон блокируется без расхода щита. Для остальных типов сначала расходуется щит.",vulnerable:"Увеличивает оставшийся урон выбранного типа в полтора раза."};
const legacy={resistGroup:"resist",protectGroup:"protect",stoneGroup:"stone",arrowsGroup:"arrows"};
const keyFor=id=>Object.hasOwn(legacy,id)?legacy[id]:id;
export function isPool(spell){return ["physical","energy","wave"].includes(spell.kind);}
export function resolveSpell(config){
  const key=keyFor(config.spell);
  if(!Object.hasOwn(presets,key))return null;
  if(key!=="custom")return presets[key];
  const kind=Object.hasOwn(kinds,config.kind)?config.kind:"energy";
  return {...presets.custom,kind,energy:kind==="resist"?energies:kind==="immune"?{...targets,precision:"Точный урон"}:targets,note:customNotes[kind]};
}
function choices(entries,selected){
  return Object.entries(entries).map(([id,label])=>'<option value="'+id+'" '+(id===selected?"selected":"")+'>'+label+'</option>').join("");
}

const fallback={resist:"aura",protect:"mage-shield",fireShield:"fire-shield",stone:"stone-path",clay:"stoned",arrows:"shield",wave:"ice-shield",gas:"aura",custom:"book"};
function openPicker(selected,onSelect){
  const pack=game.packs?.get("perevod-pod-pyvo.Spells") ?? game.packs?.get("perevod-pod-pyvo.spells");
  const content=document.createElement("div");
  content.className="pf1ru-ward-list";
  for(const [key,spell] of Object.entries(presets)){
    const row=document.createElement("div");
    row.className="pf1ru-ward-option";
    const entry=spell.id && pack?.index?.get(spell.id);
    row.innerHTML='<label><input type="checkbox" value="'+key+'" '+(key===selected?"checked":"")+'><img alt=""><span><strong>'+spell.name+'</strong><small>'+spell.note+'</small></span></label>';
    row.querySelector("img").src=entry?.img || (key==="delayPoison"?"icons/magic/life/cross-flared-green.webp":"icons/svg/"+(fallback[key] ?? "holy-shield")+".svg");
    if(spell.id && pack && pack.visible!==false){
      const button=document.createElement("button");
      button.type="button";
      button.dataset.read=key;
      button.title="Открыть описание заклинания";
      button.textContent="Читать";
      row.append(button);
    }
    if(key==="custom")content.prepend(row);
    else content.append(row);
  }
  new Dialog({
    title:"Выбор защиты от урона",content:content.outerHTML,
    buttons:{
      ok:{label:"Выбрать",callback:()=>onSelect(selected)},
      cancel:{label:"Отмена"}
    },
    render:html=>{
      const list=(html[0] ?? html).querySelector(".pf1ru-ward-list");
      for(const img of list.querySelectorAll("img")){
        const key=img.closest("label").querySelector("input").value;
        const backup=()=>{img.src="icons/svg/"+(fallback[key] ?? "holy-shield")+".svg";};
        if(img.complete && !img.naturalWidth)backup();
        else img.addEventListener("error",backup,{once:true});
      }
      list.addEventListener("change",event=>{
        if(event.target.type!=="checkbox")return;
        selected=event.target.checked ? event.target.value : "";
        for(const box of list.querySelectorAll("input"))box.checked=box.value===selected;
      });
      list.addEventListener("click",async event=>{
        const key=event.target.closest("[data-read]")?.dataset.read;
        if(!key)return;
        try{
          const doc=await pack.getDocument(presets[key].id);
          await doc.sheet.render(true);
        }catch{ui.notifications.warn("Не удалось открыть запись заклинания в библиотеке.");}
      });
    }
  },{width:530,height:Math.min(700,Math.round(window.innerHeight*0.82)),resizable:true,classes:["dialog","pf1ru-ward-picker"]}).render(true);
}

const scrolls=new WeakMap();
export function registerWardEditor(currentPool){
  Hooks.on("renderItemSheet",(sheet,html)=>{
    const item=sheet.item ?? sheet.object;
    if(game.system.id!=="pf1" || item?.type!=="buff")return;
    const tab=(html[0] ?? html).querySelector('.tab[data-tab="details"]');
    if(!tab || tab.querySelector(".pf1ru-wards"))return;
    tab.classList.add("pf1ru-scroll-details");
    tab.closest(".primary-body")?.classList.add("pf1ru-buff-body");
    const config=item.getFlag(MODULE,"ward") ?? {};
    const section=document.createElement("div");
    section.className="pf1ru-wards";
    section.innerHTML='<h3 class="form-header">Защита от урона</h3>'+
      '<label class="checkbox"><input type="checkbox" data-field="enabled"> Даёт защиту благодаря заклинанию</label>'+
      '<div class="pf1ru-ward-fields"><div class="form-group"><span>Заклинание</span><button type="button" data-field="spell"></button></div>'+
      '<label class="form-group">Действие<select data-field="kind"></select></label>'+
      '<label class="form-group">Тип урона<select data-field="energy"></select></label>'+
      '<label class="form-group"><span></span><input data-field="value" type="number" min="1" step="1" max="1000000"></label>'+
      '<label class="form-group">Текущий запас<input data-field="current" type="number" min="0" step="1"></label>'+
      '<p class="notes"></p></div>';
    const field=key=>section.querySelector('[data-field="'+key+'"]');
    // An explicitly cleared choice must survive re-rendering without granting the default resistance.
    let key=config.spell==="" ? "" : resolveSpell(config)?keyFor(config.spell):"resist";
    const empty={name:"Выбрать заклинание",kind:"none",value:1,note:"Защита не выбрана."};
    field("enabled").checked=Boolean(config.enabled);
    field("kind").innerHTML=choices(kinds,config.kind);
    field("value").value=config.value ?? presets[key]?.value ?? empty.value;
    field("current").value=currentPool(item,config) ?? field("value").value;
    const selected=()=>resolveSpell({spell:key,kind:field("kind").value}) ?? empty;
    const numeric=s=>isPool(s)||s.kind==="resist"||s.kind==="dr"||s.dr;
    function show(energy){
      const spell=selected();
      section.querySelector(".pf1ru-ward-fields").hidden=!field("enabled").checked;
      field("spell").innerHTML='<i class="fas fa-book-open"></i> '+spell.name;
      field("kind").parentElement.hidden=key!=="custom";
      field("energy").parentElement.hidden=!spell.energy;
      field("energy").innerHTML=choices(spell.energy ?? {},energy);
      field("value").parentElement.hidden=!numeric(spell);
      field("value").parentElement.querySelector("span").textContent=isPool(spell)?"Максимальный запас":spell.kind==="resist"?"Устойчивость":"Снижение урона";
      field("current").parentElement.hidden=!isPool(spell);
      field("current").max=field("value").value;
      section.querySelector(".notes").textContent=spell.note;
    }
    show(config.energy);
    const lock=busy=>{for(const input of section.querySelectorAll("[data-field]"))input.disabled=busy||!sheet.isEditable;};
    lock(false);
    async function save(changed){
      if(!sheet.isEditable)return;
      const spell=selected();
      const value=numeric(spell)?field("value").valueAsNumber:1;
      if(!Number.isInteger(value)||value<1||value>1000000){
        field("value").value=config.value ?? spell.value;
        return ui.notifications.warn("Введите целое число от 1 до 1 000 000.");
      }
      const live=item.getFlag(MODULE,"ward") ?? {};
      if((changed==="current" || changed==="value") && isPool(spell) &&
          (live.activation!==config.activation || currentPool(item,live)!==displayed)){
        sheet.render(false);
        return ui.notifications.warn("Запас уже изменился. Проверьте остаток щита.");
      }
      let current=field("current").valueAsNumber;
      if(changed==="value" && displayed===config.value)current=value;
      if(changed==="spell"||changed==="kind"||changed==="enabled")current=value;
      if(!Number.isInteger(current))current=displayed ?? value;
      current=Math.max(0,Math.min(current,value));
      field("current").value=current;
      show(field("energy").value);
      const next={enabled:field("enabled").checked,spell:key,kind:field("kind").value,energy:field("energy").value,value,
        initial:isPool(spell)?current:null,activation:foundry.utils.randomID()};
      scrolls.set(sheet,tab.scrollTop);
      lock(true);
      try{await item.update({["flags."+MODULE+".ward"]:next});}
      catch(error){ui.notifications.warn(error.message);sheet.render(false);}
      finally{lock(false);}
    }
    const displayed=field("current").valueAsNumber;
    field("spell").addEventListener("click",event=>{
      event.preventDefault();
      openPicker(key,id=>{
        if(id===key)return;
        key=id;
        field("kind").value="energy";
        field("value").value=presets[key]?.value ?? empty.value;
        return save("spell");
      });
    });
    section.addEventListener("change",event=>{
      event.stopPropagation();
      void save(event.target.dataset.field);
    });
    section.addEventListener("keydown",event=>{
      if(event.key==="Enter" && event.target.type==="number"){event.preventDefault();event.target.blur();}
    });
    tab.append(section);
    if(scrolls.has(sheet)){
      tab.scrollTop=scrolls.get(sheet);
      scrolls.delete(sheet);
    }
  });
}
