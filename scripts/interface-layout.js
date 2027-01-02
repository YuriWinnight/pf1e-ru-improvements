import { organizeSettings } from "./settings-sections.js";
const ID = "pf1e-ru-improvements";
const get = key => game.settings.get(ID, key);
const save = (key, value) => game.settings.set(ID, key, value);
const navSelector = ":is(.pf1alt,.pf1e-pg-alt-sheet).sheet.actor nav.sheet-navigation[data-group=primary]";
// Original two-tone bookplate marks, drawn on a common 32-unit grid.
// The mask inherits the sheet's ink color without replacing tab labels.
const marks = {
  details: '<rect x="3" y="5" width="26" height="22" rx="2"/><path fill="black" d="M4 6H28V11H4Z"/><path d="M4 16.5H28 M4 22H28 M12 11V27"/>',
  attributes: '<path d="M3 28H29"/><path fill="black" stroke="none" d="M4 24V16H10V24ZM13 24V10H19V24ZM22 24V4H28V24Z"/>',
  attacks: '<path fill="black" stroke="none" d="M3 2H9V5H7.5V9L12 8V11L9 12V24L6 31 3 24V12L0 11V8L4.5 9V5H3Z"/><path fill="black" stroke="none" fill-rule="evenodd" d="M22 4Q26 7 31 7V15Q31 24 22 30Q13 24 13 15V7Q18 7 22 4ZM22 7.5Q25 9.5 28 9.5V15Q28 22 22 26.5Z"/>',
  inventory: '<path stroke-width="2.8" d="M11 7V5Q11 2.5 14 2.5H18Q21 2.5 21 5V7"/><path fill="black" stroke="none" d="M3 13V11Q3 6 8 6H24Q29 6 29 11V13L18 16V14H14V16ZM3 15.5 8 17V24H10V17.5L14 18.5V21H18V18.5L22 17.5V24H24V17L29 15.5 28 25Q28 29 24 29H8Q4 29 4 25Z"/>',
  feats: '<path fill="black" stroke="none" fill-rule="evenodd" d="M16 1L20.4 8.3 28 6 25.5 13.8 31 18 23 20.5 23 29 16 24.5 9 29 9 20.5 1 18 6.5 13.8 4 6 11.6 8.3ZM16 9 9 16 16 23 23 16Z"/><path fill="black" stroke="none" d="M16 12 20 16 16 20 12 16Z"/>',
  skills: '<path stroke-width="4" d="M17 5A12 12 0 1 0 27 15"/><path stroke-width="3.3" d="M14 11A6 6 0 1 0 21 18M15 17 26 6"/><path fill="black" stroke="none" d="M20 7 26.5 0.5 27 5 31.5 5.5 25 12 20 12Z"/><circle cx="15" cy="17" r="2" fill="black" stroke="none"/>',
  buffs: '<path stroke-width="2.6" d="M9 4H21 M12 5V12A9 9 0 1 0 18 12V5"/><path fill="black" stroke="none" d="M8.8 20Q12 17 15 19T21.2 19A6.2 6.2 0 0 1 8.8 20ZM26 6 27.5 10 31 11.5 27.5 13 26 17 24.5 13 21 11.5 24.5 10Z"/><path d="M3 8H7M5 6V10"/>',
  spellbook: '<path fill="black" stroke="none" d="M16 0 18.4 6.6 25 9 18.4 11.4 16 18 13.6 11.4 7 9 13.6 6.6ZM4 12Q10 13 14.8 19V26Q10 21 4 21ZM28 12Q22 13 17.2 19V26Q22 21 28 21Z"/><path d="M1.5 16V24Q10 24 16 29Q22 24 30.5 24V16M6 3V6M4.5 4.5H7.5M26 3V6M24.5 4.5H27.5"/>',
  biography: '<path fill="black" stroke="none" d="M16 3C25 3 23 13 20 16Q16 20 12 16C9 13 7 3 16 3ZM10 18L16 25 22 18Q29 20 29 26Q16 32 3 26Q3 20 10 18Z"/>',
  notes: '<path d="M3 29 22 10 M9 23Q7 7 29 2L27 12 21 15 26 15 22 20 17 21 18 23 9 24Z M14 29H28"/><path fill="black" stroke="none" d="M9 22Q9 9 28 3Z"/>'
};
const art = Object.fromEntries(Object.entries(marks).map(([key,paths]) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke="black" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">' + paths + '</svg>';
  return [key, 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")'];
}));

