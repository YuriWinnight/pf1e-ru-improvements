import { names } from "./weather-rules.js";

export const MODULE = "pf1e-ru-improvements";
const SETTING = "worldWeather";
const PREFIX = "Эффект погоды: ";
const FOLDER = "Эффекты погодных условий";
const PACK = "perevod-pod-pyvo.Effects";

function effectName(item) {
  const name = item.name?.replace(/^Эффекты? (?:погоды|ветра):\s*/i, "");
  return item.type === "buff" && names.includes(name) ? name : null;
}

export function actorsFor(scope) {
  const tokens = scope === "selected" ? canvas.tokens?.controlled : canvas.scene?.tokens;
  const actors = scope === "players" ? game.actors.filter(a => a.hasPlayerOwner && a.type === "character")
    : Array.from(tokens ?? [], t => t.actor);
  // Different unlinked copies of an NPC have independent sheets.
  return [...new Map(actors.filter(a => a && ["character", "npc"].includes(a.type))
    .map(a => [a.uuid, a])).values()];
}

function weatherItems(actor) {
  return actor.items.filter(i => effectName(i) && (i.name !== effectName(i) || i.flags?.[MODULE]?.weather));
}

export function activeBuffs(actors) {
  return [...new Set(actors.flatMap(a => weatherItems(a).filter(i => i.system.active).map(effectName)))];
}

export function activeStorm(actors) {
  for (const actor of actors) {
    const active = weatherItems(actor).filter(item => item.system.active);
    const rain = active.find(i => effectName(i) === "Дождь, сильный" && i.flags?.[MODULE]?.storm);
    if (rain && active.some(i => effectName(i).endsWith("ветер"))) return rain.flags[MODULE].storm;
  }
  return null;
}

async function sourcesFor(required) {
  const sources = new Map();
  for (const item of game.items) {
    const key = effectName(item);
    if (item.folder?.name === FOLDER && key) sources.set(key, item);
  }
  const pack = game.packs.get(PACK);
  if (pack && required.some(name => !sources.has(name))) {
    const index = await pack.getIndex();
    for (const name of required) {
      if (sources.has(name)) continue;
      const row = index.find(item => item.name === PREFIX + name);
      if (!row) continue;
      const item = await pack.getDocument(row._id);
      if (effectName(item) === name) sources.set(name, item);
    }
  }
  const missing = required.filter(name => !sources.has(name));
  if (missing.length) throw Error("Нет эффектов в папке мира и библиотеке «Перевод под Пыво» — " + missing.join(", "));
  return sources;
}

export async function applyBuffs(actors, selected, remove = false, storm = null) {
  if (!game.user.isGM || !actors.length) throw Error("Нет подходящих персонажей.");
  const plans = actors.map(actor => {
    const items = weatherItems(actor);
    const missing = selected.filter(name => !items.some(i => effectName(i) === name));
    return { actor, items, missing };
  });
  // Resolve every missing template before changing any sheets.
  const sources = remove ? null : await sourcesFor([...new Set(plans.flatMap(p => p.missing))]);
  const failures = [];
  for (const { actor, items, missing } of plans) {
    try {
      if (remove) {
        const ids = items.filter(i => selected.includes(effectName(i))).map(i => i.id);
        if (ids.length) await actor.deleteEmbeddedDocuments("Item", ids);
        continue;
      }
      const additions = missing.map(name => {
        const data = sources.get(name).toObject();
        delete data._id;
        data.system.active = true;
        foundry.utils.setProperty(data, "flags." + MODULE + ".weather", true);
        if (storm && name === "Дождь, сильный") foundry.utils.setProperty(data, "flags." + MODULE + ".storm", storm);
        return data;
      });
      if (additions.length) await actor.createEmbeddedDocuments("Item", additions);
      const updates = [];
      const active = new Set();
      for (const item of items) {
        const name = effectName(item);
        const enable = selected.includes(name) && !active.has(name);
        if (enable) active.add(name);
        const update = { _id: item.id };
        if (Boolean(item.system.active) !== enable) update["system.active"] = enable;
        if (name === "Дождь, сильный") {
          const previous = item.flags?.[MODULE]?.storm;
          if (enable && storm && (!previous || previous.hail !== storm.hail)) update["flags." + MODULE + ".storm"] = storm;
          else if (previous && (!enable || !storm)) update["flags." + MODULE + ".-=storm"] = null;
        }
        if (Object.keys(update).length > 1) updates.push(update);
      }
      if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
    } catch (error) {
      console.error(MODULE, actor.uuid, error);
      failures.push(actor.name);
    }
  }
  if (failures.length) throw Error("Не удалось обновить листы — " + failures.join(", "));
}

