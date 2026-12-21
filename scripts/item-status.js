import {applyMaterialUpdate} from "./special-materials.js";
const MODULE = "pf1e-ru-improvements";
const PARTY = "pf1e-party-folder";
const priceFields = ["price", "unidentified.price", "uses.pricePerUse"];
const get = (obj, path) => foundry.utils.getProperty(obj, path);
const set = (obj, path, value) => foundry.utils.setProperty(obj, path, value);

function isPotion(source) {
  return source?.type === "consumable" && [source.system?.subType,source.system?.consumableType].includes("potion");
}
function translatePotion(source) {
  if (!isPotion(source) || !game.i18n?.lang?.startsWith("ru")) return false;
  let changed = false;
  for (const action of Object.values(source.system.actions ?? {})) {
    if (action?.name !== "Drink") continue;
    action.name = "Использовать";
    changed = true;
  }
  return changed;
}

// Both PF1 and the stash calculate from plain item sources, including per-charge prices.
export function normalizeItemStatus(source) {
  const flags = source.flags?.[MODULE];
  if (!flags || !source.system) return;
  const curse = flags.curse;
  if (curse) {
    if (source.system.identified === false && curse.identified) curse.identified = false;
    const alias = curse.alias?.trim();
    if (curse.cursed && !curse.identified && source.system.identified !== false && alias) {
      curse.trueName ||= source.name;
      source.name = alias;
    } else if (curse.trueName) {
      source.name = curse.trueName;
      curse.trueName = null;
    }
  }
  if (flags.artifact) {
    const backup = flags.artifactPrices ??= {};
    for (const path of priceFields) {
      const current = get(source.system, path);
      if (current == null) continue;
      if (current !== 0 || get(backup, path) == null) set(backup, path, current);
      set(source.system, path, 0);
    }
  } else if (flags.artifactPrices) {
    for (const path of priceFields) {
      const value = get(flags.artifactPrices, path);
      if (value != null) set(source.system, path, value);
    }
    flags.artifactPrices = null;
  }
}

function statusUpdate(item, changes) {
  const expanded = foundry.utils.expandObject(changes);
  const old = item._source?.flags?.[MODULE];
  const incoming = expanded.flags?.[MODULE];
  if (!old?.curse?.alias && !old?.curse?.trueName && !old?.artifact && !old?.artifactPrices &&
      !incoming?.curse?.alias && !incoming?.artifact) return;
  const source = foundry.utils.mergeObject(item.toObject(), expanded, {inplace:false});
  const flags = source.flags?.[MODULE];
  if (!flags?.curse && !flags?.artifact && !flags?.artifactPrices) return;
  const before = foundry.utils.deepClone(source);
  normalizeItemStatus(source);
  const paths = ["name", "flags."+MODULE+".curse.trueName", "flags."+MODULE+".curse.identified", "flags."+MODULE+".artifactPrices", ...priceFields.map(k=>"system."+k)];
  for (const path of paths) {
    const next = get(source, path);
    if (next === undefined || JSON.stringify(next) === JSON.stringify(get(before,path))) continue;
    if (Object.hasOwn(changes,path)) changes[path] = next;
    else set(changes, path, next);
  }
}

Hooks.on("preUpdateItem", (item, changes) => {
  if (game.system.id === "pf1") statusUpdate(item, changes);
});
Hooks.on("preCreateItem", item => {
  if (game.system.id !== "pf1") return;
  if (isPotion(item)) {
    const data = item.toObject();
    if (translatePotion(data)) item.updateSource({"system.actions":data.system.actions});
  }
  if (!item._source.flags?.[MODULE]) return;
  const changes = {};
  statusUpdate(item, changes);
  if (Object.keys(changes).length) item.updateSource(changes);
});

function normalizeInventory(data) {
  normalizeItemStatus(data);
  translatePotion(data);
  for (const child of Object.values(data.system?.inventoryItems ?? {})) {
    if (child?.system) normalizeInventory(child);
  }
}
Hooks.on("preUpdateActor", (_actor, changes) => {
  if (game.system.id !== "pf1") return;
  const path = "flags."+PARTY+".stash";
  const items = changes[path+".items"] ?? changes[path]?.items ?? get(changes, path+".items");
  if (!Array.isArray(items)) return;
  for (const entry of items) {
    if (!entry.data?.system) continue;
    const name = entry.data.name;
    normalizeInventory(entry.data);
    if (name !== entry.data.name) entry.name = entry.data.name;
    if (entry.data.flags?.[MODULE]?.artifact) entry.priceGp = 0;
  }
});

