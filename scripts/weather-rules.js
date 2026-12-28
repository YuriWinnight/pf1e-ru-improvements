// Перевод под Пыво • Macros: VmRcyx3cTVbgc4OU, jSfeXWN2K2DnZeHS, qH1j9f8SgU5bSr4r.
// Keep the generators' altitude and precipitation adjustments, including their
// differences from the overview tables in «Погода (Ultimate Wilderness)».
export const climates = {
  temperate: { name: "Умеренный", base: [-1,16,27,16], frequency: [1,2,3,2],
    variation: [[5,"-3d6","1d2"],[15,"-2d6","1d4"],[35,"-1d6","1d4+1"],[65,"0","1d6+1"],[85,"1d6","1d4+1"],[95,"2d6","1d4"],[100,"3d6","1d2"]] },
  tropical: { name: "Тропический", base: [10,24,35,24], frequency: [2,4,3,4],
    variation: [[10,"-2d6","1d2"],[25,"-1d6","1d2"],[55,"0","1d4"],[85,"1d6","1d4"],[100,"2d6","1d2"]] },
  cold: { name: "Холодный", base: [-7,-1,4,-1], frequency: [0,1,2,1],
    variation: [[20,"-5d6","1d4"],[40,"-3d6","1d6+1"],[60,"-2d6","1d6+2"],[80,"0","1d6+2"],[95,"2d6","1d6+1"],[99,"3d6","1d4"],[100,"5d6","1d2"]] }
};
export const seasons = { winter: "Зима", spring: "Весна", summer: "Лето", autumn: "Осень" };
export const heights = { sea: "Уровень моря", low: "Низменности", mountain: "Горные районы" };
const winds = ["Слабый ветер", "Умеренный ветер", "Сильный ветер", "Крепкий ветер", "Штормовой ветер"];
const speeds = ["0–10", "11–20", "21–30", "31–50", "51+"];
const frequency = ["Засуха", "Редкие", "Переменные", "Обычные", "Постоянные"];
const chance = [5,15,30,60,95];

const events = {
  light_unfrozen: [[20, "Лёгкий туман", "1d8"], [40, "Средний туман", "1d6"], [50, "Моросящий дождь", "1d4"], [75, "Моросящий дождь", "2d12"], [90, "Лёгкий дождь", "1d4"], [100, "Лёгкий дождь", "1"]],
  light_frozen: [[20, "Лёгкий туман", "1d6"], [40, "Лёгкий туман", "1d8"], [50, "Средний туман", "1d4"], [60, "Лёгкий снег", "1"], [75, "Лёгкий снег", "1d4"], [100, "Лёгкий снег", "2d12"]],
  medium_unfrozen: [[10, "Средний туман", "1d8"], [20, "Средний туман", "1d12"], [30, "Плотный туман", "1d4"], [35, "Дождь", "1d4"], [70, "Дождь", "1d8"], [90, "Дождь", "2d12"], [100, "Дождь", "1d4"]],
  medium_frozen: [[10, "Средний туман", "1d6"], [20, "Средний туман", "1d8"], [30, "Плотный туман", "1d4"], [50, "Средний снег", "1d4"], [90, "Средний снег", "1d8"], [100, "Средний снег", "2d12"]],
  heavy_unfrozen: [[10, "Плотный туман", "1d8"], [20, "Плотный туман", "2d6"], [50, "Сильный дождь", "1d12"], [70, "Сильный дождь", "2d12"], [85, "Сильный дождь", "1d8"], [90, "Гроза", "1"], [100, "Гроза", "1d3"]],
  heavy_frozen: [[10, "Средний туман", "1d8"], [20, "Плотный туман", "2d6"], [60, "Лёгкий снег", "2d12"], [90, "Средний снег", "1d8"], [100, "Сильный снег", "1d6"]],
  torrential_unfrozen: [[5, "Плотный туман", "1d8"], [10, "Плотный туман", "2d6"], [30, "Сильный дождь", "2d6"], [60, "Сильный дождь", "2d12"], [80, "Сильный дождь", "2d6"], [95, "Гроза", "1d3"], [100, "Гроза", "1d6"]],
  torrential_frozen: [[5, "Плотный туман", "1d8"], [10, "Плотный туман", "2d6"], [50, "Сильный снег", "1d4"], [90, "Сильный снег", "1d8"], [100, "Сильный снег", "2d12"]]
};

async function roll(formula) {
  if (/^\d+$/.test(formula)) return Number(formula);
  const result = await new Roll(formula.replace(/^-/, "")).evaluate({ async: true });
  return formula.startsWith("-") ? -result.total : result.total;
}

