import { registerAudio, showAudio, audioAction } from "./weather-audio.js";
import { climates, seasons, heights, forecast, groups, suggested, rollStorm } from "./weather-rules.js";
import { MODULE, actorsFor, activeBuffs, activeStorm, applyBuffs, fxAvailable, registerWeather, currentWeather, sceneWeather, applyHere, toggleAll, setWeather, particlesFor } from "./weather-effects.js";

const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const icon = name => `<i class="fas fa-${name}" aria-hidden="true"></i>`;
const clock = hour => String(hour).padStart(2, "0") + ":00";
const positive = n => (n > 0 ? "+" : "") + n + " °C";
const calendar = () => game.modules.get("foundryvtt-simple-calendar")?.active && globalThis.SimpleCalendar?.api;
const cacheKey = () => [MODULE, "forecast", game.world.id, game.user.id].join(".");
function readLocal(key) {
  try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; }
}

function picture(sky) {
  const name = sky?.phenomenon ?? "";
  if (name === "Гроза") return "lightning/bolt-cloud-sky-white";
  if (/дождь/i.test(name)) return "air/weather-clouds-rain";
  if (/снег/i.test(name)) return "air/weather-clouds-snow";
  if (/туман/i.test(name)) return "air/fog-gas-smoke-blue-gray";
  if (!sky || sky.clouds === "Безоблачно") return "air/weather-sunlight-sky";
  return sky.clouds === "Лёгкие облака" ? "air/weather-clouds-sunlight" : "air/weather-clouds";
}

function summary(data, panel = false) {
  const { settings: s, temperature: t, sky, log } = data;
  const title = [climates[s.climate].name + " климат", seasons[s.season], heights[s.altitude]].join(" · ");
  const lines = [];
  if (t) {
    lines.push(["sun", "Днём " + positive(t.day), "Ночью " + positive(t.night)]);
    lines.push(["temperature-half", "На " + t.days + " дн.", "Отклонение " + positive(t.delta)]);
  }
  if (sky) {
    lines.push([sky.phenomenon === "Гроза" ? "bolt" : /снег/i.test(sky.phenomenon) ? "snowflake" : /туман/i.test(sky.phenomenon) ? "smog" : sky.hours ? "cloud-rain" : "cloud-sun",
      sky.hail == null ? sky.phenomenon : sky.hail ? "Гроза с градом" : "Гроза без града", sky.hours ? `С ${clock(sky.start)} на ${sky.hours} ч.` : `Шанс осадков ${sky.chance}%`]);
    lines.push(["wind", sky.wind, sky.speed]);
  }
  const heading = sky?.clouds ?? "Температура";
  return `<div class="pw-report"><div class="pw-title"><img width="42" height="42" src="icons/magic/${picture(sky)}.webp" alt="">
    <div><strong>${escape(heading)}</strong><small>${escape(title)}</small></div></div>
    <div class="pw-values">${lines.map(([symbol, label, sub]) => `<div>${icon(symbol)} <b>${escape(label)}</b> <small>${escape(sub)}</small></div>`).join("")}</div></div>
    ${panel ? `<details><summary>Посмотреть броски</summary>${log.map(escape).join("<br>")}</details>` : ""}`;
}

async function showRules() {
  const book = await game.packs.get("perevod-pod-pyvo.journals")?.getDocument("ESqN7l3Av5IvTLRT");
  if (!book) throw Error("Подключите библиотеку журналов «Перевод под Пыво».");
  book.sheet.render(true, { pageId: "J2GJ241HpBBSNolM", mode: CONST.JOURNAL_ENTRY_PAGE_MODES?.SINGLE ?? 1 });
}

async function saveNote(root, report) {
  const sc = calendar();
  if (!sc?.addNote || !report) throw Error("Нужны прогноз и активный Simple Calendar.");
  const parts = ["year","month","day"].map(key => root.querySelector("[name=" + key + "]").valueAsNumber);
  const [year, month, day] = parts;
  if (!parts.every(Number.isInteger) || month < 1 || day < 1) throw Error("Проверьте игровую дату.");
  const date = { year, month: month-1, day: day-1, hour: 0, minute: 0, seconds: 0 };
  if (sc.dateToTimestamp && sc.timestampToDate) {
    const actual = sc.timestampToDate(sc.dateToTimestamp(date));
    if (["year","month","day"].some(k => actual?.[k] !== date[k])) throw Error("В игровом календаре нет такой даты.");
  }
  const gms = game.users.filter(user => user.isGM).map(user => user.id);
  const note = await sc.addNote("Погода", summary(report), date, { ...date, hour:23, minute:59, seconds:59 },
    true, sc.NoteRepeat?.Never, [], "active", null, gms);
  if (!note) throw Error("Не удалось записать погоду в календарь.");
  ui.notifications.info(`Погода записана в календарь на ${day}.${month}.${year}.`);
}

