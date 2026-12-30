import {zones,atHeight,viewerHeight,wallRange,roomsAt,roomTolerance,sceneFloors,floorAt,inside,signature,validPolygon,normalizeZone,attachPoint,sections} from "./weather-geometry.js";
import {openSources,leaveSources} from "./weather-sources.js";
import {sources,sourceKey} from "./local-atmosphere.js";
const MODULE="pf1e-ru-improvements",KEY="weatherZones";
const palette=["#159ac2","#16ae83","#d98823","#9262dd","#dd5572"];
const escape=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const scale=()=>canvas.stage.scale.x||1;
const color=z=>/^#[a-f0-9]{6}$/i.test(z.color)?z.color:palette[0];
const label=z=>z.bottom==null&&z.top==null?"Все высоты":(z.bottom??"−∞")+" … "+(z.top??"+∞");
const sameBand=(a,b)=>a.bottom===b.bottom&&a.top===b.top;
const bandLabel=r=>(r.name?r.name+" · ":"")+label(r);
const active=()=>game.user.isGM&&canvas.ready&&canvas.drawings?.active;
let panel,mask,overlay,frame;
function drop(g){
  if(g&&!g.destroyed){g.parent?.removeChild(g);g.destroy();}
  return null;
}
function drawDepth(){
  mask=drop(mask);
  if(!canvas.ready||!canvas.masks?.depth)return;
  const height=viewerHeight();
  const list=zones(canvas.scene).filter(z=>z.enabled!==false&&atHeight(z,height));
  if(!list.length)return;
  // Same blue-channel mask as FXMaster 4 on v11. Do not edit its drawings
  // or invert the user's existing scene mask when changing floors.
  mask=new PIXI.LegacyGraphics();
  for(const z of list)mask.beginFill(0x0000ff).drawPolygon(z.points.flat()).endFill();
  mask.mask=new PIXI.MaskData();
  mask.mask.colorMask=PIXI.COLOR_MASK_BITS.BLUE;
  canvas.masks.depth.addChild(mask);
}
function drawEditor(){
  if(!active()){overlay=drop(overlay);return;}
  if(!overlay||overlay.destroyed){
    overlay=new PIXI.Graphics();
    overlay.eventMode="none";overlay.zIndex=100000;
    canvas.drawings.addChild(overlay);
  }
  const g=overlay.clear(),k=1/scale(),draft=panel?.draft;
  const height=panel?.previewHeight()??viewerHeight();
  const polygon=(zone,selected=false)=>{
    if(!zone.points.length)return;
    const c=parseInt(color(zone).slice(1),16);
    g.lineStyle((selected?3:2)*k,c,1);
    if(zone.points.length>=3)g.beginFill(c,selected?0.17:0.085).drawPolygon(zone.points.flat()).endFill();
    else if(zone.points.length===2)g.moveTo(...zone.points[0]).lineTo(...zone.points[1]);
    for(const [a,b] of zone.dividers??[])g.moveTo(...a).lineTo(...b);
  };
  for(const z of zones(canvas.scene)){
    if(z.id===draft?.id||z.enabled===false||!atHeight(z,height))continue;
    polygon(z,z.id===panel?.highlight);
  }
  for(const z of panel?.candidates??[])if((z.checked||z.id===panel.highlight)&&(!panel.multi||atHeight(z,height)))
    polygon(z.id===panel.highlight?{...z,color:"#ffd14a"}:z,true);
  if(panel?.mode==="pick"&&panel.hoverRoom)polygon({color:"#ffd14a",points:panel.hoverRoom},true);
  if(!draft)return;
  polygon(draft,true);
  const pts=draft.points;
  if(panel.dividing&&panel.first&&panel.cursor)
    g.lineStyle(2*k,0xffd14a,1).moveTo(...panel.first).lineTo(...panel.cursor);
  if(panel.mode==="draw"&&panel.cursor&&pts.length)g.moveTo(...pts.at(-1)).lineTo(...panel.cursor);
  for(const [i,p] of pts.entries())g.lineStyle(2*k,0x103538,1).beginFill(i?0xffffff:0xffc34e).drawCircle(...p,5*k).endFill();
}
function update(){
  if(frame!=null)return;
  frame=requestAnimationFrame(()=>{
    frame=null;
    if(!canvas.ready)return;
    drawDepth();drawEditor();
    if(panel?.rendered)panel.list();
  });
}

