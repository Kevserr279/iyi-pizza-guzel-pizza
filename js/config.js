// Oyunun tüm veri katalogları: malzemeler, müşteri kişilikleri, komutlar, yükseltmeler.

export const GAME = {
  title: "İyi Pizza, Güzel Pizza",
  version: "2.1.0",
  saveKey: "iyi-pizza-guzel-pizza.save.v1",
  settingsKey: "iyi-pizza-guzel-pizza.settings.v1",
  customersPerDay: 5,
  startMoney: 60,
  startReputation: 55,
  patienceSeconds: 95,
  bakeRate: 0.135, // saniyede artan pişme miktarı
  bakeMax: 1.35,
  smellPerPizzaToping: 7,
  basePrice: 34,
  maxToppingsPerType: 14,
};

export const BAKE = {
  light: { id: "light", label: "Hafif", target: 0.55, min: 0.34, max: 0.72, color: "#f6d78a" },
  normal: { id: "normal", label: "Normal", target: 0.82, min: 0.62, max: 0.98, color: "#e6a94e" },
  well: { id: "well", label: "İyi Pişmiş", target: 1.06, min: 0.88, max: 1.2, color: "#c97b33" },
};

export const TOPPINGS = [
  { id: "sauce", name: "Domates Sosu", icon: "🥫", kind: "sauce" },
  { id: "cheese", name: "Mozzarella", icon: "🧀", kind: "cheese" },
  { id: "pepperoni", name: "Pepperoni", icon: "🍕", kind: "topping" },
  { id: "mushroom", name: "Mantar", icon: "🍄", kind: "topping" },
  { id: "olive", name: "Siyah Zeytin", icon: "🫒", kind: "topping" },
  { id: "onion", name: "Soğan", icon: "🧅", kind: "topping" },
  { id: "pepper", name: "Yeşil Biber", icon: "🫑", kind: "topping" },
  { id: "basil", name: "Fesleğen", icon: "🌿", kind: "topping" },
  { id: "pineapple", name: "Ananas", icon: "🍍", kind: "topping" },
  { id: "sausage", name: "Sosis", icon: "🌭", kind: "topping" },
  { id: "sucuk", name: "Sucuk", icon: "🥓", kind: "topping" },
  { id: "tomato", name: "Domates", icon: "🍅", kind: "topping" },
  { id: "jalapeno", name: "Jalapeño", icon: "🌶️", kind: "topping" },
];

export const TOPPING_MAP = Object.fromEntries(TOPPINGS.map((t) => [t.id, t]));
export const FOOD_TOPPINGS = TOPPINGS.filter((t) => t.kind === "topping");

// AI ve sesli önerilerde kullanılan sıfatlar.
export const TOPPING_ADJ = {
  sauce: "soslu",
  cheese: "peynirli",
  pepperoni: "pepperonili",
  mushroom: "mantarlı",
  olive: "zeytinli",
  onion: "soğanlı",
  pepper: "biberli",
  basil: "fesleğenli",
  pineapple: "ananaslı",
  sausage: "sosisli",
  sucuk: "sucuklu",
  tomato: "domatesli",
  jalapeno: "jalapeñolu",
};

// Gemini doğal ses (TTS) sesleri. "auto" seçilirse müşteri kişiliğine göre atanır.
export const GEMINI_VOICES = [
  { id: "Kore", label: "Kore — sıcak, olgun" },
  { id: "Aoede", label: "Aoede — yumuşak, neşeli" },
  { id: "Leda", label: "Leda — genç, canlı" },
  { id: "Zephyr", label: "Zephyr — parlak, enerjik" },
  { id: "Puck", label: "Puck — oyuncu, hareketli" },
  { id: "Fenrir", label: "Fenrir — güçlü, aceleci" },
  { id: "Charon", label: "Charon — derin, sakin" },
  { id: "Orus", label: "Orus — kendinden emin" },
  { id: "Pulcherrima", label: "Pulcherrima — ifadeli, dramatik" },
];

export const PERSONALITY_GEMINI_VOICE = {
  polite: "Aoede",
  hangry: "Fenrir",
  foodie: "Charon",
  chill: "Kore",
  kid: "Leda",
};

export const TTS_ENGINES = [
  { id: "auto", label: "Otomatik (Gemini varsa doğal ses)" },
  { id: "gemini", label: "Gemini doğal ses" },
  { id: "browser", label: "Tarayıcı sesi" },
];

