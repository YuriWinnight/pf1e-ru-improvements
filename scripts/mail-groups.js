import {avatar,esc} from "./mail-ui.js";
const M="pf1e-ru-improvements",fallback="icons/svg/village.svg";
const flag=(doc,key)=>doc?.getFlag(M,key);
export const groupId=j=>"group-"+j.id;
export const groupInfo=j=>flag(j,"mailGroup");
export const currentMembers=j=>(flag(j,"conversation")??[]).filter(id=>!groupInfo(j)?.left?.[id]&&game.users.has(id));
export function isMember(j,user){
  return !!groupInfo(j)&&currentMembers(j).includes(user)&&j.ownership.default===0&&j.ownership[user]===3;
}
export function group(peer){
  if(!peer?.startsWith("group-"))return;
  const j=game.journal.get(peer.slice(6));
  if(isMember(j,game.user.id))return j;
}
export function groups(){
  return game.journal.filter(j=>isMember(j,game.user.id)).map(j=>({
    id:groupId(j),name:groupInfo(j).name,avatar:groupInfo(j).img||fallback,group:true
  }));
}
const canSend=user=>user?.isGM||user?.can("MESSAGE_WHISPER");
const validImg=value=>typeof value==="string"&&value.length<=2048&&!/^\s*(?:javascript|data|blob):/i.test(value)?value.trim():"";
let processing=Promise.resolve();
function queue(task){
  processing=processing.then(task).catch(error=>{console.error(M,error);ui.notifications.warn("Групповой чат · "+error.message);});
  return processing;
}
// Keep past authors on the journal for attribution. Departing users no longer
// count for read receipts or delivery and the GM revokes their journal access.
export function reconcileGroup(j){
  if(!groupInfo(j)||game.users.activeGM?.id!==game.user.id)return;
  return queue(async()=>{
    if(!game.journal.has(j.id))return;
    if(!currentMembers(j).length)return j.delete();
    const changes={};
    for(const id of flag(j,"conversation")??[]){
      if((groupInfo(j).left?.[id]||!game.users.has(id))&&j.ownership[id])changes["ownership."+id]=0;
    }
    if(Object.keys(changes).length)await j.update(changes);
  });
}
export async function leaveGroup(j){
  if(!isMember(j,game.user.id))return;
  await j.setFlag(M,"mailGroup.left."+game.user.id,true);
  if(!game.users.activeGM&&!currentMembers(j).length&&game.journal.has(j.id)&&j.isOwner)await j.delete();
}
export async function deleteGroup(j){
  if(!game.user.isGM||!groupInfo(j))return false;
  const sure=await Dialog.confirm({title:"Удалить группу у всех?",content:"<p>Группа «"+esc(groupInfo(j).name)+"» и все её сообщения исчезнут у всех участников. Восстановить их будет нельзя.</p>",defaultYes:false});
  if(!sure||!game.user.isGM||!game.journal.has(j.id)||!groupInfo(j))return false;
  await j.delete();return true;
}
export function manageGroups(){
  if(!game.user.isGM)return;
  const journals=game.journal.filter(j=>groupInfo(j));
  const content='<div class="mail-group-list">'+(journals.map(j=>'<div class="mail-person-row">'+avatar(groupInfo(j).img||fallback)+'<span>'+esc(groupInfo(j).name)+'</span><button type="button" data-remove-group="'+esc(j.id)+'" title="Удалить группу у всех"><i class="fas fa-trash"></i></button></div>').join("")||"Пока нет групп")+'</div>';
  new Dialog({title:"Группы мира",content,buttons:{done:{label:"Готово"}},render:html=>{
    for(const btn of (html[0]??html).querySelectorAll("[data-remove-group]"))btn.onclick=async()=>{
      if(await deleteGroup(game.journal.get(btn.dataset.removeGroup)))btn.parentElement.remove();
    };
  }}).render(true);
}
export function processGroup(user,request){
  if(game.users.activeGM?.id!==game.user.id||!request)return;
  return queue(async()=>{
    const [r]=flag(user,"mailGroupRequest")??[];
    if(!r||request[0]?.key!==r.key||!Array.isArray(r.members))return;
    try{
      if(!canSend(user))return;
      const ids=[...new Set([user.id,...r.members.filter(id=>typeof id==="string"&&game.users.has(id))])];
      const ownership=Object.fromEntries(ids.map(id=>[id,3]));
      const name=String(r.name||"").trim().slice(0,60),img=validImg(r.img);
      if(r.id){
        const j=game.journal.get(r.id);
        if(!isMember(j,user.id))return;
        const changes={ownership:{...j.ownership,...ownership},["flags."+M+".conversation"]:[...new Set([...flag(j,"conversation"),...ids])]};
        for(const id of ids)if(groupInfo(j).left?.[id])changes["flags."+M+".mailGroup.left."+id]=false;
        if(name&&r.rename){changes.name="Группа · "+name;changes["flags."+M+".mailGroup.name"]=name;}
        if(r.repicture)changes["flags."+M+".mailGroup.img"]=img;
        await j.update(changes);
      }else if(name&&ids.length>=2&&!game.journal.some(j=>groupInfo(j)?.key===r.key)){
        await JournalEntry.create({name:"Группа · "+name,ownership:{default:0,...ownership},
          flags:{[M]:{conversation:ids,mailGroup:{key:r.key,name,img,creator:user.id}}}},{renderSheet:false});
      }
    }finally{
      if(flag(user,"mailGroupRequest")?.[0]?.key===r.key)await user.unsetFlag(M,"mailGroupRequest");
    }
  });
}
export function groupDialog(journal,users){
  if(!canSend(game.user))return ui.notifications.warn("Нет права отправлять сообщения.");
  const members=currentMembers(journal),info=groupInfo(journal)??{};
  const people=users.filter(u=>!u.group).sort((a,b)=>Number(members.includes(b.id))-Number(members.includes(a.id)));
  const content='<div class="mail-group-form"><div class="mail-group-identity"><button type="button" data-photo title="Выбрать изображение группы">'+avatar(info.img||fallback)+'<i class="fas fa-camera"></i></button>'+
    '<label>Название группы<input type="text" name="title" maxlength="60" placeholder="Например, Отряд" value="'+esc(info.name)+'"></label></div>'+
    '<div class="mail-photo-path"><input type="text" name="picture" placeholder="Путь или ссылка на изображение" value="'+esc(info.img)+'"><button type="button" data-reset title="Сбросить изображение"><i class="fas fa-undo"></i></button></div>'+
    '<div class="mail-roster-head"><b>Участники</b><span></span></div><input type="search" placeholder="Найти игрока">'+
    '<div class="mail-group-list">'+people.map(u=>'<label class="mail-person-row"><input type="checkbox" value="'+esc(u.id)+'" '+(members.includes(u.id)?"checked disabled":"")+'>'+avatar(u.avatar,u.color?.toString())+'<span>'+esc(u.name)+'</span>'+(members.includes(u.id)?'<small>В группе</small>':'')+'</label>').join("")+'</div>'+
    '<small>Вы входите в группу. Новые участники увидят историю переписки.</small></div>';
  const dialog=new Dialog({title:journal?"Настройки группы":"Новая группа",content,default:"ok",buttons:{
    ok:{label:journal?"Сохранить":"Создать",callback:async html=>{
      const root=html[0]??html;
      const name=root.querySelector('[name="title"]').value.trim();
      const img=validImg(root.querySelector('[name="picture"]').value);
      const ids=[...root.querySelectorAll('input[type="checkbox"]:checked:not(:disabled)')].map(i=>i.value);
      if(!name||(!journal&&!ids.length))return ui.notifications.warn("Выберите участников и укажите название группы.");
      const req=[{key:foundry.utils.randomID(),id:journal?.id,name,img,rename:name!==info.name,repicture:img!==(info.img||""),members:ids}];
      if(flag(game.user,"mailGroupRequest")?.length)return ui.notifications.warn("Предыдущий запрос ещё обрабатывается.");
      await game.user.setFlag(M,"mailGroupRequest",req);
      if(!game.users.activeGM)ui.notifications.info("Запрос будет обработан при подключении ГМ.");
    }},cancel:{label:"Отмена"}
  },render:html=>{
    const root=html[0]??html,form=root.querySelector(".mail-group-form"),q=s=>form.querySelector(s);
    const picture=q('[name="picture"]'),update=()=>{
      const count=form.querySelectorAll("input:checked").length;
      q(".mail-roster-head span").textContent=String(count+1);
      const ok=root.querySelector('[data-button="ok"]');
      if(ok)ok.disabled=!q('[name="title"]').value.trim()||(!journal&&!count);
    };
    form.addEventListener("input",update);update();
    q('input[type="search"]').oninput=e=>{
      for(const row of form.querySelectorAll(".mail-person-row"))row.hidden=!row.querySelector("span").textContent.toLowerCase().includes(e.target.value.trim().toLowerCase());
    };
    const show=path=>{picture.value=validImg(path);q("[data-photo] img").src=picture.value||fallback;};
    picture.onchange=()=>show(picture.value);
    q("[data-reset]").onclick=()=>show("");
    q("[data-photo]").onclick=()=>new FilePicker({type:"image",current:picture.value,callback:show}).browse();
  }},{width:410});
  dialog.render(true);
}
