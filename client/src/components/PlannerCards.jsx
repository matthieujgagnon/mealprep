import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TimePill } from "./RisoPills.jsx";
import { IngredientMarks } from "./IngredientMarks.jsx";
import { recipeHave } from "../lib/inventoryMatch.js";
import { formatRecipeTime, recipeSlotCaption, recipeTotalMinutes } from "../lib/mealSlots.js";
import { slotLabel } from "../lib/plannerSlots.js";
import { placeBeside, viewSize } from "../lib/placeInWindow.js";
import { formatFractionQuantity } from "../lib/units.js";
import { RecipePhoto } from "./RecipePhoto.jsx";
import { t } from "../i18n/index.js";

// The two cards that open beside a slot on the Planner (design: docs/design/
// riso-v2-planner-desktop, "Adding to a slot" and "Opening and removing a
// planned meal"): the empty slot's card (Recipe / Note / Empty card) and the
// planned meal's card (a preview, then Cook, Use as a base and Replace). They
// share a shell: 440px wide, to the right of the clicked slot when it fits
// inside the board and to the left when it does not; a Breakfast slot's card is
// top-aligned with it, the other rows' cards are bottom-aligned (they open
// upward). Closing: ×, Escape, or a click outside. On a phone (`inline`) the same
// cards, with the same rules, open directly under the tapped slot's row on the
// board and push the rows below down, with a notch pointing at the slot (design:
// docs/design/riso-v2-planner-mobile-v2): the same three tiles in the same
// colours (Recipe blue, Note yellow, Nothing planned white; on the planned meal
// Cook blue, Use as a base yellow, Replace white). The board places the card.

// The card sits beside its slot through the one "keep it inside the window" rule
// (lib/placeInWindow.js, shared with the week calendar's day card).
function useBesideSlot({ anchor, board, mealIndex }, deps) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    const card = ref.current;
    if (!card || !anchor?.isConnected) return;
    const view = viewSize();
    const placed = placeBeside({
      anchor: anchor.getBoundingClientRect(),
      size: { width: card.offsetWidth, height: card.offsetHeight },
      view,
      prefer: "right",
      align: mealIndex === 0 ? "top" : "bottom",
      limit: board?.getBoundingClientRect() || { left: 0, right: view.width },
    });
    setPos({ left: placed.left + window.scrollX, top: placed.top + window.scrollY });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, board, mealIndex, ...deps]);

  return { ref, style: pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" } };
}