const bookmarks = new WeakMap();

function clearBookmark(frame) {
  const previous = bookmarks.get(frame);
  if (!previous) return;
  previous.observer.disconnect();
  previous.movement.disconnect();
  previous.button.remove();
  bookmarks.delete(frame);
}

function showBookmark(nav, enabled) {
  const frame = nav.closest(".window-app");
  const tab = nav.querySelector(":scope > [data-tab=details]");
  const show = Boolean(enabled && frame && tab);
  nav.classList.toggle("pf1ru-text-tabs", show);
  if (!frame) return;
  if (show && bookmarks.get(frame)?.tab === tab) return;
  clearBookmark(frame);
  if (!show) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "pf1ru-bookmark";
  button.title = tab.textContent.trim() || "Сводка";
  button.setAttribute("aria-label", button.title);
  button.style.setProperty("--pf1ru-art", art.details);
  button.addEventListener("click", () => tab.click());
  frame.append(button);

  // Foundry moves the frame by writing inline left/top. Reading the inline
  // position avoids forcing a layout on every pointer movement.
  const checkEdge = () => {
    const left = parseFloat(frame.style.left);
    button.classList.toggle("pf1ru-bookmark-right", left < 36);
  };
  const movement = new MutationObserver(checkEdge);
  movement.observe(frame, {attributes:true, attributeFilter:["style"]});
  checkEdge();

  const align = () => {
    const row = nav.getBoundingClientRect();
    if (!row.height || !frame.offsetHeight) return;
    const rect = frame.getBoundingClientRect();
    if (rect.height) button.style.top = Math.round((row.top + row.height / 2 - rect.top) * frame.offsetHeight / rect.height) + "px";
  };
  const observer = new ResizeObserver(align);
  for (const el of [nav, frame.querySelector(".sheet-header"), frame.querySelector(".window-header")]) {
    if (el) observer.observe(el);
  }
  bookmarks.set(frame, {tab, button, observer, movement});
  align();
}

Hooks.on("closeActorSheet", (_app, html) => clearBookmark(html[0]?.closest(".window-app")));

function applyTabs(nav) {
  const enabled = get("illustratedTabs");
  nav.classList.toggle("pf1ru-illustrated", enabled);
  showBookmark(nav, !enabled);
  if (enabled) nav.dataset.pf1ruAccent = get("tabAccent");
  else delete nav.dataset.pf1ruAccent;
  const links = nav.querySelectorAll(":scope > [data-tab]");
  for (const [index, link] of links.entries()) {
    if (enabled) {
      link.style.setProperty("--pf1ru-art", art[link.dataset.tab] ?? art.notes);
      link.style.setProperty("--pf1ru-paper-x", (100 * (index + 1) / (links.length + 1)) + "%");
    } else {
      link.style.removeProperty("--pf1ru-art");
      link.style.removeProperty("--pf1ru-paper-x");
    }
    if (!link.title && !link.dataset.tooltip) link.title = link.textContent.trim();
  }
}

function updateStyle() {
  const body = document.body.classList;
  body.toggle("pf1ru-rounded", get("roundWindows"));
  body.toggle("pf1ru-square", !get("roundWindows"));
  body.toggle("pf1ru-grip", get("alternativeGrip"));
  body.toggle("pf1ru-native-grip", !get("alternativeGrip"));
  document.body.dataset.pf1ruSheet = get("sheetBackground");
  document.body.dataset.pf1ruBookmark = get("bookmarkStyle");
  document.querySelectorAll(navSelector).forEach(applyTabs);
}