function heights(scene){
  const values=new Set(),out=[];
  for(const w of scene.walls){
    const {bottom,top}=wallRange(w);
    if(bottom!=null)values.add(bottom);
    if(top!=null)values.add(top);
  }
  const bounds=[...values].sort((a,b)=>a-b);
  for(const [i,bottom] of bounds.entries()){
    if(!scene.walls.some(w=>atHeight(wallRange(w),bottom)&&wallRange(w).bottom!=null))continue;
    out.push({bottom,top:bounds[i+1]??null});
  }
  if(bounds.length&&scene.walls.some(w=>wallRange(w).bottom==null&&wallRange(w).top===bounds[0]))
    out.push({bottom:null,top:bounds[0]});
  return out.sort((a,b)=>(a.bottom??-Infinity)-(b.bottom??-Infinity));
}
const edgeDistance=([x,y],[a,b],[c,d])=>{
  const dx=c-a,dy=d-b;
  const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(x-a-dx*t,y-b-dy*t);
};
const tool=(id,icon,title)=>'<button data-do="'+id+'" title="'+title+'" aria-label="'+title+'"><i class="fas fa-'+icon+'"></i></button>';

export class ZoneManager extends Application{
  static get defaultOptions(){
    return foundry.utils.mergeObject(super.defaultOptions,{
      id:"pf1ru-weather-zones",classes:["pf1ru-zones"],title:"Погодные зоны",
      template:"modules/"+MODULE+"/templates/weather-zones.html",
      width:412,height:Math.min(innerHeight-24,580),resizable:true
    });
  }
  getData(){return {scene:canvas.scene.name};}
  $(q){return this.root.querySelector(q);}
  field(name){return this.$('[name="'+name+'"]');}
  activateListeners(html){
    super.activateListeners(html);
    this.root=(html[0]??html).querySelector(".wz-panel")??html[0]??html;
    this.scene=canvas.scene;
    this.syncFloor(true);
    this.root.onclick=e=>{
      const button=e.target.closest("[data-do]");
      if(!button||this.busy)return;
      const id=button.closest("[data-id]")?.dataset.id;
      this.action(button.dataset.do,id).catch(error=>ui.notifications.warn(error.message));
    };
    this.root.onchange=e=>{
      if(e.target.dataset.pick!=null){
        this.candidates[Number(e.target.dataset.pick)].checked=e.target.checked;drawEditor();
      }
    };
    this.field("color").oninput=e=>{if(this.draft){this.draft.color=e.target.value;drawEditor();}};
    this.reset();
  }
  syncFloor(rebuild=false,force=false){
    if(!this.root||canvas.scene!==this.scene)return;
    const floor=this.field("floor"),z=viewerHeight();
    if(rebuild){
      this.levels=sceneFloors(this.scene);
      this.ranges=this.levels.length?this.levels:heights(this.scene);
      floor.replaceChildren(new Option("Все высоты","all"));
      for(const [i,r] of this.ranges.entries())floor.add(new Option(bandLabel(r),String(i)));
      floor.add(new Option("Ввести вручную","manual"));
      floor.onchange=()=>{
        this.$(".wz-setup .wz-range").hidden=floor.value!=="manual";
        drawEditor();
      };
      this.$('[data-do="detect-levels"]').hidden=this.levels.length<2;
      this.field("bottom").value=z;
      this.field("top").value=z+10;
    }
    const current=this.levels.length?floorAt(this.scene,z,this.levels):this.ranges.find(r=>atHeight(r,z));
    if(!rebuild&&(!this.levels.length||(!force&&this.current===current)))return;
    this.current=current;
    floor.value=current?String(this.ranges.indexOf(current)):"all";
    this.$(".wz-setup .wz-range").hidden=true;
    if(this.mode==="pick"){
      this.hoverRoom=null;
      this.rooms=this.detect();
      if(!this.rooms.length)this.reset();
    }
  }
  previewHeight(){
    if(!this.root||!this.levels.length)return;
    const hovered=this.highlight&&[...this.candidates,...zones(this.scene)].find(row=>row.id===this.highlight);
    const shown=hovered||this.draft||(!this.multi&&this.candidates[0])||this.ranges[this.field("floor").value];
    return shown?.bottom??viewerHeight();
  }
  range(a="bottom",b="top"){
    if(a==="bottom"){
      const v=this.field("floor").value;
      if(v==="all")return {bottom:null,top:null};
      if(v!=="manual"){
        const {bottom,top}=this.ranges[Number(v)];return {bottom,top};
      }
    }
    const num=k=>this.field(k).value===""?null:Number(this.field(k).value);
    const bottom=num(a),top=num(b);
    if(bottom!=null&&top!=null&&bottom>=top)throw Error("Верхняя граница должна быть выше нижней.");
    return {bottom,top};
  }
  list(){
    if(!this.root)return;
    const candidates=this.mode==="detect",list=candidates?this.candidates:zones(this.scene);
    this.$(".wz-title b").textContent=candidates?"Найденные комнаты":"Зоны на сцене";
    this.$(".wz-title span").textContent=list.length;
    this.$('[data-do="delete-all"]').hidden=!!this.mode||!list.length;
    this.$(".wz-list").innerHTML=list.map((z,i)=>{
      const muted=z.enabled===false;
      const check=candidates?'<input type="checkbox" aria-label="Добавить" data-pick="'+i+'" '+(z.checked?'checked':'')+'>':'';
      const actions=tool("locate","crosshairs","Показать на карте")+(this.mode?"":tool("animate","wind","Добавить анимацию в зону")+tool("toggle",muted?"eye-slash":"eye",muted?"Включить":"Отключить")+
        tool("edit","pen","Изменить зону")+tool("delete","trash","Удалить зону"));
      return '<div class="wz-row" data-id="'+escape(z.id)+'" style="--zone:'+color(z)+'">'+check+'<div><b>'+escape(z.name)+'</b><small>'+escape(bandLabel(this.levels.find(f=>sameBand(f,z))??{bottom:z.bottom,top:z.top}))+(muted?' · отключена':'')+'</small></div>'+actions+'</div>';
    }).join("")||'<p class="wz-empty">На этой сцене пока нет зон.</p>';
    for(const row of this.root.querySelectorAll(".wz-row")){
      row.onmouseenter=()=>{this.highlight=row.dataset.id;drawEditor();};
      row.onmouseleave=()=>{this.highlight=null;drawEditor();};
    }
  }
  reset(mode="",draft=null,candidates=[],multi=false){
    this.multi=multi;
    this.events?.abort();
    this.mode=mode;this.draft=draft;this.candidates=candidates;
    this.dividing=false;this.first=null;
    this.$('[data-do="divide"]').setAttribute("aria-pressed","false");
    this.undo=[];this.drag=null;this.cursor=null;this.highlight=null;this.hoverRoom=null;
    this.$(".wz-setup").hidden=!!mode;
    this.$(".wz-edit").hidden=!draft;
    this.$("footer").hidden=!mode;
    this.$('[data-do="undo"]').hidden=!draft;
    this.$('[data-do="save"]').hidden=mode==="pick";
    const note=this.$(".wz-note");
    note.hidden=!mode;
    note.textContent=({pick:"Щёлкните внутри комнаты. Esc отменяет выбор.",detect:"Отметьте нужные комнаты и нажмите «Сохранить».",draw:"ЛКМ добавляет точки. Нажмите на первую точку, чтобы замкнуть контур.",edit:"Изменения вступят в силу после сохранения."})[mode]??"";
    if(multi)note.textContent="Комнаты сгруппированы по этажам. Наведите на строку для просмотра контура и отметьте нужные комнаты.";
    if(draft){
      this.field("zoneName").value=draft.name;
      this.field("min").value=draft.bottom??"";
      this.field("max").value=draft.top??"";
      this.field("color").value=color(draft);
    }
    if(mode)this.listen();
    this.list();drawEditor();
  }
  build(points,offset=0,{bottom,top}=this.range()){
    const n=zones(this.scene).length+offset;
    return {id:foundry.utils.randomID(),name:"Укрытие "+(n+1),color:palette[n%palette.length],
      enabled:true,bottom,top,points};
  }
  detect(range=this.range()){
    const z=range.bottom??(range.top!=null?range.top-0.01:viewerHeight());
    const floor=this.levels.find(f=>sameBand(f,range));
    const existing=new Set(zones(this.scene).filter(row=>floor?sameBand(row,range):atHeight(row,z)).map(row=>signature(row.points)));
    const found=roomsAt(this.scene,z,floor??null,roomTolerance(this.scene,Number(this.field("gap").value)));
    this.already=found.length>0;
    return found.filter(p=>!existing.has(signature(p)));
  }
  remember(){
    this.undo.push({points:this.draft.points.slice(),dividers:this.draft.dividers??[]});
    if(this.undo.length>80)this.undo.shift();
  }
  partition(active){
    this.dividing=active;this.first=null;
    this.$('[data-do="divide"]').setAttribute("aria-pressed",active);
    this.$(".wz-note").textContent=active?"Укажите первый конец перегородки на границе зоны. ПКМ отменяет действие.":
      "Проверьте контур и сохраните. Перегородки отделяют комнаты под общей крышей.";
    drawEditor();
  }
  async commit(rows){
    if(!active()||this.scene!==canvas.scene)return;
    this.busy=true;
    try{await this.scene.setFlag(MODULE,KEY,rows);this.reset();update();}
    finally{this.busy=false;}
  }
  async action(type,id){
    if(!active()||this.scene!==canvas.scene)return;
    const list=zones(this.scene),z=list.find(row=>row.id===id);
    switch(type){
      case "animations":case "animate":
        await this.close({animate:false});return openSources(id);
      case "locate":{
        const zone=this.candidates.find(row=>row.id===id)??z;
        if(!zone)return;
        const x=zone.points.map(p=>p[0]),y=zone.points.map(p=>p[1]);
        return canvas.animatePan({x:(Math.min(...x)+Math.max(...x))/2,y:(Math.min(...y)+Math.max(...y))/2});
      }
      case "detect-levels":{
        const candidates=[],covered=new Map();
        const remember=(points,range)=>{
          const key=signature(points);
          if(!covered.has(key))covered.set(key,[]);
          covered.get(key).push(range);
        };
        for(const row of list)if(this.levels.some(f=>sameBand(f,row)))remember(row.points,row);
        let found=false;
        for(const floor of this.levels){
          for(const points of this.detect(floor)){
            const key=signature(points);
            // Decorative Levels bands (e.g. shadows) may sit inside a floor.
            if(covered.get(key)?.some(r=>r.bottom<=floor.bottom&&r.top>=floor.top))continue;
            remember(points,floor);
            candidates.push({...this.build(points,candidates.length,floor),checked:true});
          }
          found ||= this.already;
        }
        if(!candidates.length)throw Error(found?"Все найденные комнаты уже добавлены.":"На этажах Levels не найдено замкнутых комнат. Проверьте стыки и высоты стен.");
        return this.reset("detect",null,candidates,true);
      }
      case "detect":case "pick":{
        const detected=this.detect();
        if(!detected.length)throw Error(this.already?"Все найденные комнаты на этой высоте уже добавлены.":"Замкнутых комнат на этой высоте нет. Проверьте стыки и высоты стен.");
        if(type==="pick"){this.rooms=detected;return this.reset("pick");}
        return this.reset("detect",null,detected.map((p,i)=>({...this.build(p,i),checked:true})));
      }
      case "draw":return this.reset("draw",this.build([]));
      case "edit":if(z)this.reset("edit",{...z,points:z.points.map(p=>[...p])});return;
      case "toggle":return this.commit(list.map(r=>r===z?{...z,enabled:z.enabled===false}:r));
      case "delete-all":case "delete":{
        const all=type==="delete-all";
        if(this.mode||this.busy||!list.length||(!all&&!z))return;
        const ids=new Set(all?list.map(r=>r.id):[id]);
        const affected=s=>ids.has(s.zone);
        const linked=sources(this.scene).filter(affected);
        const content=all?'<p>На сцене «'+escape(this.scene.name)+'» будут удалены все погодные зоны ('+ids.size+').</p>':
          "<p>"+escape(z.name)+"</p>";
        this.busy=true;
        try{
          const ok=await Dialog.confirm({title:all?"Удалить все погодные зоны?":"Удалить зону?",
            content:content+(linked.length?"<p>Привязанные анимации также будут удалены ("+linked.length+").</p>":"")+
            (all?"<p>Отменить это действие нельзя.</p>":""),defaultYes:false});
          if(!ok||!active()||this.scene!==canvas.scene||panel!==this)return;
          const current=sources(this.scene),known=new Set(linked.map(s=>s.id));
          if(current.some(s=>affected(s)&&!known.has(s.id)))throw Error("Появились новые привязанные эффекты. Проверьте список и повторите удаление.");
          const remaining=zones(this.scene).filter(r=>!ids.has(r.id));
          if(linked.length)await this.scene.update({["flags."+MODULE+"."+KEY]:remaining,
            ["flags."+MODULE+"."+sourceKey]:current.filter(s=>!affected(s))});
          else await this.scene.setFlag(MODULE,KEY,remaining);
          this.reset();update();return;
        }finally{this.busy=false;}
      }
      case "cancel":return this.reset();
      case "divide":
        if(!validPolygon(this.draft.points))throw Error("Сначала замкните внешний контур зоны.");
        this.mode="edit";return this.partition(!this.dividing);
      case "clear-dividers":
        if(this.draft.dividers?.length){this.remember();this.draft.dividers=[];}
        return this.partition(false);
      case "undo":
        if(this.first)return this.partition(false);
        if(this.undo.length){Object.assign(this.draft,this.undo.pop());this.drag=null;this.partition(false);}return;
      case "save":{
        if(this.mode==="detect"){
          const selected=this.candidates.filter(r=>r.checked).map(({checked,...row})=>row);
          if(!selected.length)throw Error("Выберите хотя бы одну комнату.");
          return this.commit([...list,...selected]);
        }
        if(this.first)throw Error("Укажите второй конец перегородки или отмените её ПКМ.");
        const shape=normalizeZone(this.draft.points);
        if(!shape)throw Error("Не удалось определить внешний контур. Обведите комнату и проведите внутреннюю линию кнопкой «Перегородка».");
        const zone={...this.draft,...this.range("min","max"),name:this.field("zoneName").value.trim()||this.draft.name,
          points:shape.points,dividers:[...(this.draft.dividers??[]),...shape.dividers]};
        return this.commit([...list.filter(r=>r.id!==zone.id),zone]);
      }
    }
  }
  listen(){
    this.events=new AbortController();
    const on=(name,fn)=>window.addEventListener(name,fn,{capture:true,signal:this.events.signal});
    const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};
    const over=e=>e.target===canvas.app.view||e.target===canvas.app.canvas;
    const pos=e=>{
      const p=canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY});
      return [p.x,p.y];
    };
    const snap=(p,e)=>e.shiftKey||!canvas.scene.grid.type?p.map(Math.round):
      canvas.walls._getWallEndpointCoordinates({x:p[0],y:p[1]},{snap:true});
    const remember=()=>this.remember();
    let pointer,panFrame,lastPan;
    const edgeX=()=>{
      const bar=document.getElementById("sidebar")?.getBoundingClientRect();
      return bar?.width&&bar.left>innerWidth/2&&bar.left<innerWidth ? bar.left : innerWidth;
    };
    const stopPan=()=>{
      if(panFrame!=null)cancelAnimationFrame(panFrame);
      pointer=null;panFrame=lastPan=null;
    };
    this.events.signal.addEventListener("abort",stopPan,{once:true});
    const tracing=()=>this.drag!=null||(this.dividing?this.first:this.mode==="draw"&&this.draft?.points.length);
    const pan=now=>{
      panFrame=null;
      if(!pointer||!active()||!tracing()||this.busy||canvas.scene!==this.scene)return stopPan();
      const {clientX:x,clientY:y}=pointer;
      if(document.elementFromPoint(x,y)!==canvas.app.view)return stopPan();
      const speed=(v,max)=>Math.min(1,Math.max(0,(v-max+54)/54))-Math.min(1,Math.max(0,(54-v)/54));
      const dx=speed(x,edgeX()),dy=speed(y,innerHeight);
      if(!dx&&!dy)return stopPan();
      const step=480*Math.min(50,now-(lastPan??now-16))/1000/scale();
      lastPan=now;
      const pivot=canvas.stage.pivot,ox=pivot.x,oy=pivot.y;
      canvas.pan({x:ox+dx*step,y:oy+dy*step});
      if(ox===pivot.x&&oy===pivot.y)return stopPan();
      this.cursor=this.dividing?pos(pointer):snap(pos(pointer),pointer);
      if(this.drag!=null)this.draft.points[this.drag]=this.cursor;
      drawEditor();
      panFrame=requestAnimationFrame(pan);
    };
    on("pointermove",e=>{
      if(!over(e)||!tracing()||this.busy||(e.clientX>54&&e.clientX<edgeX()-54&&e.clientY>54&&e.clientY<innerHeight-54))return stopPan();
      pointer={clientX:e.clientX,clientY:e.clientY,shiftKey:e.shiftKey};
      if(panFrame==null)panFrame=requestAnimationFrame(pan);
    });
    on("pointerout",e=>{if(over(e))stopPan();});
    on("keydown",e=>{
      if(e.target.closest?.("input,textarea,select")||this.busy)return;
      if(e.key==="Escape"){stop(e);this.reset();}
      else if(this.draft&&e.ctrlKey&&e.key.toLowerCase()==="z"){stop(e);this.action("undo");}
    });
    if(this.mode==="detect")return;
    on("contextmenu",e=>{if(over(e))stop(e);});
    on("pointerdown",e=>{
      if(!over(e)||this.busy||![0,2].includes(e.button))return;
      stop(e);
      const p=pos(e);
      if(this.mode==="pick"){
        if(e.button===2)return this.reset();
        const poly=this.rooms.find(r=>inside(r,...p));
        if(!poly)return ui.notifications.warn("Щёлкните внутри замкнутой комнаты.");
        return this.reset("edit",this.build(poly));
      }
      if(this.dividing){
        if(e.button===2)return this.partition(false);
        const q=attachPoint(this.draft,p,16/scale());
        if(!q)return ui.notifications.warn("Щёлкните на границе зоны или на перегородке.");
        if(!this.first){
          this.first=q;this.cursor=q;
          this.$(".wz-note").textContent="Укажите второй конец на противоположной стене.";
          return drawEditor();
        }
        const dividers=[...(this.draft.dividers??[]),[this.first,q]];
        const before=sections(this.draft),after=sections({...this.draft,dividers});
        if(after.length<=before.length||!inside(this.draft.points,(this.first[0]+q[0])/2,(this.first[1]+q[1])/2))
          return ui.notifications.warn("Проведите линию через внутреннюю часть зоны.");
        remember();this.draft.dividers=dividers;
        return this.partition(false);
      }
      if(e.button===0)e.target.setPointerCapture?.(e.pointerId);
      const pts=this.draft.points,tolerance=9/scale(),i=pts.findIndex(q=>dist(p,q)<tolerance);
      if(e.button===2){
        if(i>=0){remember();pts.splice(i,1);}
      }else if(i===0&&this.mode==="draw"&&pts.length>=3){
        this.mode="edit";this.cursor=null;this.$(".wz-note").textContent="Контур замкнут. Проверьте его и сохраните.";
      }else if(i>=0){remember();this.drag=i;}
      else if(this.mode==="draw"){remember();pts.push(snap(p,e));}
      else{
        const edge=pts.findIndex((a,k)=>edgeDistance(p,a,pts[(k+1)%pts.length])<=tolerance);
        if(edge>=0){remember();pts.splice(edge+1,0,snap(p,e));this.drag=edge+1;}
      }
      drawEditor();
    });
    on("pointermove",e=>{
      if(this.mode==="pick"){
        const p=over(e)?pos(e):null;
        const room=p&&this.rooms.find(r=>inside(r,...p));
        if(this.hoverRoom!==room){this.hoverRoom=room;drawEditor();}
        return;
      }
      if(!over(e)||!this.draft||this.busy)return;
      if(this.dividing){this.cursor=pos(e);drawEditor();return;}
      if(this.drag!=null||this.mode==="draw"){
        stop(e);this.cursor=snap(pos(e),e);
        if(this.drag!=null)this.draft.points[this.drag]=this.cursor;
        drawEditor();
      }
    });
    on("pointerup",e=>{if(over(e)&&e.button===0)stop(e);this.drag=null;});
    for(const type of ["pointercancel","blur"])on(type,e=>{
      if(type==="blur"&&e.target!==window)return;
      stopPan();this.drag=null;
    });
  }
  async close(options){
    this.events?.abort();
    if(panel===this)panel=null;
    drawEditor();
    return super.close(options);
  }
}

