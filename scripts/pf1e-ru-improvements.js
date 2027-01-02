import { updateSkillJournal, skillJournalAliases, installSkillJournalCompatibility } from './skill-journal-updates.js';

const MODULE_ID = "pf1e-ru-improvements";
const RULES_PACK_ID = `${MODULE_ID}.rules`;
const SKILLS_JOURNAL_ID = "RuSkillsJournal1";
const CONDITIONS_JOURNAL_ID = "RuConditionsJrnl";
const FEAR_JOURNAL_ID = "RuFearRulesJrnl1";
const ATHLETICS_SETTING = "enableAthleticsSkill";
const FEAR_RULES_SETTING = "enableHorrorRules";
const SCROLL_ICON_PICKER_SETTING = "enableScrollIconPicker";
const CONDITION_CONTEXT_NOTES_PATCH = `${MODULE_ID}.conditionContextNotesPatched`;
const DAMAGE_REDUCTION_FORMAT_PATCH = `${MODULE_ID}.damageReductionFormatPatched`;
const ATHLETICS_SKILL_ID = "athletics";
const ATHLETICS_ACTOR_TYPES = new Set(["character", "npc"]);
const ATHLETICS_PICKER_PATCH = `${MODULE_ID}.athleticsChangePicker`;
const athleticsBuffTarget = { label: "Атлетика", category: "skill" };
const LEGACY_FEAR_CONDITION_IDS = ["shaken", "frightened", "panicked"];
const FASCINATED_CONDITION_ID = "fascinated";
const FASCINATED_CONDITION_NAME = "Заворожён";
const FASCINATED_CONDITION_PAGE_ID = "Hy0MHwpRRr5QxVj5";
const FASCINATED_CONDITION_ICON = `modules/${MODULE_ID}/assets/conditions/fascinated.png`;
const FASCINATED_CONTEXT_NOTE = "-[[4]] ко всем проверкам навыков, предпринимаемым в качестве ответных действий";
const HORRIFIED_CONDITION_ID = "pf1eRuFearHorrified";
const HELPLESS_CONDITION_ID = "helpless";
const HORRIFIED_HELPLESS_FLAG = "horrifiedHelplessManaged";
const INFINITY_ICON_HTML = '<svg class="pf1e-ru-infinity-icon" viewBox="0 0 64 32" aria-hidden="true"><path d="M4 16 C4 6 14 3 22 8 C26 10 29 14 32 16 C35 18 38 22 42 24 C50 29 60 26 60 16 C60 6 50 3 42 8 C38 10 35 14 32 16 C29 18 26 22 22 24 C14 29 4 26 4 16 Z"/></svg>';
const STANDARD_FEAR_CHANGES = [
  { formula: -2, operator: "add", subTarget: "attack", modifier: "penalty", priority: 0 },
  { formula: -2, operator: "add", subTarget: "allSavingThrows", modifier: "penalty", priority: 0 },
  { formula: -2, operator: "add", subTarget: "skills", modifier: "penalty", priority: 0 },
  { formula: -2, operator: "add", subTarget: "allChecks", modifier: "penalty", priority: 0 }
];
const FEAR_CONDITIONS = [
  {
    id: "pf1eRuFearSpooked",
    name: "Настороженность",
    englishName: "Spooked",
    pageId: "RuFearSpooked001",
    icon: `modules/${MODULE_ID}/assets/conditions/fear/spooked.svg`,
    contextNote: "-[[2]] против эффектов Ужаса",
    mechanics: {
      changes: [
        { formula: 1, operator: "add", subTarget: "init", modifier: "circumstance", priority: 0 },
        { formula: -2, operator: "add", subTarget: "skill.per", modifier: "penalty", priority: 0 }
      ]
    }
  },
  {
    id: "pf1eRuFearShaken",
    name: "Потрясение",
    englishName: "Shaken",
    pageId: "RuFearShaken0001",
    icon: `modules/${MODULE_ID}/assets/conditions/fear/shaken.svg`,
    mechanics: { changes: STANDARD_FEAR_CHANGES }
  },
  {
    id: "pf1eRuFearScared",
    name: "Трепет",
    englishName: "Scared",
    pageId: "RuFearScared0001",
    icon: `modules/${MODULE_ID}/assets/conditions/fear/scared.svg`,
    contextNote: "-[[2]] (штраф) против эффектов Ужаса",
    mechanics: { changes: STANDARD_FEAR_CHANGES }
  },
  {
    id: "pf1eRuFearFrightened",
    name: "Испуг",
    englishName: "Frightened",
    pageId: "RuFearFrightened",
    icon: `modules/${MODULE_ID}/assets/conditions/fear/frightened.svg`,
    mechanics: { changes: STANDARD_FEAR_CHANGES }
  },
  {
    id: "pf1eRuFearPanicked",
    name: "Паника",
    englishName: "Panicked",
    pageId: "RuFearPanicked01",
    icon: `modules/${MODULE_ID}/assets/conditions/fear/panicked.svg`,
    mechanics: { changes: STANDARD_FEAR_CHANGES }
  },
  {
    id: "pf1eRuFearTerrified",
    name: "Страх",
    englishName: "Terrified",
    pageId: "RuFearTerrified1",
    icon: `modules/${MODULE_ID}/assets/conditions/fear/terrified.svg`,
    mechanics: { changes: STANDARD_FEAR_CHANGES }
  },
  {
    id: "pf1eRuFearHorrified",
    name: "Оцепенение от ужаса",
    englishName: "Horrified",
    pageId: "RuFearHorrified1",
    icon: `modules/${MODULE_ID}/assets/conditions/fear/horrified.svg`,
    mechanics: {
      changes: [
        { formula: -2, operator: "add", subTarget: "ac", modifier: "penalty", priority: 0 }
      ],
      flags: ["loseDexToAC"]
    }
  }
];
const FEAR_CONDITION_IDS = FEAR_CONDITIONS.map((condition) => condition.id);
const DOM_TRANSLATION_EXCLUDED_SELECTOR = [
  "[contenteditable]",
  ".ProseMirror",
  ".tox-edit-area",
  ".mce-content-body",
  ".editor-content",
  ".journal-entry-content",
  ".journal-page-content",
  ".item[data-item-id]",
  ".tag[class*='custom']",
  ".tooltipcontent-context",
  ".pf1e-ru-user-content"
].join(", ");
const ITEM_CREATION_DIALOG_CLASSES = new Set([
  "create-consumable",
  "add-character-class",
  "apply-hit-points"
]);
const ACTOR_ROLL_DIALOG_CLASSES = new Set([
  "die-roll",
  "roll-initiative",
  "duplicate-initiative",
  "damage-roll",
  "use-attack"
]);
const DAMAGE_REDUCTION_BYPASS_GROUPS = [
  { label: "Тип физического урона", entries: [["slashing", "Режущее"], ["piercing", "Колющее"], ["bludgeoning", "Дробящее"]] },
  { label: "Материалы", entries: [["silver", "Серебро"], ["coldiron", "Холодное железо"], ["adamantine", "Адамантин"]] },
  { label: "Мировоззрение", entries: [["good", "Добро"], ["lawful", "Принципиальность"], ["evil", "Зло"], ["chaotic", "Хаос"]] },
  { label: "Магические свойства", entries: [["magic", "Магия"], ["epic", "Эпическое"]] },
  { label: "Другое", entries: [["hardness", "Твёрдость"], ["nonlethal", "Несмертельное"]] }
];
const DAMAGE_REDUCTION_BYPASS_TYPES = new Map(
  DAMAGE_REDUCTION_BYPASS_GROUPS.flatMap((group) => group.entries)
);
const newlyCreatedItemKeys = new Set();

function createAthleticsSkillData() {
  return {
    name: "Атлетика",
    ability: "str",
    rank: 0,
    mod: 0,
    rt: false,
    cs: false,
    acp: false,
    background: false,
    custom: true
  };
}

function isActiveGM() {
  if (!game.user?.isGM) return false;
  const activeGM = game.users?.activeGM;
  return !activeGM || activeGM.id === game.user.id;
}

function actorNeedsAthletics(actor) {
  if (!actor || !ATHLETICS_ACTOR_TYPES.has(actor.type)) return false;
  const skill = actor.system?.skills?.[ATHLETICS_SKILL_ID];
  return !skill || skill.acp !== false;
}

function athleticsUpdateForActor(actor) {
  const skill = actor.system?.skills?.[ATHLETICS_SKILL_ID];
  return skill
    ? { [`system.skills.${ATHLETICS_SKILL_ID}.acp`]: false }
    : { [`system.skills.${ATHLETICS_SKILL_ID}`]: createAthleticsSkillData() };
}

async function addAthleticsToActor(actor) {
  if (!actorNeedsAthletics(actor)) return false;
  await actor.update(athleticsUpdateForActor(actor));
  return true;
}

function reportAthleticsError(error) {
  console.error(`${MODULE_ID} | Не удалось добавить или обновить навык «Атлетика».`, error);
  ui.notifications?.error(game.i18n.localize("PF1ERU.Settings.Athletics.Error"));
}

async function addAthleticsToExistingActors({ notify = false } = {}) {
  if (!isActiveGM()) return 0;

  const updates = game.actors
    .filter(actorNeedsAthletics)
    .map((actor) => ({
      _id: actor.id,
      ...athleticsUpdateForActor(actor)
    }));

  if (updates.length) await Actor.updateDocuments(updates);
  if (notify) {
    const key = updates.length
      ? "PF1ERU.Settings.Athletics.Added"
      : "PF1ERU.Settings.Athletics.AlreadyAdded";
    ui.notifications?.info(game.i18n.format(key, { count: updates.length }));
  }
  return updates.length;
}

async function updateExistingAthleticsArmorPenalty() {
  if (!isActiveGM()) return 0;
  const updates = game.actors
    .filter((actor) => ATHLETICS_ACTOR_TYPES.has(actor.type)
      && actor.system?.skills?.[ATHLETICS_SKILL_ID]
      && actor.system.skills[ATHLETICS_SKILL_ID].acp !== false)
    .map((actor) => ({
      _id: actor.id,
      [`system.skills.${ATHLETICS_SKILL_ID}.acp`]: false
    }));
  if (updates.length) await Actor.updateDocuments(updates);
  return updates.length;
}

function registerAthleticsSetting() {
  game.settings.register(MODULE_ID, ATHLETICS_SETTING, {
    name: "PF1ERU.Settings.Athletics.Name",
    hint: "PF1ERU.Settings.Athletics.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: (enabled) => {
      syncAthleticsChangeTarget(enabled);
      for (const app of Object.values(ui.windows ?? {})) {
        if (isAthleticsTargetPicker(app)) app.render(false);
      }
      if (!enabled) return;
      void addAthleticsToExistingActors({ notify: true }).catch(reportAthleticsError);
    }
  });
}

function syncAthleticsChangeTarget(enabled = game.settings.get(MODULE_ID, ATHLETICS_SETTING)) {
  const config = globalThis.pf1?.config;
  const key = `skill.${ATHLETICS_SKILL_ID}`;
  for (const targets of [config?.buffTargets, config?.contextNoteTargets]) {
    if (!targets) continue;
    if (enabled) targets[key] ??= athleticsBuffTarget;
    else if (targets[key] === athleticsBuffTarget) delete targets[key];
  }
}

function isAthleticsTargetPicker(app) {
  return app.options?.classes?.includes("change-target-selector")
    || app.options?.title === "PF1.Application.ContextNoteTargetSelector.Title";
}

function installAthleticsChangePicker() {
  const prototype = globalThis.pf1?.applications?.Widget_CategorizedItemPicker?.prototype;
  if (!prototype || prototype[ATHLETICS_PICKER_PATCH]) return;
  const original = prototype.getData;
  if (typeof original !== "function") return;
  prototype.getData = function(...args) {
    const data = original.apply(this, args);
    if (!isAthleticsTargetPicker(this)) return data;
    const key = `skill.${ATHLETICS_SKILL_ID}`;
    const enabled = game.settings.get(MODULE_ID, ATHLETICS_SETTING);
    // Work on render data, preserving stored changes and the picker's original categories.
    data.items = data.items.filter(item => enabled || item.key !== key);
    data.categories = data.categories.map(category => ({ ...category }));
    if (enabled && !data.items.some(item => item.key === key)) {
      data.items.push({ key, label: athleticsBuffTarget.label, category: "skill" });
    }
    if (enabled && !data.categories.some(category => category.key === "skill")) {
      data.categories.push({ key: "skill", label: game.i18n.localize("PF1.BuffTarSpecificSkill") });
    }
    const category = data.categories.find(category => category.key === "skill");
    if (category && isRussian()) category.label = "Определённый навык";
    const locale = isRussian() ? "ru" : game.i18n.lang;
    const skills = data.items.filter(item => item.category === "skill").sort((left, right) =>
      game.i18n.localize(left.label).localeCompare(game.i18n.localize(right.label), locale, { sensitivity: "base", numeric: true })
    );
    let index = 0;
    data.items = data.items.map(item => item.category === "skill" ? skills[index++] : item);
    return data;
  };
  prototype[ATHLETICS_PICKER_PATCH] = true;
}

function registerFearRulesSetting() {
  game.settings.register(MODULE_ID, FEAR_RULES_SETTING, {
    name: "PF1ERU.Settings.HorrorRules.Name",
    hint: "PF1ERU.Settings.HorrorRules.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    requiresReload: true,
    onChange: (enabled) => {
      if (!enabled || !game.ready) return;
      installFearRulesConfiguration();
      installConditionContextNotes();
      void Promise.all([
        collectCompendiumReferences(),
        removeActiveLegacyFearConditions(),
        syncAllHorrifiedHelpless()
      ]).then(() => {
        refreshFearRuleInterfaces();
      }).catch((error) => {
        console.error(`${MODULE_ID} | Не удалось применить дополнительные правила ужаса.`, error);
      });
    }
  });
}

