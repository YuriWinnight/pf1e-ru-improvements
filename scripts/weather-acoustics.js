// Foundry 11.315 has no positional door audio. Use the same listeners as
// SoundsLayer and the 12-cell radius and low-pass cutoff of Foundry 13.
import {zones,viewerHeight,atHeight,inside,wallRange} from "./weather-geometry.js";
const MODULE = "pf1e-ru-improvements";

function listeners() {
  const tokens = canvas.tokens;
  if (!tokens) return [];
  let list = tokens.controlled ?? [];
  if (!list.length && !game.user.isGM) {
    list = (tokens.placeables ?? []).filter(t => t.actor?.isOwner && t.isVisible);
  }
  return list.filter(t=>t.center).map(t=>({x:t.center.x,y:t.center.y,elevation:t.document?.elevation}));
}

function contains(drawing, point) {
  // Mirror FXMaster 4.0.2's drawings-mask coordinates, including polygon
  // origins. Hidden mask drawings are intentional.
  const d = drawing.document;
  const { type, width, height, points } = d.shape;
  const cx = drawing.center?.x ?? d.x + width / 2;
  const cy = drawing.center?.y ?? d.y + height / 2;
  const x = point.x - cx, y = point.y - cy;
  if (type === "e") return (2*x/width)**2 + (2*y/height)**2 <= 1;
  if (type === "p" && points?.length >= 6) {
    const px = point.x - (drawing.bounds?.x ?? d.x);
    const py = point.y - (drawing.bounds?.y ?? d.y);
    let inside = false;
    for (let i=0, j=points.length-2; i<points.length; j=i, i+=2) {
      const ax=points[i], ay=points[i+1], bx=points[j], by=points[j+1];
      if ((ay > py) !== (by > py) && px < (bx-ax)*(py-ay)/(by-ay)+ax) inside = !inside;
    }
    return inside;
  }
  return Math.abs(x) <= width/2 && Math.abs(y) <= height/2;
}

export function shelterAt(point, masks, invert) {
  const covered = masks.some(d => contains(d, point));
  return invert ? !covered : covered;
}

// Cache wall documents, not listener positions. An open interior door is
// traversable but only an opening on the exterior admits outdoor ambience.
let wallCache;
function acousticWalls(scene) {
  if(wallCache&&wallCache.scene===scene)return wallCache;
  const openings=[],barriers=[];
  for(const w of scene?.walls??[]){
    if(!w.c)continue;
    const [x,y,a,b]=w.c,dx=a-x,dy=b-y,len=Math.hypot(dx,dy);
    if(!len)continue;
    const range=wallRange(w);
    if(w.door>0&&w.ds===(CONST.WALL_DOOR_STATES?.OPEN??1)){
      openings.push({x:x+dx/2,y:y+dy/2,nx:-dy/len,ny:dx/len,len,range});
    }else if(w.sound!==0)barriers.push({x,y,dx,dy,range});
  }
  return wallCache={scene,openings,barriers};
}

function obstructed(p,door,z,barriers){
  const u=door.x-p.x,v=door.y-p.y;
  for(const w of barriers){
    const det=u*w.dy-v*w.dx;
    if(Math.abs(det)<1e-7)continue;
    const dx=w.x-p.x,dy=w.y-p.y,t=(dx*w.dy-dy*w.dx)/det;
    if(t<=0.0001||t>=0.9999)continue;
    const k=(dx*v-dy*u)/det;
    if(k>=0&&k<=1&&atHeight(w.range,z))return true;
  }
  return false;
}

function audibleDoors(p,indoors,sharedShelter,walls,size){
  const hits=[],z=p.elevation??viewerHeight();
  for(const door of walls.openings){
    const {x,y,nx,ny,len,range}=door;
    const dx=p.x-x,dy=p.y-y,dist=Math.hypot(dx,dy);
    if(dist>=size*8||!atHeight(range,z))continue;
    const side=dx*nx+dy*ny>=0?1:-1;
    // Allow a slightly inset hand-drawn roof. Test both sides at listener height.
    const sample=d=>({x:x+side*nx*d,y:y+side*ny*d,elevation:z});
    let other;
    for(const f of [0.05,0.2,0.45]){
      const inner=sample(f*size),outer=sample(-f*size);
      if(sharedShelter(p,inner)&&!sharedShelter(p,outer)){other=outer;break;}
    }
    if(!other||obstructed(p,door,z,walls.barriers))continue;
    const facing=Math.min(1,(Math.abs(dx*nx+dy*ny)+len/2)/Math.max(1,dist));
    const falloff=0.5+0.5*Math.cos(Math.PI*dist/(8*size));
    hits.push({door,side,neighbor:indoors(other)?other:null,amount:falloff*(0.35+0.65*facing)});
  }
  return hits;
}

