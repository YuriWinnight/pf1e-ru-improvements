import {withMediaBudget} from "./mail-media.js";
import {bindEmojiDraft,rememberEmoji} from "./mail-emoji.js";
import {openStickers,addReceivedSet,forwardedSet} from "./mail-stickers.js";
import {chooseSpeaker,mailDialog,speakerField,speakerLabel} from "./mail-speaker.js";
import {forReaders,displayDice} from "./mail-dice.js";
import {bindSelection,paintSelection} from "./mail-selection.js";
import {groups,group,groupId,isMember,processGroup,groupDialog,groupInfo,currentMembers,leaveGroup,reconcileGroup,deleteGroup,manageGroups} from "./mail-groups.js";
import {registerMailRolls,rollDialog} from "./mail-rolls.js";
import {stage, pack, discard, removeUnusedSet, clipboardImage, category, clearPreviewCache, registerFileLimits, fileLimit, checkFileSize} from "./mail-files.js";
import {VoiceRecording,listMicrophones,transcribe} from "./mail-voice.js";
import {voiceTime, tones, emojis, esc, avatar, who, summary, picker, bubble, preview, showTranscript, messageActions, emojiButtons, attachMedia, fetchBlob, attachmentBlob, clearMedia, releaseMedia, positionLauncher, dragLauncher, scatterLetter} from "./mail-ui.js";
const MODULE = "pf1e-ru-improvements";
const setting = key => game.settings.get(MODULE, key);
const flag = (doc, key) => doc?.getFlag(MODULE, key);
let app, state, storageKey, sending, auditId;
const reading = new Set();
// Private breakdowns stay on the original sender's client, outside the shared journal.
const localRolls=new Map();
const auditEnabled = () => game.user.isGM && setting("mailGMArchive");
const making = new Map();
const requested = new Set();

function belongs(journal, from, to) {
  const members = flag(journal, "conversation");
  return !flag(journal,"mailGroup") && Array.isArray(members) && members.length === 2 && from !== to && members.includes(from) && members.includes(to) &&
    journal.ownership.default === 0 && members.every(id => journal.ownership[id] === 3) &&
    Object.entries(journal.ownership).every(([id, level]) => !level || members.includes(id) || game.users.get(id)?.isGM);
}
function threads(from, to) {
  if(to?.startsWith("group-")){
    const j=group(to);
    return j&&isMember(j,from)?[j]:[];
  }
  return game.journal.filter(journal => belongs(journal, from, to));
}
function save() {
  localStorage.setItem(storageKey, JSON.stringify(state));
}
function initState() {
  storageKey = [MODULE, "mail", game.world.id, game.user.id].join(".");
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  state = { contact: "", muted: {}, read: {}, drafts: {}, files: {}, replies: {}, outbox: [], ...saved };
}
function cutoff(peer){return Number(flag(game.user,"mailRemoved")?.[peer]??0);}
function rows(peer, sourceJournals = threads(game.user.id, peer)) {
  const messages = [], removed=peer?cutoff(peer):0;
  for (const journal of sourceJournals) for (const page of journal.pages) {
    const data = flag(page, "letter");
    if (!data || !flag(journal,"conversation").includes(data.from) || typeof data.body !== "string") continue;
    if(removed&&(page._stats?.createdTime??data.time??0)<=removed)continue;
    const read=flag(journal,"mailGroup") ? (data.from===game.user.id?
      currentMembers(journal).every(id=>id===data.from||data.readers?.[id]):!!data.readers?.[game.user.id]):data.read;
    messages.push({ ...data, dice:data.from===game.user.id&&localRolls.get(data.nonce)||data.dice, read,id: page.id, key: journal.id + "." + page.id, page, time: page._stats?.createdTime || data.time });
  }
  // Page creation time is epoch-based. In Foundry 11 legacy batchTime
  // can be server uptime, which put forwarded copies before all other mail.
  messages.sort((a,b)=>a.time-b.time||(a.order??0)-(b.order??0)||a.id.localeCompare(b.id));
  return messages;
}
function unread(peer, messages) {
  const cursor = state.read[peer];
  return messages.filter(m => m.from !== game.user.id && !m.read && (!cursor || m.time > cursor.time || (m.time === cursor.time && !cursor.ids.includes(m.id))));
}
async function acknowledge(messages) {
  if (auditId || !viewIsOpen() || !messages.length) return;
  const byJournal=new Map();
  for (const row of messages) {
    if (!row.page || row.from===game.user.id || row.read || reading.has(row.key)) continue;
    reading.add(row.key);
    const journal=row.page.parent;
    if (!byJournal.has(journal)) byJournal.set(journal,[]);
    byJournal.get(journal).push(row);
  }
  for(const [journal, items] of byJournal) {
    try {
      await journal.updateEmbeddedDocuments("JournalEntryPage",items.map(row=>({_id:row.id,["flags."+MODULE+".letter."+(flag(journal,"mailGroup")?"readers."+game.user.id:"read")]:true})));
    } catch (error) {console.warn(MODULE,"Статус прочтения",error);}
    finally {for(const row of items) reading.delete(row.key);}
  }
}
function participants() {
  return [...groups(),...game.users.filter(u => u.id !== game.user.id)].sort((a, b) => a.name.localeCompare(b.name, "ru"));
}
function ensureThread(from, to) {
  if (!game.users.get(from) || !game.users.get(to) || from === to) return;
  const members = [from, to].sort();
  const key = members.join("/");
  const existing = threads(from, to)[0];
  if (existing || making.has(key)) return existing ?? making.get(key);
  const task = JournalEntry.create({
    name: "Переписка · " + members.map(id => game.users.get(id).name).join(" и "),
    ownership: { default: 0, [from]: 3, [to]: 3 }, flags: { [MODULE]: { conversation: members } }
  }, { renderSheet: false }).finally(() => making.delete(key));
  making.set(key, task);
  return task;
}
async function threadFor(peer) {
  const from = game.user.id;
  const existing = threads(from, peer)[0];
  if (existing) return existing;
  if(peer.startsWith("group-"))throw Error("Группа недоступна.");
  const gm = game.users.activeGM;
  if (gm?.id === from || JournalEntry.canUserCreate?.(game.user)) return ensureThread(from, peer);
  if (gm && !requested.has(peer)) {
    requested.add(peer);
    try { await game.user.setFlag(MODULE, "openMail." + peer, foundry.utils.randomID()); }
    catch (error) { requested.delete(peer); throw error; }
  }
  return threads(from, peer)[0];
}
function deliver() {
  if (!state || sending || !state.outbox.length) return sending;
  sending = (async () => {
    const deferred = new Set();
    const heldFiles = new Set();
    for (;;) {
      const msg = state.outbox.find(m => !deferred.has(m.to) && !heldFiles.has(m.nonce));
      if (!msg) break;
      try {
        if(msg.file?.size>fileLimit()*1024*1024 && !rows(msg.to).some(r=>r.nonce===msg.nonce && r.from===game.user.id)){
          heldFiles.add(msg.nonce);
          continue;
        }
        const journal = await threadFor(msg.to);
        if (!journal) { deferred.add(msg.to); continue; }
        // A reconnect can repeat a submission after the server already committed it.
        if (!rows(msg.to).some(row => row.nonce === msg.nonce && row.from === game.user.id)) {
          const afterDelivery = [];
          const attachment = await pack(msg.file,journal,afterDelivery);
          if (!state.outbox.some(entry=>entry.nonce===msg.nonce)) continue;
          if(attachment)checkFileSize(attachment.size);
          const readers=flag(journal,"conversation").map(id=>game.users.get(id)).filter(Boolean);
          if(groupInfo(journal))readers.push({id:"future-member",isGM:false});
          const dice=forReaders(msg,readers);
          if(dice?.some((d,i)=>d.redacted&&!msg.dice[i].redacted)){
            localRolls.set(msg.nonce,msg.dice);
            if(localRolls.size>500)localRolls.delete(localRolls.keys().next().value);
          }
          const created = await withMediaBudget([attachment],()=>journal.createEmbeddedDocuments("JournalEntryPage", [{
            _id: msg.nonce, name: "Сообщение", type: "text", flags: { [MODULE]: { letter: {
              nonce: msg.nonce, body: msg.body, time: msg.time, from: game.user.id,
              persona: msg.persona, reply:msg.reply, quote:msg.quote, forward:msg.forward, dice, order:msg.order, attachment
            } } }
          }], { keepId: true, renderSheet: false }));
          if (!created?.some(page=>flag(page,"letter")?.nonce===msg.nonce)) throw new Error("Сервер не подтвердил запись сообщения.");
          for(const publish of afterDelivery)void publish().catch(error=>{
            console.warn(MODULE,"Копия набора",error);
            if(!attachment?.remote)ui.notifications.warn("Стикер доставлен, но резервную копию коллекции сохранить не удалось.");
          });
        }
        state.outbox = state.outbox.filter(m => m.nonce !== msg.nonce);
        save(); await discard(msg.file);
      } catch (error) {
        if(msg.file?.size>fileLimit()*1024*1024){heldFiles.add(msg.nonce);continue;}
        deferred.add(msg.to);
        ui.notifications.warn("Сообщение ожидает отправки. " + error.message);
      }
    }
  })().finally(() => { sending = undefined; refresh(); });
  return sending;
}
function viewIsOpen() {
  return app?.rendered && !app._minimized && !document.hidden && document.hasFocus() &&
    (!ui.activeWindow || ui.activeWindow === app);
}
function launcher() {
  let button = document.querySelector("#pf1ru-mail-button");
  if (button) return button;
  button = document.createElement("button");
  button.type = "button";
  button.id = "pf1ru-mail-button";
  button.className = "app";
  button.innerHTML = '<i class="fas fa-envelope"></i><span hidden></span>';
  dragLauncher(button,state,save,()=>setting("mailIconLock"));
  button.onclick = async () => {
    app ??= new Messenger();
    if(app.closePromise)await app.closePromise;
    if(app.rendered && !app._minimized){await app.close();return;}
    if(app.rendered){await app.maximize();app.bringToTop();}
    else {
      app.reopenView=state.windowView?.peer===(auditId || state.contact)?state.windowView:null;
      app.render(true,{...state.windowBounds});
    }
    deliver();
  };
  document.body.append(button);
  positionLauncher(button,state,setting("mailIconSize"));
  return button;
}

