import {MODULE as M,escapeHTML as esc} from "./special-materials.js";
import {clearHistory,reveal,publicLog} from "./affliction-engine.js";
import {displayName,concealed} from "./affliction-status.js";
import {readSave,saveDetails} from "./blind-saves.js";
import {kinds,stats,units,saves,defaults,valid,bleedDC} from "./affliction-rules.js";
import {templates,normalize,readSource,ready} from "./affliction-sources.js";
import {time,setting,apply,request,authored,history,effects,activeActors,undo,guard} from "./affliction-engine.js";
import {owners,openSaves} from "./blind-saves.js";

export const icons={bleed:"droplet",fire:"fire",poison:"skull-crossbones",disease:"virus"};
export const icon=kind=>["poison","disease"].includes(kind)?
  '<i class="aff-symbol aff-'+kind+'" aria-hidden="true"></i> ':'<i class="fas fa-'+icons[kind]+'"></i> ';
const btn=(action,label,title="")=>'<button type="button" data-do="'+action+'" title="'+esc(title)+'">'+label+'</button>';
const opts=(obj,v)=>Object.entries(obj).map(([k,s])=>'<option value="'+esc(k)+'" '+(String(k)===String(v)?"selected":"")+'>'+esc(s)+'</option>').join("");
const select=(key,obj,v)=>'<select name="'+key+'">'+opts(obj,v)+'</select>';
const field=(key,v,type="text")=>'<input type="'+type+'" name="'+key+'" value="'+esc(v)+'">';
const label=(s,input)=>'<label>'+s+input+'</label>';
const tick=(key,s,v)=>'<label class="aff-check"><input name="'+key+'" type="checkbox" '+(v?"checked":"")+'>'+s+'</label>';
const damageText=c=>c.damage.map(p=>p.dice+" "+stats[p.stat]+(p.drain?" (потеря)":"")).join(", ");
const hint=c=>((c.kind==="bleed"&&!authored())?"":saves[c.save]+" · СЛ "+(c.dc||"?")+" · ")+(damageText(c.affected&&c.follow?c.follow:c)||"особое действие");
const titles=actors=>actors.map(a=>esc(a.name)).join(", ");
const recentUse=key=>game.settings.set(M,"afflictionRecent",[key,...setting("afflictionRecent").filter(k=>k!==key)].slice(0,12));
const open=(title,body,render,width=550,height="auto")=>{
  const d=new Dialog({title,content:'<div class="pf1ru-aff">'+body+'</div>',buttons:{},render:html=>render(html[0].querySelector(".pf1ru-aff"),d)},
    {classes:["dialog","pf1ru-aff-window"],width:Math.min(width,window.innerWidth-24),height:height==="auto"?height:Math.min(height,window.innerHeight-64),resizable:true});
  d.render(true);return d;
};
function actionButtons(root,fn) {
  root.addEventListener("click",guard(async ev=>{
    const button=ev.target.closest("[data-do]");
    if(!button||button.disabled)return;
    button.disabled=true;
    try{await fn(button.dataset.do,button);}finally{button.disabled=false;}
  }));
}
export function targets(tokens=canvas.tokens?.controlled??[]) {
  return [...new Map(Array.from(tokens).map(t=>t.actor).filter(a=>a?.isOwner).map(a=>[a.uuid,a])).values()];
}
export async function distribute(actors,c,event="") {
  if(!actors.length)return ui.notifications.warn("Выберите получателя на сцене.");
  for(const a of actors)await apply(a,c,event?event+"|"+c.kind:"");
}
function damageRow(p) {
  return '<div class="aff-line aff-part">'+select("stat",stats,p.stat)+field("dice",p.dice)+tick("drain","Потеря",p.drain)+btn("remove","×","Убрать строку")+"</div>";
}
export function edit(actors,c,event="",source=null) {
  if(!actors.length)return ui.notifications.warn("Сначала выделите получателя на сцене.");
  const bleed=c.kind==="bleed",fire=c.kind==="fire",chronic=!bleed&&!fire;
  const roster=Array.from(canvas.tokens?.placeables??[]).filter(t=>t.actor);
  const showSource=!!c.uuid||/^(Items|characters|features)\./.test(c.key);
  const raw=(!ready(c)?'<p class="aff-warn">Проверьте параметры. Особые последствия из примечания нужно применить вручную.</p>':"")+
    '<div class="aff-line">'+label("Название",field("name",c.name))+(showSource?btn("read","Читать"):"")+'</div>'+
    (c.alchemicalFire?"<p>Только для прямого попадания. Укажите дополнительный урон следующего раунда. Потушить пламя можно действием полного хода.</p>":"")+
    (bleed?'<p>'+(authored()?"Авторское · в начале хода обычный урон, при провале ещё 1d2 Выносливости. Повторное попадание сразу вызывает обычный урон.":"Классическое · только обычный урон в начале хода.")+'</p>':"")+
    (bleed&&authored()?'<div class="aff-line">'+label("Кто нанёс рану",select("source",{"":"Указать СЛ вручную",...Object.fromEntries(roster.map(t=>[t.id,t.name+" · "+(t.actor.system.attributes?.hd?.total??0)+" КЗ"]))},roster.find(t=>t.actor.uuid===source?.uuid)?.id??""))+label("СЛ Стойкости",field("dc",c.dc,"number"))+"</div>":
      bleed?"":'<div class="aff-line">'+label("Испытание",select("save",saves,c.save))+label("СЛ",field("dc",c.dc,"number"))+"</div>")+
    (chronic?'<div class="aff-line">'+label("Скрытый период",field("delay",c.delay))+label("Единица",select("unit",units,c.unit))+label("Раз в",select("interval",units,c.interval))+'</div>'+
     '<div class="aff-line">'+label("Проверок",field("limit",c.limit,"number"))+label("Успехов до снятия",field("cure",c.cure,"number"))+tick("consecutive","Подряд",c.consecutive)+'</div><small>0 проверок — бессрочно. 0 успехов — только ручное снятие.</small>':"")+
    '<h3>Урон</h3><div class="aff-parts">'+c.damage.map(damageRow).join("")+'</div>'+
    (chronic?btn("add","+ Добавить урон"):"")+'<small>Число или формула, например 1d4+1. «Потеря» означает постоянную потерю характеристики.</small>'+
    label("Особое действие вручную",'<textarea name="note" rows="2" maxlength="500">'+esc(c.note)+'</textarea>')+
    (chronic?tick("secondary","После первого провала действие меняется",!!c.follow)+
      '<div class="aff-next" '+(c.follow?"":"hidden")+'><h3>Вторичное действие</h3><div class="aff-parts">'+(c.follow?.damage??[]).map(damageRow).join("")+'</div>'+
      btn("another","+ Добавить урон")+label("Особое действие вручную",'<textarea name="secondNote" rows="2" maxlength="500">'+esc(c.follow?.note)+'</textarea>')+"</div>":"")+
    tick("remember","Запомнить для этого источника в мире",false)+
    '<div class="aff-line">'+btn("apply","Применить")+(c.saved?btn("reset","Забыть правку"):"")+btn("cancel","Отмена")+"</div>";
  open(kinds[c.kind]+" · "+actors.map(a=>a.name).join(", "),'<strong>Цели · '+titles(actors)+'</strong>'+raw,(root,d)=>{
    const get=k=>root.querySelector('[name="'+k+'"]');
    get("secondary")?.addEventListener("change",()=>{root.querySelector(".aff-next").hidden=!get("secondary").checked;});
    get("source")?.addEventListener("change",()=>{const t=roster.find(t=>t.id===get("source").value);if(t)get("dc").value=bleedDC(t.actor.system.attributes?.hd?.total);});
    actionButtons(root,async (op,b)=>{
      if(op==="cancel")return d.close();
      if(op==="read")return readSource(c);
      if(op==="remove")return b.closest(".aff-part").remove();
      if(op==="add"||op==="another")return root.querySelector(op==="add"?".aff-parts":".aff-next .aff-parts").insertAdjacentHTML("beforeend",damageRow({stat:"con",dice:"1d2"}));
      const others=setting("afflictionOverrides").filter(x=>x.key!==c.key);
      if(op==="reset"){await game.settings.set(M,"afflictionOverrides",others);return d.close();}
      const config={...c,name:get("name").value.trim().slice(0,120),note:get("note").value.trim(),review:false};
      for(const k of ["dc","unit","interval","limit","cure"])if(get(k))config[k]=Number(get(k).value);
      if(get("save"))config.save=get("save").value;
      if(chronic){config.delay=get("delay").value.trim()||"0";config.consecutive=get("consecutive").checked;}
      const readParts=container=>Array.from(container.querySelectorAll(".aff-part"),part=>{
        const stat=part.querySelector("select").value;
        return {stat,dice:part.querySelector('[name="dice"]').value.replace(/\s+/g,""),drain:!["hp","nonlethal"].includes(stat)&&part.querySelector('[name="drain"]').checked};
      });
      config.damage=readParts(root.querySelector(".aff-parts"));
      if(get("secondary")?.checked)config.follow={damage:readParts(root.querySelector(".aff-next")),note:get("secondNote").value.trim()};
      else delete config.follow;
      if(config.key===config.kind)config.key="own."+config.kind+"."+normalize(config.name);
      if(!valid(config)||!config.name||(!chronic&&config.damage.length!==1)||fire&&config.damage[0].stat!=="hp")
        return ui.notifications.warn("Проверьте СЛ, период и урон. Для особого действия укажите примечание. Горение наносит урон ОЗ.");
      const remember=get("remember").checked;
      if(remember)await game.settings.set(M,"afflictionOverrides",[...others,{...config,saved:true}]);
      await distribute(actors,config,event);await d.close();
      await recentUse(config.saved||remember?config.key:c.key);
    });
  },520);
}
export function picker(actors,choices=null,event="",source=null,filter="") {
  if(!actors.length)return ui.notifications.warn("Выделите токен получателя на сцене.");
  if(choices?.length===1)return edit(actors,choices[0],event,source);
  const all=choices?choices.map(c=>({name:c.name,config:c})):templates();
  const recent=setting("afflictionRecent");
  let stars=setting("afflictionStars");
  open("Применить недуг",'<strong>Цели · '+titles(actors)+'</strong><div class="aff-line"><input name="search" type="search" placeholder="Название или имя монстра">'+
    select("kind",{"":"Все виды",...kinds},"")+(choices?"":select("pack",{"":"Все источники",stars:"★ Избранное",recent:"Недавние",saved:"Мои правки",features:"Болезни",Items:"Яды",characters:"Монстры",own:"Своё"},""))+
    '</div><small>🟢 Готово　🟠 Уточнить　🔴 Нужны данные</small><section class="aff-list"></section>',(root,d)=>{
    const find=k=>root.querySelector('[name="'+k+'"]');
    const refresh=()=>{
      const q=normalize(find("search").value),kind=find("kind").value,p=find("pack")?.value;
      const rows=all.filter(r=>(!kind||r.config.kind===kind)&&(!p||(
        p==="stars"?stars.includes(r.config.key):p==="recent"?recent.includes(r.config.key):p==="saved"?r.config.saved:p===r.pack))&&
        normalize([r.name,r.actor,r.config.name].join(" ")).includes(q));
      if(p==="recent")rows.sort((a,b)=>recent.indexOf(a.config.key)-recent.indexOf(b.config.key));
      root.querySelector(".aff-list").innerHTML=rows.map(r=>{
        const c=r.config;
        return '<article data-index="'+all.indexOf(r)+'">'+(r.img?'<img loading="lazy" src="'+esc(r.img)+'" alt="">':icon(c.kind))+
          '<button type="button" class="aff-choice" data-do="pick"><b>'+esc(r.actor?r.actor+" · "+r.name:c.saved?c.name:r.name)+'</b><small>'+
          (ready(c)?"🟢":valid(c)?"🟠":"🔴")+" "+esc(hint(c))+"</small></button>"+
          (ready(c)&&!(c.kind==="bleed"&&r.pack==="own")?btn("quick","Применить","Применить сразу без редактирования"):"")+
          btn("star",stars.includes(c.key)?"★":"☆","Избранное")+"</article>";
      }).join("")||"<p>Совпадений нет.</p>";
    };
    root.addEventListener("input",refresh);
    find("kind").value=filter;refresh();find("search").focus();
    actionButtons(root,async(op,b)=>{
      const c=all[b.closest("article").dataset.index].config;
      if(op==="quick"){await distribute(actors,c,event);await d.close();return recentUse(c.key);}
      if(op==="star"){
        stars=stars.includes(c.key)?stars.filter(k=>k!==c.key):[...stars,c.key];
        await game.settings.set(M,"afflictionStars",stars);return refresh();
      }
      await d.close();edit(actors,c,event,source);
    });
  },620,585);
}
function when(e) {
  if(e.held)return e.held;
  if(e.paused)return "Пауза";
  if(e.incubating&&!e.initial)return "Скрытый период";
  if(e.waiting&&e.submitted)return "Решает ГМ";
  if(e.waiting)return "Ожидает испытания";
  const n=Math.ceil(e.due-time());
  return n<=0?"Пора проверить":n<60?"Через "+n+" с":n<3600?"Через "+Math.ceil(n/60)+" мин":"Через "+Math.ceil(n/3600)+" ч";
}
function row(e,a) {
  const gm=game.user.isGM;
  const buttons=[];
  if(gm&&concealed(e))buttons.push(btn("reveal",'<i class="fas fa-eye"></i> Раскрыть название'));
  if(!e.paused&&!e.held) {
    if(e.alchemicalFire){
      if(e.waiting&&!e.submitted){
        if(!gm||!owners(a).length)buttons.push(btn("roll","Потушить"),btn("ground","Кататься +2"));
        buttons.push(btn("skip","Не тушить"));
      }else if(!e.waiting&&gm)buttons.push(btn("early","Бросить урон сейчас"));
      buttons.push(btn("water","В воду"));
    }else{
      if(!e.submitted&&(gm&&(!e.waiting||e.kind==="disease"||!owners(a).length)||!gm&&e.waiting&&e.kind!=="disease")){
        const label=e.kind==="bleed"&&!authored()?"Урон":e.kind==="disease"?"Бросить закрыто":e.kind==="poison"&&(gm||!openSaves())?"Бросить для ГМ":"Бросить открыто";
        buttons.push(btn(e.waiting?"roll":"early",'<i class="fas fa-dice-d20"></i> '+label));
      }
      if(e.kind==="fire")buttons.push(...(!e.submitted&&(e.waiting&&!gm||!e.waiting&&gm)?[btn("ground","Кататься +4")]:[]),btn("water","В воду"));
    }
    if(e.kind==="bleed")buttons.push(btn("heal","Лечение · СЛ 15"),...(gm?[btn("magic","Магическое лечение")]:[]));
    if(gm&&e.waiting&&e.submitted)buttons.push(btn("pass",'<i class="fas fa-check"></i> Успех'),btn("fail",'<i class="fas fa-xmark"></i> Провал'));
  }
  if(gm&&!e.held)buttons.push(btn("pause",e.paused?'<i class="fas fa-play"></i> Продолжить':'<i class="fas fa-pause"></i> Пауза'));
  if(gm)buttons.push(btn("stop",'<i class="fas fa-xmark"></i> Снять'));
  const roll=gm&&e.submitted?readSave(game.messages.get(e.submitted)):null;
  const secret=!gm&&concealed(e);
  return '<div class="aff-state" data-kind="'+esc(e.kind)+'" data-id="'+esc(e.id)+'" data-rev="'+esc(e.rev)+'"><div class="aff-heading"><b>'+icon(e.kind)+esc(displayName(e,gm))+'</b><span>'+esc(when(e))+'</span></div>'+(roll?saveDetails(roll):"")+'<small>'+esc(gm?hint(e):secret?"Название скрыто":damageText(e))+
    (e.kind==="poison"||gm&&e.kind==="disease"?" · Проверки "+e.ticks+"/"+(e.limit||"∞")+" · Успехи "+e.passed+"/"+(e.cure||"—"):"")+'</small>'+
    (secret?"":e.affected&&e.follow?'<p>Вторичное действие · '+esc(e.follow.note||damageText(e.follow))+'</p>':e.note?'<p>'+esc(e.note)+'</p>':"")+'<div class="aff-actions">'+buttons.join("")+"</div></div>";
}
function logPanel(a,opened,selected){
  const log=history(a),gm=game.user.isGM;
  if(!log.length)return "";
  const actions=gm?'<div class="aff-actions">'+(a.flags[M].afflictionUndo?.[0]?btn("undo",'<i class="fas fa-rotate-left"></i> Отменить последнее'):"")+
    btn("removeLog",'<i class="fas fa-trash"></i> Удалить выбранное')+btn("clearLog",'<i class="fas fa-trash-can"></i> Очистить всё')+'</div>':"";
  return '<details class="aff-history" '+(opened?"open":"")+'><summary><i class="fas fa-clock-rotate-left"></i> История ('+log.length+')</summary>'+actions+
    log.map((x,i)=>'<label class="aff-record">'+(gm?'<input type="checkbox" data-entry="'+esc(x.id??("legacy-"+i))+'" '+(selected.has(x.id)?"checked":"")+'>':"")+
      (icons[x.kind]?icon(x.kind):'<i class="fas fa-clock"></i>')+
      '<span>'+(x.name?'<b>'+esc(displayName(x,gm))+'</b><small>'+esc((gm?x.lines:publicLog(x,x.lines)).join(" · "))+'</small>':gm?esc(x.text):"Запись недуга")+'</span>'+
      (gm&&concealed(x)&&!effects(a).some(e=>e.id===x.effectId)&&log.findIndex(r=>(r.effectId??r.id)===(x.effectId??x.id))===i?
        '<button type="button" data-do="reveal" data-id="'+esc(x.effectId??x.id)+'" title="Раскрыть название"><i class="fas fa-eye"></i> Раскрыть</button>':"")+'</label>').join("")+'</details>';
}
export const inDirectory=a=>!!a?.isOwner&&!!a.uuid&&!a.flags?.["pf1e-party-folder"]?.isParty&&
  a.name?.trim().toLowerCase()!=="герои";
