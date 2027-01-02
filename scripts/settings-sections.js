// Only rearrange controls Foundry has already rendered for the current user.
// The native search filter reads each form-group's direct parent's data-category.
const sections = [
  ["address-card", "Лист персонажа", [
    "sheetBackground", "illustratedTabs", "tabAccent", "bookmarkStyle"
  ]],
  ["window-restore", "Окна и панель инструментов", [
    "roundWindows", "alternativeGrip", "controlsMode"
  ]],
  ["comments", "Портреты в чате", [
    "characterPortraits", "playerPortraits", "portraitShape"
  ]],
  ["envelope", "Мессенджер", [
    "mailTheme", "mailRoundedCorners", "mailResizeSide", "mailIconSize", "mailIconLock", "mailTone", "mailVolume"
  ]],
  ["cloud-sun", "Погода", ["weatherLightning"]],
  ["book-open", "Языки, навыки и правила", [
    "languageSet", "enableAthleticsSkill", "enableHorrorRules"
  ]],
  ["box-open", "Предметы, опознание и проклятия", [
    "enableScrollIconPicker", "replaceUnidentifiedItemIcons", "hideIdentifyDCFromPlayers", "curseRevealSound", "curseRevealSoundVolume"
  ]],
  ["street-view", "Токены и отображение ПЗ", [
    "ownerSeesHiddenToken", "healthTextVisibility", "healthTextSize"
  ]],
  ["eye", "Видимость сообщений и бросков", [
    "gmSeesAllMessages", "damageReceiptGMOnly", "damageCalculationGMOnly", "publicPlayerSaves", "templateSavesGMOnly"
  ]],
  ["bullseye", "Урон по шаблонам", [
    "templateDamageEnabled", "templateExcludeTargets", "templatePlayerSaves", "templateAutoSaves", "templateSuccessDamage", "templateAutoDamage"
  ]],
  ["shield-halved", "Устойчивость к магии", [
    "disableAutomaticSpellResistance", "promptSpellResistance"
  ]],
  ["heart-pulse", "Недуги и ранения", ["afflictionMode", "bleedRules"]],
  ["paperclip", "Вложения мессенджера по ролям", [
    "mailFileLimitPlayer", "mailFileLimitTrusted", "mailFileLimitAssistant", "mailFileLimitGM"
  ]]
];

export function organizeSettings(root, id) {
  const panel = root.querySelector('.category[data-category="' + id + '"]');
  if (!panel || panel.querySelector(".pf1ru-setting-section")) return;
  const rows = new Map();
  for (const row of panel.querySelectorAll(':scope > .form-group[data-setting-id^="' + id + '."]')) {
    rows.set(row.dataset.settingId.slice(id.length + 1), row);
  }

  const fragment = document.createDocumentFragment();
  function addSection(icon, title, names) {
    const fields = names.map(name => rows.get(name)).filter(Boolean);
    if (!fields.length) return;
    const heading = document.createElement("h3");
    heading.className = "pf1ru-setting-section";
    heading.innerHTML = '<i class="fas fa-' + icon + '" aria-hidden="true"></i>' + title;
    fragment.append(heading);
    for (const field of fields) {
      // The native filter matches the label and hint. Also match section names.
      const keywords = document.createElement("span");
      keywords.hidden = true;
      keywords.textContent = " " + title + " " + (field.querySelector(".pf1ru-reset-controls")?.textContent ?? "");
      field.querySelector(":scope > label")?.append(keywords);
      fragment.append(field);
    }
    names.forEach(name => rows.delete(name));
    // Foundry applies .hidden after its search debounce. Skip empty headings.
    const update = () => { heading.hidden = fields.every(row => row.classList.contains("hidden")); };
    const observer = new MutationObserver(update);
    for (const row of fields) observer.observe(row, {attributes:true, attributeFilter:["class"]});
    update();
  }

  for (const args of sections) addSection(...args);
  addSection("sliders", "Другие настройки", [...rows.keys()]);
  panel.append(fragment);
}