function registerScrollIconPickerSetting() {
  game.settings.register(MODULE_ID, SCROLL_ICON_PICKER_SETTING, {
    name: "PF1ERU.Settings.ScrollIconPicker.Name",
    hint: "PF1ERU.Settings.ScrollIconPicker.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });
}

function fearRulesEnabled() {
  try {
    return Boolean(game.settings.get(MODULE_ID, FEAR_RULES_SETTING));
  } catch (_error) {
    return false;
  }
}

function installFoundry11CompatibilityShims() {
  const jqueryPrototype = globalThis.jQuery?.fn ?? globalThis.$?.fn;
  if (jqueryPrototype && typeof jqueryPrototype.querySelector !== "function") {
    Object.defineProperty(jqueryPrototype, "querySelector", {
      configurable: true,
      enumerable: false,
      value(selector) {
        return this[0]?.querySelector?.(selector) ?? null;
      }
    });
  }

  const activeEffectPrototype = globalThis.CONFIG?.ActiveEffect?.documentClass?.prototype;
  if (!activeEffectPrototype) return;

  const compatibilityMarker = MODULE_ID + "Patched";
  const labelDescriptor = Object.getOwnPropertyDescriptor(activeEffectPrototype, "label");
  if (labelDescriptor?.get?.[compatibilityMarker]) return;
  if (labelDescriptor && labelDescriptor.configurable === false) return;

  const getLabel = function () {
    return this.name;
  };
  Object.defineProperty(getLabel, compatibilityMarker, {
    configurable: false,
    enumerable: false,
    value: true
  });
  Object.defineProperty(activeEffectPrototype, "label", {
    configurable: true,
    enumerable: labelDescriptor?.enumerable ?? false,
    get: getLabel
  });
}

function migrateHealthEstimateActiveEffectRules() {
  if (!game.modules.get("healthEstimate")?.active) return;

  let estimations;
  try {
    estimations = game.settings.get("healthEstimate", "core.estimations");
  } catch (_error) {
    return;
  }
  if (!Array.isArray(estimations)) return;

  let changed = false;
  const updated = estimations.map((estimation) => {
    const rule = estimation?.rule;
    if (typeof rule !== "string" || !rule.includes("actor.effects") || !rule.includes(".label")) {
      return estimation;
    }
    changed = true;
    return {
      ...estimation,
      rule: rule.replace(/\.label\b/g, ".name")
    };
  });
  if (!changed) return;

  if (game.healthEstimate) game.healthEstimate.estimations = updated;
  if (game.user?.isGM) {
    void game.settings.set("healthEstimate", "core.estimations", updated).catch((error) => {
      console.warn(MODULE_ID + " | Не удалось сохранить совместимую формулу Health Estimate.", error);
    });
  }
}

function actorHasFearCondition(actor, conditionId) {
  const storedCondition = actor?.system?.attributes?.conditions?.[conditionId];
  if (storedCondition === true || storedCondition === 1 || storedCondition === "true") return true;

  const statusCollections = [
    actor?.statuses,
    actor?.token?.statuses,
    actor?.token?.document?.statuses,
    actor?.prototypeToken?.statuses
  ];
  if (statusCollections.some((statuses) =>
    statuses?.has?.(conditionId) || Array.from(statuses ?? []).includes(conditionId)
  )) return true;

  return Array.from(actor?.effects ?? []).some((effect) => {
    if (effect?.disabled || effect?.suppressed) return false;
    const statuses = effect?.statuses;
    return statuses?.has?.(conditionId) || Array.from(statuses ?? []).includes(conditionId);
  });
}

function getActiveFearContextCondition(actor) {
  let activeCondition = null;
  for (const condition of FEAR_CONDITIONS) {
    if (condition.contextNote && actorHasFearCondition(actor, condition.id)) activeCondition = condition;
  }
  return activeCondition;
}

function getActiveFearContextEntry(actor) {
  const condition = getActiveFearContextCondition(actor);
  if (condition) return { contextNote: condition.contextNote, item: null };

  for (const item of Array.from(actor?.items ?? [])) {
    if (!item?.isActive) continue;
    const contextNote = Array.from(item.system?.contextNotes ?? []).find((note) => {
      const target = String(note?.subTarget ?? "");
      return /против эффектов Ужаса/i.test(note?.text ?? "")
        && ["will", "savingThrow.will", "allSavingThrows"].includes(target);
    });
    if (contextNote) return { contextNote: contextNote.text, item };
  }
  return null;
}

function fearJournalPageUuid(pageId) {
  return `Compendium.${RULES_PACK_ID}.JournalEntry.${FEAR_JOURNAL_ID}.JournalEntryPage.${pageId}`;
}

function conditionJournalPageUuid(pageId) {
  return `Compendium.${RULES_PACK_ID}.JournalEntry.${CONDITIONS_JOURNAL_ID}.JournalEntryPage.${pageId}`;
}

function installStandardConditionConfiguration() {
  const config = globalThis.pf1?.config;
  if (!config?.conditions || !config?.conditionTextures || !config?.conditionMechanics) return;

  const translatedConditions = new Map([
    ["cowering", { name: RU_OVERRIDES["PF1.CondCowering"], icon: config.conditionTextures.cowering }],
    ["squeezing", { name: RU_OVERRIDES["PF1.CondSqueezing"], icon: config.conditionTextures.squeezing }],
    [FASCINATED_CONDITION_ID, { name: FASCINATED_CONDITION_NAME, icon: FASCINATED_CONDITION_ICON }]
  ]);

  config.conditions.cowering = RU_OVERRIDES["PF1.CondCowering"];
  config.conditions.squeezing = RU_OVERRIDES["PF1.CondSqueezing"];
  config.conditions[FASCINATED_CONDITION_ID] = FASCINATED_CONDITION_NAME;
  config.conditionTextures[FASCINATED_CONDITION_ID] = FASCINATED_CONDITION_ICON;
  config.conditionMechanics[FASCINATED_CONDITION_ID] = { changes: [] };
  config.conditionCompendiumEntries ??= {};
  config.conditionCompendiumEntries[FASCINATED_CONDITION_ID] = conditionJournalPageUuid(FASCINATED_CONDITION_PAGE_ID);

  CONFIG.statusEffects ??= [];
  for (const [conditionId, condition] of translatedConditions) {
    const existing = CONFIG.statusEffects.find((effect) =>
      typeof effect !== "string" && effect?.id === conditionId
    );
    if (existing) {
      existing.label = condition.name;
      existing.name = condition.name;
      if (condition.icon) existing.icon = condition.icon;
      continue;
    }
    CONFIG.statusEffects.push({
      id: conditionId,
      label: condition.name,
      name: condition.name,
      icon: condition.icon
    });
  }
}

function installFearRulesConfiguration() {
  if (!fearRulesEnabled()) return;
  const config = globalThis.pf1?.config;
  if (!config?.conditions || !config?.conditionTextures || !config?.conditionMechanics) {
    console.error(`${MODULE_ID} | Не удалось установить дополнительные правила ужаса: конфигурация PF1 недоступна.`);
    return;
  }

  config.conditionCompendiumEntries ??= {};
  for (const legacyId of LEGACY_FEAR_CONDITION_IDS) {
    delete config.conditions[legacyId];
    delete config.conditionTextures[legacyId];
    delete config.conditionMechanics[legacyId];
    delete config.conditionCompendiumEntries[legacyId];
  }

  for (const condition of FEAR_CONDITIONS) {
    config.conditions[condition.id] = condition.name;
    config.conditionTextures[condition.id] = condition.icon;
    config.conditionMechanics[condition.id] = condition.mechanics;
    config.conditionCompendiumEntries[condition.id] = fearJournalPageUuid(condition.pageId);
  }
  config.conditionTracks.fear = [...FEAR_CONDITION_IDS];

  const removedIds = new Set([...LEGACY_FEAR_CONDITION_IDS, ...FEAR_CONDITION_IDS]);
  CONFIG.statusEffects = (CONFIG.statusEffects ?? []).filter((effect) => {
    const id = typeof effect === "string" ? null : effect?.id;
    return !removedIds.has(id);
  });
  CONFIG.statusEffects.push(...FEAR_CONDITIONS.map((condition) => ({
    id: condition.id,
    label: condition.name,
    name: condition.name,
    icon: condition.icon
  })));
}

function refreshFearRuleInterfaces() {
  for (const application of Object.values(ui.windows ?? {})) {
    const document = application?.document ?? application?.object;
    if (document instanceof Actor) application.render(false);
  }
  if (canvas?.tokens?.hud?.rendered) canvas.tokens.hud.render();
}

function installConditionContextNotes() {
  const actorPrototype = CONFIG.Actor?.documentClass?.prototype;
  const originalGetContextNotes = actorPrototype?.getContextNotes;
  if (typeof originalGetContextNotes !== "function" || actorPrototype[CONDITION_CONTEXT_NOTES_PATCH]) return;

  Object.defineProperty(actorPrototype, CONDITION_CONTEXT_NOTES_PATCH, {
    value: true,
    configurable: false,
    enumerable: false,
    writable: false
  });

  actorPrototype.getContextNotes = function pf1eRuConditionContextNotes(context) {
    const result = originalGetContextNotes.call(this, context) ?? [];
    const contextKey = context?.string ?? context;

    if (actorHasFearCondition(this, FASCINATED_CONDITION_ID)
      && /^skill\./.test(String(contextKey ?? ""))) {
      const alreadyIncluded = result.some((entry) => entry?.notes?.includes?.(FASCINATED_CONTEXT_NOTE));
      if (!alreadyIncluded) result.push({
        notes: [FASCINATED_CONTEXT_NOTE],
        item: null
      });
    }

    if (!fearRulesEnabled()) return result;
    if (contextKey !== "savingThrow.will") return result;

    const activeFearContext = getActiveFearContextEntry(this);
    if (!activeFearContext) return result;

    const alreadyIncluded = result.some((entry) =>
      entry?.notes?.some?.((note) => note === activeFearContext.contextNote)
    );
    if (!alreadyIncluded) result.push({
      notes: [activeFearContext.contextNote],
      item: activeFearContext.item
    });
    return result;
  };
}

function appendFearNoteToWillRoll(actor, rollOptions, savingThrowId) {
  if (!fearRulesEnabled() || savingThrowId !== "will") return;
  const activeFearContext = getActiveFearContextEntry(actor);
  if (!activeFearContext) return;

  rollOptions.chatTemplateData ??= {};
  const properties = rollOptions.chatTemplateData.properties ??= [];
  const existingFearProperty = properties.find((property) =>
    Array.from(property?.value ?? []).some((value) => String(value).includes("против эффектов Ужаса"))
  );
  if (existingFearProperty) {
    existingFearProperty.header = "Заметки";
    rollOptions.chatTemplateData.hasProperties = true;
    return;
  }

  const formattedNote = actor.formatContextNotes?.(
    [{ notes: [activeFearContext.contextNote], item: activeFearContext.item }],
    rollOptions.rollData
  )?.[0] ?? activeFearContext.contextNote;
  properties.push({
    header: "Заметки",
    value: [formattedNote],
    css: "pf1e-ru-fear-context-note"
  });
  rollOptions.chatTemplateData.hasProperties = true;
}

async function removeActiveLegacyFearConditions() {
  if (!fearRulesEnabled() || !isActiveGM()) return;

  for (const actor of game.actors) {
    const activeLegacyIds = LEGACY_FEAR_CONDITION_IDS.filter(
      (conditionId) => actor.system?.attributes?.conditions?.[conditionId] === true
    );
    const legacyEffects = actor.effects.filter((effect) =>
      LEGACY_FEAR_CONDITION_IDS.some((conditionId) => effect.statuses?.has?.(conditionId))
    );
    if (!activeLegacyIds.length && !legacyEffects.length) continue;

    if (activeLegacyIds.length) {
      const update = Object.fromEntries(activeLegacyIds.map((conditionId) => [
        `system.attributes.conditions.-=${conditionId}`,
        null
      ]));
      await actor.update(update);
    }
    if (legacyEffects.length) {
      await actor.deleteEmbeddedDocuments("ActiveEffect", legacyEffects.map((effect) => effect.id));
    }
  }
}

async function syncHorrifiedHelpless(actor, horrifiedActive = null) {
  if (!actor || !isActiveGM()) return;
  const active = horrifiedActive ?? (
    fearRulesEnabled() && actorHasFearCondition(actor, HORRIFIED_CONDITION_ID)
  );
  const managed = actor.getFlag?.(MODULE_ID, HORRIFIED_HELPLESS_FLAG) === true;
  const helpless = actorHasFearCondition(actor, HELPLESS_CONDITION_ID);

  if (active) {
    if (helpless) return;
    await actor.update({
      [`system.attributes.conditions.${HELPLESS_CONDITION_ID}`]: true,
      [`flags.${MODULE_ID}.${HORRIFIED_HELPLESS_FLAG}`]: true
    });
    return;
  }

  if (!managed) return;
  const update = {
    [`flags.${MODULE_ID}.-=${HORRIFIED_HELPLESS_FLAG}`]: null
  };
  if (helpless) update[`system.attributes.conditions.${HELPLESS_CONDITION_ID}`] = false;
  await actor.update(update);
}

async function syncAllHorrifiedHelpless() {
  if (!isActiveGM()) return;
  for (const actor of game.actors) {
    await syncHorrifiedHelpless(actor);
  }
}

function numberedIconOptions(folder, prefix, numbers, label) {
  return numbers.map((number) => ({
    label: `${label} ${number}`,
    img: `modules/${MODULE_ID}/assets/consumables/${folder}/${prefix}-${number}.png`
  }));
}

const CONSUMABLE_ICONS = {
  potion: [
    { label: "Зелье исцеления", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-healing-potion.webp` },
    { label: "Зелье невидимости", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-invisibility-potion.webp` },
    { label: "Огненное зелье", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-fire-resistance.webp` },
    { label: "Зелье полёта", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-flying-potion.webp` },
    { label: "Зелье истинного зрения", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-truesight-potion.webp` },
    { label: "Флакон феникса", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-phoenix-flask.webp` },
    { label: "Необычное зелье", img: `modules/${MODULE_ID}/assets/consumables/potions/pf1-unique-4.jpg` },
    { label: "Зелье дубовой кожи", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-barkskin.webp` },
    { label: "Дыхание чёрного дракона", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-black-dragon-breath.webp` },
    { label: "Шипучий эликсир", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-effervescent.webp` },
    { label: "Зелье геккона", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-gecko.webp` },
    { label: "Панацея", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-panacea.webp` },
    { label: "Зелье маскировки", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-disguise.webp` },
    { label: "Зелье быстроты", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-quickness.webp` },
    { label: "Зелье сопротивления", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-resistance.webp` },
    { label: "Уменьшающее зелье", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-shrinking.webp` },
    { label: "Зелье правды", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-truth.webp` },
    { label: "Зелье подводного дыхания", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-water-breathing.webp` },
    { label: "Кровавое вино", img: `modules/${MODULE_ID}/assets/consumables/potions/pyvo-wine-of-blood.webp` },
    ...numberedIconOptions(
      "potions",
      "pyvo-alchemical-potion",
      [4, 5, 6, 9, 10, 13, 15, 22, 25, 28, 33, 37, 39, 44, 47],
      "Алхимическое зелье"
    ),
    ...numberedIconOptions(
      "potions",
      "pyvo-alchemical-elixir",
      [1, 4, 5, 7, 8, 13, 16, 18, 19, 21, 24, 31, 34, 37, 40, 44, 47, 48, 50],
      "Алхимический эликсир"
    )
  ],
  wand: [
    { label: "Золотой жезл исцеления", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-staff-of-healing.webp` },
    { label: "Жезл жизни", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-overflowing-life.webp` },
    { label: "Магический жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-magic-wand.webp` },
    { label: "Грозовой жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-crackling-lightning.webp` },
    { label: "Огненный жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-smoldering-fireballs.webp` },
    { label: "Снежный жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-snowfields.webp` },
    { label: "Паучий жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-spider.webp` },
    { label: "Расширяющий жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-widening.webp` },
    { label: "Звёздный жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pf1-wand-star.jpg` },
    { label: "Жезл озарения", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-staff-of-illumination.webp` },
    { label: "Жезл провидения", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-staff-of-providence.webp` },
    { label: "Природный жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-verdant-staff.webp` },
    { label: "Пылающий жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-staff-of-fire.webp` },
    { label: "Некромантический жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-staff-of-necromancy.webp` },
    { label: "Жезл силы", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-staff-of-power.webp` },
    { label: "Жезл упокоения", img: `modules/${MODULE_ID}/assets/consumables/wands/pyvo-staff-of-final-rest.webp` },
    { label: "Солнечный жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/laaru-sun-staff.webp` },
    ...numberedIconOptions("wands", "pyvo-artifact", [24, 30, 33, 34, 35, 36, 38, 40], "Магический артефакт"),
    ...numberedIconOptions("wands", "pyvo-magic-staff", Array.from({ length: 50 }, (_, index) => index + 1), "Магический посох"),
    { label: "Резной огненный жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-carved-fire.webp` },
    { label: "Розовый резной жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-carved-pink.webp` },
    { label: "Каменный резной жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-carved-stone-shard.webp` },
    { label: "Жезл с синим камнем", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-gem-blue.webp` },
    { label: "Жезл с зелёным камнем", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-gem-green.webp` },
    { label: "Жезл с розовым камнем", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-gem-pink.webp` },
    { label: "Жезл с пурпурным камнем", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-gem-purple.webp` },
    { label: "Жезл с красным камнем", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-gem-red.webp` },
    { label: "Жезл с бирюзовым камнем", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-gem-teal.webp` },
    { label: "Жезл с фиолетовым камнем", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-gem-violet.webp` },
    { label: "Жезл-глаз", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-simple-eye.webp` },
    { label: "Жезл с перекрещёнными костями", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-skull-cross.webp` },
    { label: "Перьевой жезл с черепом", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-skull-feathers.webp` },
    { label: "Раздвоенный жезл с черепом", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-skull-forked.webp` },
    { label: "Рогатый жезл с черепом", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-skull-horned.webp` },
    { label: "Золотой звёздный жезл", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-star-gold.webp` },
    { label: "Жезл-тотем", img: `modules/${MODULE_ID}/assets/consumables/wands/foundry-wand-totem.webp` }
  ],
  scroll: [
    { label: "Золотой свиток с пентаграммой", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-pentagram-golden.png` },
    { label: "Фиолетовый свиток с пентаграммой", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-pentagram-violet.png` },
    { label: "Зелёный свиток с пентаграммой", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-pentagram-verdant.png` },
    { label: "Водный свиток с пентаграммой", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-pentagram-tidal.png` },
    { label: "Огненный свиток с пентаграммой", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-pentagram-burning.png` },
    { label: "Свиток с фиолетовыми шипами", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-bound-violet-thorns.png` },
    { label: "Свиток с изумрудной печатью", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-bound-emerald-seal.png` },
    { label: "Свиток с сине-белой лентой", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-bound-blue-white.webp` },
    { label: "Свиток с коричневой перевязью", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-bound-brown-tan.webp` },
    { label: "Свиток с красной печатью", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-bound-sealed-red.webp` },
    { label: "Свиток с черепом", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-bound-skull-blue.webp` },
    { label: "Коричневый свиток с рунами", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-runed-brown.webp` },
    { label: "Коричнево-фиолетовый свиток", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-runed-brown-purple.webp` },
    { label: "Белый свиток с круговым символом", img: `modules/${MODULE_ID}/assets/consumables/scrolls/scroll-symbol-circle-white.webp` }
  ]
};

let pendingConsumableIconChoice = null;

const RU_OVERRIDES = {
  "PF1.ChooseAnAction": "Выберите действие",
  "PF1.Application.ActionChooser.Title": "{actor} использует {item}",
  "PFPGA.AC.TouchShort": "Касание",
  "PFPGA.AC.FlatFootedShort": "Врасплох",
  "PF1AS.InfoMissingClass": "У этого персонажа отсутствует класс. Перейдите во вкладку «Особенности» и добавьте его.",
  "PF1AS.Abilities": "Характеристики",
  "PF1AS.AbilityScores": "Значение характеристик",
  "PF1AS.ACShort": "КБ",
  "PF1AS.FFShort": "Врасплох",
  "PF1AS.NatAC": "Естественная броня",
  "PF1AS.Levels": "уровень",
  "PF1AS.Features.MinimizeClasses": "Делает отображение классов минималистичным",
  "PF1AS.TouchShort": "Касание",
  "PF1AS.PointBuy": "Покупка",
  "PF1AS.SpellRes": "УкМ",
  "PF1AS.SpeedAndMovement": "Скорость и перемещение",
  "PF1AS.AttackBonuses": "Бонусы атаки",
  "PF1AS.BaseCombatStats": "Базовые боевые параметры",
  "PF1AS.NoFeatures": "Создайте (нажав +) или перенесите из компендиума в этот лист.",
  "PF1AS.SpecialQualities": "Особые свойства",
  "PF1AS.CombatManeuvers": "Боевые манёвры",
  "PF1AS.Level0": "Фокусы",
  "PF1AS.Level1": "1 круг",
  "PF1AS.Level2": "2 круг",
  "PF1AS.Level3": "3 круг",
  "PF1AS.Level4": "4 круг",
  "PF1AS.Level5": "5 круг",
  "PF1AS.Level6": "6 круг",
  "PF1AS.Level7": "7 круг",
  "PF1AS.Level8": "8 круг",
  "PF1AS.Level9": "9 круг",
  "PF1.AddSkill": "Добавить навык",
  "PF1AS.Skill.AddSkill": "Добавить навык",
  "PF1AS.Skill.AlwaysShow": "ВП",
  "PF1AS.Skill.AlwaysShowTooltip": "Всегда показывать на вкладке «Сводка»",
  "PF1AS.Config.Reset": "Сбросить настройки листа",
  "TOKEN.VisionLowLightMultiplier": "Множитель сумеречного зрения",
  "PF1.ACNormal": "КБ",
  "PF1.ACTouch": "Касание",
  "PF1.ACFlatFooted": "Врасплох",
  "PF1.SenseBSense": "Слепое чутьё",
  "PF1.SenseSC": "Нюх",
  "PF1.SenseSI": "Увидеть невидимое",
  "PF1.SenseSID": "Темновидение",
  "PF1.DistTouch": "Касание",
  "PF1.TouchAttackShort": "Атакует по касанию",
  "PF1.CondCowering": "В оцепенении",
  "PF1.CondSqueezing": "Протискивается",
  "PF1.CondFascinated": "Заворожён",
  "PF1.SearchFilterPlaceholder": "Поиск...",
  "PF1.ItemContainerTotalValue": "Общее богатство: {gp} ЗМ, {sp} СМ, {cp} ММ",
  "PF1.ItemContainerTotalItemValue": "Общее богатство: {gp} ЗМ, {sp} СМ, {cp} ММ",
  "PF1.CurrencyGP": "ЗМ",
  "PF1.CurrencySP": "СМ",
  "PF1.CurrencyCP": "ММ",
  "PF1.Lbs": "фнт",
  "PF1.DistFtShort": "фт",
  "PF1.SpellbookName": "Название книги заклинаний",
  "PF1.DomainSlotValue": "Слоты под Сферу/Школу",
  "PF1.Psychic": "Экстрасенсорные заклинания",
  "PF1.Spellcasting.Type.Psychic": "Экстрасенсорный",
  "PF1.SpellBookPrimary": "Основное",
  "PF1.SpellBookSecondary": "Вторичное",
  "PF1.SpellBookTertiary": "Третичное",
  "PF1.SpellBookSpelllike": "Псевдозаклинания",
  "PF1.Defense": "Защита",
  "PF1.TooltipConfigName": "Настройка всплывающей подсказки токена",
  "PF1.Save": "Сохранить",
  "PF1.BaseDice": "Натуральная кость",
  "PF1.SkillCheck": "Проверка навыка {skill}",
  "PF1.CreateItemForSpell": "Создать предмет для {name}",
  "PF1.CreateItemNamePlaceholder": "Жезл, Свиток или Зелье",
  "PF1.CreateItemWandOf": "Жезл {name}",
  "PF1.CreateItemScrollOf": "Свиток {name}",
  "PF1.CreateItemPotionOf": "Зелье {name}",
  "PF1.Drink": "Использовать",
  "PF1.WeaponDetails": "Подробности оружия",
  "PF1.Resizing": "Подогнать",
  "PF1.BaseTypes.Label": "Тип снаряжения",
  "PF1.BaseTypes.Description": "Для способностей, которые работают на определённые типы оружия, например, черта Уверенное владение оружием.",
  "PF1.WeaponGroups": "Группы оружия",
  "PF1.WeaponPropAutomatic": "Автоматическое",
  "PF1.WeaponPropScatter": "Рассеивающее",
  "PF1.WeaponPropSpecial": "Особое",
  "PF1.Identifier": "Идентификатор",
  "PF1.Ammunition": "Боеприпасы",
  "PF1.UsesAmmo": "использовать Боеприпасы",
  "PF1.EnhancementBonusOverride": "Учитывать бонус усиления",
  "PF1.CreateSpellbook": "Создать книгу заклинаний",
  "PF1.LinkHelpClassAssociations": "Предметы, привязанные к классу, автоматически добавляются персонажу при достижении соответствующего уровня класса. В отличие от других типов привязки предметов, для этой привязки необходимо использовать предметы из библиотеки.",
  "PF1.EditSkill": "Редактирование навыка",
  "PF1.TraitType": "Тип штриха",
  "PF1.Trait.Combat": "Боевой",
  "PF1.Trait.Magic": "Магический",
  "PF1.Trait.Faith": "Веры",
  "PF1.Trait.Social": "Социальный",
  "PF1.Trait.Campaign": "Кампании",
  "PF1.Trait.Cosmic": "Небесный",
  "PF1.Trait.Equipment": "Снаряжения",
  "PF1.Trait.Exemplar": "Образцовый",
  "PF1.Trait.Faction": "Фракции",
  "PF1.Trait.Family": "Семьи",
  "PF1.Trait.Mount": "Скакуна",
  "PF1.Trait.Race": "Народа",
  "PF1.Trait.Region": "Региона",
  "PF1.Trait.Religion": "Религии",
  "PF1.Trait.Drawback": "Недостаток",
  "PF1.DC": "СЛ",
  "PF1.DCThreshold": "СЛ {threshold}",
  "PF1.Normal": "Обычный бросок",
  "PF1.DCFormula": "Формула СЛ",
  "PF1.Undefined": "Не определён",
  "PF1.Precision": "Точный",
  "PF1.DamageTypeUntyped": "Без типа",
  "PF1.DamageTypeCategory.physical": "Физический",
  "PF1.DamageTypeCategory.energy": "Энергия",
  "PF1.DamageTypeCategory.misc": "Прочее",
  "PF1.DamageModifiers": "Модификаторы урона",
  "PF1.ProficientAttack": "Умение обращаться",
  "PF1.ProficienciesGranted": "Предоставляет умение в обращении",
  "PF1.DescriptorPlural": "Дескрипторы",
  "PF1.SpellComponentThought": "Мысленный",
  "PF1.SpellComponentEmotion": "Эмоциональный",
  "PF1.SpellComponentKeys.Verbal": "С",
  "PF1.SpellComponentKeys.Somatic": "Ж",
  "PF1.SpellComponentKeys.Thought": "М",
  "PF1.SpellComponentKeys.Emotion": "Э",
  "PF1.SpellComponentKeys.Material": "Р",
  "PF1.SpellComponentKeys.Focus": "Ф",
  "PF1.SpellComponentKeys.DivineFocus": "СФ",
  "PF1.Preparation": "Подготовка",
  "PF1.Offsets": "Смещения",
  "PF1.CastsPerDayUsedFormula": "Формула подсчёта заклинаний в день",
  "PF1.DCOffsetFormula": "Формула смещения СЛ",
  "PF1.ChargeCostFormula": "Формула использования зарядов",
  "PF1.PricePerCharge": "Цена за заряд",
  "PF1.RechargeFormula": "Формула перезарядки",
  "PF1.IdentifyDC": "СЛ Опознания",
  "PF1.IdentifyDCNumber": "СЛ Опознания {dc}",
  "PF1.CustomHitDice": "Настроить КЗ",
  "PF1.CustomHitDiceHint": "Вставьте формулу, например floor(@item.level / 2)",
  "PF1.HitPoints": "Пункты здоровья",
  "PF1.LevelUpForm_Health": "Здоровье",
  "PF1.LevelUp.Label": "Поднять уровень",
  "PF1.LevelUp.AbilityScore.Label": "Значение характеристик",
  "PF1.LevelUp.AbilityScore.PointsLeft": "Очков осталось: {value}",
  "PF1.SavingThrowButtonLabelGMSensitive": "Испытание {save}",
  "PF1.LevelUpForm_Health_Manual": "Вручную",
  "PF1.LevelUp.Summary.Label": "Итог",
  "PF1.LevelUp.Chat.Header": "Итоги повышения уровня",
  "PF1.LevelUp.Chat.Health.Header": "Здоровье",
  "PF1.LevelUp.Chat.Health.Manual": "Пункты здоровья вручную: {add}",
  "PF1.LevelUp.Chat.FC.Header": "Бонус предпочитаемого класса",
  "PF1.LevelUp.Chat.AbilityScore.Header": "Повышение характеристик",
  "PF1.LevelUp.Chat.Extra.Header": "Дополнительно",
  "PF1.LevelUp.Health.Roll.Desc":
    "Количество пунктов здоровья, получаемых на этом уровне, будет определено броском кости здоровья вашего класса.",
  "PF1.LevelUp.Health.Manual.Desc": "Вы сами определите, сколько пунктов здоровья получите на этом уровне.",
  "PF1.LevelUp.FC.Label": "Бонус предпочитаемого класса",
  "PF1.LevelUp.FC.HP.Desc":
    "В качестве бонуса предпочитаемого класса на этом уровне вы получите 1 пункт здоровья.",
  "PF1.LevelUp.FC.Skill.Desc":
    "В качестве бонуса предпочитаемого класса на этом уровне вы получите 1 пункт навыка, который сможете распределить по своему усмотрению.",
  "PF1.LevelUp.FC.Alt.Desc":
    "В качестве бонуса предпочитаемого класса на этом уровне вы получите особый бонус, зависящий от сочетания вашей расы и класса.",
  "PF1.FavouredClassBonus.Label": "Бонус предпочитаемого класса",
  "PF1.FavouredClassBonus.HP": "Пункт здоровья",
  "PF1.FavouredClassBonus.Skill": "Пункт навыка",
  "PF1.FavouredClassBonus.Alt": "Альтернативный бонус",
  "PF1.Info.AddClassDialog": "Чтобы пропустить это окно, зажмите Shift.",
  "PF1.Info.AddClassDialog_Desc":
    "Нажмите «Обычный», чтобы открыть короткий мастер настройки, или «Без изменений», чтобы добавить класс без каких-либо правок.",
  "PF1.Raw": "Без изменений",
  "PF1.Spellcasting.Progression.Label": "Развитие",
  "PF1.Spellcasting.Type.Label": "Тип заклинания",
  "PF1.Spellcasting.Type.Arcane": "Мистический",
  "PF1.Spellcasting.Type.Divine": "Сакральный",
  "PF1.Spellcasting.Type.Alchemy": "Алхимический",
  "PF1.AutoSpellClassLevelOffset.Formula": "Модификации уровня заклинателя",
  "PF1.AutoSpellClassLevelOffset.InfoBox":
    "Если у вас есть престиж-класс, который изменяет ваш уровень заклинателя, добавьте его сюда (например @classes.mysticTheurge.level)",
  "PF1.SpellMaterialDescription": "Описание материального компонента",
  "PF1.SpellMaterialValue": "Стоимость материального компонента",
  "PF1.LearnMoreSpell": "Вы можете изучить ещё 1 заклинание",
  "PF1.LearnMoreSpells": "Вы можете изучить ещё {quantity} заклинаний",
  "PF1.SpellScoreTooLow": "Значение вашей характеристики слишком низкое, чтобы творить заклинания этого круга.",
  "PF1.LevelUp.Chat.Extra.NewFeat": "У вас есть новая черта на выбор",
  "PF1.LevelUp.Chat.Extra.NewFeats": "У вас есть новые черты на выбор: {newValue}",
  "PF1.AttackWith": "Атаковать с помощью: {name}",
  "PF1.AttackWithSpell": "Сотворить заклинание: {name}",
  "PF1.AbilityTest": "Проверка характеристики {ability}",
  "PF1.TakeX": "Взять {number}",
  "PF1.InitiativeCheck": "{name}: Проверка инициативы",
  "PF1.Roll": "Бросок",
  "PF1.SavingThrow": "Испытание",
  "PF1.SavingThrowRoll": "Испытание {save}",
  "PF1.Application.DamageResistanceSelector.DRTitle": "Выбор снижения урона",
  "PF1.Application.DamageResistanceSelector.ERTitle": "Выбор невосприимчивости к энергии",
  "PF1.Application.DamageResistanceSelector.DamageAmount": "Количество",
  "PF1.Application.DamageResistanceSelector.Bypassed": "Преодолевает",
  "PF1.Application.DamageResistanceSelector.Resisted": "Против",
  "PF1.Application.DamageResistanceSelector.TypeNothing": "Ничего",
  "PF1.Application.DamageResistanceSelector.CombinationType": "Условие",
  "PF1.Application.DamageResistanceSelector.CombinationOr": "или",
  "PF1.Application.DamageResistanceSelector.CombinationAnd": "и",
  "PF1.Application.DamageResistanceSelector.CombinationFormattedOr": "{type1} или {type2}",
  "PF1.Application.DamageResistanceSelector.CombinationFormattedAnd": "{type1} и {type2}",
  "PF1.Application.EntrySelector.Title": "Выбор записи",
  "PF1.Application.ChangeTargetSelector.Title": "Выбрать цель изменения",
  "PF1.Application.TraitSelector.CustomHint": "Несколько значений можно разделить точкой с запятой (;).",
  "PF1.AddEntry": "Добавить запись",
  "PF1.Operator": "Условие",
  "PF1.CondTypeDeathEffects": "Эффекты смерти",
  "PF1.Info.NotFunctioning": "В настоящее время система не использует эту функцию.",
  "PF1.LanguageAndroffan": "Андроффан",
  "PF1.LanguagePolyglot": "Полиглот",
  "PF1.LanguageTelepathy": "Телепатия",
  "PF1.SkillFly": "Полёт",
  "PF1.Notes": "Заметки",
  "PF1.NewItem": "Новый {type}",
  "PF1.WeaponGroupAxes": "Топоры",
  "PF1.WeaponGroupBladesHeavy": "Тяжёлые клинки",
  "PF1.WeaponGroupBladesLight": "Лёгкие клинки",
  "PF1.WeaponGroupBows": "Луки",
  "PF1.WeaponGroupClose": "Тычковое",
  "PF1.WeaponGroupCrossbows": "Арбалеты",
  "PF1.WeaponGroupDouble": "Двустороннее",
  "PF1.WeaponGroupFirearms": "Огнестрельное",
  "PF1.WeaponGroupFlails": "Гибкое",
  "PF1.WeaponGroupHammers": "Молоты",
  "PF1.WeaponGroupMonk": "Монашеское",
  "PF1.WeaponGroupNatural": "Естественное",
  "PF1.WeaponGroupPolearms": "Древковое",
  "PF1.WeaponGroupSiegeEngines": "Осадное",
  "PF1.WeaponGroupSpears": "Копья",
  "PF1.WeaponGroupThrown": "Метательное",
  "PF1.WeaponGroupTribal": "Племенное",
  "PF1.LinkHelpChildren": "Связанные дочерние предметы удаляются из актёра при удалении родительского предмета связи (этого предмета).",
  "PF1.LinkHelpCharges": "Связанные предметы наследуют и совместно используют заряды родительского предмета связи (этого предмета).",
  "PF1.DeleteItem": "Удалить предмет",
  "PF1.DeleteItemTitle": "Удалить предмет: {name}",
  "PF1.ScriptCalls.Name": "Вызовы скриптов",
  "PF1.ScriptCalls.NewName": "Новый вызов скрипта",
  "PF1.ScriptCalls.Create": "Создать встроенный вызов скрипта",
  "PF1.ScriptCalls.Use.Name": "Использование",
  "PF1.ScriptCalls.Use.Info": "Вызывается, когда предмет был «использован» — например, при атаке, выпивании зелья и т. п. Содержит дополнительную переменную `attacks` — массив бросков атаки этого действия, если они есть.",
  "PF1.ScriptCalls.Equip.Name": "Экипировка",
  "PF1.ScriptCalls.Equip.Info": "Вызывается, когда предмет экипируют или снимают. Содержит дополнительную переменную `equipped`, принимающую значение `true` или `false`.",
  "PF1.ScriptCalls.Toggle.Name": "Переключение",
  "PF1.ScriptCalls.Toggle.Info": "Вызывается при включении или отключении элемента. Содержит дополнительную переменную `state`, принимающую значение `true` или `false`.",
  "PF1.ScriptCalls.ChangeQuantity.Name": "Изменение количества",
  "PF1.ScriptCalls.ChangeQuantity.Info": "Вызывается при изменении количества предмета. Содержит дополнительные переменные `quantity.previous` и `quantity.new`, обе из которых являются числами.",
  "PF1.ScriptCalls.ChangeLevel.Name": "Изменение уровня",
  "PF1.ScriptCalls.ChangeLevel.Info": "Вызывается при изменении уровня элемента. Содержит дополнительные переменные `quantity.previous` и `quantity.new`; обе имеют числовое значение.",
  "PF1.Hidden": "Скрыто",
  "PF1.ActivationTypeNonaction": "Не требует действия",
  "PF1.ActivationTypeAoO": "Внеочередная атака",
  "PF1.TimeTurn": "Ход",
  "PF1.AmmunitionSubtype": "Тип боеприпаса",
  "PF1.AmmoTypeArrow": "Стрела",
  "PF1.AmmoTypeBolt": "Арбалетный болт",
  "PF1.AmmoTypeRepeatingBolt": "Арбалетный болт (многозарядный)",
  "PF1.AmmoTypeBulletSling": "Ядро",
  "PF1.AmmoTypeBulletGun": "Пуля",
  "PF1.AmmoTypeBulletDragoon": "Пуля (Драгунское огнестрельное оружие)",
  "PF1.AmmoTypeDart": "Дротик",
  "PF1.AmmoTypeSiege": "Осадный боеприпас",
  "PF1.BonusModifierHaste": "Ускорение",
  "PF1.Haste": "Ускорение",
  "PF1.BuffTarUntrainedSkills": "Навыки без изучения",
  "PF1.BuffTarSpecificSkill": "Определённый навык",
  "PF1.Application.ContextNoteTargetSelector.Title": "Выбрать цель ситуативных примечаний",
  "PF1.CarryStrength": "Силу переноски",
  "PF1.CarryMultiplier": "Модификатор переноски",
  "PF1.GiveItem": "Передать предмет актёру",
  "PF1.SecondaryAttackAbilityMultiplier": "Модификатор урона вспомогательной атаки",
  "PF1.SecondaryAttackModifier": "Бонус вспомогательной атаки",
  "PF1.SplitItem": "Разделить предмет",
  "PF1.Dialog.SplitItem.Title": "Разделить предмет: {name}",
  "PF1.Dialog.SplitItem.Desc": "Укажите количество, которое нужно отделить.",
  "PF1.Split": "Разделить",
  "PF1.Abundant": "Обильные",
  "PF1.AbundantDesc": "Не уменьшать количество этих боеприпасов при использовании.",
  "PF1.ItemContainerSellValue": "Цена продажи: {gp} ЗМ, {sp} СМ, {cp} ММ",
  "PF1.Sheet.Container": "Контейнер",
  "ITEM.TypeContainer": "Контейнер"
};

const EXACT_RENDERED_TRANSLATIONS = {
  Use: "Использование",
  Equip: "Экипировка",
  Toggle: "Переключение",
  "Change Level": "Изменение уровня",
  "Called when the item has been enabled or disabled. Has the extra variable `state`, which is either `true` or `false`.":
    "Вызывается при включении или отключении элемента. Содержит дополнительную переменную `state`, принимающую значение `true` или `false`.",
  "Called when the level of the item has been changed. Has the extra variables `quantity.previous` and `quantity.new`, which are both numbers.":
    "Вызывается при изменении уровня элемента. Содержит дополнительные переменные `quantity.previous` и `quantity.new`; обе имеют числовое значение.",
  "You can hold Shift to bypass this dialog.": "Чтобы пропустить это окно, зажмите Shift.",
  "Your hit points for this level will be rolled for based on the size of your hit die.":
    "Количество пунктов здоровья, получаемых на этом уровне, будет определено броском кости здоровья вашего класса.",
  "You will decide how many hit points you gain for this level.":
    "Вы сами определите, сколько пунктов здоровья получите на этом уровне.",
  "Favoured Class Bonus": "Бонус предпочитаемого класса",
  "You will gain a single hit point as your favoured class bonus for this level.":
    "В качестве бонуса предпочитаемого класса на этом уровне вы получите 1 пункт здоровья.",
  "You will gain a single skill rank to freely spend as your favoured class bonus for this level.":
    "В качестве бонуса предпочитаемого класса на этом уровне вы получите 1 пункт навыка, который сможете распределить по своему усмотрению.",
  "You will gain something specific for your class and race combination as your favoured class bonus for this level.":
    "В качестве бонуса предпочитаемого класса на этом уровне вы получите особый бонус, зависящий от сочетания вашей расы и класса.",
  "Needed concentration rolls": "СЛ проверок концентрации",
  Defensive: "Оборонительное сотворение",
  "Vigorous Motion": "Тряска",
  "Violent Motion": "Сильная тряска",
  "Extremely Violent Motion": "Очень сильная тряска",
  "High wind carrying blinding rain/sleet": "Сильный ветер со снегом и дождём",
  "Wind-driven hail/dust/debris": "Сильный ветер с градом",
  "Always succeeds": "Всегда успешно",
  "You cannot cast spells of this level because your ability score is not high enough":
    "Вы не можете применять заклинания этого круга, поскольку значение вашей характеристики недостаточно высоко",
  "You have 1 new feat to choose": "У вас есть новая черта на выбор",
  "Pressing Normal opens a short wizard, while pressing Raw will add the class without any alterations.":
    "Нажмите «Обычный», чтобы открыть короткий мастер настройки, или «Без изменений», чтобы добавить класс без каких-либо правок.",
  "Damage Reduction Selection": "Выбор снижения урона",
  "Energy Resistance Selection": "Выбор невосприимчивости к энергии",
  Amount: "Количество",
  "Bypassed by": "Преодолевает",
  Against: "Против",
  Operator: "Условие",
  or: "или",
  and: "и",
  Nothing: "Никакое",
  "Add Entry": "Добавить запись",
  "Add Entary": "Добавить запись",
  "Entry Selector": "Выбор записи",
  "Death Effects": "Эффекты смерти",
  "You can separate distinct entries with semicolon (;).": "Несколько значений можно разделить точкой с запятой (;).",
  "The system (currently) doesn't use this feature": "В настоящее время система не использует эту функцию.",
  Androffan: "Андроффан",
  "Полет": "Полёт",
  Notes: "Заметки",
  Roll: "Бросок",
  "Linked children are deleted from the actor when the link parent (this item) is deleted.":
    "Связанные дочерние предметы удаляются из актёра при удалении родительского предмета связи (этого предмета).",
  "Linked items inherit and share the charges from the link parent (this item).":
    "Связанные предметы наследуют и совместно используют заряды родительского предмета связи (этого предмета).",
  "Delete Item": "Удалить предмет",
  "Script Calls": "Вызовы скриптов",
  "New Script Call": "Новый вызов скрипта",
  "Change Quantity": "Изменение количества",
  Hidden: "Скрыто",
  "Create embedded script call": "Создать встроенный вызов скрипта",
  Nonaction: "Не требует действия",
  "Attack of Opportunity": "Внеочередная атака",
  Turn: "Ход",
  "Ammunition Subtype": "Тип боеприпаса",
  Arrow: "Стрела",
  Bolt: "Арбалетный болт",
  "Bolt (Repeating)": "Арбалетный болт (многозарядный)",
  "Bullet (Sling)": "Ядро",
  "Bullet (Firearm)": "Пуля",
  "Bullet (Dragoon Firearm)": "Пуля (Драгунское огнестрельное оружие)",
  Dart: "Дротик",
  Siege: "Осадный боеприпас",
  Haste: "Ускорение",
  "Select change target": "Выбрать цель изменения",
  "Untrained Skills": "Навыки без изучения",
  "Carry Strength": "Силу переноски",
  "Carry Strenght": "Силу переноски",
  "Carry Multiplier": "Модификатор переноски",
  Defense: "Защита",
  Defence: "Защита",
  "Give item to actor": "Передать предмет актёру",
  "Split Item": "Разделить предмет",
  "Input the number to split off.": "Укажите количество, которое нужно отделить.",
  Split: "Разделить",
  Abundant: "Обильные",
  "Never remove this ammunition when used.": "Не уменьшать количество этих боеприпасов при использовании.",
  Container: "Контейнер",
  Axes: "Топоры",
  "Blades, Heavy": "Тяжёлые клинки",
  "Blades, Light": "Лёгкие клинки",
  Bows: "Луки",
  Close: "Тычковое",
  Crossbows: "Арбалеты",
  Double: "Двустороннее",
  Firearms: "Огнестрельное",
  Flails: "Гибкое",
  Hammers: "Молоты",
  Monk: "Монашеское",
  Natural: "Естественное",
  Polearms: "Древковое",
  "Siege Engines": "Осадное",
  Spears: "Копья",
  Thrown: "Метательное",
  Tribal: "Племенное"
};

const journalReferences = {
  conditions: new Map(),
  skills: new Map()
};

const CONDITION_REFERENCE_ALIASES = {
  pf1_blind: "Blinded",
  "Ослеп": "Blinded",
  "Слепота": "Blinded",
  pf1_deaf: "Deafened",
  "Оглох": "Deafened",
  "Глухота": "Deafened",
  pf1_sleep: "Helpless",
  "Сон": "Helpless",
  "Беспомощен": "Helpless",
  "Беспомощность": "Helpless"
};

function isRussian() {
  const configuredLanguage = game.settings?.get?.("core", "language");
  const documentLanguage = document.documentElement.lang;
  return game.i18n?.lang === "ru"
    || configuredLanguage === "ru"
    || documentLanguage === "ru"
    || documentLanguage.startsWith("ru-");
}

function setTranslation(path, value) {
  foundry.utils.setProperty(game.i18n.translations, path, value);
}

function applyRussianTranslations() {
  if (!isRussian()) return;
  for (const [path, value] of Object.entries(RU_OVERRIDES)) setTranslation(path, value);
  refreshLocalizedPf1Config();
  installStandardConditionConfiguration();
}

function installSpellComponentAbbreviations() {
  const prototype = CONFIG.Item.documentClasses?.spell?.prototype;
  const originalGetLabels = prototype?.getLabels;
  if (!prototype || typeof originalGetLabels !== "function" || originalGetLabels.__pf1eRuComponents) return;

  const localizedGetLabels = function (...args) {
    const labels = originalGetLabels.apply(this, args);
    labels.components = this.getSpellComponents()
      .map((component) => {
        const value = String(component ?? "");
        return value.startsWith(RU_OVERRIDES["PF1.SpellComponentKeys.DivineFocus"])
          ? RU_OVERRIDES["PF1.SpellComponentKeys.DivineFocus"]
          : value[0] ?? "";
      })
      .filter(Boolean)
      .join(" ");
    return labels;
  };

  localizedGetLabels.__pf1eRuComponents = true;
  prototype.getLabels = localizedGetLabels;
}

function refreshLocalizedPf1Config() {
  if (!globalThis.pf1?.config) return;

  const entries = [
    ...Object.keys(pf1.config.traitTypes ?? {})
      .map(key => [pf1.config.traitTypes, key, "PF1.Trait." + key.charAt(0).toUpperCase() + key.slice(1)])
      .filter(([, , path]) => Object.hasOwn(RU_OVERRIDES, path)),
    [pf1.config.weaponGroups, "axes", "PF1.WeaponGroupAxes"],
    [pf1.config.weaponGroups, "bladesHeavy", "PF1.WeaponGroupBladesHeavy"],
    [pf1.config.weaponGroups, "bladesLight", "PF1.WeaponGroupBladesLight"],
    [pf1.config.weaponGroups, "bows", "PF1.WeaponGroupBows"],
    [pf1.config.weaponGroups, "close", "PF1.WeaponGroupClose"],
    [pf1.config.weaponGroups, "crossbows", "PF1.WeaponGroupCrossbows"],
    [pf1.config.weaponGroups, "double", "PF1.WeaponGroupDouble"],
    [pf1.config.weaponGroups, "firearms", "PF1.WeaponGroupFirearms"],
    [pf1.config.weaponGroups, "flails", "PF1.WeaponGroupFlails"],
    [pf1.config.weaponGroups, "hammers", "PF1.WeaponGroupHammers"],
    [pf1.config.weaponGroups, "monk", "PF1.WeaponGroupMonk"],
    [pf1.config.weaponGroups, "natural", "PF1.WeaponGroupNatural"],
    [pf1.config.weaponGroups, "polearms", "PF1.WeaponGroupPolearms"],
    [pf1.config.weaponGroups, "siegeEngines", "PF1.WeaponGroupSiegeEngines"],
    [pf1.config.weaponGroups, "spears", "PF1.WeaponGroupSpears"],
    [pf1.config.weaponGroups, "thrown", "PF1.WeaponGroupThrown"],
    [pf1.config.weaponGroups, "tribal", "PF1.WeaponGroupTribal"],
    [pf1.config.senses, "bse", "PF1.SenseBSense"],
    [pf1.config.senses, "si", "PF1.SenseSI"],
    [pf1.config.senses, "sid", "PF1.SenseSID"],
    [pf1.config.senses, "sc", "PF1.SenseSC"],
    [pf1.config.ammoTypes, "arrow", "PF1.AmmoTypeArrow"],
    [pf1.config.ammoTypes, "bolt", "PF1.AmmoTypeBolt"],
    [pf1.config.ammoTypes, "repeatingBolt", "PF1.AmmoTypeRepeatingBolt"],
    [pf1.config.ammoTypes, "slingBullet", "PF1.AmmoTypeBulletSling"],
    [pf1.config.ammoTypes, "gunBullet", "PF1.AmmoTypeBulletGun"],
    [pf1.config.ammoTypes, "dragoonBullet", "PF1.AmmoTypeBulletDragoon"],
    [pf1.config.ammoTypes, "dart", "PF1.AmmoTypeDart"],
    [pf1.config.ammoTypes, "siege", "PF1.AmmoTypeSiege"],
    [pf1.config.languages, "androffan", "PF1.LanguageAndroffan"],
    [pf1.config.languages, "polyglot", "PF1.LanguagePolyglot"],
    [pf1.config.languages, "telepathy", "PF1.LanguageTelepathy"],
    [pf1.config.skills, "fly", "PF1.SkillFly"],
    [pf1.config.bonusModifiers, "haste", "PF1.BonusModifierHaste"],
    [pf1.config.conditionTypes, "deathEffects", "PF1.CondTypeDeathEffects"],
    [pf1.config.abilityActivationTypes, "nonaction", "PF1.ActivationTypeNonaction"],
    [pf1.config.abilityActivationTypes, "aoo", "PF1.ActivationTypeAoO"],
    [pf1.config.abilityActivationTypes_unchained, "nonaction", "PF1.ActivationTypeNonaction"],
    [pf1.config.abilityActivationTypes_unchained, "aoo", "PF1.ActivationTypeAoO"],
    [pf1.config.timePeriods, "turn", "PF1.TimeTurn"]
  ];

  for (const [collection, key, translationKey] of entries) {
    if (collection && (key in collection || translationKey === "PF1.LanguageTelepathy")) {
      collection[key] = RU_OVERRIDES[translationKey];
    }
  }

  if (pf1.config.languages) {
    const sortedLanguages = Object.entries(pf1.config.languages)
      .sort(([, left], [, right]) => String(left).localeCompare(String(right), "ru"));
    for (const key of Object.keys(pf1.config.languages)) delete pf1.config.languages[key];
    Object.assign(pf1.config.languages, Object.fromEntries(sortedLanguages));
  }

  if (pf1.config.buffTargets?.unskills) pf1.config.buffTargets.unskills.label = RU_OVERRIDES["PF1.BuffTarUntrainedSkills"];
  if (pf1.config.buffTargets?.carryStr) pf1.config.buffTargets.carryStr.label = RU_OVERRIDES["PF1.CarryStrength"];
  if (pf1.config.buffTargets?.carryMult) pf1.config.buffTargets.carryMult.label = RU_OVERRIDES["PF1.CarryMultiplier"];
  if (pf1.config.buffTargetCategories?.defense) pf1.config.buffTargetCategories.defense.label = RU_OVERRIDES["PF1.Defense"];
  if (pf1.config.buffTargetCategories?.skill) pf1.config.buffTargetCategories.skill.label = RU_OVERRIDES["PF1.BuffTarSpecificSkill"];
  if (pf1.config.contextNoteCategories?.skill) pf1.config.contextNoteCategories.skill.label = RU_OVERRIDES["PF1.BuffTarSpecificSkill"];
  if (pf1.config.contextNoteCategories?.defense) pf1.config.contextNoteCategories.defense.label = RU_OVERRIDES["PF1.Defense"];
}

function russianSpellWord(quantity) {
  const value = Math.abs(Number(quantity));
  const lastTwo = value % 100;
  const last = value % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return "заклинаний";
  if (last === 1) return "заклинание";
  if (last >= 2 && last <= 4) return "заклинания";
  return "заклинаний";
}

function russianFeatPhrase(quantity) {
  const value = Math.abs(Number(quantity));
  const lastTwo = value % 100;
  const last = value % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return `${value} новых черт`;
  if (last === 1) return `${value} новая черта`;
  if (last >= 2 && last <= 4) return `${value} новые черты`;
  return `${value} новых черт`;
}

function russianNewItemName(typeLabel) {
  const label = String(typeLabel ?? "предмет").trim() || "предмет";
  const lowerLabel = label.charAt(0).toLocaleLowerCase("ru-RU") + label.slice(1);
  const feminine = /(?:^|\s)(?:атака|черта|добыча|раса|способность|особенность)(?:\s|$)/i.test(label);
  const neuter = /(?:^|\s)(?:оружие|снаряжение|заклинание)(?:\s|$)/i.test(label);
  const adjective = feminine ? "Новая" : neuter ? "Новое" : "Новый";
  return `${adjective} ${lowerLabel}`;
}

function installPluralFormatting() {
  if (game.i18n.__pf1eRuImprovementsFormat) return;
  const original = game.i18n.format.bind(game.i18n);

  game.i18n.format = function (stringId, data = {}) {
    if (isRussian()) {
      if (stringId === "PF1.SavingThrowButtonLabelGMSensitive") {
        return russianHiddenSaveLabel(data.save) ?? original(stringId, data);
      }
      if (stringId === "PF1.NewItem") return russianNewItemName(data.type);
      if (stringId === "PF1.LearnMoreSpell" || stringId === "PF1.LearnMoreSpells") {
        const quantity = Number(data.quantity ?? 1);
        return `Вы можете изучить ещё ${quantity} ${russianSpellWord(quantity)}`;
      }
      if (stringId === "PF1.PrepareMoreSpell" || stringId === "PF1.PrepareMoreSpells") {
        const quantity = Number(data.quantity ?? 1);
        return `Вы можете подготовить на ${quantity} ${russianSpellWord(quantity)} больше`;
      }
      if (stringId === "PF1.TooManySpells") {
        const quantity = Number(data.quantity ?? 0);
        const agreement = Math.abs(quantity) % 10 === 1 && Math.abs(quantity) % 100 !== 11
          ? "выходящее"
          : "выходящих";
        return `У вас ${quantity} ${russianSpellWord(quantity)}, ${agreement} за лимит`;
      }
    }
    return original(stringId, data);
  };

  game.i18n.__pf1eRuImprovementsFormat = true;
}

function russianHiddenSaveLabel(save) {
  const name = {
    fort: "Стойкости", fortitude: "Стойкости", стойкость: "Стойкости",
    ref: "Реакции", reflex: "Реакции", реакция: "Реакции",
    will: "Воли", воля: "Воли"
  }[String(save ?? "").trim().toLowerCase()];
  return name ? `Испытание ${name}` : null;
}

function translateHiddenSaveButtons(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  for (const button of root.querySelectorAll('[data-action="save"]')) {
    const translate = value => {
      const match = String(value ?? "").trim().match(/^(.+?)\s+Save$/i);
      return match ? russianHiddenSaveLabel(match[1]) ?? value : value;
    };
    // Also handles old messages; never replace the GM's visible label with DC.
    if (button.hasAttribute('data-gm-sensitive-inner')) {
      button.dataset.gmSensitiveInner = translate(button.dataset.gmSensitiveInner);
    }
    const label = translate(button.textContent);
    if (label !== button.textContent) button.textContent = label;
  }
}

function installModuleStyles() {
  const id = `${MODULE_ID}-styles`;
  if (document.getElementById(id)) return;
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = `modules/${MODULE_ID}/styles/pf1e-ru-improvements.css`;
  document.head.append(link);
}

function normalizeLabel(value) {
  return String(value ?? "")
    .replace(/^Навык:\s*/i, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/ё/g, "е")
    .trim()
    .toLocaleLowerCase("ru");
}

function normalizeReference(value) {
  return String(value ?? "")
    .replace(/ё/gi, "е")
    .replace(/[^a-zа-я0-9]/gi, "")
    .toLocaleLowerCase("ru");
}

async function ensureFearRulesWorldJournal() {
  if (!fearRulesEnabled()) return null;
  const existing = game.journal.find((journal) =>
    journal.getFlag(MODULE_ID, "kind") === "fear-rules-fallback"
  );
  if (existing || !isActiveGM()) return existing ?? null;

  const response = await fetch(`modules/${MODULE_ID}/data/fear-rules.json`);
  if (!response.ok) throw new Error(`Не удалось загрузить данные журнала ужаса: HTTP ${response.status}`);
  const data = await response.json();
  return JournalEntry.create({
    name: data.journalName,
    pages: data.pages.map((page, index) => ({
      name: page.name,
      type: "text",
      title: { show: true, level: 1 },
      text: { format: 1, content: page.content, markdown: "" },
      sort: (index + 1) * 100000,
      ownership: { default: -1 },
      flags: {
        [MODULE_ID]: {
          source: "Эффекты ужаса (Перевод под Пыво)",
          kind: "fear-condition",
          englishName: page.englishName,
          conditionId: page.conditionId
        }
      }
    })),
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
    flags: {
      [MODULE_ID]: {
        source: "Эффекты ужаса (Перевод под Пыво)",
        kind: "fear-rules-fallback"
      }
    }
  }, { renderSheet: false });
}

async function collectCompendiumReferences() {
  journalReferences.conditions.clear();
  journalReferences.skills.clear();

  const pack = game.packs.get(RULES_PACK_ID);
  if (!pack) {
    console.warn(`${MODULE_ID} | Компендиум русских правил не найден.`);
    return;
  }

  installSkillJournalCompatibility(pack);
  let [skillsJournal, conditionsJournal, fearJournal] = await Promise.all([
    pack.getDocument(SKILLS_JOURNAL_ID),
    pack.getDocument(CONDITIONS_JOURNAL_ID),
    fearRulesEnabled() ? pack.getDocument(FEAR_JOURNAL_ID) : Promise.resolve(null)
  ]);
  if (fearRulesEnabled() && !fearJournal) {
    fearJournal = await ensureFearRulesWorldJournal();
  }

  updateSkillJournal(skillsJournal);
  for (const page of skillsJournal?.pages ?? []) {
    for (const alias of skillJournalAliases(page.name)) journalReferences.skills.set(normalizeLabel(alias), page.uuid);
  }

  for (const page of conditionsJournal?.pages ?? []) {
    const englishName = page.getFlag(MODULE_ID, "englishName");
    if (englishName) journalReferences.conditions.set(normalizeReference(englishName), page.uuid);
    journalReferences.conditions.set(normalizeReference(page.name), page.uuid);
  }

  for (const page of fearJournal?.pages ?? []) {
    const englishName = page.getFlag(MODULE_ID, "englishName");
    const conditionId = page.getFlag(MODULE_ID, "conditionId");
    if (englishName) journalReferences.conditions.set(normalizeReference(englishName), page.uuid);
    if (conditionId) journalReferences.conditions.set(normalizeReference(conditionId), page.uuid);
    journalReferences.conditions.set(normalizeReference(page.name), page.uuid);
  }

  for (const [alias, englishName] of Object.entries(CONDITION_REFERENCE_ALIASES)) {
    const uuid = journalReferences.conditions.get(normalizeReference(englishName));
    if (uuid) journalReferences.conditions.set(normalizeReference(alias), uuid);
  }

  console.info(
    `${MODULE_ID} | Загружено страниц навыков: ${skillsJournal?.pages?.size ?? 0}; состояний: ${journalReferences.conditions.size}.`
  );
}

function pluralizeRenderedWarnings(value) {
  return value
    .replace(/You can prepare\s+(\d+)\s+more spells?/gi, (_, number) => {
      const quantity = Number(number);
      return `Вы можете подготовить на ${quantity} ${russianSpellWord(quantity)} больше`;
    })
    .replace(/You have\s+(\d+)\s+too many spells/gi, (_, number) => {
      const quantity = Number(number);
      const agreement = quantity % 10 === 1 && quantity % 100 !== 11 ? "выходящее" : "выходящих";
      return `У вас ${quantity} ${russianSpellWord(quantity)}, ${agreement} за лимит`;
    });
}

function translateText(value) {
  const exact = (() => {
    const leading = value.match(/^\s*/)?.[0] ?? "";
    const trailing = value.match(/\s*$/)?.[0] ?? "";
    const content = value.slice(leading.length, value.length - trailing.length || undefined);
    const replacement = EXACT_RENDERED_TRANSLATIONS[content];
    return replacement === undefined ? value : `${leading}${replacement}${trailing}`;
  })();

  return pluralizeRenderedWarnings(exact)
    .replace(/You can learn (\d+) more spells?/gi, (_, quantity) => {
      const count = Number(quantity);
      return `Вы можете изучить ещё ${count} ${russianSpellWord(count)}`;
    })
    .replace(/Your ability score is too low to cast spells of this level/gi,
      "Значение вашей характеристики слишком низкое, чтобы творить заклинания этого круга.")
    .replace(/You cannot cast spells of this level because your ability score is not high enough/gi,
      "Вы не можете применять заклинания этого круга, поскольку значение вашей характеристики недостаточно высоко")
    .replace(/You have (\d+) new feats? to choose/gi, (_, quantity) =>
      `У вас есть ${russianFeatPhrase(Number(quantity))} на выбор`)
    .replace(/Needed concentration rolls/gi, "СЛ проверок концентрации")
    .replace(/Extremely Violent Motion/gi, "Очень сильная тряска")
    .replace(/Violent Motion/gi, "Сильная тряска")
    .replace(/Vigorous Motion/gi, "Тряска")
    .replace(/High wind carrying blinding rain\/sleet/gi, "Сильный ветер со снегом и дождём")
    .replace(/Wind-driven hail\/dust\/debris/gi, "Сильный ветер с градом")
    .replace(/Always succeeds/gi, "Всегда успешно")
    .replace(/\bDefensive\b/gi, "Оборонительное сотворение")
    .replace(/([^\r\n]+?)\s+Ability Test\b/gi, (_, ability) => `Проверка характеристики ${ability.trim()}`)
    .replace(/\bFortitude Saving Throw\b/gi, "Испытание Стойкости")
    .replace(/\bReflex Saving Throw\b/gi, "Испытание Реакции")
    .replace(/\bWill Saving Throw\b/gi, "Испытание Воли")
    .replace(/\bSaving Throw\b/g, "Испытание")
    .replace(/\bInitiative Check\b/g, "Проверка инициативы")
    .replace(/\bTake\s+(10|20)\b/g, "Взять $1")
    .replace(/([^\r\n]+?)\s+Skill Check\b/gi, (_, skill) => `Проверка навыка ${skill.trim()}`)
    .replace(/\bBase Dice\b/g, "Натуральная кость")
    .replace(/\bCreate Item for\b/g, "Создать предмет для")
    .replace(/Wand, Scroll, or Potion/g, "Жезл, Свиток или Зелье")
    .replace(/\be\.g\./gi, "например")
    .replace(/\bSpell Res\.?(?=\s|$)/g, "УкМ")
    .replace(/\bUse Point Buy\b/g, "Покупка")
    .replace(/\bSee Invisibility\b/gi, "Увидеть невидимое")
    .replace(/\bSee in darkness\b/gi, "Темновидение")
    .replace(/\bBlindsense\b/gi, "Слепое чутьё")
    .replace(/\bScent\b/gi, "Нюх")
    .replace(/\bCowering\b/g, "В оцепенении")
    .replace(/\bSqueezing\b/g, "Протискивается")
    .replace(/\bPrecision\b/g, "Точный")
    .replace(/\bUntyped\b/g, "Без типа")
    .replace(/\bUndefined\b/g, "Не определён")
    .replace(/^(\s*)Automatic(\s*)$/g, "$1Автоматическое$2")
    .replace(/^(\s*)Scatter(\s*)$/g, "$1Рассеивающее$2")
    .replace(/^(\s*)Special(\s*)$/g, "$1Особое$2")
    .replace(/^(\s*)Primary(\s*)$/g, "$1Основное$2")
    .replace(/^(\s*)Secondary(\s*)$/g, "$1Вторичное$2")
    .replace(/^(\s*)Tertiary(\s*)$/g, "$1Третичное$2")
    .replace(/^(\s*)Spell-likes?(\s*)$/gi, "$1Псевдозаклинания$2")
    .replace(/\bIdentify DC\b/g, "СЛ Опознания")
    .replace(/\bDC Formula\b/g, "Формула СЛ")
    .replace(/формула СЛ/g, "Формула СЛ")
    .replace(/Неопределённый/g, "Не определён")
    .replace(/Очки здоровья/g, "Пункты здоровья")
    .replace(/\bDelete Item:\s*/g, "Удалить предмет: ")
    .replace(/\bSplit item:\s*/g, "Разделить предмет: ")
    .replace(/\bSell Value:\s*/g, "Цена продажи: ")
    .replace(/\bGP\b/g, "ЗМ")
    .replace(/\bSP\b/g, "СМ")
    .replace(/\bCP\b/g, "ММ")
    .replace(/Search filter(?:\.\.\.|…)/gi, "Поиск...")
    .replace(/(\d)\s*ft\.?(?=\s|$)/gi, "$1 фт.")
    .replace(/\bft\.(?=\s|$)/gi, "фт.")
    .replace(/\bft\b/gi, "фт")
    .replace(/\blbs?\b/gi, "фнт")
    .replace(/\bIb\b/g, "фнт");
}

function prepareRussianSaveRoll(_actor, rollOptions, savingThrowId) {
  if (!isRussian() || !rollOptions) return;
  const flavor = {
    fort: "Испытание Стойкости",
    ref: "Испытание Реакции",
    will: "Испытание Воли"
  }[savingThrowId];
  if (flavor) rollOptions.flavor = flavor;
}

function findSkillJournalUuid({ actor, skillId, label } = {}) {
  const candidates = [];
  if (actor && skillId) {
    try {
      const skill = actor.getSkillInfo?.(skillId);
      candidates.push(skill?.name, skill?.parentSkill?.name);
    } catch (_error) {
      // Сообщение может относиться к удалённому пользовательскому навыку.
    }

    const mainSkillId = String(skillId).split(".")[0];
    candidates.push(pf1?.config?.skills?.[mainSkillId]);
  }
  candidates.push(label);

  for (const candidate of candidates) {
    if (!candidate) continue;
    const uuid = journalReferences.skills.get(normalizeLabel(candidate));
    if (uuid) return uuid;
  }
  return null;
}

function redirectChatSkillReference(message, root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const skillId = message?.getFlag?.("pf1", "subject.skill")
    ?? foundry.utils.getProperty(message, "flags.pf1.subject.skill");
  if (!skillId) return;

  const actor = CONFIG.ChatMessage.documentClass.getSpeakerActor?.(message.speaker);
  const flavor = root.querySelector(".flavor-text")?.textContent
    ?.replace(/Проверка навыка/gi, "")
    .replace(/Skill Check/gi, "")
    .trim();
  const uuid = findSkillJournalUuid({ actor, skillId, label: flavor });
  if (!uuid) return;

  for (const anchor of root.querySelectorAll('[data-action="open-compendium-entry"]')) {
    anchor.dataset.compendiumEntry = uuid;
    anchor.dataset.documentType = "JournalEntryPage";
    anchor.title = "Открыть русское описание навыка";
    anchor.dataset.tooltip = "Открыть русское описание навыка";
  }
}

function translateActorRollFlavor(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const flavor = root.querySelector(".flavor-text");
  if (!(flavor instanceof HTMLElement)) return;

  const value = flavor.textContent ?? "";
  const translated = pluralizeRenderedWarnings(value)
    .replace(/([^\r\n]+?)\s+Ability Test\b/gi, (_, ability) => `Проверка характеристики ${ability.trim()}`)
    .replace(/\bFortitude Saving Throw\b/gi, "Испытание Стойкости")
    .replace(/\bReflex Saving Throw\b/gi, "Испытание Реакции")
    .replace(/\bWill Saving Throw\b/gi, "Испытание Воли")
    .replace(/\bSaving Throw\b/g, "Испытание")
    .replace(/\bInitiative Check\b/g, "Проверка инициативы")
    .replace(/\bTake\s+(10|20)\b/g, "Взять $1")
    .replace(/([^\r\n]+?)\s+Skill Check\b/gi, (_, skill) => `Проверка навыка ${skill.trim()}`)
    .replace(/^\s*Roll\s*$/g, "Бросок");

  if (translated !== value) flavor.textContent = translated;
}

function translateItemPropertyTags(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const selector = ".item-summary > .item-properties > .tag, .property-group .tag-list > .tag";
  const tags = [...root.querySelectorAll(selector)];
  if (root.matches(selector)) tags.unshift(root);
  for (const tag of tags) {
    // Обрабатываем только целые служебные плашки, без описаний и ссылок на предметы.
    if (tag.children.length) continue;
    const value = tag.textContent ?? "";
    let translated = value.replace(/^(\s*[+-]?\d+(?:[.,]\d+)?)\s+Enhancement\s*$/i, "$1 Усиление");
    if (/^\s*(?:Range|Дистанция)\s*:/i.test(value)) {
      translated = value.replace(/^(\s*)Range\s*:/i, "$1Дистанция:")
        .replace(/(\d+(?:[.,]\d+)?)\s*ft\b\.?/gi, "$1 фт.");
    }
    if (translated !== value) tag.textContent = translated;
  }
}

function translateChargeSourceLabel(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  for (const label of root.querySelectorAll(".form-group.uses-source > label")) {
    if (label.textContent.trim() === "Charge Source") label.textContent = "Источник зарядов";
  }
}

function translateChatMetadata(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const value = node.nodeValue ?? "";
    let translated = value
      .replace(/\bSpell Resistance\b/gi, "Устойчивость к магии")
      .replace(/\bSpell Res\.?/gi, "Устойчивость к магии")
      .replace(/УкМ(?=\s*\d)/g, "Устойчивость к магии")
      .replace(/\bDC(?=\s*\d)/gi, "СЛ");
    if (/\bRange:/i.test(translated)) {
      translated = translated
        .replace(/\bRange:/gi, "Дистанция:")
        .replace(/(\d+(?:[.,]\d+)?)\s*ft\b\.?/gi, "$1 фт.");
    }
    if (/\bRound\s+\d+\b/i.test(translated)) {
      translated = translated.replace(/\bRound\s+(\d+)\b/gi, "Раунд $1");
    }
    if (translated !== value) node.nodeValue = translated;
  }
}

function translateLevelUpForm(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  replaceExactRenderedText(root, {
    Summary: "Итог",
    Health: "Здоровье",
    Manual: "Вручную",
    "Ручной": "Вручную",
    "Favoured Class Bonus": "Бонус предпочитаемого класса",
    "Ability Score": "Значение характеристик"
  });

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    node.nodeValue = (node.nodeValue ?? "").replace(/Points remaining:\s*/gi, "Очков осталось: ").replace(
      /Manual health:\s*/gi,
      "Пункты здоровья вручную: "
    );
  }
}

function translateLevelUpReport(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const report = root.matches(".level-up") ? root : root.querySelector(".level-up");
  if (!report) return;

  const headings = {
    "Level Up Report": "Итоги повышения уровня",
    Health: "Здоровье",
    "Favoured Class Bonus": "Бонус предпочитаемого класса",
    "Ability Score Increase": "Повышение характеристик",
    Extra: "Дополнительно"
  };
  for (const heading of report.querySelectorAll("h1, h2")) {
    const replacement = headings[heading.textContent?.trim()];
    if (replacement) heading.textContent = replacement;
  }

  const walker = document.createTreeWalker(report, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    node.nodeValue = translateText((node.nodeValue ?? "").replace(
      /Manual health:\s*/gi,
      "Пункты здоровья вручную: "
    ));
  }
}

function translateTokenQuickActions(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;

  for (const icon of root.querySelectorAll(".token-quick-action > img[data-tooltip]")) {
    const tooltip = icon.getAttribute("data-tooltip") ?? "";
    const translated = tooltip
      .replace(/^Attack with:\s*/i, "Атаковать с помощью: ")
      .replace(/^Cast spell:\s*/i, "Сотворить заклинание: ");
    if (translated !== tooltip) icon.setAttribute("data-tooltip", translated);
  }

  for (const charges of root.querySelectorAll(".token-quick-action charges")) {
    const value = (charges.textContent ?? "").replace(/\s+/g, "");
    if (!/^(?:NaN|Infinity)(?:\/(?:NaN|Infinity))?$/i.test(value)) continue;
    charges.innerHTML = INFINITY_ICON_HTML;
    charges.classList.add("pf1e-ru-infinite");
    charges.setAttribute("aria-label", "Неограниченно");
    charges.setAttribute("data-tooltip", "Неограниченно");
  }
}

function processChatMessage(message, html) {
  const root = html?.[0] ?? html;
  translateHiddenSaveButtons(root);
  translateActorRollFlavor(root);
  translateChatMetadata(root);
  translateItemPropertyTags(root);
  translateLevelUpReport(root);
  translateDamageTypeVisuals(root);
  for (const label of root?.querySelectorAll?.(".property-group > label") ?? []) {
    if (label.textContent?.trim() === "Ситуативные прим.") label.textContent = "Заметки";
  }
  redirectChatSkillReference(message, root);
  renderFearContextNoteInRollTooltip(message, root);
}

function renderFearContextNoteInRollTooltip(message, root) {
  if (!fearRulesEnabled() || !(root instanceof HTMLElement)) return;
  const subject = message?.flags?.pf1?.subject ?? message?.flags?.pf1?.metadata?.subject;
  const flavor = message?.flavor ?? root.querySelector(".flavor-text")?.textContent ?? "";
  if (subject?.save !== "will" && !/Испытание\s+Воли/i.test(flavor)) return;

  const actor = message?.constructor?.getSpeakerActor?.(message.speaker)
    ?? globalThis.ChatMessage?.getSpeakerActor?.(message.speaker)
    ?? game.actors?.get?.(message?.speaker?.actor);
  const activeFearContext = getActiveFearContextEntry(actor);
  if (!activeFearContext) return;

  const tooltip = root.querySelector(".dice-tooltip");
  if (!tooltip || tooltip.querySelector(":scope > .pf1e-ru-fear-tooltip-note")) return;
  const noteText = activeFearContext.contextNote
    .replace(/-\[\[(\d+)\]\]/, "−$1")
    .replace(/\s*\(штраф\)\s*/i, " ")
    .trim();
  const note = document.createElement("div");
  note.className = "pf1e-ru-fear-tooltip-note";
  note.innerHTML = `<strong>Заметки:</strong><span>${noteText}</span>`;
  tooltip.append(note);
}

function renderFearContextNoteInWillSheetTooltip(_app, root) {
  if (!(root instanceof HTMLElement)) return;
  // Ранее модуль добавлял примечание ужаса внутрь системной подсказки Воли.
  // Стили PF1 делали этот текст белым, и после раскрытия он оставался виден
  // поверх светлого листа. Само примечание уже выводится в карточке броска,
  // поэтому здесь достаточно удалить старую визуальную вставку.
  root.querySelectorAll(".pf1e-ru-fear-will-note").forEach((element) => element.remove());
}

function prepareRussianSkillRoll(actor, rollOptions, skillId) {
  if (!isRussian()) return;
  appendFascinatedNoteToSkillRoll(actor, rollOptions);
  const uuid = findSkillJournalUuid({ actor, skillId });
  if (!uuid) return;
  rollOptions.compendium = { entry: uuid, type: "JournalEntryPage" };
}

function appendFascinatedNoteToSkillRoll(actor, rollOptions) {
  if (!actorHasFearCondition(actor, FASCINATED_CONDITION_ID)) return;

  rollOptions.chatTemplateData ??= {};
  const properties = rollOptions.chatTemplateData.properties ??= [];
  const alreadyIncluded = properties.some((property) =>
    Array.from(property?.value ?? []).some((value) =>
      /проверкам навыков.*ответных действий/i.test(String(value))
    )
  );
  if (alreadyIncluded) {
    rollOptions.chatTemplateData.hasProperties = true;
    return;
  }

  const formattedNote = actor.formatContextNotes?.(
    [{ notes: [FASCINATED_CONTEXT_NOTE], item: null }],
    rollOptions.rollData
  )?.[0] ?? FASCINATED_CONTEXT_NOTE;
  properties.push({
    header: game.i18n.localize("PF1.Notes"),
    value: [formattedNote],
    css: "pf1e-ru-fascinated-context-note"
  });
  rollOptions.chatTemplateData.hasProperties = true;
}

function processRenderedChatMessages() {
  for (const root of document.querySelectorAll("#chat-log .message[data-message-id]")) {
    const message = game.messages.get(root.dataset.messageId);
    if (message) processChatMessage(message, root);
  }
}

function isItemCreationDialog(app, root) {
  if (!(root instanceof HTMLElement)) return false;
  const classes = Array.from(app?.options?.classes ?? []);
  if (classes.some((className) => ITEM_CREATION_DIALOG_CLASSES.has(className))) return true;

  const appElement = app?.element?.[0] ?? app?.element;
  const dialogRoot = appElement instanceof HTMLElement ? appElement : root;
  const selector = Array.from(ITEM_CREATION_DIALOG_CLASSES, (className) => `.${className}`).join(", ");
  if (dialogRoot.matches(selector) || dialogRoot.querySelector(selector)) return true;

  const constructorName = String(app?.constructor?.name ?? "");
  const documentName = app?.options?.documentName
    ?? app?.documentName
    ?? app?.object?.documentName;
  return documentName === "Item" && /create/i.test(constructorName);
}

function isActorRollDialog(app, root) {
  if (!(root instanceof HTMLElement)) return false;
  const classes = Array.from(app?.options?.classes ?? []);
  if (classes.some((className) => ACTOR_ROLL_DIALOG_CLASSES.has(className))) return true;

  const appElement = app?.element?.[0] ?? app?.element;
  const dialogRoot = appElement instanceof HTMLElement ? appElement : root;
  const selector = Array.from(ACTOR_ROLL_DIALOG_CLASSES, (className) => `.${className}`).join(", ");
  return dialogRoot.matches(selector) || Boolean(dialogRoot.querySelector(selector));
}

function itemTrackingKey(item) {
  return item?.uuid ?? item?.id ?? null;
}

function rememberNewlyCreatedItem(item, userId) {
  if (userId !== game.user.id) return;
  const key = itemTrackingKey(item);
  if (!key) return;
  newlyCreatedItemKeys.add(key);
  setTimeout(() => newlyCreatedItemKeys.delete(key), 300000);
}

function isNewlyCreatedItemSheet(app) {
  if (app?.__pf1eRuNewItemSheet) return true;
  const item = app?.item
    ?? (app?.object?.documentName === "Item" ? app.object : null)
    ?? (app?.document?.documentName === "Item" ? app.document : null);
  const key = itemTrackingKey(item);
  if (!key || !newlyCreatedItemKeys.has(key)) return false;
  newlyCreatedItemKeys.delete(key);
  app.__pf1eRuNewItemSheet = true;
  return true;
}

function trackConsumableIconChoice(app, root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const classes = app?.options?.classes ?? [];
  const appElement = app?.element?.[0] ?? app?.element;
  const dialogRoot = appElement instanceof HTMLElement ? appElement : root;
  const isConsumableDialog = classes.includes?.("create-consumable")
    || dialogRoot.matches?.(".create-consumable")
    || dialogRoot.closest?.(".create-consumable");
  if (!isConsumableDialog) return;

  for (const button of dialogRoot.querySelectorAll("button[data-button]")) {
    button.addEventListener("click", () => {
      const type = button.dataset.button;
      const scrollPickerEnabled = game.settings.get(MODULE_ID, SCROLL_ICON_PICKER_SETTING);
      pendingConsumableIconChoice = type === "potion"
        || type === "wand"
        || (type === "scroll" && scrollPickerEnabled)
        ? { type, createdAt: Date.now() }
        : null;
    }, { capture: true, once: true });
  }
}

function iconPickerContent(type) {
  const choices = CONSUMABLE_ICONS[type] ?? [];
  const items = choices.map(({ label, img }, index) => `
    <label class="pf1e-ru-icon-choice" title="${label}">
      <input type="radio" name="pf1e-ru-consumable-icon" value="${img}" ${index === 0 ? "checked" : ""}>
      <img src="${img}" alt="${label}">
      <span>${label}</span>
    </label>
  `).join("");

  return `
    <p class="pf1e-ru-icon-picker-hint">Выберите изображение для созданного предмета.</p>
    <div class="pf1e-ru-icon-grid">${items}</div>
  `;
}

async function chooseConsumableIcon(item, type) {
  const noun = {
    potion: "зелья",
    wand: "жезла",
    scroll: "свитка"
  }[type] ?? "предмета";
  const selected = await Dialog.wait({
    title: `Выберите иконку для ${noun}`,
    content: iconPickerContent(type),
    buttons: {
      apply: {
        icon: '<i class="fas fa-check"></i>',
        label: "Выбрать",
        callback: (html) => {
          const root = html?.[0] ?? html;
          return root?.querySelector?.('input[name="pf1e-ru-consumable-icon"]:checked')?.value ?? null;
        }
      },
      keep: {
        icon: '<i class="fas fa-undo"></i>',
        label: "Оставить текущую",
        callback: () => null
      }
    },
    default: "apply",
    close: () => null
  }, {
    classes: ["dialog", "pf1", "pf1e-ru-icon-picker"],
    width: 680
  });

  if (!selected) return;
  const update = { img: selected };
  if (item.system?.actions?.[0]) update["system.actions.0.img"] = selected;
  await item.update(update);
}

async function handleCreatedConsumable(item, _options, userId) {
  const pending = pendingConsumableIconChoice;
  if (!pending || userId !== game.user.id) return;
  if (Date.now() - pending.createdAt > 15000) {
    pendingConsumableIconChoice = null;
    return;
  }
  if (item.type !== "consumable" || item.system?.subType !== pending.type) return;

  pendingConsumableIconChoice = null;
  await chooseConsumableIcon(item, pending.type);
}

function isDomTranslationExcluded(element) {
  return element instanceof Element
    && (element.matches(DOM_TRANSLATION_EXCLUDED_SELECTOR)
      || Boolean(element.closest(DOM_TRANSLATION_EXCLUDED_SELECTOR)));
}

function translateElementAttributes(element) {
  if (!(element instanceof Element)) return;
  if (!element.matches("[placeholder], [title], [data-tooltip]")) return;

  for (const attribute of ["placeholder", "title", "data-tooltip"]) {
    if (!element.hasAttribute(attribute)) continue;
    const value = element.getAttribute(attribute);
    const translated = translateText(value);
    if (translated !== value) element.setAttribute(attribute, translated);
  }
}

function translateRenderedHtml(root) {
  if (!isRussian() || !(root instanceof HTMLElement) || isDomTranslationExcluded(root)) return;

  translateElementAttributes(root);
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.matches(DOM_TRANSLATION_EXCLUDED_SELECTOR)) return NodeFilter.FILTER_REJECT;
          return node.matches("[placeholder], [title], [data-tooltip]")
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    }
  );

  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.TEXT_NODE) {
      const translated = translateText(node.nodeValue);
      if (translated !== node.nodeValue) node.nodeValue = translated;
      continue;
    }

    translateElementAttributes(node);
  }
}

function translateWeaponPropertyCheckboxes(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;

  const translations = new Map([
    ["Automatic", "Автоматическое"],
    ["Scatter", "Рассеивающее"],
    ["Special", "Особое"]
  ]);
  for (const label of root.querySelectorAll(".weapon-properties label.checkbox")) {
    const textNode = [...label.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && node.nodeValue.trim()
    );
    if (!textNode) continue;

    const translation = translations.get(textNode.nodeValue.trim());
    if (!translation) continue;

    const leading = textNode.nodeValue.match(/^\s*/)?.[0] ?? "";
    const trailing = textNode.nodeValue.match(/\s*$/)?.[0] ?? "";
    textNode.nodeValue = `${leading}${translation}${trailing}`;
  }
}

function translateScriptCallSectionLabels(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  for (const label of root.querySelectorAll(
    ".script-calls > ol.item-list > .item-list-header .item-name > h3"
  )) {
    if (label.textContent?.trim() === "Use") label.textContent = "Использование";
  }
}

function translateActorSheetFixedFields(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;

  const selectors = [
    ".item-detail.item-feat-level > span:not(.tooltipcontent)",
    ".item-detail.item-range > label",
    ".item-detail.item-range > .tooltipcontent",
    ".item-detail.item-attacks > .tooltipcontent",
    ".spellbook-group .item .spell-uses",
    '.item-control[data-tooltip="PF1.GiveItem"]',
    '.item-control[data-tooltip="Give Item"]',
    '.item-control[data-tooltip="Give item to actor"]'
  ].join(", ");

  const elements = [...root.querySelectorAll(selectors)];
  if (root.matches(selectors)) elements.unshift(root);

  for (const element of elements) {
    if (element.matches(".item-detail.item-feat-level > span:not(.tooltipcontent)")) {
      const label = element.textContent.replace(/^(\s*)(?:Level|уровень)\s+(\d+)(\s*)$/i, "$1$2 уровень$3");
      if (label !== element.textContent) element.textContent = label;
    }
    if (element.matches(".item-detail.item-range > label, .item-detail.item-range > .tooltipcontent")) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const translated = translateText(node.nodeValue);
        if (translated !== node.nodeValue) node.nodeValue = translated;
      }
    }

    if (element.matches(".item-detail.item-attacks > .tooltipcontent")) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        node.nodeValue = node.nodeValue.replace(/\bSqueezing(?=\s*:)/g, "Протискивается");
      }
    }

    if (element.matches(".spellbook-group .item .spell-uses")) {
      const value = String(element.textContent ?? "").trim().toLocaleLowerCase("ru-RU");
      if (value === "неограниченно" || value === "at will") {
        element.innerHTML = INFINITY_ICON_HTML;
        element.classList.add("pf1e-ru-at-will");
        element.setAttribute("aria-label", "Неограниченно");
        element.setAttribute("data-tooltip", "Неограниченно");
        element.setAttribute("title", "Неограниченно");
      }
    }

    if (element.matches(".item-control")) {
      element.setAttribute("data-tooltip", RU_OVERRIDES["PF1.GiveItem"]);
      element.setAttribute("title", RU_OVERRIDES["PF1.GiveItem"]);
    }
  }
}

function replaceExactRenderedText(root, replacements) {
  if (!(root instanceof HTMLElement)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  for (const node of nodes) {
    const value = node.nodeValue ?? "";
    const leading = value.match(/^\s*/)?.[0] ?? "";
    const trailing = value.match(/\s*$/)?.[0] ?? "";
    const content = value.slice(leading.length, value.length - trailing.length || undefined);
    const replacement = replacements[content];
    if (replacement !== undefined) node.nodeValue = `${leading}${replacement}${trailing}`;
  }

  for (const element of root.querySelectorAll("[placeholder], [title], [data-tooltip]")) {
    for (const attribute of ["placeholder", "title", "data-tooltip"]) {
      const value = element.getAttribute(attribute);
      if (value !== null && replacements[value] !== undefined) {
        element.setAttribute(attribute, replacements[value]);
      }
    }
  }
}

function translateDamageTypeSelector(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const selector = root.matches("form.pf1.damage-type-selector")
    ? root
    : root.querySelector("form.pf1.damage-type-selector");
  if (!selector) return;

  const translations = {
    Precision: "Точный",
    Untyped: "Без типа"
  };

  for (const label of selector.querySelectorAll(".damage-type .name")) {
    const value = label.textContent?.trim();
    if (translations[value]) label.textContent = translations[value];
  }

  for (const element of selector.querySelectorAll(".damage-type[data-id]")) {
    const entry = globalThis.pf1?.registry?.damageTypes?.get(element.dataset.id);
    if (entry?.flags?.[MODULE_ID]?.damageReductionBypass) element.remove();
  }
}

function translateDamageTraitSelector(app, root) {
  if (!isRussian() || app?.options?.subject !== "damageTypes") return;
  replaceExactRenderedText(root, {
    Untyped: "Без типа",
    Precision: "Точный"
  });
}

function translateDamageTypeVisuals(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const translations = {
    Precision: "Точный",
    Untyped: "Без типа"
  };

  const labels = [...root.querySelectorAll(".damage-type-visual .name")];
  if (root.matches(".damage-type-visual .name")) labels.unshift(root);
  for (const label of labels) {
    const value = label.textContent?.trim();
    if (translations[value]) label.textContent = translations[value];
  }

  const icons = [...root.querySelectorAll(".damage-type-visual .damage-type[data-tooltip]")];
  if (root.matches(".damage-type-visual .damage-type[data-tooltip]")) icons.unshift(root);
  for (const icon of icons) {
    const value = icon.getAttribute("data-tooltip")?.trim();
    if (translations[value]) icon.setAttribute("data-tooltip", translations[value]);
  }
}

function installDamageReductionDisplayFix() {
  const sheetPrototype = globalThis.pf1?.applications?.actor?.ActorSheetPF?.prototype;
  const originalPrepareResistance = sheetPrototype?._prepareResistance;
  if (typeof originalPrepareResistance !== "function" || sheetPrototype[DAMAGE_REDUCTION_FORMAT_PATCH]) return;

  Object.defineProperty(sheetPrototype, DAMAGE_REDUCTION_FORMAT_PATCH, {
    value: true,
    configurable: false,
    enumerable: false,
    writable: false
  });

  sheetPrototype._prepareResistance = function pf1eRuPrepareResistance(damages, damageType) {
    const result = originalPrepareResistance.call(this, damages, damageType);
    if (damageType !== "dr" || !Array.isArray(damages?.value)) return result;

    const typeName = (typeId) => {
      const id = String(typeId ?? "").toLowerCase();
      if (!id) return "";
      return DAMAGE_REDUCTION_BYPASS_TYPES.get(id)
        ?? globalThis.pf1?.registry?.damageTypes?.get(id)?.name
        ?? "-";
    };

    damages.value.forEach((entry, counter) => {
      const firstId = String(entry?.types?.[0] ?? "").toLowerCase();
      const secondId = String(entry?.types?.[1] ?? "").toLowerCase();
      if ((firstId || secondId) && !DAMAGE_REDUCTION_BYPASS_TYPES.has(firstId)
        && !DAMAGE_REDUCTION_BYPASS_TYPES.has(secondId)) return;

      const firstType = typeName(firstId);
      const secondType = typeName(secondId);
      let bypassLabel = firstType;
      if (secondType) {
        const localizationKey = entry.operator === false
          ? "PF1.Application.DamageResistanceSelector.CombinationFormattedAnd"
          : "PF1.Application.DamageResistanceSelector.CombinationFormattedOr";
        bypassLabel = game.i18n.format(localizationKey, {
          type1: firstType,
          type2: secondType
        });
      }
      result[String(counter + 1)] = `${entry.amount}/${bypassLabel || "—"}`;
    });
    return result;
  };
}

function enhanceResistanceSelector(app, root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const form = root.matches("form") ? root : root.querySelector("form");
  if (!form?.closest(".resistance") && !root.closest(".resistance") && app?.id !== "damage-resistance-selector") return;

  for (const option of form.querySelectorAll('select option[value=""]')) {
    option.textContent = "Ничего";
  }
  if (!app?.isDR) return;

  for (const select of form.querySelectorAll('select[data-index="types0"], select[data-index="types1"]')) {
    const rowIndex = Number(select.closest("tr.resistance")?.dataset.index);
    const typeIndex = select.dataset.index === "types1" ? 1 : 0;
    const selected = String(app.entries?.[rowIndex]?.types?.[typeIndex] ?? select.value ?? "");
    const currentLabels = new Map([...select.options].map((option) => [option.value, option.textContent.trim()]));
    const knownValues = new Set([""]);
    select.replaceChildren();

    const blank = document.createElement("option");
    blank.value = "";
    blank.textContent = "Ничего";
    select.append(blank);

    for (const group of DAMAGE_REDUCTION_BYPASS_GROUPS) {
      const optgroup = document.createElement("optgroup");
      optgroup.label = group.label;
      for (const [id, fallbackLabel] of group.entries) {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = ["hardness", "nonlethal"].includes(id) ? fallbackLabel : currentLabels.get(id)
          ?? globalThis.pf1?.registry?.damageTypes?.get(id)?.name
          ?? fallbackLabel;
        optgroup.append(option);
        knownValues.add(id);
      }
      select.append(optgroup);
    }

    if (selected && !knownValues.has(selected)) {
      const optgroup = document.createElement("optgroup");
      optgroup.label = "Другое";
      const option = document.createElement("option");
      option.value = selected;
      option.textContent = currentLabels.get(selected) ?? selected;
      optgroup.append(option);
      select.append(optgroup);
    }
    select.value = selected;
  }
}

function translateItemApplication(app, root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const item = app?.item
    ?? app?.action?.item
    ?? (app?.object?.documentName === "Item" ? app.object : null)
    ?? (app?.document?.documentName === "Item" ? app.document : null);
  const itemType = item?.type;
  if (!itemType) return;

  const common = {};
  if (itemType !== "spell") {
    Object.assign(common, {
      Properties: "Статус снаряжения",
      Propertires: "Статус снаряжения",
      Свойства: "Статус снаряжения"
    });
  } else if (itemType === "spell") {
    Object.assign(common, {
      Properties: "Статус заклинания",
      Propertires: "Статус заклинания",
      Свойства: "Статус заклинания"
    });
  }

  if (itemType === "class") {
    Object.assign(common, {
      "Hit Points": "Пункты здоровья",
      "Очки здоровья": "Пункты здоровья"
    });
    for (const progression of root.querySelectorAll(".spellcasting-progression")) {
      replaceExactRenderedText(progression, {
        High: "Высокое",
        Высокий: "Высокое",
        Medium: "Среднее",
        Средний: "Среднее",
        Low: "Низкое",
        Низкий: "Низкое"
      });
    }
  }

  const isActionEditor = Boolean(app?.action?.item) || Boolean(root.querySelector('input[name="touch"]'));
  if (isActionEditor) {
    for (const option of root.querySelectorAll('select[name="range.units"] option[value="touch"], select[name="range.minUnits"] option[value="touch"]')) {
      option.textContent = "Касание";
    }

    const touchInput = root.querySelector('input[name="touch"]');
    const touchLabel = touchInput?.closest("label");
    if (touchLabel) {
      for (const node of touchLabel.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue.trim()) continue;
        node.nodeValue = " Атакует по касанию";
      }
    }
  }

  replaceExactRenderedText(root, common);
}

function translateItemActionProperties(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const isActionEditor = Boolean(
    root.querySelector('input[name="nonlethal"]')
    && root.querySelector('input[name="touch"]')
    && root.querySelector('select[name="actionType"]')
  );
  if (!isActionEditor) return;
  for (const header of root.querySelectorAll("h3.form-header")) {
    const text = header.textContent.trim();
    if (!["Properties", "Свойства", "Статус снаряжения", "Статус заклинания"].includes(text)) continue;
    header.textContent = "Статус";
  }
}

function makeSettingsEditorResizable(app, root) {
  if (app?.id !== "settings-editor" || !(root instanceof HTMLElement)) return;
  const windowElement = app?.element?.[0] ?? root.closest(".window-app");
  if (!(windowElement instanceof HTMLElement)) return;

  windowElement.classList.add("pf1e-ru-resizable-settings");
  if (windowElement.querySelector(".pf1e-ru-settings-resize-handle")) return;

  const handle = document.createElement("div");
  handle.className = "window-resizable-handle pf1e-ru-settings-resize-handle";
  handle.title = "Изменить размер окна";
  handle.innerHTML = '<i class="fas fa-arrows-alt-h"></i>';
  windowElement.append(handle);

  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const start = windowElement.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    handle.setPointerCapture?.(event.pointerId);

    const move = (moveEvent) => {
      const width = Math.max(480, Math.min(window.innerWidth - 20, start.width + moveEvent.clientX - startX));
      const height = Math.max(360, Math.min(window.innerHeight - 20, start.height + moveEvent.clientY - startY));
      app.setPosition?.({ width, height });
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  });
}

function makeActorSheetResponsive(app, root) {
  if (!(root instanceof HTMLElement) || app?.object?.documentName !== "Actor") return;
  const windowElement = app?.element?.[0] ?? root.closest(".window-app");
  if (!(windowElement instanceof HTMLElement)) return;
  if (!windowElement.matches(".pf1alt.sheet.actor, .pf1e-pg-alt-sheet.sheet.actor")) return;

  const updateLayout = () => {
    const width = windowElement.getBoundingClientRect().width;
    windowElement.classList.toggle("pf1e-ru-compact-actor", width < 900);
    windowElement.classList.toggle("pf1e-ru-narrow-actor", width < 760);
  };

  const current = app.__pf1eRuResponsiveLayout;
  if (current?.element === windowElement) {
    current.update();
    return;
  }
  current?.observer?.disconnect();

  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(updateLayout) : null;
  observer?.observe(windowElement);
  app.__pf1eRuResponsiveLayout = { element: windowElement, observer, update: updateLayout };
  updateLayout();
}

function installActorSheetTranslationObserver(app, root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;
  const current = app?.__pf1eRuTranslationObserver;
  if (current?.root === root) return;
  current?.observer?.disconnect();

  const observerOptions = { childList: true, subtree: true };
  const observer = new MutationObserver((mutations) => {
    const addedElements = new Set();
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        const element = node instanceof HTMLElement ? node : node.parentElement;
        if (!(element instanceof HTMLElement) || !root.contains(element)) continue;
        addedElements.add(element);
      }
    }

    const translationRoots = [...addedElements].filter((element, index, elements) =>
      !elements.some((other, otherIndex) => otherIndex !== index && other.contains(element))
    );
    if (!translationRoots.length) return;

    // Некоторые функции перевода заменяют текстовые узлы. Не наблюдаем за
    // собственными изменениями, иначе одна перерисовка эффекта может запустить
    // цепочку повторных обходов листа.
    observer.disconnect();
    try {
      for (const element of translationRoots) {
        markActorSheetUserContent(app, element);
        translateActorSheetFixedFields(element);
        translateRenderedHtml(element);
        translateItemPropertyTags(element);
      }
    } finally {
      if (root.isConnected) observer.observe(root, observerOptions);
    }
  });
  observer.observe(root, observerOptions);
  app.__pf1eRuTranslationObserver = { root, observer };
}

