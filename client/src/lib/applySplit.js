// "Use this split" (Compare my list, lib/storeCompare.js splitStores): files
// each item under the store the split buys it at, the same way dragging it
// there in Grocery's By store does (a GrocerySection of that name, made when
// you don't have one yet, and the item assigned to it). So the list shows it
// under that store on every device, and a later drag still wins.
import { api } from "../api.js";
import { groceryShared } from "./groceryCache.js";
import { STORE_PREF_KEY, loadStorePrefs } from "./groceryStores.js";

// plan: the split ({ stores: [{ store, rows }] }); items: the compared items,
// each { key, core }; sections: your stores as Grocery has them (null = load).
// Returns the stores with their new assignments.
export async function applySplit(plan, items, sections = null) {
  let current = sections ?? groceryShared.sections ?? (await api.listGrocerySections());
  current = current.map((s) => ({ ...s, assignments: [...(s.assignments || [])] }));
  const coreOf = new Map(items.map((i) => [i.key, i.core || i.key]));
  const prefs = loadStorePrefs();
  let prefsChanged = false;
  for (const { store, rows } of plan.stores) {
    let section = current.find((s) => s.name === store);
    if (!section) {
      section = { ...(await api.createGrocerySection(store)), assignments: [] };
      current.push(section);
    }
    for (const row of rows) {
      const core = coreOf.get(row.key);
      if (!core) continue;
      if (section.assignments.some((a) => a.core === core)) continue;
      await api.assignToGrocerySection(section.id, core);
      for (const s of current) s.assignments = s.assignments.filter((a) => a.core !== core);
      section.assignments.push({ core, sectionId: section.id });
      // A filed item doesn't need its old per-item store choice.
      if (prefs[core]) {
        delete prefs[core];
        prefsChanged = true;
      }
    }
  }
  if (prefsChanged) {
    try {
      localStorage.setItem(STORE_PREF_KEY, JSON.stringify(prefs));
    } catch {
      // best-effort
    }
  }
  groceryShared.sections = current;
  return current;
}