function refresh() {
  if (!state) return;
  const people=participants();
  const history=new Map(people.map(u=>[u.id,rows(u.id)]));
  const contacts=people.filter(u=>u.group||!cutoff(u.id)||history.get(u.id).length||state.outbox.some(m=>m.to===u.id)||state.reopened===u.id);
  if (!contacts.some(u => u.id === state.contact)) {
    app?.cancelVoice();
    state.contact = contacts[0]?.id ?? "";
  }
  const audit = auditEnabled() && auditId && game.journal.get(auditId);
  if (!audit) auditId=null;
  const messages = audit ? rows(null,[audit]) : history.get(state.contact) ?? [];
  const counts = new Map(contacts.map(u => [u.id, unread(u.id, history.get(u.id)).length]));
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const button = launcher();
  if (button) {
    positionLauncher(button,state,setting("mailIconSize"));
    const badge = button.querySelector("span");
    badge.hidden = total === 0;
    badge.textContent = String(total);
    button.title = total ? "Личные сообщения · непрочитанных " + total : "Личные сообщения";
    button.setAttribute("aria-label", button.title);
  }
  if (app?.rendered) app.paint(contacts, messages, counts);
}


function ownLetter(row){
  return row.from===game.user.id&&row.page.parent?.pages.has(row.id)&&flag(row.page,"letter")?.from===game.user.id;
}
// The thread is shared so each reader can acknowledge, pin and react.
// Only the sender may change the contents or remove an individual letter.
Hooks.on("preUpdateJournalEntryPage",(page,change,options)=>{
  if(options?.pf1ruArchiveMedia&&game.user.isGM)return;
  const data=flag(page,"letter");
  if(!data||!flag(page.parent,"conversation"))return;
  const delta=foundry.utils.expandObject(change).flags?.[MODULE];
  if(!delta)return;
  if(Object.hasOwn(delta,"-=letter"))return false;
  const patch=delta.letter;
  if(patch===undefined)return;
  if(!patch||typeof patch!=="object"||Object.hasOwn(patch,"-=from")||("from" in patch&&patch.from!==data.from))return false;
  if(data.from!==game.user.id&&Object.keys(patch).some(k=>!["read","readers","reactions","pinned","words"].includes(k)))return false;
});
Hooks.on("preDeleteJournalEntryPage",page=>{
  const data=flag(page,"letter");
  if(data&&flag(page.parent,"conversation")&&data.from!==game.user.id)return false;
});
class Messenger extends Application {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions,{id:"pf1ru-messenger",title:"Личные сообщения",
      template:"modules/"+MODULE+"/templates/messenger.html",width:Math.min(innerWidth-16,740)-(state?.contactsCollapsed?Math.min(215,innerWidth*.3):0),height:Math.min(innerHeight-32,530),resizable:true});
  }
  get root() { return this.element?.[0]?.querySelector(".pf1ru-inbox") ?? this.element?.[0]; }
  windowBounds(){
    const frame=this.element?.[0];
    if(!frame?.isConnected)return null;
    const style=getComputedStyle(frame);
    return {left:parseFloat(style.left),top:parseFloat(style.top),width:frame.offsetWidth,height:frame.offsetHeight};
  }
  readingPosition(){
    const list=this.root?.querySelector("ol");
    if(!list?.dataset.peer)return null;
    const top=list.getBoundingClientRect().top;
    const first=[...list.children].find(el=>el.dataset.key && el.getBoundingClientRect().bottom>top);
    return {peer:list.dataset.peer,key:first?.dataset.key,offset:first?first.getBoundingClientRect().top-top:0,
      scroll:list.scrollTop,query:this.root.querySelector('[name="findMessage"]').value,filter:this.filter || ""};
  }
  restoreReadingPosition(view){
    const list=this.root.querySelector("ol");
    if(!view || list.dataset.peer!==view.peer)return;
    const first=[...list.children].find(el=>view.key && el.dataset.key===view.key);
    list.scrollTop=first?list.scrollTop+first.getBoundingClientRect().top-list.getBoundingClientRect().top-view.offset:view.scroll;
  }
  async minimize(){
    if(!this.rendered || this._minimized!==false)return;
    const frame=this.element[0];
    this.foldedView={bounds:this.windowBounds(),reading:this.readingPosition()};
    frame.style.setProperty("--mail-folded-height",frame.querySelector(".window-header").offsetHeight+1+"px");
    this._minimized=true;
    frame.classList.add("minimized");
  }
  async maximize(){
    if(!this._minimized || !this.foldedView)return;
    const view=this.foldedView,frame=this.element[0];
    // Restore layout and reading position in one task, before the next browser paint.
    frame.classList.remove("minimized");
    this._minimized=false;
    this.setPosition({...this.position,width:view.bounds.width,height:view.bounds.height});
    this.restoreReadingPosition(view.reading);
    this.foldedView=null;
    this.syncBottomButton();
    this.observeRead();
  }
  syncBottomButton(){
    const list=this.root?.querySelector("ol");
    if(list)this.root.querySelector("[data-act=bottom]").hidden=list.scrollHeight-list.clientHeight-list.scrollTop<=3;
  }
  async close(options) {
    if(this.closePromise)return this.closePromise;
    const bounds=this.windowBounds();
    if(bounds && this.foldedView)Object.assign(bounds,{width:this.foldedView.bounds.width,height:this.foldedView.bounds.height});
    if(bounds){
      state.windowBounds=bounds;
      state.windowView=this.foldedView?this.foldedView.reading:this.readingPosition() ?? state.windowView;
      save();
    }
    this.foldedView=null;
    this.selectedKeys.clear();
    this.historyResize?.disconnect();
    this.cancelVoice();
    this.observer?.disconnect(); this.root?.querySelectorAll("ol li").forEach(li=>li._mediaObserver?.disconnect()); this.events?.abort(); clearMedia(); this.entries=null; this.filter="";this.localWords?.clear();
    this.closePromise=super.close(options);
    try {await this.closePromise;} finally {this.closePromise=null;}
  }
  selectedKeys=new Set();
  switchTo(id, audit=false) {
    this.selectedKeys.clear();
    if (audit && !auditEnabled()) return;
    if(id!==state.contact || audit)this.cancelVoice();
    this.root.querySelector(".mail-emoji").hidden=true;
    if (audit) auditId=id;
    else {auditId=null;state.contact=id;state.reopened=cutoff(id)?id:null;save();}
    this.filter="";
    this.root.querySelector('[name="findMessage"]').value="";
    this.setSearch(false);
    this.dismissMenus();refresh();
  }
  async attach(file, peer=state.contact) {
    if (!file || auditId || !peer) return;
    if(this.recording)throw new Error("Сначала завершите запись голосового сообщения.");
    const ref=await stage(file);
    const old=state.files[peer];
    state.files[peer]=ref;save();await discard(old);refresh();
  }
  cancelVoice() {
    this.recording?.cancel();
    this.recording=null;
  }
  async toggleVoice(){
    if(this.recording){this.recording.stop();return;}
    const peer=state.contact;
    if(state.files[peer])throw new Error("Сначала отправьте или уберите текущее вложение.");
    const failed=error=>{
      if(this.recording!==recording)return;
      this.cancelVoice();refresh();ui.notifications.warn(error.message);
    };
    const recording=new VoiceRecording(async (file,duration)=>{
      try{
        const ref=await stage(file);
        if(this.recording!==recording || state.files[peer]){await discard(ref);return;}
        state.files[peer]={...ref,voice:true,duration};save();
      }catch(error){failed(error);}
      finally{if(this.recording===recording){this.cancelVoice();refresh();}}
    },failed,level=>{
      if(this.recording===recording)this.root?.style.setProperty("--voice-level",level.toFixed(3));
    });
    this.recording=recording;refresh();
    try {await recording.start(setting("mailMicrophone"));}catch(error){failed(error);}
    refresh();
  }
  observeRead() {
    if (this.foldedView || !viewIsOpen() || auditId || !this.entries) return;
    const list=this.root.querySelector("ol"), rect=list.getBoundingClientRect();
    if (!rect.height || !rect.width) return;
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 3;
    const complete = atEnd && !this.filter && !this.root.querySelector('[name="findMessage"]').value.trim();
    const seen=[];
    for(const li of list.children) {
      const row=this.entries.get(li.dataset.key);
      if(!row || row.from===game.user.id || row.read || li.classList.contains("vanishing")) continue;
      const r=li.getBoundingClientRect();
      if(complete || (r.bottom>rect.top && r.top<rect.bottom)) seen.push(row);
    }
    acknowledge(seen);
  }
  setSearch(open) {
    const input=this.root.querySelector('[name="findMessage"]');
    input.parentElement.hidden=!open;
    this.root.querySelector('[data-act="search"]').setAttribute("aria-expanded",String(open));
    if (open) input.focus();
    else input.value="";
  }
  syncContacts() {
    const root=this.root;
    if(!root?.querySelector(".mail-layout"))return;
    const visible=!state.contactsCollapsed;
    root.querySelector(".mail-people").hidden=!visible;
    const toggle=root.querySelector('[data-act="contacts"]');
    toggle.setAttribute("aria-expanded",String(visible));
    toggle.title=visible ? "Свернуть список диалогов" : "Показать список диалогов";
    toggle.setAttribute("aria-label",toggle.title);
  }
  toggleContacts() {
    const frame=this.element[0], side=this.root.querySelector(".mail-people");
    const scale=this.position?.scale || 1, right=frame.getBoundingClientRect().right;
    const width=frame.offsetWidth;
    const opening=side.hidden;
    side.hidden=false;
    const delta=side.offsetWidth;
    state.contactsCollapsed=!opening;
    this.syncContacts();
    const next=Math.min(innerWidth/scale,width+(opening?delta:-delta));
    this.setPosition({width:next,left:Math.max(0,right-next*scale)});
    save();
  }
  bindLeftResize(frame){
    const handle=frame.querySelector(".window-resizable-handle");
    if(!handle)return;
    const options={signal:this.events.signal};
    let drag;
    handle.addEventListener("pointerdown",e=>{
      if(setting("mailResizeSide")!=="left" || e.button!==0 || !e.isPrimary || this._minimized)return;
      e.preventDefault();e.stopImmediatePropagation();
      const bounds=this.windowBounds();
      drag={...bounds,x:e.clientX,y:e.clientY,id:e.pointerId,scale:this.position?.scale || 1};
      handle.setPointerCapture(e.pointerId);
      this.bringToTop();
    },{...options,capture:true});
    handle.addEventListener("pointermove",e=>{
      if(!drag || e.pointerId!==drag.id)return;
      const right=drag.left+drag.width*drag.scale;
      const width=Math.min(right/drag.scale,drag.width+(drag.x-e.clientX)/drag.scale);
      const height=Math.min((innerHeight-drag.top)/drag.scale,drag.height+(e.clientY-drag.y)/drag.scale);
      this.setPosition({width:Math.max(1,width),height:Math.max(1,height)});
      this.setPosition({left:right-frame.offsetWidth*drag.scale,top:drag.top});
    },options);
    handle.addEventListener("lostpointercapture",e=>{
      if(drag?.id===e.pointerId){drag=null;this._onResize(e);}
    },options);
  }
  dismissMenus() {
    this.root.querySelector(".mail-navigation").classList.remove("open");
    for (const menu of this.root.querySelectorAll(".mail-choices")) menu.hidden=true;
    for (const trigger of this.root.querySelectorAll(".mail-picker > button")) trigger.setAttribute("aria-expanded","false");
    this.menuKey=null;
    this.selectedText="";
  }
  openActions(row, x, y) {
    if (!row?.page || auditId) return;
    const li=[...this.root.querySelector("ol").children].find(el=>el.dataset.key===row.key);
    const paragraph=li?.querySelector(".mail-bubble > p"), selection=window.getSelection();
    const text=paragraph && selection?.rangeCount && paragraph.contains(selection.anchorNode) && paragraph.contains(selection.focusNode)
      ? selection.toString() : "";
    this.dismissMenus();
    this.menuKey=row.key;
    this.selectedText=text;
    const menu=this.root.querySelector(".mail-action-menu");
    menu.innerHTML=messageActions(row,text.trim());
    menu.hidden=false;
    this.placeMenu(menu,x,y);
    menu.firstElementChild.focus({preventScroll:true});
  }
  placeMenu(menu,x,y) {
    const box=this.root.getBoundingClientRect();
    menu.style.left=Math.max(2,Math.min(x-box.left,box.width-menu.offsetWidth-2))+"px";
    menu.style.top=Math.max(2,Math.min(y-box.top,box.height-menu.offsetHeight-2))+"px";
  }
  activateListeners(html) {
    super.activateListeners(html);
    const root=html[0], form=root.querySelector("form"), body=form.querySelector("textarea");
    const run=fn=>Promise.resolve().then(fn).catch(e=>ui.notifications.warn(e.message));
    const input=name=>root.querySelector('[name="'+name+'"]');
    input("tone").innerHTML=Object.entries(tones).map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join("");
    this.events?.abort();
    this.events=new AbortController();
    this.paintDraft=bindEmojiDraft(body,this.events.signal);
    if(this.reopenView){
      this.filter=this.reopenView.filter || "";
      input("findMessage").value=this.reopenView.query || "";
      const search=Boolean(input("findMessage").value);
      input("findMessage").parentElement.hidden=!search;
      root.querySelector('[data-act="search"]').setAttribute("aria-expanded",String(search));
    }
    this.syncContacts();
    this.bindLeftResize(this.element[0]);
    this.historyResize?.disconnect();
    this.historyResize=new ResizeObserver(()=>{
      this.syncBottomButton();
      const height=this.root?.clientHeight;
      if(height)root.style.setProperty("--mail-panel-height",height+"px");
    });
    this.historyResize.observe(root.querySelector("ol"));
    // Attachment previews can grow after the list itself has reached its final height.
    root.querySelector("ol").addEventListener("load",()=>this.syncBottomButton(),true);
    root.querySelector("ol").addEventListener("error",event=>{
      const img=event.target;
      if(img.matches?.(".mail-source .mail-avatar")&&!img.dataset.fallback){
        img.dataset.fallback="true";img.src="icons/svg/mystery-man.svg";
      }
    },true);
    const microphones=access=>listMicrophones(input("microphone"),setting("mailMicrophone"),access);
    input("microphone").onchange=e=>{this.cancelVoice();return game.settings.set(MODULE,"mailMicrophone",e.target.value);};
    navigator.mediaDevices?.addEventListener?.("devicechange",()=>{if(!root.querySelector(".pf1ru-sound-settings").hidden)run(()=>microphones(false));},{signal:this.events.signal});
    input("theme").onchange=e=>game.settings.set(MODULE,"mailTheme",e.target.value);
    input("roundedCorners").onchange=e=>game.settings.set(MODULE,"mailRoundedCorners",e.target.checked);
    input("resizeSide").onchange=e=>game.settings.set(MODULE,"mailResizeSide",e.target.value);
    input("findContact").oninput=input("findMessage").oninput=refresh;
    body.oninput=()=>{state.drafts[state.contact]=body.value;save();};
    input("volume").oninput=e=>root.querySelector("output").value=e.target.value+"%";
    input("volume").onchange=e=>game.settings.set(MODULE,"mailVolume",Number(e.target.value));
    input("tone").onchange=async e=>{await game.settings.set(MODULE,"mailTone",e.target.value);
      if (!setting("mailSilent")) AudioHelper.play({src:tonePath(e.target.value),volume:setting("mailVolume")/100},false);};
    input("attachment").onchange=e=>{const file=e.target.files[0];e.target.value="";run(()=>this.attach(file));};
    root.addEventListener("paste",e=>{
      const data=e.clipboardData;
      if (auditId || !data || (!data.files.length && !/<img\b/i.test(data.getData("text/html")))) return;
      const peer=state.contact, image=clipboardImage(data);
      e.preventDefault();run(async()=>{const file=await image;if(file)await this.attach(file,peer);});
    });
    form.onsubmit=e=>{e.preventDefault();run(()=>this.send());};
    body.onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};
    document.addEventListener("pointerdown",e=>{
      if(!root.contains(e.target) || !e.target.closest(".mail-choices,.mail-picker")) this.dismissMenus();
      if(!root.contains(e.target) || !e.target.closest(".mail-emoji,[data-act=emoji]"))root.querySelector(".mail-emoji").hidden=true;
    },{signal:this.events.signal,capture:true});
    root.addEventListener("keydown",e=>{
      if(e.key!=="Escape")return;
      if(this.selectedKeys.size){
        this.selectedKeys.clear();this.dismissMenus();paintSelection(this);
        e.preventDefault();e.stopPropagation();return;
      }
      const emojis=root.querySelector(".mail-emoji");
      if(!emojis.hidden){emojis.hidden=true;body.focus();e.preventDefault();e.stopPropagation();return;}
      const menu=root.querySelector(".mail-choices:not([hidden])");
      const navigation=root.querySelector(".mail-navigation.open");
      if(navigation){
        this.dismissMenus();navigation.querySelector(".mail-menu-toggle").focus();e.preventDefault();e.stopPropagation();return;
      }
      if(menu){
        const trigger=menu.parentElement.querySelector(':scope > button') ?? [...root.querySelectorAll("ol li[data-key]")].find(li=>li.dataset.key===this.menuKey);
        this.dismissMenus();trigger?.focus();
      }else if(e.target===input("findMessage")){this.setSearch(false);refresh();root.querySelector('[data-act="search"]').focus();}
      else return;
      e.preventDefault();e.stopPropagation();
    });
    root.querySelector("[data-people]").addEventListener("contextmenu",e=>{
      const btn=e.target.closest("[data-peer-id]");
      if(!btn)return;
      e.preventDefault();e.stopPropagation();
      this.openContactMenu(btn.dataset.peerId,e.clientX,e.clientY);
    });
    root.querySelector("ol").addEventListener("contextmenu",e=>{
      if(e.target.closest(".mail-sticker"))e.preventDefault();
      const row=this.entries?.get(e.target.closest("li[data-key]")?.dataset.key);
      if(!row?.page || auditId)return;
      e.preventDefault();e.stopPropagation();this.openActions(row,e.clientX,e.clientY);
    });
    root.querySelector("ol").addEventListener("keydown",e=>{
      if(e.key!=="ContextMenu" && !(e.shiftKey && e.key==="F10"))return;
      const li=e.target.closest("li[data-key]"),row=this.entries?.get(li?.dataset.key);
      if(!row?.page || auditId)return;
      e.preventDefault();const box=li.getBoundingClientRect();this.openActions(row,box.left,box.top);
    });
    root.querySelector("ol").addEventListener("scroll",()=>{this.syncBottomButton();this.observeRead();},{passive:true});
    root.addEventListener("pointerup",()=>requestAnimationFrame(()=>this.observeRead()));
    bindSelection(this);
    const openRoll=e=>{
      const total=e.target.closest('.mail-roll-result .dice-total[role="button"]');
      if(!total||this.selectedKeys.size)return;
      e.preventDefault();e.stopPropagation();
      const list=total.closest(".pf1ru-conversation");
      const atEnd=list.scrollHeight-list.clientHeight-list.scrollTop<3;
      const expanded=total.nextElementSibling.classList.toggle("expanded");
      total.setAttribute("aria-expanded",String(expanded));
      total.title=expanded?"Свернуть подробности":"Показать подробности броска";
      if(expanded){
        const result=total.parentElement;
        if(atEnd&&total.closest("li")===list.lastElementChild&&result.offsetHeight<list.clientHeight-32)list.scrollTop=list.scrollHeight;
        else result.scrollIntoView({block:result.offsetHeight>list.clientHeight?"start":"nearest"});
      }
      this.syncBottomButton();
    };
    root.addEventListener("click",openRoll);
    root.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" ")openRoll(e);});
    root.addEventListener("click",e=>{
      const btn=e.target.closest("button");if(!btn)return;
      if(btn.hasAttribute("data-section")){
        const nav=btn.closest(".mail-navigation-body");
        nav.dataset.section=btn.dataset.section;
        nav.querySelector(".mail-filters").hidden=true;
        nav.querySelector('[data-act="filters"]').setAttribute("aria-expanded","false");
        for(const tab of nav.querySelectorAll(".mail-sections button"))tab.setAttribute("aria-pressed",String(tab===btn));
        return;
      }
      if(btn.dataset.act==="playVoice"){
        const audio=btn.parentElement.querySelector("audio");
        if(audio.paused){
          run(()=>audio.play());
          const block=btn.parentElement;
          if(!Number(block.dataset.duration) && !Number.isFinite(audio.duration) && !block.dataset.measuring){
            // Older WebM recordings can omit the duration from their container.
            const row=this.entries.get(btn.closest("li[data-key]").dataset.key);
            block.dataset.measuring="true";
            attachmentBlob(row).arrayBuffer().then(bytes=>new OfflineAudioContext(1,1,16000).decodeAudioData(bytes))
              .then(buffer=>{block.dataset.duration=buffer.duration;audio.dispatchEvent(new Event("durationchange"));})
              .catch(()=>{delete block.dataset.measuring;});
          }
        }else audio.pause();
        return;
      }
      if(btn.hasAttribute("data-word-start")){
        const player=btn.closest(".mail-bubble").querySelector("audio");
        const seek=()=>{player.currentTime=Number(btn.dataset.wordStart);run(()=>player.play());};
        if(player.readyState)seek();else{player.addEventListener("loadedmetadata",seek,{once:true});player.load();}
        return;
      }
      if(btn.dataset.act==="microphones"){run(()=>microphones(true));return;}
      if(btn.hasAttribute("data-filter")){this.filter=btn.dataset.filter;const compact=btn.closest(".mail-navigation.open");this.dismissMenus();refresh();root.querySelector(compact?".mail-menu-toggle":'[data-act="filters"]').focus();return;}
      if(btn.dataset.peerId) return this.switchTo(btn.dataset.peerId);
      if(btn.dataset.auditId) return this.switchTo(btn.dataset.auditId,true);
      if(btn.hasAttribute("data-emotab")){
        const panel=btn.closest(".mail-emotes,.mail-reactions");
        const tab=Number(btn.dataset.emotab),top=panel.querySelector(".mail-emoji-tabs").scrollTop;
        panel.innerHTML=emojiButtons(panel.matches(".mail-emotes")?"data-emoji":"data-reaction",tab,state.recentEmoji);
        panel.querySelector(".mail-emoji-tabs").scrollTop=top;
        panel.querySelector('[aria-pressed="true"]').scrollIntoView({block:"nearest"});
        return;
      }
      if(btn.dataset.emoji){
        if(body.value.length-body.selectionEnd+body.selectionStart+btn.dataset.emoji.length<=body.maxLength){
          body.focus({preventScroll:true});
          body.setRangeText(btn.dataset.emoji,body.selectionStart,body.selectionEnd,"end");
          if(body.selectionEnd===body.value.length)body.scrollTop=body.scrollHeight;
          body.dispatchEvent(new Event("input",{bubbles:true}));
        }
        return;
      }
      const row=this.entries?.get(btn.closest(".mail-action-menu") ? this.menuKey : btn.closest("li[data-key]")?.dataset.key);
      if(btn.dataset.reaction && row && !auditId) {
        run(()=>this.react(row,btn.dataset.reaction));return;
      }
      if(btn.dataset.act) run(()=>this.command(btn.dataset.act,row,btn));
    });
    root.addEventListener("input",e=>{
      if(e.target.matches("[data-voice-seek]"))e.target.parentElement.querySelector("audio").currentTime=Number(e.target.value);
    });
    for(const event of ["loadedmetadata","durationchange","play","pause","timeupdate","ended"]){
      root.addEventListener(event,e=>{
        const audio=e.target,block=audio.closest?.(".mail-voice-player");
        if(!block || audio.tagName!=="AUDIO")return;
        const playing=!audio.paused && !audio.ended,button=block.querySelector("[data-act=playVoice]");
        button.firstElementChild.className=playing?"fas fa-pause":"fas fa-play";
        button.setAttribute("aria-label",playing?"Приостановить":"Воспроизвести голосовое сообщение");
        const seek=block.querySelector("input");
        const duration=Number.isFinite(audio.duration)?audio.duration:Number(block.dataset.duration);
        seek.disabled=!(duration>0);
        if(duration>0){seek.max=duration;seek.value=audio.currentTime;}
        block.querySelector("time").textContent=voiceTime(playing || audio.currentTime>0?audio.currentTime:duration);
      },true);
    }
    root.addEventListener("timeupdate",e=>{
      const audio=e.target;
      if(audio.tagName!=="AUDIO")return;
      const container=audio.closest(".mail-bubble")?.querySelector(".mail-transcript > div");
      if(!container)return;
      const words=container.children, time=audio.currentTime;
      let low=0,high=words.length;
      while(low<high){
        const mid=Math.floor((low+high)/2);
        if(Number(words[mid].dataset.wordStart)<=time)low=mid+1;else high=mid;
      }
      const last=words[low-1], current=last && time<Number(last.dataset.wordEnd)?last:null;
      if(container._playing!==current){
        container._playing?.classList.remove("playing");current?.classList.add("playing");container._playing=current;
      }
    },true);
    this.observer?.disconnect();
    this.observer=new IntersectionObserver(()=>this.observeRead(),{root:root.querySelector("ol")});
    root.addEventListener("focusin",()=>requestAnimationFrame(()=>this.observeRead()));
    requestAnimationFrame(refresh);
  }
  identity() {
    const actor=this.actors().find(a=>a.id===state.asActor);
    return actor ? {name:actor.name,img:actor.img,actor:actor.id} : {name:game.user.name,img:game.user.avatar};
  }
  actors() {
    const actors=new Map();
    const add=a=>{
      if(a&&!actors.has(a.id)&&(a.isOwner||game.user.isGM||a===game.user.character))actors.set(a.id,a);
    };
    add(game.user.character);
    for(const token of globalThis.canvas?.tokens?.controlled??[])add(token.actor);
    for(const a of game.actors)if(a.type==="character"||a.type==="npc")add(a);
    return [...actors.values()];
  }
  enqueue(peer,data) {
    if ((!game.users.get(peer)&&!group(peer)) || (!game.users.get(peer)?.isGM && !game.user.can("MESSAGE_WHISPER"))) throw new Error("Нет права отправить сообщение этому пользователю.");
    const outgoing=(Array.isArray(data)?data:[data]).map(entry=>{
      if(entry.file)checkFileSize(entry.file.size);
      return {...entry,to:peer,nonce:foundry.utils.randomID(),time:Date.now(),persona:entry.persona??this.identity()};
    });
    const old=state.outbox;
    state.outbox=old.concat(outgoing);
    try { save(); } catch(error) { state.outbox=old;throw error; }
    refresh();deliver();
    return outgoing;
  }
  send() {
    if(auditId || !state.contact || this.recording)return;
    this.root.querySelector(".mail-emoji").hidden=true;
    const peer=state.contact, body=this.root.querySelector("textarea").value.trim(), file=state.files[peer];
    if(!body&&!file)return;
    const reply=state.replies[peer];
    this.enqueue(peer,{body,file,reply:reply?.key ?? reply,quote:reply?.text});
    delete state.replies[peer];delete state.files[peer];delete state.drafts[peer];save();
    if(body)this.remember(body);
    refresh();this.root.querySelector("textarea").focus();
  }
  remember(text){
    const history=rememberEmoji(state.recentEmoji,text);
    if(history===state.recentEmoji)return;
    state.recentEmoji=history;
    save();
    const emotes=this.root.querySelector(".mail-emotes");
    if(emotes)emotes.innerHTML=emojiButtons("data-emoji",0,history);
  }
  async react(row,emoji) {
    if(!emojis.includes(emoji) || !row.page || auditId)return;
    const key="letter.reactions."+game.user.id;
    if(row.reactions?.[game.user.id]===emoji) await row.page.unsetFlag(MODULE,key);
    else {await row.page.setFlag(MODULE,key,emoji);this.remember(emoji);}
    this.dismissMenus();refresh();
  }
  async forget(peer){
    const j=group(peer);
    const label=participants().find(u=>u.id===peer)?.name;
    if(!label||auditId)return;
    const question=j?"Вы выйдете из группы. Если вы последний участник, группа и вся переписка будут удалены.":"История исчезнет только у вас. Новое сообщение начнёт диалог заново.";
    const until=rows(peer).reduce((latest,row)=>Math.max(latest,row.time),cutoff(peer))||Date.now();
    const pending=state.outbox.filter(m=>m.to===peer).map(m=>m.nonce);
    if(!await Dialog.confirm({title:j?"Выйти и удалить чат у себя?":"Удалить чат у себя?",content:"<p><b>"+esc(label)+"</b></p><p>"+question+"</p>"+(pending.length?"<p>Неотправленные сообщения будут отменены.</p>":""),defaultYes:false}))return;
    if(j)await leaveGroup(j);
    await game.user.setFlag(MODULE,"mailRemoved."+peer,until);
    if(state.contact===peer){this.cancelVoice();this.selectedKeys.clear();}
    if(state.reopened===peer)state.reopened=null;
    const files=[state.files[peer],...state.outbox.filter(m=>pending.includes(m.nonce)).map(m=>m.file)];
    state.outbox=state.outbox.filter(m=>!pending.includes(m.nonce));
    for(const map of [state.files,state.drafts,state.replies,state.read,state.muted])delete map[peer];
    delete state.windowView;
    this.root.querySelector('[name="findContact"]').value="";
    save();refresh();
    await Promise.all(files.filter(Boolean).map(discard));
  }
  openContactMenu(peer,x,y){
    if(!peer||auditId)return;
    this.dismissMenus();
    const j=group(peer),menu=this.root.querySelector(".mail-action-menu");
    const action=(id,label,icon)=>'<button type="button" data-contact="'+esc(peer)+'" data-act="'+id+'"><i class="fas fa-'+icon+'"></i>'+label+'</button>';
    menu.innerHTML=(j?action("members","Настройки группы","users"):"")+action("forget",j?"Выйти и удалить у себя":"Удалить чат у себя","trash")+
      (j&&game.user.isGM?action("removeGroup","Удалить группу у всех","trash-alt"):"");
    menu.hidden=false;
    this.placeMenu(menu,x,y);
    menu.firstElementChild.focus({preventScroll:true});
  }
  async command(type,row,button) {
    const root=this.root,peer=state.contact, control=n=>root.querySelector(n);
    if(type==="createGroup")return groupDialog(null,participants());
    if(type==="manageGroups")return manageGroups();
    if(button?.dataset.contact&&!auditId){
      const target=button.dataset.contact;
      this.dismissMenus();
      if(type==="forget")return this.forget(target);
      if(type==="removeGroup")return deleteGroup(group(target));
      if(type==="members"&&group(target))return groupDialog(group(target),participants());
    }
    if(type==="members"&&!auditId&&group(peer)){this.dismissMenus();return groupDialog(group(peer),participants());}
    if(type==="bottom"){const list=control("ol");list.scrollTop=list.scrollHeight;this.syncBottomButton();this.observeRead();return;}
    const navigation=control(".mail-navigation");
    if(type==="navigation"){
      const open=!navigation.classList.contains("open");
      this.dismissMenus();
      if(open){
        if(auditId && navigation.querySelector(".mail-navigation-body").dataset.section==="manage")navigation.querySelector('button[data-section="chat"]').click();
        navigation.classList.add("open");button.setAttribute("aria-expanded","true");
        navigation.querySelector('.mail-sections [aria-pressed=true]').focus();
      }
      return;
    }
    if(navigation.classList.contains("open") && type!=="filters"){this.dismissMenus();control(".mail-menu-toggle").focus();}
    if(type==="contacts"){
      this.toggleContacts();
      this.dismissMenus();refresh();return;
    }
    if(type==="search"){this.setSearch(control(".mail-filter").hidden);refresh();return;}
    if(type==="persona"){
      this.dismissMenus();
      control(".mail-emoji").hidden=true;
      return chooseSpeaker(this.actors(),state.asActor,actor=>{
        state.asActor=actor?.id??"";save();refresh();control("textarea")?.focus();
      });
    }
    if(type==="filters"){
      const menu=button.nextElementSibling,open=menu.hidden;
      if(!navigation.classList.contains("open"))this.dismissMenus();
      else {menu.hidden=true;button.setAttribute("aria-expanded","false");}
      if(open){
        menu.hidden=false;button.setAttribute("aria-expanded","true");
        (menu.querySelector('[aria-pressed="true"]') ?? menu.firstElementChild)?.focus();
      }
      return;
    }
    if(type==="sound"){const p=control(".pf1ru-sound-settings");p.hidden=!p.hidden;if(!p.hidden)await listMicrophones(control('[name="microphone"]'),setting("mailMicrophone"));return;}
    if(type==="transcribe" && row?.attachment?.voice){
      if(this.transcribing){ui.notifications.warn("Уже идёт расшифровка голосового сообщения.");return;}
      this.transcribing=row.key;refresh();
      try {
        const words=await transcribe(await fetchBlob(row));
        if(row.page.parent?.pages.some(p=>p.id===row.id)){
          if(flag(row.page.parent,"conversation")?.includes(game.user.id))await row.page.setFlag(MODULE,"letter.words",words);
          else (this.localWords??=new Map()).set(row.key,words);
        }
      }finally{this.transcribing=null;refresh();}
      return;
    }
    if(type==="muteAll"){await game.settings.set(MODULE,"mailSilent",!setting("mailSilent"));return;}
    if(type==="preview" && row){preview(row);return;}
    if(type==="download" && row?.attachment?.data){
      if(row.attachment.sticker)return;
      this.dismissMenus();
      const blob=await fetchBlob(row);
      saveDataToFile(blob,blob.type,row.attachment.name);
      return;
    }
    if(type==="jump"){this.setSearch(false);this.filter="";refresh();
      const li=[...control("ol").children].find(el=>el.dataset.key===button.dataset.ref);
      if(li){li.scrollIntoView({block:"center"});li.animate([{outline:"2px solid #47796c"},{outline:"2px solid transparent"}],900);}
      return;
    }
    if(auditId || !peer)return;
    if(type==="unselect"){this.selectedKeys.clear();refresh();return;}
    if(["sendSelected","copySelected","deleteSelected"].includes(type)){
      const chosen=rows(peer).filter(r=>this.selectedKeys.has(r.key));
      if(!chosen.length)return;
      if(type==="sendSelected")return this.forwardMany(chosen);
      if(type==="copySelected"){
        await game.clipboard.copyPlainText(chosen.map(r=>r.body||r.dice?.map(d=>d.name+" · "+d.total).join("\n")||r.attachment?.name).join("\n"));
      }else{
        const mine=chosen.filter(ownLetter);
        if(!mine.length)return;
        const kept=chosen.length-mine.length;
        if(!await Dialog.confirm({title:"Удалить выбранные сообщения?",content:"<p>Ваши сообщения исчезнут у всех участников. Будет удалено · "+mine.length+"</p>"+(kept?"<p>Чужие сообщения останутся · "+kept+"</p>":""),defaultYes:false}))return;
        for(const j of new Set(mine.map(r=>r.page.parent))){
          const ids=chosen.filter(r=>r.page.parent===j&&ownLetter(r)).map(r=>r.id);
          if(ids.length)await j.deleteEmbeddedDocuments("JournalEntryPage",ids);
        }
      }
      this.selectedKeys.clear();refresh();return;
    }
    if(type==="dice")return rollDialog(this.actors(),state.asActor,participants().find(u=>u.id===peer)?.name,data=>this.enqueue(peer,data));
    if(type==="voice"){await this.toggleVoice();return;}
    if(type==="cancelVoice"){this.cancelVoice();refresh();return;}
    if(type==="mute"){state.muted[peer]=!state.muted[peer];save();refresh();return;}
    if(type==="attach"){control('[name="attachment"]').click();return;}
    if(type==="emoji"){
      const panel=control(".mail-emoji"),emotes=control(".mail-emotes");
      if(!emotes.childElementCount)emotes.innerHTML=emojiButtons("data-emoji",undefined,state.recentEmoji);
      panel.hidden=!panel.hidden;
      return;
    }
    if(type==="stickers"||type==="emotes"){
      const stickers=control(".mail-stickers");
      for(const tab of root.querySelectorAll(".mail-picker-tabs button"))
        tab.setAttribute("aria-selected",String(tab.dataset.act===type));
      stickers.hidden=type!=="stickers";
      control(".mail-emotes").hidden=!stickers.hidden;
      if(stickers.hidden)return;
      return openStickers(stickers,async (image,collection)=>{
        // The panel persists when switching conversations. Resolve the recipient at the click.
        const dest=state.contact;
        if(!dest||auditId||!this.rendered)return;
        const file=await stage(image,collection);
        file.sticker=true;
        const reply=state.replies[dest];
        try {
          if(auditId||state.contact!==dest||!this.rendered)throw Error("Переписка изменилась. Выберите стикер ещё раз.");
          this.enqueue(dest,{body:"",file,reply:reply?.key??reply,quote:reply?.text});
        } catch(error){await discard(file);throw error;}
        delete state.replies[dest];save();refresh();
      },this.events.signal,()=>!auditId&&state.contact);
    }
    if(type==="addStickerSet"&&row?.attachment?.sticker){
      this.dismissMenus();
      return addReceivedSet(row,control(".mail-stickers"));
    }
    if(type==="cancelContext"){const ref=state.files[peer];delete state.files[peer];delete state.replies[peer];save();await discard(ref);refresh();return;}
    if(type==="clear"){
      const list=rows(peer).filter(r=>r.from===game.user.id);
      const pending=state.outbox.filter(m=>m.to===peer);
      const yes=await Dialog.confirm({title:"Удалить мои сообщения?",content:"<p>Все ваши сообщения и вложения в этой переписке исчезнут у всех участников. Сообщения собеседников сохранятся.</p>",defaultYes:false});
      if(!yes)return;
      const cancelled=new Set(pending.map(m=>m.nonce));
      state.outbox=state.outbox.filter(m=>!cancelled.has(m.nonce));save();
      if(pending.length){
        await sending;
        await Promise.all(pending.map(m=>discard(m.file)));
      }
      const keys=new Set(list.map(r=>r.key));
      // Only delete messages that existed when confirmation was requested.
      for (const journal of threads(game.user.id,peer)) {
        const ids=rows(peer,[journal]).filter(r=>r.from===game.user.id&&(keys.has(r.key)||cancelled.has(r.nonce))).map(r=>r.id);
        if(ids.length)await journal.deleteEmbeddedDocuments("JournalEntryPage",ids);
      }
      refresh();return;
    }
    if(!row?.page)return;
    if(type==="react"){
      const menu=control(".mail-action-menu"),box=menu.getBoundingClientRect();
      menu.innerHTML='<div class="mail-reactions">'+emojiButtons("data-reaction",undefined,state.recentEmoji)+'</div>';this.placeMenu(menu,box.left,box.top);
      menu.querySelector("button").focus();return;
    }
    const fragment=this.selectedText;
    this.dismissMenus();
    if(type==="copy"){
      const li=[...control("ol").children].find(el=>el.dataset.key===row.key);
      await game.clipboard.copyPlainText(fragment || li?.querySelector("p")?.textContent || row.body);return;
    }
    if(type==="reply" || type==="quote"){
      state.replies[peer]=type==="quote" && fragment ? {key:row.key,text:fragment} : row.key;save();control("textarea").focus();
    }
    if(type==="pin")await row.page.setFlag(MODULE,"letter.pinned",!row.pinned);
    if(type==="delete"&&ownLetter(row))await row.page.delete();
    if(type==="edit"&&ownLetter(row)&&!row.dice)this.editLetter(row);
    if(type==="select"){this.selectedKeys.add(row.key);this.selectionAnchor=row.key;}
    if(type==="forward")return this.forwardMany([row]);
    refresh();
  }
  editLetter(row){
    let id=row.persona?.actor||"";
    const actor=this.actors().find(a=>a.id===id);
    const content='<div class="mail-edit">'+speakerField(actor??(id?row.persona:null))+'<textarea rows="6" maxlength="8000">'+esc(row.body)+'</textarea></div>';
    const editorEvents=new AbortController();
    mailDialog({title:"Изменить сообщение",content,close:()=>editorEvents.abort(),render:root=>{
      bindEmojiDraft(root.querySelector("textarea"),editorEvents.signal);
      const trigger=root.querySelector("[data-choose-speaker]");
      trigger.onclick=()=>chooseSpeaker(this.actors(),id,choice=>{
        id=choice?.id??"";
        trigger.innerHTML=speakerLabel(choice);
        root.querySelector("textarea").focus();
      });
    },buttons:{
      ok:{label:"Сохранить",callback:async html=>{
        const el=html[0]??html,body=el.querySelector("textarea").value.trim();
        if(!ownLetter(row)||(!body&&!row.attachment))return ui.notifications.warn("Нельзя сохранить пустое или удалённое сообщение.");
        const actor=this.actors().find(a=>a.id===id);
        if(id&&!actor)return ui.notifications.warn("Персонаж недоступен.");
        const persona={name:actor?.name??game.user.name,img:actor?.img??game.user.avatar,actor:id||null};
        const key="flags."+MODULE+".letter.";
        await row.page.update({[key+"body"]:body,[key+"persona"]:persona,[key+"edited"]:Date.now()});
      }},cancel:{label:"Отмена"}
    }}).render(true);
  }
  async forwardMany(list){
    if(!list.length||auditId)return;
    const people=participants(),dest=await picker(people);
    if(!dest||auditId)return;
    const copies=[];
    try {
      // Read the original pages, but never move them or reuse their IDs or draft files.
      for(const [order,row] of list.entries()){
        const original=row.page?.parent?.pages.get(row.id);
        const letter=flag(original,"letter");
        if(!letter)throw Error("Исходное сообщение уже удалено. Обновите выделение.");
        const source={...letter,key:row.key}, f=source.attachment;
        const author=typeof source.forward==="string"?{name:source.forward}:source.forward||who(source);
        const forward={name:author.name,img:author.img,actor:author.actor,user:source.forward?author.user:source.from};
        const copy={body:source.body??"",dice:displayDice(source),forward,order};
        if(f){
          checkFileSize(f.size);
          const collection=f.sticker?await forwardedSet({...letter,page:original},true):undefined;
          copy.file=await stage(new File([await fetchBlob(source)],f.name,{type:f.type}),collection);
          if(f.voice)Object.assign(copy.file,{voice:true,duration:f.duration});
          if(f.sticker)copy.file.sticker=true;
        }
        copies.push(copy);
      }
      this.enqueue(dest,copies);
    } catch(error) {
      await Promise.all(copies.map(c=>discard(c.file)));
      throw error;
    }
    this.selectedKeys.clear();this.selectionAnchor=null;refresh();
  }
  async vanish(key) {
    const li=[...(this.root?.querySelectorAll?.("ol li[data-key]")??[])].find(el=>el.dataset.key===key);
    if(!li)return;
    this.observer?.unobserve(li);
    try {await scatterLetter(li);}
    finally {li.remove();if(this.rendered)refresh();}
  }
  paint(contacts,messages,counts) {
    const root=this.root;if(!root?.querySelector("ol"))return;
    const q=s=>root.querySelector(s), peer=state.contact;
    const audit=auditId && game.journal.get(auditId);
    root.classList.toggle("audit-mode",Boolean(audit));
    this.syncContacts();
    const search=q('[name="findContact"]').value.trim().toLocaleLowerCase();
    const users=(search?participants():contacts).filter(u=>u.name.toLocaleLowerCase().includes(search));
    q('[data-act="manageGroups"]').hidden=!game.user.isGM;
    const contactHTML=users.map(u=>'<button type="button" class="mail-contact '+(!audit&&peer===u.id?"selected":"")+'" title="ПКМ · управление диалогом" data-peer-id="'+esc(u.id)+'">'+avatar(u.avatar,u.color?.toString())+'<span>'+esc(u.name)+'</span>'+(counts.get(u.id)?'<b>'+counts.get(u.id)+'</b>':"")+'</button>').join("");
    if(q("[data-people]")._markup!==contactHTML){q("[data-people]").innerHTML=contactHTML;q("[data-people]")._markup=contactHTML;}
    const archive=q("[data-audit]");archive.hidden=!auditEnabled();
    if(!archive.hidden){
      const pairs=game.journal.filter(j=>{const pair=flag(j,"conversation");return pair?.length===2 && !pair.includes(game.user.id)&&belongs(j,...pair);});
      const names=j=>flag(j,"conversation").map(id=>game.users.get(id)?.name??"Игрок").join(" / ");
      archive.innerHTML='<b>Обзор ГМ</b>'+pairs.filter(j=>names(j).toLowerCase().includes(q('[name="findContact"]').value.toLowerCase())).map(j=>'<button type="button" class="mail-contact '+(j.id===auditId?"selected":"")+'" data-audit-id="'+esc(j.id)+'">'+esc(names(j))+'</button>').join("");
    }
    q("[data-peer]").textContent=audit ? flag(audit,"conversation").map(id=>game.users.get(id)?.name??"Игрок").join(" / ") : contacts.find(u=>u.id===peer)?.name ?? "Личные сообщения";
    q("[data-peer]").title=q("[data-peer]").textContent;
    const currentGroup=!audit&&group(peer), members=q('[data-act="members"]');
    members.hidden=!currentGroup;
    if(currentGroup)members.title="Настройки группы · Участники ("+currentMembers(currentGroup).length+")";
    const mute=q("[data-mute]");mute.title=state.muted[peer]?"Включить звук собеседника":"Заглушить собеседника";mute.firstElementChild.className=state.muted[peer]?"fas fa-bell-slash":"fas fa-bell";
    q('[name="volume"]').value=setting("mailVolume");q("output").value=setting("mailVolume")+"%";
    const silent=setting("mailSilent"), muteAll=q('[data-act="muteAll"]');
    muteAll.title=silent?"Включить уведомления со звуком":"Заглушить всех";
    muteAll.setAttribute("aria-label",muteAll.title);muteAll.setAttribute("aria-pressed",String(silent));
    mute.querySelector("span").textContent=mute.title;
    muteAll.querySelector("span").textContent=muteAll.title;
    q('[name="tone"]').value=setting("mailTone");
    q('[name="theme"]').value=setting("mailTheme");
    root.dataset.theme=setting("mailTheme");
    const rounded=setting("mailRoundedCorners");
    q('[name="roundedCorners"]').checked=rounded;
    root.closest("#pf1ru-messenger")?.classList.toggle("mail-rounded",rounded);
    q('[name="resizeSide"]').value=setting("mailResizeSide");
    this.element[0].dataset.resizeSide=setting("mailResizeSide");
    const selected=this.actors().find(a=>a.id===state.asActor);
    const trigger=q('[data-act="persona"]'), label=speakerLabel(selected);
    trigger.title="От лица · "+(selected?.name??game.user.name);
    if(trigger._markup!==label){trigger.innerHTML=label;trigger._markup=label;}
    const body=q("textarea"),draft=state.drafts[peer]||"";if(body.value!==draft){body.value=draft;this.paintDraft?.();}
    body.disabled=!peer || Boolean(audit);
    q('[type="submit"]').disabled=body.disabled || Boolean(this.recording);
    const voice=q('[data-act="voice"]'),recording=q(".mail-recording");
    voice.disabled=body.disabled || setting("mailMicrophone")==="off" || (!this.recording && !fileLimit());
    voice.title=this.recording?"Завершить запись":setting("mailMicrophone")==="off"?"Микрофон отключён":"Записать голосовое сообщение";
    voice.setAttribute("aria-label",voice.title);
    voice.classList.toggle("listening",Boolean(this.recording?.started));
    voice.firstElementChild.className=this.recording?"fas fa-stop":"fas fa-microphone";
    recording.hidden=!this.recording;
    recording.querySelector("span").textContent=this.recording?.started?"Идёт запись":"Ожидание микрофона…";
    const all=new Map(messages.map(m=>[m.key,m]));
    for(const key of this.selectedKeys)if(!all.has(key))this.selectedKeys.delete(key);
    const maxBytes=fileLimit()*1024*1024;
    const items=audit?messages:[...messages,...state.outbox.filter(m=>m.to===peer&&!messages.some(r=>r.nonce===m.nonce)).map(m=>({...m,key:m.nonce,from:game.user.id,pending:true,overLimit:m.file?.size>maxBytes,attachment:m.file}))];
    this.entries=new Map(items.map(m=>[m.key,m]));
    const ref=state.replies[peer],ctx=q(".mail-context"),reply=all.get(ref?.key ?? ref);
    ctx.hidden=!state.files[peer]&&!reply;
    ctx.querySelector("span").textContent=[reply && (ref?.text ? "Цитата · "+ref.text : "Ответ · "+summary(reply)),state.files[peer]?.name].filter(Boolean).join("  /  ");
    const query=q('[name="findMessage"]').value.trim().toLowerCase(),filter=this.filter || "";
    for (const btn of root.querySelectorAll("[data-filter]")) btn.setAttribute("aria-pressed",String(btn.dataset.filter===filter));
    q('[data-act="filters"]').classList.toggle("active",Boolean(filter));
    q('[data-act="filters"]').title="Фильтр · "+q('[data-filter][aria-pressed=true]').textContent;
    const list=items.filter(m=>(!query || [m.body,m.quote,m.attachment?.name].some(v=>v?.toLowerCase().includes(query))) &&
      (!filter || (filter==="pin"?m.pinned:m.attachment&&(filter==="allFiles"||category(m.attachment)===filter))));
    const history=q("ol"), changed=history.dataset.peer!==(auditId||peer);
    const atBottom=changed || history.scrollHeight-history.scrollTop-history.clientHeight<=1;
    if(changed){for(const li of history.children)li._mediaObserver?.disconnect();clearMedia();history.replaceChildren();this.observer?.disconnect();}
    history.dataset.peer=auditId||peer;
    const keep=new Set(list.map(m=>m.key));
    const grouped=new Set();
    for(let i=1;i<items.length;i++){
      const prev=items[i-1],next=items[i],gap=next.time-prev.time;
      if(keep.has(next.key) && prev.from===next.from && prev.persona?.actor===next.persona?.actor && gap>=0 && gap<60000) grouped.add(prev.key);
    }
    if(this.menuKey&&!keep.has(this.menuKey))this.dismissMenus();
    for(const li of [...history.children]) if (!keep.has(li.dataset.key)&&!li.classList.contains("vanishing")){this.observer?.unobserve(li);li._mediaObserver?.disconnect();li.remove();releaseMedia(li.dataset.key);}
    const displayed=new Map([...history.children].map(el=>[el.dataset.key,el]));
    for(const [index,m] of list.entries()){
      if(!m.words && this.localWords?.has(m.key))m.words=this.localWords.get(m.key);
      let li=displayed.get(m.key);
      if(!li){li=document.createElement("li");li.dataset.key=m.key;history.insertBefore(li,history.children[index]??null);this.observer?.observe(li);}
      li.tabIndex=0;
      li.className=(m.from===game.user.id?"own":"incoming")+(grouped.has(m.key)?" grouped":" group-end");
      li.classList.toggle("mail-selected",this.selectedKeys.has(m.key));
      const sig=JSON.stringify([m.body,m.dice&&displayDice(m).map(d=>d.redacted),m.persona,m.edited,m.reply&&all.get(m.reply)?.edited,m.pending,m.overLimit,m.read,m.pinned,m.reactions,m.quote,m.reply&&all.has(m.reply),Boolean(audit)]);
      if(li._sig!==sig){
        const open=[...li.querySelectorAll(".dice-total")].map(el=>el.getAttribute("aria-expanded")==="true");
        li._mediaObserver?.disconnect();
        li.innerHTML=bubble(m,all)+(m.page&&!audit?'<button type="button" class="mail-check-select" aria-label="Выбрать сообщение" title="Выбрать сообщение" aria-pressed="false"><i class="fas fa-check"></i></button>':"");
        li.querySelectorAll(".dice-total").forEach((el,i)=>{
          if(open[i]&&el.nextElementSibling){el.setAttribute("aria-expanded","true");el.nextElementSibling.classList.add("expanded");}
        });
        if(m.attachment)attachMedia(li,m);
        li._sig=sig;
      }
      if(m.words)showTranscript(li.querySelector(".mail-voice-text"),m.words);
      const transcriber=li.querySelector("[data-act=transcribe]");
      if(transcriber){transcriber.disabled=this.transcribing===m.key;transcriber.textContent=transcriber.disabled?"Расшифровка…":"Расшифровать";}
    }
    if(!list.length&&!history.children.length){const empty=document.createElement("li");empty.className="empty";empty.textContent=query||filter?"Совпадений нет":peer?"Переписка пока пуста":"В мире нет других пользователей";history.append(empty);}
    paintSelection(this);
    if(this.reopenView && this.reopenView.peer===history.dataset.peer)this.restoreReadingPosition(this.reopenView);
    else if(atBottom && !this.foldedView)history.scrollTop=history.scrollHeight;
    this.reopenView=null;
    this.syncBottomButton();
    requestAnimationFrame(()=>this.observeRead());
  }
}
Hooks.once("init", () => {
  registerFileLimits(()=>{refresh();deliver();});
  const personal = {scope:"client", config:true, onChange:refresh};
  game.settings.register(MODULE,"mailTheme",{...personal,name:"Оформление мессенджера",type:String,choices:{classic:"Стандартное",sao:"SAO"},default:"classic"});
  game.settings.register(MODULE,"mailRoundedCorners",{...personal,name:"Закруглённые углы чата",hint:"Скругляет углы чата, сообщений, окна броска, редактирования и выбора отправителя.",type:Boolean,default:true});
  game.settings.register(MODULE,"mailResizeSide",{...personal,name:"Ручка изменения размера мессенджера",type:String,choices:{left:"Слева",right:"Справа"},default:"left"});
  game.settings.register(MODULE,"mailMicrophone",{...personal,config:false,type:String,default:"default",name:"Микрофон мессенджера"});
  game.settings.register(MODULE,"mailIconSize",{...personal,name:"Размер конверта (пиксели)",type:Number,range:{min:32,max:96,step:2},default:52});
  game.settings.register(MODULE,"mailIconLock",{...personal,name:"Закрепить конверт на экране",hint:"Снимите галочку для перемещения конверта мышью.",type:Boolean,default:false});
  game.settings.register(MODULE,"mailTone",{...personal,name:"Сигнал личных сообщений",type:String,choices:tones,default:"soft"});
  game.settings.register(MODULE,"mailGMArchive",{name:"Обзор переписок мира",hint:"Открывает ведущему чтение диалогов в мессенджере.",scope:"world",config:false,restricted:true,type:Boolean,default:false,onChange:refresh});
  game.settings.register(MODULE, "mailSilent", { name: "Личные сообщения — заглушить всех", scope: "client", config: false,
    type: Boolean, default: false, onChange: refresh });
  game.settings.register(MODULE, "mailVolume", { name: "Личные сообщения — громкость уведомлений (%)", scope: "client", config: true,
    type: Number, range: { min: 0, max: 100, step: 5 }, default: 50, onChange: refresh });
});
function provision(user, requests) {
  if (game.users.activeGM?.id !== game.user.id) return;
  for (const peer of Object.keys(requests ?? {})) {
    if (!game.users.get(peer) || peer === user.id) continue;
    Promise.resolve(ensureThread(user.id, peer)).then(() => user.unsetFlag(MODULE, "openMail." + peer))
      .catch(error => console.warn(MODULE, error));
  }
}
function connect() {
  if (!state) return;
  requested.clear();
  if(game.users.activeGM?.id===game.user.id)for(const j of game.journal)if(groupInfo(j))reconcileGroup(j);
  if (game.users.activeGM?.id === game.user.id) for (const user of game.users){provision(user, flag(user, "openMail"));processGroup(user,flag(user,"mailGroupRequest"));}
  deliver(); refresh();
}
Hooks.once("ready", () => {
  game.settings.settings.get(MODULE + ".mailGMArchive").config = game.user.isGM;
  initState();
  registerMailRolls((peer,data)=>{app??=new Messenger();app.enqueue(peer,data);});
  launcher();
  connect();
  clearPreviewCache();
  game.socket?.on("shutdown", clearPreviewCache);
  game.socket?.on("disconnect", clearPreviewCache);
  window.addEventListener("pagehide",clearPreviewCache);
  window.addEventListener("resize",()=>{const btn=document.getElementById("pf1ru-mail-button");if(btn)positionLauncher(btn,state,setting("mailIconSize"));});
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
});
Hooks.on("userConnected", connect);
Hooks.on("updateUser", (user, change, options, sender) => {
  if(state&&user.id===game.user.id&&change.flags?.[MODULE]?.mailRemoved)refresh();
  if(state&&user.id===sender&&change.flags?.[MODULE]?.mailGroupRequest)processGroup(user,change.flags[MODULE].mailGroupRequest);
  if(state && user.id===game.user.id && "role" in change){refresh();deliver();}
  if (state && user.id === sender && change.flags?.[MODULE]?.openMail) provision(user, change.flags[MODULE].openMail);
});
Hooks.on("updateJournalEntry",j=>{
  if(state&&groupInfo(j)){reconcileGroup(j);refresh();}
});
Hooks.on("deleteUser",()=>{if(state)connect();});
Hooks.on("createJournalEntry", journal => {
  if (!state || !flag(journal,"conversation")) return;
  if (!flag(journal,"conversation").includes(game.user.id)) { if(auditEnabled()) refresh(); return; }
  if(flag(journal,"mailGroup")?.creator===game.user.id){
    if(app?.rendered)app.switchTo(groupId(journal));
    else {state.contact=groupId(journal);save();}
  }
  // A creation hook can arrive before our request flag write returns.
  Promise.resolve(sending).finally(deliver);
  refresh();
});
Hooks.on("createJournalEntryPage", (page, options, authorId) => {
  if (!state || !flag(page, "letter") || !page.parent) return;
  if (!flag(page.parent,"conversation")?.includes(game.user.id)) {if(auditEnabled()) refresh();return;}
  if(groupInfo(page.parent)&&!isMember(page.parent,game.user.id))return;
  const letter=flag(page,"letter"),sender=authorId??letter.from;
  const own=sender===game.user.id, freshRoll=letter.dice?.length&&!letter.forward;
  const recipient=!own&&(belongs(page.parent,game.user.id,sender)||isMember(page.parent,game.user.id));
  const volume=setting("mailVolume")/100;
  if((recipient||own&&freshRoll)&&!setting("mailSilent")&&!state.muted[sender]&&!state.muted[groupId(page.parent)]&&volume>0){
    // Each participant plays locally on confirmed delivery. A forwarded roll is a regular message.
    AudioHelper.play({src:freshRoll?CONFIG.sounds.dice:tonePath(setting("mailTone")),volume},false)?.catch(error => console.warn(MODULE, error));
  }
  refresh();
});
Hooks.on("renderHotbar", () => { if (state) refresh(); });
Hooks.on("renderJournalDirectory", (directory, html) => {
  for (const row of html[0].querySelectorAll("[data-document-id]")) {
    const journal=game.journal.get(row.dataset.documentId);
    if(flag(journal,"conversation")||flag(journal,"stickerVault"))row.remove();
  }
});