Hooks.on("getSceneControlButtons",controls=>{
  const tools=controls.find(c=>c.name==="drawings")?.tools;
  if(!game.user?.isGM||!tools||tools.some(t=>t.name==="pf1ru-shelter"))return;
  tools.push({name:"pf1ru-shelter",title:"Погодные зоны",icon:"fas fa-house-chimney-crack",button:true,onClick:async()=>{
    if(!active()||!await leaveSources())return;
    if(panel?.rendered){if(panel._minimized)panel.maximize();panel.bringToTop();return;}
    panel=new ZoneManager();
    panel.render(true,{left:Math.max(8,Math.min(115,innerWidth-430)),top:65});
  }});
  tools.push({name:"pf1ru-atmosphere",title:"Локальные анимации",icon:"fas fa-wind",button:true,onClick:async()=>{
    if(panel?.mode)return ui.notifications.warn("Сохраните или отмените редактирование зоны.");
    if(panel?.rendered)await panel.close({animate:false});
    openSources();
  }});
});
Hooks.on("activateDrawingsLayer",drawEditor);
Hooks.on("deactivateDrawingsLayer",()=>{panel?.close();overlay=drop(overlay);});
Hooks.on("canvasPan",()=>{if(active())drawEditor();});
function syncView(){
  panel?.syncFloor();
  update();
}
Hooks.on("levelsUiChangeLevel",()=>{
  panel?.syncFloor(false,true);
  update();
});
for(const event of ["canvasReady","controlToken","levelsPerspectiveChanged","closeLevelsUI","renderLevelsUI"])Hooks.on(event,syncView);
Hooks.on("updateScene",(scene,changes)=>{
  if(scene===canvas.scene&&changes?.flags?.levels)panel?.syncFloor(true);
  update();
});
Hooks.on("updateToken",(_doc,change)=>{if("elevation" in change)syncView();});
Hooks.on("canvasTearDown",()=>{
  panel?.close();
  mask=drop(mask);overlay=drop(overlay);
  if(frame!=null)cancelAnimationFrame(frame);
  frame=null;
});

