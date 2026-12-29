import {zones,atHeight,viewerHeight,inside,roomsAt,roomAt,floorAt,sceneFloors,wallRange} from "./weather-geometry.js";
import {kinds,sources,sourceKey,footprint,previewSource} from "./local-atmosphere.js";

const MODULE="pf1e-ru-improvements";
const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const button=(id,icon,label)=>'<button data-op="'+id+'" title="'+label+'" aria-label="'+label+'"><i class="fas fa-'+icon+'"></i></button>';
const mid=points=>[0,1].map(i=>{const values=points.map(p=>p[i]);return (Math.min(...values)+Math.max(...values))/2;});
const sliderUnits={radius:" кл.",scale:"%",density:"%",alpha:"%",speed:"×"};
const number=n=>Number(n).toLocaleString("ru",{maximumFractionDigits:2});
let manager,guide;
function markerRows(scene){
  const z=viewerHeight(),rows=[];
  for(const s of sources(scene)){
    const bounds=footprint(s,scene);
    if(!bounds||!atHeight(bounds,z))continue;
    let [x,y]=s.point??mid(bounds.points);
    // A concave room's bounding-box centre can be in the corridor.
    if(!s.point&&!inside(bounds.points,x,y)){
      const flat=bounds.points.flat(),tris=PIXI.utils.earcut(flat);
      if(!tris.length)continue;
      const [a,b,c]=tris;
      x=(flat[a*2]+flat[b*2]+flat[c*2])/3;
      y=(flat[a*2+1]+flat[b*2+1]+flat[c*2+1])/3;
    }
    const step=28/canvas.stage.scale.x;
    while(rows.some(m=>Math.hypot(m.x-x,m.y-y)<step))x+=step;
    rows.push({s,x,y,disabled:bounds.enabled===false||s.enabled===false});
  }
  return rows;
}

function floor(scene,z){
  const level=floorAt(scene,z);
  if(level)return {bottom:level.bottom,top:level.top};
  let bottom=null,top=null;
  for(const w of scene.walls){
    for(const n of Object.values(wallRange(w))){
      if(n==null)continue;
      if(n<=z&&(bottom==null||bottom<n))bottom=n;
      if(n>z&&(top==null||top>n))top=n;
    }
  }
  return {bottom,top};
}