function tonePath(tone) {
  return ["soft","wood","drop","sao"].includes(tone) ? "modules/"+MODULE+"/assets/audio/mail-"+tone+".wav" : CONFIG.sounds.notification;
}
Hooks.on("updateSetting",s=>{if(state&&["pf1.obscureInlineRolls","hide-gm-rolls.sanitize-rolls"].includes(s.key))refresh();});
Hooks.on("updateJournalEntryPage",page=>{if(state&&flag(page,"letter"))refresh();});
const setCleanup=new Map();
Hooks.on("deleteJournalEntryPage",page=>{
  if(!state || !flag(page,"letter")) return;
  const letter=flag(page,"letter");
  localRolls.delete(letter.nonce);
  const id=letter.attachment?.setId;
  if(id&&letter.from===game.user.id){
    // Multi-delete fires once per page. Check references after the whole batch.
    const journal=page.parent;
    const key=journal.id+"."+id;
    clearTimeout(setCleanup.get(key));
    setCleanup.set(key,setTimeout(async()=>{
      setCleanup.delete(key);
      await sending;
      if(!state.outbox.some(m=>m.file?.sticker))removeUnusedSet(journal,id,letter.from).catch(e=>console.warn(MODULE,e));
    },250));
  }
  const key=page.parent.id+"."+page.id;
  Promise.resolve(app?.vanish(key)).catch(error=>console.warn(MODULE,error)).finally(()=>releaseMedia(key));
  refresh();
});
Hooks.on("deleteJournalEntry",journal=>{
  if(!state||!flag(journal,"conversation"))return;
  if(groupInfo(journal)){
    const peer=groupId(journal);
    for(const p of journal.pages)localRolls.delete(flag(p,"letter")?.nonce);
    const files=[state.files[peer],...state.outbox.filter(m=>m.to===peer).map(m=>m.file)];
    state.outbox=state.outbox.filter(m=>m.to!==peer);
    for(const map of [state.files,state.drafts,state.replies,state.read,state.muted])delete map[peer];
    if(state.windowView?.peer===peer)delete state.windowView;
    if(state.reopened===peer)state.reopened=null;
    Promise.all(files.filter(Boolean).map(discard)).catch(e=>console.warn(MODULE,e));
    save();
  }
  refresh();
});
