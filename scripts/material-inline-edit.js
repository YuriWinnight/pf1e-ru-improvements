import { MODULE, materialConfig, initialMaterialConfig } from './special-materials.js';
import './item-status.js';
const fields = { price: ['Цена', 'system.price'], weight: ['Вес', 'system.weight.value'], hp: ['ПП', 'system.hp.max'], hardness: ['Твёрдость', 'system.hardness'] };
const get = (item, path) => foundry.utils.getProperty(item._source, path);
const baseValue = (item, key) => materialConfig(item).enabled ? initialMaterialConfig(item).base[key] : Number(get(item, fields[key][1]));
export function parseBaseInput(text, current) {
  const value = String(text).trim().replace(/^−/, '-').replace(',', '.').replace(/^([+-])\s+/, '$1');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))
    throw new Error('Введите число, +число для прибавки или -число для вычитания.');
  const relative = /^[+-]/.test(value);
  const next = relative ? Number(current) + Number(value) : Number(value);
  if (!Number.isFinite(next)) throw new Error('Введите конечное числовое значение.');
  if (next < 0) return 0;
  // Avoid displaying floating-point tails for ordinary decimal adjustments.
  return relative ? Number(next.toPrecision(15)) : next;
}
export async function updateMaterialBase(item, key, value) {
  if (!fields[key] || !Number.isFinite(value) || value < 0) throw new Error('Введите неотрицательное число.');
  if (!materialConfig(item).enabled) return item.update({ [fields[key][1]]: value });
  const config = initialMaterialConfig(item); config.base[key] = value;
  if (key !== 'price') config.manual[key] = null;
  await item.update({ [`flags.${MODULE}.material`]: config });
}
function bind(input, item, key, editable, display = null, stack = false) {
  if (key === "price" && item._source?.flags?.[MODULE]?.artifact) {
    input.disabled = true;
    input.value = 0;
    input.dataset.pf1ruBase = key;
    return;
  }
  if (input.dataset.pf1ruBase) return;
  const scale = () => stack && ['price', 'weight'].includes(key) ? Math.max(0, Number(item.system.quantity ?? 1) || 0) : 1;
  const rounded = value => Number(Number(value).toPrecision(15));
  input.dataset.pf1ruBase = key; input.removeAttribute('name'); input.readOnly = !editable || scale() === 0;
  // Number inputs sanitize a leading '+' before our change handler can read it.
  input.type = 'text'; input.inputMode = 'decimal'; input.removeAttribute('min'); input.removeAttribute('step');
  const restore = () => {
    input.value = display?.() ?? rounded(Number(get(item, fields[key][1])) * scale());
  };
  input.removeAttribute('title'); input.removeAttribute('data-tooltip'); restore();
  input.addEventListener('focus', () => { if (editable && scale() > 0) { input.value = rounded(baseValue(item, key) * scale()); input.select(); } });
  input.addEventListener('change', async event => {
    event.stopImmediatePropagation(); if (!editable || scale() === 0) return;
    try {
      // The sheet edits stack totals; PF1 and material calculations store unit values.
      const value = rounded(parseBaseInput(input.value, rounded(baseValue(item, key) * scale())) / scale());
      await updateMaterialBase(item, key, value);
    } catch (error) { ui.notifications.warn(error.message); }
    restore();
  }, true);
  input.addEventListener('blur', restore);
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } });
  const native = input.closest('[data-action="input-text"]');
  native?.removeAttribute('title'); native?.removeAttribute('data-tooltip');
  native?.addEventListener('click', event => { event.stopImmediatePropagation(); if (editable) { input.focus(); } }, true);
}
Hooks.on('renderItemSheet', (app, html) => {
  const item = app.item ?? app.object, root = html[0] ?? html;
  if (game.system.id !== 'pf1' || !item?._source?.system) return;
  for (const [key, [, path]] of Object.entries(fields)) {
    for (const input of root.querySelectorAll(`input[name="${path}"], [data-attr-name="${path}"] input`)) bind(input, item, key, Boolean(app.isEditable), null, true);
  }
});
const observers = new WeakMap();
Hooks.on('renderActorSheet', (app, html) => {
  if (game.system.id !== 'pf1') return;
  const root = html[0] ?? html, actor = app.actor ?? app.object;
  observers.get(app)?.disconnect();
  const decorate = () => {
    for (const row of root.querySelectorAll('.item[data-item-id]')) {
      for (const cell of row.querySelectorAll('.item-value, .item-weight, .item-value [title], .item-value [data-tooltip], .item-weight [title], .item-weight [data-tooltip]')) {
        cell.removeAttribute('title'); cell.removeAttribute('data-tooltip');
      }
      const item = actor.items.get(row.dataset.itemId);
      if (!materialConfig(item).enabled || (!game.user.isGM && item.system.identified === false)) continue;
      const editable = Boolean(app.isEditable);
      for (const [key, selector] of [['price', '.item-value']]) {
        const cell = row.querySelector(selector);
        if (!cell || cell.querySelector('[data-pf1ru-base]')) continue;
        const input = document.createElement('input'); input.type = 'number'; input.min = '0'; input.step = 'any';
        input.className = 'pf1ru-base-inline'; input.setAttribute('aria-label', fields[key][0]);
        const total = () => Number(get(item, fields[key][1])) * Number(item.system.quantity ?? 1);
        input.value = total(); cell.replaceChildren(input); bind(input, item, key, editable, total);
      }
      const summary = row.querySelector('.item-summary');
      if (summary && !summary.querySelector('.pf1ru-base-stats')) {
        const group = document.createElement('div'); group.className = 'pf1ru-base-stats';
        for (const [key, [label, path]] of Object.entries(fields)) {
          const wrap = document.createElement('label'); wrap.textContent = label;
          const input = document.createElement('input'); input.type = 'number'; input.min = '0'; input.step = 'any'; input.value = get(item, path);
          wrap.append(input); group.append(wrap); bind(input, item, key, editable);
        }
        summary.prepend(group);
      }
    }
  };
  decorate(); const observer = new MutationObserver(decorate);
  observer.observe(root, { childList: true, subtree: true }); observers.set(app, observer);
});
Hooks.on('closeActorSheet', app => { observers.get(app)?.disconnect(); observers.delete(app); });
