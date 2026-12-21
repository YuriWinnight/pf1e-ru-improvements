// Drag across the empty part of a row to select. Text inside bubbles stays selectable.
export function bindSelection(app){
  const list=app.root.querySelector(".pf1ru-conversation");
  const keyOf=e=>e.target.closest("li[data-key]")?.dataset.key;
  const eligible=key=>app.entries?.get(key)?.page&&!app.root.classList.contains("audit-mode");
  function range(start,end,base,select){
    const keys=Array.from(list.children,li=>li.dataset.key).filter(eligible);
    const a=keys.indexOf(start),b=keys.indexOf(end);
    if(b<0)return;
    const next=new Set(base);
    for(const key of a<0?[end]:keys.slice(Math.min(a,b),Math.max(a,b)+1)){
      if(select)next.add(key);else next.delete(key);
    }
    app.selectedKeys=next;
    paintSelection(app);
  }
  let drag=null,skip=false;
  list.addEventListener("pointerdown",e=>{
    const key=keyOf(e);
    if(e.button!==0||!eligible(key))return;
    if(!app.selectedKeys.size&&e.target.closest("button,a,input,audio,video,[data-act]"))return;
    const textRow=!app.selectedKeys.size&&e.target.closest(".mail-bubble")?e.target.closest("li[data-key]"):null;
    if(e.pointerType==="touch")return;
    drag={key,textRow,id:e.pointerId,x:e.clientX,y:e.clientY,base:new Set(app.selectedKeys),select:!app.selectedKeys.has(key)};
  });
  list.addEventListener("pointermove",e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(!(e.buttons&1)){drag=null;return;}
    if(!drag.started&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
    if(!drag.started){
      // A drag confined to one bubble still selects text for quoting.
      if(drag.textRow){
        const {top,bottom}=drag.textRow.getBoundingClientRect();
        if(e.clientY>=top&&e.clientY<=bottom)return;
      }
      drag.started=true;list.setPointerCapture(e.pointerId);
      list.classList.add("mail-drag-select");window.getSelection()?.removeAllRanges();
    }
    const box=list.getBoundingClientRect();
    if(e.clientY<box.top+18)list.scrollTop-=14;
    if(e.clientY>box.bottom-18)list.scrollTop+=14;
    const visible=[...list.children].filter(li=>eligible(li.dataset.key));
    const key=(visible.find(li=>li.getBoundingClientRect().bottom>=e.clientY)??visible.at(-1))?.dataset.key;
    if(!key||key===drag.last)return;
    drag.last=key;app.selectionAnchor=drag.key;
    range(drag.key,key,drag.base,drag.select);
  });
  const end=()=>{
    if(drag?.started){skip=true;setTimeout(()=>skip=false,0);}
    list.classList.remove("mail-drag-select");drag=null;
  };
  for(const name of ["pointerup","pointercancel","lostpointercapture"])list.addEventListener(name,end);
  list.addEventListener("click",e=>{
    if(skip){e.preventDefault();e.stopPropagation();return;}
    const key=keyOf(e);
    if(!eligible(key)||!app.selectedKeys.size)return;
    e.stopPropagation();e.preventDefault();
    const start=e.shiftKey&&app.selectionAnchor||key;
    range(start,key,app.selectedKeys,e.shiftKey||!app.selectedKeys.has(key));
    if(!e.shiftKey)app.selectionAnchor=key;
  },true);
}
export function paintSelection(app){
  const root=app.root,bar=root.querySelector(".mail-selection"),keys=app.selectedKeys;
  const list=root.querySelector(".pf1ru-conversation");
  const atBottom=list.scrollHeight-list.scrollTop-list.clientHeight<3;
  bar.hidden=!keys.size;
  root.classList.toggle("mail-selecting",!!keys.size);
  bar.querySelector("span").textContent="Выбрано · "+keys.size;
  const remove=bar.querySelector('[data-act="deleteSelected"]');
  const own=[...keys].filter(k=>app.entries.get(k)?.from===game.user.id).length;
  remove.disabled=!own;
  remove.title=own?"Удалить свои сообщения ("+own+")":"Можно удалить только свои сообщения";
  for(const li of list.children){
    const on=keys.has(li.dataset.key);
    li.classList.toggle("mail-selected",on);
    li.querySelector(".mail-check-select")?.setAttribute("aria-pressed",String(on));
  }
  if(atBottom)list.scrollTop=list.scrollHeight;
  app.syncBottomButton();
}
