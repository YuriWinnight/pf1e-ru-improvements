// Foundry v11 delegates directory clicks via jQuery. Two listeners can
// receive distinct jQuery wrappers for the same native event. Never debounce
// by time: even very close consecutive clicks are independent gestures.
const pendingExpansions = new WeakMap();

function guardToggle(type, path, method, kind) {
  const original = type?.prototype?.[method];
  if (typeof original !== "function") return;
  const handled = new WeakSet();
  function oncePerClick(wrapped, event, ...args) {
    const click = event?.originalEvent ?? event;
    if (click?.type !== "click" || click.button > 0) return wrapped(event, ...args);
    if (handled.has(click)) return;
    handled.add(click);

    const result = wrapped(event, ...args);
    // getData and _renderInner can have captured the previous state before
    // this click. Only reconcile the affected row on the pending render.
    if (kind && this._state === Application.RENDER_STATES.RENDERING) {
      const row = event.currentTarget;
      const id = kind === "folder" ? row?.parentElement?.dataset.uuid
        : kind === "playlist" ? row?.closest(".playlist")?.dataset.documentId
        : row?.closest(".item")?.dataset.itemId;
      if (id) {
        let changes = pendingExpansions.get(this);
        if (!changes) pendingExpansions.set(this, changes = new Map());
        changes.set(kind + ":" + id, { kind, id });
      }
    }
    return result;
  }
  if (game.modules.get("lib-wrapper")?.active && globalThis.libWrapper) {
    libWrapper.register("pf1e-ru-improvements", path + ".prototype." + method, oncePerClick, "MIXED");
  } else {
    type.prototype[method] = function(...args) {
      return oncePerClick.call(this, original.bind(this), ...args);
    };
  }
}

Hooks.once("setup", () => {
  if (game.system.id !== "pf1") return;
  guardToggle(Sidebar, "Sidebar", "_onToggleCollapse");
  guardToggle(Sidebar, "Sidebar", "_onLeftClickTab");
  guardToggle(DocumentDirectory, "DocumentDirectory", "_toggleFolder", "folder");
  guardToggle(CompendiumDirectory, "CompendiumDirectory", "_toggleFolder", "folder");
  guardToggle(PlaylistDirectory, "PlaylistDirectory", "_onClickEntryName", "playlist");
  guardToggle(globalThis.pf1?.applications?.actor?.ActorSheetPF,
    "pf1.applications.actor.ActorSheetPF", "_onItemSummary", "item");
});

Hooks.on("closeApplication", app => { pendingExpansions.delete(app); });
Hooks.on("renderApplication", (app, html) => {
  const changes = pendingExpansions.get(app);
  if (!changes) return;
  pendingExpansions.delete(app);
  const root = html?.[0] ?? html;
  if (!root?.querySelector || root.querySelector('input[name="search"]')?.value?.trim()) return;
  for (const {kind, id} of changes.values()) {
    const key = CSS.escape(id);
    if (kind === "folder") {
      const open = game.folders._expanded[id];
      if (typeof open === "boolean") root.querySelector(`.folder[data-uuid="${key}"]`)?.classList.toggle("collapsed", !open);
    } else if (kind === "playlist") {
      const row = root.querySelector(`.playlist[data-document-id="${key}"]`);
      const open = app._expanded?.has(id);
      if (row && typeof open === "boolean" && row.classList.contains("collapsed") === open) app._collapse(row, !open, 0);
    } else if (app.document?.items?.has(id) && Array.isArray(app._expandedItems)) {
      const rows = $(root).find(`.item-list > .item[data-item-id="${key}"]`);
      if (rows.length === 1 && rows.hasClass("expanded") !== app._expandedItems.includes(id)) {
        app.openItemSummary(rows, {instant: true});
      }
    }
  }
});

