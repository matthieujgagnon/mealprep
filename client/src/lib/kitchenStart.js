// "Fill my kitchen" (components/FirstOpen.jsx): the foods the picker offers.
//
// THE FOODS. One list per place a food is kept (fridge, freezer, pantry), the most common first.
// Each name is the English spelling the ingredient names table knows (lib/ingredientDisplay.txt),
// so the tile shows it in the language of the screen through `ingredientName` and it is never
// translated by hand; kitchenStart.test.js fails for a name the table does not know. The name
// saved to Inventory is this English one whatever the screen's language, as a bought grocery
// item's is (the matcher reads it best), and Inventory shows it in the language shown.

export const KITCHEN_PLACES = ["fridge", "freezer", "pantry"];

export const KITCHEN_FOODS = {
  fridge: [
    "milk", "eggs", "butter", "cheddar", "yogurt", "carrots", "onions", "lettuce",
    "tomatoes", "lemons", "broccoli", "chicken breasts", "ground beef", "bacon", "ham", "ketchup",
    "cream", "mozzarella", "parmesan", "sour cream", "garlic", "celery", "cucumber", "bell peppers",
    "mushrooms", "spinach", "zucchini", "apples", "limes", "sausages", "tofu", "mustard",
    "mayonnaise", "maple syrup", "jam", "feta",
  ],
  freezer: [
    "chicken thighs", "ground beef", "salmon", "shrimp", "frozen peas", "frozen corn", "frozen blueberries", "frozen spinach",
    "bread", "bacon", "sausages", "pork chops", "frozen strawberries", "tortillas", "butter", "chicken breasts",
  ],
  pantry: [
    "spaghetti", "rice", "flour", "sugar", "olive oil", "potatoes", "onions", "garlic",
    "rolled oats", "crushed tomatoes", "chickpeas", "chicken broth", "peanut butter", "honey", "soy sauce", "bread",
    "canned tuna", "lentils", "black beans", "brown sugar", "vegetable oil", "vinegar", "tomato paste", "coconut milk",
    "cornstarch", "almonds", "pasta", "baking powder", "salt", "black pepper",
  ],
};

// How many tiles show before "Show more".
export const KITCHEN_FIRST = 16;

// A picked food is one place and one name: the same food can be in the fridge and the freezer.
export const kitchenKey = (place, name) => `${place}:${name}`;
