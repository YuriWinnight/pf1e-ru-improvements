// Reuse the sanitized, permission-filtered Foundry markup and its listeners.
const windows=new Map();
export function compactTargets(message,root,state,receipt=false){
  if(!(state.rows?.length>4||state.largeTemplate)||message.isContentVisible===false||message.visible===false)return;
  const panel=root.querySelector(receipt?".pf1ru-damage-receipt":".pf1ru-template-card");
  if(!panel||!message.id)return;
  const title=receipt?"Урон по целям":"Цели шаблона";
  const summary=document.createElement("div");
  summary.className="pf1ru-target-summary";
  const label=document.createElement("strong"),button=document.createElement("button");
  const waiting=state.rows.filter(r=>r.invite&&!r.excluded&&!r.save&&!r.override&&!r.invite.closed).length;
  label.textContent=(state.name||title)+" · "+state.rows.length+(waiting?" · ждём "+waiting:state.status==="applied"?" · завершено":"");
  button.type="button";
  button.innerHTML='<i class="fas fa-list"></i> '+(receipt?"Открыть итоги":"Открыть список целей");
  if(state.error){
    const warning=document.createElement("small");
    warning.className="pf1ru-template-error";warning.textContent="Проверьте ошибки в списке";
    label.append(document.createElement("br"),warning);
  }
  summary.append(label,button);
  panel.replaceWith(summary);
  const id=message.id;
  const mount=entry=>{
    if(!entry.host)return;
    const top=entry.host.scrollTop;
    entry.host.replaceChildren(entry.panel);
    const actions=entry.panel.querySelector(".pf1ru-template-controls:has(button)");
    entry.footer.replaceChildren(...(actions?[actions]:[]));
    entry.footer.hidden=!actions;
    entry.host.scrollTop=top;
  };
  const existing=windows.get(id);
  if(existing){existing.panel=panel;mount(existing);}
  button.addEventListener("click",()=>{
    if(windows.has(id))return windows.get(id).dialog.bringToTop();
    const entry={panel};
    // Dialog v11 otherwise tries to submit a missing default button on Enter.
    class TargetDialog extends Dialog {
      _onKeyDown(e){if(e.key==="Escape")super._onKeyDown(e);}
    }
    entry.dialog=new TargetDialog({title,content:'<div class="pf1ru-target-list"></div><div class="pf1ru-target-footer" hidden></div>',buttons:{},
      render:html=>{
        entry.host=(html[0]??html).querySelector(".pf1ru-target-list");
        entry.footer=entry.host.nextElementSibling;
        entry.host.parentElement.classList.add("pf1ru-target-frame");
        entry.host.closest(".window-content")?.querySelector(".dialog-buttons")?.remove();
        mount(entry);
      },close:()=>{
        if(entry.footer?.firstElementChild)entry.panel.append(entry.footer.firstElementChild);
        windows.delete(id);
      }
    },{width:Math.min(innerWidth-16,680),height:Math.min(innerHeight-30,640),resizable:true});
    windows.set(id,entry);
    entry.dialog.render(true);
  });
}
Hooks.on("deleteChatMessage",message=>windows.get(message.id)?.dialog.close());
