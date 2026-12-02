// A food emoji for a flyer item that has no photo (or whose photo won't
// load): the most specific word match, else its category's.
const WORDS = [
  [/\b(leftovers?|restes?)\b/, "🍱"],
  [/\b(restaurant|resto|eating out|take-?out)\b/, "🍽️"],
  [/\b(fries|frites|poutine)\b/, "🍟"],
  [/\b(burgers?|hamburgers?)\b/, "🍔"],
  [/\b(tacos?|burritos?|nachos|fajitas?)\b/, "🌮"],
  [/\b(sushis?)\b/, "🍣"],
  [/\b(sandwich(?:es)?|subs)\b/, "🥪"],
  [/\b(chicken|poulet|turkey|dinde|wings?)\b/, "🍗"],
  [/\b(beef|b(?:oe|œ)uf|steak|veal|veau|lamb|agneau|roast|rôti)\b/, "🥩"],
  [/\b(pork|porc|ham|jambon|bacon|ribs?|côtes)\b/, "🥓"],
  [/\b(sausages?|saucisses?|hot ?dogs?|wieners?)\b/, "🌭"],
  [/\b(salmon|saumon|tuna|thon|cod|morue|tilapia|haddock|fish|poisson|trout|truite)\b/, "🐟"],
  [/\b(shrimps?|crevettes?|lobster|homard|crab|crabe|mussels?|moules?|scallops?)\b/, "🦐"],
  [/\b(eggs?|oeufs?|œufs?)\b/, "🥚"],
  [/\b(milk|lait|cream|crème|creme)\b/, "🥛"],
  [/\b(cheese|fromage|cheddar|mozzarella|brie|feta|parmesan)\b/, "🧀"],
  [/\b(butter|beurre)\b/, "🧈"],
  [/\b(yogh?urt|yogourt)\b/, "🥣"],
  [/\b(bread|pain|baguette|buns?|bagels?|toast)\b/, "🍞"],
  [/\b(croissants?|pastr(?:y|ies)|viennoiseries?|vol-au-vents?)\b/, "🥐"],
  [/\b(apples?|pommes?)\b(?! de terre)/, "🍎"],
  [/\b(bananas?|bananes?)\b/, "🍌"],
  [/\b(oranges?|clementines?|clémentines?|mandarins?|mandarines?)\b/, "🍊"],
  [/\b(lemons?|citrons?|limes?)\b/, "🍋"],
  [/\b(grapes?|raisins?)\b/, "🍇"],
  [/\b(strawberr(?:y|ies)|fraises?)\b/, "🍓"],
  [/\b(blueberr(?:y|ies)|bleuets?|raspberr(?:y|ies)|framboises?)\b/, "🫐"],
  [/\b(pears?|poires?)\b/, "🍐"],
  [/\b(peach(?:es)?|pêches?|nectarines?)\b/, "🍑"],
  [/\b(cherr(?:y|ies)|cerises?)\b/, "🍒"],
  [/\b(melons?|cantaloupes?|watermelons?|pastèques?)\b/, "🍈"],
  [/\b(pineapples?|ananas)\b/, "🍍"],
  [/\b(mangos?|mangoes|mangues?)\b/, "🥭"],
  [/\b(avocados?|avocats?)\b/, "🥑"],
  [/\b(tomato(?:es)?|tomates?)\b/, "🍅"],
  [/\b(potato(?:es)?|patates?|pommes de terre)\b/, "🥔"],
  [/\b(carrots?|carottes?)\b/, "🥕"],
  [/\b(broccoli|brocoli)\b/, "🥦"],
  [/\b(lettuce|laitues?|romaine|salad|salade|spinach|épinards|kale)\b/, "🥬"],
  [/\b(peppers?|poivrons?)\b/, "🫑"],
  [/\b(cucumbers?|concombres?)\b/, "🥒"],
  [/\b(onions?|oignons?)\b/, "🧅"],
  [/\b(garlic|ail)\b/, "🧄"],
  [/\b(mushrooms?|champignons?)\b/, "🍄"],
  [/\b(corn|maïs)\b/, "🌽"],
  [/\b(rice|riz)\b/, "🍚"],
  [/\b(pasta|pâtes|spaghetti|penne|noodles?|nouilles)\b/, "🍝"],
  [/\b(oil|huile)\b/, "🫒"],
  [/\b(coffee|café)\b/, "☕"],
  [/\b(tea|thé)\b/, "🍵"],
  [/\b(juice|jus)\b/, "🧃"],
  [/\b(cereals?|céréales|oats|avoine|granola)\b/, "🥣"],
  [/\b(chips|croustilles|crackers?)\b/, "🍿"],
  [/\b(ice cream|crème glacée|gelato)\b/, "🍨"],
  [/\b(chocolate|chocolat|cookies?|biscuits?)\b/, "🍫"],
  [/\b(soups?|soupes?|broth|bouillon|canned|conserves?|beans|haricots)\b/, "🥫"],
  [/\b(pizza)\b/, "🍕"],
  [/\b(cilantro|coriandre|parsley|persil|basil|basilic|mint|menthe|dill|aneth|thyme|thym|rosemary|romarin|herbs?|fines herbes)\b/, "🌿"],
  [/\b(chickpeas|pois chiches|lentils|lentilles)\b/, "🫘"],
  [/\b(peas|pois|edamame)\b/, "🫛"],
  [/\b(eggplants?|aubergines?)\b/, "🍆"],
  [/\b(ginger|gingembre)\b/, "🫚"],
  [/\b(flour|farine|sugar|sucre)\b/, "🌾"],
  [/\b(paprika|chili|chilli|piment|spices?|épices?|cumin|cinnamon|cannelle)\b/, "🌶️"],
];

// Flyer categories, then Inventory's (USDA FoodKeeper's) categories.
const BY_CATEGORY = {
  protein: "🍗", produce: "🥕", dairy: "🧀", bakery: "🍞", staple: "🥫",
  Produce: "🥕", Meat: "🥩", Poultry: "🍗", Seafood: "🐟", "Dairy Products & Eggs": "🧀",
  "Grains, Beans & Pasta": "🍚", "Baked Goods": "🍞", "Condiments, Sauces & Canned Goods": "🥫",
  Beverages: "🧃", "Deli & Prepared Foods": "🥪", "Food Purchased Frozen": "🧊", "Shelf Stable Foods": "🥫", "Vegetarian Proteins": "🫘",
};

// The emoji for any food name, falling back to its category's (or null).
export function foodEmoji(text, category) {
  const lower = String(text || "").toLowerCase();
  for (const [re, emoji] of WORDS) if (re.test(lower)) return emoji;
  return BY_CATEGORY[category] || null;
}

export function dealEmoji(deal) {
  return foodEmoji(`${deal?.matchName || ""} ${deal?.item || ""}`, deal?.category) || "🛒";
}
