// What's still to buy on the grocery list, for a page that isn't the Grocery
// tab (Home's grocery card, Flyers' "Compare my list" and savings strip): the
// same rows the Grocery tab shows, built from the same pieces in the same order.
//   buildGroceryList - every planned meal from today on, the items you typed in,
//                      without the ones you removed
//   splitAtHome      - without what Inventory already holds
//   applyChecks      - what's in the cart is `checked`; what "Done shopping"
//                      bought has left the list (`bought`)
import { useEffect, useState } from "react";
import { api } from "../api.js";
import { toDateKey } from "./dates.js";
import { buildGroceryList } from "./groceryList.js";
import { splitAtHome } from "./groceryAtHome.js";
import { applyChecks } from "./groceryChecks.js";
import { useLiveEntries } from "./recipeStore.js";

// { toBuy, checked, bought }
export function groceryToBuy(upcomingEntries, extraItems, overrides, kitchen, checkRows) {
  const items = buildGroceryList(upcomingEntries, extraItems, overrides).filter((i) => !i.removed);
  const { items: toBuy, checked, bought } = applyChecks(splitAtHome(items, kitchen, checkRows).toBuy, checkRows);
  return { toBuy, checked, bought };
}

// The pieces loaded from the server, once per visit, and the list built from
// them. `loaded` is false until every piece has answered.
export function useGroceryToBuy(kitchen) {
  const [rows, setRows] = useState(null);
  const [extras, setExtras] = useState(null);
  const [overrides, setOverrides] = useState(null);
  const [checks, setChecks] = useState(null);
  useEffect(() => {
    api.listPlannerUpcoming(toDateKey(new Date())).then(setRows).catch(() => setRows([]));
    api.listGroceryExtras().then(setExtras).catch(() => setExtras([]));
    api.listGroceryOverrides().then(setOverrides).catch(() => setOverrides([]));
    api
      .listGroceryChecked()
      .then((list) => setChecks(Object.fromEntries(list.map((row) => [row.core, row]))))
      .catch(() => setChecks({}));
  }, []);
  const entries = useLiveEntries(rows || []);
  const loaded = rows != null && extras != null && overrides != null && checks != null;
  const list = loaded ? groceryToBuy(entries, extras, overrides, kitchen, checks) : { toBuy: [], checked: {}, bought: [] };
  return { ...list, loaded };
}