export class WeatherPanel extends Application {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "pf1ru-weather", title: "Погода", classes: ["pf1ru-weather"],
      template: "modules/" + MODULE + "/templates/weather.html",
      width: 660, height: Math.min(915, window.innerHeight - 28), resizable: true
    });
  }

  activateListeners(html) {
    super.activateListeners(html);
    this.root = (html[0] ?? html).querySelector(".pw-panel") ?? html[0] ?? html;
    const saved = readLocal(cacheKey());
    this.report = saved.report;
    this.$(".pw-groups").innerHTML = groups.map(([label, symbol, items]) =>
      `<section><b>${icon(symbol)} ${label}</b>${items.map(name =>
        `<label><input name="effect" type="checkbox" value="${name}">${name.replace(/^(Дождь|Снег|Туман), (.+)$/, (_,n,adj) => adj[0].toUpperCase()+adj.slice(1)).replace(/ ветер$/, "")}</label>`).join("")}</section>`
    ).join("");
    this.preferences = saved.preferences ?? {};
    this.chooseClimate(saved.climate ?? "temperate");
    this.$("[name=whisper]").checked = saved.whisper ?? true;
    const date = calendar()?.currentDateTime?.();
    this.hasCalendar = Boolean(date);
    if (date) {
      this.$("[name=day]").value = date.day + 1;
      this.$("[name=month]").value = date.month + 1;
      this.$("[name=year]").value = date.year;
    }
    this.drawReport();
    const current = sceneWeather(currentWeather());
    const storm = saved.selected ? saved.storm ?? this.report?.sky?.phenomenon === "Гроза" : current.storm;
    this.check(saved.selected ?? current.selected, storm, saved.hail ?? this.report?.sky?.hail);
    showAudio(this.root);
    this.root.addEventListener("input", event => {
      if (event.target.name === "volume") event.target.closest("label").querySelector("output").textContent = event.target.value + "%";
    });
    this.root.addEventListener("change", async event => {
      const field = event.target;
      if (["volume","track"].includes(field.name)) {
        try { await audioAction(field.name, this, field); }
        catch (error) { showAudio(this.root); ui.notifications.error(escape(error.message)); }
        return;
      }
      if (field.name === "storm" && field.checked) {
        field.disabled = true;
        try {
          const {wind,hail} = await rollStorm();
          this.check(["Дождь, сильный",wind], true, hail);
        } catch (error) {
          field.checked = false;
          ui.notifications.error(escape(error.message));
        } finally { field.disabled = false; }
      }
      if (field.name === "effect" && this.storm) {
        if (field.checked && field.value.endsWith("ветер")) {
          for (const other of this.root.querySelectorAll("[name=effect]")) {
            if (other !== field && other.value.endsWith("ветер")) other.checked = false;
          }
        }
        if (!this.selected.includes("Дождь, сильный") || !this.selected.some(v => v.endsWith("ветер")) ||
            (field.checked && field.value !== "Дождь, сильный" && /дождь/i.test(field.value))) this.$("[name=storm]").checked = false;
      }
      if (event.target.name === "conditions" && this.climate !== "cold" && event.target.checked) {
        for (const other of this.root.querySelectorAll("[name=conditions]")) if (other !== event.target) other.checked = false;
      }
      this.refresh();
      this.save();
    });
    this.root.addEventListener("click", async event => {
      const button = event.target.closest("button");
      if (!button || this.busy || !game.user.isGM) return;
      if (button.dataset.climate) {
        this.save();
        this.chooseClimate(button.dataset.climate);
        this.save();
        return;
      }
      this.busy = true;
      button.disabled = true;
      try { await this.action(button.dataset.do, button); }
      catch (error) {
        console.error(MODULE, error);
        ui.notifications.error(escape(error.message));
      } finally {
        this.busy = false;
        button.disabled = false;
        this.refresh();
        if (button.dataset.do === "stop") showAudio(this.root);
      }
    });
    this.refresh();
  }

  $(selector) { return this.root.querySelector(selector); }
  checked(name) {
    return Array.from(this.root.querySelectorAll("input[name=" + name + "]:checked"), field => field.value);
  }
  get selected() { return this.checked("effect"); }
  get targets() { return actorsFor(this.$("[name=targets]").value); }
  get storm() { return this.$("[name=storm]").checked; }
  get audioSky() { return this.storm ? { phenomenon: "Гроза" } : null; }
  check(selection, storm = false, hail) {
    this.$("[name=storm]").checked = Boolean(storm);
    this.hail = hail;
    for (const input of this.root.querySelectorAll("[name=effect]")) input.checked = selection.includes(input.value);
  }

  chooseClimate(id) {
    this.climate = Object.hasOwn(climates, id) ? id : "temperate";
    const old = readLocal("pf1-weather-" + this.climate + "-last");
    const s = this.preferences[this.climate] ?? { ...old, mode: old.generationMode, frozen: old.precipitation === "frozen" };
    for (const btn of this.root.querySelectorAll("[data-climate]")) btn.setAttribute("aria-pressed", String(btn.dataset.climate === this.climate));
    this.$("[name=season]").value = s.season ?? "spring";
    this.$("[name=altitude]").value = s.altitude ?? "low";
    this.$("[name=mode]").value = s.mode ?? "both";
    this.$("[name=frozen]").value = s.frozen ? "yes" : "no";
    for (const el of this.root.querySelectorAll("[data-cold]")) el.hidden = this.climate !== "cold";
    for (const el of this.root.querySelectorAll("[name=conditions]")) {
      el.checked = !el.closest("[hidden]") && Boolean(s.conditions?.includes(el.value));
    }
    this.refresh();
  }

  get settings() {
    return { climate: this.climate, mode: this.$("[name=mode]").value, season: this.$("[name=season]").value,
      altitude: this.$("[name=altitude]").value, frozen: this.$("[name=frozen]").value === "yes",
      conditions: this.checked("conditions") };
  }

  save() {
    this.preferences[this.climate] = this.settings;
    try {
      localStorage.setItem(cacheKey(), JSON.stringify({ preferences: this.preferences, climate: this.climate,
        report: this.report, selected: this.selected, storm: this.storm, hail: this.hail, whisper: this.$("[name=whisper]").checked }));
    } catch { /* The forecast can still be used with browser storage disabled. */ }
  }

  drawReport() {
    this.$(".pw-result").innerHTML = this.report ? summary(this.report, true) :
      `<div class="pw-empty"><img src="icons/magic/air/weather-clouds-sunlight.webp" alt="">Выберите климат и сезон или отметьте погодные эффекты вручную.</div>`;
    this.$(".pw-date").hidden = !(this.report && this.hasCalendar);
    this.$("[data-do=calendar]").disabled = false;
  }

  refresh() {
    if (!this.root) return;
    this.$(".pw-storm details").hidden = !this.storm;
    this.$("[data-hail]").textContent = this.hail == null ? "Вероятность града — 40%." :
      this.hail ? "Град за час до грозы и во время неё." : "Гроза без града.";
    const num = this.checked("conditions").length;
    this.$("[data-count]").textContent = num ? "· " + num : "";
    this.$("[name=frozen]").disabled = this.settings.mode === "temperature";
    const count = this.targets.length;
    this.$("[data-do=apply] span").textContent = (this.selected.length ? "Применить" : "Отключить эффекты") + " (" + count + ")";
    this.$("[data-do=apply]").disabled = !count || this.busy;
    this.$("[data-do=delete]").disabled = !count || !this.selected.length || this.busy;
    this.$("[data-do=reset]").disabled = !this.report?.sky;
    this.$("[data-do=read]").disabled = !count;
    const state = currentWeather();
    const available = fxAvailable();
    this.$("[data-state]").textContent = !available ? "Требуется FXMaster" : state.label
      ? (state.enabled ? "Сейчас · " : "На паузе · ") + state.label : "Пока не включены";
    const toggle = this.$("[data-do=toggle]");
    const here = sceneWeather(state);
    const any = state.enabled || state.scenes?.some(s => s.enabled);
    const local = this.$("[data-do=scene-toggle]");
    this.$("[data-scene-state]").textContent = canvas?.scene?.name
      ? [canvas.scene.name,here.label && (here.enabled ? here.label : "На паузе")].filter(Boolean).join(" · ")
      : "Сцена не открыта";
    this.$("[data-scene-state]").title = here.label ? (here.enabled ? "Сейчас · " : "На паузе · ") + here.label : "";
    this.$("[data-do=scene-apply]").disabled = !available || !canvas?.ready || !canvas.scene?.id || this.busy ||
      !particlesFor(this.selected,this.storm ? "Пасмурно" : this.report?.sky?.clouds).length;
    local.innerHTML = here.enabled ? icon("pause") + " Выключить" : icon("play") + " Включить";
    local.disabled = !available || !canvas?.ready || !canvas.scene?.id || !here.label || this.busy;
    toggle.innerHTML = any ? icon("pause") + " Выключить" : icon("play") + " Включить";
    toggle.disabled = !available || !(state.label || state.scenes?.some(s => s.label)) || this.busy;
    this.$("[data-do=broadcast]").disabled = !available || this.busy;
    if(state.scenes?.length)this.$("[data-state]").textContent="Отдельных настроек сцен · "+state.scenes.length;
  }

  async action(key, button) {
    switch (key) {
      case "rules": return showRules();
      case "stop":
      case "channel":
      case "sound": return audioAction(key, this, button);
      case "generate": {
        this.report = await forecast(this.settings);
        if (this.report.sky) this.check(suggested(this.report.sky), this.report.sky.phenomenon === "Гроза", this.report.sky.hail);
        this.drawReport();
        this.save();
        if (this.$("[name=whisper]").checked) await ChatMessage.create({
          whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id), content: summary(this.report, true)
        });
        break;
      }
      case "calendar": return saveNote(this.root, this.report);
      case "clear": this.check([]); this.save(); break;
      case "read": {
        const targets = this.targets;
        const storm = activeStorm(targets);
        this.check(activeBuffs(targets), Boolean(storm), storm?.hail);
        this.save();
        break;
      }
      case "reset": this.check(suggested(this.report.sky), this.report.sky.phenomenon === "Гроза", this.report.sky.hail); this.save(); break;
      case "apply":
      case "delete": {
        const actors = this.targets;
        const selected = this.selected;
        const remove = key === "delete";
        if (remove && !await Dialog.confirm({title:"Удаление погодных эффектов",
          content:`<p>Удалить из листов (${actors.length}) отмеченные эффекты?</p><p>${selected.map(escape).join(", ")}</p>`, defaultYes:false})) return;
        await applyBuffs(actors, selected, remove, this.storm ? { hail: this.hail ?? null } : null);
        ui.notifications.info("Погода обновлена. Листов — " + actors.length);
        break;
      }
      case "scene-apply": case "broadcast": {
        const selected = this.selected;
        const clouds = this.storm ? "Пасмурно" : this.report?.sky?.clouds ?? "";
        const label = [this.storm ? "Гроза" : "", ...selected, clouds].filter(Boolean).join(" · ");
        const enabled = particlesFor(selected, clouds).length > 0;
        const weather = { enabled, selected, clouds, storm: this.storm, label: enabled ? label : "" };
        if(key==="scene-apply")return applyHere(weather);
        await setWeather({...weather,scenes:[],resume:true});
        return audioAction("follow", this);
      }
      case "scene-toggle": {
        const here=sceneWeather(currentWeather());
        return applyHere({...here,enabled:!here.enabled});
      }
      case "toggle": return setWeather(toggleAll(currentWeather()));
    }
  }
}

let panel;
registerWeather(() => panel?.refresh());
registerAudio(() => { if (panel?.root) showAudio(panel.root); });
Hooks.on("getSceneControlButtons", controls => {
  if (game.system.id !== "pf1" || !game.user?.isGM) return;
  const notes = controls.find(c => c.name === "notes");
  if (!notes || notes.tools.some(t => t.name === "pf1ru-weather")) return;
  notes.tools.push({ name: "pf1ru-weather", title: "Погода", icon: "fas fa-cloud-sun-rain", button: true,
    onClick: () => {
      if (panel?.rendered) {
        if (panel._minimized) panel.maximize();
        panel.bringToTop();
      } else {
        panel = new WeatherPanel();
        panel.render(true);
      }
    }
  });
});
Hooks.on("closeWeatherPanel", app => { if (panel === app) panel = null; });

