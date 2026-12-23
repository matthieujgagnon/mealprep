import { useEffect, useMemo, useRef, useState } from "react";
import { DndContext, DragOverlay, closestCenter, pointerWithin, rectIntersection, useDraggable } from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { api } from "../api.js";
import { groceryShared } from "../lib/groceryCache.js";
import { GROCERY, afterSaves, savesVersion } from "../lib/pendingSaves.js";
import { saveInOrder } from "../lib/saveInOrder.js";
import { daysBetween, quebecDay } from "../lib/quebecDay.js";
import { useDeals } from "../lib/dealsStore.js";
import { useLiveEntries } from "../lib/recipeStore.js";
import { isStorage } from "../lib/shelves.js";
import { buildGroceryList, capitalize, formatAmount } from "../lib/groceryList.js";
import { splitAtHome } from "../lib/groceryAtHome.js";
import { ingredientHave } from "../lib/inventoryMatch.js";
import {
  BOUGHT,
  QUEUED,
  TO_BUY,
  applyChecks,
  boughtSnapshot,
  checkSnapshot,
  nextStep,
  recipeAmountLabel,
  setCovered,
  stepOf,
  tidyChecks,
} from "../lib/groceryChecks.js";
import { staleOverrideKeys } from "../lib/groceryDedupe.js";
import { findDealsFor } from "../lib/similarRecipes.js";
import { ANY_STORE, STORE_PREF_KEY, loadStorePrefs, storeFor, storeSetup } from "../lib/groceryStores.js";
import { parseQuantityInput } from "../lib/units.js";
import { parseDateKey, toDateKey } from "../lib/dates.js";
import { brandOf, dealSavings } from "../lib/flyerIngredients.js";
import { recordTrip, tripItems } from "../lib/savings.js";
import { SavingsTripSheet } from "./Savings.jsx";
import { Segmented, HintStrip } from "./RisoControls.jsx";
import { StoreMode } from "./StoreMode.jsx";
import { StoreCompare, useStoreSplit } from "./StoreCompare.jsx";
import { applySplit } from "../lib/applySplit.js";
import { GroceryItem } from "./GroceryItem.jsx";
import { useInventoryLinks } from "./InventoryLinks.js";
import { GroceryEditSheet } from "./GroceryEditSheet.jsx";
import { GroceryCart, GroceryHowItWorks, GroupFooter } from "./GroceryParts.jsx";
import { GroceryCost } from "./GroceryCost.jsx";
import { itemSaving } from "../lib/savings.js";
import { RemovedStrip } from "./RemovedStrip.jsx";
import { LIFTED_CLASS, ReorderGrip, ReorderList, useReorderSection, useReorderSensors } from "./ReorderSections.jsx";
import { useEqualRowHeight } from "../hooks/useEqualRowHeight.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { useCartDock } from "../hooks/useCartDock.js";
import { useCheckFeedback } from "../hooks/useCheckFeedback.js";
import { displayAmount, inventoryAmount } from "../lib/groceryQuantity.js";
import { DealDetailModal } from "./FlyerDeals.jsx";
import { t } from "../i18n/index.js";
import { formatWeekday } from "../i18n/format.js";

// Which store an item is filed under, and the per-item store choice kept in this
// browser, are lib/groceryStores.js: the recipe card names the same store.

// What a store is called on screen: your own and flyer stores by their
// name, the catch-all bucket in the app's language.
export function storeLabel(name) {
  return name === ANY_STORE ? t("grocery.anyStore") : name;
}

// A grocery aisle by its id ("produce" -> "Fruits & vegetables").
function aisleLabel(id) {
  return t(`aisles.${id || "other"}`);
}

// Days from today to a "2026-10-15" day, in Quebec days like every other count of days left.
function daysUntilKey(key) {
  return daysBetween(quebecDay(), key);
}
// "ends today", "ends tomorrow", "ends Wed"
function endsLabel(key, left) {
  if (left != null && left < 0) return t("grocery.ended");
  if (left === 0) return t("grocery.endsToday");
  if (left === 1) return t("grocery.endsTomorrow");
  return t("grocery.endsOn", { day: formatWeekday(parseDateKey(key), "short") });
}

// Free-text "2 lemons" -> { name: "lemons", quantity: 2 }. Deliberately
// simple (a leading quantity, then the rest is the name) rather than a real
// parser — good enough for "2 lemons"/"1/2 cup sugar"/"paper towels" without
// trying to also recognize a unit in the middle of the phrase.
function parseAddInput(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d+(?:\.\d+)?(?:\/\d+)?)\s+(.+)$/);
  if (match) {
    return { name: match[2].trim(), quantity: parseQuantityInput(match[1]) };
  }
  return { name: trimmed, quantity: null };
}

// Groups shopping items by which recipe(s) they're used in. A shared
// ingredient (e.g. garlic used in two recipes) appears under both headings —
// that's intentional, it shows the full picture of what each recipe needs.
// A manually-added item isn't used in any recipe (usedIn is always empty for
// those), so it gets its own catch-all heading instead of silently vanishing
// from this view.
const MANUAL_GROUP_LABEL = "Added by you";

const VIEWS = [
  { id: "store", get label() { return t("grocery.viewStore"); } },
  { id: "aisle", get label() { return t("grocery.viewAisle"); } },
  { id: "recipe", get label() { return t("grocery.viewRecipe"); } },
];
// The fourth view, "compare" (the list priced at every store, side by side:
// StoreCompare), has no tab: Cost and savings' "See every store" opens it.

// One item in a list: the shared GroceryItem, with the brand worked out from
// the flyer product it's on sale as (or was added from).
function GroceryRow({ deal, flyerDeal, ...props }) {
  return <GroceryItem {...props} deal={deal} flyerDeal={flyerDeal} brand={brandOf(deal || flyerDeal)} />;
}

// In "By store", the whole row drags into another store (a press-and-hold
// on a phone; a click still checks it off).
function DraggableGroceryRow(props) {
  const { listeners, setNodeRef, isDragging } = useDraggable({
    id: `grocery-${props.item.key}`,
    data: { type: "item", item: props.item },
  });
  return <GroceryRow {...props} rowRef={setNodeRef} dragProps={listeners} dragging={isDragging} />;
}

// One store's list. Its heading's grip drags to reorder the stores (the shared
// reorder piece, ReorderSections.jsx, which Inventory's shelves use too); items
// drop anywhere on it.
function StoreGroup({ storeName, children, className }) {
  const store = useReorderSection({ id: `store:${storeName}`, data: { type: "store", store: storeName } });
  const itemOver = store.isOver && store.active?.data.current?.type === "item";
  return (
    <section
      ref={store.ref}
      className={`${className}${itemOver ? " drop-active" : ""}${store.lifted ? ` ${LIFTED_CLASS}` : ""}`}
      aria-label={t("grocery.storeAria", { store: storeLabel(storeName) })}
      style={store.style}
    >
      {children({ grip: store.grip })}
    </section>
  );
}

