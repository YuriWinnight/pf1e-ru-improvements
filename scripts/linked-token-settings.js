import { startupDocumentsReady } from "./startup-document-sync.js";

// Only persistent configuration. Position, facing, hidden state, effects and
// arbitrary module flags belong to the individual placed token.
const fields = [
  "name", "displayName", "displayBars", "bar1", "bar2", "disposition",
  "width", "height", "texture", "alpha", "lockRotation", "sight", "light", "detectionModes"
];
const pfFlags = ["staticSize", "customVisionRules"];
const pending = new Map();
let ready = false, running;

function isWriter() {
  return ready && game.user.isGM && game.users.activeGM?.id === game.user.id;
}

function linkedActor(id) {
  const actor = game.actors.get(id);
  return actor?._source.prototypeToken?.actorLink === true ? actor : null;
}

function linkedId(token) {
  const data = token._source;
  // Multilevel Tokens projections have their own transformed size and tint.
  if (data.actorLink !== true || data.flags?.["multilevel-tokens"]?.stoken) return null;
  return data.actorId;
}

function settings(source, prototype) {
  const values = {};
  for (const field of fields) {
    if (source[field] !== undefined) values[field] = source[field];
  }
  const flat = foundry.utils.flattenObject(values);
  // A resolved wildcard image must never replace its pattern.
  if (prototype.randomImg || prototype.texture?.src?.includes("*")) delete flat["texture.src"];
  for (const flag of pfFlags) flat["flags.pf1." + flag] = source.flags?.pf1?.[flag] || undefined;
  return flat;
}

function difference(source, values, prefix = "") {
  const update = {};
  for (const [path, value] of Object.entries(values)) {
    const old = foundry.utils.getProperty(source, path);
    if (value === old || (Array.isArray(value) && JSON.stringify(old) === JSON.stringify(value))) continue;
    if (value === undefined) update[prefix + path.replace("pf1.", "pf1.-=")] = null;
    else update[prefix + path] = foundry.utils.deepClone(value);
  }
  return update;
}

function editedSettings(source, prototype, changed) {
  const values = settings(source, prototype);
  const edits = {};
  for (const key of Object.keys(foundry.utils.flattenObject(changed))) {
    const path = key.replace("pf1.-=", "pf1.");
    if (!Object.hasOwn(values, path)) continue;
    // About Face can mirror a texture as a side effect of moving it.
    if (("x" in changed || "y" in changed) && /^texture\.scale[XY]$/.test(path)) continue;
    edits[path] = values[path];
  }
  return edits;
}

function enqueue(id, edits = {}) {
  if (!id || !linkedActor(id)) return;
  pending.set(id, Object.assign(pending.get(id) ?? {}, edits));
  // Coalesce hooks for a bulk update and serialize writes across scenes.
  return running ??= Promise.resolve().then(drain);
}

async function drain() {
  try {
    while (pending.size && isWriter()) {
      const batch = new Map(pending);
      pending.clear();
      const targets = new Map();
      for (const [id, edits] of batch) {
        const actor = linkedActor(id);
        if (!actor || !isWriter()) continue;
        try {
          const update = difference(actor._source.prototypeToken, edits, "prototypeToken.");
          if (Object.keys(update).length) await actor.update(update, { pf1ruLinkedSync: true });
          const prototype = actor._source.prototypeToken;
          const values = settings(prototype, prototype);
          values.name ||= actor.name;
          targets.set(id, values);
        } catch (error) {
          console.error("pf1e-ru-improvements | Ошибка синхронизации прототипа", id, error);
        }
      }
      for (const scene of game.scenes) {
        if (!isWriter()) return;
        const updates = [];
        for (const token of scene.tokens) {
          const id = linkedId(token);
          if (!targets.has(id) || pending.has(id) || !linkedActor(id)) continue;
          const update = difference(token._source, targets.get(id));
          if (game.modules.get("about-face")?.active) {
            for (const axis of ["scaleX", "scaleY"]) {
              const key = "texture." + axis;
              if (!(key in update)) continue;
              const old = token._source.texture[axis];
              update[key] = Math.abs(update[key]) * (old < 0 ? -1 : 1);
              if (update[key] === old) delete update[key];
            }
          }
          if (Object.keys(update).length) updates.push({ _id: token.id, ...update });
        }
        if (!updates.length) continue;
        try {
          await scene.updateEmbeddedDocuments("Token", updates, { animate: false, pf1ruLinkedSync: true });
        } catch (error) {
          console.error("pf1e-ru-improvements | Ошибка синхронизации токенов сцены", scene.id, error);
        }
      }
    }
  } finally {
    pending.clear();
    running = undefined;
  }
}

function syncScenes(scenes) {
  if (!isWriter()) return;
  for (const scene of scenes) {
    if (game.scenes.get(scene.id) !== scene) continue;
    for (const token of scene.tokens) enqueue(linkedId(token));
  }
  return running;
}

Hooks.once("ready", async () => {
  if (game.system.id !== "pf1") return;
  await startupDocumentsReady();
  ready = true;
  return syncScenes(game.scenes);
});

Hooks.on("userConnected", user => {
  if (user.isGM) return syncScenes(game.scenes);
});

Hooks.on("createScene", scene => syncScenes([scene]));
Hooks.on("createToken", token => {
  if (isWriter() && game.scenes.get(token.parent?.id) === token.parent) return enqueue(linkedId(token));
});

Hooks.on("updateActor", (actor, changed, options) => {
  if (!isWriter() || options.pf1ruLinkedSync || game.actors.get(actor.id) !== actor) return;
  const prototype = actor._source.prototypeToken;
  if (!prototype?.actorLink) {
    pending.delete(actor.id);
    return;
  }
  if (!changed.prototypeToken && !("name" in changed && !prototype.name)) return;
  return enqueue(actor.id, editedSettings(prototype, prototype, changed.prototypeToken ?? {}));
});

Hooks.on("updateToken", (token, changed, options, userId) => {
  if (!isWriter() || options.pf1ruLinkedSync || game.scenes.get(token.parent?.id) !== token.parent) return;
  const id = linkedId(token);
  const actor = id && linkedActor(id);
  if (!actor) return;
  // A pasted or newly linked token inherits the sheet, never the reverse.
  if ("actorId" in changed || "actorLink" in changed) return enqueue(id);
  if (!fields.some(field => field in changed) && !changed.flags?.pf1) return;
  const user = game.users.get(userId);
  if (!user || !(user.isGM || actor.testUserPermission(user, "OWNER"))) return;
  const edits = editedSettings(token._source, actor._source.prototypeToken, changed);
  if (Object.keys(edits).length) return enqueue(id, edits);
});