Hooks.once("init", () => {
  const register = (key, options) => game.settings.register(ID, key, {scope:"client", config:true, ...options});
  register("roundWindows", {name:"Скруглённые углы окон", type:Boolean, default:true, onChange:updateStyle});
  register("alternativeGrip", {name:"Альтернативная кнопка изменения размера окон", type:Boolean, default:true, onChange:updateStyle});
  register("illustratedTabs", {name:"Круглые вкладки с иллюстрациями", hint:"Альтернативные листы PF1 и Project Garden.",
    type:Boolean, default:false, onChange:updateStyle});
  register("bookmarkStyle", {name:"Вкладка «Сводка»", hint:"Определяет вид боковой закладки, когда вкладки подписаны текстом.",
    type:String, default:"ribbon", choices:{ribbon:"Закладка", insert:"Вкладыш в цвет листа"}, onChange:updateStyle});
  register("tabAccent", {name:"Подложка круглых вкладок", type:String, default:"green",
    choices:{green:"Зелёная", red:"Красная", blue:"Синяя", brown:"Коричневая"}, onChange:updateStyle});
  register("sheetBackground", {name:"Фон листа персонажа", hint:"Личная тема листов PF1, PF1 Alt и Project Garden. Цвет круглых вкладок выбирается отдельно.",
    type:String, default:"original", choices:{original:"Исходный фон листа", light:"Светлый", beige:"Бежевый", dark:"Чёрный"}, onChange:updateStyle});
  register("controlsMode", {name:"Кнопки левой панели", type:String, default:"locked",
    choices:{locked:"Закреплено", group:"Перемещать всё вместе", single:"Перемещать по одной"}, onChange:layout});
  register("controlsLayout", {type:Object, config:false, default:{}, onChange:layout});
  register("playersCollapsed", {type:Boolean, config:false, default:false, onChange:updatePlayers});
  updateStyle();
});

Hooks.on("renderActorSheet", (_app, html) => {
  html[0].querySelectorAll(navSelector).forEach(applyTabs);
});
Hooks.on("renderSettingsConfig", (_app, html) => {
  const mode = html.find('select[name="' + ID + '.controlsMode"]');
  if (mode.length && !html.find(".pf1ru-reset-controls").length) {
    const reset = $('<button type="button" class="pf1ru-reset-controls"><i class="fas fa-rotate-left"></i> Сбросить расположение кнопок</button>');
    reset.on("click", async () => {
      await save("controlsLayout", {});
      ui.notifications.info("Восстановлено исходное расположение кнопок.");
    });
    mode.closest(".form-group").append(reset);
  }
  organizeSettings(html[0], ID);
});

function updatePlayers() {
  const panel = document.getElementById("players");
  const button = panel?.querySelector(".pf1ru-player-toggle");
  if (!button) return;
  const collapsed = get("playersCollapsed");
  panel.classList.toggle("pf1ru-collapsed", collapsed);
  button.title = collapsed ? "Показать игроков" : "Свернуть список игроков";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-expanded", String(!collapsed));
  button.firstElementChild.className = collapsed ? "fas fa-users" : "fas fa-chevron-down";
}

Hooks.on("renderPlayerList", (_app, html) => {
  const panel = html[0];
  if (!panel.querySelector(".pf1ru-player-toggle")) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pf1ru-player-toggle";
    button.setAttribute("aria-controls", "player-list");
    button.append(document.createElement("i"));
    button.addEventListener("click", event => {
      event.stopPropagation();
      save("playersCollapsed", !get("playersCollapsed"));
    });
    panel.append(button);
  }
  updatePlayers();
});

// Foundry moves the whole pop-out up if the requested height crosses the viewport.
// Limit the requested height at the original top before setPosition can recenter it.
class AnchoredResize extends Draggable {
  _onResizeMouseDown(event) {
    super._onResizeMouseDown(event);
    window.addEventListener("pointercancel", this.handlers.resizeUp[1], {once:true});
    const bounds = this.element.getBoundingClientRect();
    this.startTop = bounds.top;
    this.startLeft = bounds.left;
    this.startWidth = bounds.width;
    this.startHeight = bounds.height;
    const style = getComputedStyle(this.element);
    this.minHeight = parseFloat(style.minHeight) || 100;
    // Computed max-height on PF1 sheets is often "100%", not 100 pixels.
    this.maxHeight = style.maxHeight.endsWith("px") ? parseFloat(style.maxHeight) : Infinity;
  }

  _onResizeMouseUp(event) {
    window.removeEventListener("pointercancel", this.handlers.resizeUp[1]);
    super._onResizeMouseUp(event);
  }

