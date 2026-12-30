import { registerAcoustics, weatherAcoustics } from "./weather-acoustics.js";
import { MODULE } from "./weather-effects.js";

// Prefer the module assets. Older installations can still use their external copy.
const SETTING = "weatherAmbience";
const tracks = {
  rain: "Дождь", thunderstorm: "Гроза", "cold-wind": "Холодный ветер", "colder-wind": "Завывание ветра",
  "tornado-wind": "Ураганный ветер", winter: "Зимний пейзаж", "mountain-day": "Горы",
  "plains-day": "Равнина", "forest-calm-day": "Лес днём", "forest-calm-night": "Лес ночью"
};

export function mixFor(selected, sky) {
  const has = name => selected.includes(name);
  const storm = sky?.phenomenon === "Гроза" && has("Дождь, сильный");
  const wind = has("Штормовой ветер") ? "tornado-wind" : has("Крепкий ветер") ? "colder-wind"
    : has("Сильный ветер") ? "cold-wind" : "";
  const snow = selected.some(n => /снег|снежная|вьюга/i.test(n));
  const rain = selected.some(n => /дождь/i.test(n));
  const result = [];
  if (storm) result.push("thunderstorm");
  if (rain) result.push("rain");
  if (snow) result.push(has("Вьюга") || has("Снег, сильный") ? "colder-wind" : "cold-wind");
  if (wind) result.push(wind);
  if (snow) result.push("winter");
  return [...new Set(result)].slice(0, 3);
}
export function chooseTrack(selected, sky) {
  return mixFor(selected, sky)[0] ?? "";
}

const active = new Map();
const state = () => game.settings.get(MODULE, SETTING);
const volumes = [35, 22, 16];
export function mixer(settings) {
  if (settings.rows?.length === 3) return structuredClone(settings);
  // Read the single-track setting of 1.14.10 without changing a running mix.
  return { paused: !settings.enabled, rows: volumes.map((volume,i) => ({
    mode: i ? "auto" : settings.mode || "auto", track: i ? "" : settings.track || "",
    volume: i ? volume : settings.volume ?? volume, enabled: !i || settings.mode === "auto"
  })) };
}

function play(settings) {
  const { rows, paused } = mixer(settings);
  const levels = new Map();
  for (const { track, volume, enabled } of rows) {
    if (paused || !enabled || !Object.hasOwn(tracks, track)) continue;
    const gain = Math.min(1, Math.max(0, volume / 100)) * game.settings.get("core", "globalAmbientVolume");
    // Never double the same recording when manual and automatic choices overlap.
    levels.set(track, Math.max(gain, levels.get(track) ?? 0));
  }
  for (const [track, entry] of active) {
    if (levels.has(track)) continue;
    active.delete(track);
    if (entry.sound?.playing) entry.sound.stop();
  }
  for (const [track, volume] of levels) {
    const current = active.get(track);
    if (current) {
      if (current.volume !== volume && current.sound?.playing) current.sound.volume = volume;
      current.volume = volume;
    } else startTrack(track, volume);
  }
}

async function startTrack(track, volume) {
  const file = track + ".ogg";
  const bundled = "modules/" + MODULE + "/assets/audio/weather/" + file;
  const entry = { sound: null, volume };
  active.set(track, entry);
  const errors = [];
  for (const src of [bundled, MODULE + "/weather/" + file]) {
    try {
      const sound = entry.sound = game.audio.create({ src, singleton: false });
      await sound.load();
      if (active.get(track) !== entry) return;
      if (!sound.loaded || sound.failed) throw Error(src);
      weatherAcoustics(sound);
      await sound.play({ loop: true, volume: entry.volume, fade: 500 });
      return;
    } catch (error) {
      if (active.get(track) !== entry) return;
      if (entry.sound?.playing) entry.sound.stop();
      entry.sound = null;
      errors.push(error);
    }
  }
  // Keep the failed slot until explicitly stopped or replaced. Slider changes
  // and weather refreshes must not start another stream of failing requests.
  console.warn(MODULE, "Weather audio", file, errors);
  if (game.user.isGM) ui.notifications.warn("Не удалось воспроизвести «" + tracks[track] +
    "» (" + file + "). Проверьте установку модуля и включите дорожку заново.");
}