function acousticScene() {
  const drawings = canvas.drawings?.placeables ?? [];
  const masks = drawings.filter(d => d.document?.flags?.fxmaster?.masking && d.document.shape);
  const invert = Boolean(canvas.scene?.flags?.fxmaster?.invert);
  const rooms = zones(canvas.scene).filter(z=>z.enabled!==false);
  const coveredBy = (room,p) => atHeight(room,p.elevation??viewerHeight()) && inside(room.points,p.x,p.y);
  const indoors = point => shelterAt(point, masks, invert) || rooms.some(r=>coveredBy(r,point));
  const points = listeners();
  const sharedShelter = (listener, source) => {
    if (rooms.some(r=>coveredBy(r,listener)&&coveredBy(r,{x:source.x,y:source.y,
      elevation:source.flags?.levels?.rangeBottom??source.elevation??listener.elevation}))) return true;
    return invert ? shelterAt(listener,masks,true)&&shelterAt(source,masks,true)
      : masks.some(d => contains(d, listener) && contains(d, source));
  };
  const covered=points.length>0&&points.every(indoors);
  const walls=acousticWalls(canvas.scene);
  const doors=covered?points.map(p=>audibleDoors(p,indoors,sharedShelter,walls,canvas.dimensions.size)):[];
  let weather=covered?0:1;
  for(const hits of doors)for(const h of hits)if(!h.neighbor)weather=Math.max(weather,h.amount);
  const transmission=(i,source)=>{
    const p=points[i];
    if(!covered||sharedShelter(p,source))return 1;
    let best=0;
    for(const {door,side,neighbor,amount} of doors[i]){
      if(amount<=best||(neighbor&&!sharedShelter(neighbor,source)))continue;
      const {x,y,nx,ny}=door;
      if(((source.x-x)*nx+(source.y-y)*ny)*side>0)continue;
      if(!obstructed(source,door,p.elevation??viewerHeight(),walls.barriers))best=amount;
    }
    return best;
  };
  return { points, transmission, covered, weather };
}

const routes = new WeakMap();

// An extra output stage leaves the Sound's original volume and Foundry fades
// untouched. Restore the exact V11 graph before AudioContainer disconnects it.
export function setAcoustics(sound, cutoff = 0, volume = 1) {
  const c = sound?.container;
  if (!c?.gainNode || !c.context?.createBiquadFilter) return;
  let route = routes.get(c);
  if (!route && !cutoff && volume === 1) return;
  const ctx = c.context;
  if (!route) {
    const out = c.gainNode;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = -3;
    const change = ctx.createGain();
    const unload = c._unloadMediaNode;
    const detach = () => {
      if (routes.get(c) !== route) return;
      out.disconnect(filter);
      filter.disconnect();
      change.disconnect();
      out.connect(ctx.destination);
      c._unloadMediaNode = unload;
      routes.delete(c);
    };
    out.disconnect(ctx.destination);
    out.connect(filter);
    filter.connect(change);
    change.connect(ctx.destination);
    route = { filter, change, detach };
    routes.set(c, route);
    c._unloadMediaNode = function (...args) {
      detach();
      return unload.apply(this, args);
    };
    filter.frequency.value = cutoff || ctx.sampleRate / 2;
    change.gain.value = volume;
  }
  if (route.cutoff === cutoff && route.volume === volume) return;
  route.cutoff = cutoff;
  route.volume = volume;
  for (const [param, value] of [[route.filter.frequency, cutoff || ctx.sampleRate / 2], [route.change.gain, volume]]) {
    param.cancelScheduledValues(ctx.currentTime);
    param.setTargetAtTime(value, ctx.currentTime, 0.075);
  }
}

function outsideMix(sound,amount,base){
  const cutoff=amount>=1?0:850*Math.pow(22,amount);
  setAcoustics(sound,cutoff,base+(1-base)*amount);
}
export function weatherAcoustics(sound, amount = acousticScene().weather) {
  outsideMix(sound,amount,0.32);
}

