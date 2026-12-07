// Oyunun tüm veri katalogları: malzemeler, müşteriler, diyaloglar, yükseltmeler.

export const GAME = {
  title: "İyi Pizza, Güzel Pizza",
  version: "1.0.0",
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
  { id: "tomato", name: "Domates", icon: "🍅", kind: "topping" },
  { id: "jalapeno", name: "Jalapeño", icon: "🌶️", kind: "topping" },
];

export const TOPPING_MAP = Object.fromEntries(TOPPINGS.map((t) => [t.id, t]));
export const FOOD_TOPPINGS = TOPPINGS.filter((t) => t.kind === "topping");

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
    moodLines: {
      happy: ["Harika görünüyor!", "Çok naziksiniz.", "Böyle devam edin!"],
      neutral: ["Acelem yok, beklerim.", "Güzel bir gün.", "Kokusu buraya kadar geldi."],
      impatient: ["Biraz acele edebilir misiniz?", "Karnım çok acıktı...", "Ne zaman hazır olur?"],
      angry: ["Gerçekten çok bekledim.", "Bu kadar uzun sürmezdi sanırım.", "Lütfen artık."],
    },
  },
  {
    id: "hangry",
    label: "Sinirli Aç",
    patience: 0.82,
    tip: 1.0,
    moodLines: {
      happy: ["Eh, fena olmamış.", "Beklediğime değdi.", "Bugün size güvenmiştim."],
      neutral: ["Hızlı olun, açlıktan ölüyorum.", "Siparişim ne zaman?", "Sabrım taşıyor."],
      impatient: ["HÂLÂ hazır değil mi?!", "Midem kazınıyor!", "Beni oyalamayın!"],
      angry: ["Bu bir felaket!", "Bir daha asla!", "Hesabı istiyorum!"],
    },
  },
  {
    id: "foodie",
    label: "Gurme",
    patience: 1.0,
    tip: 1.25,
    moodLines: {
      happy: ["Tam kıvamında!", "Şefin dokunuşunu hissettim.", "Malzemeler çok taze."],
      neutral: ["Umarım fırın sıcaklığı doğrudur.", "Kenarlar iyi görünüyor.", "Merakla bekliyorum."],
      impatient: ["Pizza biraz bekledi galiba.", "Sos biraz daha olabilirdi.", "Fırın kokusu geldi ama..."],
      angry: ["Böyle bir pizza servis edilemez.", "Yazık, malzemeler harcanmış.", "Ben buna pizza demem."],
    },
  },
  {
    id: "chill",
    label: "Rahat",
    patience: 1.35,
    tip: 0.95,
    moodLines: {
      happy: ["Süper, teşekkürler!", "Rahat rahat yiyeyim.", "Harika iş."],
      neutral: ["Acele etmeyin, keyif işi.", "Ben birazdan yerim.", "Güzel müzik vardı içeride."],
      impatient: ["Ufak bir hatırlatma yapayım dedim.", "Karnım homurdanıyor.", "Bir kahve daha alayım mı?"],
      angry: ["Ah, bu kadar da olmaz.", "Neyse, kısmet değilmiş.", "Yine de teşekkürler."],
    },
  },
  {
    id: "kid",
    label: "Çocuk",
    patience: 1.25,
    tip: 1.1,
    moodLines: {
      happy: ["Pizzam çok güzel!", "En sevdiğim sensin!", "Rick and Morty izlerken yerim!"],
      neutral: ["Pizzam ne zaman gelecek?", "Peynir çok severim.", "Annem burada mı?"],
      impatient: ["Acıktım artık!", "Pizzam nerede kaldı?", "Sıkıldım!"],
      angry: ["Pizzamı istiyorum!", "Beklemek istemiyorum!", "Ağlayacağım!"],
    },
  },
];

export const ORDER_LINES = {
  intro: [
    "Merhaba! Ben {name}.",
    "Selam, ben {name}.",
    "İyi akşamlar, {name} benim.",
    "{name} benim, sipariş vermeye geldim.",
  ],
  sauce: [
    "Domates soslu bir pizza istiyorum.",
    "Bol soslu olsun lütfen.",
  ],
  sauceOff: ["Sossuz olsun lütfen."],
  cheese: ["Üzerine mozzarella.", "Bol peynirli olsun.", "Peynirsiz olmaz."],
  cheeseOff: ["Peynir istemiyorum."],
  toppingJoin: " ve ",
  toppingEnd: " istiyorum.",
  bake: {
    light: "Hafif pişmiş olsun.",
    normal: "Normal pişsin.",
    well: "İyi pişmiş, kenarları çıtır çıtır olsun.",
  },
  slices: ["{n} dilim olsun.", "{n} dilim lütfen.", "Tam {n} dilim kesin."],
};

export const REACTIONS = {
  5: [
    "Mükemmel bir pizza! Ağzımda eridi.",
    "Bu şimdiye kadar yediğim en iyi pizza!",
    "Tam istediğim gibi olmuş, ellerine sağlık!",
    "Kusursuz! Bu dükkânı herkese söyleyeceğim.",
  ],
  4: [
    "Çok güzel olmuş, teşekkürler!",
    "Neredeyse mükemmel. Çok lezzetli!",
    "Harika bir pizza, birazcık daha olabilirdi ama bayıldım.",
    "Bunu tekrar sipariş edeceğim!",
  ],
  3: [
    "Fena değil, idare eder.",
    "Eh, açlığımı giderdi.",
    "Biraz farklı olmuş ama yenir.",
    "İdare eder, ama beklentim daha yüksekti.",
  ],
  2: [
    "Hmm, pek beklediğim gibi değil.",
    "Bazı şeyler eksik gibi...",
    "Biraz hayal kırıklığı oldu.",
    "Yine de teşekkürler... sanırım.",
  ],
  1: [
    "Bu... bu pizza değil ki!",
    "Çok kötü, özür dilerim ama yiyemem.",
    "Siparişi tamamen yanlış anlamışsınız.",
    "Bir daha buradan sipariş vermem.",
  ],
};

export const WARNINGS = {
  patience: [
    "Bir hatırlatayım, siparişim hâlâ burada değil.",
    "Sabrım azalıyor, ne kadar kaldı acaba?",
    "Beklemekten sıkıldım biraz.",
  ],
  smile: [
    "Gülümsemeniz çok tatlı, iştahım açıldı!",
    "Bu gülüşle pizzanız daha da lezzetli olacak.",
    "Gülümsediğinizi görünce içim rahatladı.",
  ],
  frown: [
    "Yüzünüz neden asık? Bir sorun mu var?",
    "Kaşlarınızı çattınız, beni biraz korkuttunuz.",
    "Endişelendim, pizza yanıyor mu?",
  ],
};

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
