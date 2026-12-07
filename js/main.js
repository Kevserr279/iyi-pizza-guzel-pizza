// Giriş noktası: DOM hazır olunca oyunu kur.
import { AudioEngine } from "./audio.js";
import { Game } from "./game.js";

function boot() {
  const sfx = new AudioEngine();
  const game = new Game({ sfx });
  // Hata ayıklama / konsol erişimi için.
  window.__pizzaGame = game;

  // İlk kullanıcı etkileşiminde ses motorunu uyandır.
  const wake = () => {
    sfx.init();
    window.removeEventListener("pointerdown", wake);
    window.removeEventListener("keydown", wake);
  };
  window.addEventListener("pointerdown", wake, { once: false });
  window.addEventListener("keydown", wake, { once: false });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