// Party Folder builds its chat result before updating the identification state.
function stashIdentification(changes) {
  const result = changes.flags?.[PARTY] ?? changes["flags."+PARTY];
  if (!result?.identificationResult || !result.stashId || !result.success || !changes.flavor) return;
  for (const actor of game.actors) {
    const entry = actor.flags?.[PARTY]?.stash?.items?.find(i => i.stashId === result.stashId);
    if (!entry) continue;
    const data = result.containerItemId
      ? Object.values(entry.data.system.inventoryItems ?? {}).find(i => i._id === result.containerItemId) : entry.data;
    const curse = data?.flags?.[MODULE]?.curse;
    if (!curse?.cursed || !curse.alias) return;
    const template = document.createElement("template");
    template.innerHTML = changes.flavor;
    const heading = template.content.querySelector(".pf1-identification-chat-result h4");
    if (heading) {
      heading.textContent = result.curseSuccess ? curse.trueName || data.name : curse.alias;
      changes.flavor = template.innerHTML;
    }
    return;
  }
}
Hooks.on("preUpdateChatMessage", (_doc, changes) => stashIdentification(changes));
Hooks.on("preCreateChatMessage", (doc, data) => {
  if (!data.flags?.[PARTY]?.identificationResult) return;
  const changes = {...data};
  stashIdentification(changes);
  if (changes.flavor !== data.flavor) doc.updateSource({flavor:changes.flavor});
});

const wrapped = new WeakSet();
Hooks.on("renderItemSheet", (sheet, html) => {
  if (game.system.id !== "pf1") return;
  const item = sheet.item ?? sheet.object;
  const root = html[0] ?? html;
  if (isPotion(item) && game.i18n?.lang?.startsWith("ru")) {
    for (const title of root.querySelectorAll(".action-part .item-name h4")) {
      if (title.textContent.trim() === "Drink") title.textContent = "Использовать";
    }
  }
  if (!game.user?.isGM && item?.system?.identified === false) {
    root.querySelectorAll(".action-parts").forEach(list=>list.remove());
  }
  // Party Folder edits temporary PF1 documents through its own update method.
  if (item?.parent?.flags?.[PARTY]?.isParty && Object.hasOwn(item,"update") && !wrapped.has(item)) {
    const update = item.update.bind(item);
    item.update = async (changes = {}, options) => {
      // The stash bypasses preUpdateItem. Run the same steps in sheet order,
      // including artifact price handling after enhancement calculations.
      const patch = foundry.utils.expandObject(changes);
      if (applyMaterialUpdate(item, patch) === false) return item;
      const expanded = foundry.utils.expandObject(patch);
      statusUpdate(item, expanded);
      return update(expanded, options);
    };
    wrapped.add(item);
  }
  const panel = root.querySelector(".description-container .item-properties");
  if (!panel || item?.system?.price == null || panel.querySelector(".pf1ru-artifact")) return;
  const enabled = item.getFlag(MODULE,"artifact") === true;
  const trueName = item.getFlag(MODULE,"curse")?.trueName;
  const name = root.querySelector('input[name="name"]');
  if (trueName && name) {
    if (game.user.isGM) {
      name.name = "flags."+MODULE+".curse.trueName";
      name.value = trueName;
    } else name.disabled = true;
  }
  const row = document.createElement("div");
  row.className = "form-group pf1ru-artifact";
  row.innerHTML = '<label>Артефакт</label><input type="checkbox" aria-label="Артефакт">';
  const box = row.querySelector("input");
  box.checked = enabled;
  box.disabled = !sheet.isEditable;
  box.addEventListener("change", async event => {
    event.stopPropagation();
    box.disabled = true;
    try { await item.update({["flags."+MODULE+".artifact"]:box.checked}); }
    catch (error) { box.checked = enabled; ui.notifications.warn(error.message); }
    finally { box.disabled = !sheet.isEditable; }
  });
  panel.insertBefore(row, panel.querySelector(":scope > .properties-list"));
  if (enabled) {
    for (const input of root.querySelectorAll('input[name="system.price"],input[name="system.unidentified.price"],input[name="system.uses.pricePerUse"],[data-attr-name="system.price"] input,[data-attr-name="system.unidentified.price"] input,.price-description-input')) {
      input.disabled = true;
      input.value = 0;
    }
  }
});