function useCloseOutside(ref, anchor, onClose, enabled = true) {
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose();
    const onDown = (e) => {
      // A layer opened from this card (riso-link-layer) sits outside it: a tap in it is not outside.
      if (e.target.closest?.(".riso-link-layer")) return;
      if (!ref.current?.contains(e.target) && !anchor?.contains(e.target)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [ref, anchor, onClose, enabled]);
}

function CardShell({ cardRef, style, label, caps, title, className = "", onClose, children }) {
  return createPortal(
    <div ref={cardRef} className={`riso-theme riso-slotcard${className ? ` ${className}` : ""}`} data-theme="light" role="dialog" aria-label={label} style={style}>
      <div className="riso-slotcard-head">
        <div>
          <span className="riso-slotcard-caps">{caps}</span>
          <h2 className="riso-slotcard-title">{title}</h2>
        </div>
        <button type="button" className="riso-slotcard-close" aria-label={t("common.close")} onClick={onClose}>
          ×
        </button>
      </div>
      {children}
    </div>,
    document.body
  );
}

// The card on a phone: under the slot's row, inside the board (which gives it
// its place and the notch's position). Escape closes it.
function InlineShell({ label, className = "", onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={`pmi${className ? ` ${className}` : ""}`} role="dialog" aria-label={label}>
      <span className="pmi-notch" aria-hidden="true" />
      {children}
    </div>
  );
}

// A tile's glyph above its label, on a phone.
const Glyph = ({ children }) => (
  <span className="pmi-glyph" aria-hidden="true">
    {children}
  </span>
);

const QUICK = ["q1", "q2", "q3", "q4"];

// The empty slot's card. `note` is the existing note's text when a note slot
// was clicked (the card opens on the Note tile with it filled in).
export function SlotCard({ slot, mealIndex, anchor, board, inline = false, inlineTitle, note, onRecipe, onMeal, onSaveNote, onBlank, onRemoveNote, onPlanAgain, onClose }) {
  const [mode, setMode] = useState(note != null ? "note" : null); // null | "note"
  const [text, setText] = useState(note || "");
  // "Nothing planned" asks twice: the first click turns the tile ink ("✓ Confirm",
  // with a pink shadow; blue is Recipe), the second marks the slot. Anything else
  // clicked, or Escape, puts the tile back.
  const [confirming, setConfirming] = useState(false);
  const { ref, style } = useBesideSlot({ anchor: inline ? null : anchor, board, mealIndex }, [mode]);
  useCloseOutside(ref, anchor, onClose, !inline);
  const inputRef = useRef(null);
  const blankRef = useRef(null);

  useEffect(() => {
    if (mode === "note") inputRef.current?.focus();
  }, [mode]);

  useEffect(() => {
    if (!confirming) return undefined;
    // Capture on window, so this Escape cancels the question only and does not
    // also close the card (useCloseOutside listens on document).
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setConfirming(false);
    };
    const onDown = (e) => {
      if (!blankRef.current?.contains(e.target)) setConfirming(false);
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown);
    };
  }, [confirming]);

  const canSave = text.trim() !== "";
  const save = () => canSave && onSaveNote(text.trim());

  const body = (
    <>
      <div className={`riso-slotcard-buttons${inline ? " inline" : ""}${onMeal ? " four" : ""}`} role="group">
        <button type="button" className="riso-slotcard-btn recipe" onClick={onRecipe}>
          {inline && <Glyph>+</Glyph>}
          {t("planner.slotRecipe")}
        </button>
        {onMeal && (
          <button type="button" className="riso-slotcard-btn meal" onClick={onMeal}>
            {inline && <Glyph>◐</Glyph>}
            {t("planner.slotMeal")}
          </button>
        )}
        <button type="button" className={`riso-slotcard-btn note${mode === "note" ? " selected" : ""}`} aria-pressed={mode === "note"} onClick={() => setMode("note")}>
          {inline && <Glyph>✎</Glyph>}
          {t("planner.slotNote")}
        </button>
        <button
          ref={blankRef}
          type="button"
          className={`riso-slotcard-btn blank${confirming ? " confirming" : ""}`}
          aria-label={confirming ? t("planner.slotConfirmAria", { slot: slotLabel(slot) }) : undefined}
          onClick={() => {
            if (!confirming) {
              setMode(null);
              setConfirming(true);
            } else {
              onBlank();
            }
          }}
        >
          {inline && <Glyph>{confirming ? "✓" : "○"}</Glyph>}
          {confirming ? (inline ? t("planner.slotConfirm") : `✓ ${t("planner.slotConfirm")}`) : t("planner.slotBlank")}
        </button>
      </div>

      {mode === "note" && (
        <div className="riso-slotcard-form">
          <input
            ref={inputRef}
            type="text"
            className="riso-slotcard-input"
            value={text}
            maxLength={80}
            placeholder={t("planner.noteType")}
            aria-label={t("planner.writeOnSlot")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return; // mid-emoji or accent: not a save
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              }
            }}
          />
          <div className="riso-slotcard-quick">
            {QUICK.map((key) => (
              <button
                key={key}
                type="button"
                className="riso-slotcard-quickpill"
                onClick={() => {
                  setText(t(`planner.${key}`));
                  inputRef.current?.focus();
                }}
              >
                {t(`planner.${key}`)}
              </button>
            ))}
          </div>
          <div className="riso-slotcard-actions">
            <button type="button" className={`riso-slotcard-save${canSave ? " ready" : ""}`} disabled={!canSave} onClick={save}>
              {t("planner.saveNote")}
            </button>
            {note != null && onPlanAgain && (
              <button type="button" className="riso-slotcard-again" onClick={onPlanAgain}>
                {t("planner.planAgain")}
              </button>
            )}
            {note != null && (
              <button type="button" className="riso-slotcard-remove" onClick={onRemoveNote}>
                {t("planner.removeNote")}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );

  if (inline) {
    return (
      <InlineShell label={t("tray.addTo", { slot: slotLabel(slot) })} className="slot" onClose={onClose}>
        <div className="pmi-head">
          <span className="pmi-caps">{inlineTitle}</span>
          <button type="button" className="pmi-close" aria-label={t("common.close")} onClick={onClose}>
            ✕
          </button>
        </div>
        {body}
      </InlineShell>
    );
  }

  return (
    <CardShell cardRef={ref} style={style} label={t("tray.addTo", { slot: slotLabel(slot) })} caps={t("finder.addTo")} title={slotLabel(slot)} className="slot" onClose={onClose}>
      {body}
    </CardShell>
  );
}

// The planned meal's buttons, the same on a computer and a phone (design: Option A
// of the "Planner copy and meal card" canvas, Dec 12 2026): Cook (blue) and I cooked
// this (yellow) side by side, then Use as a base and Replace as two quiet links under
// a dashed line. A leftover has no I cooked this (`onCooked` is undefined): Cook
// takes the whole row. Once the meal is cooked, a small tag says so under the row.
// On a leftover that asks how many were eaten (`quietCook`), We ate 2 is the card's one blue
// button and Cook joins the quiet links.
function PlannedActions({ title, cooked, quietCook = false, onCook, onCooked, onBase, onReplace }) {
  return (
    <div className="riso-plannedcard-actions">
      {!quietCook && (
        <div className={`riso-plannedcard-main${onCooked ? "" : " single"}`}>
          <button type="button" className="riso-plannedcard-btn primary" onClick={onCook}>
            {t("planner.cook")}
          </button>
          {onCooked && (
            <button type="button" className="riso-plannedcard-btn cooked" aria-label={t("cooked.buttonAria", { title })} onClick={onCooked}>
              {t("cooked.button")}
            </button>
          )}
        </div>
      )}
      {onCooked && cooked && <span className="riso-plannedcard-cooked-tag">{t("cooked.status")}</span>}
      <div className="riso-plannedcard-more">
        {quietCook && (
          <button type="button" className="riso-plannedcard-link" onClick={onCook}>
            {t("planner.cook")}
          </button>
        )}
        <button type="button" className="riso-plannedcard-link" onClick={onBase}>
          <span aria-hidden="true">↳ </span>
          {t("planner.baseShort")}
        </button>
        <button type="button" className="riso-plannedcard-link" onClick={onReplace}>
          <span aria-hidden="true">⇄ </span>
          {t("planner.replaceShort")}
        </button>
      </div>
    </div>
  );
}

const portionsText = (n) => formatFractionQuantity(n);

// What is left of the leftovers, big, and where: « 4 left in the freezer ».
function EatLeft({ left, place }) {
  return (
    <div className="riso-eat-left">
      <span className="riso-eat-left-n">{portionsText(left)}</span>
      <span className="riso-eat-left-text">{left > 0 ? t(`planner.ate.left.${place}`) : t("planner.ate.noneLeft")}</span>
    </div>
  );
}

// "How many did you eat?" on a planned leftover's card, the day of the meal or after (design: the
// "Leftover portions" canvas, Dec 2026). `eat` is { left, place, onEat(n) }: the portions its Inventory
// leftovers have and where they are kept; We ate 2 takes them off at once. Once answered, `eaten`
// ({ portions, left, place }) says so instead; the message at the bottom has Undo.
function EatLeftovers({ eat, eaten }) {
  const [n, setN] = useState(() => Math.min(1, eat?.left ?? 1));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (eaten) {
    return (
      <div className="riso-eat" role="status">
        <span className="riso-eat-question">✓ {t("planner.ate.eaten", { count: eaten.portions })}</span>
        <EatLeft left={eaten.left} place={eaten.place} />
      </div>
    );
  }
  const count = Math.min(n, eat.left);
  async function save() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await eat.onEat(count);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="riso-eat">
      <div className="riso-eat-row">
        <span className="riso-eat-question">{t("planner.ate.question")}</span>
        <div className="riso-eat-stepper" role="group" aria-label={t("planner.ate.question")}>
          <button type="button" aria-label={t("planner.ate.less")} disabled={count <= 1} onClick={() => setN(Math.max(1, Math.ceil(count) - 1))}>
            −
          </button>
          <output aria-live="polite">{portionsText(count)}</output>
          <button type="button" aria-label={t("planner.ate.more")} disabled={count >= eat.left} onClick={() => setN(Math.min(eat.left, count + 1))}>
            +
          </button>
        </div>
      </div>
      <EatLeft left={Math.round((eat.left - count) * 1000) / 1000} place={eat.place} />
      <button type="button" className="riso-plannedcard-btn primary riso-eat-save" disabled={busy} onClick={save}>
        {t("planner.ate.button", { count: portionsText(count) })}
      </button>
      {failed ? (
        <p className="riso-eat-note" role="alert">
          {t("planner.ate.failed")}
        </p>
      ) : (
        <p className="riso-eat-note">{t("planner.ate.later")}</p>
      )}
    </div>
  );
}

