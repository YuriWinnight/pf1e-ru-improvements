const MODULE = "pf1e-ru-improvements";
const HOVER = "image-hover";
const translations = {
  permissionOnHover: ["Необходимый уровень доступа к актёру.", "Минимальный уровень доступа к актёру, необходимый для просмотра изображения.",
    { 0: "Нет доступа", 1: "Ограниченный", 2: "Наблюдатель", 3: "Владелец" }],
  artType: ["Изображение при наведении", "Тип изображения, отображаемого при наведении курсора на токен.",
    { character: "Портрет персонажа", token: "Изображение токена", wildcard: "Случайное изображение токена", linked: "Несвязанное изображение токена" }],
  showArtTimer: ["Длительность показа изображения всем пользователям.", "Время (в миллисекундах), в течение которого изображение отображается у всех пользователей, находящихся на той же сцене, при нажатии горячей клавиши «Показать всем»."],
  userEnableModule: ["Включить/Выключить отображение изображений при наведении.", "Снимите галочку, чтобы отключить отображение изображений при наведении (индивидуально для каждого пользователя)."],
  userHoverDelay: ["Задержка при наведении", "Сколько миллисекунд нужно держать курсор над токеном, чтобы появилось изображение."],
  userImagePosition: ["Расположение изображения.", "Выберите расположение изображения на экране (индивидуально для каждого пользователя).",
    { "Bottom left": "Снизу слева", "Bottom right": "Снизу справа", "Top left": "Сверху слева", "Top right": "Сверху справа", Centre: "По центру" }],
  userImageSize: ["Размер изображения относительно ширины экрана.", "Изменяет размер изображения (индивидуально для каждого пользователя). Чем меньше значение, тем больше изображение. Ширина изображения составляет 1/N от ширины экрана, где N — указанное значение."]
};

Hooks.once("init", () => {
  if (!game.modules.get(HOVER)?.active) return;
  const previous = Number(localStorage.getItem(MODULE + ".landscapeHoverScale"));
  const target = HOVER + ".landscapeHoverScale";
  if (localStorage.getItem(target) === null && previous >= 100 && previous <= 250) localStorage.setItem(target, JSON.stringify(previous));
  game.settings.register(HOVER, "landscapeHoverScale", {
    name: "Масштаб горизонтальных изображений", hint: "100% соответствует обычному размеру Image Hover.",
    type: Number, scope: "client", config: true, range: { min: 100, max: 250, step: 10 },
    default: 150
  });
});
Hooks.once("setup", () => {
  if (!game.modules.get(HOVER)?.active || game.i18n.lang !== "ru") return;
  for (const [key, [name, hint, choices]] of Object.entries(translations)) {
    const setting = game.settings.settings.get(HOVER + "." + key);
    if (!setting) continue;
    Object.assign(setting, { name, hint });
    if (choices) setting.choices = { ...setting.choices, ...choices };
  }
});