async function openRussianJournalReference(event) {
  event.preventDefault();
  event.stopPropagation();
  const document = await fromUuid(event.currentTarget.dataset.compendiumEntry);
  if (!document) return;
  if (document.documentName === "JournalEntryPage") {
    document.parent?.sheet?.render(true, { pageId: document.id });
  } else {
    document.sheet?.render(true);
  }
}

function createSkillReferenceAnchor(skillName) {
  const heading = skillName.querySelector("h4");
  if (!heading) return null;
  const icon = skillName.querySelector("i.compendium-icon") ?? document.createElement("i");
  icon.classList.add("fas", "fa-book", "compendium-icon");

  const anchor = document.createElement("a");
  anchor.classList.add("compendium-entry", "pf1e-ru-generated-reference");
  anchor.append(icon, heading);
  skillName.append(anchor);
  anchor.addEventListener("click", openRussianJournalReference);
  return anchor;
}

function removeGeneratedSkillReference(skillName) {
  const anchor = skillName.querySelector("a.pf1e-ru-generated-reference");
  if (!anchor) return;
  anchor.querySelector("i.compendium-icon")?.remove();
  anchor.replaceWith(...anchor.childNodes);
}

function redirectReferenceBooks(root) {
  if (!isRussian() || !(root instanceof HTMLElement)) return;

  for (const condition of root.querySelectorAll(".condition")) {
    const anchor = condition.querySelector("a.compendium-entry");
    const checkbox = condition.querySelector('[name^="system.attributes.conditions."]');
    const conditionKey = checkbox?.getAttribute("name")?.split(".").at(-1);
    const label = condition.textContent;
    const uuid = journalReferences.conditions.get(normalizeReference(conditionKey))
      ?? journalReferences.conditions.get(normalizeReference(label));
    if (anchor && uuid) {
      anchor.dataset.compendiumEntry = uuid;
      anchor.dataset.documentType = "JournalEntryPage";
      anchor.title = "Открыть русское описание состояния";
    }
  }

  for (const skillName of root.querySelectorAll(".skill-name")) {
    const isSummarySkill = Boolean(skillName.closest(
      '.tab[data-tab="summary"], .tab[data-tab="details"], .details-skills-list'
    ));
    if (isSummarySkill) {
      removeGeneratedSkillReference(skillName);
      continue;
    }

    const label = skillName.querySelector("h4")?.textContent;
    const uuid = journalReferences.skills.get(normalizeLabel(label));
    if (!uuid) continue;
    const anchor = skillName.querySelector("a.compendium-entry") ?? createSkillReferenceAnchor(skillName);
    if (!anchor) continue;
    anchor.dataset.compendiumEntry = uuid;
    anchor.dataset.documentType = "JournalEntryPage";
    anchor.title = "Открыть русское описание навыка";
  }
}

