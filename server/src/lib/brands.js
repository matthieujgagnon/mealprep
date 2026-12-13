// The grocery brands the app knows, written by us (never guessed by AI):
// store brands first, then national brands seen in Quebec flyers. A
// product is a brand + a kind + a size (see lib/products.js), so "Activia
// yogurt, 650 g" at Maxi and at IGA are the same product, and a store brand
// can be offered as a swap for the same kind.
//
//   id         - stable, stored with each product; never rename one
//   name       - how it's shown
//   names      - every way flyers write it, lowercase, no accents; a
//                product line ("pc black label", "blue menu") is the brand
//   storeBrand - the stores whose own brand it is, or absent for a national brand
//   maker      - also the company behind other brands ("Danone Activia"):
//                beside another brand, the other brand is the one that counts
//
// Started Dec 12 2026 from the words that both halves of bilingual flyer
// names share and that aren't food (the brand is the part a flyer doesn't
// translate), checked by hand.

const LOBLAW = ["Maxi", "Provigo", "Loblaws"];
const METRO = ["Metro", "Super C"];
const SOBEYS = ["IGA", "Sobeys"];

export const BRANDS = [
  // ---- Store brands ---------------------------------------------------------
  { id: "pc", name: "PC", names: ["pc", "president's choice", "presidents choice", "le choix du president", "choix du president", "pc black label", "black label", "blue menu", "menu bleu", "pc organics", "pc biologique", "pc bio", "pc naturel", "pc nature"], storeBrand: LOBLAW },
  { id: "no-name", name: "No Name", names: ["no name", "sans nom"], storeBrand: LOBLAW },
  { id: "irresistible", name: "Irrésistible", names: ["irresistible", "irresistibles", "irresistible artisan", "irresistible bio", "irresistibles bio"], storeBrand: METRO },
  { id: "selection", name: "Sélection", names: ["selection"], storeBrand: METRO },
  { id: "life-smart", name: "Mieux-être", names: ["mieux-etre", "mieux etre", "life smart"], storeBrand: METRO },
  { id: "naturalia", name: "Naturalia", names: ["naturalia"], storeBrand: METRO },
  { id: "metrogo", name: "MetroGo", names: ["metrogo", "metro go"], storeBrand: METRO },
  { id: "compliments", name: "Compliments", names: ["compliments", "sensations by compliments", "sensations par compliments"], storeBrand: SOBEYS },
  { id: "panache", name: "Panache", names: ["panache"], storeBrand: SOBEYS },
  { id: "adonis", name: "Adonis", names: ["adonis"], storeBrand: ["Adonis"] },

  // ---- Dairy ----------------------------------------------------------------
  { id: "activia", name: "Activia", names: ["activia"] },
  { id: "danone", name: "Danone", names: ["danone", "danactive"], maker: true },
  { id: "oikos", name: "Oikos", names: ["oikos"] },
  { id: "iogo", name: "Iögo", names: ["iogo", "iogo nano"] },
  { id: "yoplait", name: "Yoplait", names: ["yoplait", "yop"] },
  { id: "liberte", name: "Liberté", names: ["liberte"] },
  { id: "siggis", name: "Siggi's", names: ["siggi's", "siggis"] },
  { id: "olympic", name: "Olympic", names: ["olympic"] },
  { id: "astro", name: "Astro", names: ["astro"] },
  { id: "natrel", name: "Natrel", names: ["natrel"] },
  { id: "quebon", name: "Québon", names: ["quebon"] },
  { id: "lactantia", name: "Lactantia", names: ["lactantia"] },
  { id: "sealtest", name: "Sealtest", names: ["sealtest"] },
  { id: "beatrice", name: "Béatrice", names: ["beatrice"] },
  { id: "silk", name: "Silk", names: ["silk"] },
  { id: "earths-own", name: "Earth's Own", names: ["earth's own", "earths own"] },
  { id: "becel", name: "Becel", names: ["becel"] },
  { id: "saputo", name: "Saputo", names: ["saputo", "mozzarellissima"] },
  { id: "black-diamond", name: "Black Diamond", names: ["black diamond"] },
  { id: "cracker-barrel", name: "Cracker Barrel", names: ["cracker barrel"] },
  { id: "balderson", name: "Balderson", names: ["balderson"] },
  { id: "kraft", name: "Kraft", names: ["kraft", "kraft dinner", "cheez whiz", "velveeta"] },
  { id: "philadelphia", name: "Philadelphia", names: ["philadelphia"] },
  { id: "president", name: "Président", names: ["president"] },
  { id: "boursin", name: "Boursin", names: ["boursin"] },
  { id: "oka", name: "Oka", names: ["oka"] },
  { id: "perron", name: "Perron", names: ["perron"] },
  { id: "bergeron", name: "Bergeron", names: ["bergeron"] },
  { id: "l-ancetre", name: "L'Ancêtre", names: ["l'ancetre", "ancetre"] },
  { id: "castello", name: "Castello", names: ["castello"] },
  { id: "monsieur-gustav", name: "Monsieur Gustav", names: ["monsieur gustav"] },
  { id: "cathedral-city", name: "Cathedral City", names: ["cathedral city"] },
  { id: "tre-stelle", name: "Tre Stelle", names: ["tre stelle"] },
  { id: "galbani", name: "Galbani", names: ["galbani"] },
  { id: "allegro", name: "Allegro", names: ["allegro"] },
  { id: "riviera", name: "Riviera", names: ["riviera"] },

  // ---- Meat, deli, fish -----------------------------------------------------
  { id: "maple-leaf", name: "Maple Leaf", names: ["maple leaf", "maple leaf prime"] },
  { id: "schneiders", name: "Schneiders", names: ["schneiders", "schneider's"] },
  { id: "olymel", name: "Olymel", names: ["olymel"] },
  { id: "lafleur", name: "Lafleur", names: ["lafleur"] },
  { id: "la-fernandiere", name: "La Fernandière", names: ["la fernandiere", "fernandiere"] },
  { id: "dalisa", name: "Dalisa", names: ["dalisa"] },
  { id: "hygrade", name: "Hygrade", names: ["hygrade"] },
  { id: "fontaine-sante", name: "Fontaine Santé", names: ["fontaine sante"] },
  { id: "exceldor", name: "Exceldor", names: ["exceldor"] },
  { id: "flamingo", name: "Flamingo", names: ["flamingo"] },
  { id: "butterball", name: "Butterball", names: ["butterball"] },
  { id: "prince", name: "Prince", names: ["prince"] },
  { id: "st-hubert", name: "St-Hubert", names: ["st-hubert", "st hubert"] },
  { id: "janes", name: "Janes", names: ["janes", "jane's"] },
  { id: "mere-michel", name: "Mère Michel", names: ["mere michel"] },
  { id: "gosselin", name: "Gosselin", names: ["gosselin", "fumoirs gosselin", "gosselin smokehouse"] },
  { id: "le-petit-charcutier", name: "Le Petit Charcutier", names: ["le petit charcutier", "petit charcutier"] },
  { id: "nagano", name: "Nagano", names: ["nagano"] },
  { id: "pogo", name: "Pogo", names: ["pogo"] },
  { id: "high-liner", name: "High Liner", names: ["high liner"] },
  { id: "clover-leaf", name: "Clover Leaf", names: ["clover leaf"] },
  { id: "rio-mare", name: "Rio Mare", names: ["rio mare"] },
  { id: "seaquest", name: "SeaQuest", names: ["seaquest", "sea quest"] },
  { id: "gaspesien", name: "Le Gaspésien", names: ["gaspesien", "le gaspesien"] },
  { id: "aqua-star", name: "Aqua Star", names: ["aqua star"] },
  { id: "fantino-mondello", name: "Fantino & Mondello", names: ["fantino & mondello", "fantino mondello", "fantino", "mondello"] },
  { id: "mastro", name: "Mastro", names: ["mastro"] },
  { id: "piller", name: "Piller's", names: ["piller's", "pillers"] },

  // ---- Bakery ---------------------------------------------------------------
  { id: "premiere-moisson", name: "Première Moisson", names: ["premiere moisson"] },
  { id: "pom", name: "POM", names: ["pom"] },
  { id: "bon-matin", name: "Bon Matin", names: ["bon matin"] },
  { id: "dempsters", name: "Dempster's", names: ["dempster's", "dempsters"] },
  { id: "villaggio", name: "Villaggio", names: ["villaggio"] },
  { id: "pain-dore", name: "Pain Doré", names: ["pain dore"] },
  { id: "gadoua", name: "Gadoua", names: ["gadoua"] },
  { id: "stonemill", name: "Stonemill", names: ["stonemill"] },
  { id: "ben", name: "Ben's", names: ["ben's original", "uncle ben's"] },
  { id: "vachon", name: "Vachon", names: ["vachon", "jos louis", "joe louis", "ah caramel"] },
  { id: "christie", name: "Christie", names: ["christie", "oreo", "ritz", "triscuit", "chips ahoy"] },
  { id: "dare", name: "Dare", names: ["dare", "breton", "whippet"] },
  { id: "leclerc", name: "Leclerc", names: ["leclerc", "celebration", "praeventia"] },
  { id: "voortman", name: "Voortman", names: ["voortman"] },
  { id: "bauli", name: "Bauli", names: ["bauli"] },
  { id: "tenderflake", name: "Tenderflake", names: ["tenderflake"] },
  { id: "pillsbury", name: "Pillsbury", names: ["pillsbury"] },
  { id: "eggo", name: "Eggo", names: ["eggo"] },

  // ---- Pantry ---------------------------------------------------------------
  { id: "barilla", name: "Barilla", names: ["barilla"] },
  { id: "catelli", name: "Catelli", names: ["catelli"] },
  { id: "primo", name: "Primo", names: ["primo"] },
  { id: "unico", name: "Unico", names: ["unico"] },
  { id: "pastene", name: "Pastene", names: ["pastene"] },
  { id: "aurora", name: "Aurora", names: ["aurora"] },
  { id: "ricardo", name: "Ricardo", names: ["ricardo"] },
  { id: "classico", name: "Classico", names: ["classico"] },
  { id: "prego", name: "Prego", names: ["prego"] },
  { id: "heinz", name: "Heinz", names: ["heinz"] },
  { id: "hellmanns", name: "Hellmann's", names: ["hellmann's", "hellmanns"] },
  { id: "kraft-heinz-kd", name: "KD", names: ["kd"] },
  { id: "campbells", name: "Campbell's", names: ["campbell's", "campbells"] },
  { id: "knorr", name: "Knorr", names: ["knorr"] },
  { id: "club-house", name: "Club House", names: ["club house"] },
  { id: "old-el-paso", name: "Old El Paso", names: ["old el paso"] },
  { id: "la-costena", name: "La Costeña", names: ["la costena"] },
  { id: "kikkoman", name: "Kikkoman", names: ["kikkoman"] },
  { id: "vh", name: "VH", names: ["vh"] },
  { id: "patak", name: "Patak's", names: ["patak's", "pataks"] },
  { id: "del-monte", name: "Del Monte", names: ["del monte"] },
  { id: "aylmer", name: "Aylmer", names: ["aylmer"] },
  { id: "green-giant", name: "Green Giant", names: ["green giant", "geant vert"] },
  { id: "bonduelle", name: "Bonduelle", names: ["bonduelle"] },
  { id: "mccain", name: "McCain", names: ["mccain"] },
  { id: "cavendish", name: "Cavendish", names: ["cavendish", "cavendish farms"] },
  { id: "mamzells", name: "Mamzells", names: ["mamzells"] },
  { id: "little-potato", name: "The Little Potato Co.", names: ["the little potato co", "the little potato company", "little potato co"] },
  { id: "delices-du-marche", name: "Délices du Marché", names: ["delices du marche"] },
  { id: "betty-crocker", name: "Betty Crocker", names: ["betty crocker"] },
  { id: "quaker", name: "Quaker", names: ["quaker"] },
  { id: "kelloggs", name: "Kellogg's", names: ["kellogg's", "kelloggs", "special k", "vector", "mini-wheats", "mini wheats", "froot loops", "pop-tarts"] },
  { id: "general-mills", name: "General Mills", names: ["general mills", "cheerios", "nature valley"], maker: true },
  { id: "post", name: "Post", names: ["post", "shreddies", "honey bunches of oats"] },
  { id: "kashi", name: "Kashi", names: ["kashi"] },
  { id: "robin-hood", name: "Robin Hood", names: ["robin hood"] },
  { id: "five-roses", name: "Five Roses", names: ["five roses"] },
  { id: "redpath", name: "Redpath", names: ["redpath"] },
  { id: "lantic", name: "Lantic", names: ["lantic"] },
  { id: "kraft-peanut", name: "Kraft Peanut Butter", names: ["kraft peanut butter"] },
  { id: "kraft-jam", name: "E.D. Smith", names: ["e.d. smith", "ed smith"] },
  { id: "nutella", name: "Nutella", names: ["nutella"] },
  { id: "president-oils", name: "Mazola", names: ["mazola"] },
  { id: "crisco", name: "Crisco", names: ["crisco"] },
  { id: "bertolli", name: "Bertolli", names: ["bertolli"] },
  { id: "phoenicia", name: "Phoenicia", names: ["phoenicia"] },
  { id: "al-kanater", name: "Al Kanater", names: ["al kanater", "alkanater"] },
  { id: "mechaalany", name: "Mechaalany", names: ["mechaalany"] },
  { id: "arahova", name: "Arahova", names: ["arahova"] },
  { id: "krinos", name: "Krinos", names: ["krinos"] },
  { id: "cedar", name: "Cedar", names: ["cedar"] },
  { id: "suraj", name: "Suraj", names: ["suraj"] },
  { id: "kohinoor", name: "Kohinoor", names: ["kohinoor"] },
  { id: "dainty", name: "Dainty", names: ["dainty"] },
  { id: "minute-rice", name: "Minute Rice", names: ["minute rice"] },
  { id: "gogo-squeez", name: "GoGo SqueeZ", names: ["gogo squeez", "gogo squeeze"] },
  { id: "motts", name: "Mott's", names: ["mott's", "motts", "clamato"] },
  { id: "lassonde", name: "Lassonde", names: ["lassonde", "oasis", "rougemont", "fruite"] },
  { id: "tropicana", name: "Tropicana", names: ["tropicana"] },
  { id: "simply", name: "Simply", names: ["simply"] },
  { id: "dole", name: "Dole", names: ["dole"] },

  // ---- Snacks and sweets ----------------------------------------------------
  { id: "lays", name: "Lay's", names: ["lay's", "lays", "frito-lay", "frito lay", "ruffles", "doritos", "tostitos", "cheetos", "sunchips", "miss vickie's", "miss vickies"] },
  { id: "pringles", name: "Pringles", names: ["pringles"] },
  { id: "humpty-dumpty", name: "Humpty Dumpty", names: ["humpty dumpty", "yum yum"] },
  { id: "old-dutch", name: "Old Dutch", names: ["old dutch"] },
  { id: "kettle", name: "Kettle", names: ["kettle brand"] },
  { id: "orville", name: "Orville Redenbacher's", names: ["orville", "orville redenbacher's"] },
  { id: "planters", name: "Planters", names: ["planters"] },
  { id: "lindt", name: "Lindt", names: ["lindt", "lindor"] },
  { id: "ferrero", name: "Ferrero", names: ["ferrero", "ferrero rocher", "kinder", "raffaello"] },
  { id: "nestle", name: "Nestlé", names: ["nestle", "kit kat", "aero", "smarties", "coffee crisp", "turtles"], maker: true },
  { id: "hersheys", name: "Hershey's", names: ["hershey's", "hersheys", "reese", "reese's", "oh henry"] },
  { id: "cadbury", name: "Cadbury", names: ["cadbury", "caramilk", "dairy milk", "mr. big"] },
  { id: "mars", name: "Mars", names: ["m&m's", "mars", "snickers", "twix", "maltesers"] },
  { id: "laura-secord", name: "Laura Secord", names: ["laura secord"] },
  { id: "brookside", name: "Brookside", names: ["brookside"] },
  { id: "terrys", name: "Terry's", names: ["terry's", "terrys"] },
  { id: "storck", name: "Storck", names: ["storck", "merci", "toffifee", "werther's"] },
  { id: "haribo", name: "Haribo", names: ["haribo"] },
  { id: "clif", name: "Clif", names: ["clif"] },
  { id: "kind", name: "Kind", names: ["kind bar"] },
  { id: "gullon", name: "Gullón", names: ["gullon"] },

  // ---- Drinks ---------------------------------------------------------------
  { id: "coca-cola", name: "Coca-Cola", names: ["coca-cola", "coca cola", "coke", "sprite", "fanta", "canada dry", "nestea", "minute maid", "powerade", "smartwater", "dasani"] },
  { id: "pepsi", name: "Pepsi", names: ["pepsi", "pepsico", "7up", "7 up", "mountain dew", "brisk", "bubly", "lipton"] },
  { id: "gatorade", name: "Gatorade", names: ["gatorade"] },
  { id: "perrier", name: "Perrier", names: ["perrier"] },
  { id: "san-pellegrino", name: "San Pellegrino", names: ["san pellegrino", "s.pellegrino", "pellegrino"] },
  { id: "eska", name: "Eska", names: ["eska"] },
  { id: "naya", name: "Naya", names: ["naya"] },
  { id: "red-bull", name: "Red Bull", names: ["red bull"] },
  { id: "starbucks", name: "Starbucks", names: ["starbucks"] },
  { id: "tim-hortons", name: "Tim Hortons", names: ["tim hortons"] },
  { id: "maxwell-house", name: "Maxwell House", names: ["maxwell house", "maxwell"] },
  { id: "nescafe", name: "Nescafé", names: ["nescafe"] },
  { id: "van-houtte", name: "Van Houtte", names: ["van houtte"] },
  { id: "kicking-horse", name: "Kicking Horse", names: ["kicking horse"] },
  { id: "folgers", name: "Folgers", names: ["folgers"] },
  { id: "mccafe", name: "McCafé", names: ["mccafe"] },
  { id: "nabob", name: "Nabob", names: ["nabob"] },
  { id: "timothys", name: "Timothy's", names: ["timothy's", "timothys"] },
  { id: "tassimo", name: "Tassimo", names: ["tassimo"] },
  { id: "lavazza", name: "Lavazza", names: ["lavazza"] },
  { id: "red-rose", name: "Red Rose", names: ["red rose"] },
  { id: "tetley", name: "Tetley", names: ["tetley"] },
  { id: "twinings", name: "Twinings", names: ["twinings"] },
  { id: "molson", name: "Molson", names: ["molson", "coors", "coors light", "molson canadian", "molson ex"] },
  { id: "labatt", name: "Labatt", names: ["labatt", "budweiser", "bud light", "stella artois", "corona"] },
  { id: "sleeman", name: "Sleeman", names: ["sleeman", "sapporo"] },
  { id: "unibroue", name: "Unibroue", names: ["unibroue", "blanche de chambly", "fin du monde"] },
  { id: "brasseur-de-montreal", name: "Brasseur de Montréal", names: ["brasseur de montreal"] },

  // ---- Frozen ---------------------------------------------------------------
  { id: "delissio", name: "Delissio", names: ["delissio"] },
  { id: "dr-oetker", name: "Dr. Oetker", names: ["dr. oetker", "dr oetker", "ristorante", "giuseppe", "casa di mama"] },
  { id: "michelina", name: "Michelina's", names: ["michelina's", "michelinas"] },
  { id: "stouffers", name: "Stouffer's", names: ["stouffer's", "stouffers"] },
  { id: "lean-cuisine", name: "Lean Cuisine", names: ["lean cuisine"] },
  { id: "breyers", name: "Breyers", names: ["breyers"] },
  { id: "haagen-dazs", name: "Häagen-Dazs", names: ["haagen-dazs", "haagen dazs"] },
  { id: "ben-jerrys", name: "Ben & Jerry's", names: ["ben & jerry's", "ben and jerry's", "ben jerry's"] },
  { id: "magnum", name: "Magnum", names: ["magnum"] },
  { id: "chapman", name: "Chapman's", names: ["chapman's", "chapmans"] },
  { id: "nana-banana", name: "Nana Banana", names: ["nana banana"] },

  // ---- More, from brandless lines in the Dec 2026 flyers --------------------
  { id: "lac-brome", name: "Canards du Lac Brome", names: ["lac brome", "lac-brome", "brome lake", "canards du lac brome"] },
  { id: "montellier", name: "Montellier", names: ["montellier"] },
  { id: "daniele", name: "Daniele", names: ["daniele"] },
  { id: "norel", name: "Norel", names: ["norel"] },
  { id: "heineken", name: "Heineken", names: ["heineken"] },
  { id: "sunrype", name: "SunRype", names: ["sunrype", "sun-rype"] },
  { id: "haiku", name: "Haiku", names: ["haiku"] },
  { id: "marcangelo", name: "Marcangelo", names: ["marcangelo"] },
  { id: "balocco", name: "Balocco", names: ["balocco"] },
  { id: "boreale", name: "Boréale", names: ["boreale"] },
  { id: "favuzzi", name: "Favuzzi", names: ["favuzzi"] },
  { id: "faita", name: "Faita", names: ["faita"] },
  { id: "grace", name: "Grace", names: ["grace"] },
  { id: "furca", name: "Furca", names: ["furca"] },
  { id: "bacardi", name: "Bacardi", names: ["bacardi", "bacardi breezer"] },
  { id: "glad", name: "Glad", names: ["glad"] },
  { id: "dove", name: "Dove", names: ["dove"] },
  { id: "le-trou-du-diable", name: "Le Trou du Diable", names: ["le trou du diable", "trou du diable"] },
  { id: "rocha", name: "Rocha", names: ["rocha"] },

  // ---- Household and pets ---------------------------------------------------
  { id: "tide", name: "Tide", names: ["tide"] },
  { id: "gain", name: "Gain", names: ["gain"] },
  { id: "attitude", name: "Attitude", names: ["attitude"] },
  { id: "finish", name: "Finish", names: ["finish"] },
  { id: "cascade", name: "Cascade", names: ["cascade"] },
  { id: "purex", name: "Purex", names: ["purex"] },
  { id: "bounty", name: "Bounty", names: ["bounty"] },
  { id: "cashmere", name: "Cashmere", names: ["cashmere"] },
  { id: "royale", name: "Royale", names: ["royale"] },
  { id: "kleenex", name: "Kleenex", names: ["kleenex"] },
  { id: "scotties", name: "Scotties", names: ["scotties"] },
  { id: "huggies", name: "Huggies", names: ["huggies"] },
  { id: "pampers", name: "Pampers", names: ["pampers"] },
  { id: "colgate", name: "Colgate", names: ["colgate"] },
  { id: "crest", name: "Crest", names: ["crest"] },
  { id: "purina", name: "Purina", names: ["purina", "friskies", "fancy feast", "beneful", "dog chow", "cat chow"] },
  { id: "temptations", name: "Temptations", names: ["temptations"] },
  { id: "cesar", name: "Cesar", names: ["cesar"] },
  { id: "whiskas", name: "Whiskas", names: ["whiskas"] },
  { id: "pedigree", name: "Pedigree", names: ["pedigree"] },
];

