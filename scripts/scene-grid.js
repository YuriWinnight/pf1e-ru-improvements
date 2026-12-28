const MODULE = "pf1e-ru-improvements";
const FIELD = "flags." + MODULE + ".gridStyle";
const DOTTED = "dungeondraft";
let preview = null;

function styleOf(scene) {
  return scene?.flags?.[MODULE]?.gridStyle === DOTTED ? DOTTED : "standard";
}

// Tile a single cell (two staggered cells for hexes) rather than drawing
// thousands of individual circles on large maps. Keep native grid coordinates.
function dottedGrid(grid) {
  const { dimensions, color, alpha } = grid.options;
  const { w, h, columnar, even } = grid;
  const hex = grid instanceof HexagonalGrid;
  const width = w * (hex && columnar ? 1.5 : 1);
  const height = h * (hex && !columnar ? 1.5 : 1);
  const pitch = Math.min(w, h) / 32;
  const radius = pitch * 5 / 16;
  const tile = document.createElement("canvas");
  tile.width = tile.height = 512;
  const ctx = tile.getContext("2d");
  ctx.scale(tile.width / width, tile.height / height);
  ctx.fillStyle = "white";
  ctx.beginPath();

  function dot(x, y) {
    // Repeat clipped dots across both sides of the texture seam.
    x = ((x % width) + width) % width;
    y = ((y % height) + height) % height;
    for (let dx = x > width - radius ? x - width : x; dx < width + radius; dx += width) {
      for (let dy = y > height - radius ? y - height : y; dy < height + radius; dy += height) {
        ctx.moveTo(dx + radius, dy);
        ctx.arc(dx, dy, radius, 0, Math.PI * 2);
      }
    }
  }

  function edge(x, y, x2, y2) {
    const n = Math.max(1, Math.round(Math.hypot(x2 - x, y2 - y) / pitch));
    // Each edge starts and ends half a step from the vertex, leaving the
    // small opening between the four dots at a Dungeondraft intersection.
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      dot(x + (x2 - x) * t, y + (y2 - y) * t);
    }
  }

  if (hex) {
    for (let i = 0; i < 2; i++) {
      const offset = i === (even ? 0 : 1) ? 0 : -0.5;
      const points = grid.getPolygon(columnar ? i * w * 0.75 : offset * w, columnar ? offset * h : i * h * 0.75);
      for (let j = 0; j < points.length; j += 2) {
        const k = (j + 2) % points.length;
        edge(points[j], points[j + 1], points[k], points[k + 1]);
      }
    }
  } else {
    edge(0, 0, w, 0);
    edge(0, 0, 0, h);
  }
  ctx.fill();
  const sprite = new PIXI.TilingSprite(PIXI.Texture.from(tile), dimensions.width, dimensions.height);
  sprite.tileScale.set(width / tile.width, height / tile.height);
  sprite.tint = Number(String(color).replace("#", "0x"));
  sprite.alpha = alpha;
  return sprite;
}

function drawGrid(wrapped, ...args) {
  const result = wrapped(...args);
  const scene = canvas.scene;
  if (!scene || (preview?.scene === scene ? preview.value : styleOf(scene)) !== DOTTED) return result;
  const lines = this.children.find(child => child instanceof PIXI.Graphics);
  if (!lines || !this.options.alpha) return result;
  // Only replace the line art. Foundry owns snapping, highlights and ruler geometry.
  const sprite = dottedGrid(this);
  this.addChildAt(sprite, this.getChildIndex(lines));
  this.removeChild(lines).destroy();
  return result;
}

Hooks.once("init", () => {
  for (const [name, cls] of [["SquareGrid", SquareGrid], ["HexagonalGrid", HexagonalGrid]]) {
    if (globalThis.libWrapper?.register) {
      libWrapper.register(MODULE, name + ".prototype.draw", drawGrid, "WRAPPER");
    } else {
      const original = cls.prototype.draw;
      cls.prototype.draw = function (...args) {
        return drawGrid.call(this, original.bind(this), ...args);
      };
    }
  }
});

function redraw(scene, form) {
  if (!canvas.ready || canvas.scene !== scene) return;
  const color = form?.elements["grid.color"]?.value ?? scene.grid.color;
  const alpha = form?.elements["grid.alpha"]?.value ?? scene.grid.alpha;
  canvas.grid.grid.draw({ color: color.replace("#", "0x"), alpha: Number(alpha) });
}

function enableResize(app) {
  const win = app.element[0];
  win.classList.add("pf1ru-scene-config");
  app.options.resizable = true;
  if (!win.querySelector(".window-resizable-handle")) new Draggable(app, app.element, false, true);
  const handle = win.querySelector(".window-resizable-handle");
  if (handle && !handle.dataset.pf1ruResize) {
    handle.dataset.pf1ruResize = "1";
    // V11 ignores every explicit height while options.height is "auto".
    handle.addEventListener("pointerdown", () => {
      if (app.options.height === "auto") app.options.height = win.offsetHeight;
    }, { once: true });
  }
}

Hooks.on("renderSceneConfig", app => {
  const form = app.form;
  const type = form?.elements["grid.type"];
  if (!type || form.elements[FIELD]) return;
  enableResize(app);
  const row = document.createElement("div");
  row.className = "form-group";
  row.innerHTML = '<label>Вид сетки</label><div class="form-fields"><select>' +
    '<option value="standard">Обычная</option><option value="dungeondraft">Dungeondraft</option></select></div>';
  const select = row.querySelector("select");
  select.name = FIELD;
  select.id = app.id + "-grid-style";
  row.querySelector("label").htmlFor = select.id;
  const scene = app.document;
  select.value = preview?.app === app ? preview.value : styleOf(scene);
  type.closest(".form-group").after(row);
  const syncType = () => { select.disabled = type.disabled || Number(type.value) === 0; };
  type.addEventListener("change", syncType);
  syncType();
  select.addEventListener("change", () => {
    if (canvas.scene !== scene || !canvas.ready) return;
    preview = { app, scene, value: select.value };
    redraw(scene, form);
  });
  if (app.options.height === "auto") app.setPosition();
});

Hooks.on("closeSceneConfig", app => {
  if (preview?.app !== app) return;
  preview = null;
  redraw(app.document);
});

Hooks.on("updateScene", (scene, changes) => {
  const flags = changes.flags?.[MODULE];
  if (flags?.gridStyle !== undefined || flags?.["-=gridStyle"] !== undefined ||
      changes.flags?.["-=" + MODULE] !== undefined || changes[FIELD] !== undefined) redraw(scene);
});
Hooks.on("canvasTearDown", () => { preview = null; });