// A group's heading, on the same grid as its rows on a computer (design:
// docs/design/riso-v2-grocery, §3): the name and its count ("3 TO BUY · 2 ON
// SALE"), then the column labels ON SALE, RECIPE and BUY, and the × on a store you
// made. By store it has the grip ⠿ that drags the store to reorder (`grip`),
// and a store you made can be renamed (click the name) or removed (its items go
// back to where they'd land on their own). By recipe, the name opens the recipe
// (`onOpenName`). On a phone the labels are left out.
function GroupHead({ group, section, onRename, onRemove, onOpenName, grip }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(group.name);
  let title;
  if (editing) {
    title = (
      <input
        autoFocus
        className="riso-group-name-input"
        aria-label={t("grocery.storeName")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={async () => {
          setEditing(false);
          if (name.trim() && name.trim() !== group.name) await onRename(name.trim()).catch(() => setName(group.name));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setName(group.name);
            setEditing(false);
          }
        }}
      />
    );
  } else if (section) {
    title = (
      <button type="button" className="riso-group-name as-button" title={t("grocery.renameStore")} onClick={() => setEditing(true)}>
        {group.label}
      </button>
    );
  } else if (onOpenName) {
    title = (
      <button type="button" className="riso-group-name as-button" title={t("grocery.openRecipe")} onClick={onOpenName}>
        {group.label}
      </button>
    );
  } else {
    title = <p className="riso-group-name">{group.label}</p>;
  }
  return (
    <div className="riso-group-head">
      <div className="riso-group-title">
        {grip && (
          <ReorderGrip
            grip={grip}
            className="riso-group-grip"
            title={t("grocery.reorderStores")}
            aria-label={t("grocery.reorderStore", { store: group.label })}
          />
        )}
        {title}
        <span className="riso-group-count">{group.count}</span>
      </div>
      <span className="riso-group-col" aria-hidden="true">
        {t("grocery.colOnSale")}
      </span>
      <span className="riso-group-col" aria-hidden="true">
        {t("grocery.colRecipe")}
      </span>
      <span className="riso-group-col buy" aria-hidden="true">
        {t("grocery.colBuy")}
      </span>
      {section ? (
        <button type="button" className="riso-group-remove" aria-label={t("grocery.removeStoreAria", { store: group.label })}
          title={t("grocery.removeStore")}
          onClick={() => {
            if (window.confirm(t("grocery.confirmRemoveStore", { store: group.label }))) onRemove();
          }}
        >
          ×
        </button>
      ) : (
        <span className="riso-group-remove-slot" aria-hidden="true" />
      )}
    </div>
  );
}

function AddStoreForm({ onAdd }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState(null);
  if (!open) {
    return (
      <button type="button" className="riso-grocery-add-store" onClick={() => setOpen(true)}>
        {t("grocery.addStore")}
      </button>
    );
  }
  return (
    <form
      className="riso-grocery-add-store form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        try {
          await onAdd(name.trim());
          setName("");
          setOpen(false);
          setError(null);
        } catch (err) {
          setError(err.message);
        }
      }}
    >
      <input
        autoFocus
        aria-label={t("grocery.storeName")}
        placeholder={t("grocery.storePlaceholder")}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" className="riso-grocery-add-btn">
        {t("grocery.add")}
      </button>
      <button type="button" className="riso-grocery-add-store-cancel" onClick={() => setOpen(false)}>
        {t("grocery.cancel")}
      </button>
      {error && <p className="riso-grocery-add-store-error">{error}</p>}
    </form>
  );
}

// What covers it in Inventory: its name when it is another one (it is what was typed; "Potatoes" for
// Potato says nothing new, "Brown sugar" for Sugar does), how much there is and where it is kept:
// "Sea salt · Pantry", "2 L · Fridge".
const oneOf = (name) => name.trim().toLowerCase().replace(/oes$/, "o").replace(/s$/, "");
function atHomeLine(item, by) {
  const sameName = by && [item.label, ...(item.ingredientNames || [])].some((name) => oneOf(name) === oneOf(by.name));
  const single = by?.quantity === 1 && (!by.unit || by.unit === "unit");
  return (
    [
      by && !sameName ? by.name : null,
      by?.quantity != null && !single ? formatAmount([{ quantity: by.quantity, unit: by.unit }]) : null,
      isStorage(by?.location) ? t(`inventory.storage.short.${by.location}`) : null,
    ]
      .filter(Boolean)
      .join(" · ") || t("grocery.atHomeInInventory")
  );
}

