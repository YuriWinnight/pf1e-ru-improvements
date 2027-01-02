import {heroState, payHero, modifiers, sheetNotes} from "./duel-modifiers.js";
// PF1 9.6 / Foundry 11. Keep cast data independent of later sheet changes.
const ID = "pf1e-ru-improvements";
const schools = { abj:"Ограждение", con:"Вызов", div:"Прорицание", enc:"Очарование", evo:"Воплощение",
  ill:"Иллюзия", nec:"Некромантия", trs:"Превращение", uni:"Универсальная" };
const panels = new Map();
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const signed = n => n >= 0 ? "+" + n : String(n);
const int = (v, min = 0) => v != null && String(v).trim() && Number.isSafeInteger(+v) && +v >= min ? +v : null;
const icon = value => typeof value === "string" && value.length < 1024 && !/^(?:data|blob|javascript):/i.test(value.trim())
  ? value : "icons/svg/book.svg";
const names = name => String(name || "").toLowerCase().split("/").map(n => n.replace(/ё/g,"е").replace(/[^\p{L}\d]/gu,"")).filter(Boolean);
const dispel = name => names(name).some(n => ["dispelmagic","dispelmagicgreater","greaterdispelmagic",
  "рассеиваниемагии","высшеерассеиваниемагии","рассеиваниемагиивысшее"].includes(n));
