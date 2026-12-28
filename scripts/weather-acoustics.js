// Foundry 11.315 has no positional door audio. Use the same listeners as
// SoundsLayer and the 12-cell radius and low-pass cutoff of Foundry 13.
import {zones,viewerHeight,atHeight,inside} from "./weather-geometry.js";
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
      elevation:source.flags?.levels?.rangeBottom??listener.elevation}))) return true;
    return invert ? shelterAt(listener,masks,true)&&shelterAt(source,masks,true)
      : masks.some(d => contains(d, listener) && contains(d, source));
  };
  return { points, sharedShelter, covered: points.length > 0 && points.every(indoors) };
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

export function weatherAcoustics(sound, covered = acousticScene().covered) {
  setAcoustics(sound, covered ? 850 : 0, covered ? 0.32 : 1);
}

function refreshAcoustics(weatherSounds) {
  const { points, sharedShelter, covered } = acousticScene();
  for (const sound of weatherSounds()) weatherAcoustics(sound, covered);
  // V11 shares one Sound between ambient sources using the same path.
  // Leave the clearest audible copy alone if it is in the room.
  const sources = new Map();
  for (const obj of canvas.sounds?.placeables ?? []) {
    const sound = obj.sound;
    if (!sound?.playing) continue;
    if (!sources.has(sound)) sources.set(sound, false);
    if (!covered || !obj.isAudible || !obj.source?.active) continue;
    for (const p of points) {
      if (!obj.source.shape?.contains(p.x, p.y)) continue;
      if (sharedShelter(p, obj.document)) sources.set(sound, true);
    }
  }
  for (const [sound, inside] of sources) {
    const muted = covered && !inside;
    setAcoustics(sound, muted ? 850 : 0, muted ? 0.35 : 1);
  }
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
  Hooks.on("refreshToken", (token, flags) => {
    if (flags?.refreshPosition && (token.controlled || (!game.user.isGM && token.actor?.isOwner))) refresh();
  });
  Hooks.on("canvasTearDown", () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    for (const sound of weatherSounds()) weatherAcoustics(sound, false);
  });
}

