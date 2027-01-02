const ID = "pf1e-ru-improvements";
const flag = "multiFloorLight";

// Use Levels' own fields. Unbounded lights, point lights and token lights
// keep their native behavior, as does the separate 3D renderer.
function bounds(light) {
  if (!(light instanceof CONFIG.AmbientLight.objectClass) || game.Levels3DPreview?._active) return;
  const flags = light.document.flags;
  if (flags?.[ID]?.[flag] === false) return;
  const low = flags?.levels?.rangeBottom, high = flags?.levels?.rangeTop;
  if (low == null || high == null || low === "" || high === "") return;
  const bottom = Number(low), top = Number(high);
  if (Number.isFinite(bottom) && Number.isFinite(top) && bottom < top) return {bottom, top};
}

function selectedFloor() {
  const {UI, currentToken} = CONFIG.Levels;
  if (!game.user.isGM || currentToken || !UI?.rangeEnabled) return;
  const [bottom, top] = (UI.range ?? []).map(Number);
  if (bottom < top) return {bottom, top};
}

function overlaps(a, b) {
  return a.bottom < b.top && b.bottom < a.top;
}

function eye(token) {
  return token?.losHeight ?? token?.document?.elevation;
}

function viewerEye() {
  const token = CONFIG.Levels.currentToken ?? canvas.tokens?.controlled?.[0];
  if (token && !token.destroyed && (!token.document?.parent || token.document.parent === canvas.scene)) return eye(token);
  if (game.user.isGM) return;
  for (const source of canvas.effects?.visionSources?.values?.() ?? []) {
    if (!source.disabled && source.active !== false && source.object instanceof Token) return eye(source.object);
  }
  return eye(canvas.tokens?.placeables?.find(t => t.actor?.isOwner && t.isVisible && t.document.sight?.enabled));
}

function slice(range) {
  const floor = selectedFloor();
  if (floor && overlaps(range, floor)) {
    return (Math.max(floor.bottom, range.bottom) + Math.min(floor.top, range.top)) / 2;
  }
  const height = viewerEye();
  if (height >= range.bottom && height < range.top) return height;
}

Hooks.once("setup", () => {
  const handlers = CONFIG.Levels?.handlers;
  if (!game.modules.get("levels")?.active || !handlers?.UIHandler?.emitsLightUI || !globalThis.libWrapper?.register) return;

  // This is the Levels filter *after* Foundry checks hidden, radius and darkness.
  // Never force an ambient source on by replacing the core emitsLight getter.
  libWrapper.register(ID, "CONFIG.Levels.handlers.UIHandler.emitsLightUI", function(wrapped, light) {
    const range = bounds(light);
    if (!range) return wrapped(light);
    const floor = selectedFloor();
    if (floor) return overlaps(range, floor);
    const z = viewerEye();
    return wrapped(light) && (z == null || (z >= range.bottom && z < range.top));
  }, "MIXED");

  // Wall Height reads b/t from polygon configuration. Test the walls on the
  // floor being viewed, not only walls tall enough to span the entire lamp.
  libWrapper.register(ID, "LightSource.prototype._getPolygonConfiguration", function(wrapped, ...args) {
    const config = wrapped(...args);
    const range = bounds(this.object);
    const z = range && slice(range);
    if (z != null) {
      this.data.elevation = z;
      config.b = config.t = z;
    }
    return config;
  }, "WRAPPER");

  if (handlers.SightHandler?.testInLight) {
    libWrapper.register(ID, "CONFIG.Levels.handlers.SightHandler.testInLight", function(wrapped, light, target, polygon, result) {
      const range = bounds(light);
      const z = eye(target);
      if (!range || z == null) return wrapped(light, target, polygon, result);
      // Levels otherwise measures from the vertical midpoint. Preserve its
      // incoming 2D polygon test, including wall occlusion and light radius.
      return result && z >= range.bottom && z < range.top;
    }, "MIXED");
  }

  // The control icon has its own visibility pass, independent of emission.
  Hooks.on("refreshAmbientLight", light => {
    const floor = selectedFloor();
    if (!floor || !light.document.id || canvas.tokens?.controlled?.length) return;
    const range = bounds(light);
    if (range) light.visible = overlaps(range, floor);
  });

  Hooks.on("renderAmbientLightConfig", (app, html) => {
    const bottom = html.find('[name="flags.levels.rangeBottom"]');
    const top = html.find('[name="flags.levels.rangeTop"]');
    if (!bottom.length || !top.length || html.find(".pf1ru-floor-light").length) return;
    const row = $('<div class="form-group pf1ru-floor-light"><label>Свет на всех этажах диапазона</label><input type="checkbox"></div>');
    const box = row.find("input").attr("name", "flags." + ID + "." + flag);
    box.prop("checked", (app.preview ?? app.object).flags?.[ID]?.[flag] !== false);
    row.find("label").attr("for", "pf1ru-multi-" + app.appId);
    box.attr("id", "pf1ru-multi-" + app.appId);
    bottom.closest(".form-group").after(row);
    const validate = () => {
      const inverted = box.prop("checked") && bottom[0].valueAsNumber > top[0].valueAsNumber;
      bottom[0].setCustomValidity(inverted ? "Нижняя граница выше верхней." : "");
    };
    bottom.add(top).add(box).on("input change", validate);
    validate();
    app.setPosition({height: "auto"});
  });
});