export async function forecast(settings, dice = roll) {
  const { climate, season, altitude, mode, frozen, conditions } = settings;
  const index = Object.keys(seasons).indexOf(season);
  const spec = climates[climate];
  const log = [];
  const result = { settings, log };
  const check = async (label, formula) => {
    const value = await dice(formula);
    log.push(`${label} · ${formula} = ${value}`);
    return value;
  };
  if (mode !== "precipitation") {
    const base = spec.base[index];
    const elevation = { sea: 6, low: 0, mountain: -6 }[altitude];
    const extra = conditions.reduce((sum, id) => sum + ({dry_plain:6, high_mountain:-11, near_pole:-7, polar:-12}[id] ?? 0), 0);
    log.push(`Сезон ${base} °C, высота ${elevation} °C, особые условия ${extra} °C`);
    const n = await check("Колебания температуры", "1d100");
    const [,formula,duration] = spec.variation.find(([limit]) => n <= limit);
    const delta = await check("Изменение температуры", formula);
    const days = await check("Дней", duration);
    const drop = await check("Похолодание ночью", "2d6+3");
    const day = base + elevation + extra + delta;
    result.temperature = { day, night: day - drop, days, delta };
  }
  if (mode === "temperature") return result;

  const freq = Math.max(0, spec.frequency[index] - Number(altitude === "mountain"));
  const rain = await check(`Осадки · ${frequency[freq]} (${chance[freq]}%)`, "1d100");
  const wet = rain <= chance[freq];
  const sky = result.sky = { phenomenon: "Без осадков", chance: chance[freq], frequency: frequency[freq] };
  if (wet) {
    let level = altitude === "sea" ? 2 : 1;
    if (climate === "cold") level--;
    if (climate === "tropical" && altitude !== "mountain") level = conditions.includes("dry_plain") ? 0 : 2;
    const table = ["light","medium","heavy"][level] + (frozen ? "_frozen" : "_unfrozen");
    const n = await check(frozen ? "Замёрзшие осадки" : "Незамёрзшие осадки", "1d100");
    const [,phenomenon,duration] = events[table].find(([limit]) => n <= limit);
    sky.phenomenon = phenomenon;
    sky.hours = await check("Часов", duration);
    do {
      sky.start = await check("Час начала (отсчёт с нуля)", "1d24") - 1;
    } while (phenomenon.includes("туман") && sky.start >= 8 && sky.start <= 18);
  }
  const storm = sky.phenomenon === "Гроза";
  const wind = await check(storm ? "Грозовой ветер" : "Ветер", "1d100");
  const power = storm ? (wind <= 50 ? 2 : wind <= 90 ? 3 : 4) : [50,80,90,95,100].findIndex(x => wind <= x);
  sky.wind = winds[power];
  sky.speed = speeds[power] + " миль/ч";
  const cloud = wet ? 100 : await check("Облачность", "1d100");
  sky.clouds = cloud <= 50 ? "Безоблачно" : cloud <= 70 ? "Лёгкие облака" : cloud <= 85 ? "Средние облака" : "Пасмурно";
  if (!wet && result.temperature && cloud > 50) {
    const adj = ["winter","autumn"].includes(season) ? 6 : -6;
    result.temperature.day += adj;
    result.temperature.night += adj;
    log.push(`Поправка за облачность · ${adj} °C`);
  }
  if (storm) sky.hail = (await check("Град при грозе (40%)", "1d100")) <= 40;
  return result;
}

export async function rollStorm() {
  const wind = await roll("1d100");
  const hail = await roll("1d100");
  return { wind: winds[wind <= 50 ? 2 : wind <= 90 ? 3 : 4], hail: hail <= 40 };
}

// Labels in the generator and names in the Effects compendium differ.
export const groups = [
  ["Ветер", "wind", winds.slice(2)],
  ["Дождь", "cloud-rain", ["Моросящий дождь", "Дождь, лёгкий", "Дождь", "Дождь, сильный"]],
  ["Снег", "snowflake", ["Снег, лёгкий", "Снег, средний", "Снег, сильный", "Снежная крупа", "Вьюга"]],
  ["Туман", "smog", ["Туман, лёгкий", "Туман, средний", "Туман, плотный"]]
];
export const names = groups.flatMap(([, , items]) => items);
export function suggested(sky) {
  if (!sky) return [];
  const value = sky.phenomenon.replace(/^(Лёгкий|Средний|Сильный|Плотный) (дождь|снег|туман)$/, (_, a, b) =>
    b[0].toUpperCase() + b.slice(1) + ", " + a.toLowerCase());
  return [value === "Гроза" ? "Дождь, сильный" : value, sky.wind].filter(name => names.includes(name));
}