function separateFearConditions(root) {
  if (!fearRulesEnabled() || !(root instanceof HTMLElement)) return;
  const containers = root.querySelectorAll(
    '.buffs-conditions, .conditions[data-group="buffs"][data-tab="conditions"]'
  );

  for (const container of containers) {
    container.querySelectorAll(":scope > .pf1e-ru-fear-heading").forEach((heading) => heading.remove());
    const fearNodes = FEAR_CONDITION_IDS.map((conditionId) =>
      container.querySelector(`:scope > .condition [name="system.attributes.conditions.${conditionId}"]`)?.closest(".condition")
    ).filter(Boolean);
    if (!fearNodes.length) continue;

    container.classList.add("pf1e-ru-fear-separated");
    const heading = document.createElement("h2");
    heading.className = "block-header pf1e-ru-fear-heading";
    heading.textContent = "Состояния ужаса";
    container.append(heading);
    for (const condition of fearNodes) {
      condition.classList.add("pf1e-ru-fear-condition");
      container.append(condition);
    }
  }
}

function separateFearTokenStatuses(_app, html) {
  const root = html?.[0] ?? html;
  if (!(root instanceof HTMLElement)) return;
  const palette = root.querySelector(".status-effects");
  if (!palette) return;

  palette.querySelectorAll(":scope > .pf1e-ru-fear-token-heading").forEach((heading) => heading.remove());
  const icons = [...palette.querySelectorAll(":scope > .effect-control")];
  const fearIds = fearRulesEnabled() ? FEAR_CONDITION_IDS : [];
  const conditionIds = new Set(CONFIG.statusEffects.map(effect => effect.id).filter(Boolean));
  const groups = [[], [], []];
  for (const icon of icons) {
    const id = icon.dataset.statusId;
    const group = fearIds.includes(id) ? 1 : conditionIds.has(id) ? 0 : 2;
    groups[group].push(icon);
  }
  groups[1].sort((a, b) => fearIds.indexOf(a.dataset.statusId) - fearIds.indexOf(b.dataset.statusId));

  palette.classList.add("pf1e-ru-fear-token-palette");
  const labels = ["Состояния", "Состояния ужаса", "Эффекты"];
  groups.forEach((group, index) => {
    if (!group.length) return;
    const heading = document.createElement("div");
    heading.className = "pf1e-ru-fear-token-heading";
    heading.textContent = labels[index];
    palette.append(heading);
    // Move the original controls so PF1's click handlers and overlay state survive.
    for (const icon of group) palette.append(icon);
  });
}