  _onResizeMouseMove(event) {
    event.preventDefault();
    const scale = this.position.scale || 1;
    const max = Math.floor(Math.min(this.maxHeight, (window.innerHeight - this.startTop) / scale));
    const height = Math.round((this.startHeight + event.clientY - this._initial.y) / scale);
    const size = {};
    if (this.resizable.resizeY !== false && max >= this.minHeight) {
      size.height = Math.min(max, Math.max(this.minHeight, height));
    }
    if (this.resizable.resizeX !== false) {
      const width = (this.startWidth + event.clientX - this._initial.x) / scale;
      size.width = Math.min(Math.floor((innerWidth - this.startLeft) / scale), Math.max(1, Math.round(width)));
    }
    this.app.setPosition(size);
  }
}

// PF1 sheets already have a Foundry grip. Use the same anchored sizing as
// compendiums on that grip only, leaving header dragging and other windows alone.
const sheetGrips = new WeakSet();
function anchorSheetResize(app, html) {
  if (!app.popOut || !app.options?.resizable) return;
  const frame = html[0]?.closest(".window-app");
  const selector = ":scope > .window-resizable-handle";
  const grip = frame?.querySelector(selector);
  if (!grip || sheetGrips.has(grip)) return;
  const opts = app.options.resizable;
  if (opts.resizeY === false || opts.rtl || opts.selector) return;
  sheetGrips.add(grip);
  const resize = new AnchoredResize(app, $(frame), false, {...opts, selector});
  grip.removeEventListener(...resize.handlers.resizeDown);
  grip.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary || app._minimized) return;
    event.stopPropagation();
    if (app.options.height === "auto") app.options.height = frame.offsetHeight;
    resize._onResizeMouseDown(event);
  }, {capture:true});
}
Hooks.on("renderActorSheet", anchorSheetResize);
Hooks.on("renderItemSheet", anchorSheetResize);

Hooks.on("renderCompendium", (app, html) => {
  const frame = html[0].closest(".window-app");
  if (!frame || !app.popOut || frame.querySelector(".window-resizable-handle")) return;
  frame.classList.add("pf1ru-pack");
  new AnchoredResize(app, $(frame), false, {resizeX:false, resizeY:true});
  frame.querySelector(".window-resizable-handle").title = "Изменить высоту";
});
Hooks.on("closeCompendium", (app, html) => {
  if (html[0]?.classList.contains("pf1ru-pack")) app.position.height = Compendium.defaultOptions.height;
});

// v11 discards the dragged height while options.height is "auto". Keep
// Animated Water's own resize listener and natural sizing until the first drag.
Hooks.on("renderWaterManager", (app, html) => {
  const frame = html[0]?.closest("#animated-water-manager.window-app");
  const grip = frame?.querySelector(":scope > .window-resizable-handle");
  if (!grip || grip.dataset.pf1ruWater) return;
  grip.dataset.pf1ruWater = "1";
  grip.addEventListener("pointerdown", () => {
    app.options.height = app.position.height = frame.offsetHeight;
    frame.classList.add("pf1ru-water-sized");
  }, {capture:true});
});

Hooks.on("renderRollTableConfig", (app, html) => {
  const frame = html[0]?.closest(".window-app.roll-table-config");
  if (!frame || !app.popOut || frame.classList.contains("pf1ru-table")) return;
  const scale = app.position.scale || 1;
  const width = Math.min(frame.offsetWidth, Math.floor((innerWidth - 24) / scale));
  const height = Math.min(frame.offsetHeight + (get("alternativeGrip") ? 26 : 0), Math.floor((innerHeight - 48) / scale));
  const top = Math.max(12, Math.min(app.position.top, innerHeight - height * scale - 24));
  const left = Math.max(8, Math.min(app.position.left, innerWidth - width * scale - 12));
  frame.classList.add("pf1ru-table");
  app.options.height = height;
  app.options.scrollY = [...new Set([...(app.options.scrollY ?? []), "table.table-results > tbody"])];
  app.setPosition({width, height, top, left});
  if (!frame.querySelector(":scope > .window-resizable-handle")) {
    new AnchoredResize(app, $(frame), false, {resizeX:true, resizeY:true});
    frame.querySelector(".window-resizable-handle").title = "Изменить размер таблицы";
  }
});

