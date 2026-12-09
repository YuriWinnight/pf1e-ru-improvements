const MODULE = "pf1e-ru-improvements";
const fadingStops = new WeakMap();

// Foundry 11 schedules stop() after a fade. Its promise can finish after the
// same PlaylistSound has started again on a slower client.
function sync(wrapped, ...args) {
  const sound = this.sound;
  if (game.user.isGM || !sound || sound.failed) return wrapped(...args);
  const old = fadingStops.get(sound);
  if (!this.playing && !this.pausedTime && sound.playing && this.fadeDuration) {
    if (old) return old;
    const stop = sound.fade(0, { duration: this.fadeDuration }).then(() => {
      if (fadingStops.get(sound) !== stop) return;
      fadingStops.delete(sound);
      if (!this.playing && sound.playing) sound.stop();
    });
    fadingStops.set(sound, stop);
    return stop;
  }
  fadingStops.delete(sound);
  if (this.playing && sound.playing && (old || (this.repeat && !sound.loop))) {
    // Cancel automation on the gain even when its instantaneous value still
    // equals the configured volume. A scheduled fade could otherwise mute it.
    sound.volume = this.effectiveVolume;
  }
  return wrapped(...args);
}
function fadeOut(wrapped, sound) {
  if (!game.user.isGM && this.playing && this.repeat) return;
  return wrapped(sound);
}
function onEnd(wrapped, ...args) {
  const result = wrapped(...args);
  if (game.user.isGM || !this.playing || !this.sound || this.sound.failed) return result;
  const playlist = this.parent, sound = this.sound;
  const repeats = () => this.repeat || (playlist?.sounds.size === 1 &&
    [CONST.PLAYLIST_MODES.SEQUENTIAL, CONST.PLAYLIST_MODES.SHUFFLE].includes(playlist.mode));
  // The GM may already have advanced a single-track playlist while this
  // client's previous buffer was still playing. Native sync then did nothing.
  if (repeats()) queueMicrotask(() => {
    if (this.sound === sound && this.playing && !sound.playing && !sound.failed && repeats() &&
        playlist?.sounds.get(this.id) === this) Promise.resolve(this.sync()).catch(error => console.warn(MODULE, error));
  });
  return result;
}
Hooks.once("init", () => {
  if (Number(game.release.generation) !== 11) return;
  for (const [name, patch] of Object.entries({ sync, _fadeOut: fadeOut, _onEnd: onEnd })) {
    const proto = CONFIG.PlaylistSound.documentClass.prototype;
    const original = proto[name];
    if (typeof original !== "function") continue;
    if (game.modules.get("lib-wrapper")?.active && globalThis.libWrapper) {
      libWrapper.register(MODULE, "CONFIG.PlaylistSound.documentClass.prototype." + name, patch, "MIXED");
    } else proto[name] = function(...args) { return patch.call(this, original.bind(this), ...args); };
  }
});