function clearGuide(){
  if(guide&&!guide.destroyed){guide.parent?.removeChild(guide);guide.destroy();}
  guide=null;
}
function drawGuide(){
  clearGuide();
  if(!manager?.rendered||!manager.root||!canvas.ready||!canvas.drawings.active||!game.user.isGM)return;
  const s=manager.draft;
  const g=guide=new PIXI.Graphics(),k=1/canvas.stage.scale.x;
  g.eventMode="none";g.zIndex=100001;canvas.drawings.addChild(g);
  if(!s){
    manager.markers=markerRows(manager.scene);
    for(const {s:source,x,y,disabled} of manager.markers){
      const on=source.id===manager.highlight;
      const tint=disabled?0x989d9e:parseInt(source.color.slice(1),16);
      if(on&&source.point)g.lineStyle(1.5*k,0xffdb73,1).drawCircle(...source.point,source.radius*canvas.dimensions.size);
      const points=footprint(source,manager.scene)?.points;
      if(on&&points)g.lineStyle(2*k,0xffdb73,1).drawPolygon(points.flat());
      g.lineStyle(2*k,on?0xffdb73:0xe8f2f1).beginFill(0x15353a,0.96).drawCircle(x,y,11*k).endFill();
      g.lineStyle(1.5*k,0xffffff).beginFill(tint).drawCircle(x,y,5*k).endFill();
      if(disabled)g.lineStyle(2*k,0xe76045).moveTo(x-7*k,y+7*k).lineTo(x+7*k,y-7*k);
    }
    return;
  }
  if(manager.hover){
    g.lineStyle(2*k,0xffd961,1).beginFill(0xffdb73,0.12).drawPolygon(manager.hover.flat()).endFill();
    return;
  }
  const shape=footprint(s,manager.scene),p=s.point;
  if(shape?.points)g.lineStyle(2*k,0xffd961,1).drawPolygon(shape.points.flat());
  if(!p||s.mode!=="point")return;
  g.lineStyle(1.5*k,0xffe6a3,0.98).drawCircle(...p,s.radius*canvas.dimensions.size);
  g.lineStyle(2*k,0x103538,1).beginFill(0xffdf87).drawCircle(...p,6*k).endFill();
}
class SourceManager extends Application{
  static get defaultOptions(){
    return foundry.utils.mergeObject(super.defaultOptions,{
      id:"pf1ru-weather-sources",classes:["pf1ru-zones"],title:"Локальные анимации",
      template:"modules/"+MODULE+"/templates/weather-sources.html",width:404,height:Math.min(innerHeight-36,705),resizable:true
    });
  }
  getData(){return {scene:canvas.scene.name};}
  $(q){return this.root.querySelector(q);}
  field(name){return this.$('[name="'+name+'"]');}
  activateListeners(html){
    super.activateListeners(html);
    this.root=(html[0]??html).querySelector(".ws-panel")??html[0]??html;
    this.scene=canvas.scene;
    this.$(".ws-kinds").innerHTML=Object.entries(kinds).map(([id,[label,icon]])=>
      '<button data-kind="'+id+'"><i class="fas fa-'+icon+'"></i>'+label+'</button>').join("");
    this.root.onclick=e=>{
      const b=e.target.closest("button");if(!b||this.busy)return;
      if(b.dataset.kind)return this.setKind(b.dataset.kind);
      this.action(b.dataset.op,b.closest("[data-id]")?.dataset.id).catch(error=>ui.notifications.warn(error.message));
    };
    this.root.oninput=e=>{
      const s=this.draft,k=e.target.name;
      if(!s||!k)return;
      if(Object.hasOwn(sliderUnits,k))s[k]=Number(e.target.value);
      else if(k==="tint")s.color=e.target.value;
      else if(k==="name")s.name=e.target.value;
      else if(k==="min"||k==="max"){
        this.autoFloor=false;
        s[k==="min"?"bottom":"top"]=e.target.value===""?null:Number(e.target.value);
      }
      else return;
      this.preview();
    };
    this.field("boundary").onchange=()=>{
      const s=this.draft;
      s.zone=null;s.point=null;s.points=null;s.roomAnchor=null;
      const v=this.field("boundary").value;
      if(!["auto","walls","free"].includes(v))s.zone=v;
      this.placement();
    };
    if(this.initialZone)this.edit(null,this.initialZone);
    else this.index();
  }
  index(){
    this.events?.abort();this.draft=null;
    clearGuide();previewSource(null);
    this.highlight=null;this.markers=[];
    this.$(".ws-index").hidden=false;
    this.$(".ws-editor").hidden=this.$("footer").hidden=true;
    const list=sources(this.scene);
    this.$(".wz-title span").textContent=list.length;
    this.$(".wz-list").innerHTML=list.map(s=>{
      const zone=footprint(s,this.scene);
      const note=(s.zone?(zone?.name??"Зона удалена"):s.points?"По стенам":"Без границ")+
        (s.mode==="point"?" · "+number(s.radius)+" кл.":s.points?" · комната":" · весь регион");
      return '<div class="wz-row" data-id="'+esc(s.id)+'" style="--zone:'+(/^#[a-f0-9]{6}$/i.test(s.color)?s.color:"#759795")+'"><i class="fas fa-'+kinds[s.kind][1]+'"></i><div><b>'+esc(s.name)+'</b><small>'+esc(note)+
        (zone?.enabled===false&&s.zone?" · зона отключена":s.enabled===false?" · отключено":"")+'</small></div>'+
        button("locate","crosshairs","Показать на карте")+button("toggle",s.enabled===false?"eye-slash":"eye",s.enabled===false?"Включить":"Выключить")+
        button("edit","pen","Изменить")+button("delete","trash","Удалить")+'</div>';
    }).join("")||'<p class="wz-empty">Здесь пока нет анимаций. Добавьте пузырьки над купелью, дым у очага или туман на всю комнату.</p>';
    for(const row of this.root.querySelectorAll(".wz-row")){
      row.onmouseenter=()=>{this.highlight=row.dataset.id;drawGuide();};
      row.onmouseleave=()=>{this.highlight=null;drawGuide();};
    }
    this.events=new AbortController();
    const marker=e=>{
      if(!canvas.ready||e.target!==canvas.app.view||this.busy)return;
      const p=canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY});
      return this.markers.find(m=>Math.hypot(m.x-p.x,m.y-p.y)*canvas.stage.scale.x<14);
    };
    const options={capture:true,signal:this.events.signal};
    window.addEventListener("pointerdown",e=>{
      const hit=marker(e);if(!hit||![0,2].includes(e.button))return;
      e.preventDefault();e.stopImmediatePropagation();
      this.action(e.button===2?"toggle":"edit",hit.s.id).catch(error=>ui.notifications.warn(error.message));
    },options);
    window.addEventListener("contextmenu",e=>{
      if(marker(e)){e.preventDefault();e.stopImmediatePropagation();}
    },options);
    window.addEventListener("pointermove",e=>{
      if(e.target!==canvas.app.view)return;
      const id=marker(e)?.s.id;
      if(this.highlight===id)return;
      this.highlight=id;
      for(const row of this.root.querySelectorAll(".wz-row"))row.classList.toggle("ws-highlight",id===row.dataset.id);
      drawGuide();
    },options);
    requestAnimationFrame(drawGuide);
  }
  edit(original,zone){
    this.$(".ws-index").hidden=true;
    this.$(".ws-editor").hidden=this.$("footer").hidden=false;
    const s=this.draft=original?foundry.utils.deepClone(original):{
      id:foundry.utils.randomID(),enabled:true,mode:zone?"room":"point",zone:zone||null,
      point:null,points:null,radius:2,kind:"fog",name:"Туман",color:kinds.fog[2],
      alpha:kinds.fog[3],speed:kinds.fog[4],...floor(this.scene,viewerHeight())
    };
    const sel=this.field("boundary");
    sel.replaceChildren(new Option("Авто · сначала комната","auto"),new Option("Без границ","free"),
      new Option("Комната · выбрать кликом","walls"));
    const levels=sceneFloors(this.scene);
    for(const row of zones(this.scene)){
      const range=levels.find(r=>row.bottom===r.bottom&&row.top===r.top);
      const suffix=range?" · "+(range.name||range.bottom+" … "+range.top):"";
      sel.add(new Option("Весь регион · "+row.name+suffix,row.id));
    }
    this.autoFloor=!original&&levels.length>0;
    sel.value=s.points?"walls":s.zone||(s.point?"free":"auto");
    if(!sel.value){sel.value="auto";s.zone=null;s.point=null;}
    this.field("name").value=s.name;
    for(const key of Object.keys(sliderUnits)){
      const field=this.field(key);
      field.value=s[key]??100;
      s[key]=field.valueAsNumber;
    }
    this.field("min").value=s.bottom??"";this.field("max").value=s.top??"";
    this.field("tint").value=s.color;
    this.placement();
  }
  setKind(kind){
    const s=this.draft,[label,,tint,alpha,speed]=kinds[kind];
    if(!s.name||s.name===kinds[s.kind][0])this.field("name").value=s.name=label;
    s.kind=kind;
    this.field("tint").value=s.color=tint;
    this.field("alpha").value=s.alpha=alpha;
    this.field("speed").value=s.speed=speed;
    this.preview();
  }
  preview(){
    const s=this.draft;
    for(const b of this.root.querySelectorAll("[data-kind]"))b.setAttribute("aria-pressed",b.dataset.kind===s.kind);
    for(const [key,unit] of Object.entries(sliderUnits))
      this.field(key).nextElementSibling.textContent=number(s[key])+unit;
    const valid=s.mode==="point"?s.point:footprint(s,this.scene)?.points;
    previewSource(valid?{...s,enabled:true}:{...s,enabled:false});
    drawGuide();
  }
  placement(){
    this.events?.abort();this.hover=null;
    const s=this.draft,point=s.mode==="point",bounds=footprint(s,this.scene);
    const zone=this.field("boundary");
    zone.options[1].disabled=!point;
    if(!point&&zone.value==="free")zone.value="auto";
    this.$(".wz-range").hidden=!!s.zone;
    this.field("radius").parentElement.hidden=!point;
    for(const k of ["point","room"])this.$('[data-op="'+k+'"]').setAttribute("aria-pressed",k===s.mode);
    const b=this.$('[data-op="place"]'),note=this.$(".ws-place p");
    b.hidden=!point&&!!s.zone&&!s.points;
    const missing=point?!s.point:!bounds?.points;
    note.textContent=bounds?.enabled===false&&s.zone?"Зона отключена. Анимация появится после включения зоны.":
      bounds&&!atHeight(bounds,viewerHeight())?"Эта высота не видна с текущего этажа.":
      point?"Щёлкните на карте или потяните от центра до края эффекта.":s.points?"Выбрана комната. Перегородки ограничивают анимацию.":
      s.zone?"Выбран весь регион. Для одной комнаты смените границу на «Комната».":"Наведите на комнату и нажмите ЛКМ.";
    b.innerHTML='<i class="fas fa-crosshairs"></i> '+(missing?"Выберите место на карте":"Переместить");
    this.$('[data-op="save"]').disabled=missing;
    if(!b.hidden)this.listen(missing);
    else{
      this.events=new AbortController();
      window.addEventListener("keydown",e=>{
        if(e.key!=="Escape"||this.busy)return;
        e.preventDefault();e.stopImmediatePropagation();this.index();
      },{capture:true,signal:this.events.signal});
    }
    this.preview();
  }
  listen(placing){
    this.events=new AbortController();
    const on=(k,fn)=>window.addEventListener(k,fn,{capture:true,signal:this.events.signal});
    const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};
    const at=e=>{const p=canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY});return [Math.round(p.x),Math.round(p.y)];};
    const s=this.draft,point=s.mode==="point";
    let drag=false,moving=false,level,found;
    const detect=p=>{
      const z=viewerHeight();
      const band=floorAt(this.scene,z),key=band?band.bottom+":"+band.top:z;
      if(level!==key){level=key;found=roomsAt(this.scene,z,band);}
      return roomAt(this.scene,p,z,this.field("boundary").value==="walls",found);
    };
    on("keydown",e=>{if(e.key==="Escape"&&!this.busy){stop(e);this.index();}});
    on("pointerdown",e=>{
      if(e.button!==0||e.target!==canvas.app.view||this.busy)return;
      const p=at(e);
      if(!placing&&(!point||!s.point||Math.hypot(s.point[0]-p[0],s.point[1]-p[1])*canvas.stage.scale.x>14))return;
      stop(e);moving=!placing;
      const boundary=this.field("boundary").value;
      if(!moving&&(boundary==="auto"||boundary==="walls")){
        const result=detect(p);
        if(!result&&(boundary==="walls"||!point))return ui.notifications.warn("Укажите замкнутую комнату или добавьте перегородку в погодной зоне.");
        s.zone=result?.zone??null;
        s.points=result?.points??null;
        s.roomAnchor=s.points&&s.zone?p:null;
        this.field("boundary").value=s.points?"walls":s.zone||"free";
      }
      this.hover=null;
      if(s.zone&&!inside(footprint(s,this.scene)?.points??[],...p))return ui.notifications.warn("Выберите точку внутри указанной зоны.");
      if(s.points&&!inside(s.points,...p))return ui.notifications.warn("Выберите точку внутри комнаты или смените границу.");
      if(this.autoFloor&&!s.zone&&!moving){
        Object.assign(s,floor(this.scene,viewerHeight()));
        this.field("min").value=s.bottom??"";
        this.field("max").value=s.top??"";
      }
      if(point){
        s.point=p;drag=true;
        e.target.setPointerCapture?.(e.pointerId);
        this.preview();
      }else this.placement();
    });
    on("pointermove",e=>{
      if(!drag&&placing&&["walls","auto"].includes(this.field("boundary").value)){
        const hit=e.target===canvas.app.view?detect(at(e)):null;
        this.hover=hit?.points??(hit?.zone?footprint(hit,this.scene)?.points:null);
        drawGuide();return;
      }
      if(!drag||!s.point)return;
      stop(e);
      const [x,y]=at(e),r=Math.hypot(s.point[0]-x,s.point[1]-y)/canvas.dimensions.size;
      if(moving){
        const poly=footprint(s,this.scene)?.points;
        if(!poly||inside(poly,x,y)){s.point=[x,y];this.preview();}
      }else if(r>=0.25){this.field("radius").value=s.radius=Math.max(0.5,Math.min(25,Math.round(r*4)/4));this.preview();}
    });
    const up=e=>{if(drag){stop(e);drag=false;this.placement();}};
    on("pointerup",up);on("pointercancel",up);
  }
  async commit(list){
    if(!game.user.isGM||this.scene!==canvas.scene||!canvas.drawings.active)return;
    this.busy=true;
    try{await this.scene.setFlag(MODULE,sourceKey,list);this.index();}
    finally{this.busy=false;}
  }
  async action(op,id){
    const list=sources(this.scene),row=list.find(r=>r.id===id),s=this.draft;
    switch(op){
      case "new":return this.edit();
      case "edit":if(row)this.edit(row);return;
      case "cancel":return this.index();
      case "point":case "room":
        if(op===s.mode)return;
        s.mode=op;s.point=null;
        return this.placement();
      case "place":
        this.listen(true);
        this.$(".ws-place p").textContent="Щёлкните по новому месту на карте.";
        return;
      case "locate":{
        if(!row)return;
        const p=row.point??(footprint(row,this.scene)?.points&&mid(footprint(row,this.scene).points));
        if(p)return canvas.animatePan({x:p[0],y:p[1]});
        return;
      }
      case "toggle":return this.commit(list.map(r=>r===row?{...r,enabled:r.enabled===false}:r));
      case "delete":
        if(row&&await Dialog.confirm({title:"Удалить анимацию?",content:"<p>"+esc(row.name)+"</p>",defaultYes:false}))
          return this.commit(sources(this.scene).filter(r=>r.id!==id));
        return;
      case "save":{
        if(s.zone&&!footprint(s,this.scene))throw Error("Граница комнаты изменилась. Укажите комнату заново.");
        if(!s.zone&&s.bottom!=null&&s.top!=null&&s.bottom>=s.top)throw Error("Проверьте границы высоты.");
        if(s.mode==="point"?!s.point:!footprint(s,this.scene)?.points)throw Error("Укажите место на карте.");
        s.name=s.name.trim()||kinds[s.kind][0];
        return this.commit([...list.filter(r=>r.id!==s.id),s]);
      }
    }
  }
  async close(options){
    this.events?.abort();
    if(manager===this){manager=null;clearGuide();previewSource(null);}
    return super.close(options);
  }
}
export async function leaveSources(){
  if(manager?.draft){ui.notifications.warn("Сохраните или отмените редактирование анимации.");return false;}
  if(manager?.rendered)await manager.close({animate:false});
  return true;
}
export function openSources(zone){
  if(!game.user.isGM||!canvas.ready||!canvas.drawings.active)return;
  if(manager?.rendered){
    if(manager._minimized)manager.maximize();
    manager.bringToTop();
    if(zone&&!manager.draft)manager.edit(null,zone);
    return;
  }
  manager=new SourceManager();
  manager.initialZone=zone;
  manager.render(true,{left:Math.max(8,Math.min(115,innerWidth-430)),top:45});
}
Hooks.on("updateScene",scene=>{if(manager?.rendered&&scene===manager.scene&&!manager.draft)manager.index();});
for(const event of ["canvasPan","controlToken","levelsUiChangeLevel","levelsPerspectiveChanged","closeLevelsUI","renderLevelsUI"])Hooks.on(event,drawGuide);
Hooks.on("updateToken",(_doc,change)=>{if("elevation" in change)drawGuide();});
for(const event of ["canvasTearDown","deactivateDrawingsLayer"])Hooks.on(event,()=>manager?.close());