const buttons = ".main-controls > [data-control], .sub-controls > [data-tool]";
const keyOf = el => el.dataset.control ? "layer:" + el.dataset.control : el.parentElement.id + ":" + el.dataset.tool;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
let drag, observer;

function layout() {
  const root = document.getElementById("controls");
  if (!root || drag) return;
  const {offset = [0,0], pins = {}} = get("controlsLayout");
  const mode = get("controlsMode");
  root.classList.toggle("pf1ru-moving", mode !== "locked");
  root.classList.toggle("pf1ru-placed", !!(offset[0] || offset[1] || Object.keys(pins).length));
  const items = [...root.querySelectorAll(buttons)];
  for (const el of items) el.style.removeProperty("translate");
  if (!root.classList.contains("pf1ru-placed")) return;
  // Measure before writing: inactive tool groups have no layout until selected.
  const rects = items.map(el => el.getBoundingClientRect());
  items.forEach((el, i) => {
    const r = rects[i];
    if (!r.width) return;
    const [x,y] = pins[keyOf(el)] ?? [r.left + offset[0], r.top + offset[1]];
    const dx = clamp(x, 0, innerWidth - r.width) - r.left;
    const dy = clamp(y, 0, innerHeight - r.height) - r.top;
    el.style.translate = dx + "px " + dy + "px";
  });
}

function bindControls(root) {
  let suppressClick = false;
  root.addEventListener("pointerdown", event => {
    suppressClick = false;
    const mode = get("controlsMode");
    const el = event.target.closest(buttons);
    if (!el || mode === "locked" || event.button !== 0 || !event.isPrimary) return;
    const items = mode === "group" ? [...root.querySelectorAll(buttons)] : [el];
    const visible = items.map(node => {
      const rect = node.getBoundingClientRect();
      const [x,y] = node.style.translate.split(" ").map(parseFloat);
      return {node, rect, x:x || 0, y:y || 0};
    }).filter(item => item.rect.width);
    drag = {id:event.pointerId, el, mode, visible, x:event.clientX, y:event.clientY};
    el.setPointerCapture(event.pointerId);
  });
  root.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const {visible} = drag;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx,dy) < 4) return;
    drag.moved = true;
    root.classList.add("pf1ru-dragging");
    drag.dx = clamp(dx, -Math.min(...visible.map(i => i.rect.left)), innerWidth - Math.max(...visible.map(i => i.rect.right)));
    drag.dy = clamp(dy, -Math.min(...visible.map(i => i.rect.top)), innerHeight - Math.max(...visible.map(i => i.rect.bottom)));
    for (const {node,x,y} of visible) node.style.translate = (x + drag.dx) + "px " + (y + drag.dy) + "px";
  });
  const finish = event => {
    if (drag?.id !== event.pointerId) return;
    const {el, visible, dx, dy, moved, mode} = drag;
    drag = null;
    root.classList.remove("pf1ru-dragging");
    if (!moved) return;
    if (event.type !== "pointerup") return layout();
    suppressClick = true;
    const {offset = [0,0], pins = {}} = get("controlsLayout");
    if (mode === "group") {
      const shift = ([x,y]) => [x + dx, y + dy];
      save("controlsLayout", {offset:shift(offset), pins:Object.fromEntries(Object.entries(pins).map(([k,v]) => [k,shift(v)]))});
    } else {
      const r = visible[0].rect;
      save("controlsLayout", {offset, pins:{...pins, [keyOf(el)]:[r.left + dx, r.top + dy]}});
    }
  };
  for (const type of ["pointerup","pointercancel","lostpointercapture"]) root.addEventListener(type, finish);
  root.addEventListener("click", event => {
    if (!suppressClick || !event.detail) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

Hooks.on("renderSceneControls", (_app, html) => {
  const root = html[0];
  drag = null;
  if (!root.dataset.pf1ruBound) {
    bindControls(root);
    root.dataset.pf1ruBound = "1";
  }
  observer?.disconnect();
  observer = new ResizeObserver(layout);
  observer.observe(root);
  layout();
});
window.addEventListener("resize", layout);
