const MODULE = 'pf1e-ru-improvements';

function enhancementKind(item) {
  if (item?.type === 'weapon' && item.system?.properties?.dbl) return 'double';
  if (item?.type === 'equipment' && item.system?.subType === 'shield') return 'shield';
  return null;
}

function assignedSide(item, action, kind) {
  const saved = item.getFlag(MODULE, 'enhancementActions')?.[action._id];
  if (saved) return saved;
  // Actions with a pre-existing personal bonus have no implicit assignment.
  return kind === 'double' && action.enh?.value == null ? 'primary' : 'independent';
}

function inheritedBonus(item, side) {
  if (side === 'secondary') return Number(item.getFlag(MODULE, 'material')?.secondaryEnhancement) || 0;
  if (side === 'primary') return Number(item.system.enh) || 0;
  return 0;
}

export function actionEnhancement(wrapped) {
  const item = this.item;
  const kind = enhancementKind(item);
  if (!kind) return wrapped();
  const side = item.getFlag(MODULE, 'enhancementActions')?.[this.id];
  if (side !== 'secondary' && side !== 'independent' && !(side === 'primary' && kind === 'double')) return wrapped();
  // PF1 clears enh.value on equipment while preparing the action.
  const override = kind === 'shield' && side === 'secondary' ? this.data.enh?.pf1ruShieldBash : this.data.enh?.value;
  return override ?? inheritedBonus(item, side);
}

Hooks.on('renderItemActionSheet', (app, html) => {
  const action = app.action;
  const item = action?.item;
  const root = html[0] ?? html;
  if (!game.user?.isGM && item?.system?.identified === false) {
    // Cover an editor already open when the GM changes identification.
    app.options.submitOnClose = false;
    const form = root.matches("form") ? root : root.querySelector("form");
    if (form) {
      form.inert = true;
      form.textContent = "Действия можно редактировать после опознания предмета.";
    }
    return;
  }
  if (["weapon","attack"].includes(item?.type)) {
    const status = root.querySelector('input[name="nonlethal"]')?.closest(".form-group");
    if (status && !status.querySelector('[name="pf1ruHalfDamage"]')) {
      const label = document.createElement("label");
      label.className = "checkbox";
      label.innerHTML = '<input type="checkbox" name="pf1ruHalfDamage"> Половина урона';
      label.title = "Защитные взмахи. Итоговый урон делится пополам до применения защиты цели. Минимум — 1 нелетального урона.";
      const box = label.querySelector("input");
      box.checked = action.data.pf1ruHalfDamage === true;
      box.disabled = !app.isEditable;
      status.append(label);
    }
  }
  const kind = enhancementKind(item);
  if (!kind) return;
  const side = item.getFlag(MODULE, 'enhancementActions')?.[action.id];
  if (!side) return;
  let input = root.querySelector('input[name="enh.value"]');
  if (kind === 'shield' && side === 'secondary') {
    input = root.querySelector('input[name="enh.pf1ruShieldBash"]');
    if (!input) {
      const typeRow = root.querySelector('select[name="actionType"]')?.closest('.form-group');
      if (!typeRow) return;
      const row = document.createElement('div');
      row.className = 'form-group';
      row.innerHTML = '<label>Бонус усиления удара щитом</label><div class="form-fields"><input type="number" name="enh.pf1ruShieldBash" min="0" step="1" data-dtype="Number" aria-label="Бонус усиления удара щитом"></div>';
      typeRow.before(row);
      input = row.querySelector('input');
    }
    input.value = action.data.enh?.pf1ruShieldBash ?? '';
    input.disabled = !app.isEditable;
  }
  if (input) input.placeholder = String(inheritedBonus(item, side));
});

Hooks.on('setup', () => {
  if (game.system.id !== 'pf1') return;
  if (game.modules.get('lib-wrapper')?.active && globalThis.libWrapper) {
    libWrapper.register(MODULE, 'pf1.components.ItemAction.prototype.enhancementBonus', actionEnhancement, 'MIXED');
    return;
  }
  const prototype = pf1.components.ItemAction.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'enhancementBonus');
  Object.defineProperty(prototype, 'enhancementBonus', { ...descriptor, get() {
    return actionEnhancement.call(this, descriptor.get.bind(this));
  } });
});

async function chooseActions(item, kind, side, title) {
  const list = document.createElement('div');
  list.className = 'pf1ru-enhancement-action-list';
  const actions = (item.system.actions ?? []).map(action => {
    const checked = assignedSide(item, action, kind) === side;
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.defaultChecked = checked;
    const icon = document.createElement('img');
    icon.src = action.img || item.img || 'systems/pf1/icons/skills/gray_04.jpg';
    icon.alt = '';
    label.append(input, icon, document.createTextNode(action.name || item.name));
    list.append(label);
    return { id: action._id, checked };
  });
  if (!actions.length) list.textContent = 'У предмета пока нет действий.';
  const changes = await Dialog.wait({
    title, content: list.outerHTML, default: 'save',
    render: html => (html[0] ?? html).querySelector('button[data-button="save"]')?.classList.remove('default', 'bright'),
    buttons: {
      save: { label: 'Сохранить', callback: html => {
        const fields = (html[0] ?? html).querySelectorAll('input[type="checkbox"]');
        const update = {};
        actions.forEach(({ id, checked }, index) => {
          if (fields[index].checked !== checked)
            update['flags.' + MODULE + '.enhancementActions.' + id] = fields[index].checked ? side : 'independent';
        });
        return update;
      } },
      cancel: { label: 'Отмена', callback: () => null }
    }, close: () => null
  });
  if (changes && Object.keys(changes).length) await item.update(changes);
}

export function renderAttackEnhancements(item, app, root) {
  const kind = enhancementKind(item);
  if (!kind) return;
  const path = kind === 'double' ? 'system.enh' : 'system.armor.enh';
  const main = root.querySelector('input[name="' + path + '"]')?.closest('.form-group');
  if (!main || main.nextElementSibling?.classList.contains('pf1ru-secondary-enhancement')) return;
  function addPicker(row, side) {
    const title = row.querySelector('label').textContent;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pf1ru-bind-actions';
    button.textContent = 'Выбрать атаки';
    button.disabled = !app.isEditable;
    button.addEventListener('click', () => chooseActions(item, kind, side, title));
    row.querySelector('.form-fields').append(button);
  }
  const secondary = document.createElement('div');
  secondary.className = 'form-group pf1ru-secondary-enhancement';
  const title = kind === 'double' ? 'Вторичный бонус усиления' : 'Бонус усиления удара щитом';
  secondary.innerHTML = '<label></label><div class="form-fields"><input type="number" min="0" step="1"></div>';
  secondary.querySelector('label').textContent = title;
  const input = secondary.querySelector('input');
  input.setAttribute('aria-label', title);
  input.value = item.getFlag(MODULE, 'material')?.secondaryEnhancement ?? 0;
  input.disabled = !app.isEditable;
  // Do not submit a sibling form field with the pre-recalculation item price.
  input.addEventListener('change', async event => {
    event.stopPropagation();
    const value = input.value === '' ? 0 : input.valueAsNumber;
    if (!input.reportValidity() || !Number.isInteger(value)) return;
    await item.update({ ['flags.' + MODULE + '.material.secondaryEnhancement']: value });
  });
  if (kind === 'double') {
    main.querySelector('label').textContent = 'Основной бонус усиления';
    addPicker(main, 'primary');
  }
  main.after(secondary);
  addPicker(secondary, 'secondary');
}
