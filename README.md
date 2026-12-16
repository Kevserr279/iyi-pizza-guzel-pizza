# 🍕 İyi Pizza, Güzel Pizza — El • Mimik • İki Yönlü Ses

Kameranı, mikrofonunu ve yüz ifadelerini kullanan, tarayıcıda çalışan bir pizzacı oyunu.
**GitHub Pages'te tamamen statik** çalışır; sunucu, veritabanı veya build adımı gerekmez.
Milyonlarca eşzamanlı oyuncu için tasarım: statik CDN + her oyuncunun kendi Gemini anahtarı.

## Öne çıkanlar

- 🎥 **Kamera + mimik**: MediaPipe Face Landmarker ile gülümseme, kaş çatma, şaşkınlık, ağız açıklığı ve baskın duygu algılanır. Jestler yumuşatılmış imleçle oyuna bağlanır.
- ✋ **El jestleri**: işaret (imleç), pinch (tıkla/sürükle), açık el, yumruk, 👍 başparmak, 👋 el sallama.
- 🎙️ **Gerçek iki yönlü sohbet**: Web Speech API ile sürekli STT; Gemini TTS ile doğal ses, yoksa tarayıcı sesi. Müşteri konuşurken mikrofon susar; sen söze girince **barge-in** ile müşteri kesilir.
- 🤖 **Dinamik Gemini müşterisi**: Model listesi anahtardan otomatik keşfedilir (`ListModels`), uygun model seçilir ve hata durumunda yedeğe geçilir. Anahtar yoksa yaratıcı yerel beyin çalışır.
- 🧠 **Doğal tartışma**: müşteri gerçek bir sohbet gibi itiraz eder, soru sorar, şakalaşır; ısrar edersen bazen ikna olur bazen gerekçeyle direnir. Hazır öneri butonu yok.
- 🎯 **Günlük görevler**: her gün 3 farklı görev (servis, yıldız, ciro, ikna, pişme, dilim...); tamamlayınca para ve itibar kazanılır.
- 🍕 Hamur aç → sos → peynir → malzeme → fırın → dilim → servis; bahşiş, itibar, gün sonu yükseltmeleri.
- 📱 PC ve mobil uyumlu; mobilde 30 FPS, seyrek DOM/algılama güncellemesi ve kapalı ağır efektlerle akıcı kalır.

## GitHub Pages'e yayınlama

Depo **Settings → Pages → Build and deployment → Source: Deploy from a branch**
ve **Branch: main / (root)** olmalıdır. `main` dalına her push'ta site otomatik yayınlanır.

Yayın adresi: `https://KULLANICI-ADIN.github.io/DEPO-ADIN/`

Statik siteyi yerelde üretmek istersen:

```bash
npm run build      # _site/ klasörünü üretir
```

> `.env`, `node_modules` ve `_site` `.gitignore` içindedir. API anahtarını asla repoya koyma.

## Gemini anahtarı (isteğe bağlı, önerilir)

1. [Google AI Studio](https://aistudio.google.com/app/apikey) üzerinden ücretsiz bir anahtar al.
2. Oyunda **⚙️ Ayarlar → Müşteri AI** alanına yapıştır, model olarak **Otomatik** seç ve kaydet.
3. Anahtar yalnızca tarayıcının `localStorage`'ında tutulur ve doğrudan Google'a gider.

**Ölçek:** Her oyuncu kendi anahtarını kullandığı için kotalar birbirini etkilemez. Ortak anahtar kullanacaksan
**Ayarlar → Proxy adresi** ile bir Cloudflare Worker vb. proxy tanımla; anahtar sunucuda kalsın.

## Yerel geliştirme

```bash
npm install
npm start            # http://localhost:8000
npm run start:https  # HTTPS ile (self-signed sertifika)
npm run check        # tüm JS dosyalarında sözdizimi kontrolü
```

Kamera ve mikrofon `localhost` veya HTTPS gerektirir. STT için Chrome/Edge önerilir.

## Kontroller

- **Fare/dokunma**: malzeme seç, pizzaya sür/yerleştir, dilimlemek için kaydır.
- **Boşluk**: birincil aksiyon, **Z**: geri al, **R**: sıfırla.
- **C**: kamera, **V**: mikrofon, **M**: müşteri sesi.
- **Kamera eli**: işaret parmağı = imleç, pinch = tıkla, 👍 = onay, 👋 = siparişi tekrar et.

## Dosya yapısı

```
index.html                 # Arayüz
css/style.css              # Tema
js/main.js                 # Giriş noktası
js/game.js                 # Oyun döngüsü, ekonomi, UI
js/pizza.js                # Canvas pizza tezgâhı
js/vision.js               # MediaPipe yüz + el
js/voice.js                # STT, Gemini/browser TTS, barge-in
js/ai.js                   # Gemini (BYOK), model keşfi, yerel beyin
js/config.js               # Veri katalogları
scripts/build-site.mjs     # Statik GitHub Pages derlemesi
.github/workflows/pages.yml
server.mjs                 # (İsteğe bağlı) yerel sunucu/proxy
```

## Lisans

Eğitim/eğlence amaçlı kişisel proje.