const books = actor => actor?.system?.attributes?.spells?.spellbooks ?? {};
const bookId = item => item.system.spellbook || "primary";
function srFlag(value) {
  if (typeof value === "string") value = value.trim().toLowerCase();
  if ([true,1,"1","yes","true","да","есть"].includes(value)) return true;
  if ([false,0,"0","no","false","нет","отсутствует"].includes(value)) return false;
  return null;
}
function resistance(sys) {
  const value = srFlag(sys.sr);
  if (value != null) return value;
  const text = String(sys.description?.value || "").replace(/<[^>]*>|&nbsp;/gi," ");
  return srFlag(/(?:устойчивость\s+к\s+магии|spell\s+resistance|\bsr)\s*[:：]?\s*(да|нет|yes|no)(?=$|[\s.;,(])/i.exec(text)?.[1]);
}
function schoolKey(school) {
  const key = String(school?.value ?? school?.name ?? school ?? "").trim().toLowerCase();
  const en = {abjuration:"abj",conjuration:"con",divination:"div",enchantment:"enc",evocation:"evo",illusion:"ill",necromancy:"nec",transmutation:"trs",universal:"uni"};
  return Object.hasOwn(en,key) ? en[key] : Object.keys(schools).find(k=>schools[k].toLowerCase()===key) ?? key;
}
function spellInfo(item, cast = {}) {
  const sys = item.system || {};
  const book = books(item.actor)[sys.spellbook || "primary"];
  return {
    name: String(item.name || "").slice(0,512), img: icon(item.img), school: schoolKey(sys.school),
    evil: /(?:^|[,;/\s])(evil|зло)(?:$|[,;/\s])/i.test(sys.types || "") || !!sys.descriptors?.includes?.("evil") || !!sys.descriptors?.value?.includes?.("evil"),
    sr: resistance(sys), level: int(cast.sl) ?? int(item.spellLevel) ?? int(sys.level),
    cl: int(cast.cl,1) ?? int(item.casterLevel,1) ?? int(book?.cl?.total,1)
  };
}
function remember(item, data, cast) {
  if (item?.type !== "spell" || !data) return;
  try {
    const snapshot = spellInfo(item, cast);
    // A trailing nested flags object overwrites dotted PF1 action metadata during expansion.
    if ("flags.pf1.metadata" in data) data["flags.pf1e-ru-improvements.duelSpell"] = snapshot;
    else ((data.flags ??= {})[ID] ??= {}).duelSpell = snapshot;
  } catch (error) {
    console.warn(ID, "Не удалось записать параметры заклинания", error);
  }
}
Hooks.on("pf1PreDisplayActionUse", use => remember(use.item, use.shared?.chatData, use.shared?.rollData));
Hooks.on("pf1DisplayCard", (item, data) => remember(item, data?.chatData));

// Never turn a private card into a publicly named target.
function visibleCard(message) {
  if (message.visible === false || message.isContentVisible === false) return false;
  if (message.blind) return !!game.user.isGM;
  return !message.whisper?.length || message.isAuthor || message.whisper.includes(game.user.id);
}
function privateCard(message) {
  return !!(message.blind || message.whisper?.length);
}
export function readCast(message) {
  if (!visibleCard(message)) return null;
  const snapshot = message.flags?.[ID]?.duelSpell;
  if (snapshot) return {name:String(snapshot.name || ""),img:icon(snapshot.img),school:schoolKey(snapshot.school),
    level:int(snapshot.level),cl:int(snapshot.cl,1),sr:srFlag(snapshot.sr),evil:snapshot.evil === true};
  const flags = message.flags?.pf1 ?? {}, meta = flags.metadata ?? {}, sys = message.system ?? {};
  const params = meta.spell ?? sys.config?.spell ?? sys.config;
  const cast = {sl:params?.sl ?? flags.sl ?? flags.spellLevel, cl:params?.cl ?? flags.cl};
  const html = typeof message.content === "string" ? message.content : "";
  let header, card;
  const parse = () => {
    const template = document.createElement("template");
    template.innerHTML = html;
    card = template.content.querySelector(".chat-card[data-item-id]");
    header = card?.querySelector(".card-header");
  };
  let id = meta.item?.id ?? meta.item ?? meta.itemId ?? flags.itemId ?? flags.item?.id ?? sys.item?.id ?? sys.item?._id;
  if (!id && html.includes("data-item-id")) { parse(); id = card?.dataset.itemId; }
  if (!id && !meta.spell && !sys.item && !flags.subject && !sys.config && !html.includes("type-spell") && !("itemSource" in message)) return null;
  let item;
  try { item = typeof message.itemSource === "function" ? message.itemSource() : message.itemSource; } catch { /* deleted source */ }
  const speaker = message.speaker ?? {};
  const actor = game.scenes?.get(speaker.scene)?.tokens?.get(speaker.token)?.actor
    ?? game.actors?.get(speaker.actor ?? flags.actorId ?? card?.dataset.actorId);
  item ??= actor?.items?.get(id) ?? sys.item ?? flags.item;
  const known = meta.spell || sys.config?.spell || sys.config?.sl != null || flags.subject?.type === "spell" || flags.type === "spell";
  if (item?.type === "spell") {
    const info = spellInfo(item, cast);
    info.sr ??= srFlag(item.sr ?? sys.config?.sr ?? flags.sr ?? flags.spellResistance);
    return info;
  }
  if (!known && !html.includes("type-spell")) return null;
  if (!card) parse();
  if (!known && !header?.classList.contains("type-spell")) return null;
  const label = header?.querySelector(".item-name")?.textContent?.trim() || item?.name || flags.subject?.name;
  return spellInfo({name:label,img:header?.querySelector("img")?.getAttribute("src"),system:item?.system ?? {sr:sys.config?.sr ?? flags.sr ?? flags.spellResistance}}, cast);
}
function recent() {
  const messages = game.messages.contents;
  const result = [];
  for (let i = messages.length - 1; i >= 0 && result.length < 20; --i) {
    const msg = messages[i];
    try {
      const info = readCast(msg);
      if (info) result.push({...info, id:msg.id, private:privateCard(msg), caster:msg.speaker?.alias || ""});
    } catch { /* A damaged or legacy card should not hide earlier casts. */ }
  }
  return result;
}

function source(actor, item) {
  if (item?.type !== "spell" || item.system.atWill) return null;
  const book = books(actor)[bookId(item)];
  if (!book || book.inUse === false) return null;
  const info = spellInfo(item);
  if (!info.level) return null;
  const special = dispel(info.name);
  const type = book.spellPoints?.useSystem ? "points" : book.spontaneous ? "slot" : "prepared";
  if (book.spontaneous && item.system.preparation?.spontaneousPrepared === false) return null;
  const count = int(item.system.preparation?.preparedAmount) ?? 0;
  if (type === "prepared" && !count) return null;
  return {...info, item, book, type, count, special};
}
function optionsFor(entry, target) {
  const {type, item, book, level, special} = entry;
  const min = special ? level : Math.max(level,target.level ?? 0);
  if (type === "slot") {
    return Object.entries(book.spells ?? {}).flatMap(([key,data]) => {
      const circle = int(/^spell(\d+)$/.exec(key)?.[1],1);
      const left = int(data?.value,1);
      return circle >= min && left && (!special || circle === level) ? [{circle,left,cost:1}] : [];
    }).sort((a,b) => a.circle-b.circle);
  }
  if (level < min) return [];
  if (type === "prepared") return [{circle:level,left:entry.count,cost:1}];
  const left = int(book.spellPoints.value);
  const cost = int(item.getDefaultChargeCost({rollData:{...item.getRollData(), sl:level}}),1);
  return cost && cost <= left ? [{circle:level,left,cost}] : [];
}
function price(entry,opt) {
  if (entry.type === "points") return `${opt.cost} очк. заклинаний`;
  if (entry.type === "slot") return `Ячейка ${opt.circle}-го круга`;
  return "Подготовленная копия";
}
async function spend(actor, entry, opt) {
  const {item,type} = entry;
  const key = bookId(item);
  const slot = "spell" + opt.circle;
  if (type === "slot") {
    await actor.update({[`system.attributes.spells.spellbooks.${key}.spells.${slot}.value`]:opt.left-1});
  } else await item.addCharges(-opt.cost);
  const book = books(actor)[key];
  const left = type === "prepared" ? actor.items.get(item.id)?.system.preparation.preparedAmount
    : type === "points" ? book?.spellPoints.value : book?.spells[slot]?.value;
  if (left !== opt.left-opt.cost) throw Error("Не удалось подтвердить расход. Проверьте запас в книге заклинаний.");
}

export function check(entry, opt, target, cl, extra) {
  const same = names(entry.name).some(n => names(target.name).includes(n));
  const related = entry.school && entry.school === target.school;
  const school = same ? 10 : related ? 2 : entry.school && target.school ? -2 : 0;
  const higher = Math.max(0,opt.circle-target.level);
  const parts = ["УЗ " + cl];
  if (!entry.special) {
    parts.push((same ? "То же заклинание" : related ? "Та же школа" : school ? "Другая школа" : "Школа неизвестна") + " " + signed(school));
    if (higher) parts.push("Круг " + signed(higher));
  }
  if (extra) parts.push("Прочее " + signed(extra));
  return {bonus:cl+extra+(entry.special ? 0 : school+higher), dc:(entry.special ? 11 : 15)+target.cl, parts:parts.join(" · ")};
}

function rules() {
  new Dialog({title:"Дуэльное контрзаклинание · Памятка",buttons:{},content:`
    <article class="dc-guide">
    <h2>Один раз за раунд</h2>
    <p>Ответьте на заклинание противника прерывающим действием. Оно не провоцирует внеочередную атаку. Следите за доступностью действия в бою.</p>
    <h3>1 · Распознавание</h3>
    <p>Свободное действие. Колдовство против СЛ 15 + круг заклинания. При провале обычное противодействие недоступно. Запас не расходуется.</p>
    <p>Перед каждой из двух проверок можно отдельно потратить одно геройское очко партии на +8. Нужна активная партия с доступным запасом. Снятие отметки до броска ничего не расходует.</p>
    <p>Действующие черты и особенности проверяются по листу. Раздел «Особенности и бонусы листа» показывает уже включённые источники и дополнительные условия. Для «Мастерства» при 20 пунктах можно отключить дополнительную проверку.</p>
    <h3>2 · Выбор заклинания</h3>
    <p>Потратьте подготовленную копию или укажите известное заклинание и ячейку. Круг расходуемой копии или ячейки должен быть не ниже входящего. Для книг с очками используется стоимость с листа.</p>
    <h3>3 · Проверка УЗ</h3>
    <p>1d20 + ваш УЗ против СЛ 15 + УЗ противника. То же заклинание даёт +10, другое той же школы +2, иной школы −2. Каждый круг превышения даёт ещё +1.</p>
    <p><b>Рассеивание магии</b> и его высшая версия действуют на любой круг без распознавания. СЛ 11 + УЗ противника, без поправок за школу и круг.</p>
    <p>При успехе заклинание противника теряется. При провале оно действует, а вы получаете −2 к испытаниям против него. Учтите исход при применении эффектов и урона.</p>
    <p><b>Правило стола.</b> Противодействие доступно только при УкМ «Да».</p>
    </article>`},{width:485,height:Math.min(630,innerHeight-35),resizable:true,classes:["dialog","pf1ru-weather","dc-help"]}).render(true);
}
function portrait(spell) {
  return `<img alt="" src="${esc(icon(spell.img))}">`;
}
function spellcraft(actor) {
  let skill = actor.system.skills?.spl;
  if (!skill) return null;
  try { skill = actor.getSkillInfo?.("spl") ?? skill; } catch { /* use sheet modifier */ }
  return int(skill?.mod ?? skill?.total, -10000);
}
function applyBonuses(test, additions, hero) {
  if (!test) return;
  for (const {name,value} of additions) {
    test.bonus += value;
    test.parts += ` · ${name} ${signed(value)}`;
  }
  if (hero) {
    test.hero = true;
    test.bonus += 8;
    test.parts += " · Геройское очко +8";
  }
}
async function post(actor, roll, target, test, entry, opt, effects) {
  const ok = roll.total >= test.dc;
  const title = entry ? "Дуэльное контрзаклинание" : "Колдовство · Распознавание";
  const result = entry ? (ok ? "Отменено" : "Не отменено") : (ok ? "Распознано" : "Не распознано");
  const detail = entry ? (ok ? "Противник теряет заклинание." : "−2 к вашим испытаниям против этого заклинания.")
    : ok ? "Можно совершить проверку УЗ." : "Обычное противодействие недоступно. Запас сохранён.";
  const extras = entry ? [...(ok ? effects.success : effects.failure)] : [];
  if (entry && ok && effects.feedback) {
    const damage = await new Roll(`1d6 +${target.level}`).evaluate({async:true});
    extras.push(`Необузданный отклик · ${damage.formula} = ${damage.total} урона заклинателю.`);
  }
  const content = `<article class="pf1ru-dc-card">
    <div class="dc-head"><i class="fas fa-${entry?"shield-halved":"magnifying-glass"}"></i> ${title}</div>
    <div class="dc-line">${portrait(target)}<div><small>${esc(target.caster || "Противник")} · Круг ${target.level} · УЗ ${target.cl}</small><b>${esc(target.name)}</b></div></div>
    ${entry ? `<div class="dc-line">${portrait(entry)}<div><small>Потрачено · ${price(entry,opt)}</small><b>${esc(entry.name)}</b></div></div>` : ""}
    <div class="dc-outcome ${ok?"ok":"fail"}"><strong><i class="fas fa-${ok?"check":"times"}"></i> ${result}</strong><b>${roll.total} / СЛ ${test.dc}</b></div>
    <div class="dc-detail">${detail}</div>
    ${extras.map(text=>`<div class="dc-detail">${esc(text)}</div>`).join("")}
    <small>${esc(test.parts)}</small>
    ${await roll.render()}
    </article>`;
  const options = target.private ? {rollMode:"selfroll"} : {};
  const flags = test.hero ? {"pf1e-party-folder":{heroPointPreBonusUsed:true}} : {};
  return roll.toMessage({content,flags,speaker:ChatMessage.getSpeaker({actor, token:actor.token})}, options);
}
function choice(value, label) { return `<option value="${esc(value)}">${esc(label)}</option>`; }
class CounterPanel extends Application {
  constructor(actor) {
    super({title:"Дуэльное контрзаклинание · " + actor.name, width:618, height:Math.min(775,innerHeight-36),
      resizable:true, classes:["pf1ru-weather","pf1ru-duel"],template:`modules/${ID}/templates/dueling-counter.html`});
    this.duelist = actor;
    this.results = new Map();
    this.finished = new Set();
  }
  async close(options) {
    if (panels.get(this.duelist.uuid) === this) panels.delete(this.duelist.uuid);
    return super.close(options);
  }
  field(key) { return this.root.querySelector(`[name="${key}"]`); }
  out(key) { return this.root.querySelector(`[data-out="${key}"]`); }
  button(key) { return this.root.querySelector(`[data-do="${key}"]`); }
  activateListeners(html) {
    super.activateListeners(html);
    this.root = html[0].matches(".dc-panel") ? html[0] : html[0].querySelector(".dc-panel");
    for (const [k,v] of Object.entries(globalThis.pf1?.config?.spellSchools ?? {})) {
      if (!Object.hasOwn(schools,k) && typeof v === "string") schools[k] = game.i18n.localize(v);
    }
    this.field("school").innerHTML = choice("","Не указана") + Object.entries(schools).map(([k,v])=>choice(k,v)).join("");
    this.field("book").innerHTML = choice("","Все книги") + Object.entries(books(this.duelist))
      .filter(([,b]) => b.inUse !== false).map(([k,b])=>choice(k,b.label || k)).join("");
    this.button("help").onclick = rules;
    for (const key of ["identify","counter"]) this.button(key).onclick = () => this.attempt(key);
    this.root.addEventListener("input", e => {
      const key = e.target.name;
      if (key === "cl") this.clOverride = true;
      if (key === "heroSkill" || key === "heroCl") {
        if (e.target.checked && heroState(this.duelist)?.count === 1) this.field(key === "heroCl" ? "heroSkill" : "heroCl").checked = false;
        this.refresh();
      }
      else if (key === "recent") this.selectCast();
      else if (key === "answer") {
        this.selected = e.target.value;
        this.slots(true);
      } else if (key === "book" || key === "search") this.filterList();
      else if (key === "level") this.list();
      else this.refresh();
    });
    this.loadCasts(true);
  }
  loadCasts(initial = false) {
    if (!this.root) return;
    const select = this.field("recent"), old = select.value;
    this.casts = recent();
    select.innerHTML = this.casts.map(c => choice(c.id,(c.private ? "🔒 " : "") + [c.name || "Без названия",c.caster].filter(Boolean).join(" · "))).join("") + choice("","Ввести вручную");
    if (initial || (!old && !this.field("name").value && !this.busy)) this.selectCast();
    else {
      select.value = this.casts.some(c=>c.id === old) ? old : "";
      if (old && !select.value) this.selectCast();
    }
  }
  selectCast() {
    const cast = this.casts.find(c=>c.id === this.field("recent").value) || {};
    this.cast = cast;
    this.field("heroCl").checked = this.field("heroSkill").checked = false;
    this.out("image").src = icon(cast.img);
    if (cast.school && !Object.hasOwn(schools,cast.school)) {
      const field = this.field("school");
      if (![...field.options].some(o=>o.value === cast.school)) field.add(new Option(cast.school,cast.school));
    }
    for (const key of ["name","level","school"]) this.field(key).value = cast[key] ?? "";
    this.field("enemy").value = cast.cl ?? "";
    this.field("sr").value = cast.sr == null ? "" : cast.sr ? "yes" : "no";
    this.list();
  }
  target() {
    return {...this.cast, name:this.field("name").value.trim(), level:int(this.field("level").value),
      school:this.field("school").value, cl:int(this.field("enemy").value,1), sr:srFlag(this.field("sr").value)};
  }
  list() {
    this.noteCache = new Map();
    const target = this.target();
    const entries = [];
    let invalid = 0;
    for (const item of this.duelist.items) {
      try {
        const entry = source(this.duelist, item);
        if (!entry) continue;
        entry.options = optionsFor(entry,target);
        if (entry.options.length) entries.push(entry);
      } catch { invalid++; }
    }
    entries.sort((a,b)=>a.level-b.level || a.name.localeCompare(b.name,"ru"));
    this.entries = entries;
    const list = this.out("spells"), scroll = list.scrollTop;
    let last;
    const markup = entries.map(e => {
      const first = last !== e.level;
      last = e.level;
      const label = e.special ? "Без распознавания" : schools[e.school] || "Школа не указана";
      const available = e.type === "slot" ? "Ячейки" : e.type === "points" ? price(e,e.options[0]) : `Копий · ${e.count}`;
      return `${first?`<h4>${last} круг</h4>`:""}<label class="dc-row">
        <input type="radio" name="answer" value="${esc(e.item.id)}" ${this.selected===e.item.id?"checked":""}>
        ${portrait(e)}<span><b>${esc(e.name)}</b><small>${esc(e.book.label)} · ${esc(label)}</small></span><small>${available}</small></label>`;
    });
    list.innerHTML = markup.join("") + `<p class="dc-empty"></p>${invalid ? `<p>Проверьте данные в книге. Пропущено записей — ${invalid}.</p>` : ""}`;
    this.filterList();
    list.scrollTop = scroll;
  }
  filterList() {
    const list = this.out("spells");
    const q = this.field("search").value.trim().toLowerCase(), book = this.field("book").value;
    let count = 0, heading;
    for (const el of list.children) {
      if (el.matches("h4")) { heading = el; heading.hidden = true; continue; }
      if (!el.matches(".dc-row")) continue;
      const e = this.entries[count++];
      el.hidden = !el.textContent.toLowerCase().includes(q) || !!book && book !== bookId(e.item);
      if (!el.hidden) heading.hidden = false;
    }
    const empty = list.querySelector(".dc-empty");
    empty.hidden = !!list.querySelector(".dc-row:not([hidden])");
    empty.textContent = this.entries.length ? "Совпадений нет. Измените поиск или книгу."
      : "Нет подходящих заклинаний. Проверьте круг, подготовленные копии и запас книги.";
    const selected = list.querySelector(".dc-row:not([hidden]) input:checked");
    if (!selected) {
      const previous = list.querySelector("input:checked");
      if (previous) previous.checked = false;
      this.selected = null;
    }
    this.slots(false);
  }
  slots(reset) {
    const entry = this.entries.find(e => e.item.id === this.selected);
    const select = this.field("slot"), before = select.value;
    select.innerHTML = entry ? entry.options.map(o => choice(o.circle,`${entry.type === "prepared" ? "Копия" : price(entry,o)} · ${o.left} ост.`)).join("") : choice("","Выберите заклинание");
    if (!reset && entry?.options.some(o => o.circle === +before)) select.value = before;
    select.disabled = !entry || entry.options.length < 2;
    if (reset || !entry || !this.clOverride) {
      this.field("cl").value = entry?.cl ?? "";
      this.clOverride = false;
    }
    this.refresh();
  }

  showBenefits(effects,entry) {
    const extra = [];
    for (const [phase, label] of [["identify","Колдовство"],["counter","УЗ"]]) {
      for (const {name,value} of effects[phase]) extra.push(`${name} · ${label} ${signed(value)}`);
    }
    this.out("added").hidden = !extra.length;
    this.out("added").innerHTML = extra.map(esc).join("<br>");
    this.out("mastery").hidden = !effects.signature;
    const sources = [...effects.notes];
    if (effects.included.length) sources.push("Уже учтено на листе",...effects.included);
    const book = entry ? bookId(entry.item) : "";
    if (!this.noteCache.has(book)) this.noteCache.set(book, sheetNotes(this.duelist,book));
    const notes = this.noteCache.get(book);
    if (notes.length) sources.push("Примечания · проверьте условия вручную",...notes);
    this.out("features").hidden = !sources.length;
    this.out("sources").innerHTML = sources.map(esc).join("<br>");
  }
  showHeroes(ready,identified,special) {
    const hero = heroState(this.duelist);
    this.out("heroes").hidden = !hero;
    this.out("balance").innerHTML = `<i class="fas fa-coins"></i> Геройские очки · ${hero?.count ?? 0}`;
    for (const key of ["heroSkill","heroCl"]) {
      const field = this.field(key);
      field.disabled = !hero?.allowed || !ready || (key==="heroSkill" && (special || !!identified));
      if (field.disabled) field.checked = false;
      field.parentElement.title = hero && !hero.allowed ? hero.reason : "Одно геройское очко при броске";
    }
    if (hero?.count === 1 && this.field("heroCl").checked && this.field("heroSkill").checked) {
      this.field(document.activeElement === this.field("heroCl") ? "heroSkill" : "heroCl").checked = false;
    }
  }
  refresh() {
    const target = this.target();
    const signature = JSON.stringify([target.id,target.name,target.level,target.school,target.cl,target.sr]);
    const key = target.id || signature;
    const identified = this.results.get(signature);
    const entry = this.entries.find(e => e.item.id === this.selected);
    const opt = entry?.options.find(o => o.circle === +this.field("slot").value);
    const cl = int(this.field("cl").value,1), extra = int(this.field("bonus").value,-10000);
    const skill = spellcraft(this.duelist), situational = int(this.field("skillExtra").value,-10000);
    const test = opt && cl && extra != null && target.cl && target.level != null ? check(entry,opt,target,cl,extra) : null;
    const ready = this.duelist.isOwner && target.name && target.cl && target.level != null && target.sr && !this.finished.has(key);
    const effects = modifiers(this.duelist,entry,target,identified?.ok);
    effects.signature &&= skill != null;
    this.showBenefits(effects,entry);
    this.showHeroes(ready,identified,entry?.special);
    const identifyTest = {dc:15+target.level,bonus:skill+situational,
      parts:"Колдовство " + signed(skill) + (situational ? " · Прочее " + signed(situational) : "")};
    applyBonuses(identifyTest,effects.identify,this.field("heroSkill").checked);
    applyBonuses(test,effects.counter,this.field("heroCl").checked);
    const canIdentify = ready && !entry?.special && skill != null && situational != null && !identified;
    const canCounter = ready && test && (entry.special || identified?.ok);
    this.button("identify").disabled = !!this.busy || !canIdentify;
    this.button("counter").disabled = !!this.busy || !canCounter;
    this.out("skill").textContent = "Колдовство " + (skill == null ? "—" : signed(identifyTest.bonus));
    this.out("idDC").textContent = target.level == null ? "" : "· СЛ " + (15 + target.level);
    this.out("status").textContent = this.finished.has(key) ? "Противодействие завершено. Выберите следующее заклинание."
      : target.sr === false ? "УкМ «Нет». По правилам стола это заклинание нельзя прервать."
      : target.sr == null ? "Уточните, действует ли на заклинание устойчивость к магии."
      : !ready ? "Укажите название, круг и уровень заклинателя противника."
      : entry?.special ? "Рассеивание магии действует на любой круг без распознавания."
      : identified ? (identified.ok ? "Распознано" : "Не распознано") + " · " + identified.total + " против СЛ " + (15+target.level)
      : skill == null ? "На листе не найден навык «Колдовство»." : "Распознайте заклинание проверкой Колдовства или выберите рассеивание.";
    if (target.private) this.out("status").textContent += " Для ответа выбран бросок для себя.";
    this.out("preview").innerHTML = !test
      ? `<b>${entry?"Уточните параметры проверки":"Выберите заклинание из книги"}</b><small>Запас расходуется только при проверке УЗ.</small>`
      : `<div><b>${esc(entry.name)}</b><strong>1d20 ${signed(test.bonus)} · СЛ ${test.dc}</strong></div><small>${esc(test.parts)} · ${price(entry,opt)}</small>`;
    return {target,signature,key,entry,opt,test,canCounter,canIdentify,skill,identifyTest,effects};
  }
  async attempt(action) {
    if (this.busy) return;
    const actor = this.duelist;
    const requested = this.field(action === "counter" ? "heroCl" : "heroSkill").checked;
    const state = this.refresh();
    const {target,signature,key,entry,opt,skill,effects} = state;
    const counter = action === "counter";
    if (!(counter ? state.canCounter : state.canIdentify)) return;
    if (target.id) {
      const current = game.messages.get(target.id);
      if (!current || !visibleCard(current)) { this.loadCasts(); return; }
      target.private ||= privateCard(current);
    }
    const test = counter ? state.test : state.identifyTest;
    if (requested && !test.hero) {
      ui.notifications.warn("Геройское очко больше недоступно. Проверьте запас перед броском.");
      return;
    }
    const mastery = counter && effects.signature && this.field("mastery").checked;
    this.busy = true;
    this.root.inert = true;
    let spent = false, refund;
    try {
      if (test.hero) refund = await payHero(actor);
      if (counter) {
        const fresh = source(actor, actor.items.get(entry.item.id));
        const option = fresh && optionsFor(fresh,target).find(o => o.circle === opt.circle);
        if (!option || option.cost !== opt.cost || fresh.type !== entry.type || fresh.name !== entry.name ||
            fresh.level !== entry.level || fresh.school !== entry.school || fresh.cl !== entry.cl) {
          throw Error("Данные книги изменились. Проверьте выбор заклинания.");
        }
        await spend(actor,fresh,option);
        spent = true;
        this.finished.add(key);
      }
      if (mastery) {
        const bonus = skill-20;
        const aux = await new Roll(`1d20 ${signed(bonus)}`).evaluate({async:true});
        const pass = aux.total >= test.dc;
        if (pass) test.bonus += 2;
        test.parts += ` · Мастерство (Колдовство −20) ${aux.total} против СЛ ${test.dc} → ${pass?"+2":"без бонуса"}`;
      }
      const roll = await new Roll(`1d20 ${signed(test.bonus)}`).evaluate({async:true});
      if (test.hero) {
        refund = null;
        spent = true;
        this.field(counter ? "heroCl" : "heroSkill").checked = false;
      }
      if (!counter) this.results.set(signature,{ok:roll.total>=test.dc,total:roll.total});
      await post(actor, roll, target, test, counter ? entry : null, opt, effects);
    } catch (error) {
      if (refund) {
        try { await refund(); } catch (problem) { ui.notifications.error(problem.message); }
      }
      console.error(ID, error);
      ui.notifications.error(spent ? "Ресурс списан. Не удалось опубликовать результат, проверьте чат." : error.message);
    } finally {
      this.busy = false;
      this.root.inert = false;
      this.list();
    }
  }
}

Hooks.on("renderActorSheet", (sheet,html) => {
  const actor = sheet.actor;
  if (game.system.id !== "pf1" || !actor?.isOwner || !html[0]) return;
  if (!actor.items.some(i=>i.type==="spell" && books(actor)[bookId(i)]?.inUse)) return;
  // Keep the control outside rollable labels, next to the CL for each book.
  for (const row of html[0].querySelectorAll(".spellbook-configuration .spellcasting-misc, .spellbook-configuration td.spellcasting-casterlevel-total")) {
    if (row.querySelector(".dc-launch")) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dc-launch";
    button.dataset.tooltip = "Дуэльное контрзаклинание";
    button.setAttribute("aria-label",button.dataset.tooltip);
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 16 16"><path fill-rule="evenodd" d="M8 1 15 3.6C15 9.7 12.3 13.5 8 15.5 3.7 13.5 1 9.7 1 3.6Z M8 3.2V13.3C11 11.6 12.7 8.8 12.9 5Z"/></svg>';
    button.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      const opened = panels.get(actor.uuid);
      if (opened?.rendered) { opened.maximize(); opened.bringToTop(); return; }
      const panel = new CounterPanel(actor);
      panels.set(actor.uuid, panel);
      panel.render(true);
    };
    row.append(button);
  }
});
for (const hook of ["createChatMessage","updateChatMessage","deleteChatMessage"]) {
  Hooks.on(hook, message => {
    if (!panels.size) return;
    for (const panel of panels.values()) {
      try {
        if (panel.casts?.some(c=>c.id === message.id) || (hook !== "deleteChatMessage" && readCast(message))) panel.loadCasts();
      } catch (error) { console.warn(ID, "Карточка недоступна", error); }
    }
  });
}

Hooks.on("updateActor", actor => {
  for (const panel of panels.values()) {
    if (!panel.root || panel.busy) continue;
    if (panel.duelist.uuid === actor.uuid) panel.list();
    else if (actor.flags?.["pf1e-party-folder"]?.isParty) panel.refresh();
  }
});
for (const hook of ["createItem","updateItem","deleteItem"]) Hooks.on(hook,item => {
  const panel = panels.get(item.actor?.uuid);
  if (!panel?.root || panel.busy) return;
  panel.list();
});
