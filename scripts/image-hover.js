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
function patchHud() {
  const hud = globalThis.canvas?.hud?.imageHover;
  if (!game.modules.get(HOVER)?.active || typeof hud?.changePosition !== "function" || patched.has(hud)) return;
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
