import {chooseSpeaker,mailDialog,speakerField,speakerLabel} from "./mail-speaker.js";
import {diceInfo} from "./mail-dice.js";
import {esc,picker} from "./mail-ui.js";

const prefix="pf1ru-mail-";
const moduleId="pf1e-ru-improvements";
const userPersona=()=>({name:game.user.name,img:game.user.avatar});
const persona=(actor,name)=>actor?.isOwner?{actor:actor.id,name:name||actor.name,img:actor.img}:userPersona();
const modeFor=mode=>!mode||mode==="roll"?game.settings.get("core","rollMode"):mode;
const mailMode=prefix+"select";

// PF1 passes the subject, but not the actor, to the roll Dialog. Party Folder
// needs the actor before renderDialog, especially for renamed tokens.
const prompts=[];
for(const kind of ["Skill","Ability","Save","Bab","Cmb","Cl","Concentration","Attack"]){
  Hooks.on("pf1PreActorRoll"+kind,(actor,options)=>{
    if(!options?.subject||options.skipDialog===true)return;
    const title=(options.speaker?.alias?options.speaker.alias+": ":"")+options.flavor;
    prompts.unshift({title,actor,subject:JSON.stringify(options.subject),locked:options.chatMessage===false,mode:options.rollMode});
    prompts.length=Math.min(prompts.length,30);
  });
}
Hooks.on("getDialogHeaderButtons",app=>{
  if(!app.options?.classes?.includes("roll-prompt"))return;
  const i=prompts.findIndex(p=>p.title===app.title&&p.subject===JSON.stringify(app.options.subject));
  if(i<0)return;
  const [p]=prompts.splice(i,1);
  app.options.actor=p.actor;
  if(p.locked&&p.mode)app._pf1ruFixedRoll=p.mode;
});
Hooks.on("renderDialog",(app,html)=>{
  if(!app._pf1ruFixedRoll)return;
  const mode=(html[0]??html).querySelector('select[name="rollMode"]');
  if(mode){mode.value=app._pf1ruFixedRoll;mode.disabled=true;}
});

