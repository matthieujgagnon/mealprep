import { useEffect, useMemo, useRef, useState } from "react";
import { Finder } from "./Finder.jsx";
import { HintStrip } from "./RisoControls.jsx";
import { PlannerBoard } from "./PlannerBoard.jsx";
import { PlannerBoardPhone } from "./PlannerBoardPhone.jsx";
import { PlannerHeader } from "./PlannerHeader.jsx";
import { TrashZone } from "./TrashZone.jsx";
import { PlanAgainBar, WeekendMenu } from "./PlannerExtras.jsx";
import { PlannedCard, SlotCard } from "./PlannerCards.jsx";
import { MealMaker } from "./MealMaker.jsx";
import { useFinder } from "../hooks/useFinder.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { api } from "../api.js";
import { useLiveEntries } from "../lib/recipeStore.js";
import { currentWeekStart, formatDayLabel, isCurrentWeek, shiftWeek, toDateKey } from "../lib/dates.js";
import { mealEating } from "../lib/leftovers.js";
import { MEAL_LABEL, DAY_SHORT, isCustomNote, pageOfDay, slotLabel, todayIndex } from "../lib/plannerSlots.js";
import { clampPage } from "../lib/plannerPhone.js";
import { nextWeekNudge } from "../lib/homeWeek.js";
import { t } from "../i18n/index.js";

// The Planner tab (design: docs/design/riso-v2-planner-desktop, and for the phone
// docs/design/riso-v2-planner-mobile-v2): the week board with the one shared
// recipe finder under it, on a computer and on a phone. The phone is the same
// page: its board (`PlannerBoardPhone`) shows three days at a time, the cards
// that open beside a slot open under the slot's row instead (the same two cards,
// `inline`), the weekend's settings are in the calendar, and the finder is the
// same panel at the bottom of the page. While a card is held, a trash strip
// (`TrashZone`) takes the bottom of the screen.
//
// App.jsx owns the planner's data and what changes it (so the board and every
// other tab stay in step), and the pieces every page shares: the recipe card,
// the slot picker and the toast. This component owns what is on screen here:
// the finder, the cards that open beside a slot, the weekend menu and the
// leftovers mode. Only one overlay is open at a time: `overlay` is
//   { type: "slot", slot, el, mealIndex, note, entryId }  an empty slot's card (or a note's, to edit)
//   { type: "planned", entry, slot, el, mealIndex }       a planned meal's card
//   { type: "weekend" }                                   the weekend menu
//   { type: "meal", slot }                                the meal maker, for that slot
// and the shared recipe card and slot picker (App.jsx) are above them.
//
//   actions.placeRecipe(recipe, slot?)  puts a recipe in `slot`, else the target
//                                       slot, else the next empty one; resolves
//                                       with the slot, or null when the week is
//                                       full (App shows the toast and its Undo)
//   actions.placeLeftover(recipe, slot), markBlank(slot), saveSlotNote(slot, text),
//   actions.removeEntry(id), clearDay(dayOfWeek), toast(message, undo?),
//   actions.cycleState(id, { toast })  plain -> leftovers -> already have -> plain; with
//                                       `toast` the shared toast says it, with Undo (a phone),
//   actions.makePlate(parts, title, slot)  saves the meal maker's plate and plans it in `slot`
//   actions.copyLastWeek()  fills the empty slots from last week; resolves with how many it copied
//   onOpenRecipe(recipe, from?)  opens the shared recipe card
//   onRequestPlan(recipe)        opens the shared slot picker
//   onOpenRecipeCard(recipeId)   "Cook": the recipe's card