function enableSensesScrolling(root) {
  if (!(root instanceof HTMLElement)) return;
  for (const value of root.querySelectorAll("li.attribute.senses > .attribute-value")) {
    value.classList.add("scroll", "high");
  }
}

function markRussianRulesJournal(app, html) {
  const document = app?.document ?? app?.object;
  const packId = document?.pack ?? document?.parent?.pack;
  const moduleKind = document?.getFlag?.(MODULE_ID, "kind")
    ?? document?.parent?.getFlag?.(MODULE_ID, "kind");
  if (packId !== RULES_PACK_ID && !String(moduleKind ?? "").startsWith("fear-")) return;
  const root = html?.[0] ?? html;
  const windowElement = app?.element?.[0] ?? root?.closest?.(".window-app");
  windowElement?.classList?.add("pf1e-ru-rules-journal");

  if (document?.id === FASCINATED_CONDITION_PAGE_ID
    || document?.pages?.has?.(FASCINATED_CONDITION_PAGE_ID)) {
    for (const element of windowElement?.querySelectorAll?.(".page-title, h1, .window-title") ?? []) {
      if (element.textContent?.trim() === "Завороженность") element.textContent = "Заворожённость";
    }
  }
}

function markActorSheetUserContent(app, root) {
  if (!(root instanceof HTMLElement)) return;
  const actor = app?.actor ?? (app?.object?.documentName === "Actor" ? app.object : null);
  if (!actor) return;

  const skills = actor.system?.skills ?? {};
  const skillSelector = ".skill[data-skill], .skill-name[data-skill], .sub-skill[data-main-skill]";
  const skillElements = [...root.querySelectorAll(skillSelector)];
  if (root.matches(skillSelector)) skillElements.unshift(root);
  for (const element of skillElements) {
    const mainSkillId = element.dataset.mainSkill ?? element.dataset.skill;
    const isUserNamed = Boolean(element.dataset.mainSkill) || skills[mainSkillId]?.custom;
    if (!isUserNamed) continue;
    const name = element.matches(".skill-name")
      ? element.querySelector("h4")
      : element.querySelector(".skill-name h4");
    name?.classList.add("pf1e-ru-user-content");
  }

  const spellbooks = actor.system?.attributes?.spells?.spellbooks ?? {};
  const spellbookTabSelector = "nav.spellbooks > .item[data-tab]";
  const spellbookTabs = [...root.querySelectorAll(spellbookTabSelector)];
  if (root.matches(spellbookTabSelector)) spellbookTabs.unshift(root);
  for (const tab of spellbookTabs) {
    const customName = String(spellbooks[tab.dataset.tab]?.name ?? "").trim();
    if (customName) tab.classList.add("pf1e-ru-user-content");
  }
}

