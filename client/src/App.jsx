import { clearDeals, useDeals } from "./lib/dealsStore.js";
import { useFinder } from "./hooks/useFinder.js";
import { useShowSales } from "./hooks/useShowSales.js";
import { clearGroceryShared } from "./lib/groceryCache.js";
import { markGroceryOpened } from "./lib/gettingStarted.js";
import { scrollPageToTop } from "./lib/pageScroll.js";
import { isNewFromFriend, listenToAlerts, recipeOpened, syncAlerts, turnOffAlerts, waitingRecipe } from "./lib/alerts.js";
import { addMissingRecipes, addRecipe, clearRecipes, hideRecipe, loadRecipes, saveRecipe, showRecipe, useLiveEntries, useRecipeStore } from "./lib/recipeStore.js";
import { HELD_DRAG, useDragTouchGuard } from "./hooks/useHeldDrag.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import { getEventCoordinates } from "@dnd-kit/utilities";
import { api } from "./api.js";
import { dict, t } from "./i18n/index.js";
import { formatList } from "./i18n/format.js";
import { LanguageSwitch, Switch } from "./components/RisoControls.jsx";
import { AboutYouAsk, AboutYouSheet } from "./components/AboutYou.jsx";
import { FaceInside, MyPhotoContext, firstLetter } from "./components/ProfileFace.jsx";
import { ProfilePhotoSheet } from "./components/ProfilePhotoSheet.jsx";
import { StatsIcon } from "./components/StatsIcons.jsx";
import { currentWeekStart, isPastDay, shiftWeek, toDateKey } from "./lib/dates.js";
import { preparedMatches } from "./lib/preparedRecipes.js";
import { buildGroceryList, capitalize } from "./lib/groceryList.js";
import { ingredientName } from "./lib/ingredientDisplay.js";
import { coresOnGroceryList, groceryCore, newGroceryItemCount, removedRecipeRows } from "./lib/groceryDedupe.js";
import { Help } from "./components/Help.jsx";
import { Admin } from "./components/Admin.jsx";
import { AdminDatabase } from "./components/AdminDatabase.jsx";
import { Stats } from "./components/Stats.jsx";
import { Family } from "./components/Family.jsx";
import { FeedbackInbox } from "./components/FeedbackInbox.jsx";
import { FeedbackContext, FeedbackForm, ReportProblemLink } from "./components/Feedback.jsx";
import { ADMIN_TABS, adminTabFor, pathForTab } from "./lib/admin.js";
import { setUsageSharing, track } from "./lib/usage.js";
import { ERROR_LABELS, setCurrentPage } from "./lib/feedback.js";
import { noteStep, setOpenRecipe, startTrail } from "./lib/feedbackTrail.js";
import { Home } from "./components/Home.jsx";
import { RecipeEditor } from "./components/RecipeEditor.jsx";
import { AlertsPage, NewDot } from "./components/Alerts.jsx";
import { Recipes, TAB_KEY as RECIPES_TAB_KEY } from "./components/Recipes.jsx";
import { RecipeDetailModal } from "./components/RecipeDetailModal.jsx";
import { Planner } from "./components/Planner.jsx";
import { Toast } from "./components/Toast.jsx";
import { ConfirmDialog } from "./components/ConfirmDialog.jsx";
import { ExamplesBanner } from "./components/ExamplesBanner.jsx";
import { useExamples } from "./hooks/useExamples.js";
import { SlotPicker } from "./components/SlotPicker.jsx";
import { weekendFrom } from "./lib/weekend.js";
import { useIsPhone } from "./hooks/useIsPhone.js";
import { useHeaderTightness } from "./hooks/useHeaderTightness.js";
import { entriesOnDay, findNextEmptySlot, isCustomNote, slotLabel } from "./lib/plannerSlots.js";
import { GroceryList } from "./components/GroceryList.jsx";
import { FlyerDeals } from "./components/FlyerDeals.jsx";
import { Makeable } from "./components/Makeable.jsx";
import { Inventory, InventoryDragPreview, SHELF_DRAG, orderedSections, shelfOptions } from "./components/Inventory.jsx";
import { keptThere, placeOnShelf, shelfSetOf } from "./lib/shelves.js";
import { GripAwarePointerSensor, sectionCollision } from "./components/ReorderSections.jsx";
import { InventoryConfirmSheet } from "./components/InventoryConfirm.jsx";
import { InventoryLinksContext } from "./components/InventoryLinks.js";
import { createNameSaver } from "./lib/nameSaves.js";
import { createLinkSaver } from "./lib/linkSaves.js";
import { CookedViewHost } from "./components/CookedView.jsx";
import { mealTitle } from "./lib/leftovers.js";
import { isPreparedMeal } from "./lib/mealItem.js";
import { linkedMeal } from "./lib/linkedMeal.js";
import { StoreConfetti } from "./components/StoreModeParts.jsx";
import { TRASH_ID } from "./components/TrashZone.jsx";
import { PRIVACY_PATH } from "./components/PrivacyPage.jsx";
import { FriendsPage } from "./components/FriendsPage.jsx";
import { SHARE_SAVED_KEY } from "./components/SharePage.jsx";
import { FirstOpen } from "./components/FirstOpen.jsx";
import { greetName } from "./lib/greetName.js";
import { isPlate } from "./lib/mealMaker.js";
import { StillGood } from "./components/StillGood.jsx";
import { BinNight } from "./components/BinNight.jsx";
import { binNightRows, binsTomorrow, lastShown, rememberShown, shownToday } from "./lib/binNight.js";
import { withFix } from "./lib/binRules.js";
import { PickupDays } from "./components/PickupDays.jsx";
import { EXTRA_DAYS, askedToday, itemsToCheck, rememberAsked } from "./lib/stillGood.js";
import { dateFromDays } from "./lib/inventoryForm.js";

// The planned meals in `rows` (as the server sent them) without those in `gone`. The meals
// the handlers work from are read through the recipe store, so they are matched by id, not
// as the same objects.
const without = (rows, gone) => rows.filter((e) => !gone.some((g) => g.id === e.id));

// Rendered inside <DragOverlay> — a floating copy that actually follows the
// cursor, independent of wherever the real (now-dimmed) source element sits.
// Without this, dnd-kit still tracks the drag internally and drop zones
// still light up correctly, but nothing visibly moves with the pointer —
// which reads as "it doesn't drag, it just highlights where I'm dropping."
function DragPreview({ active, copy = false }) {
  const recipe = active?.data.current?.recipe;
  const ingredientCore = active?.data.current?.ingredientCore;
  const inventoryItem = active?.data.current?.inventoryItem;

  // A grocery item carried in Store mode.
  const storeDrag = active?.data.current?.storeDrag;
  if (storeDrag) {
    return <div className="drag-preview-chip store-drag-chip">{storeDrag.name}</div>;
  }

  if (recipe && (active.data.current?.entryId || active.data.current?.fromTray)) {
    if (recipe.isPlaceholder) {
      return (
        <div className="riso-theme riso-planner-drag-preview note">
          <span className="riso-planner-note-label">{t("app.dragNote")}</span>
          <span className="riso-planner-note-text">
            {recipe.title === "No meal planned" ? t("app.skipped") : recipe.title}
          </span>
        </div>
      );
    }
    return (
      <div className={`riso-theme riso-planner-drag-preview${copy ? " copy" : ""}`}>
        {recipe.photoUrl ? <img src={recipe.photoUrl} alt="" /> : <span className="photo-placeholder" />}
        <span className="riso-planner-drag-preview-name">{recipe.title}</span>
      </div>
    );
  }

  if (recipe) {
    return (
      <div className="card meal-card compact drag-preview">
        {recipe.photoUrl ? (
          <img className="meal-card-photo" src={recipe.photoUrl} alt="" />
        ) : (
          <div className="meal-card-photo placeholder">{t("app.noPhoto")}</div>
        )}
        <div className="meal-card-body">
          <p className="meal-card-title">{recipe.title}</p>
        </div>
      </div>
    );
  }

  if (ingredientCore) {
    return <div className="drag-preview-chip">{capitalize(ingredientCore)}</div>;
  }

  if (inventoryItem) {
    return <InventoryDragPreview item={inventoryItem} view={active.data.current?.inventoryView} recipe={active.data.current?.inventoryRecipe} />;
  }

  return null;
}

// Only a drop target actually visible under the pointer counts. dnd-kit's
// default (largest overlap with the dragged box) picked the wrong slot for
// anything wider than a slot, and a plain point-in-rect test still "hits"
// targets clipped out of view: the Planner's Saturday/Sunday slots sit under
// the tray, so starting a drag there made them the target, dnd-kit
// auto-scrolled the board toward the weekend, and the drop landed two days
// off. elementsFromPoint skips clipped content. Sortable lists keep the
// overlap fallback so the preview doesn't flicker in the gaps between items.
function collisionDetection(args) {
  const { pointerCoordinates, droppableContainers, active } = args;
  // An Inventory shelf carried by its grip is over the shelf under the pointer
  // (the shared reorder piece, as Grocery's stores).
  if (active.data.current?.type === SHELF_DRAG) return sectionCollision(args, SHELF_DRAG);
  if (pointerCoordinates) {
    const under = document.elementsFromPoint(pointerCoordinates.x, pointerCoordinates.y);
    const visible = droppableContainers.filter(
      (c) => c.node.current && under.some((el) => c.node.current.contains(el))
    );
    // A grocery item carried in Store mode lands on whatever is on top under the
    // finger: a store's sticky sticker stays over the rows of the next store.
    if (active.data.current?.storeDrag) {
      for (const el of under) {
        const top = visible.find((c) => c.node.current.contains(el));
        if (top) return [{ id: top.id, data: { droppableContainer: top } }];
      }
      return [];
    }
    const hits = pointerWithin({ ...args, droppableContainers: visible });
    if (hits.length > 0 || !active.data.current?.sortable) return hits;
  }
  return rectIntersection(args);
}

// The grocery item carried in Store mode is a small chip, held just above the
// finger (the overlay is as wide as the row it came from, so it would otherwise
// slide off the screen as the finger moves).
function centreAboveFinger({ activatorEvent, draggingNodeRect, transform }) {
  const start = activatorEvent && getEventCoordinates(activatorEvent);
  if (!start || !draggingNodeRect) return transform;
  return {
    ...transform,
    x: transform.x + start.x - draggingNodeRect.left - draggingNodeRect.width / 2,
    y: transform.y + start.y - draggingNodeRect.top - draggingNodeRect.height / 2 - 44,
  };
}

// The page a recipe card was opened over, for its "← Planner" (the card opens
// over the page you are on and closes back to it).
const PAGE_LABELS = {
  home: "app.nav.home",
  collection: "app.nav.recipes",
  planner: "app.nav.planner",
  makeable: "app.nav.makeable",
  grocery: "app.nav.grocery",
  flyers: "app.nav.flyers",
  inventory: "app.nav.inventory",
  help: "app.help",
};
function pageLabel(tab) {
  return t(PAGE_LABELS[tab] || "app.nav.recipes");
}

const AWAY_MS = 60 * 1000; // away from the app this long: what friends sent is read again on return