export const CUSTOMER_AVATARS = [
  "🧑‍🦰", "👩", "🧔", "👩‍🦱", "👨‍🦳", "🧕", "👱‍♀️", "👨‍🦰",
  "👩‍🦳", "🧑‍🎤", "👨‍🍳", "👩‍🎓", "🕵️", "🧑‍🚀", "👨‍🌾", "👩‍🎨",
  "🧑‍💻", "👵", "👴", "👨‍🎓", "👩‍🚒", "🧑‍🔧",
];

export const CUSTOMER_NAMES = [
  "Ayşe", "Mehmet", "Zeynep", "Can", "Elif", "Burak", "Deniz", "Selin",
  "Kaan", "Merve", "Emre", "Aslı", "Ozan", "Ece", "Tolga", "Nazlı",
  "Selinay", "Kerem", "Derya", "Efe", "Melis", "Onur", "İpek", "Hakan",
];

export const PERSONALITIES = [
  {
    id: "polite",
    label: "Kibar",
    patience: 1.15,
    tip: 1.05,
  },
  {
    id: "hangry",
    label: "Sinirli Aç",
    patience: 0.82,
    tip: 1.0,
  },
  {
    id: "foodie",
    label: "Gurme",
    patience: 1.0,
    tip: 1.25,
  },
  {
    id: "chill",
    label: "Rahat",
    patience: 1.35,
    tip: 0.95,
  },
  {
    id: "kid",
    label: "Çocuk",
    patience: 1.25,
    tip: 1.1,
  },
];

export const UPGRADES = [
  {
    id: "oven",
    name: "Taş Fırın",
    icon: "🔥",
    desc: "Pişme toleransını genişletir, yanmayı geciktirir.",
    maxLevel: 3,
    cost: (lv) => 120 + lv * 110,
  },
  {
    id: "charm",
    name: "Güler Yüz",
    icon: "😊",
    desc: "Kameradaki gülümsemen daha fazla bahşiş getirir.",
    maxLevel: 3,
    cost: (lv) => 100 + lv * 90,
  },
  {
    id: "patience",
    name: "Rahat Koltuklar",
    icon: "🛋️",
    desc: "Müşteriler daha uzun süre bekler.",
    maxLevel: 3,
    cost: (lv) => 110 + lv * 100,
  },
  {
    id: "marketing",
    name: "Vitrin Işıkları",
    icon: "💡",
    desc: "Temel pizza fiyatını ve bahşişleri artırır.",
    maxLevel: 3,
    cost: (lv) => 130 + lv * 120,
  },
  {
    id: "prep",
    name: "Yardımcı Şef",
    icon: "🧑‍🍳",
    desc: "Seviye 1: sos otomatik. Seviye 2: peynir de otomatik.",
    maxLevel: 2,
    cost: (lv) => 200 + lv * 150,
  },
];

