import { SKILL_JOURNAL_UPDATES } from "./skill-journal-data.js";

// The translated Lore table omits English. Pair only the first (appropriate)
// column with the corresponding entries in PF1's original Lore journal.
const lore = [
  ["Конкретный небольшой город (или более мелкие поселения)", "A particular small city (or smaller settlement)"],
  ["Один район крупного города или мегаполиса", "One district of a large city or metropolis"],
  ["Конкретный монастырь", "A particular monastery"],
  ["Таверны в определённом регионе", "Taverns in a region"],
  ["Бандиты в определённом регионе", "Bandits in a region"],
  ["Знаменитые сражения в определённом регионе", "Famous battles in a region"],
  ["Торговля пряностями", "The spice trade"], ["Кошки", "Cats"], ["Матриархи дроу", "Drow matriarchs"],
  ["История дварфов", "Dwarven history"], ["Ледяные великаны", "Frost giants"], ["Саранрэй", "Sarenrae"],
  ["Дагон", "Dagon"], ["Флегетон", "Phlegethon"], ["Военные командиры", "Military commanders"],
  ["Знаменитые певцы", "Famous singers"], ["Инфернальные контракты", "Infernal contracts"],
  ["Разрушения", "Evocations"], ["Серебро и мифрал", "Silver and mithral"], ["Чай", "Tea"],
  ["Деревья", "Trees"], ["Татуировки", "Tattoos"]
];

function journalList(english) {
  const section = SKILL_JOURNAL_UPDATES.find(row => row.english === english).replacements[0].after;
  const text = section.replace(/<[^>]+>/g, " ").replace(/^.*?(?:являются |: )/, "");
  return Array.from(text.matchAll(/([А-Яа-яЁё -]+?)\s*\(([a-zA-Z -]+)\)/g), match => {
    const name = match[1].trim().replace(/^(?:и|включая) /, "");
    return [name.charAt(0).toUpperCase()+name.slice(1), match[2]];
  });
}

const presets = { pro:journalList("Profession"), crf:journalList("Craft"), art:journalList("Artistry"),
  prf:journalList("Perform"), lor:lore };
Hooks.on("renderSkillEditor", (app, html) => {
  const rows = presets[app.skillId], root = html[0] ?? html;
  if (!app.isSubSkill || !Array.isArray(rows) || root.querySelector(".pf1ru-skill-preset")) return;
  const name = root.querySelector('[name="skill.name"]'), tag = root.querySelector('[name="tag"]');
  if (!name || !tag || name.disabled || tag.disabled) return;
  const line = document.createElement("div"), select = document.createElement("select");
  line.className = "form-group pf1ru-skill-preset";
  line.innerHTML = '<label>Пресет</label><div class="form-fields"></div>';
  select.setAttribute("aria-label","Пресет");
  select.style.minWidth = "0";
  select.style.width = "100%";
  select.add(new Option("Нет",""));
  const used = app.actor?.system.skills[app.skillId]?.subSkills ?? {};
  for (const [label, en] of [...rows].sort(([a],[b]) => a.localeCompare(b,"ru"))) {
    const value = en.toLowerCase().replace(/[()]/g,"").replace(/\s+/g,"-");
    const option = new Option(label+" · "+value,value);
    option.dataset.label = label;
    option.disabled = value !== app.subSkillId && Object.hasOwn(used,value);
    if (option.disabled) option.text += " (уже есть)";
    select.add(option);
  }
  let original;
  select.onchange = () => {
    if (select.value) {
      original ??= [name.value,tag.value];
      name.value = select.selectedOptions[0].dataset.label;
      tag.value = select.value;
    } else if (original) {
      [name.value,tag.value] = original;
      original = null;
    }
  };
  for (const field of [name,tag]) field.addEventListener("input", () => { select.value=""; original=null; });
  line.lastChild.append(select);
  name.closest(".form-group").before(line);
  app.setPosition({height:"auto"});
});

