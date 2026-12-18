import data from "./emoji-data.js";
const groups=["Смайлики","Люди","Природа","Еда","Места","Занятия","Предметы","Символы","Флаги"];
const index=new Map(data.flat().map(([e,x,y])=>[e,[x,y]]));
export const emojis=[...index.keys()];
const split=new Intl.Segmenter("ru",{granularity:"grapheme"});
export function picture(e){
  const pos=index.get(e)??index.get(e+"️");
  if(!pos)return e;
  // 62 cells with a 1px gutter on each side of the 32px artwork.
  return '<span class="mail-glyph" style="background-position:'+pos.map(n=>(n*34+1)/2076*100+'%').join(' ')+'">'+e+'</span>';
}
export function illustrate(text){
  return Array.from(split.segment(text),s=>picture(s.segment)).join("");
}
const quick=["👍","❤️","🔥","🥰","👏","😁","🤔","🤯","😱","🤬","😢","🎉","🤩","🤮","💩","🙏","👌","🕊️","🤡","🥱","🥴","😍","🐳","❤️‍🔥","🌚","💯","🤣","⚡","🏆","💔","👀","😭","🎲","🫡","😈","👻","🗿","💋","👎"];
const sections=[quick.filter(e=>index.has(e)),...data.map(rows=>rows.map(r=>r[0]))];
const names=["Популярные",...groups];
const icons=["🔥","😄","👋","🐻","🍕","🚀","⚽","💡","❤️","🏁"];
export function emojiButtons(attr,tab=0) {
  const values=sections[tab]||sections[0];
  return '<div class="mail-emoji-tabs">'+sections.map((g,i)=>'<button type="button" aria-label="'+names[i]+'" title="'+names[i]+'" data-emotab="'+i+'" aria-pressed="'+(i===tab)+'">'+picture(icons[i])+'</button>').join("")+'</div><div class="mail-category"><b>'+names[tab]+'</b><small>'+values.length+'</small></div><div class="mail-emoji-grid">'+
    values.map(e=>'<button type="button" '+attr+'="'+e+'">'+picture(e)+'</button>').join("")+'</div>';
}