function refreshAcoustics(weatherSounds) {
  const { points, transmission, covered, weather } = acousticScene();
  for (const sound of weatherSounds()) weatherAcoustics(sound, weather);
  // V11 shares one Sound between ambient sources using the same path.
  // Leave the clearest audible copy alone if it is in the room.
  const sources = new Map();
  for (const obj of canvas.sounds?.placeables ?? []) {
    const sound = obj.sound;
    if (!sound?.playing) continue;
    if (!sources.has(sound)) sources.set(sound, covered?0:1);
    if (!covered || !obj.isAudible || !obj.source?.active) continue;
    for (const [i,p] of points.entries()) {
      if (!obj.source.shape?.contains(p.x, p.y)) continue;
      sources.set(sound,Math.max(sources.get(sound),transmission(i,obj.document)));
    }
  }
  for (const [sound,amount] of sources)outsideMix(sound,amount,0.35);
}

export function doorMix(origin, points, size, blocked) {
  let best = { gain:0, cutoff:0 };
  for (const p of points) {
    const x = Math.hypot(p.x-origin.x,p.y-origin.y) / (12*size);
    if (x >= 1) continue;
    const wall = x > 0 && blocked(p, origin);
    const gain = (1 + Math.cos(x * Math.PI)) / 2 * (wall ? 0.55 : 1);
    const cutoff = wall ? 600 : x > 0.25 ? Math.round(12000 * (1-x)**1.5 + 1100) : 0;
    if (gain > best.gain) best = { gain, cutoff };
  }
  return best;
}

function wallBetween(from, to) {
  const backend = CONFIG.Canvas.polygonBackends.sound;
  const hit = backend.testCollision({x:from.x,y:from.y}, {x:to.x,y:to.y}, { type:"sound", mode:"closest" });
  // A just-closed door is at the endpoint, not between source and listener.
  return Boolean(hit && hit._distance < 0.99999);
}

function playDoor(wrapped, interaction) {
  if (!this.isDoor || !canvas.ready || !CONST.WALL_DOOR_INTERACTIONS.includes(interaction)) return wrapped(interaction);
  const points = listeners();
  if (!points.length) return game.user.isGM ? wrapped(interaction) : undefined;
  let sounds = CONFIG.Wall.doorSounds[this.document.doorSound]?.[interaction];
  if (!sounds?.length && interaction === "test") sounds = CONFIG.sounds.lock;
  if (!sounds?.length) return;
  const src = Array.isArray(sounds) ? sounds[Math.floor(Math.random()*sounds.length)] : sounds;
  const { gain, cutoff } = doorMix(this.center, points, canvas.dimensions.size, wallBetween);
  if (!gain) return;
  const volume = gain * game.settings.get("core","globalInterfaceVolume");
  const sound = game.audio.create({src, singleton:false});
  const scene = canvas.scene;
  sound.load().then(() => {
    if (!sound.loaded || canvas.scene !== scene) return;
    setAcoustics(sound, cutoff);
    sound.play({ volume });
  }).catch(error => console.warn(MODULE, "Door sound", error));
}

function patch(cls, key, handler, type) {
  const proto = globalThis.CONFIG?.[cls]?.objectClass?.prototype;
  if (!proto?.[key]) return;
  if (globalThis.libWrapper?.register) {
    libWrapper.register(MODULE, "CONFIG." + cls + ".objectClass.prototype." + key, handler, type);
  } else {
    const original = proto[key];
    proto[key] = function (...args) { return handler.call(this, original.bind(this), ...args); };
  }
}

export function registerAcoustics(weatherSounds) {
  let frame = null;
  const refresh = () => {
    if (frame !== null || !canvas?.ready) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (canvas.ready) refreshAcoustics(weatherSounds);
    });
  };
  Hooks.once("setup", () => {
    patch("Wall", "_playDoorSound", playDoor, "MIXED");
    patch("AmbientSound", "sync", function (wrapped,...args) {
      const result = wrapped(...args);
      if (args[0]) refresh();
      return result;
    }, "WRAPPER");
  });
  for (const event of ["canvasReady","controlToken","updateToken","createToken","deleteToken",
    "createDrawing","updateDrawing","deleteDrawing","updateScene","levelsUiChangeLevel","levelsPerspectiveChanged","closeLevelsUI","renderLevelsUI"]) Hooks.on(event, refresh);
  for(const event of ["createWall","updateWall","deleteWall"])Hooks.on(event,()=>{
    wallCache=null;
    refresh();
  });
  Hooks.on("refreshToken", (token, flags) => {
    if (flags?.refreshPosition && (token.controlled || (!game.user.isGM && token.actor?.isOwner))) refresh();
  });
  Hooks.on("canvasTearDown", () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    wallCache=null;
    for (const sound of weatherSounds()) weatherAcoustics(sound, 1);
  });
}