// Her gün 3 tanesi seçilen, günden güne değişen görev havuzu.
// Target = base + (gün - 1) * step, cap ile sınırlanır; ödüller güne göre büyür.
export const MISSION_TEMPLATES = [
  {
    id: "serve",
    icon: "🧾",
    title: "Yoğun Vardiya",
    desc: "{target} müşteriye servis yap.",
    type: "serve",
    base: 3,
    step: 0.5,
    cap: 6,
    money: 50,
    rep: 2,
  },
  {
    id: "stars",
    icon: "⭐",
    title: "Yıldız Avcısı",
    desc: "Toplam {target} yıldız kazan.",
    type: "stars",
    base: 10,
    step: 2,
    cap: 24,
    money: 60,
    rep: 2,
  },
  {
    id: "five",
    icon: "🌟",
    title: "Beş Yıldız",
    desc: "{target} pizzayı 5 yıldızla servis et.",
    type: "fiveStar",
    base: 1,
    step: 0.4,
    cap: 3,
    money: 80,
    rep: 3,
  },
  {
    id: "payout",
    icon: "💰",
    title: "Bereketli Gün",
    desc: "Toplam {target} TL kazan.",
    type: "payout",
    base: 150,
    step: 45,
    cap: 600,
    money: 50,
    rep: 1,
  },
  {
    id: "smile",
    icon: "😊",
    title: "Gülümseme Ustası",
    desc: "Gülümseme bonusu alarak {target} pizza servis et.",
    type: "smileServe",
    base: 1,
    step: 0.4,
    cap: 3,
    money: 55,
    rep: 2,
  },
  {
    id: "bake",
    icon: "🔥",
    title: "Tam Kıvam",
    desc: "{target} pizzayı tam kıvamında pişir.",
    type: "bakeOk",
    base: 2,
    step: 0.5,
    cap: 5,
    money: 60,
    rep: 2,
  },
  {
    id: "noextra",
    icon: "🎯",
    title: "Nokta Atışı",
    desc: "Fazla malzeme koymadan {target} pizza servis et.",
    type: "noExtra",
    base: 2,
    step: 0.5,
    cap: 5,
    money: 55,
    rep: 2,
  },
  {
    id: "cuts",
    icon: "✂️",
    title: "Usta Kesici",
    desc: "{target} pizzayı doğru dilim sayısıyla servis et.",
    type: "cutsOk",
    base: 2,
    step: 0.5,
    cap: 5,
    money: 50,
    rep: 1,
  },
  {
    id: "persuade",
    icon: "🗣️",
    title: "İkna Kabiliyeti",
    desc: "{target} müşteriyi siparişini değiştirmeye ikna et.",
    type: "persuade",
    base: 1,
    step: 0.4,
    cap: 3,
    money: 80,
    rep: 3,
  },
  {
    id: "fast",
    icon: "⏱️",
    title: "Hızlı Servis",
    desc: "Sabrı %60'ın üzerindeyken {target} pizza servis et.",
    type: "fast",
    base: 2,
    step: 0.5,
    cap: 5,
    money: 55,
    rep: 2,
  },
  {
    id: "noburn",
    icon: "🚫",
    title: "Yanık Yok",
    desc: "Yanık pizza vermeden {target} servis yap.",
    type: "noBurn",
    base: 2,
    step: 0.5,
    cap: 5,
    money: 50,
    rep: 1,
  },
  {
    id: "topping",
    icon: "🍕",
    title: "{topping} Günü",
    desc: "{target} pizzada {topping} kullan.",
    type: "topping",
    base: 2,
    step: 0.5,
    cap: 5,
    money: 60,
    rep: 2,
    topping: true,
  },
];

export const STT_COMMANDS = [
  { re: /sos(u|a)?\s*(ekle|sür)?|domates\s*sos/i, cmd: "tool:sauce" },
  { re: /peynir(i)?\s*(ekle|serp)?|mozzarella/i, cmd: "tool:cheese" },
  { re: /pepperoni/i, cmd: "tool:pepperoni" },
  { re: /mantar/i, cmd: "tool:mushroom" },
  { re: /zeytin/i, cmd: "tool:olive" },
  { re: /soğan|sogan/i, cmd: "tool:onion" },
  { re: /biber/i, cmd: "tool:pepper" },
  { re: /fesleğen|feslegen/i, cmd: "tool:basil" },
  { re: /ananas/i, cmd: "tool:pineapple" },
  { re: /sosis/i, cmd: "tool:sausage" },
  { re: /sucuk/i, cmd: "tool:sucuk" },
  { re: /domates/i, cmd: "tool:tomato" },
  { re: /jalapeno|jalapeño|acı biber/i, cmd: "tool:jalapeno" },
  { re: /fırına|firin|pişir|pisir/i, cmd: "bake" },
  { re: /çıkar|cikar|fırından/i, cmd: "takeout" },
  { re: /kes|dilimle|dilim/i, cmd: "cut" },
  { re: /servis|ver|gönder|gonder|teslim/i, cmd: "serve" },
  { re: /temizle|sıfırla|sifirla/i, cmd: "reset" },
  { re: /geri\s*al|undo|iptal/i, cmd: "undo" },
  { re: /sus|sessiz|kapat/i, cmd: "mute" },
  { re: /tekrar|anlamadım|anlamadim/i, cmd: "repeat" },
];

export const MOOD_INFO = {
  happy: { label: "Mutlu", emoji: "😊", color: "#6ee7a8" },
  neutral: { label: "Sakin", emoji: "🙂", color: "#f5d36b" },
  impatient: { label: "Sabırsız", emoji: "😤", color: "#f5985b" },
  angry: { label: "Sinirli", emoji: "😠", color: "#f06a6a" },
};