// Keep an independent list of emitters on FXMaster's masked layer. A single
// world setting reaches every viewed scene, even for users joining later.
// Do not rewrite scene.flags.fxmaster.effects or stop unrelated scene effects.
export function particlesFor(selected, clouds) {
  const list = [];
  const strength = group => Math.max(-1, ...selected.map(name => group.indexOf(name)));
  const rain = strength(["Моросящий дождь","Дождь, лёгкий","Дождь","Дождь, сильный"]);
  const snow = strength(["Снежная крупа","Снег, лёгкий","Снег, средний","Снег, сильный","Вьюга"]);
  const fog = strength(["Туман, лёгкий","Туман, средний","Туман, плотный"]);
  const wind = strength(["Сильный ветер","Крепкий ветер","Штормовой ветер"]);
  if (rain >= 0) list.push(["raintop", [0.06,0.14,0.3,0.55][rain], 0.9]);
  if (snow >= 0) list.push([snow >= 3 ? "snowstorm" : "snow", [0.14,0.23,0.45,0.52,0.8][snow], 0.92]);
  if (fog >= 0) list.push(["fog", [0.03,0.065,0.11][fog], [0.36,0.58,0.78][fog]]);
  if (wind >= 0 && rain < 0 && snow < 0) list.push(["leaves", [0.1,0.18,0.28][wind], 0.72]);
  if (clouds && clouds !== "Безоблачно" && fog < 0) {
    list.push(["clouds", clouds === "Пасмурно" ? 0.03 : clouds === "Средние облака" ? 0.018 : 0.009, 0.55]);
  }
  return list;
}

export function fxAvailable() {
  return Boolean(game.modules.get("fxmaster")?.active && CONFIG.fxmaster?.particleEffects);
}
export function currentWeather() {
  return game.settings.get(MODULE, SETTING);
}
// The viewed scene can differ from the active scene (GM preview, split party).
export function sceneWeather(state, id = canvas?.scene?.id) {
  return state.scenes?.find(s => s.id === id) ?? state;
}
export async function applyHere(weather) {
  const id = canvas?.scene?.id;
  if (!id || !canvas.ready || !game.user.isGM) return;
  const state = currentWeather();
  const scenes = (state.scenes ?? []).filter(s => s.id !== id && (!game.scenes || game.scenes.has(s.id)));
  const {selected, clouds, storm, label, enabled} = weather;
  scenes.push({id, selected, clouds, storm, label, enabled});
  return setWeather({...state, scenes});
}
export function toggleAll(state) {
  const any = state.enabled || state.scenes?.some(s => s.enabled);
  const toggle = s => ({...s, enabled: !any && !!s.label && s.resume !== false, resume: any ? !!s.enabled : true});
  const result = {...toggle(state), scenes:(state.scenes ?? []).map(toggle)};
  if(!any && !result.enabled && !result.scenes.some(s => s.enabled)){
    result.enabled = !!state.label;
    result.scenes = result.scenes.map(s => ({...s, enabled:!!s.label}));
  }
  return result;
}
export async function setWeather(state) {
  if (!game.user.isGM || !fxAvailable()) return;
  await game.settings.set(MODULE, SETTING, state);
}

let running = [];
let owner = null;
let flashes = null;

// Lightning is an FXMaster filter, not a particle type. Keep it separate
// from other scene filters, so turning weather off preserves their order.
function stopFlashes() {
  if (!flashes) return;
  const { target, ticker, filter, tick, dispose } = flashes;
  flashes = null;
  ticker.remove(tick);
  if (!target.destroyed) target.filters = target.filters?.filter(f => f !== filter) ?? null;
  filter.stop({ skipFading: true });
  dispose();
}

// FXMaster animates brightness on the entire environment. Sample the same
// blue depth channel as WeatherOcclusionMaskFilter for each screen pixel.
// Reading the live texture also follows drawing edits, inversion, pan and zoom.
function maskLightning(lightning) {
  const mask = new PIXI.Filter(undefined, `
    precision highp float;
    varying vec2 vTextureCoord;
    uniform sampler2D uSampler;
    uniform sampler2D depthMap;
    uniform vec4 inputSize;
    uniform vec4 outputFrame;
    uniform vec2 screenSize;
    uniform float elevation;
    uniform float brightness;

    void main() {
      vec4 original = texture2D(uSampler, vTextureCoord);
      vec2 uv = (vTextureCoord * inputSize.xy + outputFrame.xy) / screenSize;
      float depth = texture2D(depthMap, uv).b;
      float covered = step(255.5 / 255.0 - depth, elevation);
      gl_FragColor = vec4(original.rgb * mix(brightness, 1.0, covered), original.a);
    }`, { depthMap: PIXI.Texture.EMPTY, screenSize: new Float32Array(2), elevation: 1, brightness: 1 });
  lightning.apply = (manager, input, output, clear) => {
    const u = mask.uniforms, screen = canvas.app.renderer.screen;
    const texture = canvas.masks?.depth?.renderTexture;
    u.screenSize[0] = screen.width;
    u.screenSize[1] = screen.height;
    u.depthMap = texture ?? PIXI.Texture.EMPTY;
    u.elevation = canvas.primary.mapElevationToDepth(canvas.fxmaster.elevation ?? Infinity);
    u.brightness = texture ? lightning.brightness : 1;
    manager.applyFilter(mask, input, output, clear);
  };
  return mask;
}

