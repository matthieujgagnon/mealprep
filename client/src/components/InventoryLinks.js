import { createContext, useContext } from "react";

// The names Matt taught the matcher (lib/inventoryLinks.js): a recipe name that counts
// as an item kept under another name (the recipe says "rice vinegar", Inventory has
// "Rice wine vinegar"). The « Je l'ai comme… » / "I have it as…" link that taught them
// was taken out (Dec 21 2026). The names already taught still count, and the places
// that show them let you remove one: "Also counts as" in the Inventory item pop-up and
// the line in a blue recipe row.
//
// App.jsx provides InventoryLinksContext, whose value is
//   remove(links)   stops counting an item as a recipe name (with an Undo)
// It is null for anyone who is not an admin, so those places show nothing.
export const InventoryLinksContext = createContext(null);
export const useInventoryLinks = () => useContext(InventoryLinksContext);