export function registerMailRolls(send){
  const options=CONFIG.Dice.rollModes;
  function refreshModes(){
    for(const key of Object.keys(options))if(key.startsWith(prefix))delete options[key];
    options[mailMode]="Личные сообщения";
    for(const select of document.querySelectorAll('#chat-controls select[name="rollMode"]')){
      for(const opt of Array.from(select.options))if(opt.value.startsWith(prefix))opt.remove();
      for(const [key,name] of Object.entries(options))if(key.startsWith(prefix))select.add(new Option(name,key));
      const mode=modeFor();
      select.value=mode?.startsWith(prefix)?mailMode:mode;
    }
  }
  if(modeFor()?.startsWith(prefix)&&modeFor()!==mailMode)game.settings.set("core","rollMode",mailMode);
  refreshModes();
  for(const hook of ["createUser","deleteUser","renderChatLog"])Hooks.on(hook,refreshModes);
  Hooks.on("updateUser",(_,delta)=>{if("name" in delta||"role" in delta)refreshModes();});
  // PF1 consults applyRollMode before broadcasting Dice So Nice animations.
  // Limit even that intermediate step to the sender.
  const original=ChatMessage.applyRollMode;
  ChatMessage.applyRollMode=function(data,mode){
    return original.call(this,data,modeFor(mode)?.startsWith(prefix)?"selfroll":mode);
  };
  async function post(identity,dice){
    try{
      const users=game.users.filter(u=>u.id!==game.user.id&&(u.isGM||game.user.can("MESSAGE_WHISPER"))).sort((a,b)=>a.name.localeCompare(b.name,"ru"));
      if(!users.length)throw Error("Нет доступных получателей.");
      if(!dice.length)throw Error("Нет результатов для отправки.");
      const peer=await picker(users,"Кому отправить бросок?");
      if(!peer)return;
      const user=game.users.get(peer);
      if(!user||peer===game.user.id)throw Error("Получатель недоступен.");
      send(peer,{body:"",dice,persona:identity});
      ui.notifications.info("Бросок в личных сообщениях · "+user.name);
    }catch(error){ui.notifications.warn(error.message);}
  }
  Hooks.on("pf1PreDisplayActionUse",use=>{
    if(use.shared.chatMessage===false||use.shared.scriptData?.hideChat)return;
    const mode=modeFor(use.shared.rollMode);
    if(!mode?.startsWith(prefix))return;
    try{
      const dice=[];
      for(const [i,hit] of use.shared.chatAttacks.entries()){
        const add=(name,r)=>{if(r)dice.push(diceInfo(use.item.name+" · "+name+" "+(i+1),r));};
        add("Атака",hit.attack);add("Подтверждение",hit.critConfirm);
        for(const r of hit.damage?.rolls??[])add("Урон",r);
        for(const r of hit.critDamage?.rolls??[])add("Критический урон",r);
      }
      void post(persona(use.actor,use.shared.chatData?.speaker?.alias),dice);
    }catch(error){ui.notifications.warn(error.message);}
    return false;
  });
  Hooks.on("preCreateChatMessage",(doc,data,opts)=>{
    const flags=doc.flags??{};
    if(flags[moduleId]?.playerSave||flags[moduleId]?.templateWorkflow||flags[moduleId]?.damageReceipt||!doc.rolls?.length)return;
    const mode=modeFor(opts?.rollMode??data.rollMode);
    if(!mode?.startsWith(prefix))return;
    try{
      const speaker=doc.speaker??{},actor=ChatMessage.getSpeakerActor(speaker);
      const fromSheet=!!(flags.pf1?.subject||flags.pf1?.metadata);
      const selected=document.querySelector(".speaking-as--currentSpeaker--text")?.textContent?.trim();
      const acting=game.modules.get("speaking-as")?.active&&speaker.alias!==game.user.name&&selected!==game.user.name;
      const identity=fromSheet?persona(actor):acting?persona(actor,speaker.alias):userPersona();
      const dice=doc.rolls.map(r=>diceInfo(r.options?.flavor||doc.flavor||"Бросок",r));
      void post(identity,dice);
    }catch(error){ui.notifications.warn(error.message);}
    return false;
  });
}

