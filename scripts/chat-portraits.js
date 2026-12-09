const MODULE = "pf1e-ru-improvements";
function refresh() {
  for (const root of document.querySelectorAll(".chat-message[data-message-id]")) {
    const message = game.messages.get(root.dataset.messageId);
    if (message) renderPortrait(message, root);
  }
}
Hooks.once("init", () => {
  for (const [key, name] of [["characterPortraits", "Чат — портреты персонажей"], ["playerPortraits", "Чат — портреты игроков"]]) {
    game.settings.register(MODULE, key, { name, config: true, scope: "client", type: Boolean, default: true, onChange: refresh });
  }
  game.settings.register(MODULE, "portraitShape", { name: "Чат — форма портретов", config: true, scope: "client",
    type: String, choices: { round: "Круглая", square: "Квадратная" }, default: "round", onChange: refresh });
});
function renderPortrait(message, root) {
  const sender = root.querySelector(".message-sender");
  if (!sender) return;
  sender.querySelector(".pf1ru-chat-portrait")?.remove();
  if (!message.visible) return;
  const types = CONST.CHAT_MESSAGE_TYPES;
  // Foundry shows only the user alias on a redacted roll. Match that identity.
  const actor = message.isContentVisible && message.type !== types.OOC &&
    (message.speaker?.actor || message.speaker?.token || [types.IC, types.EMOTE].includes(message.type)) &&
    ChatMessage.getSpeakerActor(message.speaker);
  const inCharacter = Boolean(actor);
  if (!game.settings.get(MODULE, inCharacter ? "characterPortraits" : "playerPortraits")) return;
  const src = inCharacter ? actor?.img : message.user?.avatar;
  if (!src) return;
  const img = document.createElement("img");
  img.className = "pf1ru-chat-portrait";
  img.dataset.shape = game.settings.get(MODULE, "portraitShape");
  img.alt = "";
  img.src = src;
  img.style.borderColor = message.user?.color?.toString() || "currentColor";
  sender.prepend(img);
}
Hooks.on("renderChatMessage", (message, html) => renderPortrait(message, html[0] ?? html));
