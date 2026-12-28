// PF1 9.6 adds currency values before dividing by the configured coins per pound.
// One string in the source data turns "+" into concatenation, including in bags.
const patched = new WeakSet();

function coinWeight(original, ...args) {
  const values = Object.values(this.system.currency ?? {});
  if (this.system.currency && values.every(Number.isFinite)) return original(...args);

  const divisor = Number(game.settings.get("pf1", "coinWeight"));
  if (!(divisor > 0)) return 0;
  let coins = 0;
  for (const value of values) {
    const count = Number(value);
    if (Number.isFinite(count)) coins += count;
  }
  return coins / divisor;
}

function installCoinWeight() {
  if (game.system.id !== "pf1") return;
  for (const [path, cls] of [
    ["pf1.documents.actor.ActorPF", globalThis.pf1?.documents?.actor?.ActorPF],
    ["CONFIG.Item.documentClasses.container", CONFIG.Item.documentClasses?.container]
  ]) {
    const proto = cls?.prototype;
    if (!proto || patched.has(proto) || typeof proto._calculateCoinWeight !== "function") continue;
    if (globalThis.libWrapper?.register) {
      libWrapper.register("pf1e-ru-improvements", path + ".prototype._calculateCoinWeight", coinWeight, "MIXED");
    } else {
      const original = proto._calculateCoinWeight;
      proto._calculateCoinWeight = function (...args) {
        return coinWeight.call(this, original.bind(this), ...args);
      };
    }
    patched.add(proto);
  }
}

Hooks.once("init", installCoinWeight);
Hooks.once("setup", installCoinWeight);