const fold = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/[’`]/g, "'")
    .replace(/[®™©]/g, " ")
    .replace(/\b(md|mc)\b/g, " ");

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Every name, longest first, so "maple leaf prime" wins over "prime".
const NAMES = BRANDS.flatMap((b) => b.names.map((n) => ({ brand: b, name: n })))
  .sort((a, b) => b.name.length - a.name.length)
  .map((e) => ({ ...e, re: new RegExp(`(?<![a-z0-9'])${escape(e.name)}(?![a-z0-9])`) }));

const BY_ID = new Map(BRANDS.map((b) => [b.id, b]));
export const brandById = (id) => BY_ID.get(id) || null;

// Every brand a flyer name mentions, in the order found, each once:
// "Fromage cheddar ou havarti Balderson ou Leerdammer Président" ->
// [balderson, president]. A product line counts as its brand.
export function brandsIn(text) {
  const found = brandsMentioned(text);
  return found.length > 1 ? found.filter((b) => !b.maker) : found;
}

// Every brand a name mentions, the makers too ("Danone Oîkos" -> [oikos,
// danone]): what comes out of a name shown on screen (lib/dealNames.js).
export function brandsMentioned(text) {
  let t = fold(text);
  const found = [];
  for (const { brand, re } of NAMES) {
    const m = re.exec(t);
    if (!m) continue;
    if (!found.includes(brand)) found.push(brand);
    // So "maple leaf" isn't found again inside "maple leaf prime".
    t = t.slice(0, m.index) + " ".repeat(m[0].length) + t.slice(m.index + m[0].length);
  }
  return found;
}

// The words of every brand name, to leave out of a product's own words.
export const BRAND_WORDS = new Set(BRANDS.flatMap((b) => b.names.flatMap((n) => fold(n).split(/[^a-z0-9']+/))).filter((w) => w.length > 1));
