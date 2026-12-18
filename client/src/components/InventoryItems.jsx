import { useEffect, useRef, useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import { formatFractionQuantity, parseQuantityInput, unitLabel } from "../lib/units.js";
import { UnitSelect } from "./UnitSelect.jsx";
import { daysUntil } from "../lib/pantryInventory.js";
import { freshWords, lineForDays, qtyStep } from "../lib/inventoryForm.js";
import { ItemPhoto } from "./ItemPhoto.jsx";
import { t } from "../i18n/index.js";
import { isMealItem, isPreparedMeal } from "../lib/mealItem.js";
import { ExampleTag, PreparedTag, StorageLabel } from "./RisoPills.jsx";
import { storageLabelOf } from "../lib/shelves.js";

// One Inventory item, in the two views of Matt's design
// (docs/design/riso-v2-inventory-compact-tiles/README.md):
//  - Compact: a 48px row with the thumbnail, the name, the freshness pill
//    (FreshTag), the amount and, in Select mode, the box.
//  - Tiles: a white photo well (the box on it in Select mode), a two-line
//    name, the amount and the freshness pill.
// The life strip and bar of the first design became the freshness words (Matt, Dec 2026).
// Days left are Quebec days (`daysUntil`): the use-by day says "today" and is not
// expired; Expired is from the day after. The strip and the bar show the life left
// (`lineForDays`). Clicking an item opens the item pop-up; the box only selects.

// Days left, or null with no use-by date.
export function daysLeftOf(item) {
  return item.expiresAt ? daysUntil(item.expiresAt) : null;
}

// What a screen reader hears after the name.
function daysLabel(days) {
  if (days == null) return "";
  if (days < 0) return t("inventory.expired");
  if (days === 0) return t("expiry.today").toLowerCase();
  if (days === 1) return t("inventory.useByTomorrow");
  return t("inventory.daysLeft", { count: days });
}

const amountText = (quantity) => formatFractionQuantity(quantity);

// The amount and its measure. In Compact it is a button: tap it to change them
// right there (− / typed / + and the unit); Enter or tapping away saves, Escape
// puts it back. Its clicks and drags stay off the row, so editing never opens the
// pop-up or starts a drag. In Tiles (`still`) it is plain text, and a tap opens
// the pop-up, which has the amount.
function CardQuantity({ item, onUpdate, still = false, onEditing }) {
  const [draft, setDraft] = useState(null);
  const inputRef = useRef(null);
  const editing = draft !== null;
  const step = qtyStep(draft?.unit ?? item.unit);
  const unit = item.unit ? unitLabel(item.unit, item.quantity) : "";

  useEffect(() => {
    if (editing) inputRef.current?.select();
    onEditing?.(editing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  if (still) {
    return (
      <span className="inv-qty">
        {item.quantity != null && <span className="inv-qty-num">{amountText(item.quantity)}</span>}
        {item.quantity != null && unit && <span className="inv-qty-unit"> {unit}</span>}
      </span>
    );
  }

  const keep = (e) => e.stopPropagation();
  function save() {
    if (!draft) return;
    setDraft(null);
    const patch = {};
    const next = parseQuantityInput(draft.qty);
    if (next != null && next >= 0 && next !== item.quantity) patch.quantity = next;
    if ((draft.unit || null) !== (item.unit || null)) patch.unit = draft.unit || null;
    if (Object.keys(patch).length) onUpdate(item.id, patch);
  }
  function bump(dir) {
    const current = parseQuantityInput(draft.qty) ?? item.quantity ?? 0;
    setDraft({ ...draft, qty: amountText(Math.max(0, Math.round((current + dir * step) * 100) / 100)) });
    inputRef.current?.focus();
  }

  if (!editing) {
    return (
      <button
        type="button"
        className={`inv-qty${item.quantity == null ? " empty" : ""}`}
        onClick={(e) => {
          keep(e);
          setDraft({ qty: item.quantity == null ? "" : amountText(item.quantity), unit: item.unit || "" });
        }}
        onPointerDown={keep}
        onKeyDown={keep}
        aria-label={
          item.quantity != null
            ? t("inventory.changeAmountNow", { name: item.name, amount: `${amountText(item.quantity)}${unit ? ` ${unit}` : ""}` })
            : t("inventory.changeAmount", { name: item.name })
        }
      >
        {item.quantity != null ? <span className="inv-qty-num">{amountText(item.quantity)}</span> : <span className="inv-qty-unit">{t("inventory.addQty")}</span>}
        {item.quantity != null && unit && <span className="inv-qty-unit"> {unit}</span>}
      </button>
    );
  }

  const onKeys = (e) => {
    e.stopPropagation();
    if (e.key === "Enter") save();
    if (e.key === "Escape") setDraft(null);
  };
  return (
    <span
      className="inv-qty-edit"
      onClick={keep}
      onPointerDown={keep}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) save();
      }}
    >
      <button type="button" onClick={() => bump(-1)} aria-label={t("inventory.less", { name: item.name })}>
        −
      </button>
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        value={draft.qty}
        onChange={(e) => setDraft({ ...draft, qty: e.target.value })}
        onKeyDown={onKeys}
        aria-label={t("inventory.amountOf", { name: item.name })}
      />
      <button type="button" onClick={() => bump(1)} aria-label={t("inventory.more", { name: item.name })}>
        +
      </button>
      <UnitSelect
        className="inv-card-unit"
        value={draft.unit}
        onChange={(u) => setDraft({ ...draft, unit: u })}
        onKeyDown={onKeys}
        emptyLabel="—"
        aria-label={t("inventory.measureOf", { name: item.name })}
      />
    </span>
  );
}

// The 16px box: selects without opening the pop-up or starting a drag.
function SelectBox({ item, selected, onToggle }) {
  return (
    <span
      role="checkbox"
      aria-checked={selected}
      tabIndex={0}
      className={`inv-check${selected ? " on" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onToggle();
        }
      }}
      aria-label={t("inventory.select", { name: item.name })}
    >
      {selected ? "✓" : ""}
    </span>
  );
}

// A leftover shows its recipe's photo when it has none of its own.
function photoItemOf(item, recipe) {
  return item.isLeftover && !item.imageUrl && recipe?.photoUrl ? { ...item, imageUrl: recipe.photoUrl } : item;
}

// How fresh it is, in words on a soft pill (pink, yellow or a faint blue): "Expired", "Eat today",
// "4 days", "Next week" (lib/inventoryForm.js freshWords). Nothing past 2 weeks or without a date.
export function FreshTag({ days, className = "" }) {
  const fresh = freshWords(days);
  if (!fresh) return null;
  return <span className={`inv-fresh ${fresh.tone} ${className}`.trim()}>{t(`inventory.fresh.${fresh.kind}`, { count: fresh.count })}</span>;
}

// The small tag on a meal in Inventory, Home's Use it up and the item pop-up's
// preview: LEFTOVER (yellow), or the shared « plat préparé » tag (`PreparedTag`, plain
// ink: yellow is LEFTOVER's, and blue and green mean "you have it" and "on your list").
// Nothing for an ingredient. A tile and the pop-up's photo draw the prepared tag
// themselves, as a sticker on the photo.
export function MealTag({ item }) {
  if (item?.isLeftover) return <span className="inv-card-leftover-tag">{t("cooked.leftovers.tag")}</span>;
  if (isPreparedMeal(item)) return <PreparedTag size="s" />;
  return null;
}

// The item as Compact draws it (a row) or Tiles (a tile). `drag` is the
// draggable's props, or null for a copy that doesn't drag (the drag preview).
function ItemFace({ item, view, days, recipe, selected, onToggleSelect, onUpdate, drag, className, onClick, label, shelfIds }) {
  const [editing, setEditing] = useState(false);
  const leftover = !!item.isLeftover;
  const meal = isMealItem(item);
  const photoItem = photoItemOf(item, recipe);
  // Where it is KEPT, when the item sits on a shelf that is not the shelf of where it is kept.
  const kept = storageLabelOf(item, shelfIds);
  const unit = item.unit ? unitLabel(item.unit, item.quantity) : "";

  if (view === "tiles") {
    return (
      <div {...drag} className={`inv-tile ${className}`} onClick={onClick} aria-label={label}>
        <div className={`inv-tile-well${leftover && photoItem.imageUrl ? " dish" : ""}`}>
          <ItemPhoto item={photoItem} />
          {isPreparedMeal(item) && <PreparedTag size="s" sticker className="inv-tile-prepared" />}
          {item.isExample === true && <ExampleTag sticker className="inv-tile-example" />}
        </div>
        {onToggleSelect && <SelectBox item={item} selected={selected} onToggle={onToggleSelect} />}
        {leftover && (
          <span className="inv-tile-tags">
            <MealTag item={item} />
          </span>
        )}
        <div className="inv-tile-text">
          <span className="inv-tile-name">{item.name}</span>
          <span className="inv-qty">
            {item.quantity != null && <span className="inv-qty-num">{amountText(item.quantity)}</span>}
            {item.quantity != null && unit && <span className="inv-qty-unit"> {unit}</span>}
          </span>
          {kept && <StorageLabel storage={kept} className="inv-tile-kept" />}
          <FreshTag days={days} className="inv-tile-fresh" />
        </div>
      </div>
    );
  }

  return (
    <div {...drag} className={`inv-row ${className}${editing ? " editing" : ""}`} onClick={onClick} aria-label={label}>
      <div className="inv-row-body">
        <span className="inv-row-thumb">
          <ItemPhoto item={photoItem} />
        </span>
        <div className="inv-row-main">
          <span className="inv-row-name">{item.name}</span>
          {(meal || kept || item.isExample === true) && (
            <span className="inv-row-tags">
              <MealTag item={item} />
              {item.isExample === true && <ExampleTag />}
              {kept && <StorageLabel storage={kept} />}
            </span>
          )}
        </div>
        <FreshTag days={days} className="inv-row-fresh" />
        {onUpdate ? (
          <CardQuantity item={item} onUpdate={onUpdate} onEditing={setEditing} />
        ) : (
          <CardQuantity item={item} still />
        )}
        {onToggleSelect && <SelectBox item={item} selected={selected} onToggle={onToggleSelect} />}
      </div>
    </div>
  );
}

// An item on a shelf: drags onto any other shelf (App.jsx's handleDragEnd, through
// the "inv-shelf-<id>" drop targets). The app's one drag setup picks it up after a
// short hold (200 ms), so on a phone a swipe still scrolls and a press-and-hold
// carries it. Leftovers stay on their own shelf.
export function InventoryItem({ item, view, active, selected, onSelect, onToggleSelect, onUpdate, draggable = true, recipe, shelfIds }) {
  const days = daysLeftOf(item);
  const line = lineForDays(days);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `inv-item-${item.id}`,
    data: { inventoryItemId: item.id, inventoryItem: item, inventoryView: view, inventoryRecipe: recipe || null },
    disabled: !draggable,
  });
  const classes = [
    active && "active",
    isDragging && "dragging",
    line?.expired && "expired",
    item.isLeftover && "leftover",
    draggable && "draggable press-hold",
  ]
    .filter(Boolean)
    .join(" ");
  const label = `${item.name}${days != null ? `, ${daysLabel(days)}` : ""}`;
  return (
    <ItemFace
      item={item}
      view={view}
      days={days}
      recipe={recipe}
      shelfIds={shelfIds}
      selected={selected}
      onToggleSelect={onToggleSelect}
      onUpdate={view === "tiles" ? null : onUpdate}
      drag={{ ref: setNodeRef, ...(draggable ? { ...attributes, ...listeners } : {}), onContextMenu: (e) => draggable && e.preventDefault() }}
      className={classes}
      onClick={onSelect}
      label={label}
    />
  );
}

// A spice on a spice shelf (a shelf named Spices or « Épices », lib/shelves.js): a small chip
// with a jar and the name, no photo, amount or date, since spices are bought rarely and keep
// for months (Matt, Dec 18 2026). A tap opens the item pop-up (in Select mode it selects it),
// and a press-and-hold drags it to another shelf, like any item.
function JarIcon() {
  return (
    <svg className="inv-spice-jar" width="14" height="16" viewBox="0 0 14 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="3" y="1" width="8" height="3" rx="1" />
      <rect x="1.5" y="4" width="11" height="11" rx="2.5" />
    </svg>
  );
}

function SpiceFace({ item, className = "", drag = {}, ...rest }) {
  const { ref, ...dragProps } = drag;
  return (
    <button type="button" ref={ref} className={`inv-spice ${className}`.trim()} {...dragProps} {...rest}>
      <JarIcon />
      <span className="inv-spice-name">{item.name}</span>
    </button>
  );
}

export function SpiceChip({ item, active, selected, onSelect, onToggleSelect }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `inv-item-${item.id}`,
    data: { inventoryItemId: item.id, inventoryItem: item, inventoryView: "spice", inventoryRecipe: null },
  });
  const classes = [active && "active", selected && "selected", isDragging && "dragging", "draggable press-hold"].filter(Boolean).join(" ");
  return (
    <SpiceFace
      item={item}
      className={classes}
      drag={{ ref: setNodeRef, ...attributes, ...listeners, onContextMenu: (e) => e.preventDefault() }}
      role={undefined}
      aria-pressed={onToggleSelect ? selected : undefined}
      onClick={onToggleSelect || onSelect}
    />
  );
}

// The item that follows the pointer while it is dragged to another shelf
// (App.jsx's DragOverlay): the same row or tile, without its controls.
export function InventoryDragPreview({ item, view = "compact", recipe }) {
  if (view === "spice") {
    return (
      <div className="riso-theme inv-drag-preview spice" data-theme="light">
        <SpiceFace item={item} className="lifted" tabIndex={-1} />
      </div>
    );
  }
  const days = daysLeftOf(item);
  return (
    <div className={`riso-theme inv-drag-preview ${view}`} data-theme="light">
      <ItemFace item={item} view={view} days={days} recipe={recipe} drag={{}} className="lifted" />
    </div>
  );
}