function processActorSheet(app, html) {
  const root = html?.[0] ?? html;
  markActorSheetUserContent(app, root);
  translateActorSheetFixedFields(root);
  translateRenderedHtml(root);
  translateItemPropertyTags(root);
  installActorSheetTranslationObserver(app, root);
  redirectReferenceBooks(root);
  separateFearConditions(root);
  renderFearContextNoteInWillSheetTooltip(app, root);
  enableSensesScrolling(root);
  makeActorSheetResponsive(app, root);
}

Hooks.once("init", () => {
  installFoundry11CompatibilityShims();
  registerAthleticsSetting();
  registerFearRulesSetting();
  registerScrollIconPickerSetting();
  installModuleStyles();
  applyRussianTranslations();
  installDamageReductionDisplayFix();
  installFearRulesConfiguration();
  installConditionContextNotes();
  installSpellComponentAbbreviations();
  installPluralFormatting();
});

Hooks.once("setup", () => {
  installFoundry11CompatibilityShims();
  setTimeout(installFoundry11CompatibilityShims, 0);
});
Hooks.once("canvasInit", installFoundry11CompatibilityShims);

Hooks.once("ready", async () => {
  installFoundry11CompatibilityShims();
  migrateHealthEstimateActiveEffectRules();
  applyRussianTranslations();
  syncAthleticsChangeTarget();
  installAthleticsChangePicker();
  installDamageReductionDisplayFix();
  installSpellComponentAbbreviations();
  installFearRulesConfiguration();
  installConditionContextNotes();
  await collectCompendiumReferences();
  processRenderedChatMessages();
  await removeActiveLegacyFearConditions().catch((error) => {
    console.error(`${MODULE_ID} | Не удалось удалить старые состояния ужаса.`, error);
  });
  await syncAllHorrifiedHelpless().catch((error) => {
    console.error(`${MODULE_ID} | Не удалось синхронизировать состояние «Беспомощен».`, error);
  });

  if (game.settings.get(MODULE_ID, ATHLETICS_SETTING)) {
    await addAthleticsToExistingActors().catch(reportAthleticsError);
  } else {
    await updateExistingAthleticsArmorPenalty().catch(reportAthleticsError);
  }

  for (const application of Object.values(ui.windows)) {
    if (application?.object?.documentName === "Actor" && application.rendered) application.render(false);
  }
});

