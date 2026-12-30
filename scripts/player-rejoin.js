// In v11 a User update containing "role" signs the target client out
// even when the value is unchanged. The stock ban/unban pair replaces the
// in-memory User twice, losing its active state before the socket closes.
const pending = new Map();

Hooks.on("userConnected", (user, connected) => {
  if (connected === false) pending.get(user.id)?.(true);
});

async function requestLogout(id) {
  const target = game.users.get(id);
  if (!game.user.isGM || !target?.active || target.isSelf || id === game.userId ||
      !target.role || pending.has(id)) return;
  if (!game.socket.connected) return ui.notifications.warn("Нет соединения с сервером Foundry.");

  const name = Handlebars.escapeExpression(target.name);
  let timer;
  const disconnected = new Promise(resolve => {
    pending.set(id, resolve);
    timer = setTimeout(() => resolve(false), 12000);
  });
  try {
    // Listen first: the disconnect event may arrive before the update ack.
    // No password edits, temporary bans, persistent commands or role restoration.
    const rejected = target.update({ role: target.role }, {
      diff: false, pf1ruRequestLogout: true
    }).then(result => result ? disconnected : false);
    if (await Promise.race([disconnected, rejected])) {
      ui.notifications.info("Соединение с игроком «" + name + "» закрыто. Можно войти снова.");
    } else {
      ui.notifications.warn("Foundry не подтвердила выход игрока «" + name +
        "». Если старая вкладка зависла, закройте её и дождитесь освобождения подключения.");
    }
  } catch (error) {
    console.warn("pf1e-ru-improvements | Player logout", error);
    ui.notifications.error("Не удалось отключить игрока «" + name + "».");
  } finally {
    clearTimeout(timer);
    pending.delete(id);
  }
}

Hooks.on("getUserContextOptions", (_html, options) => {
  if (game.system.id !== "pf1" || Number(game.release.generation) !== 11 || !game.user.isGM) return;
  const kick = options.find(option => option.name === game.i18n.localize("PLAYERS.Kick"));
  if (kick) kick.callback = li => requestLogout(li[0].dataset.userId);
});