export function GroceryList({
  user,
  kitchen, // App's { inventory }: what the list leaves for Inventory (lib/groceryAtHome.js)
  onRequestInventoryAdd,
  onToast,
  onHideToast,
  onOpenRecipe, // (recipe title): the recipe's card, from a By recipe heading
  onOpenFlyerDeal, // (deal): the deal card's "See in Flyers →", that deal on the Flyers page
}) {
  // Deals and stores decide which store each item sits in, so the list
  // waits for both (see `ready` below) - drawing it before they arrived
  // put items in "Any store" for a moment, then moved them.
  const { deals: allDeals, loaded: dealsLoaded } = useDeals();
  // The deals still running today: a flyer ends on a Quebec day, like the "ends today" it shows.
  const today = toDateKey(new Date());
  const dealsDay = quebecDay();
  const deals = useMemo(() => allDeals.filter((d) => !d.validUntil || d.validUntil >= dealsDay), [allDeals, dealsDay]);
  // Every planned meal from today onward, across all weeks: the list is built
  // from these, so a meal drops off the list once its day has passed.
  // The planned meals as the server sent them. The list is drawn from `entries`: the same
  // meals read through the recipe store, so an edited recipe's ingredients and a deleted
  // one's removal show at once, even on the copy kept from the last visit. What is written
  // back to the server (the two tidy-ups below) goes by `entryRows`, as the server has them:
  // a recipe deleted a moment ago can still be put back with Undo.
  const [entryRows, setEntries] = useState([]);
  const entries = useLiveEntries(entryRows);
  // The saved check rows, by row key - live on the server (see
  // api.listGroceryChecked/checkGroceryItem) so checking something off on one
  // device shows up on another instead of being stuck in that one browser's
  // localStorage. A row says what its check covers and what "Done shopping"
  // has bought; `checked` below is worked out from them and the list.
  const [checkRows, setCheckRows] = useState({});
  const [extraItems, setExtraItems] = useState([]);
  const [overrides, setOverrides] = useState([]);
  const [atHomeOpen, setAtHomeOpen] = useState(false); // "Already at home" toggled: folded to begin with on a phone, open on a computer (the blue card in the side column)
  // Your own stores/sections (GrocerySection) and which ingredient goes where.
  const [sections, setSections] = useState(() => groceryShared.sections || []);
  const [sectionsLoaded, setSectionsLoaded] = useState(() => groceryShared.sections != null);
  const [loaded, setLoaded] = useState(false);
  // The server has answered everything this visit (not just the cache), so
  // what's on screen is the whole truth and stale saved rows can be cleared.
  const [fresh, setFresh] = useState(false);
  const [draggingItem, setDraggingItem] = useState(null);
  // The flyer item open in the detail view (tapping a row's deal tag).
  const [openDeal, setOpenDeal] = useState(null);
  const [watchlist, setWatchlist] = useState(() => new Set());
  const [shareNote, setShareNote] = useState(null);
  const [addValue, setAddValue] = useState("");
  const [view, setView] = useState("store");
  const [storeMode, setStoreMode] = useState(false);
  const [storePrefs, setStorePrefs] = useState(loadStorePrefs);
  // core -> grocery aisle id ("produce", "pantry", ...; shown as
  // "Fruits & vegetables", "Pantry"),
  // fetched lazily (see the effect below) and cached here so flipping
  // between views never re-fetches a core it already has.
  const [categoryCache, setCategoryCache] = useState({});
  const [aisleOrder, setAisleOrder] = useState([]);
  // True while a confirmation sheet for grocery items is open or sending, so
  // a double click can't open two or add the same items twice.
  const doneShopping = useRef(false);
  // The trip "Done shopping" just saved, shown in the "You saved" sheet.
  const [tripSaved, setTripSaved] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listGrocerySections()
      .then((rows) => !cancelled && setSections(rows))
      .catch(() => {})
      .finally(() => !cancelled && setSectionsLoaded(true));
    api
      .listWatchlist()
      .then((rows) => !cancelled && setWatchlist(new Set(rows.map((r) => r.matchName))))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Stores change here (add, rename, drag, file an item); keep the shared
  // copy in step so the next visit starts from them.
  useEffect(() => {
    if (sectionsLoaded) groceryShared.sections = sections;
  }, [sectionsLoaded, sections]);

  // The list has each deal without its 6-month history; the detail view
  // opens straight away and fills in the chart when it arrives.
  function openDealDetail(deal, name, item) {
    setOpenDeal({ deal, name, item });
    api
      .getDeal(deal.id)
      .then((full) => setOpenDeal((cur) => (cur?.deal.id === deal.id ? { ...cur, deal: { ...cur.deal, ...full } } : cur)))
      .catch(() => {});
  }

  async function toggleWatch(deal) {
    const key = (deal.matchName || deal.item).trim().toLowerCase();
    const watching = watchlist.has(key);
    setWatchlist((prev) => {
      const next = new Set(prev);
      if (watching) next.delete(key);
      else next.add(key);
      return next;
    });
    try {
      if (watching) await api.removeFromWatchlist(key);
      else await api.addToWatchlist(key);
    } catch {
      setWatchlist((prev) => {
        const next = new Set(prev);
        if (watching) next.add(key);
        else next.delete(key);
        return next;
      });
    }
  }

  // Everything the list is made of (planned meals, checkmarks and what's been
  // bought, hand-added items, removed rows / own amounts) loads
  // together, and the list waits for it - showing the rows first made every
  // item flash unchecked. A visit after the first shows the last loaded
  // state straight away.
  useEffect(() => {
    let cancelled = false;
    const cached = groceryShared.list;
    if (cached) {
      setEntries(cached.entries);
      setCheckRows(cached.checkRows);
      setExtraItems(cached.extraItems);
      setOverrides(cached.overrides);
      setLoaded(true);
    }
    // Something added, removed or checked while this loads (the add field is
    // there from the start) is saved on its own, and the answers below can be
    // older than it. So when a save started or ended during the load, load
    // again rather than put the older list over the person's change.
    (async () => {
      for (let attempt = 0; ; attempt++) {
        await afterSaves("grocery");
        const seen = savesVersion("grocery");
        const results = await Promise.allSettled([
          api.listPlannerUpcoming(today),
          api.listGroceryChecked(),
          api.listGroceryExtras(),
          api.listGroceryOverrides(),
        ]);
        if (cancelled) return;
        if (savesVersion("grocery") !== seen && attempt < 2) continue;
        const value = (i, fallback) => (results[i].status === "fulfilled" ? results[i].value : fallback);
        setEntries(value(0, cached?.entries ?? []));
        setCheckRows(Object.fromEntries(value(1, []).map((row) => [row.core, row])));
        setExtraItems(value(2, []));
        setOverrides(value(3, []));
        setFresh(results.every((r) => r.status === "fulfilled"));
        setLoaded(true);
        return;
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ready = loaded && dealsLoaded && sectionsLoaded;
  useEffect(() => {
    if (loaded) groceryShared.list = { entries: entryRows, checkRows, extraItems, overrides };
  }, [loaded, entryRows, checkRows, extraItems, overrides]);

  // A removal (or own amount) on a recipe row lasts only while a planned meal
  // still needs the item: once the meals that needed it have left the plan,
  // the saved row is cleared, so a later meal that needs it starts fresh.
  useEffect(() => {
    if (!loaded || !fresh) return;
    const stale = staleOverrideKeys(entryRows, overrides);
    if (stale.length === 0) return;
    setOverrides((prev) => prev.filter((o) => !stale.includes(o.key)));
    api.clearGroceryOverrides(stale).catch(() => {});
  }, [loaded, fresh, entryRows, overrides]);

  const items = buildGroceryList(entries, extraItems, overrides);

  // Saved checks and purchases follow the plan: once no planned meal needs an
  // item, its row goes, so a later meal starts fresh; amounts the meals no
  // longer need are cut back; and checks from before amounts were saved get
  // theirs.
  useEffect(() => {
    if (!loaded || !fresh) return;
    const { set, remove } = tidyChecks(buildGroceryList(entryRows, extraItems, overrides), checkRows);
    if (set.length === 0 && remove.length === 0) return;
    setCheckRows((prev) => {
      const next = { ...prev };
      for (const key of remove) delete next[key];
      for (const { key, covered, bought } of set) next[key] = { core: key, covered, bought, inInventory: false, queued: !!covered && !!prev[key]?.queued };
      return next;
    });
    api
      .tidyGroceryChecked(
        set.map(({ key, covered, bought }) => ({ core: key, covered, bought })),
        remove
      )
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, fresh, entryRows, extraItems, checkRows]);
  // What Inventory already holds is "Already at home", under the list.
  const { toBuy, atHome } = splitAtHome(
    items.filter((i) => !i.removed),
    kitchen,
    checkRows
  );
  // What's left to buy: rows already bought are gone, and a row that needs
  // more than was checked or bought shows only the extra, unchecked.
  const applied = applyChecks(toBuy, checkRows);
  const shoppingItems = applied.items;
  // In the cart: bought ✓ or queued + (the checkbox's second and third steps).
  const checked = applied.checked;
  const queued = applied.queued;
  // What's left to buy, for Compare and the "Split between … Save $X" line,
  // kept the same array while the list doesn't change (pricing it is work).
  const leftKey = JSON.stringify(shoppingItems.filter((i) => !checked[i.key]).map((i) => [i.key, i.name, i.parts, i.customQuantity]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const leftToBuy = useMemo(() => shoppingItems.filter((i) => !checked[i.key]), [leftKey]);
  const storeSplit = useStoreSplit(leftToBuy, deals);
  const boughtCount = applied.bought.length;
  const hiddenKeys = new Set(overrides.filter((o) => o.hidden).map((o) => o.key));
  const removedItems = items.filter((i) => i.removed && !hiddenKeys.has(i.key));

  // Each item's grocery aisle ("Fruits & vegetables", "Pantry", ...) - the
  // same aisles the Flyers page groups by - for the aisle view and the line
  // under each item. Asked for only the items it doesn't know yet.
  useEffect(() => {
    const byCore = new Map(shoppingItems.map((i) => [i.core, i.name]));
    const missing = [...byCore.keys()].filter((core) => !(core in categoryCache));
    if (missing.length === 0) return;
    let cancelled = false;
    api
      .groceryAisles(missing.map((core) => byCore.get(core)))
      .then(({ aisles, byName }) => {
        if (cancelled) return;
        const known = new Set(aisles.map((a) => a.id));
        setAisleOrder(aisles.map((a) => a.id));
        setCategoryCache((prev) => {
          const next = { ...prev };
          for (const core of missing) {
            const id = byName[byCore.get(core)];
            next[core] = known.has(id) ? id : "other";
          }
          return next;
        });
      })
      .catch(() => {
        // Couldn't ask: file them under "Other" rather than wait forever.
        if (cancelled) return;
        setCategoryCache((prev) => ({ ...prev, ...Object.fromEntries(missing.map((core) => [core, prev[core] || "other"])) }));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shoppingItems.map((i) => i.core).sort().join("|")]);
  // The aisle view waits for every item's aisle, so nothing sits under
  // "Other" for a moment and then moves.
  const aislesReady = shoppingItems.every((i) => i.core in categoryCache);

  // Each item's best flyer deal, looked up once per change of list or
  // deals rather than three times per item on every render.
  const itemNamesKey = shoppingItems.map((i) => i.name).join("|");
  const bestDealByName = useMemo(() => {
    const map = new Map();
    for (const name of itemNamesKey ? itemNamesKey.split("|") : []) {
      if (!map.has(name)) map.set(name, findDealsFor(name, deals)[0] || null);
    }
    return map;
  }, [itemNamesKey, deals]);
  const bestDeal = (item) => bestDealByName.get(item.name) ?? null;
  // The flyer deal an item was added from, when it was added from one and the
  // deal is still around (else its best match by name): tapping the row opens
  // it. An item added by hand, or from a recipe, has none.
  const flyerDealFor = (item) => {
    if (!item.dealId) return null;
    return allDeals.find((d) => d.id === item.dealId) || bestDeal(item);
  };

  // The stores the user actually shops at, in the order they first appear in
  // the flyer deals — there's no saved "my stores" list in the
  // schema, so this is derived instead. Falls back to a single default
  // bucket before any deals have ever been uploaded.
  // Your own stores (in your order) plus any store with a flyer deal. Items
  // you haven't filed land in the first flyer store - or, with no flyers,
  // in "Any store" once you've made stores of your own.
  const storeSet = storeSetup(sections, deals);
  const { storeOrder } = storeSet;
  const sectionByName = new Map(sections.map((s) => [s.name, s]));

  // A manual "move to another store" tap always wins once set — otherwise
  // tapping the chip on a sale item would look like it did nothing, since
  // the sale would keep re-claiming the item back every render. Absent an
  // explicit preference, sale beats default store.
  function storeForItem(item, deal) {
    return storeFor(item.core, deal, { ...storeSet, storePrefs });
  }


  function persistStorePrefs(next) {
    setStorePrefs(next);
    try {
      localStorage.setItem(STORE_PREF_KEY, JSON.stringify(next));
    } catch {
      // best-effort
    }
  }

  // Saves the stores in this order. Flyer stores in it become stores of
  // your own (so they keep their place); the virtual "Any store" bucket
  // isn't one.
  async function saveStoreOrder(order) {
    let current = [...sections];
    for (const name of order) {
      if (name === ANY_STORE || current.some((sec) => sec.name === name)) continue;
      current.push(await api.createGrocerySection(name));
    }
    const ordered = order.map((name) => current.find((sec) => sec.name === name)).filter(Boolean);
    const all = [...ordered, ...current.filter((sec) => !ordered.includes(sec))].map((sec, position) => ({ ...sec, position }));
    setSections((prev) =>
      all.map((sec) => ({ ...sec, assignments: prev.find((p) => p.id === sec.id)?.assignments || sec.assignments || [] }))
    );
    await api.reorderGrocerySections(all.map((sec) => sec.id));
    return all;
  }

  // Filing an item under a store saves it for good (by ingredient).
  // A flyer store you haven't made your own yet becomes one on first use -
  // in the place it's shown, so the stores don't jump around.
  async function moveToStore(item, storeName) {
    if (storeForItem(item, bestDeal(item)) === storeName) return;
    if (storeName === ANY_STORE) {
      setSections((prev) => prev.map((s) => ({ ...s, assignments: (s.assignments || []).filter((a) => a.core !== item.core) })));
      await api.unassignFromGrocerySection(item.core);
      return;
    }
    let section = sectionByName.get(storeName);
    if (!section) {
      const all = await saveStoreOrder(storeOrder);
      section = all.find((sec) => sec.name === storeName);
      if (!section) return;
    }
    const core = item.core;
    setSections((prev) =>
      prev.map((s) => ({
        ...s,
        assignments: [
          ...(s.assignments || []).filter((a) => a.core !== core),
          ...(s.id === section.id ? [{ core, sectionId: s.id }] : []),
        ],
      }))
    );
    await api.assignToGrocerySection(section.id, core);
    if (storePrefs[core]) {
      const { [core]: _dropped, ...rest } = storePrefs;
      persistStorePrefs(rest);
    }
  }

  // The deal card's list button. Everything here is already on the list, so
  // it says which store the item is under ("" when none of your own) and
  // "Buy it at Super C instead" files it under the deal's store.
  function listedStoreOf(item) {
    const store = storeForItem(item, bestDeal(item));
    return store && store !== ANY_STORE ? store : "";
  }

  function buyAt(item, store) {
    if (listedStoreOf(item).toLowerCase() === store.toLowerCase()) return;
    moveToStore(item, store).catch(() => {});
  }

  async function addStore(name) {
    const section = await api.createGrocerySection(name);
    setSections((prev) => [...prev, section]);
  }

  async function renameStore(section, name) {
    const saved = await api.renameGrocerySection(section.id, name);
    setSections((prev) => prev.map((s) => (s.id === section.id ? saved : s)));
  }

  // "Use this split" in Compare: file each item under the store the split
  // buys it at (lib/applySplit.js), then show the list By store.
  async function takeSplit(plan, list) {
    try {
      const next = await applySplit(plan, list, sections);
      setSections(next);
      setView("store");
      onToast?.(t("grocery.compare.split.applied", { stores: plan.stores.map((s) => s.store).join(", ") }));
    } catch {
      onToast?.(t("grocery.compare.split.failed"));
    }
  }

  // The split is worth showing on the list when it saves money and the list
  // isn't already sorted that way.
  const splitNudge = (() => {
    const plan = storeSplit?.split;
    if (!plan || !(storeSplit.saving > 0)) return null;
    const byKey = new Map(leftToBuy.map((i) => [i.key, i]));
    const sorted = plan.stores.every((s) =>
      s.rows.every((r) => {
        const item = byKey.get(r.key);
        return !item || storeForItem(item, bestDeal(item)) === s.store;
      }),
    );
    return sorted ? null : { stores: plan.stores.map((s) => s.store), saving: storeSplit.saving };
  })();

  async function removeStore(section) {
    setSections((prev) => prev.filter((s) => s.id !== section.id));
    await api.deleteGrocerySection(section.id);
  }

  const sensors = useReorderSensors();

  // Stores reorder by their middles; an item lands in whichever store the
  // pointer is over.
  function collisionDetection(args) {
    if (args.active.data.current?.type === "store") return closestCenter(args);
    const within = pointerWithin(args);
    return within.length > 0 ? within : rectIntersection(args);
  }

  function handleDragEnd(e) {
    setDraggingItem(null);
    const active = e.active.data.current;
    const over = e.over?.data.current;
    if (!active || !over?.store) return;
    if (active.type === "store") {
      const names = groups.map((g) => g.name);
      const from = names.indexOf(active.store);
      const to = names.indexOf(over.store);
      if (from < 0 || to < 0 || from === to) return;
      const moved = arrayMove(names, from, to);
      // Stores not shown this week keep their place after the ones shown.
      saveStoreOrder([...moved, ...storeOrder.filter((n) => !moved.includes(n))]);
    } else if (active.item) {
      moveToStore(active.item, over.store);
    }
  }

  // One item's saves go out in the order of the taps, and a read of the list
  // waits for them (lib/saveInOrder.js, lib/pendingSaves.js).
  const checkSaves = useRef(null);
  if (!checkSaves.current) checkSaves.current = saveInOrder({ area: GROCERY });

  // Where each row's box is, kept up to date at the tap itself and not only when the screen has
  // been drawn: a second tap that comes before the next draw still reads the step the first one
  // made, so a quick run of taps never loses or repeats one.
  const steps = useRef({});
  steps.current = Object.fromEntries(shoppingItems.map((i) => [i.key, stepOf(i.key, checked, queued)]));
  const latest = useRef({});
  latest.current = { shoppingItems, checkRows, checked, storeMode };

  // What happens around a tap besides the row's own motion: the one toast with Undo, the name
  // chip, the cart's count and the footer's pulse (hooks/useCheckFeedback.js).
  const feedback = useCheckFeedback({
    onToast,
    nameOf: (key) => capitalize(latest.current.shoppingItems.find((i) => i.key === key)?.label ?? ""),
    isChecked: (key) => !!latest.current.checked[key],
  });

  // Optimistic: the box moves at once, then the save goes out after the ones
  // already sent for the same item, so the last tap is what the server keeps,
  // even on a slow phone. If a save fails and no tap came after it, the row goes
  // back to how it was before that tap. A check covers what the row shows now.
  // `rowEl` is the row that was tapped (the chip flies from it); `undo` is the toast's Undo,
  // which puts the item back one step and says nothing more.
  function setStep(key, step, { rowEl = null, undo = false } = {}) {
    const item = latest.current.shoppingItems.find((i) => i.key === key);
    if (!item) return;
    const from = steps.current[key] ?? TO_BUY;
    if (from === step) return;
    steps.current[key] = step;
    const before = latest.current.checkRows[key];
    const covered = step === TO_BUY ? null : checkSnapshot(item);
    const isQueued = step === QUEUED;
    setCheckRows((prev) => setCovered(prev, key, covered, isQueued));
    feedback.stepped({ key, from, to: step, rowEl, store: latest.current.storeMode, undo, undoTo: () => setStep(key, from, { undo: true }) });
    checkSaves.current
      .run(key, () => (covered ? api.checkGroceryItem(key, covered, isQueued) : api.uncheckGroceryItem(key)))
      .then(({ ok, latest: newest }) => {
        if (ok || !newest) return;
        setCheckRows((prev) => {
          const next = { ...prev };
          if (before) next[key] = before;
          else delete next[key];
          return next;
        });
      });
  }

  // A tap of a list row's box: to buy -> bought ✓ -> queued + -> to buy.
  const cycle = (key, rowEl) => setStep(key, nextStep(steps.current[key] ?? TO_BUY), { rowEl });
  // A tap in Store mode: in or out of the cart (to buy <-> bought ✓). What to
  // queue is chosen at the till, in Done shopping's sheet.
  const toggleCart = (key, rowEl) => setStep(key, (steps.current[key] ?? TO_BUY) === TO_BUY ? BOUGHT : TO_BUY, { rowEl });

  // What goes to the confirmation sheet for one grocery item (see
  // inventoryAmount: the recipe quantity, with its unit, unless you set a
  // number that counts things).
  function inventoryDraft(item) {
    const { quantity, unit } = inventoryAmount(item);
    // The name that goes to Inventory is the recipe's own (or the typed one), not the one shown: the
    // matcher reads some French spellings less well than the English (« banane »), so a bought item
    // must not depend on the language of the screen. A name you gave it in Edit item is what you
    // bought, so that one goes instead.
    return { ref: item.key, name: item.customName || item.name, quantity, unit };
  }

  // Everything that sends grocery items to Inventory comes here: a group's
  // "+ Add N to inventory" (its queued items, every row ticked) and "Done
  // shopping" on this page and in Store mode (`cart`: everything in the cart,
  // the queued ones ticked and the bought ones not, so they can still be
  // ticked). It opens the confirmation sheet, and only what's confirmed goes in
  // (with a USDA use-by date, as suggested in the sheet) and leaves the list.
  // Done shopping can be confirmed with nothing ticked ("Done, add nothing"),
  // and once confirmed the rest of the cart leaves the list too, as bought: the
  // shop is over, those just aren't tracked. What was bought is remembered, so a
  // meal added later that needs more shows only the extra, unchecked. A
  // hand-added item that leaves is just deleted. Cancelling leaves the list
  // exactly as it was. Resolves with how many went into Inventory, or null when
  // the list didn't change.
  async function sendToInventory(list, { cart = false } = {}) {
    if (doneShopping.current || list.length === 0 || !onRequestInventoryAdd) return null;
    doneShopping.current = true;
    try {
      const drafts = list.map((item) => ({ ...inventoryDraft(item), ...(cart && !queued[item.key] ? { on: false } : {}) }));
      const added = await onRequestInventoryAdd(drafts, cart ? { confirmNone: t("grocery.doneAddNothing") } : undefined);
      const inInventory = added?.length ? list.filter((i) => added.includes(i.key)) : [];
      const sent = cart && added?.confirmed ? list : inInventory;
      if (sent.length === 0) return null;
      const manualKeys = new Set(sent.filter((i) => i.isManual).map((i) => i.key));
      setCheckRows((prev) => {
        const next = { ...prev };
        for (const item of sent) {
          if (item.isManual) delete next[item.key];
          else next[item.key] = { core: item.key, covered: null, bought: boughtSnapshot(item), inInventory: false };
        }
        return next;
      });
      setExtraItems((prev) => prev.filter((x) => !manualKeys.has(`extra-${x.id}`)));
      await api
        .markGroceryInInventory(sent.map((i) => ({ core: i.key, bought: i.isManual ? null : boughtSnapshot(i) })))
        .catch(() => {});
      // What the sale items bought on this trip saved (the savings total):
      // "You saved $X" when anything did.
      const saved = tripItems(sent, bestDeal, storeForItem);
      if (saved.length) recordTrip(saved)
          .then((trip) => {
            if (!trip) return;
            onHideToast?.();
            setTripSaved(trip);
          }).catch(() => {});
      return inInventory.length;
    } finally {
      doneShopping.current = false;
    }
  }

  const handleDoneShopping = () => sendToInventory(shoppingItems.filter((i) => checked[i.key]), { cart: true });

  // Plain-text copy of what's still to buy, grouped like the list on screen.
  function listAsText() {
    const lines = [t("grocery.shareTitle")];
    for (const group of groups) {
      const open = group.rows.filter((r) => !checked[r.item.key]);
      if (open.length === 0) continue;
      lines.push("", group.label);
      for (const { item } of open) {
        // How many to buy, and what the recipes need with its unit.
        const need = item.isManual ? "" : recipeAmountLabel(item);
        lines.push(`- ${item.label} × ${displayAmount(item)}${need ? ` (${need})` : ""}`);
      }
    }
    return lines.join("\n");
  }

  async function handleShare() {
    const text = listAsText();
    try {
      if (navigator.share) {
        await navigator.share({ title: t("grocery.shareTitle"), text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setShareNote(t("grocery.copied"));
    } catch (err) {
      if (err?.name === "AbortError") return; // closed the share sheet
      setShareNote(t("grocery.shareFailed"));
    }
    setTimeout(() => setShareNote(null), 2500);
  }

  async function handleAddSubmit(e) {
    e.preventDefault();
    const parsed = parseAddInput(addValue);
    if (!parsed || !parsed.name) return;
    const created = await api.addGroceryExtra({ name: parsed.name, quantity: parsed.quantity, unit: null });
    // The server hands back the existing row (quantity merged) for a name
    // already on the list, so replace rather than append.
    setExtraItems((prev) =>
      prev.some((i) => i.id === created.id) ? prev.map((i) => (i.id === created.id ? created : i)) : [...prev, created]
    );
    setAddValue("");
  }

  async function deleteExtraItem(id) {
    setExtraItems((prev) => prev.filter((i) => i.id !== id));
    await api.deleteGroceryExtra(id);
  }

  // Optimistic, like setStep() above: the row changes right away, then the
  // server's answer (or the previous state, on failure) wins.
  async function setOverride(key, patch) {
    const prev = overrides;
    const current = prev.find((o) => o.key === key) || { key, quantity: null, removed: false };
    setOverrides([...prev.filter((o) => o.key !== key), { ...current, ...patch }]);
    try {
      const saved = await api.setGroceryOverride(key, patch);
      setOverrides((now) => [...now.filter((o) => o.key !== key), ...(saved ? [saved] : [])]);
    } catch {
      setOverrides(prev);
    }
  }

  function removeItem(item) {
    if (item.isManual) deleteExtraItem(item.manualId);
    else setOverride(item.key, { removed: true });
  }

  // "Clear" on the removed strip: they stay off the list, just not listed.
  function clearRemoved() {
    for (const item of removedItems) setOverride(item.key, { hidden: true });
  }

  // Builds the groups for whichever view is active. Every row already knows
  // its own store/deal/category, computed once here rather than re-derived
  // per row.
  function buildGroups() {
    const rows = shoppingItems.map((item) => {
      const deal = bestDeal(item);
      return { item, deal, store: storeForItem(item, deal), category: categoryCache[item.core] || null };
    });

    const buckets = new Map();
    let order = [];

    if (view === "store") {
      order = [...storeOrder];
      for (const store of storeOrder) buckets.set(store, []);
      for (const row of rows) {
        if (!buckets.has(row.store)) {
          buckets.set(row.store, []);
          order.push(row.store);
        }
        buckets.get(row.store).push(row);
      }
    } else if (view === "aisle") {
      for (const row of rows) {
        const key = row.category || "other";
        if (!buckets.has(key)) {
          buckets.set(key, []);
          order.push(key);
        }
        buckets.get(key).push(row);
      }
      // Walking order through the store, like the Flyers page.
      const rank = (key) => (aisleOrder.includes(key) ? aisleOrder.indexOf(key) : aisleOrder.length);
      order.sort((a, b) => rank(a) - rank(b) || aisleLabel(a).localeCompare(aisleLabel(b)));
    } else {
      for (const row of rows) {
        const names = row.item.usedIn.length > 0 ? row.item.usedIn : [MANUAL_GROUP_LABEL];
        for (const name of names) {
          if (!buckets.has(name)) {
            buckets.set(name, []);
            order.push(name);
          }
          buckets.get(name).push(row);
        }
      }
      order.sort((a, b) => {
        if (a === MANUAL_GROUP_LABEL) return 1;
        if (b === MANUAL_GROUP_LABEL) return -1;
        return a.localeCompare(b);
      });
    }

    return order
      .filter((key) => buckets.get(key)?.length > 0 || (view === "store" && sectionByName.has(key)))
      .map((key) => {
        const groupRows = buckets.get(key);
        const sales = groupRows.filter((r) => r.deal).length;
        const remaining = groupRows.filter((r) => !checked[r.item.key]).length;
        const label =
          view === "store"
            ? storeLabel(key)
            : view === "aisle"
              ? aisleLabel(key)
              : key === MANUAL_GROUP_LABEL
                ? t("grocery.addedByYou")
                : key;
        const left = t("grocery.groupToBuy", { count: remaining });
        return {
          key,
          name: key,
          label,
          // A checked row never leaves its place: it stays where it is, tinted, until its
          // store's "+ Add to inventory" (or Done shopping) takes it.
          rows: groupRows,
          count: sales ? `${left} · ${t("grocery.groupOnSale", { count: sales })}` : left,
        };
      });
  }

  const groups = buildGroups();
  // Every item in the view is as tall as the one with the longest name.
  const listRef = useRef(null);
  useEqualRowHeight(listRef);
  const storeRows = shoppingItems.map((item) => {
    const deal = bestDeal(item);
    return { item, deal, flyerDeal: flyerDealFor(item), store: storeForItem(item, deal), category: categoryCache[item.core] || null };
  });
  const storesWithItems = storeOrder.filter((st) => storeRows.some((r) => r.store === st));

  // In the cart: every row bought ✓ or queued +, all waiting for "Done shopping".
  const doneCount = shoppingItems.filter((i) => checked[i.key]).length;
  const toSendCount = doneCount;
  // The queued ones: what Done shopping's sheet ticks to begin with.
  const queuedCount = shoppingItems.filter((i) => queued[i.key]).length;
  // Everything on the list is bought: it's empty, and says so.
  const allBought = shoppingItems.length === 0 && boughtCount > 0;
  // Everything's in the cart: the card goes dark even before "Done shopping".
  const allInCart = shoppingItems.length > 0 && shoppingItems.every((i) => checked[i.key]);
  const totalCount = shoppingItems.length;
  // Once everything is bought the card keeps showing the trip: all of them.
  const cartDone = allBought ? boughtCount : doneCount;
  const cartTotal = allBought ? boughtCount : totalCount;
  // The number shown leaves out an item whose chip is still on its way: it counts when the chip lands
  // (README §10). Done shopping and everything else that acts goes by the real cart.
  const flying = allBought ? 0 : shoppingItems.filter((i) => checked[i.key] && feedback.flights[i.key] > 0).length;
  const cartShown = cartDone - flying;
  const pct = cartTotal > 0 ? Math.round((cartShown / cartTotal) * 100) : 0;

  // What each sale item on the list saves, in dollars (lib/savings.js: the one count that
  // Done shopping records and Flyers and Home show), and the list's totals: all of it, and
  // what's already in the cart.
  // Like Done shopping (tripItems), an item counts only while it's filed under its sale's
  // store. On the row the crossed-out price is per the deal's own unit (per lb, per pack),
  // like the sale price beside it; `saved` is for the amount on the list.
  const savingByKey = new Map();
  for (const item of shoppingItems) {
    const deal = bestDeal(item);
    if (!deal || storeForItem(item, deal) !== deal.store) continue;
    const saving = itemSaving(deal, item.needParts ?? item.parts);
    if (!(saving?.saved > 0)) continue;
    const usual = saving.paid > 0 && deal.unitPrice != null ? Math.round(((deal.unitPrice * saving.usual) / saving.paid) * 100) / 100 : null;
    savingByKey.set(item.key, { saved: saving.saved, usual });
  }
  const sumSaved = (items) => {
    let total = 0;
    let saved = 0;
    for (const item of items) {
      const amount = savingByKey.get(item.key)?.saved || 0;
      total += amount;
      if (checked[item.key]) saved += amount;
    }
    return { total, saved };
  };
  const listSavings = { ...sumSaved(shoppingItems), count: savingByKey.size };

  // The sidebar's On sale list: what on this list is on sale, the saving,
  // and when each sale ends (soonest first), so you know what to buy first.
  const onSaleRows = shoppingItems
    .map((item) => ({ item, deal: bestDeal(item) }))
    .filter((r) => r.deal && !checked[r.item.key])
    .map((r) => ({ ...r, saving: dealSavings(r.deal), dollars: savingByKey.get(r.item.key)?.saved || 0, ends: r.deal.validUntil || null }))
    .sort((a, b) => (a.ends || "9999").localeCompare(b.ends || "9999") || b.dollars - a.dollars || (b.saving?.pct ?? 0) - (a.saving?.pct ?? 0));

  const subLabel = t("grocery.subLabel", { count: totalCount - doneCount, sales: onSaleRows.length });

  const phone = useIsPhone();
  // Edit item: the row whose sheet is open (by key, so it reads the row's latest state).
  const [editingKey, setEditingKey] = useState(null);
  const editingItem = editingKey ? shoppingItems.find((i) => i.key === editingKey) ?? null : null;
  // The cart: a bar at the top of the list on a phone (with « Je suis à l'épicerie » in it), and
  // once that bar has scrolled away its docked copy at the bottom (with a shop-icon button): the
  // one thing that floats there. On a computer the card in the side column.
  const [barEl, setBarEl] = useState(null);
  const dockOn = useCartDock(phone ? barEl : null);
  const cartProps = {
    count: cartShown,
    canDone: cartDone > 0,
    pct,
    done: allInCart || allBought,
    allBought,
    queuedCount,
    onDone: handleDoneShopping,
    onStoreMode: totalCount > 0 ? () => setStoreMode(true) : undefined,
    pulse: feedback.pulse,
  };
  const cart = <GroceryCart bar={phone} cartRef={phone ? setBarEl : undefined} {...cartProps} />;

  // One row of a group, the same in every view (only By store's rows drag).
  function renderRow(group, row, Row = GroceryRow) {
    return (
      <Row
        key={`${group.key}-${row.item.key}`}
        item={row.item}
        checked={!!checked[row.item.key]}
        queued={!!queued[row.item.key]}
        onToggle={(rowEl) => cycle(row.item.key, rowEl)}
        deal={row.deal}
        dealStore={view !== "store"}
        flyerDeal={flyerDealFor(row.item)}
        onOpenDeal={(d) => openDealDetail(d, row.item.name, row.item)}
        onDelete={() => removeItem(row.item)}
        onSetQuantity={(quantity) => setOverride(row.item.key, { quantity })}
        onEdit={() => setEditingKey(row.item.key)}
      />
    );
  }

  // Under a group with something queued: the one button that adds those (§2).
  function renderFooter(group) {
    const items = group.rows.map((r) => r.item).filter((item) => queued[item.key]);
    // Always drawn: it opens, rolls and closes on its own (and draws nothing while empty).
    return <GroupFooter items={items} onAdd={() => sendToInventory(items)} />;
  }

  // Already at home and Removed: in the side column under the cart on a computer, under the
  // list on a phone. Already at home is the blue card (blue = Inventory).
  const listExtras = (
    <>
      {/* What your planned meals need that Inventory already holds: folded, with a way to put one back. */}
      <RemovedStrip
        className="riso-grocery-athome"
        label={t("grocery.atHomeLabel")}
        collapsible
        open={phone ? atHomeOpen : !atHomeOpen}
        onToggle={() => setAtHomeOpen((open) => !open)}
        items={atHome.map(({ item, by }) => ({
          key: item.key,
          name: item.label,
          food: { name: item.label, category: by?.category, imageUrl: by?.imageUrl },
          meta: atHomeLine(item, by),
          putBackLabel: t("grocery.putBackOnList"),
          ariaLabel: t("grocery.putBackAria", { name: item.label }),
          onPutBack: () => setOverride(item.key, { keep: true }),
        }))}
      />
      <RemovedStrip
        className="riso-grocery-removed"
        label={t("grocery.removedLabel")}
        items={removedItems.map((item) => ({
          key: item.key,
          name: item.label,
          ariaLabel: t("grocery.putBackAria", { name: item.label }),
          onPutBack: () => setOverride(item.key, { removed: false }),
        }))}
        onClear={clearRemoved}
        clearLabel={t("grocery.clear")}
      />
    </>
  );

  // The soonest sale on the list to end, when it ends within 3 days: pink in Cost and savings.
  const soonest = onSaleRows.find((r) => r.ends && daysUntilKey(r.ends) <= 3 && daysUntilKey(r.ends) >= 0);
  const endingSoon = soonest ? { name: capitalize(soonest.item.label), ends: endsLabel(soonest.ends, daysUntilKey(soonest.ends)) } : null;

  return (
    <div className="riso-theme riso-grocery" data-theme="light">
      <div className="riso-grocery-header">
        <div className="riso-grocery-title-block">
          <div className="riso-eyebrow">{subLabel}</div>
          <h1 className="riso-grocery-title">
            {t("grocery.title")} <span className="accent">{t("grocery.titleAccent")}</span>
          </h1>
        </div>
        <Segmented options={VIEWS} value={view} onChange={setView} />
        <div className="riso-grocery-share-wrap">
          <button
            type="button"
            className="riso-grocery-share"
            onClick={handleShare}
            disabled={totalCount - doneCount === 0}
            title={t("grocery.shareHint")}
          >
            {t("grocery.share")}
          </button>
          {shareNote && (
            <span className="riso-grocery-share-note" role="status">
              {shareNote}
            </span>
          )}
        </div>
      </div>

      <div className="riso-grocery-body">
        <div className="riso-grocery-main" ref={listRef}>
          {view === "store" && (
            <HintStrip userId={user.id} screenKey="grocery-v2" title={t("grocery.hint.title")}>
              <GroceryHowItWorks />
            </HintStrip>
          )}

          {phone && cart}

          <form className="riso-grocery-add" onSubmit={handleAddSubmit}>
            <input
              type="text"
              placeholder={t("grocery.addPlaceholder")}
              value={addValue}
              onChange={(e) => setAddValue(e.target.value)}
            />
            <button type="submit" className="riso-grocery-add-btn">
              {t("grocery.add")}
            </button>
          </form>

          {view === "compare" && (
            <button type="button" className="riso-cost-back" onClick={() => setView("store")}>
              ‹ {t("grocery.cost.back")}
            </button>
          )}

          {!ready || (view === "aisle" && !aislesReady) ? (
            <div className="riso-grocery-loading" aria-busy="true" aria-label={t("grocery.loading")}>
              {[0, 1, 2].map((i) => (
                <div key={i} className="riso-grocery-loading-row" />
              ))}
            </div>
          ) : entries.length === 0 && extraItems.length === 0 && sections.length === 0 ? (
            <p className="riso-empty">{t("grocery.nothingPlanned")}</p>
          ) : groups.length === 0 ? (
            <p className="riso-empty">{allBought ? t("grocery.groceriesDone") : t("grocery.nothingToBuy")}</p>
          ) : view === "compare" ? (
            <StoreCompare items={leftToBuy} deals={deals} onUseSplit={takeSplit} storeOf={listedStoreOf} onBuyAt={buyAt} />
          ) : view === "store" ? (
            <DndContext
              sensors={sensors}
              collisionDetection={collisionDetection}
              onDragStart={(e) => setDraggingItem(e.active.data.current?.type === "item" ? e.active.data.current.item : null)}
              onDragCancel={() => setDraggingItem(null)}
              onDragEnd={handleDragEnd}
            >
              <ReorderList ids={groups.map((g) => `store:${g.name}`)}>
                {groups.map((group) => {
                  const section = sectionByName.get(group.name);
                  return (
                    <StoreGroup key={group.key} storeName={group.name} className="riso-group">
                      {({ grip }) => (
                        <>
                          <GroupHead
                            group={group}
                            section={section}
                            onRename={(name) => renameStore(section, name)}
                            onRemove={() => removeStore(section)}
                            grip={grip}
                          />
                          {group.rows.length === 0 && <p className="riso-group-empty">{t("grocery.dragHere")}</p>}
                          {group.rows.map((row) => renderRow(group, row, DraggableGroceryRow))}
                          {renderFooter(group)}
                        </>
                      )}
                    </StoreGroup>
                  );
                })}
              </ReorderList>
              <AddStoreForm onAdd={addStore} />
              <DragOverlay dropAnimation={null}>
                {draggingItem && <div className="riso-grocery-drag-chip">{draggingItem.label}</div>}
              </DragOverlay>
            </DndContext>
          ) : (
            groups.map((group) => (
              <section key={group.key} className="riso-group">
                {/* By recipe: the recipe's name opens its card. */}
                <GroupHead
                  group={group}
                  onOpenName={view === "recipe" && group.name !== MANUAL_GROUP_LABEL && onOpenRecipe ? () => onOpenRecipe(group.name) : null}
                />
                {group.rows.map((row) => renderRow(group, row))}
                {renderFooter(group)}
              </section>
            ))
          )}

          {phone && listExtras}
        </div>

        {!phone && (
          <aside className="riso-grocery-aside">
            {cart}
            {listExtras}
          </aside>
        )}
      </div>

      {ready && view !== "compare" && leftToBuy.length > 0 && (
        <GroceryCost
          split={storeSplit}
          count={leftToBuy.length}
          savings={listSavings}
          endingSoon={endingSoon}
          nudge={!!splitNudge}
          onUseSplit={storeSplit?.split ? () => takeSplit(storeSplit.split, storeSplit.list) : undefined}
          onSeeAll={() => {
            setView("compare");
            window.scrollTo({ top: 0 }); // the comparison starts at the top, with Back to the list
          }}
        />
      )}
      {phone && <GroceryCart dock on={dockOn} {...cartProps} />}
      {storeMode && (
        <StoreMode
          flights={feedback.flights}
          pulse={feedback.pulse}
          rows={storeRows}
          stores={storesWithItems.length > 0 ? storesWithItems : storeOrder}
          checked={checked}
          queued={queued}
          onToggle={toggleCart}
          onDone={handleDoneShopping}
          onClose={() => setStoreMode(false)}
          storeLabel={storeLabel}
          aisleLabel={aisleLabel}
          aisleOrder={aisleOrder}
          sendCount={toSendCount}
          moveTargets={storeOrder}
          onMove={moveToStore}
          onToast={onToast}
        />
      )}
      {editingItem && (
        <GroceryEditSheet
          key={editingItem.key}
          item={editingItem}
          isPhone={phone}
          onClose={() => setEditingKey(null)}
          onSave={(patch) => {
            setOverride(editingItem.key, patch);
            setEditingKey(null);
          }}
        />
      )}
      {tripSaved && <SavingsTripSheet trip={tripSaved} onClose={() => setTripSaved(null)} />}
      {openDeal && (
        <DealDetailModal
          deal={{ ...openDeal.deal, isWatching: watchlist.has((openDeal.deal.matchName || openDeal.deal.item).trim().toLowerCase()) }}
          others={findDealsFor(openDeal.name, deals).filter((d) => d.id !== openDeal.deal.id)}
          onClose={() => setOpenDeal(null)}
          onToggleWatch={() => toggleWatch(openDeal.deal)}
          onOpenOther={(o) => openDealDetail(o, openDeal.name, openDeal.item)}
          listedAt={openDeal.item ? listedStoreOf(openDeal.item) : undefined}
          onList={
            openDeal.item && listedStoreOf(openDeal.item).toLowerCase() !== openDeal.deal.store.toLowerCase()
              ? () => buyAt(openDeal.item, openDeal.deal.store)
              : undefined
          }
          onOpenCirculaires={onOpenFlyerDeal ? () => onOpenFlyerDeal(openDeal.deal) : undefined}
        />
      )}
    </div>
  );
}