export default function App({ user, onLogout }) {
  // "home" | "collection" | "planner" | ... | "help", "admin", "database", "feedbackInbox" and
  // "stats" (not in the nav: opened from the account area). The admin pages are the
  // only ones with their own address (/admin, /admin/database, /admin/feedback, /admin/stats), so
  // opening that address opens the page.
  // A share link just saved (components/SharePage.jsx) opens on Recipes, where the copy waits.
  const [shareSaved] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SHARE_SAVED_KEY) || "null");
      sessionStorage.removeItem(SHARE_SAVED_KEY);
      return saved;
    } catch {
      return null;
    }
  });
  // A tapped alert opens the app on its recipe, over Recipes' From friends (lib/alerts.js).
  const [alertRecipe] = useState(() => {
    const id = waitingRecipe();
    if (id) sessionStorage.setItem(RECIPES_TAB_KEY, "friends");
    return id;
  });
  const [tab, setTab] = useState(() => adminTabFor(window.location.pathname) ?? (alertRecipe || shareSaved?.kind === "recipe" || shareSaved?.kind === "group" ? "collection" : "home"));
  useEffect(() => {
    if (!shareSaved) return;
    const name = shareSaved.name || t("sharing.someone");
    if (shareSaved.kind === "group") showToast(t("sharing.groups.joined", { group: shareSaved.group || t("sharing.groups.someGroup") }));
    else showToast(t(shareSaved.kind === "recipe" ? "sharing.savedToast" : "sharing.savedFriendToast", { name }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const isPhone = useIsPhone();
  const { recipes } = useRecipeStore();
  const friendNews = recipes.some(isNewFromFriend); // the dot on Recipes
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const avatarRef = useRef(null);
  const headerRef = useRef(null);
  // On a computer the header tightens, as far as it takes, to stay on one row
  // with the logo, the tabs, FR | EN and the avatar. The key is what changes
  // how wide the tabs are.
  const headerLevel = useHeaderTightness(headerRef, {
    enabled: !isPhone,
    resetKey: `${t("app.nav.planner")}${friendNews ? " •" : ""}`,
  });
  useEffect(() => {
    if (!avatarMenuOpen) return undefined;
    const close = (event) => {
      if (!avatarRef.current?.contains(event.target)) setAvatarMenuOpen(false);
    };
    const onKey = (event) => event.key === "Escape" && setAvatarMenuOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [avatarMenuOpen]);
  // The address follows the admin pages: /admin, /admin/database, /admin/feedback or /admin/stats
  // while one is open, / otherwise. Back and Forward move between them.
  const isAdminTab = (name) => ADMIN_TABS.includes(name);
  useEffect(() => {
    if (adminTabFor(window.location.pathname) !== (isAdminTab(tab) ? tab : null)) {
      window.history.pushState(null, "", pathForTab(tab));
    }
  }, [tab]);
  // Home's Getting started card ticks "Open your grocery list" once the Grocery tab has been opened.
  useEffect(() => {
    if (tab === "grocery") markGroceryOpened(user.id);
  }, [tab, user.id]);
  // The crash screen (which draws when this component has stopped) reports this page.
  useEffect(() => {
    setCurrentPage(tab);
    noteStep({ kind: "page", page: tab });
  }, [tab]);
  // The last few minutes of this visit, kept in this tab for a feedback (lib/feedbackTrail.js).
  useEffect(() => startTrail(), []);
  // Usage events (lib/usage.js), only for an account that shares its usage: the app
  // opening once, and each page opened.
  const [sharingUsage, setSharingUsage] = useState(Boolean(user.shareUsage));
  const [friendsTab, setFriendsTab] = useState(user.friendsTab !== false); // Recipes' From friends while empty
  useEffect(() => {
    track("app_opened", isPhone ? "phone" : "computer", {
      width: window.innerWidth,
      standalone: Boolean(window.matchMedia?.("(display-mode: standalone)").matches),
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => track("screen_view", isAdminTab(tab) ? "admin" : tab), [tab]);
  // One rule for where a page starts: whatever changed the page (a header tab, the app name,
  // Back and Forward, a link on another page), the new one opens at its top and Home on its
  // first screen, before it is drawn. A link that opens a page at a given spot (a deal on
  // Flyers, Plan around this) scrolls there itself once the page is up, after this.
  useLayoutEffect(() => {
    scrollPageToTop();
  }, [tab]);
  useEffect(() => {
    const onPop = () => {
      const adminTab = adminTabFor(window.location.pathname);
      if (adminTab) setTab(adminTab);
      else setTab((current) => (isAdminTab(current) ? "home" : current));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // The phone nav is a horizontally scrolling pill row - keep the active pill
  // on screen when the tab changes from elsewhere (e.g. Home's "Open list →").
  useEffect(() => {
    document.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);
  // Every recipe lives in the recipe store (lib/recipeStore.js). The planned meals below are
  // kept as the server sent them (`plannerRows`, `upcomingRows`) and read through the store
  // (`plannerEntries`, `upcomingEntries`), so a meal always shows its recipe as it is now.
  // The recipes the pages offer: the meal maker's plates (lib/mealMaker.js isPlate) are planned like
  // any recipe but are not recipes to find, suggest or list, so Recipes, Makeable, Home, Flyers and
  // Inventory never see them (a planned plate still shows on its slot, through the recipe store).
  const shownRecipes = useMemo(() => recipes.filter((r) => !isPlate(r)), [recipes]);
  const [plannerRows, setPlannerRows] = useState([]);
  const plannerEntries = useLiveEntries(plannerRows);
  const [weekStart, setWeekStart] = useState(currentWeekStart()); // Monday, "YYYY-MM-DD" — which week the Planner and Grocery List tabs are showing
  // The recipe card open over the page (components/RecipeDetailModal.jsx, one for
  // every page): { id, from } (`from` is the box of the card it grows out of) or null.
  const [openCard, setOpenCard] = useState(() => (alertRecipe ? { id: alertRecipe, from: null } : null));
  useEffect(() => setOpenRecipe(openCard?.id ?? null), [openCard]);
  const cardRecipe = openCard ? recipes.find((r) => r.id === openCard.id) || null : null;
  // The shared slot picker: { recipe } while it is open.
  const [pickerFor, setPickerFor] = useState(null);
  const [plannerMainId, setPlannerMainId] = useState(null); // a recipe to open the Planner's finder on as its Main meal ("Plan around this")
  const [plannerTarget, setPlannerTarget] = useState(null); // the slot the finder is adding to { dayOfWeek, mealType }
  // The Planner's weekend ({ on, days, eve }; days 0 = Monday), saved with the
  // account so every device shows the same.
  const [weekend, setWeekend] = useState(() => weekendFrom(user));
  const [toast, setToast] = useState(null); // { id, message, undo? } the one toast (with Undo) at the bottom of every page
  // The finished view ("I cooked this"): { key, recipe, servings, entry?, variant, onBackToStep1?, onExitCook? } while open.
  const [cookedOpen, setCookedOpen] = useState(null);
  const [burst, setBurst] = useState(null); // the confetti after "Back to the app": a timestamp while it plays
  const [pantryInventory, setPantryInventory] = useState([]);
  // Recipes and Inventory have both arrived: until then an empty list only means "not loaded yet".
  const [kitchenLoaded, setKitchenLoaded] = useState(false);
  const [pantryLocations, setPantryLocations] = useState([]); // user-added storage sections beyond Fridge/Pantry/Freezer
  const [inventoryLayout, setInventoryLayout] = useState([]); // section order/size/built-in names (InventorySectionLayout)
  // What is on hand, for every page that says what you have of a recipe
  // (lib/inventoryMatch.js recipeHave and ingredientHave): one object, so they all agree.
  const kitchen = useMemo(() => ({ inventory: pantryInventory }), [pantryInventory]);
  // The names Matt taught the matcher (lib/inventoryLinks.js is the list every page
  // reads, through the one matcher). The « Je l'ai comme… » link that taught them is gone
  // (Dec 21 2026); the names already taught still count and can be removed, with an Undo
  // that teaches them again. When they change, Inventory is handed on as a new array so
  // every page asks the matcher again. Only an admin sees them (`user.isAdmin`): every
  // place that shows them reads InventoryLinksContext, which is null for anyone else.
  const toastLatest = useRef(null);
  const linkSaverRef = useRef(null);
  if (!linkSaverRef.current) {
    linkSaverRef.current = createLinkSaver({
      api,
      onChange: () => setPantryInventory((prev) => [...prev]),
      onFailed: (what) => toastLatest.current?.(t(what === "teach" ? "links.saveFailed" : "links.removeFailed")),
    });
  }
  const linkSaver = linkSaverRef.current;
  // Matt's changes to the ingredient names (lib/ingredientList.js holds them; the display, the
  // Inventory matcher and the recipe search read them; the saver keeps the list and saves it in
  // order). Every account loads the list; only an admin can change it, from the Admin page's
  // Ingredient names card.
  const nameSaverRef = useRef(null);
  if (!nameSaverRef.current) {
    nameSaverRef.current = createNameSaver({
      api,
      onFailed: (what) => toastLatest.current?.(t(what === "save" ? "admin.names.saveFailed" : "admin.names.removeFailed")),
      // The Inventory matcher reads these names too: hand Inventory on as a new array so every page
      // asks it again, the way it does after a taught name.
      onChange: () => setPantryInventory((prev) => [...prev]),
    });
  }
  const nameSaver = nameSaverRef.current;
  toastLatest.current = showToast;
  // The account's examples (server lib/examples.js): what the banner and the sheets say, which sheet is
  // open ("remove" | "add"), and a counter that remounts Home (it reads its own data) after a change.
  const examples = useExamples();
  const [examplesAsk, setExamplesAsk] = useState(null);
  const [homeKey, setHomeKey] = useState(0);
  // While examples remain, opening a page reads what it shows again: planning, cooking, moving or
  // editing an example makes it the person's (the server takes the mark off in that save), and its
  // « Exemple » tag and the count in the banner must follow without a reload. Nothing runs once the
  // account has no example left.
  const examplesLeft = examples.info?.counts.total > 0;
  useEffect(() => {
    if (!examplesLeft) return;
    examples.refresh();
    if (tab === "collection") api.listRecipes().then(loadRecipes).catch(() => {});
    if (tab === "planner") api.listPlanner(weekStart).then(setPlannerRows).catch(() => {});
    if (tab === "inventory") api.listPantryInventory().then(setPantryInventory).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  const [loadError, setLoadError] = useState(false);
  const [recipeSearch, setRecipeSearch] = useState("");
  const [recipeFilter, setRecipeFilter] = useState("all");
  // The Flyers deal to open as soon as that page shows ("Open the flyer" on
  // Home's Proteins on sale); Flyers clears it once it has taken it.
  const [flyerDealId, setFlyerDealId] = useState(null);
  const [recipeProtein, setRecipeProtein] = useState(null); // a protein id (see lib/proteins.js) or null
  // The recipe editor on the Recipes tab: { recipe } to edit one (full page),
  // { recipe: null } for a new one (a pop-up over the Recipes page), null
  // when closed.
  const [recipeEditor, setRecipeEditor] = useState(null);
  const editorDirty = useRef(false);
  const [upcomingTick, setUpcomingTick] = useState(0); // bumped when the plan changes in a week that is not on screen
  const makeableFinder = useFinder(); // the Makeable page's search and filters; kept here so they stay when you leave the page and come back
  const [makeableSales, toggleMakeableSales] = useShowSales();
  const { deals } = useDeals();
  const [upcomingRows, setUpcomingRows] = useState([]); // every planned meal from today onward, across weeks: what the grocery list is built from
  const upcomingEntries = useLiveEntries(upcomingRows);
  // This week's meals and every one from today on: the recipe card's "Planned
  // Wednesday" and "Use soon!".
  const allPlanned = useMemo(() => [...plannerEntries, ...upcomingEntries], [plannerEntries, upcomingEntries]);
  const [plannerExtraItems, setPlannerExtraItems] = useState([]); // manually-added grocery items
  const [groceryOverrides, setGroceryOverrides] = useState([]); // removed rows / own quantities (GroceryItemOverride)
  const [isDragActive, setIsDragActive] = useState(false);
  const [activeDragItem, setActiveDragItem] = useState(null); // the dnd-kit `active` object for whatever's currently being dragged, for <DragOverlay>
  // Which droppable id a drag is currently hovering, tracked only to drive
  // the Imported -> Cookbook live-reflow preview below (dnd-kit's own
  // useSortable already handles reflow for same-grid drags on its own).
  const [dragOverId, setDragOverId] = useState(null);

  // Option (Mac) / Alt (Windows) held while a planned recipe is dragged: the drop makes
  // a leftover copy in the target slot instead of moving the card. `optionHeld` is
  // read at the drop (a ref, so it is never stale); `copyDrag` only drives the "+"
  // cursor and badge while it is held.
  const optionHeld = useRef(false);
  const [copyDrag, setCopyDrag] = useState(false);

  // A finger that has held still long enough to pick something up must carry it
  // without the page scrolling under it: once a drag is live, touch moves are not
  // handed to the browser's scroll (which would cancel the drag). Before the drag
  // starts a touch scrolls the page as usual. The listener is always on (and
  // reads a ref) so it is already in place for the very first move.
  const dragLive = useDragTouchGuard();
  const draggingPlannedRecipe = !!activeDragItem?.data.current?.entryId;
  useEffect(() => {
    if (!isDragActive) {
      optionHeld.current = false;
      setCopyDrag(false);
      return undefined;
    }
    const sync = (held) => {
      optionHeld.current = held;
      setCopyDrag(held && draggingPlannedRecipe);
    };
    const onKey = (e) => {
      if (e.key !== "Alt") return;
      e.preventDefault(); // letting go of Alt must not focus the browser's menu bar
      sync(e.type === "keydown");
    };
    const onPointer = (e) => sync(e.altKey);
    const onBlur = () => sync(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("pointermove", onPointer);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("blur", onBlur);
    };
  }, [isDragActive, draggingPlannedRecipe]);
  useEffect(() => {
    document.body.classList.toggle("riso-copy-drag", copyDrag);
    return () => document.body.classList.remove("riso-copy-drag");
  }, [copyDrag]);

  // A distance-based activation constraint (start dragging after 8px of
  // movement) is fine for a mouse, but on a touchscreen it means any quick
  // vertical swipe to scroll the page — which is also "more than 8px of
  // movement" — gets grabbed as a drag instead. A delay-based constraint
  // fixes this the way most touch apps handle reorderable lists: the
  // gesture only becomes a drag if the finger stays roughly still for a
  // moment first; a swipe that starts moving right away is left alone and
  // scrolls normally. This is dnd-kit's own documented fix for exactly
  // this conflict.
  // One sensor for everything: a card, an item or a recipe is picked up after
  // that still hold. A press that starts on a ⠿ grip (a shelf on Inventory) is
  // picked up the grip's way, as on Grocery (ReorderSections.jsx).
  const sensors = useSensors(
    useSensor(GripAwarePointerSensor, { activationConstraint: HELD_DRAG })
  );

  // Loads everything the app needs on first render. Tracked with
  // Promise.allSettled (rather than each call swallowing its own error)
  // so a single failure - a Render cold-start timeout, a network blip - is
  // surfaced with a retry instead of just leaving the app silently empty.
  function loadInitialData() {
    setLoadError(false);
    const recipesIn = api.listRecipes().then(loadRecipes);
    const inventoryIn = api.listPantryInventory().then((items) => {
      setPantryInventory(items);
      openStillGood(items);
    });
    // A failed load leaves this off; the retry comes back through here.
    Promise.all([recipesIn, inventoryIn]).then(() => setKitchenLoaded(true)).catch(() => {});
    Promise.allSettled([
      recipesIn,
      inventoryIn,
      api.listPantryLocations().then(setPantryLocations),
      api.getInventoryLayout().then(setInventoryLayout),
      api.listInventoryLinks().then(linkSaver.load),
    ]).then((results) => {
      if (results.some((r) => r.status === "rejected")) setLoadError(true);
    });
    // Not part of the check above: if the changes to the names can't be read, the built-in names
    // are still right, so the app opens without them rather than asking to try again.
    api.listIngredientNames().then(nameSaver.load).catch(() => {});
  }

  useEffect(() => {
    loadInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Alerts (lib/alerts.js): one tapped while the app is open shows its recipe; one that arrives brings
  // the recipe in, so the dot shows without a reload. So does coming back to the app after a while:
  // on a Home Screen it stays open for days.
  const [recipesKey, setRecipesKey] = useState(0); // Recipes drawn again, on From friends
  useEffect(() => {
    recipeOpened();
    syncAlerts(user.id).catch(() => {});
    const refresh = () => api.listRecipes().then(addMissingRecipes).catch(() => {});
    const stop = listenToAlerts({
      arrived: refresh,
      open: async (id) => {
        await refresh();
        sessionStorage.setItem(RECIPES_TAB_KEY, "friends");
        setRecipesKey((n) => n + 1);
        setTab("collection");
        setPickerFor(null);
        setOpenCard({ id, from: null });
      },
    });
    let hiddenAt = null;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > AWAY_MS) refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [user.id]);

  // A planned leftover meal whose day has passed takes one portion off the
  // Inventory leftovers it eats from, once (the server marks the meal); the
  // leftovers leave Inventory at zero. A planned prepared recipe does the same with the prepared
  // meal of its name (below). The toast says so; its Undo puts the portions back (the meal stays
  // counted, so they aren't taken again).
  useEffect(() => {
    let alive = true;
    (async () => {
      const today = toDateKey(new Date());
      const dones = [];
      try {
        dones.push(await api.settleLeftovers(today));
      } catch {
        // leftovers settle next time
      }
      // A planned prepared RECIPE (croissants, a frozen lasagna) whose day has passed is eaten from
      // the prepared meal in Inventory with its name: the matcher says which item (one box off,
      // once), the server checks and takes it. A meal with nothing to eat from is only settled.
      try {
        const due = await api.listPreparedRecipesDue(today);
        if (due?.length) {
          const inventory = await api.listPantryInventory();
          dones.push(await api.settlePreparedRecipes(today, preparedMatches(due, inventory)));
        }
      } catch {
        // settles next time
      }
      const settled = dones.filter((d) => d?.entryIds?.length);
      if (!alive || settled.length === 0) return;
      api.listPantryInventory().then(setPantryInventory);
      api.listPlanner(currentWeekStart()).then((entries) => currentWeekStart() === weekStart && setPlannerRows(entries));
      const meals = settled.flatMap((d) => d.meals);
      if (meals.length === 0) return;
      const count = meals.reduce((n, m) => n + m.count, 0);
      const list = formatList([...new Set(meals.map((m) => m.title))]);
      // "portions of leftovers" when only leftovers were eaten, else plain "meals".
      const eatenKey = meals.some((m) => m.prepared) ? "cooked.eatenMeals" : "cooked.eaten";
      showToast(t(eatenKey, { count, list }), async () => {
        for (const done of settled) if (done.before?.length) await api.putBackPantryItems(done.before, done.logIds);
        setPantryInventory(await api.listPantryInventory());
      });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // `plannerLoadedWeek` is the week whose meals have arrived (or failed to), so the
  // slot picker knows `plannerEntries` are the shown week's and not the last one's.
  const [plannerLoadedWeek, setPlannerLoadedWeek] = useState(null);
  useEffect(() => {
    let stale = false; // the week was changed again before this one arrived
    api
      .listPlanner(weekStart)
      .then((rows) => !stale && setPlannerRows(rows))
      .catch(() => !stale && setLoadError(true))
      .finally(() => !stale && setPlannerLoadedWeek(weekStart));
    return () => {
      stale = true;
    };
  }, [weekStart]);

  // What's on the grocery list: the upcoming meals, hand-added items and
  // removed rows. Re-fetched on tab change, since the Grocery and Home tabs
  // and the Planner change them through their own state. Drives the grocery
  // de-duplication below.
  useEffect(() => {
    const today = toDateKey(new Date());
    api.listPlannerUpcoming(today).then(setUpcomingRows).catch(() => setUpcomingRows([]));
    api.listGroceryExtras().then(setPlannerExtraItems).catch(() => setPlannerExtraItems([]));
    api.listGroceryOverrides().then(setGroceryOverrides).catch(() => setGroceryOverrides([]));
  }, [tab, plannerRows, upcomingTick]);

  const groceryCores = coresOnGroceryList(upcomingEntries, plannerExtraItems, groceryOverrides);

  function isOnGroceryList(name) {
    return groceryCores.has(groceryCore(name));
  }

  // Adds only what isn't already on the list (from a planned recipe
  // or added earlier), so tapping "+ Add all" twice, or adding an item a
  // planned recipe already needs, never makes a duplicate row. Each item is a
  // name, or { name, quantity, unit } to say how much (the recipe card's
  // "400 g more" for a food you're short of).
  async function addToGroceryList(items, { dealId = null } = {}) {
    const seen = new Set(groceryCores);
    const removedRows = removedRecipeRows(upcomingEntries, groceryOverrides);
    const created = [];
    for (const item of items) {
      const { name, quantity = null, unit = null } = typeof item === "string" ? { name: item } : item;
      const c = groceryCore(name);
      if (seen.has(c)) continue;
      seen.add(c);
      if (removedRows.has(c)) {
        // A planned recipe already needs it but it was removed - bring
        // that row back rather than adding a second one.
        await setGroceryOverride(removedRows.get(c), { removed: false });
        continue;
      }
      created.push(await api.addGroceryExtra({ name, quantity, unit, ...(dealId && { dealId }) }));
    }
    if (created.length > 0) setPlannerExtraItems((prev) => [...prev, ...created]);
  }

  async function setGroceryOverride(key, patch) {
    const saved = await api.setGroceryOverride(key, patch);
    setGroceryOverrides((prev) => [...prev.filter((o) => o.key !== key), ...(saved ? [saved] : [])]);
  }

  // Hand-added rows are deleted; a planned recipe's row is removed until the
  // meals that need it leave the plan (the recipe itself is untouched).
  async function removeFromGroceryList(name) {
    const c = groceryCore(name);
    const matches = plannerExtraItems.filter((item) => groceryCore(item.name) === c);
    await Promise.all(matches.map((item) => api.deleteGroceryExtra(item.id)));
    setPlannerExtraItems((prev) => prev.filter((item) => !matches.includes(item)));
    const recipeRow = buildGroceryList(upcomingEntries, [], groceryOverrides).find(
      (item) => item.core === c && !item.removed
    );
    if (recipeRow) await setGroceryOverride(recipeRow.key, { removed: true });
  }

  // The ✓ on an ingredient (recipe pop-out, planned meal's card, full recipe card):
  // on the list -> take it off, with the shared Undo toast; off the list -> put it
  // back. Undo goes through `latestGrocery` because the list has changed by then.
  // Proteins on sale also says which flyer deal the item is for (`dealId`, kept on
  // the row and put back by Undo) and asks to hear when the list changed
  // (`onChanged`, after the add, the removal and the Undo), since Home keeps its
  // own copy of the list for its grocery card.
  const latestGrocery = useRef({});
  latestGrocery.current = { addToGroceryList, removeFromGroceryList };
  async function toggleGroceryItem(name, { dealId = null, onChanged } = {}) {
    if (!isOnGroceryList(name)) {
      await addToGroceryList([name], { dealId });
      onChanged?.();
      return;
    }
    await removeFromGroceryList(name);
    onChanged?.();
    // The name is a recipe's ingredient (or a flyer's product): said in the language shown.
    showToast(t("grocery.takenOff", { name: ingredientName(name) }), async () => {
      await latestGrocery.current.addToGroceryList([name], { dealId });
      onChanged?.();
    });
  }

  // Makeable's À acheter and the recipe card's "Add to grocery list": put some items on
  // the list (names, or { name, quantity, unit }) and say so; Undo takes them off again.
  async function addToGroceryListWithUndo(items) {
    await addToGroceryList(items);
    const names = items.map((item) => (typeof item === "string" ? item : item.name));
    showToast(t("finder.listed", { count: names.length }), () => names.forEach((name) => latestGrocery.current.removeFromGroceryList(name)));
  }

  // One set of grocery functions for every page that shows an ingredient's marks.
  const grocery = {
    isOnList: isOnGroceryList,
    add: addToGroceryList,
    remove: removeFromGroceryList,
    toggle: toggleGroceryItem,
    addWithUndo: addToGroceryListWithUndo,
  };

  function handleImported(recipe) {
    addRecipe(recipe);
  }
  // Undo right after a recipe was saved from photos: it is deleted again.
  async function undoImport(recipe) {
    hideRecipe(recipe.id);
    try {
      await api.deleteRecipe(recipe.id);
    } catch {
      showRecipe(recipe.id);
      showToast(t("recipeCard.deleteFailed", { title: recipe.title }));
    }
  }

  function openRecipeEditor(recipe) {
    editorDirty.current = false;
    setOpenCard(null);
    setRecipeEditor({ recipe: recipe || null });
    setTab("collection");
  }

  // An edit goes back to the recipe's card (where it was opened from); a
  // new recipe goes back to the list, where it now sits first.
  function handleEditorSaved(saved, isNew) {
    setRecipeEditor(null);
    if (isNew) {
      addRecipe(saved);
      return;
    }
    saveRecipe(saved);
    openRecipe(saved);
  }

  function handleEditorCancel() {
    const editing = recipeEditor?.recipe;
    setRecipeEditor(null);
    if (editing) openRecipe(recipes.find((r) => r.id === editing.id) || editing);
  }

  // Header nav: leaving the editor with unsaved changes asks first.
  // `leaveFor` is the tab waiting on the "leave without saving?" pop-up.
  const [leaveFor, setLeaveFor] = useState(null);
  function goToTab(next) {
    if (recipeEditor && editorDirty.current) {
      setLeaveFor(next);
      return;
    }
    showTab(next);
  }
  // The page you are already on goes smoothly back to its top; another page opens at its
  // top by the rule above.
  function showTab(next) {
    setRecipeEditor(null);
    editorDirty.current = false;
    if (next === tab) scrollPageToTop({ smooth: true });
    setTab(next);
  }

  // Delete recipe (the recipe card's ⋯ menu): Undo, not a question. The recipe is hidden
  // in the recipe store, which takes it and its planned meals off every page at once, and
  // the toast offers Undo; it is deleted for good only once the toast is gone (after its
  // five seconds, when another message replaces it, or when the page is left or you log
  // out). Undo shows it again, where it was, on every page. If the delete fails, it comes
  // back and the toast says so. After a delete it stays hidden, so a page that still holds
  // an older read of the Planner cannot bring its meals back.
  function handleDeleteRecipe(recipe) {
    const id = recipe.id;
    setOpenCard(null);
    hideRecipe(id);
    function putBack() {
      showRecipe(id);
    }
    showToast(t("recipeCard.deleted", { title: recipe.title }), putBack, {
      onGone: () =>
        api.deleteRecipe(id, { keepalive: true }).catch(() => {
          putBack();
          showToast(t("recipeCard.deleteFailed", { title: recipe.title }));
        }),
    });
  }

  // The Feedback form: `feedback` is null while it is closed, else what opened it
  // ({ kind?, errorName? }, see components/Feedback.jsx). Anything that wants to offer
  // it reaches this through FeedbackContext.
  const [feedback, setFeedback] = useState(null);
  const openFeedback = (preset = {}) => {
    setAvatarMenuOpen(false);
    setFeedback(preset);
  };

  async function handleLogout() {
    // A recipe deleted a moment ago (its toast still showing) is deleted for good first.
    await settleToast(toastRef.current);
    await turnOffAlerts().catch(() => {});
    await api.logout();
    if (adminTabFor(window.location.pathname)) window.history.replaceState(null, "", "/");
    clearDeals();
    clearRecipes();
    clearGroceryShared();
    linkSaver.clear();
    nameSaver.clear();
    onLogout();
  }

  // ---- Examples -----------------------------------------------------------------------------
  // Adding, removing or undoing them changes recipes, the Planner, Inventory and so the grocery
  // list: read them all again, and remount Home, which reads its own planner data.
  async function reloadAfterExamples() {
    await Promise.allSettled([
      api.listRecipes().then(loadRecipes),
      api.listPantryInventory().then(setPantryInventory),
      api.listPlanner(weekStart).then(setPlannerRows),
    ]);
    setUpcomingTick((n) => n + 1);
    setHomeKey((n) => n + 1);
    examples.refresh();
  }

  // The sheet says exactly what will go (or be added); nothing happens until its button is pressed.
  function askExamples(kind) {
    examples.refresh();
    setExamplesAsk(kind);
  }

  // « Retirer les exemples »: only what still has the example mark goes; the toast's Undo puts back
  // exactly what this removal took (server lib/examples.js).
  async function confirmRemoveExamples() {
    setExamplesAsk(null);
    try {
      await api.removeExamples();
    } catch {
      showToast(t("examples.failed"));
      return;
    }
    await reloadAfterExamples();
    showToast(t("examples.removed"), async () => {
      try {
        await api.undoExamples();
      } catch {
        showToast(t("examples.failed"));
        return;
      }
      await reloadAfterExamples();
    });
  }

  // « Ajouter des exemples »: its sheet listed exactly what is added, and that button is the
  // confirmation (CLAUDE.md). It adds nothing to an account that already has examples.
  async function confirmAddExamples() {
    setExamplesAsk(null);
    try {
      await api.addExamples();
    } catch {
      showToast(t("examples.failed"));
      examples.refresh();
      return;
    }
    await reloadAfterExamples();
    showToast(t("examples.added"));
  }

  // The account menu offers one of the two: remove while there is something to remove, else add.
  const examplesAction = !examples.info
    ? null
    : examples.info.counts.total > 0
      ? { id: "examples", label: t("examples.remove"), onSelect: () => askExamples("remove") }
      : examples.info.canAdd
        ? { id: "examples", label: t("examples.add"), onSelect: () => askExamples("add") }
        : null;

  // The two sheets' words, from the numbers the server gave.
  const examplesSheet = (() => {
    if (!examplesAsk || !examples.info) return null;
    const counts = examplesAsk === "remove" ? examples.info.counts : examples.info.preview;
    const lines = [
      counts.recipes > 0 && t("examples.recipes", { count: counts.recipes }),
      counts.plannedMeals > 0 && t("examples.plannedMeals", { count: counts.plannedMeals }),
      counts.inventoryItems > 0 && t("examples.inventoryItems", { count: counts.inventoryItems }),
      examplesAsk === "add" && t("examples.addItems", { names: counts.itemNames.join(", ") }),
    ].filter(Boolean);
    return examplesAsk === "remove"
      ? { message: t("examples.removeAsk"), lines, note: t("examples.removeKeeps"), leaveLabel: t("examples.removeConfirm"), onLeave: confirmRemoveExamples }
      : { message: t("examples.addAsk"), lines, note: t("examples.addWarning"), leaveLabel: t("examples.addConfirm"), onLeave: confirmAddExamples };
  })();

  // ---- First open, and "Fill my kitchen" -------------------------------------------------------
  // A new account is asked once how it wants to start (components/FirstOpen.jsx); the answer is
  // saved on the account, so the question never comes back. "Fill my kitchen" in the account menu
  // opens the same picker again, any time.
  const [firstOpen, setFirstOpen] = useState(() => (user.welcomePending ? "welcome" : null));
  async function chooseFirstOpen(choice) {
    try {
      await api.welcome(choice);
    } catch {
      showToast(t("firstOpen.failed"));
      return;
    }
    if (choice === "examples") await reloadAfterExamples();
  }
  function closeFirstOpen({ added }) {
    setFirstOpen(null);
    if (added > 0) {
      goToTab("inventory");
      showToast(t("firstOpen.added", { count: added }));
    }
  }

  // ---- "Still good?" --------------------------------------------------------------------------
  // When the app opens, at most once a day: the foods whose use-by passed or is close
  // (lib/stillGood.js, components/StillGood.jsx). Not while the first open is asking its question,
  // and not where the server turned it off (`user.checkIn`, STILL_GOOD_CHECK=off: the browser tests).
  const [stillGood, setStillGood] = useState(null);
  function openStillGood(items) {
    if (!user.checkIn || user.welcomePending || askedToday(user.id)) return;
    const checks = itemsToCheck(items);
    if (checks.length > 0) setStillGood(checks);
    else openBinNight(items);
  }
  // The answers, applied when the screen is left. Ate it and Tossed remove the food the way
  // Inventory's own Used up and Tossed do (so it is in Recently removed, with Put back); Still good
  // moves its use-by a few days out, an edit like any other. Nothing is ever added here.
  async function finishStillGood({ ate, good, tossed }) {
    setStillGood(null);
    rememberAsked(user.id);
    // What is left once the answers are applied: what "What goes where" looks at next.
    const gone = new Set([...ate, ...tossed].map((item) => item.id));
    const kept = new Set(good.map((item) => item.id));
    const left = pantryInventory.filter((item) => !gone.has(item.id)).map((item) => (kept.has(item.id) ? { ...item, expiresAt: dateFromDays(EXTRA_DAYS) } : item));
    if (ate.length + good.length + tossed.length === 0) return openBinNight(left);
    try {
      if (ate.length > 0) await handleConsumePantryItems(ate.map((item) => item.id), "consumed");
      if (tossed.length > 0) await handleConsumePantryItems(tossed.map((item) => item.id), "wasted");
      for (const item of good) await handleUpdatePantryItem(item.id, { expiresAt: dateFromDays(EXTRA_DAYS) });
      showToast(t("stillGood.saved"));
      openBinNight(left);
    } catch {
      showToast(t("stillGood.failed"));
      api.listPantryInventory().then(setPantryInventory).catch(() => {});
    }
  }

  // ---- "What goes where" ----------------------------------------------------------------------
  // The evening before a pickup day, at most once a day, after "Still good?" when both are due
  // (lib/binNight.js, components/BinNight.jsx): the foods past their date and the ones tossed since
  // it was last shown, each with where the food and its packaging go (lib/binRules.js). Off where
  // the check-in is off (`user.checkIn`). Nothing is ever added here.
  const [binNight, setBinNight] = useState(null); // { rows, bins }
  const [binFixes, setBinFixes] = useState(user.binFixes || {});
  async function openBinNight(items) {
    if (!user.checkIn || user.welcomePending || shownToday(user.id)) return;
    const bins = binsTomorrow(pickup);
    if (bins.length === 0) return;
    const removed = await api.listRemovedPantryItems().catch(() => []);
    const rows = binNightRows(items, removed, { since: lastShown(user.id) });
    if (rows.length > 0) setBinNight({ rows, bins });
  }
  // A correction for the person's town: saved on the account at once, the whole set each time.
  async function fixBin(part, bin) {
    const before = binFixes;
    const next = withFix(before, part, bin);
    setBinFixes(next);
    try {
      const saved = await api.saveBinFixes(next);
      setBinFixes(saved.binFixes || {});
      showToast(t("binNight.fixed"));
    } catch {
      setBinFixes(before);
      showToast(t("binNight.failed"));
    }
  }
  // The ticked foods leave Inventory the way Tossed does (Recently removed, with Put back).
  async function finishBinNight({ out }) {
    setBinNight(null);
    rememberShown(user.id);
    if (out.length === 0) return;
    try {
      await handleConsumePantryItems(out.map((item) => item.id), "wasted");
      showToast(t("binNight.saved"));
    } catch {
      showToast(t("binNight.failed"));
      api.listPantryInventory().then(setPantryInventory).catch(() => {});
    }
  }

  // ---- Pickup days ----------------------------------------------------------------------------
  // The account's compost, recycling and garbage days (components/PickupDays.jsx), from the account
  // menu. Saved on the account; the copy here is what the app shows until the next load.
  // The person's full name and nickname; Home greets by the nickname or the first name
  // (lib/greetName.js), and asks for them when the account has no name (PATCH /api/auth/me).
  const [names, setNames] = useState({ name: user.name || "", nickname: user.nickname || "" });
  const shownName = greetName(names);
  async function saveName(next) {
    const saved = await api.saveName(next);
    setNames({ name: saved.name || "", nickname: saved.nickname || "" });
  }
  const [pickup, setPickup] = useState(user.pickup);
  const [pickupOpen, setPickupOpen] = useState(false);
  async function savePickup(next) {
    const saved = await api.savePickup(next);
    setPickup(saved.pickup);
    setPickupOpen(false);
    showToast(t("pickup.saved"));
  }

  // What the account area offers besides the language switch and the name.
  // Shown in the avatar menu, in groups (`group`): "kitchen", "help", then the
  // Sharing usage and From friends tab switches, "admin" (a small box of tiles), and Log out alone at the end.
  // A new entry shows up there by being added here, with its group and its
  // `StatsIcon` name. Send feedback opens the Feedback form over the page you are on
  // (it is not a page). Admin, the Feedback inbox and Stats are only offered to an
  // admin (`user.isAdmin`, from the server); the server still checks every
  // /api/admin call itself.
  // The Friends page's "Friends can see when I cook their recipes" (null = never asked): asked once
  // in the finished view after cooking a friend's recipe, and switched on the Friends page.
  const [showCooking, setShowCooking] = useState(user.showCooking ?? null);
  // About you (components/AboutYou.jsx): the private answers sheet, from the account menu or Home's card.
  const [aboutYouOpen, setAboutYouOpen] = useState(false);
  // The profile photo (account menu › Add a photo): its address, or null for the coloured letter.
  // Every face that stands for "you" reads it through MyPhotoContext (components/ProfileFace.jsx).
  const [photoUrl, setPhotoUrl] = useState(user.photoUrl ?? null);
  const [photoSheetOpen, setPhotoSheetOpen] = useState(false);
  async function saveShowCooking(yes) {
    await api.saveShowCooking(yes);
    setShowCooking(yes);
  }

  const accountActions = [
    { id: "aboutYou", group: "kitchen", icon: "pen", label: t("aboutYou.menu"), onSelect: () => setAboutYouOpen(true) },
    { id: "fillKitchen", group: "kitchen", icon: "fridge", label: t("firstOpen.menu"), onSelect: () => setFirstOpen("pick") },
    { id: "pickupDays", group: "kitchen", icon: "calendar", label: t("pickup.menu"), onSelect: () => setPickupOpen(true) },
    { id: "friends", group: "kitchen", icon: "person", label: t("sharing.friends.menu"), current: tab === "friends", onSelect: () => goToTab("friends") },
    { id: "alerts", group: "kitchen", icon: "bell", label: t("alerts.menu"), current: tab === "alerts", onSelect: () => goToTab("alerts") },
    // Family vote (components/Family.jsx), step 1: admin only until it is ready for testers.
    ...(user.isAdmin ? [{ id: "family", group: "kitchen", icon: "family", label: t("family.menu"), current: tab === "family", onSelect: () => goToTab("family") }] : []),
    ...(examplesAction ? [{ ...examplesAction, group: "kitchen", icon: "sparkle" }] : []),
    { id: "help", group: "help", icon: "help", label: t("app.help"), current: tab === "help", onSelect: () => goToTab("help") },
    { id: "feedback", group: "help", icon: "message", label: t("feedback.menu"), onSelect: () => openFeedback() },
    // The Privacy page is its own page (/privacy), open signed in or not.
    { id: "privacy", group: "help", icon: "shield", label: t("privacy.menu"), onSelect: () => window.location.assign(PRIVACY_PATH) },
    ...(user.isAdmin
      ? [
          { id: "admin", group: "admin", icon: "sliders", label: t("app.menu.adminTools"), current: tab === "admin", onSelect: () => goToTab("admin") },
          { id: "database", group: "admin", icon: "box", label: t("app.menu.adminDatabase"), current: tab === "database", onSelect: () => goToTab("database") },
          { id: "feedbackInbox", group: "admin", icon: "inbox", label: t("app.menu.adminInbox"), current: tab === "feedbackInbox", onSelect: () => goToTab("feedbackInbox") },
          { id: "stats", group: "admin", icon: "chart", label: t("app.menu.adminStats"), current: tab === "stats", onSelect: () => goToTab("stats") },
        ]
      : []),
    { id: "logout", group: "logout", icon: "logout", label: t("app.logOut"), onSelect: handleLogout },
  ];
  const accountGroup = (group) => accountActions.filter((action) => action.group === group);

  // A pick in the account menu closes the menu, then does the thing.
  function pickAccountAction(action) {
    setAvatarMenuOpen(false);
    action.onSelect();
  }

  // The account menu's "Sharing usage" switch (lib/usage.js): saved on the account,
  // then a toast says what it means now.
  async function toggleShareUsage() {
    const next = !sharingUsage;
    try {
      await api.saveShareUsage(next);
    } catch {
      showToast(t("usage.saveError"));
      return;
    }
    setSharingUsage(next);
    setUsageSharing(next);
    showToast(t(next ? "usage.savedOn" : "usage.savedOff"));
  }

  // The account menu's "From friends tab" switch: off hides Recipes' From friends while it is
  // empty (it still shows once a friend sends something, or while you are in a group).
  async function toggleFriendsTab() {
    const next = !friendsTab;
    try {
      await api.saveFriendsTab(next);
    } catch {
      showToast(t("usage.saveError"));
      return;
    }
    setFriendsTab(next);
    showToast(t(next ? "sharing.friendsTabOn" : "sharing.friendsTabOff"));
  }

  // A deal's card on the Flyers page: Home's "Open the flyer" and the deal card's
  // "See in Flyers" on Makeable and Grocery.
  function openFlyerDeal(deal) {
    setFlyerDealId(deal.id);
    setOpenCard(null);
    setTab("flyers");
  }

  // The recipe card for a recipe (null closes it), with nothing to grow out of.
  function openRecipe(recipe) {
    setOpenCard(recipe ? { id: recipe.id, from: null } : null);
  }

  // Every recipe opens here, in one tap, from every page (a Recipes card, a Planner
  // search result or meal's Cook, Makeable, Home, Grocery's By recipe): the one
  // recipe card, over the page you are on. `from` is the box of the card it grows
  // out of. A slot picker still open closes first.
  function openRecipeCard(recipeOrId, from = null) {
    const id = typeof recipeOrId === "string" ? recipeOrId : recipeOrId?.id;
    if (!id) return;
    setPickerFor(null);
    setOpenCard({ id, from });
    noteStep({ kind: "recipe", id });
    track("recipe_opened", tab);
  }

  // The one slot picker: the recipe card's Plan and the finder's + (when no slot
  // is chosen) open it, above the card. It starts on the chosen target slot, else
  // the next empty one.
  function requestPlan(recipe) {
    setPickerFor({ recipe });
  }

  // The slot picker for Inventory meals (the Planner search's « Restes · ... » and « Plat préparé · ... »).
  function requestPlanLeftover(item) {
    const recipe = recipes.find((r) => r.id === item.recipeId);
    setPickerFor({ leftover: item, recipe: { id: item.recipeId, title: mealTitle(item), photoUrl: recipe?.photoUrl || null } });
  }

  // After an in-card save (notes, Cookbook / Imported): the recipe store takes it, so every
  // page shows it.
  function handleRecipeUpdated(updated) {
    saveRecipe(updated);
  }

  // « Masquer de Faisable » / « Afficher dans Faisable »: the recipe card's ⋯ menu hides a recipe,
  // and "Show again" under Makeable's list of hidden ones shows it. It is Matt's own choice for
  // one recipe (avocado toast), saved on the recipe (`hiddenFromMakeable`): Makeable stops
  // suggesting it, nothing else changes. The recipe store takes the saved recipe, so every page
  // agrees at once, and the toast has Undo.
  async function handleSetMakeableHidden(recipe, hidden) {
    try {
      saveRecipe(await api.updateRecipe(recipe.id, { hiddenFromMakeable: hidden }));
    } catch {
      showToast(t("recipeCard.hideNote.error"));
      return;
    }
    showToast(t(`recipeCard.hideNote.${hidden ? "hidden" : "shown"}`, { title: recipe.title }), async () => {
      saveRecipe(await api.updateRecipe(recipe.id, { hiddenFromMakeable: !hidden }));
    });
  }

  async function handleAddPantryItem(item) {
    const created = await api.addPantryInventoryItem(item);
    setPantryInventory((prev) => [...prev, created]);
    return created;
  }

  // The only way anything but Inventory's own add form reaches Inventory: it
  // opens the confirmation sheet and resolves with the `ref`s of the rows that
  // were added (an empty list when nothing was), or null if it was cancelled
  // before anything was. Nothing is added until the sheet is confirmed. The
  // list has `confirmed: true` when the sheet's button finished it (not when it
  // was closed after only some rows went in). `confirmNone` lets the sheet be
  // confirmed with every row off (Done shopping: see InventoryConfirmSheet).
  const [inventoryAsk, setInventoryAsk] = useState(null);
  function requestInventoryAdd(drafts, { title, intro, confirmNone } = {}) {
    hideToast(); // the last tick's message would sit on the sheet's button
    return new Promise((resolve) => {
      setInventoryAsk({ drafts, title, intro, confirmNone, added: [], resolve });
    });
  }

  async function confirmInventoryAdd(rows) {
    const ask = inventoryAsk;
    const failed = [];
    for (const { ref, ...item } of rows) {
      try {
        await handleAddPantryItem(item);
        ask.added.push(ref);
      } catch {
        failed.push(ref);
      }
    }
    if (failed.length > 0) {
      // Keep what went in out of the sheet, so a retry doesn't add it twice.
      const error = new Error(t("inventoryConfirm.failed"));
      error.added = rows.map((r) => r.ref).filter((r) => !failed.includes(r));
      throw error;
    }
    ask.resolve(Object.assign(ask.added, { confirmed: true }));
    setInventoryAsk(null);
  }

  function cancelInventoryAdd() {
    inventoryAsk.resolve(inventoryAsk.added.length > 0 ? inventoryAsk.added : null);
    setInventoryAsk(null);
  }

  // The one-time list of where items are KEPT after the move to two fields: only `location`
  // changes. Resolves with the rows as they were, for the toast's Undo.
  async function handleSetPantryStorage(choices) {
    const { items: updated, before } = await api.setPantryStorage(choices);
    setPantryInventory((prev) => prev.map((i) => updated.find((u) => u.id === i.id) || i));
    return before;
  }

  // Undo of that: the rows exactly as they were (it only undoes, it adds nothing: CLAUDE.md).
  async function handleRestorePantryRows(rows) {
    const restored = await api.putBackPantryItems(rows);
    setPantryInventory((prev) => prev.map((i) => restored.find((r) => r.id === i.id) || i));
  }

  async function handleUpdatePantryItem(id, payload) {
    const updated = await api.updatePantryInventoryItem(id, payload);
    setPantryInventory((prev) => prev.map((i) => (i.id === id ? updated : i)));
  }

  // One item out of Inventory: it goes to Recently removed as Deleted, or as Used
  // up with { how: "consumed" } ("I'm out of this"); { forget: true } takes back
  // an item just added (an add's Undo), which is not kept.
  async function handleDeletePantryItem(id, options) {
    setPantryInventory((prev) => prev.filter((i) => i.id !== id));
    await api.deletePantryInventoryItem(id, options);
  }

  // « Remettre » / Put back on Inventory's Recently removed: the item comes back
  // as it was (same id, shelf, amount and use-by date). Like Undo, this only undoes
  // a removal, so it doesn't go through the confirmation sheet (CLAUDE.md).
  async function handlePutBackRemoved(entry) {
    const item = await api.putBackRemovedPantryItem(entry.id);
    setPantryInventory((prev) => [...prev.filter((i) => i.id !== item.id), item]);
  }

  // The × on "Also counts as" and Remove on a blue row: Undo teaches them again.
  function removeLinks(links) {
    if (links.length === 0) return;
    linkSaver.remove(links);
    showToast(t("links.removed", { item: links[0].itemLabel, recipe: links[0].recipeLabel }), () =>
      linkSaver.teach(links.map((link) => ({ recipeName: link.recipeLabel, itemName: link.itemLabel })))
    );
  }
  const linkActions = useRef({});
  linkActions.current = { removeLinks };
  const linksApi = useMemo(() => ({ remove: (...args) => linkActions.current.removeLinks(...args) }), []);

  // "Used up"/"Tossed" on the Inventory page - removes the items like a
  // plain delete, but also logs each removal (see PantryConsumptionLog) so
  // a future waste report has real history.
  async function handleConsumePantryItems(ids, action) {
    const idSet = new Set(ids);
    setPantryInventory((prev) => prev.filter((i) => !idSet.has(i.id)));
    await api.consumePantryInventoryItems(ids, action);
  }

  async function handleAddPantryLocation(name, options) {
    const created = await api.addPantryLocation(name, options);
    setPantryLocations((prev) => [...prev, created]);
    return created;
  }

  // Items still on a deleted section go back to their default shelf server-side (DELETE
  // /pantry-locations/:id clears their `shelf`; where they are kept is never lost), mirrored here
  // so the shelves don't show a stale column for them. An item whose storage was not known yet
  // gets one guessed from its name by the server, so Inventory is read again once it is done.
  async function handleDeletePantryLocation(id) {
    setPantryLocations((prev) => prev.filter((l) => l.id !== id));
    setPantryInventory((prev) => prev.map((i) => (i.shelf === id ? { ...i, shelf: null } : i)));
    setInventoryLayout((prev) => prev.filter((s) => s.sectionId !== id));
    await api.deletePantryLocation(id);
    api.listPantryInventory().then(setPantryInventory).catch(() => {});
  }

  async function handleRenamePantryLocation(id, name) {
    const saved = await api.renamePantryLocation(id, name);
    setPantryLocations((prev) => prev.map((l) => (l.id === id ? saved : l)));
  }

  // Optimistic - the new order/sizes show right away; a failed save
  // restores the previous layout.
  // Saves go out one at a time, in order (a rename then a quick drag used to
  // race each other); only the newest one's answer is applied.
  // A shelf's hidden state (a deleted shelf, see lib/shelves.js) is only in the save for the shelf
  // it is about; every other row keeps what the page already has until the server answers.
  // Resolves to null when saved, or to the refusal's message (the server won't hide the last shelf).
  const layoutSaves = useRef({ chain: Promise.resolve(), latest: 0 });
  function handleSaveInventoryLayout(sections) {
    const prev = inventoryLayout;
    const had = new Map(prev.map((row) => [row.sectionId, row]));
    setInventoryLayout(sections.map((s, position) => ({ ...(had.get(s.sectionId) ?? {}), ...s, sectionId: s.sectionId, position })));
    const ticket = ++layoutSaves.current.latest;
    const run = layoutSaves.current.chain.then(async () => {
      try {
        const saved = await api.saveInventoryLayout(sections);
        if (ticket === layoutSaves.current.latest) setInventoryLayout(saved);
        return null;
      } catch (err) {
        if (ticket === layoutSaves.current.latest) setInventoryLayout(prev);
        return err?.message || t("inventory.shelfSheet.failed");
      }
    });
    layoutSaves.current.chain = run;
    return run;
  }

  // Drag a card from one Inventory shelf onto another. What a drop changes is `placeOnShelf`
  // (lib/shelves.js): onto Fridge, Freezer or Pantry it says the item is KEPT there now, and the
  // use-by date is recomputed from that place's own USDA range when there is one for this item;
  // onto Prepared meals or a section of their own it changes the SHELF only, never where it is
  // kept or the date. A prepared meal moved to another shelf stays there (the choice sticks).
  async function handleMoveInventoryItem(itemId, target) {
    const item = pantryInventory.find((i) => i.id === itemId);
    // Leftovers stay on their own shelf (they move to the fridge to thaw instead).
    const patch = placeOnShelf(item, target, shelfSetOf(orderedSections(pantryLocations, inventoryLayout)));
    if (!patch) return;
    const kept = keptThere(item, patch);
    const payload = { ...patch, ...(kept ? { expiresAt: kept } : {}) };
    setPantryInventory((prev) => prev.map((i) => (i.id === itemId ? { ...i, ...payload } : i)));
    const updated = await api.updatePantryInventoryItem(itemId, payload);
    setPantryInventory((prev) => prev.map((i) => (i.id === itemId ? updated : i)));
  }

  async function handleDragEnd(event) {
    const copying = optionHeld.current;
    setIsDragActive(false);
    setActiveDragItem(null);
    const { active, over } = event;
    if (!over) return;

    // A shelf moved by its grip is saved by Inventory (it listens for the drop).
    if (active.data.current?.type === SHELF_DRAG) return;

    // A grocery item dropped on a store in Store mode (Grocery saves the move).
    const storeDrag = active.data.current?.storeDrag;
    if (storeDrag) {
      const store = over.data.current?.storeDrop;
      if (store != null) storeDrag.drop(store);
      return;
    }

    // A planned card dropped on the phone Planner's trash strip comes off the plan
    // (the toast has Undo).
    if (over.id === TRASH_ID) {
      const trashed = active.data.current?.entryId;
      if (trashed) await handleRemoveWithUndo(trashed);
      return;
    }

    const inventoryItemId = active.data.current?.inventoryItemId;
    if (inventoryItemId) {
      const shelfMatch = /^inv-shelf-(.+)$/.exec(over.id);
      if (shelfMatch) await handleMoveInventoryItem(inventoryItemId, shelfMatch[1]);
      return;
    }

    const cellMatch = /^day-(\d)-(breakfast|lunch|dinner)$/.exec(over.id);
    if (!cellMatch) return;
    const slot = { dayOfWeek: Number(cellMatch[1]), mealType: cellMatch[2] };

    const entryId = active.data.current?.entryId;
    if (entryId) {
      // With Option held, a planned recipe is copied as leftovers into an empty slot
      // (the original stays put); a prepared meal or a note, as itself.
      const source = plannerEntries.find((e) => e.id === entryId);
      if (copying && source && !source.recipe?.isPlaceholder) {
        if (entriesInSlot(slot).length > 0) showToast(t("planner.copyNeedsEmpty"));
        else await handlePlaceLeftover(source.recipe, slot);
        return;
      }
      // A prepared meal or a note is copied as it is (the original stays put).
      if (copying && source) {
        await handleCopyNote(source, slot);
        return;
      }
      // A meal or note dragged between slots: the two slots swap.
      await handleMoveEntry(entryId, slot);
      return;
    }

    // Inventory leftovers dragged in from the finder.
    const leftoverItem = active.data.current?.leftoverItem;
    if (leftoverItem) {
      await handlePlaceLeftoverItem(leftoverItem, slot);
      return;
    }

    // A recipe dragged in from the tray replaces whatever was in the slot.
    const recipeId = active.data.current?.recipe?.id;
    if (recipeId) {
      const added = itemsAddedBy(recipeId, weekStart, slot);
      announcePlacement(await handlePlaceRecipe(recipeId, slot), slot, added);
    }
  }

  function entriesInSlot(slot) {
    return plannerEntries.filter((e) => e.dayOfWeek === slot.dayOfWeek && e.mealType === slot.mealType);
  }

  // One thing per slot: placing a recipe replaces whatever was there.
  // Resolves with the new entry and what it replaced (or null), for the toast's Undo.
  // `week` is the week to place in (the one on screen unless the slot picker
  // was moved to another).
  async function handlePlaceRecipe(recipeId, slot, week = weekStart) {
    const inView = week === weekStart;
    const weekEntries = inView ? plannerEntries : await api.listPlanner(week);
    const existing = weekEntries.filter((e) => e.dayOfWeek === slot.dayOfWeek && e.mealType === slot.mealType);
    await Promise.all(existing.map((e) => api.removeFromPlanner(e.id)));
    const entry = await api.placeOnPlanner({ recipeId, weekStart: week, ...slot });
    if (inView) setPlannerRows((prev) => [...without(prev, existing), entry]);
    else setUpcomingTick((n) => n + 1);
    return { entry, replaced: existing[0] || null };
  }

  // How many things putting this recipe in that slot adds to the grocery list
  // (the list follows the plan by itself; this is only for the toast). Nothing
  // for a day that has passed: the list is built from today on.
  function itemsAddedBy(recipeId, week, slot) {
    const recipe = recipes.find((r) => r.id === recipeId);
    if (!recipe || isPastDay(week, slot.dayOfWeek)) return 0;
    return newGroceryItemCount({ recipe }, groceryCores, kitchen);
  }

  async function handleMoveEntry(entryId, slot) {
    const moving = plannerEntries.find((e) => e.id === entryId);
    if (!moving || (moving.dayOfWeek === slot.dayOfWeek && moving.mealType === slot.mealType)) return;
    const from = { dayOfWeek: moving.dayOfWeek, mealType: moving.mealType };
    const displaced = entriesInSlot(slot);
    await Promise.all([
      api.updatePlannerEntry(entryId, slot),
      ...displaced.map((e) => api.updatePlannerEntry(e.id, from)),
    ]);
    setPlannerRows((prev) =>
      prev.map((e) => (e.id === entryId ? { ...e, ...slot } : displaced.some((d) => d.id === e.id) ? { ...e, ...from } : e))
    );
  }

  // ---- The one toast, with Undo, at the bottom of every page ----
  // The one toast. `undo` puts the change back; `onGone` runs when the toast
  // leaves without Undo being pressed: after its five seconds, when another message
  // replaces it, when the page is left, or on logout (a recipe deleted with Undo is
  // deleted for good then). `replace: true` (a message that follows another quickly,
  // like Grocery's one toast per tap) says the same pill keeps its place and swaps its
  // text; `variant` ("store-dark" / "store-light") is Store mode's pill. The message is a
  // text, or { name, rest } for an item's name and its "· rest" (components/Toast.jsx).
  const toastRef = useRef(null);
  function settleToast(old) {
    if (!old || old.settled) return undefined;
    old.settled = true;
    return old.onGone?.();
  }
  // Takes the toast away now, settled as if it had timed out (a sheet that
  // opens over it, like Done shopping's "You saved", asks for this).
  function hideToast() {
    settleToast(toastRef.current);
    toastRef.current = null;
    setToast(null);
  }
  function showToast(message, undo, { onGone, replace = false, variant } = {}) {
    const next = { id: Date.now() + Math.random(), message, onGone, replace, variant };
    if (undo)
      next.undo = () => {
        next.settled = true;
        return undo();
      };
    settleToast(toastRef.current);
    toastRef.current = next;
    setToast(next);
  }
  function closeToast(closing) {
    if (toastRef.current && toastRef.current.id === closing?.id) {
      settleToast(toastRef.current);
      toastRef.current = null;
    }
    // Closes only the toast it was made for: a message's five seconds can end just as
    // the next one is shown, and that must not take the new one away.
    setToast((now) => (now && now.id === closing?.id ? null : now));
  }
  useEffect(() => {
    const leave = () => settleToast(toastRef.current);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);

  // A meal put back as it was (a removed one, or the one a new meal replaced):
  // the same recipe or note in the same slot, with its leftover and
  // already-have marks.
  async function restoreEntry(snap) {
    let entry;
    if (snap.recipe?.isPlaceholder) {
      entry = await api.markSlotBlank(snap.weekStart, snap.dayOfWeek, snap.mealType, isCustomNote(snap) ? snap.recipe.title : undefined);
      // A leftover or a prepared meal planned as a note (it has no recipe): its marks and its
      // link to the Inventory item come back too, so it still eats from it and wears its tag.
      if (snap.isLeftover || snap.alreadyHave || snap.leftoverItemId) {
        const marks = { isLeftover: !!snap.isLeftover, alreadyHave: !!snap.alreadyHave, leftoverItemId: snap.leftoverItemId || null };
        // The photo copy it kept comes back too, for when the item is no longer in Inventory (if it
        // still is, the server copies the item's photo as it is now).
        if (snap.photoUrl && !pantryInventory.some((i) => i.id === snap.leftoverItemId)) marks.photoUrl = snap.photoUrl;
        entry = { ...entry, ...(await api.updatePlannerEntry(entry.id, marks)), recipe: entry.recipe };
      }
    } else {
      entry = await api.placeOnPlanner({
        recipeId: snap.recipeId || snap.recipe.id,
        weekStart: snap.weekStart,
        dayOfWeek: snap.dayOfWeek,
        mealType: snap.mealType,
        servings: snap.servings,
        isLeftover: snap.isLeftover,
        alreadyHave: snap.alreadyHave,
      });
    }
    if (entry.weekStart === weekStart) setPlannerRows((prev) => [...prev.filter((e) => e.id !== entry.id), entry]);
    else setUpcomingTick((n) => n + 1);
    return entry;
  }

  async function dropEntry(id) {
    setPlannerRows((prev) => prev.filter((e) => e.id !== id));
    await api.removeFromPlanner(id);
    setUpcomingTick((n) => n + 1);
  }

  // After something is put in a slot: "Added to Tue · Supper" or "<old meal>
  // replaced", with Undo (take it out again and put back what it replaced).
  // `added` is how many grocery items it put on the list (nothing is said for 0).
  function announcePlacement({ entry, replaced }, slot, added = 0) {
    const key = `planner.${replaced ? "toastReplaced" : "toastAdded"}${added > 0 ? "List" : ""}`;
    showToast(
      t(key, { title: replaced?.recipe.title, slot: slotLabel(slot), count: added }),
      async () => {
        await dropEntry(entry.id);
        if (replaced) await restoreEntry(replaced);
      }
    );
  }

  // The finder's + and the slot picker's confirm: the slot it is adding to
  // (`slotOverride`, from the picker, in `weekOverride`), else the chosen
  // target, otherwise the next empty upcoming slot (supper first). Resolves
  // with the slot it used, or null when the week has no free slot.
  async function handlePlanRecipe(recipe, slotOverride, weekOverride) {
    const week = weekOverride || weekStart;
    const slot = slotOverride || plannerTarget || findNextEmptySlot(plannerEntries, weekStart);
    if (!slot) return null;
    const { dayOfWeek, mealType } = slot;
    const added = itemsAddedBy(recipe.id, week, { dayOfWeek, mealType });
    const placed = await handlePlaceRecipe(recipe.id, { dayOfWeek, mealType }, week);
    setPlannerTarget(null);
    announcePlacement(placed, { dayOfWeek, mealType }, added);
    return { dayOfWeek, mealType };
  }

  // The meal maker's plate (components/MealMaker.jsx): saved as a recipe (the same foods made
  // before are the same recipe), put in the recipe store like any new recipe, then planned in
  // its slot like any recipe, with the same message about what went on the grocery list.
  async function handleMakePlate(parts, title, slot) {
    const recipe = await api.createPlate({ title, mealType: slot.mealType, parts });
    addRecipe(recipe);
    return handlePlanRecipe(recipe, slot);
  }

  // "Nothing planned" on an empty slot's card: the slot is marked as planned
  // with no meal (eating out, skipping). Clicking the blank card clears it.
  async function handleMarkBlank(slot) {
    const existing = entriesInSlot(slot);
    await Promise.all(existing.map((e) => api.removeFromPlanner(e.id)));
    const saved = await api.markSlotBlank(weekStart, slot.dayOfWeek, slot.mealType);
    setPlannerRows((prev) => [...without(prev, existing), saved]);
    announcePlacement({ entry: saved, replaced: existing[0] || null }, slot);
  }

  // The slot card's Save on its Note tab: a note on the slot, replacing what
  // was there (a note is changed in place).
  async function handleSaveSlotNote(slot, text) {
    const note = text.trim();
    if (!note) return;
    const existing = entriesInSlot(slot);
    const existingNote = existing.find((e) => e.recipe?.isPlaceholder);
    const others = existing.filter((e) => e !== existingNote);
    await Promise.all(others.map((e) => api.removeFromPlanner(e.id)));
    let saved;
    if (existingNote) saved = await api.setPlannerEntryNote(existingNote.id, note);
    else saved = await api.markSlotBlank(weekStart, slot.dayOfWeek, slot.mealType, note);
    setPlannerRows((prev) => [...without(prev, others).filter((e) => e.id !== existingNote?.id), saved]);
    announcePlacement({ entry: saved, replaced: existingNote ? null : others[0] || null }, slot);
  }

  // Inventory meals placed on a slot (the Planner search, drag or the slot picker):
  // a leftover meal that eats one of their portions (`leftoverItemId`), replacing
  // what was there; nothing goes on the grocery list. A prepared meal goes the same
  // way (it has no recipe). Leftovers typed in by hand with no recipe go in as a note,
  // « Restes · pizza »; a prepared meal as « Plat préparé · lasagne ». The toast has Undo.
  async function handlePlaceLeftoverItem(item, slot, week = weekStart) {
    const inView = week === weekStart;
    const weekEntries = inView ? plannerEntries : await api.listPlanner(week);
    const existing = weekEntries.filter((e) => e.dayOfWeek === slot.dayOfWeek && e.mealType === slot.mealType);
    await Promise.all(existing.map((e) => api.removeFromPlanner(e.id)));
    let entry;
    if (item.recipeId) {
      entry = await api.placeOnPlanner({ recipeId: item.recipeId, weekStart: week, ...slot, isLeftover: true, leftoverItemId: item.id });
    } else {
      // Leftovers typed in by hand and prepared meals have no recipe: a note says what it is.
      const noteKey = isPreparedMeal(item) ? "planner.preparedNote" : "planner.leftoverNote";
      const note = await api.markSlotBlank(week, slot.dayOfWeek, slot.mealType, t(noteKey, { name: item.name }));
      entry = { ...note, ...(await api.updatePlannerEntry(note.id, { isLeftover: true, leftoverItemId: item.id })), recipe: note.recipe };
    }
    if (inView) setPlannerRows((prev) => [...without(prev, existing), entry]);
    else setUpcomingTick((n) => n + 1);
    setPlannerTarget(null);
    const recipe = recipes.find((r) => r.id === item.recipeId);
    const addedKey = isPreparedMeal(item) ? "planner.preparedAdded" : "planner.leftoversAdded";
    showToast(t(addedKey, { title: recipe?.title || item.name, slot: slotLabel(slot) }), async () => {
      await dropEntry(entry.id);
      if (existing[0]) await restoreEntry(existing[0]);
    });
  }

  // A planned prepared meal or note copied into an empty slot (Option-drag on a computer,
  // "Plan again" on its card, then tapping empty slots): the same note, still linked to
  // its Inventory item, so a prepared meal eats one more box when its day passes. The
  // original stays. The toast has Undo, and says when more are planned than are left.
  async function handleCopyNote(source, slot) {
    if (entriesInSlot(slot).length > 0) {
      showToast(t("planner.copyNoteNeedsEmpty"));
      return null;
    }
    const entry = await restoreEntry({ ...source, weekStart, ...slot, alreadyHave: false, cookedAt: null });
    const meal = linkedMeal(source, pantryInventory);
    const name = meal?.name || (isCustomNote(source) ? source.recipe.title : t("planner.blankName"));
    let message = t("planner.copiedNote", { title: name, slot: slotLabel(slot) });
    const item = meal?.item;
    if (item?.quantity != null) {
      const planned = plannerEntries.filter((e) => e.leftoverItemId === item.id && !e.cookedAt).length + 1;
      if (planned > item.quantity) message += ` · ${t("planner.copiedOver", { count: item.quantity })}`;
    }
    showToast(message, () => dropEntry(entry.id));
    return entry;
  }

  // Leftovers of a recipe on an empty slot: the same recipe, flagged as a
  // leftover, so nothing from it goes on the grocery list again.
  async function handlePlaceLeftover(recipe, slot) {
    if (entriesInSlot(slot).length > 0) return;
    const entry = await api.placeOnPlanner({ recipeId: recipe.id, weekStart, ...slot, isLeftover: true });
    setPlannerRows((prev) => [...prev, entry]);
    showToast(t("planner.leftoversAdded", { title: recipe.title, slot: slotLabel(slot) }), () => dropEntry(entry.id));
  }

  // The × on a card (or a blank card clicked again): off the plan, with Undo.
  async function handleRemoveWithUndo(entryId) {
    const snap = plannerEntries.find((e) => e.id === entryId);
    await handleRemoveFromPlanner(entryId);
    if (snap) {
      const name = snap.recipe?.isPlaceholder ? (isCustomNote(snap) ? snap.recipe.title : t("planner.blankName")) : snap.recipe?.title;
      showToast(t("planner.toastRemoved", { title: name, slot: slotLabel(snap) }), () => restoreEntry(snap));
    }
  }

  // "Clear" under a day: every meal, note and empty card planned that day comes
  // off the plan at once, with Undo (each one back as it was, leftover and
  // already-have marks included). No question first: Undo covers a mistake.
  async function handleClearDay(dayOfWeek) {
    const snaps = entriesOnDay(plannerEntries, dayOfWeek);
    if (snaps.length === 0) return;
    await Promise.all(snaps.map((e) => handleRemoveFromPlanner(e.id)));
    const long = dict().days.long[dayOfWeek];
    showToast(t("planner.toastDayCleared", { day: long }), async () => {
      for (const snap of snaps) await restoreEntry(snap);
    });
  }

  // The weekend menu saves with every click, so saves go one after another:
  // the last choice is the one the account keeps, whatever the network does.
  const weekendSaves = useRef(Promise.resolve());
  function handleSaveWeekend(next) {
    const before = weekend;
    setWeekend(next);
    weekendSaves.current = weekendSaves.current
      .then(() => api.saveWeekend({ weekendDays: next.days, weekendOn: next.on, weekendEve: next.eve }))
      .catch(() => setWeekend(before));
  }

  async function handleRemoveFromPlanner(entryId) {
    setPlannerRows((prev) => prev.filter((e) => e.id !== entryId));
    await api.removeFromPlanner(entryId);
  }

  // One control cycles a placed card through three states: plain -> leftover
  // -> already have it -> back to plain. isLeftover/alreadyHave stay two
  // separate booleans server-side, but the UI only ever has one of them true
  // at a time, driven from this single handler.
  // With `toast` (a phone's status tap) the shared toast says what changed, and
  // its Undo puts the old mark back.
  async function handleCycleMealState(entryId, { toast = false } = {}) {
    const entry = plannerEntries.find((e) => e.id === entryId);
    if (!entry) return;
    const next = entry.isLeftover
      ? { isLeftover: false, alreadyHave: true }
      : entry.alreadyHave
      ? { isLeftover: false, alreadyHave: false }
      : { isLeftover: true, alreadyHave: false };
    const was = { isLeftover: !!entry.isLeftover, alreadyHave: !!entry.alreadyHave };
    // The card changes at once, so a second tap in a row steps on from the new
    // status; if the save fails, the card goes back to the status it had (unless
    // a later tap has already moved it on) and the shared toast says so.
    const apply = async (flags, before) => {
      setPlannerRows((prev) => prev.map((e) => (e.id === entryId ? { ...e, ...flags } : e)));
      try {
        await api.updatePlannerEntry(entryId, flags);
        return true;
      } catch {
        const stillThere = (e) => !!e.isLeftover === flags.isLeftover && !!e.alreadyHave === flags.alreadyHave;
        setPlannerRows((prev) => prev.map((e) => (e.id === entryId && stillThere(e) ? { ...e, ...before } : e)));
        showToast(t("planner.toastStatusFailed", { title: entry.recipe?.title }));
        return false;
      }
    };
    if (!(await apply(next, was)) || !toast) return;
    const key = next.alreadyHave ? "toastMarkedHave" : next.isLeftover ? "toastMarkedLeftover" : "toastMarkedPlain";
    showToast(t(`planner.${key}`, { title: entry.recipe?.title }), () => apply(was, next));
  }

  // ---- "I cooked this": the one finished view (components/CookedView.jsx) ----
  // Opened from the end of Cook mode (full screen, over it), a planned meal's card
  // on the Planner and tonight's meal on Home (a sheet). `entry` is the planned
  // meal to mark cooked; from Cook mode the view finds it (plannedMealFor).
  function openCooked({ recipe, servings, entry = null, variant = "sheet", onBackToStep1, onExitCook, onMarked }) {
    if (!recipe) return;
    setCookedOpen({ key: Date.now(), recipe, servings: servings || recipe.baseServings || 1, entry, variant, onBackToStep1, onExitCook, onMarked });
  }

  // A planned meal cooked (a date) or not any more (null): it leaves the grocery
  // list (buildGroceryList skips cooked meals) and its card says so.
  async function setMealCooked(entry, cookedAt) {
    const apply = (e) => (e.id === entry.id ? { ...e, cookedAt } : e);
    setPlannerRows((prev) => prev.map(apply));
    setUpcomingRows((prev) => prev.map(apply));
    await api.updatePlannerEntry(entry.id, { cookedAt });
  }

  // "We ate 2" on a planned leftover's card: those portions come off Inventory now and the meal is
  // marked eaten, so nothing more comes off when its day passes. Undo puts both back.
  async function handleEatLeftovers(entry, portions) {
    const was = { cookedAt: null, servings: entry.servings ?? null };
    const mark = (patch) => {
      const apply = (e) => (e.id === entry.id ? { ...e, ...patch } : e);
      setPlannerRows((prev) => prev.map(apply));
      setUpcomingRows((prev) => prev.map(apply));
    };
    const { entry: eaten, before, removedIds, logIds, items } = await api.eatLeftovers(entry.id, portions);
    const changed = new Map(items.map((i) => [i.id, i]));
    setPantryInventory((prev) => prev.filter((i) => !removedIds.includes(i.id)).map((i) => changed.get(i.id) || i));
    mark({ cookedAt: eaten.cookedAt, servings: eaten.servings });
    showToast(t("planner.ate.toast", { count: portions, title: entry.recipe?.title }), async () => {
      const restored = await api.putBackPantryItems(before, logIds);
      const ids = new Set(restored.map((i) => i.id));
      setPantryInventory((prev) => [...prev.filter((i) => !ids.has(i.id)), ...restored]);
      await api.updatePlannerEntry(entry.id, was);
      mark(was);
    });
  }

  // The leftover meals planned ahead for a recipe eat from the leftovers its
  // finished view adds (`leftoverItemId`), or from none again on Undo (null).
  async function linkLeftoverMeals(ids, leftoverItemId) {
    const apply = (e) => (ids.includes(e.id) ? { ...e, leftoverItemId } : e);
    setPlannerRows((prev) => prev.map(apply));
    setUpcomingRows((prev) => prev.map(apply));
    await Promise.all(ids.map((id) => api.updatePlannerEntry(id, { leftoverItemId })));
  }

  // × or "Back to the app" also leave Cook mode; "Back to step 1" goes back into it.
  function handleCookedClosed({ celebrate, back } = {}) {
    const open = cookedOpen;
    setCookedOpen(null);
    if (back) open?.onBackToStep1?.();
    else open?.onExitCook?.();
    if (celebrate) {
      setBurst(Date.now());
      setTimeout(() => setBurst(null), 2600);
    }
  }

  // "Copy last week": last week's meals into this week's EMPTY slots only (the
  // server never replaces anything). The toast says how many, with Undo, and the
  // week calendar's button gets the count.
  async function handleCopyLastWeek() {
    const { entries, createdIds } = await api.copyPlannerWeek(shiftWeek(weekStart, -1), weekStart);
    setPlannerRows(entries);
    if (createdIds.length === 0) {
      showToast(t("planner.toastCopiedNone"));
      return 0;
    }
    showToast(t("planner.toastCopied", { count: createdIds.length }), async () => {
      await Promise.all(createdIds.map((id) => api.removeFromPlanner(id)));
      setPlannerRows((prev) => prev.filter((e) => !createdIds.includes(e.id)));
    });
    return createdIds.length;
  }

  // What the finder searches: not the placeholder cards, and not the meal maker's plates.
  const plannableRecipes = shownRecipes.filter((r) => !r.isPlaceholder);

  const app = (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      // The page scrolls when a held card nears its top or bottom edge, except over
      // the phone Planner's trash strip, which sits in the bottom edge.
      autoScroll={dragOverId === TRASH_ID ? false : { threshold: { x: 0.06, y: 0.12 } }}
      onDragStart={(event) => {
        dragLive.current = true;
        setIsDragActive(true);
        setActiveDragItem(event.active);
        // Option already held when the drag starts.
        const held = !!event.activatorEvent?.altKey;
        optionHeld.current = held;
        const data = event.active.data.current;
        setCopyDrag(held && !!data?.entryId);
      }}
      onDragOver={(event) => {
        setDragOverId(event.over?.id ?? null);
      }}
      onDragEnd={(event) => {
        dragLive.current = false;
        setDragOverId(null);
        return handleDragEnd(event);
      }}
      onDragCancel={() => {
        dragLive.current = false;
        setIsDragActive(false);
        setActiveDragItem(null);
        setDragOverId(null);
      }}
      // Re-measures droppable rects continuously while dragging instead of
      // only once at drag start. The default (measure-once) can miss a
      // droppable whose actual position settles slightly late — a flex-wrap
      // row of store sections is exactly that case, since the last section's
      // position depends on how many sections came before it wrapping onto
      // the row. This is dnd-kit's own documented fix for "some drop
      // targets don't register reliably."
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
    >
      <div className={`app${tab === "home" ? " is-home" : ""}${isDragActive ? " dnd-active" : ""}`}>
        <header ref={headerRef} className={`app-header riso-theme${headerLevel >= 1 ? " is-tight" : ""}${headerLevel >= 2 ? " is-tighter" : ""}`}>
          {/* The app name is the link Home, on every page and every size. A plain click goes
              through goToTab, like the Home tab, so an unsaved recipe form still asks first;
              a click with a modifier key (a new tab or window) is the browser's own. */}
          <h1 className="wordmark">
            <a
              href="/"
              aria-label={t("app.nav.home")}
              onClick={(e) => {
                if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                goToTab("home");
              }}
            >
              matt mo <span>cookbook</span>
            </a>
          </h1>
          {/* FR | EN right in the header, next to the avatar. The name, Help and
              Log out are in the avatar's menu, on a phone and on a computer. */}
          <div className="app-header-phone-tools">
            <LanguageSwitch />
            <div className="app-header-avatar" ref={avatarRef}>
              <button
                type="button"
                className="app-header-avatar-btn"
                aria-label={t("app.account")}
                aria-expanded={avatarMenuOpen}
                onClick={() => setAvatarMenuOpen((open) => !open)}
              >
                <FaceInside photoUrl={photoUrl} letter={firstLetter(shownName || user.email)} />
              </button>
              {avatarMenuOpen && (
                <div className="app-header-avatar-menu">
                  {/* Who you are, with your photo beside your name: the circle and the words under the
                      name both open the photo sheet (components/ProfilePhotoSheet.jsx). */}
                  <div className="account-menu-who">
                    <button
                      type="button"
                      className="account-menu-avatar"
                      aria-label={photoUrl ? t("profilePhoto.change") : t("profilePhoto.add")}
                      onClick={() => {
                        setAvatarMenuOpen(false);
                        setPhotoSheetOpen(true);
                      }}
                    >
                      <FaceInside photoUrl={photoUrl} letter={firstLetter(shownName || user.email)} />
                      <span className="account-menu-camera" aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
                          <circle cx="12" cy="13" r="3.5" />
                        </svg>
                      </span>
                    </button>
                    <div className="account-menu-who-words">
                      <span className="app-header-avatar-name">{names.name || user.email}</span>
                      <button
                        type="button"
                        className="account-menu-photo-btn"
                        onClick={() => {
                          setAvatarMenuOpen(false);
                          setPhotoSheetOpen(true);
                        }}
                      >
                        {photoUrl ? t("profilePhoto.change") : t("profilePhoto.add")}
                      </button>
                    </div>
                  </div>
                  {["kitchen", "help"].map((group) => (
                    <div key={group} className="account-menu-group">
                      {accountGroup(group).map((action) => (
                        <AccountMenuRow key={action.id} action={action} onPick={pickAccountAction} />
                      ))}
                    </div>
                  ))}
                  {/* Sharing usage is a setting, so it is a switch, and the menu stays
                      open while it flips; the toast says what it means now. */}
                  <div className="account-menu-group">
                    <div className="account-menu-row account-menu-switch">
                      <StatsIcon name="bars" />
                      <span className="account-menu-label">{t("usage.menu")}</span>
                      <Switch on={sharingUsage} onToggle={toggleShareUsage} label={t("usage.menu")} />
                    </div>
                    <div className="account-menu-row account-menu-switch">
                      <StatsIcon name="person" />
                      <span className="account-menu-label">{t("sharing.friendsTabMenu")}</span>
                      <Switch on={friendsTab} onToggle={toggleFriendsTab} label={t("sharing.friendsTabMenu")} />
                    </div>
                  </div>
                  {accountGroup("admin").length > 0 && (
                    <div className="account-menu-admin" role="group" aria-label={t("app.menu.adminHeading")}>
                      <span className="account-menu-admin-heading">{t("app.menu.adminHeading")}</span>
                      <div className="account-menu-tiles">
                        {accountGroup("admin").map((action) => (
                          <button
                            key={action.id}
                            type="button"
                            className="account-menu-tile"
                            aria-current={action.current ? "page" : undefined}
                            onClick={() => pickAccountAction(action)}
                          >
                            <StatsIcon name={action.icon} />
                            {action.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="account-menu-group">
                    {accountGroup("logout").map((action) => (
                      <AccountMenuRow key={action.id} action={action} onPick={pickAccountAction} quiet />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          <nav className="tabs" aria-label={t("app.nav.label")}>
            <button
              className={`tab${tab === "home" ? " active" : ""}`}
              onClick={() => goToTab("home")}
            >
              {t("app.nav.home")}
            </button>
            <button
              className={`tab${tab === "collection" ? " active" : ""}`}
              aria-describedby={friendNews ? "recipes-news" : undefined}
              onClick={() => goToTab("collection")}
            >
              {t("app.nav.recipes")}
              {friendNews && <NewDot id="recipes-news" />}
            </button>
            <button
              className={`tab${tab === "planner" ? " active" : ""}`}
              onClick={() => goToTab("planner")}
            >
              {t("app.nav.planner")}
            </button>
            <button
              className={`tab${tab === "makeable" ? " active" : ""}`}
              onClick={() => goToTab("makeable")}
            >
              {t("app.nav.makeable")}
            </button>
            <button
              className={`tab${tab === "grocery" ? " active" : ""}`}
              onClick={() => goToTab("grocery")}
            >
              {t("app.nav.grocery")}
            </button>
            <button
              className={`tab${tab === "flyers" ? " active" : ""}`}
              onClick={() => goToTab("flyers")}
            >
              {t("app.nav.flyers")}
            </button>
            <button
              className={`tab${tab === "inventory" ? " active" : ""}`}
              onClick={() => goToTab("inventory")}
            >
              {t("app.nav.inventory")}
            </button>
          </nav>
        </header>

        {loadError && (
          <div className="load-error-banner">
            {t("app.loadError")}
            <button type="button" className="btn subtle btn-sm" onClick={loadInitialData}>
              {t("app.tryAgain")}
            </button>
            <ReportProblemLink errorName={ERROR_LABELS.load} className="btn subtle btn-sm" />
          </div>
        )}

        {tab === "help" && <Help isAdmin={user.isAdmin} />}
        {tab === "friends" && (
          <FriendsPage
            recipes={recipes}
            onBack={() => goToTab("collection")}
            onOpenRecipe={openRecipeCard}
            onTaken={(recipe) => (recipes.some((r) => r.id === recipe.id) ? handleRecipeUpdated(recipe) : handleImported(recipe))}
            onPlan={(recipe) => recipe && requestPlan(recipe)}
            onShowCookingChange={setShowCooking}
            onToast={showToast}
          />
        )}
        {tab === "alerts" && <AlertsPage user={user} onBack={() => goToTab("home")} onToast={showToast} />}
        {tab === "admin" && (
          <Admin user={user} onHome={() => goToTab("home")} onOpenStats={() => goToTab("stats")} />
        )}
        {tab === "database" && <AdminDatabase user={user} onHome={() => goToTab("home")} names={nameSaver} onToast={showToast} />}
        {tab === "stats" && <Stats user={user} onHome={() => goToTab("home")} />}
        {tab === "family" && user.isAdmin && (
          <Family
            user={user}
            recipes={shownRecipes}
            deals={deals}
            isPhone={isPhone}
            onToast={showToast}
            onOpenRecipe={openRecipeCard}
            onPlan={requestPlan}
          />
        )}
        {tab === "feedbackInbox" && <FeedbackInbox user={user} onHome={() => goToTab("home")} onToast={showToast} />}

        {inventoryAsk && (
          <InventoryConfirmSheet
            drafts={inventoryAsk.drafts}
            sections={shelfOptions(pantryLocations, inventoryLayout)}
            shelfIds={shelfSetOf(orderedSections(pantryLocations, inventoryLayout))}
            title={inventoryAsk.title}
            intro={inventoryAsk.intro}
            confirmNone={inventoryAsk.confirmNone}
            onConfirm={confirmInventoryAdd}
            onCancel={cancelInventoryAdd}
          />
        )}

        {tab === "flyers" && (
          <FlyerDeals
            user={user}
            recipes={shownRecipes}
            kitchen={kitchen}
            isOnGroceryList={isOnGroceryList}
            onAddToGroceryList={addToGroceryList}
            onRemoveFromGroceryList={removeFromGroceryList}
            openDealId={flyerDealId}
            onDealOpened={() => setFlyerDealId(null)}
            // Compare my list's "Use this split": the list, now sorted by store.
            onOpenGrocery={() => goToTab("grocery")}
            onToast={showToast}
            upcomingEntries={upcomingEntries}
            onPlan={requestPlan}
            onOpenRecipe={openRecipeCard}
          />
        )}

        {tab === "makeable" && (
          <Makeable
            finder={makeableFinder}
            recipes={shownRecipes}
            pantryInventory={pantryInventory}
            pantryLocations={pantryLocations}
            inventoryLayout={inventoryLayout}
            kitchen={kitchen}
            upcomingEntries={upcomingEntries}
            grocery={grocery}
            deals={deals}
            showSales={makeableSales}
            onToggleSales={toggleMakeableSales}
            onOpenRecipe={openRecipeCard}
            openRecipeId={openCard?.id}
            onCook={openRecipeCard}
            onPlan={requestPlan}
            onOpenFlyerDeal={openFlyerDeal}
            onShowAgain={(recipe) => handleSetMakeableHidden(recipe, false)}
          />
        )}

        {tab === "inventory" && (
          <Inventory
            user={user}
            items={pantryInventory}
            onAdd={handleAddPantryItem}
            onRequestInventoryAdd={requestInventoryAdd}
            onUpdate={handleUpdatePantryItem}
            onDelete={handleDeletePantryItem}
            onConsume={handleConsumePantryItems}
            onPutBackRemoved={handlePutBackRemoved}
            onSetStorage={handleSetPantryStorage}
            onRestoreRows={handleRestorePantryRows}
            recipes={shownRecipes}
            onFindRecipes={(query) => {
              setRecipeSearch(query);
              setRecipeFilter("all");
              setRecipeProtein(null);
              setTab("collection");
            }}
            onPlanMeal={requestPlanLeftover}
            onFindRecipesForSelection={() => setTab("makeable")}
            locations={pantryLocations}
            layout={inventoryLayout}
            onSaveLayout={handleSaveInventoryLayout}
            onRenameLocation={handleRenamePantryLocation}
            onAddLocation={handleAddPantryLocation}
            onDeleteLocation={handleDeletePantryLocation}
            onToast={showToast}
          />
        )}

        {tab === "home" && examples.info?.counts.total > 0 && <ExamplesBanner onRemove={() => askExamples("remove")} />}
        {tab === "home" && (
          <Home
            key={homeKey}
            user={user}
            name={shownName}
            onSaveName={saveName}
            recipes={shownRecipes}
            pantryInventory={pantryInventory}
            kitchenLoaded={kitchenLoaded}
            kitchen={kitchen}
            onNavigate={setTab}
            onSelectRecipe={openRecipeCard}
            onOpenRecipeCard={openRecipeCard}
            onFindRecipes={(query) => {
              setRecipeSearch(query);
              setRecipeFilter("all");
              setRecipeProtein(null);
              setTab("collection");
            }}
            // "See them" on Proteins on sale: Recipes with that protein's filter on.
            onFindProtein={(proteinId) => {
              setRecipeSearch("");
              setRecipeFilter("all");
              setRecipeProtein(proteinId);
              setTab("collection");
            }}
            // "See in Flyers" on Proteins on sale: that deal's card on Flyers.
            onOpenFlyerDeal={openFlyerDeal}
            onPickRecipeFor={(slot) => {
              setWeekStart(currentWeekStart());
              setPlannerTarget(slot);
              setTab("planner");
            }}
            isOnGroceryList={isOnGroceryList}
            onToggleGroceryItem={toggleGroceryItem}
            onCooked={(entry, onMarked) => openCooked({ recipe: entry.recipe, servings: entry.servings, entry, onMarked })}
          />
        )}

        {tab === "collection" && recipeEditor && (
          <RecipeEditor
            key={recipeEditor.recipe?.id || "new"}
            popup={!recipeEditor.recipe}
            recipe={recipeEditor.recipe}
            kitchen={kitchen}
            onSaved={handleEditorSaved}
            onCancel={handleEditorCancel}
            onDirtyChange={(d) => {
              editorDirty.current = d;
            }}
          />
        )}

        {tab === "collection" && !recipeEditor?.recipe && (
          <Recipes
            key={recipesKey}
            user={user}
            recipes={shownRecipes}
            kitchen={kitchen}
            plannerEntries={plannerEntries}
            search={recipeSearch}
            onSearchChange={setRecipeSearch}
            filter={recipeFilter}
            onFilterChange={setRecipeFilter}
            protein={recipeProtein}
            onProteinChange={setRecipeProtein}
            onSelectRecipe={openRecipeCard}
            onOpenFriends={() => goToTab("friends")}
            showFriendsTab={friendsTab}
            onImported={handleImported}
            onUndoImport={undoImport}
            onRecipeUpdated={handleRecipeUpdated}
            onNewRecipe={() => openRecipeEditor(null)}
            onPlan={requestPlan}
            onToast={showToast}
          />
        )}

        {tab === "planner" && (
          <div className="riso-theme riso-planner" data-theme="light">
            {plannableRecipes.length === 0 && !recipes.some(isPlate) ? (
              <p className="riso-planner-empty">{t("app.plannerEmpty")}</p>
            ) : (
              <Planner
                user={user}
                recipes={plannableRecipes}
                entries={plannerEntries}
                weekStart={weekStart}
                onChangeWeek={setWeekStart}
                weekend={weekend}
                onWeekendChange={handleSaveWeekend}
                pantryInventory={pantryInventory}
                pantryLocations={pantryLocations}
                inventoryLayout={inventoryLayout}
                kitchen={kitchen}
                grocery={grocery}
                target={plannerTarget}
                onTargetChange={setPlannerTarget}
                initialMainId={plannerMainId}
                onInitialMainConsumed={() => setPlannerMainId(null)}
                actions={{
                  placeRecipe: handlePlanRecipe,
                  makePlate: handleMakePlate,
                  placeLeftover: handlePlaceLeftover,
                  markBlank: handleMarkBlank,
                  removeEntry: handleRemoveWithUndo,
                  clearDay: handleClearDay,
                  saveSlotNote: handleSaveSlotNote,
                  toast: showToast,
                  cycleState: handleCycleMealState,
                  copyLastWeek: handleCopyLastWeek,
                  cooked: (entry) => openCooked({ recipe: entry.recipe, servings: entry.servings, entry }),
                  placeLeftoverItem: (item, slot) => handlePlaceLeftoverItem(item, slot),
                  copyNote: handleCopyNote,
                  eatLeftovers: handleEatLeftovers,
                }}
                onOpenRecipe={openRecipeCard}
                openRecipeId={openCard?.id}
                onRequestPlan={requestPlan}
                onRequestPlanLeftover={requestPlanLeftover}
                onOpenRecipeCard={openRecipeCard}
              />
            )}
          </div>
        )}

        {tab === "grocery" && (
          <GroceryList
            user={user}
            kitchen={kitchen}
            onRequestInventoryAdd={requestInventoryAdd}
            onToast={showToast}
            onHideToast={hideToast}
            // The deal card's "See in Flyers →": that deal's card on Flyers.
            onOpenFlyerDeal={openFlyerDeal}
            // A By recipe heading names a planned recipe: open its card.
            onOpenRecipe={(title) => {
              const planned = upcomingEntries.find((e) => e.recipe?.title === title && !e.recipe.isPlaceholder)?.recipe;
              const recipe = planned || recipes.find((r) => r.title === title);
              if (recipe) openRecipeCard(recipe.id);
            }}
          />
        )}

        {cardRecipe && (
          <RecipeDetailModal
            key={cardRecipe.id}
            recipe={cardRecipe}
            from={openCard.from}
            backLabel={pageLabel(tab)}
            onClose={() => setOpenCard(null)}
            allRecipes={recipes}
            plannedEntries={allPlanned}
            upcomingEntries={upcomingEntries}
            kitchen={kitchen}
            grocery={grocery}
            onSelectRecipe={(recipe) => openRecipeCard(recipe)}
            onPlan={requestPlan}
            onPlanAround={(recipe) => {
              // Opens the Planner's finder on this recipe as its Main meal:
              // recipes that share its ingredients.
              setPlannerMainId(recipe.id);
              setOpenCard(null);
              setWeekStart(currentWeekStart());
              goToTab("planner");
            }}
            onEdit={openRecipeEditor}
            onDelete={handleDeleteRecipe}
            onSetMakeableHidden={handleSetMakeableHidden}
            onRecipeUpdated={handleRecipeUpdated}
            onRequestInventoryAdd={requestInventoryAdd}
            onDeletePantryItem={handleDeletePantryItem}
            onFinishCooking={(recipe, servings, hooks) => openCooked({ recipe, servings, variant: "screen", ...hooks })}
            onNavigate={(next) => {
              setOpenCard(null);
              goToTab(next);
            }}
            onToast={showToast}
          />
        )}
        {pickerFor && (
          <SlotPicker
            recipe={pickerFor.recipe}
            weekStart={weekStart}
            entries={plannerEntries}
            loaded={plannerLoadedWeek === weekStart}
            weekend={weekend}
            initialSlot={plannerTarget}
            onConfirm={async (slot, week) => {
              const { recipe, leftover } = pickerFor;
              setPickerFor(null);
              if (leftover) await handlePlaceLeftoverItem(leftover, slot, week);
              else if (!(await handlePlanRecipe(recipe, slot, week))) showToast(t("app.slotsFull"));
            }}
            onClose={() => setPickerFor(null)}
          />
        )}
        {leaveFor && (
          <ConfirmDialog
            message={t("app.leaveUnsaved")}
            stayLabel={t("editor.keepEditing")}
            leaveLabel={t("editor.discard")}
            onStay={() => setLeaveFor(null)}
            onLeave={() => {
              const next = leaveFor;
              setLeaveFor(null);
              showTab(next);
            }}
          />
        )}
        {examplesSheet && (
          <ConfirmDialog
            message={examplesSheet.message}
            lines={examplesSheet.lines}
            note={examplesSheet.note}
            stayLabel={t("examples.cancel")}
            leaveLabel={examplesSheet.leaveLabel}
            onStay={() => setExamplesAsk(null)}
            onLeave={examplesSheet.onLeave}
          />
        )}
        {pickupOpen && pickup && <PickupDays pickup={pickup} onSave={savePickup} onClose={() => setPickupOpen(false)} />}
        {stillGood && !firstOpen && <StillGood checks={stillGood} onDone={finishStillGood} />}
        {binNight && !stillGood && !firstOpen && <BinNight rows={binNight.rows} bins={binNight.bins} fixes={binFixes} onFix={fixBin} onDone={finishBinNight} />}
        {firstOpen && (
          <FirstOpen
            start={firstOpen}
            name={shownName}
            onChoose={firstOpen === "welcome" ? chooseFirstOpen : undefined}
            addItem={handleAddPantryItem}
            onClose={closeFirstOpen}
          />
        )}
        <CookedViewHost
          open={cookedOpen}
          userId={user.id}
          pantryInventory={pantryInventory}
          setPantryInventory={setPantryInventory}
          shelfName={(id) => shelfOptions(pantryLocations, inventoryLayout).find((s) => s.id === id)?.label || id}
          shelfIds={shelfSetOf(orderedSections(pantryLocations, inventoryLayout))}
          entries={[...plannerEntries, ...upcomingEntries]}
          addItem={handleAddPantryItem}
          setCooked={setMealCooked}
          linkMeals={linkLeftoverMeals}
          showToast={showToast}
          onRecipeUpdated={handleRecipeUpdated}
          showCooking={showCooking}
          onShowCooking={saveShowCooking}
          onClosed={handleCookedClosed}
        />
        {burst && (
          <div className="ck-confetti" aria-hidden="true">
            <StoreConfetti key={burst} burst />
          </div>
        )}
        {feedback && (
          <FeedbackForm
            preset={feedback}
            page={tab}
            onClose={() => setFeedback(null)}
            onSent={() => {
              setFeedback(null);
              showToast(t("feedback.thanks"));
            }}
          />
        )}
        <Toast toast={toast} onClose={() => closeToast(toast)} />
      </div>
      {/* A shelf carried by its grip is the shelf itself moving, with no copy: with the
          overlay up, dnd-kit would not move it. */}
      {activeDragItem?.data.current?.type !== SHELF_DRAG && (
        <DragOverlay dropAnimation={null} modifiers={activeDragItem?.data.current?.storeDrag ? [centreAboveFinger] : undefined}>
          {activeDragItem && <DragPreview active={activeDragItem} copy={copyDrag} />}
        </DragOverlay>
      )}
    </DndContext>
  );

  // Anything under here that offers the Feedback form (Help, an error message) opens it
  // through the context.
  return (
    <FeedbackContext.Provider value={openFeedback}>
      <MyPhotoContext.Provider value={photoUrl}>
        <InventoryLinksContext.Provider value={user.isAdmin ? linksApi : null}>{app}</InventoryLinksContext.Provider>
        {photoSheetOpen && (
          <ProfilePhotoSheet
            name={shownName || user.email}
            photoUrl={photoUrl}
            isPhone={isPhone}
            onClose={() => setPhotoSheetOpen(false)}
            onSaved={setPhotoUrl}
            onToast={showToast}
          />
        )}
        {tab === "home" && !aboutYouOpen && <AboutYouAsk onOpen={() => setAboutYouOpen(true)} />}
        {aboutYouOpen && <AboutYouSheet isPhone={isPhone} onClose={() => setAboutYouOpen(false)} onToast={showToast} />}
      </MyPhotoContext.Provider>
    </FeedbackContext.Provider>
  );
}

// One row of the account menu: its icon and words, filled ink while its page is open.
// `quiet`: the softer Log out row at the end.
function AccountMenuRow({ action, onPick, quiet }) {
  return (
    <button
      type="button"
      className={`account-menu-row${quiet ? " is-quiet" : ""}`}
      aria-current={action.current ? "page" : undefined}
      onClick={() => onPick(action)}
    >
      <StatsIcon name={action.icon} />
      <span className="account-menu-label">{action.label}</span>
    </button>
  );
}
