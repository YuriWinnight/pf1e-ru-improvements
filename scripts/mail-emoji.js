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
// Keep native editing, selection and plain-text clipboard data. The read-only
// layer uses the same sprite as a delivered message, over the native glyph width.
export function bindEmojiDraft(field,signal){
  const wrap=field.closest(".mail-draft")??document.createElement("div"),view=document.createElement("div");
  wrap.className="mail-draft";
  view.className="mail-draft-view";
  view.setAttribute("aria-hidden","true");
  if(field.parentElement!==wrap)field.replaceWith(wrap);
  wrap.replaceChildren(field,view);
  const scroll=()=>{view.scrollTop=field.scrollTop;view.scrollLeft=field.scrollLeft;};
  const layout=()=>{
    if(!wrap.classList.contains("illustrated"))return;
    const css=getComputedStyle(field);
    Object.assign(view.style,{
      top:field.clientTop+"px",left:field.clientLeft+"px",width:field.clientWidth+"px",height:field.clientHeight+"px",
      font:css.font,lineHeight:css.lineHeight,padding:css.padding,letterSpacing:css.letterSpacing,
      wordSpacing:css.wordSpacing,textAlign:css.textAlign,tabSize:css.tabSize
    });
    scroll();
  };
  const paint=()=>{
    const text=field.value,frag=document.createDocumentFragment();
    let offset=0;
    for(const part of split.segment(text)){
      const e=part.segment;
      if(!index.has(e)&&!index.has(e+"️"))continue;
      if(part.index>offset)frag.append(text.slice(offset,part.index));
      const slot=document.createElement("span");
      slot.className="mail-draft-symbol";
      slot.innerHTML=picture(e);
      slot.append(e);
      frag.append(slot);
      offset=part.index+e.length;
    }
    if(offset)frag.append(text.slice(offset)+"\u200b");
    view.replaceChildren(frag);
    wrap.classList.toggle("illustrated",!!offset);
    layout();
  };
  const observer=new ResizeObserver(layout);
  observer.observe(field);
  signal.addEventListener("abort",()=>observer.disconnect(),{once:true});
  field.addEventListener("scroll",scroll,{signal,passive:true});
  field.addEventListener("input",paint,{signal});
  paint();
  return paint;
}
// Keep only personal usage, never the text of the messages. Decay the scores
// so a frequently used old favourite can eventually be replaced.
export function rememberEmoji(history,text) {
  const scores=new Map((history??[]).filter(pair=>Array.isArray(pair)&&index.has(pair[0])&&Number.isFinite(pair[1])));
  let changed=false;
  for(const {segment} of split.segment(text)){
    const emoji=index.has(segment)?segment:segment+"️";
    if(!index.has(emoji))continue;
    changed=true;
    for(const [key,value] of scores)scores.set(key,value*.94);
    scores.set(emoji,(scores.get(emoji)??0)+1);
    if(scores.size>27){
      let lowest;
      for(const key of scores.keys())if(key!==emoji&&(lowest===undefined||scores.get(key)<scores.get(lowest)))lowest=key;
      scores.delete(lowest);
    }
  }
  return changed?[...scores].sort((a,b)=>b[1]-a[1]):history;
}
const sections=[[],...data.map(rows=>rows.map(r=>r[0]))];
const names=["Последние",...groups];
const icons=["","😄","👋","🐻","🍕","🚀","⚽","💡","❤️","🏁"];
export function emojiButtons(attr,tab,history=[]) {
  const recent=history.map(pair=>pair[0]).filter(e=>index.has(e)).slice(0,27);
  tab??=recent.length?0:1;
  const values=tab===0?recent:sections[tab]||[];
  const tabs=names.map((name,i)=>'<button type="button" aria-label="'+name+'" title="'+name+'" data-emotab="'+i+'" aria-pressed="'+(i===tab)+'">'+
    (i?picture(icons[i]):'<i class="far fa-clock"></i>')+'</button>').join("");
  const grid=values.map(e=>'<button type="button" '+attr+'="'+e+'">'+picture(e)+'</button>').join("") ||
    '<small style="grid-column:1/-1;padding:8px">Здесь появятся эмодзи из ваших сообщений и реакций.</small>';
  return '<div class="mail-emoji-tabs">'+tabs+'</div><div class="mail-category"><b>'+names[tab]+'</b><small>'+values.length+'</small></div><div class="mail-emoji-grid">'+grid+'</div>';
}
