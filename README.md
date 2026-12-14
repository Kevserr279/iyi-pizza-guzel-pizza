# 🍕 İyi Pizza, Güzel Pizza — El • Mimik • Sesli AI

Kameranı, mikrofonunu ve yüz ifadelerini kullanan, tarayıcıda çalışan bir pizzacı oyunu.
**GitHub Pages'e yayınlanabilir**, sunucu gerektirmez. 10.000+ eşzamanlı kullanıcı statik CDN üzerinden sorunsuz dağıtılır.

## Ne var?

- 🎥 **Kamera + mimik**: MediaPipe ile gülümseme, kaş çatma, şaşkınlık, ağız açıklığı algılanır.
- ✋ **El jestleri**: işaret (imleç), pinch (tıklama), açık el, yumruk, 👍 başparmak, 👋 el sallama.
- 🎙️ **Gerçek karşılıklı sesli sohbet**: Web Speech (STT + TTS). Müşteri konuşurken mikrofon otomatik susar; sen söze başlayınca müşteriyi kesebilirsin.
- 🤖 **Dinamik AI müşteri**: Ayarlara kendi Gemini anahtarını girersen gerçek LLM çalışır. Anahtar yoksa yaratıcı bir yerel beyin devreye girer.
- 🧠 **İkna mekaniği**: “Sucuğumuz çok taze, sucuklu yapalım mı?” dersen müşteri (kişiliğine göre) siparişini değiştirebilir. Peynir/sos/pişme/dilim değişiklikleri de desteklenir.
- 🍕 Hamur aç → sos → peynir → malzeme → fırın → dilim → servis döngüsü; bahşiş, itibar, gün sonu yükseltmeleri.
- 📱 PC ve mobil uyumlu, dokunmatik + fare + kamera eli.

## GitHub Pages'e yayınlama

1. Bu projeyi bir GitHub deposuna gönder (`main` dalı).
2. Depo → **Settings → Pages → Build and deployment → Source: Deploy from a branch** seç.
3. Branch: **main**, klasör: **/(root)** → **Save**.
4. Birkaç dakika sonra siten `https://KULLANICI-ADIN.github.io/DEPO-ADIN/` adresinde hazır olur.

> ⚠️ Yalnızca commit ettiğin dosyalar yayınlanır. `.env` ve `node_modules` `.gitignore` içinde olduğu için yüklenmez; `.env` dosyanı asla commit etme.

## Gemini anahtarı (isteğe bağlı)

Gerçek, yaratıcı diyalog için:

1. [Google AI Studio](https://aistudio.google.com/app/apikey) üzerinden ücretsiz bir Gemini API anahtarı al.
2. Oyunu aç → **Ayarlar (⚙️) → Müşteri AI → Gemini API anahtarı** alanına yapıştır → Kaydet.
3. Anahtar yalnızca tarayıcının `localStorage`'ında saklanır ve doğrudan Google'a gönderilir; sunucumuza veya GitHub'a gitmez.

**Ölçek notu:** Her kullanıcı kendi anahtarını kullandığı için 10.000 eşzamanlı oyuncu birbirinin kotasını etkilemez. Ortak tek bir anahtar paylaşırsan Google'ın dakikalık/günlük limitleri devreye girer. İstersen **Ayarlar → Proxy adresi** alanına bir Cloudflare Worker adresi girerek anahtarı sunucuda saklayabilirsin.

## Yerel geliştirme

```bash
npm install
npm start
# http://localhost:8000
```

Kamera/mikrofon `localhost` veya HTTPS'te çalışır. Sesli tanıma için Chrome/Edge gerekir (Web Speech API).

## Kontroller

- **Fare/dokunma**: malzeme seç, pizzaya sür/yerleştir, dilimlemek için kaydır.
- **Boşluk**: birincil aksiyon (hamur aç / fırına ver / çıkar).
- **Z**: geri al, **R**: sıfırla, **C**: kamera, **V**: mikrofon, **M**: müşteri sesi.
- **Kamera eli**: işaret parmağı = imleç, başparmak+işaret pinch = tıkla, 👍 = onay, 👋 = siparişi tekrar et.

## Dosya yapısı

```
index.html          # Arayüz
css/style.css       # Tema
js/main.js          # Giriş noktası
js/game.js          # Oyun döngüsü, ekonomi, UI
js/pizza.js         # Canvas pizza tezgâhı
js/vision.js        # MediaPipe yüz + el
js/voice.js         # TTS / STT
js/ai.js            # Gemini (BYOK) + yerel beyin
js/config.js        # Veri katalogları
server.mjs          # (İsteğe bağlı) yerel sunucu
```

## Lisans

Eğitim/eğlence amaçlı kişisel proje.
