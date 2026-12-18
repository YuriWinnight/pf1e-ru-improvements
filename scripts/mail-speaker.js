import {avatar,esc} from "./mail-ui.js";

const moduleId="pf1e-ru-improvements";
let picker;
const normalize=text=>text.trim().toLocaleLowerCase("ru").replace(/ё/g,"е");

export function mailDialog(data,width=408){
  // Foundry v11 dispatches Escape to each open Dialog, including the parent editor.
  class MailDialog extends Dialog {
    _onKeyDown(e){
      if(picker&&picker!==this)return;
      if(e.key==="Enter"&&e.target.closest?.("[data-speaker], [data-faces], [data-choose-speaker], .mail-speaker-search"))return;
      super._onKeyDown(e);
    }
  }
  return new MailDialog({...data,render:html=>{
    const root=html[0]??html;
    const frame=root.closest(".window-app")??root;
    frame.classList.add("pf1ru-mail-dialog");
    frame.classList.toggle("mail-rounded",game.settings.get(moduleId,"mailRoundedCorners"));
    data.render?.(root);
  }},{width:Math.min(width,innerWidth-24),focus:false});
}

export function speakerLabel(actor){
  const name=actor?.name??("Игрок · "+game.user.name);
  return avatar(actor?actor.img:game.user.avatar,game.user.color?.toString())+
    '<span>'+esc(name)+'</span><i class="fas fa-chevron-down" aria-hidden="true"></i>';
}

export function speakerField(actor){
  return '<div class="mail-speaker-field"><b>От лица</b><button type="button" data-choose-speaker aria-haspopup="dialog">'+speakerLabel(actor)+'</button></div>';
}

export function chooseSpeaker(actors,id,onChoose){
  if(picker){picker.bringToTop();return;}
  const options=[{id:"",name:game.user.name,img:game.user.avatar},...actors];
  const content='<section class="mail-speaker-browser"><div class="mail-speaker-search"><i class="fas fa-search"></i>'+
    '<input type="search" aria-label="Поиск по имени" placeholder="Поиск по имени" autocomplete="off"></div>'+
    '<div class="mail-speaker-grid">'+options.map((a,i)=>{
      const label=i?a.name:"Игрок · "+a.name;
      return '<button type="button" data-speaker="'+esc(a.id)+'" aria-pressed="'+(a.id===(id||""))+'" title="'+esc(label)+'">'+
        avatar(a.img).replace("<img ","<img loading=\"lazy\" ")+
        '<span>'+esc(label)+'</span><i class="fas fa-check" aria-hidden="true"></i></button>';
    }).join("")+'</div><p hidden>Совпадений нет</p></section>';
  const dialog=mailDialog({title:"От чьего лица отправить?",content,buttons:{cancel:{label:"Отмена"}},
    close:()=>{if(picker===dialog)picker=null;},
    render:root=>{
      const search=root.querySelector('input[type="search"]'),grid=root.querySelector(".mail-speaker-grid");
      const entries=[...grid.children].map((btn,i)=>({btn,name:normalize(btn.title),actor:i?actors[i-1]:null}));
      search.oninput=()=>{
        const query=normalize(search.value);
        let matches=0;
        for(const entry of entries){
          entry.btn.hidden=!entry.name.includes(query);
          if(!entry.btn.hidden)matches++;
        }
        grid.nextElementSibling.hidden=matches!==0;
        grid.scrollTop=0;
      };
      search.onkeydown=e=>{
        if(e.key==="Enter"&&!e.isComposing){
          e.preventDefault();e.stopPropagation();
          entries.find(entry=>!entry.btn.hidden)?.btn.click();
        }
      };
      entries.forEach(({btn,actor})=>btn.onclick=()=>{
        if(actor&&!actor.isOwner&&!game.user.isGM)return ui.notifications.warn("Персонаж недоступен.");
        dialog.close();
        onChoose(actor);
      });
      search.focus({preventScroll:true});
    }
  },548);
  picker=dialog;
  dialog.render(true);
}