export function Planner({
  user,
  recipes,
  entries,
  weekStart,
  onChangeWeek,
  weekend,
  onWeekendChange,
  pantryInventory,
  pantryLocations,
  inventoryLayout,
  kitchen,
  grocery,
  target,
  onTargetChange,
  initialMainId,
  onInitialMainConsumed,
  actions,
  onOpenRecipe,
  openRecipeId,
  onRequestPlan,
  onRequestPlanLeftover,
  onOpenRecipeCard,
}) {
  const phone = useIsPhone();
  const finder = useFinder();
  const [overlay, setOverlay] = useState(null);
  const [leftoverMode, setLeftoverMode] = useState(false);
  // "Plan again" on a prepared meal's or a note's card: the planned entry being copied
  // into each empty slot tapped next, until Done (or the week changes).
  const [copySource, setCopySource] = useState(null);
  const boardRef = useRef(null);

  // A phone shows three days at a time: the page with today opens first (the
  // first page for another week), and a new week starts there again, without
  // sliding. The page is reset while rendering the new week (not in an effect
  // after it), so the board's "instant" render for a changed week already has the
  // right page; an effect left a second render where the board slid there.
  const firstPage = () => pageOfDay(isCurrentWeek(weekStart) ? todayIndex() : 0);
  const [page, setPage] = useState(firstPage);
  const [pageWeek, setPageWeek] = useState(weekStart);
  if (pageWeek !== weekStart) {
    setPageWeek(weekStart);
    setPage(firstPage());
  }

  const mainRecipe = finder.mainId ? recipes.find((r) => r.id === finder.mainId) || null : null;

  // Takes the person to the finder: on a computer the cursor goes in its search
  // box; on a phone the page scrolls to it and opens it (the keyboard is left
  // closed until the search bar is tapped, so the results stay in view).
  function showFinder() {
    if (!phone) {
      finder.focusSearch();
      return;
    }
    finder.setOpen(true);
    requestAnimationFrame(() => finder.rootRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  }

  // Home's "Add a recipe" arrives here with a target slot already chosen.
  useEffect(() => {
    if (target) showFinder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Plan around this" (the recipe card's ⋯ menu)
  // arrive with a Main meal to open the finder on.
  useEffect(() => {
    if (initialMainId) {
      finder.setMainMeal(initialMainId);
      onInitialMainConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMainId]);

  // How many meals last week has: "Copy last week" is off when it is empty.
  const [lastWeekRows, setLastWeekRows] = useState([]);
  const lastWeekCount = useLiveEntries(lastWeekRows).length; // through the recipe store: a deleted recipe's meals are not there to copy
  useEffect(() => {
    let cancelled = false;
    api
      .listPlanner(shiftWeek(weekStart, -1))
      .then((rows) => !cancelled && setLastWeekRows(rows))
      .catch(() => !cancelled && setLastWeekRows([]));
    return () => {
      cancelled = true;
    };
  }, [weekStart, entries]);

  // How many meals next week has, for "Next week: 5 planned →" when the rest of this week is
  // empty (lib/homeWeek.js nextWeekNudge). Only looked up on this week.
  const [nextWeekRows, setNextWeekRows] = useState([]);
  const nextWeekCount = useLiveEntries(nextWeekRows).length;
  useEffect(() => {
    if (!isCurrentWeek(weekStart)) {
      setNextWeekRows([]);
      return undefined;
    }
    let cancelled = false;
    api
      .listPlanner(shiftWeek(weekStart, 1))
      .then((rows) => !cancelled && setNextWeekRows(rows))
      .catch(() => !cancelled && setNextWeekRows([]));
    return () => {
      cancelled = true;
    };
  }, [weekStart, entries]);
  const nextWeekPlanned = isCurrentWeek(weekStart) ? nextWeekNudge(entries, todayIndex(), nextWeekCount) : 0;

  // Leftovers only make sense while there is a Main meal.
  useEffect(() => {
    if (!mainRecipe) setLeftoverMode(false);
  }, [mainRecipe]);

  // One overlay at a time: the recipe card opening closes the others.
  useEffect(() => {
    if (openRecipeId) setOverlay(null);
  }, [openRecipeId]);

  // The meals from today on: what the finder's ranking counts as already planned.
  const upcomingPlanner = useMemo(
    () => entries.filter((e) => weekStart !== currentWeekStart() || e.dayOfWeek >= todayIndex()),
    [entries, weekStart]
  );

  function open(next) {
    setOverlay(next);
  }
  const close = () => setOverlay(null);

  // A slot's current meal in words, for "Replaces ..." (nothing for an empty slot).
  function titleInSlot(slot) {
    const entry = slot && entries.find((e) => e.dayOfWeek === slot.dayOfWeek && e.mealType === slot.mealType);
    if (!entry) return null;
    if (!entry.recipe?.isPlaceholder) return entry.recipe.title;
    return isCustomNote(entry) ? entry.recipe.title : t("planner.blankName");
  }

  // Puts a recipe in the target slot, else the next empty one.
  async function plan(recipe) {
    const slot = await actions.placeRecipe(recipe);
    if (!slot) actions.toast(t("app.slotsFull"));
  }

  // The +, on a computer and on a phone: into the target slot when there is one,
  // else the shared slot picker, to choose where.
  function add(recipe) {
    if (target) plan(recipe);
    else onRequestPlan(recipe);
  }

  // A leftover from Inventory (the finder's « Restes · ... » cards): into the target
  // slot, else the shared slot picker.
  function addLeftover({ item }) {
    if (target) {
      actions.placeLeftoverItem(item, target);
      onTargetChange(null);
    } else onRequestPlanLeftover(item);
  }

  async function placeLeftover(slot) {
    if (mainRecipe) await actions.placeLeftover(mainRecipe, slot);
  }

  // On a phone the card is under the slot: tapping that slot again closes it.
  const isOpenSlot = (slot) => phone && overlay?.slot && overlay.slot.dayOfWeek === slot.dayOfWeek && overlay.slot.mealType === slot.mealType;

  function handleEmptyClick(slot, el, mealIndex) {
    if (copySource) {
      actions.copyNote(copySource, slot);
      return;
    }
    if (leftoverMode && mainRecipe) {
      placeLeftover(slot);
      return;
    }
    open(isOpenSlot(slot) ? null : { type: "slot", slot, el, mealIndex, note: null });
  }

  function handleNoteClick(entry, el, mealIndex) {
    const slot = { dayOfWeek: entry.dayOfWeek, mealType: entry.mealType };
    open(isOpenSlot(slot) ? null : { type: "slot", slot, el, mealIndex, note: entry.recipe.title, entryId: entry.id });
  }

  function handleCardClick(entry, el, mealIndex) {
    const slot = { dayOfWeek: entry.dayOfWeek, mealType: entry.mealType };
    open(isOpenSlot(slot) ? null : { type: "planned", entry, slot, el, mealIndex });
  }

  const leftovers = mainRecipe
    ? {
        active: leftoverMode,
        onToggle: () => {
          setLeftoverMode((on) => !on);
          // On a phone the board is above the finder: bring it into view to tap a slot.
          if (phone && !leftoverMode) boardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
        },
      }
    : undefined;

  const replacing = target ? titleInSlot(target) : null;
  const finderNode = (
    <Finder
      finder={finder}
      recipes={recipes}
      pantryInventory={pantryInventory}
      pantryLocations={pantryLocations}
      inventoryLayout={inventoryLayout}
      kitchen={kitchen}
      upcomingEntries={upcomingPlanner}
      draggable
      target={target}
      targetLabel={target ? slotLabel(target) : ""}
      targetNotice={replacing ? t("finder.replaces", { title: replacing }) : null}
      onClearTarget={() => onTargetChange(null)}
      onAdd={add}
      onOpenRecipe={onOpenRecipe}
      openId={openRecipeId}
      leftovers={leftovers}
      onAddLeftover={addLeftover}
    />
  );

  // What the open planned meal is marked as (a phone's card says it and steps it).
  const openEntry = overlay?.type === "planned" ? entries.find((e) => e.id === overlay.entry.id) || overlay.entry : null;
  const openState = openEntry?.alreadyHave ? "have" : openEntry?.isLeftover ? "leftover" : "none";

  // "How many did you eat?": the leftovers in Inventory this meal eats from (lib/leftovers.js mealEating).
  const eating = openEntry ? mealEating(openEntry, pantryInventory, toDateKey(new Date())) : null;

  // "Wed 7 · Breakfast", the title of the card under a slot's row on a phone.
  const inlineTitle = (slot) =>
    t("planner.slotInlineTitle", {
      day: DAY_SHORT[slot.dayOfWeek],
      num: formatDayLabel(weekStart, slot.dayOfWeek).dayNum,
      meal: MEAL_LABEL[slot.mealType],
    }).toUpperCase();

  // The two cards that open from a slot: beside it on a computer, under its row
  // on a phone (`inline`, drawn by the phone board).
  const cardProps = overlay?.slot ? { slot: overlay.slot, mealIndex: overlay.mealIndex, anchor: overlay.el, board: boardRef.current, inline: phone, inlineTitle: inlineTitle(overlay.slot) } : null;
  const slotCard =
    overlay?.type === "slot" ? (
      <SlotCard
        key={`${overlay.slot.dayOfWeek}-${overlay.slot.mealType}`}
        {...cardProps}
        note={overlay.note}
        onRecipe={() => {
          const { slot } = overlay;
          close();
          onTargetChange(slot);
          showFinder();
        }}
        onMeal={() => open({ type: "meal", slot: overlay.slot })}
        onSaveNote={async (text) => {
          const { slot } = overlay;
          close();
          await actions.saveSlotNote(slot, text);
        }}
        onBlank={async () => {
          const { slot } = overlay;
          close();
          await actions.markBlank(slot);
        }}
        onRemoveNote={async () => {
          const { entryId } = overlay;
          close();
          await actions.removeEntry(entryId);
        }}
        onPlanAgain={
          overlay.entryId
            ? () => {
                const source = entries.find((e) => e.id === overlay.entryId);
                close();
                if (source) setCopySource(source);
              }
            : undefined
        }
        onClose={close}
      />
    ) : null;
  const plannedCard =
    overlay?.type === "planned" ? (
      <PlannedCard
        key={`${overlay.slot.dayOfWeek}-${overlay.slot.mealType}-${overlay.entry.id}`}
        {...cardProps}
        recipe={overlay.entry.recipe}
        kitchen={kitchen}
        grocery={grocery}
        state={openState}
        cooked={!!openEntry?.cookedAt}
        eat={eating?.eat ? { ...eating.eat, onEat: (n) => actions.eatLeftovers(openEntry, n) } : null}
        eaten={eating?.eaten || null}
        onCycle={() => actions.cycleState(openEntry.id, { toast: true })}
        onCooked={
          openEntry?.isLeftover
            ? undefined
            : () => {
                const entry = openEntry;
                close();
                actions.cooked(entry);
              }
        }
        onCook={() => {
          const { recipe } = overlay.entry;
          close();
          onOpenRecipeCard(recipe.id);
        }}
        onBase={() => {
          const { recipe } = overlay.entry;
          close();
          finder.setMainMeal(recipe.id);
          setLeftoverMode(true);
        }}
        onReplace={() => {
          const { slot } = overlay;
          close();
          onTargetChange(slot);
          showFinder();
        }}
        onClose={close}
      />
    ) : null;
  const inline = phone && (slotCard || plannedCard) ? { slot: overlay.slot, planned: !!plannedCard, node: slotCard || plannedCard } : null;

  // The empty slots wait for a tap: "copy" while Plan again is on, else true in leftover mode.
  const boardMode = copySource ? "copy" : leftoverMode;
  // The how-it-works tip: three short lines, on a phone too (the rest is in Help).
  const hintLines = [t("planner.hint1"), t("planner.hint2"), t("planner.hint3")];

  return (
    <>
      <PlannerHeader
        weekStart={weekStart}
        onChangeWeek={(w) => {
          onChangeWeek(w);
          onTargetChange(null);
          setCopySource(null);
          close();
        }}
        lastWeekCount={lastWeekCount}
        nextWeekPlanned={nextWeekPlanned}
        onCopyLastWeek={actions.copyLastWeek}
        page={page}
        onPage={(p) => setPage(clampPage(p))}
        weekend={weekend}
        onWeekendChange={onWeekendChange}
      />
      {copySource && <PlanAgainBar entry={copySource} items={pantryInventory} onDone={() => setCopySource(null)} />}
      {phone ? (
        <PlannerBoardPhone
          entries={entries}
          leftoverItems={pantryInventory}
          weekStart={weekStart}
          weekend={weekend}
          boardRef={boardRef}
          page={page}
          onPageChange={(p) => setPage(clampPage(p))}
          selectedSlot={overlay?.type === "slot" || overlay?.type === "planned" ? overlay.slot : target}
          leftoverMode={boardMode}
          onCardClick={handleCardClick}
          onNoteClick={handleNoteClick}
          onRemove={actions.removeEntry}
          onClearDay={actions.clearDay}
          onCycleState={actions.cycleState}
          onEmptyClick={handleEmptyClick}
          inline={inline}
        />
      ) : (
        <PlannerBoard
          entries={entries}
          leftoverItems={pantryInventory}
          weekStart={weekStart}
          weekend={weekend}
          boardRef={boardRef}
          selectedSlot={overlay?.type === "slot" || overlay?.type === "planned" ? overlay.slot : target}
          leftoverMode={boardMode}
          onCardClick={handleCardClick}
          onNoteClick={handleNoteClick}
          onRemove={actions.removeEntry}
          onClearDay={actions.clearDay}
          onCycleState={actions.cycleState}
          onEmptyClick={handleEmptyClick}
          onWeekendMenu={() => open(overlay?.type === "weekend" ? null : { type: "weekend" })}
          overlay={overlay?.type === "weekend" ? <WeekendMenu weekend={weekend} onChange={onWeekendChange} onClose={close} /> : null}
        />
      )}
      <HintStrip userId={user.id} screenKey="planner-v8" items={hintLines} />
      <section className="riso-planner-finder" aria-label={t("finder.panelAria")}>
        {finderNode}
      </section>

      {!phone && slotCard}
      {overlay?.type === "meal" && (
        <MealMaker
          slotName={slotLabel(overlay.slot)}
          kitchen={kitchen}
          onSave={async (parts, title) => {
            await actions.makePlate(parts, title, overlay.slot);
            close();
          }}
          onClose={close}
        />
      )}
      {!phone && plannedCard}
      {phone && <TrashZone />}
    </>
  );
}