Hooks.on("renderActorSheet", processActorSheet);
Hooks.on("renderTokenHUD", (app, html) => {
  separateFearTokenStatuses(app, html);
  translateTokenQuickActions(html?.[0] ?? html);
});
Hooks.on("pf1PreActorRollSave", appendFearNoteToWillRoll);
Hooks.on("pf1ToggleActorCondition", (actor, conditionId, active) => {
  if (conditionId !== HORRIFIED_CONDITION_ID) return;
  void syncHorrifiedHelpless(actor, fearRulesEnabled() && Boolean(active)).catch((error) => {
    console.error(`${MODULE_ID} | Не удалось синхронизировать состояние «Беспомощен».`, error);
  });
});
Hooks.on("createActiveEffect", (effect) => {
  if (!effect?.statuses?.has?.(HORRIFIED_CONDITION_ID)) return;
  void syncHorrifiedHelpless(effect.parent, fearRulesEnabled()).catch((error) => {
    console.error(`${MODULE_ID} | Не удалось включить состояние «Беспомощен».`, error);
  });
});
Hooks.on("deleteActiveEffect", (effect) => {
  if (!effect?.statuses?.has?.(HORRIFIED_CONDITION_ID)) return;
  void syncHorrifiedHelpless(effect.parent).catch((error) => {
    console.error(`${MODULE_ID} | Не удалось снять связанное состояние «Беспомощен».`, error);
  });
});
Hooks.on("updateActiveEffect", (effect, changes) => {
  if (!effect?.statuses?.has?.(HORRIFIED_CONDITION_ID)
    || !Object.hasOwn(changes ?? {}, "disabled")) return;
  void syncHorrifiedHelpless(effect.parent).catch((error) => {
    console.error(`${MODULE_ID} | Не удалось синхронизировать состояние «Беспомощен».`, error);
  });
});
Hooks.on("createActor", (actor) => {
  if (!game.settings.get(MODULE_ID, ATHLETICS_SETTING) || !isActiveGM()) return;
  void addAthleticsToActor(actor).catch(reportAthleticsError);
});
Hooks.on("closeActorSheet", (app) => {
  app?.__pf1eRuResponsiveLayout?.observer?.disconnect();
  app?.__pf1eRuTranslationObserver?.observer?.disconnect();
  delete app?.__pf1eRuResponsiveLayout;
  delete app?.__pf1eRuTranslationObserver;
});
Hooks.on("renderItemSheet", (app, html) => {
  const root = html?.[0] ?? html;
  if (isRussian() && (app.item ?? app.object)?.type === "equipment") {
    const header = root.querySelector('[name="system.masterwork"]')?.closest(".form-group")?.previousElementSibling;
    if (header?.matches("h3.form-header")) header.textContent = "Статус снаряжения";
  }
  translateWeaponPropertyCheckboxes(root);
  translateScriptCallSectionLabels(root);
  translateChargeSourceLabel(root);
  translateItemActionProperties(root);
  if (!isNewlyCreatedItemSheet(app)) return;
  translateRenderedHtml(root);
  translateItemApplication(app, root);
  translateItemActionProperties(root);
});
Hooks.on("closeItemSheet", (app) => {
  const item = app?.item
    ?? (app?.object?.documentName === "Item" ? app.object : null)
    ?? (app?.document?.documentName === "Item" ? app.document : null);
  const key = itemTrackingKey(item);
  if (key) newlyCreatedItemKeys.delete(key);
  delete app?.__pf1eRuNewItemSheet;
});
Hooks.on("renderChatMessage", processChatMessage);
Hooks.on("pf1PreActorRollSkill", prepareRussianSkillRoll);
Hooks.on("pf1PreActorRollSave", prepareRussianSaveRoll);
Hooks.on("renderApplication", (app, html) => {
  const root = html?.[0] ?? html;
  translateDamageTypeVisuals(root);
  translateItemActionProperties(root);
  translateChargeSourceLabel(root);
  if (app?.id === "settings-editor") translateRenderedHtml(root);
  makeSettingsEditorResizable(app, root);
});
Hooks.on("renderDialog", (app, html) => {
  const root = html?.[0] ?? html;
  const isCreation = isItemCreationDialog(app, root);
  if (!isCreation && !isActorRollDialog(app, root)) return;
  translateRenderedHtml(root);
  if (isCreation) trackConsumableIconChoice(app, root);
});
Hooks.on("renderLevelUpForm", (_app, html) => translateLevelUpForm(html?.[0] ?? html));
Hooks.on("renderSensesSelector", (_app, html) => translateRenderedHtml(html?.[0] ?? html));
Hooks.on("renderDamageTypeSelector", (_app, html) => translateDamageTypeSelector(html?.[0] ?? html));
Hooks.on("renderActorTraitSelector", (app, html) => translateDamageTraitSelector(app, html?.[0] ?? html));
Hooks.on("renderActorResistanceSelector", (app, html) => enhanceResistanceSelector(app, html?.[0] ?? html));
Hooks.on("renderTokenConfig", (_app, html) => translateRenderedHtml(html?.[0] ?? html));
Hooks.on("renderJournalSheet", markRussianRulesJournal);
Hooks.on("renderJournalPageSheet", markRussianRulesJournal);
Hooks.on("createItem", (item, options, userId) => {
  rememberNewlyCreatedItem(item, userId);
  void handleCreatedConsumable(item, options, userId);
});