export function actorChoices(actor){
  const choices=[];
  const add=(group,name,run)=>choices.push({group,name,run});
  const native=(group,name,method,...args)=>add(group,name,async()=>{
    const result=await actor[method](...args,{chatMessage:false,skipDialog:false,rollMode:"selfroll"});
    return result?.rolls??[];
  });
  const cfg=pf1.config,sys=actor.system;
  for(const [id,name] of Object.entries(cfg.savingThrows))native("Испытания",name,"rollSavingThrow",id);
  for(const id of Object.keys(sys.abilities??{}))native("Характеристики",cfg.abilities[id]||id,"rollAbilityTest",id);
  native("Бой","Базовый бонус атаки","rollBAB");
  native("Бой","Боевой манёвр","rollCMB");
  for(const melee of [true,false])add("Бой",melee?"Ближняя атака":"Дистанционная атака",async()=>{
    const result=await actor.rollAttack({melee,chatMessage:false,skipDialog:false,rollMode:"selfroll"});
    return result?.rolls??[];
  });
  add("Бой","Инициатива",async()=>{
    const formula=CONFIG.Combat.initiative.formula||"1d20 + @attributes.init.total"+(game.settings.get("pf1","initiativeTiebreaker")?" + @attributes.init.total/100":"");
    return [await Roll.create(formula,actor.getRollData()).evaluate({async:true})];
  });
  for(const [id,skill] of Object.entries(sys.skills??{})){
    if(!skill)continue;
    const name=skill.name||cfg.skills[id]||id;
    native("Навыки",name,"rollSkill",id);
    for(const [key,sub] of Object.entries(skill.subSkills??{}))if(sub)native("Навыки",name+" · "+sub.name,"rollSkill",id+".subSkills."+key);
  }
  for(const [id,book] of Object.entries(sys.attributes?.spells?.spellbooks??{})){
    if(!book||book.inUse===false)continue;
    native("Магия","Уровень заклинателя · "+(book.name||id),"rollCL",id);
    native("Магия","Концентрация · "+(book.name||id),"rollConcentration",id);
  }
  for(const item of actor.items){
    for(const a of item.actions??[]){
      const label=item.name+(item.actions.size>1?" · "+a.name:"");
      if(a.hasAttack)add("Действия · атака",label,async()=>[await a.rollAttack()]);
      if(a.hasDamage){
        add("Действия · урон",label,()=>a.rollDamage());
        if(a.hasAttack)add("Действия · критический урон",label,()=>a.rollDamage({critical:true}));
      }
      if(a.data?.formula)add("Другие формулы",label,async()=>[await Roll.create(a.data.formula,a.getRollData()).evaluate({async:true})]);
    }
  }
  return choices;
}
export function rollDialog(actors,selected,recipient,send){
  let actor=actors.find(a=>a.id===selected),choices=[];
  const dice=[4,6,8,10,12,20,100].map(d=>
    '<button type="button" data-faces="'+d+'" aria-pressed="'+(d===20)+'">'+
    '<img src="icons/svg/d'+(d===100?10:d)+'-grey.svg" alt="">d'+d+'</button>').join("");
  const content='<div class="mail-dice-form">'+speakerField(actor)+
    '<label class="mail-roll-kind"'+(actor?'':' hidden')+'><b>Тип броска</b><select name="kind"></select></label>'+
    '<div class="mail-dice-custom"><b>Кубики</b><div class="mail-dice-tray">'+dice+'</div>'+
    '<label><b>Формула</b><input type="text" name="formula" value="1d20" placeholder="Например, 2d6 + 4" autocomplete="off"></label></div></div>';
  const dialog=mailDialog({title:"Бросок · "+esc(recipient),content,default:"roll",buttons:{
    roll:{label:"Бросить",icon:'<i class="fas fa-dice-d20"></i>',callback:async html=>{
      try{
        const root=html[0]??html;
        if(actor&&!actor.isOwner)throw Error("Нет доступа к персонажу.");
        const choice=choices[root.querySelector('[name="kind"]').value];
        const rolls=choice?await choice.run():[await Roll.create(root.querySelector('[name="formula"]').value,actor?.getRollData()??{}).evaluate({async:true})];
        if(rolls.length)send({body:"",persona:persona(actor),dice:rolls.map(r=>diceInfo(choice?.name||"Бросок",r))});
      }catch(error){ui.notifications.warn(error.message);}
    }},cancel:{label:"Отмена"}
  },render:root=>{
    const trigger=root.querySelector("[data-choose-speaker]"),kind=root.querySelector('[name="kind"]');
    const formula=root.querySelector('[name="formula"]'),buttons=root.querySelectorAll("[data-faces]");
    const setActor=next=>{
      actor=next;
      trigger.innerHTML=speakerLabel(actor);
      choices=actor?actorChoices(actor):[];
      kind.parentElement.hidden=!actor;
      kind.replaceChildren(new Option("Кубики и формула",""));
      const groups=new Map();
      choices.forEach(({group,name},i)=>{
        if(!groups.has(group)){
          const opt=document.createElement("optgroup");opt.label=group;kind.append(opt);groups.set(group,opt);
        }
        groups.get(group).append(new Option(name,String(i)));
      });
      kind.onchange();
    };
    kind.onchange=()=>{
      root.querySelector(".mail-dice-custom").hidden=kind.value!=="";
      dialog.setPosition({height:"auto"});
    };
    trigger.onclick=()=>chooseSpeaker(actors,actor?.id,next=>{
      if(next!==actor)setActor(next);
      trigger.focus();
    });
    setActor(actor);
    formula.oninput=()=>{
      const text=formula.value.trim().toLowerCase();
      for(const b of buttons)b.setAttribute("aria-pressed",String(text==="1d"+b.dataset.faces||text==="d"+b.dataset.faces));
    };
    for(const btn of buttons)btn.onclick=()=>{
      formula.value="1d"+btn.dataset.faces;formula.oninput();formula.focus();
    };
  }});
  dialog.render(true);
}