const patched = new WeakSet();
const originalShowAll=new WeakMap();
let currentDisplay;
function installPreview(hud) {
  if(typeof hud.getData!=="function"||typeof hud.showToAll!=="function")return;
  currentDisplay?.dispose();
  // Image Hover's native HUD renders in scene coordinates before dimensions
  // are available. Keep its permission, keybinding and artwork selection logic,
  // but never put the media in the zoomable scene.
  const events=new AbortController(), options={signal:events.signal};
  let media,token,broadcast=false,showingAll=false,pointer;
  const valid=object=>object?.actor&&!object.destroyed&&canvas.hud?.imageHover===hud&&
    (!object.scene||object.scene===canvas.scene)&&canvas.ready!==false;
  function hovering(object){
    if(!valid(object)||canvas.tokens?.hover!==object||object.visible===false||document.hidden)return false;
    if(!pointer)return true;
    const {x,y}=pointer,board=canvas.app?.view;
    if(board&&document.elementFromPoint(x,y)!==board)return false;
    if(board&&object.hitArea?.contains&&object.worldTransform?.applyInverse){
      const rect=board.getBoundingClientRect();
      if(!rect.width||!rect.height)return false;
      const pos=object.worldTransform.applyInverse({x:(x-rect.left)*canvas.app.screen.width/rect.width,y:(y-rect.top)*canvas.app.screen.height/rect.height});
      if(!object.hitArea.contains(pos.x,pos.y))return false;
    }
    return true;
  }
  function clear(){
    if(media){
      media.onload=media.onloadedmetadata=media.onerror=null;
      media.remove();
      if(media.tagName==="VIDEO"){media.pause();media.removeAttribute("src");media.load();}
    }
    token=media=hud.object=null;
    broadcast=false;
  }
  function position(){
    if(!media)return;
    if(!valid(token)||(!broadcast&&!hovering(token)))return clear();
    const w=media.naturalWidth||media.videoWidth,h=media.naturalHeight||media.videoHeight;
    if(!(w&&h))return;
    const sidebar=document.getElementById("sidebar");
    const available=Math.max(1,innerWidth-(sidebar&&!sidebar.classList.contains("collapsed")?sidebar.offsetWidth:0));
    const scale=w>h?Number(game.settings.get(HOVER,"landscapeHoverScale"))/100||1:1;
    const width=Math.min(available,innerHeight*w/h,innerWidth*scale/(Number(game.settings.get(HOVER,"userImageSize"))||7));
    const height=width*h/w,anchor=game.settings.get(HOVER,"userImagePosition")||"Bottom left";
    const left=anchor==="Centre"?(available-width)/2:anchor.includes("right")?available-width:0;
    const top=anchor==="Centre"?(innerHeight-height)/2:anchor.includes("Bottom")?innerHeight-height:0;
    Object.assign(media.style,{width:width+"px",height:height+"px",left:left+"px",top:top+"px",visibility:"visible"});
  }
  if(!originalShowAll.has(hud))originalShowAll.set(hud,hud.showToAll);
  const showAll=originalShowAll.get(hud);
  hud.showToAll=function(object){
    if(!valid(object))return;
    showingAll=true;
    try{return showAll.call(this,object);}finally{showingAll=false;}
  };
  hud.clear=clear;
  hud.setPosition=hud.updatePosition=position;
  hud.bind=object=>{
    if(!valid(object)||(!showingAll&&(broadcast||!hovering(object))))return;
    clear();
    token=hud.object=object;
    broadcast=showingAll;
    const {url,isVideo}=hud.getData();
    if(!url)return clear();
    const el=media=document.createElement(isVideo?"video":"img");
    el.id="pf1ru-image-hover";
    el.style.cssText="position:fixed;pointer-events:none;visibility:hidden;z-index:70;border:0;object-fit:contain;max-width:100vw;max-height:100vh";
    el.setAttribute("aria-hidden","true");
    if(isVideo){el.autoplay=el.loop=el.muted=el.playsInline=true;}
    el.onload=el.onloadedmetadata=()=>{if(media===el)position();};
    el.onerror=()=>{if(media===el)clear();};
    document.body.append(el);
    el.src=url;
  };
  const leave=()=>{if(!broadcast)clear();};
  window.addEventListener("pointermove",e=>{
    pointer={x:e.clientX,y:e.clientY};
    if(token&&!broadcast&&(e.buttons||!hovering(token)))clear();
  },{...options,capture:true});
  window.addEventListener("blur",leave,options);
  document.addEventListener("visibilitychange",leave,options);
  document.documentElement.addEventListener("pointerleave",leave,options);
  window.addEventListener("resize",position,options);
  currentDisplay={hud,position,dispose(){clear();events.abort();}};
}
Hooks.on("canvasTearDown",()=>{currentDisplay?.dispose();currentDisplay=null;});
Hooks.on("collapseSidebar",()=>currentDisplay?.position());
function patchHud() {
  const hud = globalThis.canvas?.hud?.imageHover;
  if (!game.modules.get(HOVER)?.active || typeof hud?.changePosition !== "function") return;
  if(currentDisplay?.hud!==hud)installPreview(hud);
  if(patched.has(hud))return;
  patched.add(hud);
  const position = hud.changePosition;
  hud.changePosition = function(width, height) {
    const base = position.call(this, width, height);
    if (!(width > height && height > 0)) return base;
    const percent = game.settings.get(HOVER, "landscapeHoverScale");
    const scale = canvas.scene._viewPosition.scale;
    const sidebar = document.getElementById("sidebar");
    const available = window.innerWidth - (sidebar?.classList.contains("collapsed") ? 0 : sidebar?.offsetWidth || 0);
    const [x, y, oldWidth] = base;
    const newWidth = Math.max(oldWidth, Math.min(oldWidth * percent / 100, available / scale, window.innerHeight * width / height / scale));
    const extra = newWidth - oldWidth;
    const anchor = game.settings.get(HOVER, "userImagePosition");
    const dx = anchor === "Centre" ? 0.5 : Number(anchor.includes("right"));
    const dy = anchor === "Centre" ? 0.5 : Number(anchor.includes("Bottom"));
    return [x - dx * extra, y - dy * extra * height / width, newWidth];
  };
}
Hooks.on("renderHeadsUpDisplay", () => queueMicrotask(patchHud));
Hooks.on("canvasReady", patchHud);