// What a planned meal's status line says on a phone: leftovers and already have
// win; otherwise how much there is to buy.
function statusText(state, buyCount) {
  if (state === "leftover") return t("planner.statusLeftover");
  if (state === "have") return t("planner.statusHave");
  return buyCount === 0 ? t("planner.statusNothingToBuy") : t("planner.statusToBuy", { count: buyCount });
}

// The one line that stands for the ingredients on a computer. Clicking it unfolds the pills.
function haveSummary(have, buy, isOnList) {
  // One part per group of the unfolded pills, each with the dot of its mark: blue in your
  // Inventory, green on your list, dashed to add (« You have 3 · 5 on your list · 4 to add »).
  const parts = [];
  if (have.length > 0) parts.push({ kind: "have", text: t("planner.cardHave", { count: have.length }) });
  if (buy.length === 0) parts.push({ kind: "ready", text: t("planner.statusNothingToBuy") });
  const listed = buy.filter((item) => isOnList(item.name)).length;
  if (listed > 0) parts.push({ kind: "listed", text: t("planner.cardOnList", { count: listed }) });
  if (buy.length - listed > 0) parts.push({ kind: "toadd", text: t("planner.cardToAdd", { count: buy.length - listed }) });
  return parts;
}

// The planned meal's card: the photo, the time and one line for the ingredients,
// then the buttons (PlannedActions). On a phone (`inline`) it is the compact card
// under the row: the photo, the slot, the name, the time and a status that is also
// a button: `state` ("none", "leftover" or "have") says what the meal is marked as,
// and tapping the status (`onCycle`) steps it plain -> leftovers -> already have ->
// plain (a computer has the round ✓ on the card for that). On a computer the
// ingredient line unfolds the ingredient pills in three groups (In your Inventory, On
// your grocery list, Not on your list yet: tap one to put it on the list or take it
// off); the steps are in Cook.
// "I cooked this" (`onCooked`) opens the finished view; `cooked` says it was.
// `eat` / `eaten`: a leftover that asks how many were eaten, or was answered (EatLeftovers).
export function PlannedCard({ slot, mealIndex, anchor, board, inline = false, inlineTitle, recipe, kitchen, grocery, state = "none", cooked = false, eat = null, eaten = null, onCycle, onCook, onCooked, onBase, onReplace, onClose }) {
  const [showMarks, setShowMarks] = useState(false);
  const { ref, style } = useBesideSlot({ anchor: inline ? null : anchor, board, mealIndex }, [recipe?.id, showMarks, !!eaten]);
  useCloseOutside(ref, anchor, onClose, !inline);
  const { have, buy } = recipeHave(recipe, kitchen);
  const slotName = recipeSlotCaption(recipe);
  const actions = <PlannedActions title={recipe.title} cooked={cooked} quietCook={!!(eat || eaten)} onCook={onCook} onCooked={onCooked} onBase={onBase} onReplace={onReplace} />;

  const eating = eat || eaten ? <EatLeftovers eat={eat} eaten={eaten} /> : null;

  if (inline) {
    const status = statusText(state, buy.length);
    const time = formatRecipeTime(recipeTotalMinutes(recipe));
    return (
      <InlineShell label={recipe.title} onClose={onClose}>
        <div className="pmi-rec">
          <div className="pmi-photo">{recipe.photoUrl ? <RecipePhoto src={recipe.photoUrl} alt="" /> : null}</div>
          <div className="pmi-info">
            <span className="pmi-caps">{inlineTitle}</span>
            <h3 className="pmi-name">{recipe.title}</h3>
            <div className="pmi-facts">
              {time && <span>{time}</span>}
              {eaten ? (
                <span>{t("planner.ate.status")}</span>
              ) : (
                <button type="button" className={`pmi-status ${state}`} aria-label={t("planner.markStatusAria", { status })} onClick={onCycle}>
                  {status}
                  <span aria-hidden="true"> ⟳</span>
                </button>
              )}
            </div>
          </div>
          <button type="button" className="pmi-close" aria-label={t("common.close")} onClick={onClose}>
            ✕
          </button>
        </div>
        {eating}
        {actions}
      </InlineShell>
    );
  }

  const summary = haveSummary(have, buy, grocery.isOnList);
  return (
    <CardShell cardRef={ref} style={style} label={recipe.title} caps={slotLabel(slot).toUpperCase()} title={recipe.title} className="planned" onClose={onClose}>
      <div className="riso-plannedcard-body">
        <div className="riso-plannedcard-top">
          <div className="riso-plannedcard-photo">{recipe.photoUrl ? <RecipePhoto src={recipe.photoUrl} alt="" /> : null}</div>
          <div className="riso-plannedcard-facts">
            <div className="riso-plannedcard-pills">
              <TimePill minutes={recipeTotalMinutes(recipe)} serves={recipe.baseServings} />
              {slotName && <span className="riso-plannedcard-meal">{slotName}</span>}
            </div>
            {eating ? (
              <span className="riso-eat-status">{t("planner.statusLeftover")}</span>
            ) : (
              <button
                type="button"
                className="riso-plannedcard-summary"
                aria-expanded={showMarks}
                onClick={() => setShowMarks((on) => !on)}
              >
                <span className="riso-plannedcard-parts">
                  {summary.map((part, i) => (
                    <span key={part.kind} className="riso-plannedcard-part">
                      {i > 0 && <span className="riso-plannedcard-sep">{" · "}</span>}
                      <span className={`riso-plannedcard-dot ${part.kind}`} aria-hidden="true" />
                      {part.text}
                    </span>
                  ))}
                </span>
                <span className="riso-plannedcard-chevron" aria-hidden="true">
                  {showMarks ? "▴" : "▾"}
                </span>
              </button>
            )}
          </div>
        </div>
        {showMarks && (
          <div className="riso-plannedcard-marks">
            <IngredientMarks have={have} buy={buy} isOnList={grocery.isOnList} onToggleList={grocery.toggle} onAddAll={grocery.addWithUndo} headingTag="h4" />
          </div>
        )}
      </div>
      {eating}
      {actions}
    </CardShell>
  );
}