function startFlashes() {
  const Lightning = CONFIG.fxmaster?.filterEffects?.lightning;
  const target = canvas.environment;
  if (!Lightning || !target || !game.settings.get(MODULE, "weatherLightning")) return;
  if (target.filters?.some(f => f instanceof Lightning)) return;
  const ticker = canvas.app.ticker;
  const filter = new Lightning({frequency: 1800, spark_duration: 260, brightness: 1.24}, MODULE + "-storm");
  const mask = maskLightning(filter);
  const destroy = () => { mask.destroy(); filter.destroy(); };
  target.filters = [...(target.filters ?? []), filter];
  filter.play();
  let busy = false;
  const tick = () => {
    if (busy || !filter.enabled) return;
    busy = true;
    Promise.resolve(filter.step()).catch(error => {
      if (flashes?.filter === filter) {
        console.warn(MODULE, "Weather lightning", error);
        stopFlashes();
      }
    }).finally(() => {
      busy = false;
      if (flashes?.filter !== filter) destroy();
    });
  };
  flashes = { target, ticker, filter, tick, dispose: () => { if (!busy) destroy(); } };
  ticker.add(tick);
}
function stopWeather() {
  stopFlashes();
  for (const fx of running) {
    if (fx.destroyed) continue;
    fx.stop();
    fx.parent?.removeChild(fx);
    fx.destroy();
  }
  if (owner?.occlusionFilter && !owner.particleEffects?.size) owner.occlusionFilter.enabled = false;
  running = [];
  owner = null;
}

let lastView;
function displayWeather(settings, force = true) {
  const state = sceneWeather(settings);
  const view = JSON.stringify([canvas?.scene?.id, state.enabled, state.selected, state.clouds, state.storm]);
  if (!force && lastView === view) return;
  lastView = view;
  stopWeather();
  if (!state?.enabled || !canvas?.ready || !fxAvailable() || !canvas.fxmaster) return;
  if (!game.settings.get("fxmaster", "enable") || game.settings.get("fxmaster", "disableAll")) return;
  const layer = canvas.fxmaster;
  const { sceneWidth, sceneHeight, size } = canvas.dimensions;
  const factor = Math.min(1, 12000 * size * size / (sceneWidth * sceneHeight));
  try {
    for (const [type, density, alpha] of particlesFor(state.selected, state.clouds)) {
      const Effect = CONFIG.fxmaster.particleEffects[type];
      if (!Effect) continue;
      const fx = new Effect({ density: { value: density * factor }, alpha: { value: alpha } });
      running.push(fx);
      owner = layer;
      layer.addChild(fx);
      fx.play({ prewarm: true });
    }
    if (running.length && layer.occlusionFilter) layer.occlusionFilter.enabled = true;
    if (state.storm) startFlashes();
  } catch (error) {
    stopWeather();
    console.error(MODULE, error);
    ui.notifications.warn("Не удалось запустить анимацию погоды FXMaster.");
  }
}

export function registerWeather(refresh) {
  Hooks.once("init", () => game.settings.register(MODULE, "weatherLightning", {
    name: "Погода — вспышки молний",
    hint: "Показывать вспышки FXMaster во время грозы. Отключите при чувствительности к яркому свету.",
    type: Boolean, scope: "client", config: true,
    default: !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches,
    onChange: () => displayWeather(currentWeather())
  }));
  Hooks.once("init", () => game.settings.register(MODULE, SETTING, {
    type: Object, scope: "world", config: false,
    default: { enabled: false, selected: [], clouds: "", label: "" },
    onChange: state => { displayWeather(state,false); refresh(); }
  }));
  Hooks.on("canvasTearDown", stopWeather);
  Hooks.on("canvasReady", () => { displayWeather(currentWeather()); refresh(); });
  Hooks.on("controlToken", refresh);
  // FXMaster also resets its mask after a soft change of the scene's own
  // particle list. Keep the same roof/drawing exclusions while weather is on.
  Hooks.once("setup", () => {
    const proto = CONFIG.Canvas.layers.fxmaster?.layerClass?.prototype;
    if (!proto?.drawParticleEffects) return;
    async function preserveMask(wrapped, ...args) {
      const result = await wrapped(...args);
      if (this === owner && this.occlusionFilter) this.occlusionFilter.enabled = true;
      return result;
    }
    if (globalThis.libWrapper?.register) {
      libWrapper.register(MODULE, "CONFIG.Canvas.layers.fxmaster.layerClass.prototype.drawParticleEffects", preserveMask, "WRAPPER");
    } else {
      const original = proto.drawParticleEffects;
      proto.drawParticleEffects = function (...args) { return preserveMask.call(this, original.bind(this), ...args); };
    }
  });
}