function directory(list,unreadCount){
  const users=game.users.filter(u=>!u.isGM);
  const entries=new Map(),assigned=new Set();
  function add(a,owners=[]){
    if(!inDirectory(a))return;
    if(!entries.has(a.uuid))entries.set(a.uuid,{a,players:new Set(),count:unreadCount(a),at:a.flags?.[M]?.lastExposureAt||0});
    for(const u of owners){
      entries.get(a.uuid).players.add(u.name);
      assigned.add(u.id);
    }
  }
  for(const u of users)if(u.character)add(u.character,[u]);
  for(const a of game.actors){
    if(!["character","npc"].includes(a.type)||!inDirectory(a))continue;
    add(a,users.filter(u=>a.testUserPermission?.(u,"OWNER")));
  }
  for(const a of [...list,...activeActors(true)]){
    if(!list.includes(a)&&!effects(a).length&&!unreadCount(a))continue;
    add(a,users.filter(u=>a.testUserPermission?.(u,"OWNER")));
  }
  const rows=[...entries.values()];
  for(const u of users)if(!assigned.has(u.id))rows.push({players:new Set([u.name])});
  return rows.sort((x,y)=>
    Number(!!y.players.size)-Number(!!x.players.size)||
    Number(!!y.count)-Number(!!x.count)||(x.count?y.at-x.at:0)||
    Number(!!y.a)-Number(!!x.a)||(x.a?.name??[...x.players][0]).localeCompare(y.a?.name??[...y.players][0],"ru"));
}
const monitors=new Set();
export function refreshMonitor(){for(const repaint of monitors)repaint();}
export function monitor(list=[],recent=[],catalog=null) {
  if(catalog)list=list.filter(inDirectory);
  const panel='<section class="aff-list aff-monitor"></section>';
  const layout=catalog?'<div class="aff-layout"><aside class="aff-directory"><strong><i class="fas fa-address-book"></i> Персонажи</strong>'+
    '<input type="search" placeholder="Игрок или персонаж" aria-label="Поиск игрока или персонажа">'+
    (list.length?btn("initial",'<i class="fas fa-crosshairs"></i> '+(list.length>1?"Выделенные ("+list.length+")":esc(list[0].name))):"")+
    btn("overview",'<i class="fas fa-list"></i> Все активные')+'<div class="aff-latest"></div><div class="aff-roster"></div></aside>'+panel+'</div>':panel;
  let actors,rows,firstAlert,focus=list.length?list:null;
  const dialog=open("Недуги и ранения",layout,(root,d)=>{
    const area=root.querySelector(".aff-monitor"),roster=root.querySelector(".aff-roster");
    const search=root.querySelector(".aff-directory input");
    const collapsed=new Set(["others"]);
    const latest=root.querySelector(".aff-latest");
    function renderRows(){
      const query=search.value.trim().toLowerCase();
      const top=roster.scrollTop;
      const groups={players:[],others:[]};
      let newest=-1;
      rows.forEach(({a,players,count,at},i)=>{
        if(count&&(newest<0||at>rows[newest].at))newest=i;
        if(query&&![...players,a?.name].join(" ").toLowerCase().includes(query))return;
        groups[players.size?"players":"others"].push(i);
      });
      const alert=rows[newest];
      const key=alert?alert.a.uuid+"/"+alert.count:"";
      latest.innerHTML=alert?'<button type="button" data-do="contact" data-index="'+newest+'" title="Последнее воздействие · '+esc(alert.a.name)+'"><i class="fas fa-bell"></i> '+esc(alert.a.name)+'</button>':"";
      function contact(i){
        const {a,players,count}=rows[i],names=[...players].join(", ");
        if(!a)return '<div class="aff-unassigned">'+esc(names)+'<small>Персонаж не назначен</small></div>';
        const subtitle=names||a.token?.parent?.name||a.folder?.name||(a.type==="npc"?"НИП":"Персонаж ГМ");
        return '<button type="button" class="aff-contact" data-do="contact" data-index="'+i+'" aria-pressed="'+
          !!focus?.some(x=>x.uuid===a.uuid)+'" title="'+esc(a.name+" · "+subtitle)+'">'+
          '<img loading="lazy" src="'+esc(a.img||"icons/svg/mystery-man.svg")+'" alt=""><span><b>'+esc(a.name)+'</b><small>'+esc(subtitle)+'</small></span>'+
          (count?'<b class="aff-unread" aria-label="Новых воздействий · '+count+'">'+count+'</b>':"")+'</button>';
      }
      function group(id,title){
        const indices=groups[id];
        if(!indices.length)return "";
        const expanded=!!query||!collapsed.has(id);
        const unread=indices.reduce((n,i)=>n+(rows[i].count||0),0);
        return '<button type="button" class="aff-group" data-do="group" data-group="'+id+'" aria-expanded="'+expanded+'" '+(query?"disabled":"")+'>'+
          '<i class="fas fa-chevron-'+(expanded?"down":"right")+'"></i><span>'+title+' ('+indices.length+')</span>'+
          (unread?'<b class="aff-unread">'+unread+'</b>':"")+'</button>'+(expanded?indices.map(contact).join(""):"");
      }
      const content=group("players","Игроки")+group("others","Остальные персонажи")||'<p>Никого не найдено</p>';
      if(roster._lastContent!==content){
        roster.innerHTML=content;
        roster._lastContent=content;
      }
      roster.scrollTop=key&&key!==firstAlert?0:top;
      firstAlert=key;
    }
    search?.addEventListener("input",()=>{renderRows();roster.scrollTop=0;});
    const redraw=()=>{
      if(!root.isConnected)return;
      const opened=new Set(Array.from(area.querySelectorAll("details.aff-history[open]"),el=>el.closest("[data-uuid]").dataset.uuid));
      const selected=new Set(Array.from(area.querySelectorAll("input[data-entry]:checked"),el=>el.dataset.entry));
      if(catalog){
        rows=directory([...list,...(focus??[])],catalog.unreadCount);
        renderRows();
      }
      actors=focus??(catalog?rows.filter(r=>r.a&&(r.count||effects(r.a).length))
        .sort((x,y)=>Number(!!y.count)-Number(!!x.count)||(x.count?y.at-x.at:0)).map(r=>r.a):
        [...new Map([...recent,...activeActors()].filter(a=>a.isOwner).map(a=>[a.uuid,a])).values()]);
      const top=area.scrollTop;
      const quick=game.user.isGM?'<div class="aff-fast">'+Object.entries(kinds).map(([k,name])=>btn("new-"+k,icon(k)+name)).join("")+'</div>':"";
      const head=game.user.isGM?catalog&&!focus?'<div class="aff-heading"><strong>Новые воздействия и активные недуги</strong></div>':
        '<div class="aff-heading"><strong>Быстрое применение</strong>'+btn("picker",'<i class="fas fa-book-open"></i> Весь каталог')+'</div>'+quick:"";
      area.innerHTML=head+actors.map((a,i)=>'<section data-actor="'+i+'" data-uuid="'+esc(a.uuid)+'"><header class="aff-person"><img src="'+esc(a.img||"icons/svg/mystery-man.svg")+'" alt=""><div><strong>'+esc(a.name)+'</strong><small>'+
        (effects(a).length?"Активных недугов · "+effects(a).length:"Нет активных недугов")+'</small></div>'+
        (catalog?.unreadCount(a)?btn("read",'<i class="fas fa-check"></i> Прочитано · '+catalog.unreadCount(a)):"")+'</header>'+
        effects(a).map(e=>row(e,a)).join("")+logPanel(a,opened.has(a.uuid),selected)+'</section>').join("")+
        (!actors.length?(catalog?'<p>Нет новых воздействий или активных недугов. Выберите персонажа в списке слева.</p>':'<p><i class="fas fa-crosshairs"></i> Выделите токен на сцене для применения недуга.</p>'):"");
      area.scrollTop=top;
    };
    monitors.add(redraw);redraw();
    const oldClose=d.close.bind(d);
    d.close=(...args)=>{monitors.delete(redraw);return oldClose(...args);};
    actionButtons(root,async(op,b)=>{
      if(catalog&&op==="group"){
        const id=b.dataset.group;
        if(collapsed.has(id))collapsed.delete(id);else collapsed.add(id);
        return renderRows();
      }
      if(catalog&&["initial","overview","contact"].includes(op)){
        focus=op==="contact"?[rows[b.dataset.index].a]:op==="initial"?list:null;
        area.scrollTop=0;
        if(focus)return catalog.markRead(focus);
        return redraw();
      }
      if(op==="picker")return picker(focus??targets());
      if(op.startsWith("new-")){
        const kind=op.slice(4),chosen=focus??targets();
        if(["bleed","fire"].includes(kind))return edit(chosen,defaults(kind));
        return picker(chosen,null,"",null,kind);
      }
      const a=actors[b.closest("[data-actor]").dataset.actor];
      if(op==="read")return catalog.markRead([a]);
      if(op==="reveal"&&game.user.isGM){
        const id=b.closest("[data-id]").dataset.id;
        const e=effects(a).find(p=>p.id===id)??history(a).find(p=>(p.effectId??p.id)===id);
        if(e&&await Dialog.confirm({title:"Раскрыть название?",content:"<p>Владельцы персонажа «"+esc(a.name)+"» увидят название «"+esc(e.name)+"».</p>",defaultYes:false})){
          await reveal(a,id);redraw();
        }
        return;
      }
      if(op==="undo"){await undo(a,history(a)[0].id);return redraw();}
      if(op==="removeLog"||op==="clearLog"){
        const fields=b.closest("details").querySelectorAll(op==="removeLog"?"input:checked":"input");
        const ids=Array.from(fields,field=>field.dataset.entry);
        if(!ids.length)return ui.notifications.warn("Отметьте записи для удаления.");
        if(!await Dialog.confirm({title:"Удалить записи истории?",content:"<p>"+esc(a.name)+" · Записей к удалению — "+ids.length+". Активные недуги и здоровье сохранятся. Удалённые записи нельзя восстановить.</p>",defaultYes:false}))return;
        await clearHistory(a,ids);return redraw();
      }
      const data=b.closest("[data-id]").dataset;
      const e=effects(a).find(p=>p.id===data.id&&p.rev===data.rev);
      if(!e)return redraw();
      if(op==="heal"){
        const helpers=Array.from(new Set([a,...targets(),...game.actors.filter(x=>x.type==="character")].filter(inDirectory)));
        return open("Кто останавливает кровотечение?",select("helper",Object.fromEntries(helpers.map((h,i)=>[i,h.name])),0)+btn("check","Лечение · СЛ 15"),(box,window)=>{
          actionButtons(box,async()=>{await request(a,e,op,helpers[box.querySelector("select").value]);await window.close();});
        },360);
      }
      await request(a,e,op);redraw();
    });
  },catalog?790:545,catalog?520:490);
  return dialog;
}