export function registerAudio(refresh) {
  registerAcoustics(() => Array.from(active.values(), entry => entry.sound).filter(Boolean));
  Hooks.once("init", () => game.settings.register(MODULE, SETTING, {
    type: Object, scope: "world", config: false,
    default: { enabled: false, mode: "auto", track: "", volume: 35 },
    onChange: settings => { play(settings); refresh(); }
  }));
  Hooks.once("ready", () => play(state()));
  Hooks.on("globalAmbientVolumeChanged", () => play(state()));
}

export function showAudio(root) {
  const { rows, paused } = mixer(state());
  const container = root.querySelector(".pw-mix");
  if (!container.childElementCount) {
    for (let i=0; i<3; i++) {
      const row = document.createElement("div");
      row.className = "pw-audio";
      row.dataset.channel = i;
      row.innerHTML = '<select name="track"><option value="auto">По погоде</option></select>' +
        '<label><i class="fas fa-volume-low"></i><input type="range" min="0" max="100" step="1" name="volume"><output></output></label>' +
        '<button type="button" data-do="channel"></button>';
      const select = row.querySelector("select");
      select.setAttribute("aria-label", "Дорожка " + (i+1));
      row.querySelector("input").setAttribute("aria-label", "Громкость дорожки " + (i+1));
      for (const [key,label] of Object.entries(tracks)) select.add(new Option(label, key));
      container.append(row);
    }
  }
  rows.forEach(({mode, track, enabled, volume}, i) => {
    const row = container.children[i];
    const select = row.querySelector("select");
    select.options[0].text = "Авто · " + (tracks[track] && mode === "auto" ? tracks[track] : "по погоде");
    select.value = mode;
    row.querySelector("input").value = volume;
    row.querySelector("output").textContent = volume + "%";
    const button = row.querySelector("button");
    const on = !paused && enabled;
    button.title = (on ? "Выключить" : "Включить") + " дорожку " + (i+1);
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-pressed", String(on));
    button.innerHTML = on ? '<i class="fas fa-stop"></i>' : '<i class="fas fa-play"></i>';
  });
  const count = new Set(rows.filter(r => r.enabled && r.track).map(r => r.track)).size;
  root.querySelector("[data-sound]").textContent = paused ? "Выключен" : count ? "Активных дорожек · " + count : "Тихо";
  const stop = root.querySelector("[data-do=stop]");
  stop.innerHTML = paused ? '<i class="fas fa-play"></i> Включить' : '<i class="fas fa-stop"></i> Остановить всё';
}

let saving = Promise.resolve();
export function audioAction(key, panel, field) {
  if (!game.user.isGM) return;
  const index = Number(field?.closest("[data-channel]")?.dataset.channel);
  const value = field?.value;
  const mix = mixFor(panel.selected, panel.audioSky);
  const update = async () => {
    const cfg = mixer(state());
    const row = cfg.rows[index];
    if (key === "volume") row.volume = Number(value);
    if (key === "track") {
      row.mode = value;
      row.track = value === "auto" ? mix[index] ?? "" : value;
    }
    if (key === "channel") {
      if (cfg.paused) cfg.rows.forEach(r => { r.enabled=false; });
      cfg.paused = false;
      row.enabled = !row.enabled;
      if (row.mode === "auto" && row.enabled) row.track = mix[index] ?? "";
    }
    if (key === "stop") {
      cfg.paused = !cfg.paused;
      if (!cfg.paused && !cfg.rows.some(r => r.enabled)) cfg.rows.forEach(r => { r.enabled = true; });
    }
    if (key === "sound") {
      cfg.paused = false;
      cfg.rows.forEach(r => { r.mode = "auto"; r.enabled=true; });
    }
    if (key === "sound" || key === "follow" || (key === "stop" && !cfg.paused && !cfg.rows.some(r => r.track))) {
      cfg.rows.forEach((r,i) => { if (r.mode === "auto") r.track = mix[i] ?? ""; });
    }
    await game.settings.set(MODULE, SETTING, cfg);
  };
  saving = saving.catch(() => {}).then(update);
  return saving;
}
