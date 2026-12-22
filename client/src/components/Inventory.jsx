import { useEffect, useMemo, useRef, useState } from "react";
import { useDndMonitor } from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { api } from "../api.js";
import { useMediaQuery } from "../hooks/useMediaQuery.js";
import { TOUCH_SCREEN } from "../lib/homeScreens.js";
import { daysUntil } from "../lib/pantryInventory.js";
import { leftoverExpiry } from "../lib/leftovers.js";
import { onShelf, shelfSetOf } from "../lib/shelves.js";
import { emptyDuplicateShelves, normalizeName, unknownStorageItems } from "../lib/storageList.js";
import { countOnShelf, defaultMoveTarget, hiddenShelves, moveChoices } from "../lib/shelfDelete.js";
import { InventoryStorageSheet } from "./InventoryStorageSheet.jsx";
import { AddShelfSheet, DeleteShelfSheet } from "./InventoryShelfSheets.jsx";
import { removedHowLabel, removedWhenLabel } from "../lib/removedItems.js";
import { ItemPhoto } from "./ItemPhoto.jsx";
import { toUseItems } from "../lib/homeWeek.js";
import { isMealItem } from "../lib/mealItem.js";
import { InventoryItem, InventoryDragPreview, FreshTag, SpiceChip } from "./InventoryItems.jsx";
import { InventoryItemForm } from "./InventoryItemForm.jsx";
import { StoreLinkPanel } from "./StoreLinkPanel.jsx";
import { Segmented } from "./RisoControls.jsx";
import { RemovedStrip } from "./RemovedStrip.jsx";
import { Pill } from "./RisoPills.jsx";
import { LIFTED_CLASS, ReorderGrip, ReorderList, useReorderDrop, useReorderSection } from "./ReorderSections.jsx";
import { gridSortingStrategy } from "../lib/reorderGrid.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { useInventoryView } from "../hooks/useInventoryView.js";
import { useRemovedItems } from "../hooks/useRemovedItems.js";
import { t } from "../i18n/index.js";
// Home shows the same card photo; App.jsx's drag overlay draws the dragged item.
export { ItemPhoto, InventoryDragPreview };

// Fridge and Freezer sit side by side, Pantry after - see the design
// handoff. "Counter" is a fourth USDA location the bundled data supports
// but this app has no dedicated shelf for yet (deferred per the handoff's
// own note that it's optional).
// Leftovers (LEFTOVER items: a cooked meal's portions) have a shelf of their own,
// whether they are kept in the fridge or the freezer (lib/leftovers.js), and so do
// prepared meals (Prepared meals, until one is moved to another shelf).
const SHELF_LOCATIONS = [
  { id: "fridge", get label() { return t("locations.fridge"); } },
  { id: "freezer", get label() { return t("locations.freezer"); } },
  { id: "pantry", get label() { return t("locations.pantry"); } },
  { id: "leftovers", get label() { return t("locations.leftovers"); } },
  { id: "prepared", get label() { return t("locations.prepared"); } },
];

// Which shelf an item is on is `shelfOf` (lib/shelves.js), the one rule: leftovers on Leftovers,
// a prepared meal on Prepared meals until it is moved, an item on the shelf of where it is kept
// unless its owner chose another. Where it is KEPT is a separate field (`location`).

// Shelves sit on a 12-column grid (Riso Inventory handoff): Fridge and
// Freezer at half, Pantry the whole row. A width snaps to whole columns,
// never under a quarter, and 10 or more fills the row; a height is any
// size from 80px, or "auto" - as tall as its items.
const GRID_COLUMNS = 12;
const MIN_SPAN = 3;
const MIN_HEIGHT = 80; // the server's least too: one row in Compact is about 106
function snapSpan(n) {
  const cols = Math.round(n);
  if (cols >= 10) return GRID_COLUMNS;
  return Math.max(MIN_SPAN, cols);
}
// Saved as "c12:<columns>"; anything else is an older 6-column size.
const LEGACY_SPAN = { third: 2, half: 3, full: 6 };
function spanOf(size, id) {
  const m = /^c12:(\d+)$/.exec(String(size || ""));
  if (m) return snapSpan(Number(m[1]));
  const n = LEGACY_SPAN[size] ?? parseInt(size, 10);
  if (n >= 1 && n <= 6) return snapSpan(n * 2);
  return GRID_COLUMNS;
}
// A shelf is resized by dragging its bottom-right corner, and it locks to a few sizes (Matt, Dec 18
// 2026: "drag and resize with some auto lock"): its width to a Third, Half, Two-thirds or the Full row,
// and its height to whole rows of its food, or as tall as all of it. An older saved width locks to
// the nearest of the four.
export const WIDTH_STOPS = [4, 6, 8, 12];
export const nearestStop = (span) =>
  WIDTH_STOPS.reduce((best, stop) => (Math.abs(stop - span) < Math.abs(best - span) ? stop : best), GRID_COLUMNS);
const WIDTH_NAMES = { 4: "inventory.size.third", 6: "inventory.size.half", 8: "inventory.size.twoThirds", 12: "inventory.size.full" };

// A shelf is two things to the app's drag setup: where an item is dropped (App.jsx's
// handleDragEnd reads the "inv-shelf-<id>" ids) and a section moved by its ⠿ (the
// shared reorder piece, ReorderSections.jsx, as Grocery's stores). SHELF_DRAG is the
// `type` of the second, which App.jsx's collision rule looks for.
export const SHELF_DRAG = "shelf";
const shelfDragId = (id) => `inv-shelf-${id}`;

// Built-in shelves plus custom sections, in the user's saved order (anything
// not in the saved layout yet - a brand-new section - goes at the end), with
// their names, widths (in grid columns) and heights. A shelf that was deleted is `hidden`:
// it is still here (its name, place and size wait for Bring back) but the page does not draw
// it, and `movedTo` is the shelf its items show on meanwhile (lib/shelves.js).
export function orderedSections(locations, layout) {
  const all = [
    ...SHELF_LOCATIONS.map((l) => ({ id: l.id, defaultLabel: l.label, custom: false })),
    ...(locations || []).map((l) => ({ id: l.id, defaultLabel: l.name, custom: true })),
  ];
  const saved = new Map((layout || []).map((row) => [row.sectionId, row]));
  const position = (sec) => (saved.has(sec.id) ? saved.get(sec.id).position : Infinity);
  return all
    .map((sec, i) => ({ sec, i }))
    .sort((a, b) => position(a.sec) - position(b.sec) || a.i - b.i)
    .map(({ sec }) => {
      const row = saved.get(sec.id);
      return {
        id: sec.id,
        custom: sec.custom,
        label: sec.custom ? sec.defaultLabel : row?.label || sec.defaultLabel,
        defaultLabel: sec.defaultLabel,
        span: nearestStop(spanOf(row?.size, sec.id)),
        height: row?.height ? Math.max(MIN_HEIGHT, row.height) : null,
        hidden: row?.hidden === true,
        movedTo: row?.hidden === true ? row.movedTo ?? null : null,
      };
    });
}

// The shelves as plain { id, label } choices, in the saved order: the places a
// thing can be kept (Leftovers is a shelf to look at, not a place to choose, and a deleted
// shelf is not a place at all).
export function shelfOptions(locations, layout) {
  return orderedSections(locations, layout)
    .filter(({ id, hidden }) => id !== "leftovers" && !hidden)
    .map(({ id, label }) => ({ id, label }));
}

// The layout as the server takes it. Whether a shelf is hidden (and where its items go) is only
// sent for the one shelf `change` is about ({ id, hidden, movedTo }): every other shelf is left as
// the server has it, so a tab that is out of date can't bring a deleted shelf back by saving a resize.
function layoutPayload(sections, change) {
  return sections.map((s) => ({
    sectionId: s.id,
    label: !s.custom && s.label !== s.defaultLabel ? s.label : null,
    size: `c12:${s.span}`,
    height: s.height,
    ...(change?.id === s.id ? { hidden: change.hidden, movedTo: change.hidden ? change.movedTo ?? null : null } : {}),
  }));
}

// Upload a receipt photo/PDF and let Gemini read it into candidate items.
// What it read goes to the same Inventory confirmation sheet as every other
// way of adding: OCR'd receipt text is noisy enough (coupons, loyalty lines,
// misread brand names) that nothing is added until each row has been checked,
// edited or switched off there. Cancelling the sheet adds nothing, and the
// items stay here to review again without reading the receipt twice.
// The files the server's receipt reader takes (server/src/routes/receipts.js).
const RECEIPT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

function ReceiptScanPanel({ onRequestInventoryAdd, onDone }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const [found, setFound] = useState(null); // the items Gemini read, once parsed

  async function review(items) {
    const added = await onRequestInventoryAdd(
      items.map((it, i) => ({ ref: i, name: it.name, quantity: it.quantity ?? null })),
      { title: t("inventoryConfirm.receiptTitle"), intro: t("inventoryConfirm.receiptIntro") }
    );
    if (added?.length) onDone?.();
  }

  // One reader for both ways in: the file picker and a file dropped on the zone.
  async function readFile(file) {
    if (!file || uploading) return;
    if (!RECEIPT_TYPES.includes(file.type)) {
      setError(t("inventory.receiptWrongType"));
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const { items } = await api.parseReceipt(file);
      setFound(items);
      if (items.length > 0) review(items);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  function handleFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    readFile(file);
  }

  // Drag and drop: the dashed zone takes a dropped photo or PDF. While the panel is
  // open, a file dropped anywhere else is ignored instead of the browser opening it
  // in place of the app.
  const [dragging, setDragging] = useState(false);
  const touchScreen = useMediaQuery(TOUCH_SCREEN); // a phone has nothing to drag, so its hint says choose
  const dragDepth = useRef(0);
  useEffect(() => {
    const stop = (e) => {
      if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);
  const hasFiles = (e) => e.dataTransfer?.types?.includes("Files");
  const dropProps = {
    onDragEnter: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    },
    onDragOver: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = uploading ? "none" : "copy";
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e) => {
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      readFile(e.dataTransfer.files?.[0]);
    },
  };

  return (
    <div className="riso-receipt">
      <label
        className={`riso-receipt-drop${uploading ? " busy" : ""}${dragging ? " dragging" : ""}`}
        {...dropProps}
      >
        <span className="riso-receipt-drop-icon" aria-hidden="true">⤓</span>
        <span className="riso-receipt-drop-title">
          {dragging ? t("inventory.receiptDropNow") : t("inventory.receiptLabel")}
        </span>
        <span className="riso-receipt-drop-hint">{uploading
            ? t("inventory.reading")
            : touchScreen
              ? t("inventory.receiptHint")
              : t("inventory.receiptHintDrop")}</span>
        <input
          type="file"
          accept={RECEIPT_TYPES.join(",")}
          onChange={handleFile}
          disabled={uploading}
        />
      </label>
      {found && !uploading && (
        <div className="riso-receipt-found">
          <p>{found.length > 0 ? t("inventory.found", { count: found.length }) : t("inventory.foundNone")}</p>
          {found.length > 0 && (
            <button type="button" className="btn primary" onClick={() => review(found)}>
              {t("inventory.reviewFound", { count: found.length })}
            </button>
          )}
        </div>
      )}
      {error && <p className="riso-confirm-error">{error}</p>}
    </div>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <div className="modal-overlay riso-inv-form-overlay" onClick={onClose}>
      <div className="card modal-content riso-inv-form-modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close riso-inv-form-close" onClick={onClose} aria-label={t("common.close")}>
          ×
        </button>
        <h3 className="riso-inv-form-title">{title}</h3>
        {children}
      </div>
    </div>
  );
}

// A shelf's header in edit mode: its name as an input and Delete shelf (any
// shelf, built-in or your own: it asks where the items go and hides the shelf, see
// InventoryShelfSheets.jsx).
// `focusName` puts the cursor in the name on a computer; on a phone the keyboard it opens
// would cover the controls just below it (Delete included), so rename is a tap on the name.
function useShelfEditor({ location, focusName, onRename, onDelete, onDone }) {
  const [name, setName] = useState(location.label);
  const [error, setError] = useState(null);
  useEffect(() => setName(location.label), [location.label]);

  async function commitName() {
    const next = name.trim();
    if (!next || next === location.label) {
      setName(location.label);
      return;
    }
    try {
      await onRename(next);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }

  return {
    nameInput: (
      <input
        className="inv-shelf-name-input"
        aria-label={t("inventory.sectionName")}
        value={name}
        maxLength={40}
        autoFocus={focusName}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setName(e.target.value)}
        onBlur={commitName}
        onKeyDown={async (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            await commitName();
            onDone();
          }
          if (e.key === "Escape") {
            setName(location.label);
            onDone();
          }
        }}
      />
    ),
    commitName,
    controls: (
      <div className="inv-shelf-controls">
        <button type="button" className="danger" onClick={onDelete}>
          {t("inventory.deleteShelf")}
        </button>
        <span className="inv-shelf-controls-note">
          {t("inventory.deleteNote")} {t("inventory.dragBetween")}
        </span>
        {error && <p className="inv-section-editor-error">{error}</p>}
      </div>
    ),
  };
}

// The bottom-right corner of a shelf in Arrange: drag it to resize. The width locks to the nearest of
// WIDTH_STOPS and the height to whole rows of the shelf's food (a row is one tile, row or chip line
// high, so no item is ever cut in half); dragged down to all its rows, the shelf is as tall as its food
// again (no fixed height). While dragging, a label says the size it will lock to. Double-click goes
// back to as tall as its food; the arrow keys step the width (left, right) and the rows (up, down).
function rowsOf(shelf) {
  const box = shelf?.querySelector(".inv-shelf-items, .inv-spices");
  if (!box) return null;
  const gap = parseFloat(getComputedStyle(box).rowGap) || 0;
  const first = box.firstElementChild;
  const pitch = (first ? first.getBoundingClientRect().height : 48) + gap;
  const chrome = shelf.getBoundingClientRect().height - box.clientHeight;
  const total = Math.max(1, Math.round((box.scrollHeight + gap) / pitch));
  return { gap, pitch, chrome, total, heightFor: (rows) => Math.round(chrome + rows * pitch - gap) };
}

function ResizeHandle({ label, span, height, shelfRef, onPreview, onCommit }) {
  function measure() {
    const shelf = shelfRef.current;
    const grid = shelf?.parentElement;
    if (!grid) return null;
    const style = getComputedStyle(grid);
    const cols = style.gridTemplateColumns.split(" ").filter(Boolean).length;
    const gap = parseFloat(style.columnGap) || 0;
    return { cols, gap, colWidth: (grid.clientWidth - gap * (cols - 1)) / cols, shelf, rows: rowsOf(shelf) };
  }

  // A height in px for a number of rows: null (as tall as its food) once it holds them all.
  const lockRows = (rows, m) => {
    const n = Math.max(1, Math.round(rows));
    return n >= m.rows.total ? { height: null, rows: m.rows.total } : { height: m.rows.heightFor(n), rows: n };
  };
  const rowsNow = (m) => (height ? Math.max(1, Math.round((height - m.rows.chrome + m.rows.gap) / m.rows.pitch)) : m.rows.total);

  function onPointerDown(e) {
    const m = measure();
    if (!m?.rows) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startWidth = m.shelf.getBoundingClientRect().width;
    const startRows = rowsNow(m);
    let next = { span, height };
    document.body.classList.add("no-select");
    const move = (ev) => {
      const widthNow = startWidth + (ev.clientX - startX);
      const newSpan = m.cols === GRID_COLUMNS ? nearestStop((widthNow + m.gap) / (m.colWidth + m.gap)) : span;
      const locked = lockRows(startRows + (ev.clientY - startY) / m.rows.pitch, m);
      next = { span: newSpan, height: locked.height };
      onPreview({ ...next, rows: locked.rows, all: locked.height === null });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("no-select");
      onPreview(null);
      if (next.span !== span || next.height !== height) onCommit(next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function onKeyDown(e) {
    const m = measure();
    if (!m?.rows) return;
    const i = WIDTH_STOPS.indexOf(span);
    const steps = {
      ArrowLeft: () => ({ span: WIDTH_STOPS[Math.max(0, i - 1)], height }),
      ArrowRight: () => ({ span: WIDTH_STOPS[Math.min(WIDTH_STOPS.length - 1, i + 1)], height }),
      ArrowUp: () => ({ span, height: lockRows(rowsNow(m) - 1, m).height }),
      ArrowDown: () => ({ span, height: lockRows(rowsNow(m) + 1, m).height }),
      Home: () => ({ span, height: null }),
    };
    if (e.key in steps) {
      e.preventDefault();
      onCommit(steps[e.key]());
    }
  }

  return (
    <button
      type="button"
      className="inv-shelf-resize"
      aria-label={label}
      title={t("inventory.resizeTitle")}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onCommit({ span, height: null })}
      onKeyDown={onKeyDown}
    />
  );
}

// Items sorted by days left, soonest first (expired at the top); no date last.
function byDaysLeft(items) {
  return [...items].sort((a, b) => {
    const da = a.expiresAt ? daysUntil(a.expiresAt) : null;
    const db = b.expiresAt ? daysUntil(b.expiresAt) : null;
    if (da === null && db === null) return 0;
    if (da === null) return 1;
    if (db === null) return -1;
    return da - db;
  });
}

function ShelfColumn({
  location,
  items,
  shelfIds,
  view,
  onUpdate,
  activeItemId,
  selectedIds,
  onSelect,
  onToggleSelect,
  recipes = [],
  editing,
  onEdit,
  onAddHere,
  onRename,
  onDelete,
  focusName,
  oldCopy,
  onMoveByKey,
  onResize,
  resizable = false,
  spiceRack = false,
  arranging = false,
}) {
  const sorted = byDaysLeft(items);
  const [preview, setPreview] = useState(null);
  const shelfRef = useRef(null);

  // Every shelf is a drop target for a dragged item (see App.jsx's handleDragEnd,
  // which routes "inv-shelf-<id>" ids) and moves by its grip like a store on Grocery.
  const shelf = useReorderSection({ id: shelfDragId(location.id), data: { type: SHELF_DRAG, shelf: location.id } });
  const itemOver = shelf.isOver && !!shelf.active?.data.current?.inventoryItemId;

  const span = preview?.span ?? location.span;
  const height = preview ? preview.height : location.height;
  const classes = ["inv-shelf"];
  if (height) classes.push("fixed-height");
  if (preview) classes.push("resizing");
  if (spiceRack) classes.push("spice-rack");
  if (itemOver) classes.push("drop-active");
  if (editing) classes.push("editing");
  if (shelf.lifted) classes.push(LIFTED_CLASS);

  const editor = useShelfEditor({
    location,
    focusName,
    onRename,
    onDelete,
    onDone: () => onEdit(false),
  });

  return (
    <section
      ref={(node) => {
        shelf.ref(node);
        shelfRef.current = node;
      }}
      className={classes.join(" ")}
      style={{ "--span": span, height: height ? `${height}px` : undefined, ...shelf.style }}
      data-section-id={location.id}
      aria-label={t("inventory.sectionAria", { name: location.label })}
    >
      <div className="inv-shelf-header">
        {arranging && (
        <ReorderGrip
          asButton
          grip={shelf.grip}
          className="inv-shelf-grip"
          aria-label={t("inventory.moveSection", { name: location.label })}
          title={t("inventory.moveTitle")}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowUp") onMoveByKey(location.id, -1, e);
            if (e.key === "ArrowRight" || e.key === "ArrowDown") onMoveByKey(location.id, 1, e);
          }}
        />
        )}
        {editing ? (
          editor.nameInput
        ) : (
          <h3 className="inv-shelf-title" title={location.label}>
            {location.label}
          </h3>
        )}
        <span className="inv-shelf-count">{items.length}</span>
        <span className="inv-shelf-spacer" />
        {!editing && onAddHere && (
          <button
            type="button"
            className="inv-shelf-edit inv-shelf-add"
            aria-label={t("inventory.addItemTo", { name: location.label })}
            title={t("inventory.addTo", { name: location.label })}
            onClick={onAddHere}
          >
            +
          </button>
        )}
        {preview && (
          <span className="inv-shelf-size" aria-live="polite">
            {t(WIDTH_NAMES[preview.span])} · {preview.all ? t("inventory.size.allRows") : t("inventory.size.rows", { count: preview.rows })}
          </span>
        )}
        {arranging && (
        <button
          type="button"
          className={`inv-shelf-edit${editing ? " on" : ""}`}
          aria-label={
            editing ? t("inventory.doneEditing", { name: location.label }) : t("inventory.editSection", { name: location.label })
          }
          title={editing ? t("inventory.done") : t("inventory.editShelf")}
          onMouseDown={(e) => editing && e.preventDefault()}
          onClick={async () => {
            if (editing) await editor.commitName();
            onEdit(!editing);
          }}
        >
          {editing ? "✓" : "✎"}
        </button>
        )}
      </div>
      {oldCopy && (
        <Pill size="mini" tone="dash" className="inv-shelf-oldtag">
          {t("inventory.oldCopyTag")}
        </Pill>
      )}
      {editing && editor.controls}
      {spiceRack ? (
        <div className="inv-spices">
          {[...items].sort((a, b) => a.name.localeCompare(b.name)).map((item) => (
            <SpiceChip
              key={item.id}
              item={item}
              active={item.id === activeItemId}
              selected={selectedIds.has(item.id)}
              onSelect={() => onSelect(item.id)}
              onToggleSelect={onToggleSelect ? () => onToggleSelect(item.id) : null}
            />
          ))}
            {items.length === 0 && <div className="inv-shelf-empty">{t("inventory.dropHere")}</div>}
        </div>
      ) : (
      <div className={`inv-shelf-items ${view}`}>
        {sorted.map((item) => (
          <InventoryItem
            key={item.id}
            item={item}
            view={view}
            active={item.id === activeItemId}
            selected={selectedIds.has(item.id)}
            onSelect={() => onSelect(item.id)}
            draggable={!item.isLeftover}
            onToggleSelect={onToggleSelect ? () => onToggleSelect(item.id) : null}
            onUpdate={onUpdate}
            recipe={item.isLeftover ? recipes.find((r) => r.id === item.recipeId) : null}
            shelfIds={shelfIds}
          />
        ))}
        {sorted.length === 0 && <div className="inv-shelf-empty">{t("inventory.dropHere")}</div>}
      </div>
      )}
      {arranging && resizable && (
        <ResizeHandle
          label={t("inventory.resizeSection", { name: location.label })}
          span={location.span}
          height={location.height}
          shelfRef={shelfRef}
          onPreview={setPreview}
          onCommit={onResize}
        />
      )}
    </section>
  );
}

// "+ Add section" in the title row: it turns into a field for the new shelf's
// name (Enter adds it, Escape or an empty field cancels), so nothing is made
// until it has a name. The new shelf goes at the end, and the page scrolls to it.
// With a shelf deleted it opens the Add a shelf sheet instead, which also brings it back.
function AddSectionButton({ onAdd, hasHidden, onOpenSheet }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState(null);

  function close() {
    setName("");
    setError(null);
    setOpen(false);
  }

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) return close();
    try {
      await onAdd(trimmed);
      close();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!open) {
    return (
      <button type="button" className="riso-inv-btn" onClick={() => (hasHidden ? onOpenSheet() : setOpen(true))}>
        {t("inventory.addSection")}
      </button>
    );
  }
  return (
    <span className="riso-inv-add-section">
      <input
        autoFocus
        aria-label={t("inventory.shelfName")}
        placeholder={t("inventory.shelfNamePlaceholder")}
        value={name}
        maxLength={40}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") close();
        }}
        onBlur={() => !error && submit()}
      />
      {error && (
        <span className="riso-inv-add-section-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

// Compact / Tiles: switches every shelf (remembered per account on this device).
// The shared Segmented control at the design's inset size.
function ViewToggle({ view, onChange }) {
  return (
    <Segmented
      className="inset"
      ariaLabel={t("inventory.viewAria")}
      value={view}
      onChange={onChange}
      options={[
        { id: "compact", label: t("inventory.viewCompact") },
        { id: "tiles", label: t("inventory.viewTiles") },
      ]}
    />
  );
}

function FloatingActionBar({ count, onFindRecipes, onConsume, onFreeze, onClear }) {
  return (
    <div className="inv-action-bar">
      <span className="inv-action-count">{t("inventory.selected", { count })}</span>
      <button type="button" className="inv-action-btn primary" onClick={onFindRecipes}>
        {t("inventory.findRecipes")}
      </button>
      <button type="button" className="inv-action-btn" onClick={() => onConsume("consumed")}>
        {t("inventory.usedUp")}
      </button>
      <button type="button" className="inv-action-btn" onClick={() => onConsume("wasted")}>
        {t("inventory.tossed")}
      </button>
      <button type="button" className="inv-action-btn" onClick={onFreeze}>
        {t("inventory.freeze")}
      </button>
      <button type="button" className="inv-action-btn" onClick={onClear} aria-label={t("inventory.clearSelection")}>
        ×
      </button>
    </div>
  );
}

// "Eat first" (Matt's Inventory refresh, Dec 2026): the food to use in the next
// EAT_FIRST_DAYS days, soonest first, on top of the page. The same list as Home's Use it up
// (lib/homeWeek.js toUseItems), cut to those days. A tap opens the item; "Cook with these"
// searches Recipes for the ingredients among them, like Home's button.
export const EAT_FIRST_DAYS = 3;
export function eatFirstItems(items) {
  return toUseItems(items, daysUntil).shown.filter((i) => daysUntil(i.expiresAt) <= EAT_FIRST_DAYS);
}

function EatFirst({ items, onOpen, onFindRecipes }) {
  const foods = items.filter((i) => !isMealItem(i));
  return (
    <section className="inv-eatfirst" aria-label={t("inventory.eatFirst.title")}>
      <div className="inv-eatfirst-head">
        <h2 className="inv-eatfirst-title">{t("inventory.eatFirst.title")}</h2>
        <span className="inv-eatfirst-note">{t("inventory.eatFirst.note", { count: EAT_FIRST_DAYS })}</span>
      </div>
      <ul className="inv-eatfirst-list">
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" className="inv-eatfirst-food" onClick={() => onOpen(item.id)}>
              <span className="inv-eatfirst-photo">
                <ItemPhoto item={item} />
              </span>
              <span className="inv-eatfirst-name">{item.name}</span>
              <FreshTag days={daysUntil(item.expiresAt)} />
            </button>
          </li>
        ))}
      </ul>
      {foods.length > 0 && onFindRecipes && (
        <button type="button" className="riso-inv-btn inv-eatfirst-cook" onClick={() => onFindRecipes(foods.map((i) => i.name).join(", "))}>
          {t("inventory.eatFirst.cook")}
        </button>
      )}
    </section>
  );
}

// On a phone every shelf is on one long page (Matt, Dec 18 2026), and a menu of them sticks under the
// app's header: a tap scrolls to that shelf, and the shelf being looked at is the one lit up. Prepared
// meals and Leftovers are one "Meals" entry, as they are one shelf (lib/mealItem.js: both are meals).
// Arrange hides the menu.
const MEALS_TAB = "meals";
export function tabOfShelf(id) {
  return id === "prepared" || id === "leftovers" ? MEALS_TAB : id;
}

function ShelfMenu({ tabs, sections }) {
  const navRef = useRef(null);
  const [top, setTop] = useState(0);
  const [current, setCurrent] = useState(tabs[0]?.id);

  // It sits right under the app's header, which sticks too and is as tall as its wrapped tabs.
  useEffect(() => {
    const header = document.querySelector(".app-header");
    if (!header) return undefined;
    const measure = () => setTop(Math.round(header.getBoundingClientRect().height));
    measure();
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    watch?.observe(header);
    return () => watch?.disconnect();
  }, []);

  // The shelf whose top has passed under the menu is the one being looked at.
  const line = () => (navRef.current?.getBoundingClientRect().bottom ?? 0) + 12;
  useEffect(() => {
    function spy() {
      let at = tabs[0]?.id;
      for (const sec of sections) {
        const el = document.querySelector(`.inv-shelves [data-section-id="${sec.id}"]`);
        if (el && el.getBoundingClientRect().top <= line()) at = tabOfShelf(sec.id);
      }
      // At the very bottom of the page the last shelf is the one being looked at, however short.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) at = tabOfShelf(sections.at(-1)?.id) ?? at;
      setCurrent(at);
    }
    spy();
    window.addEventListener("scroll", spy, { passive: true });
    return () => window.removeEventListener("scroll", spy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs.map((x) => x.id).join(), sections.map((x) => x.id).join()]);

  // The lit entry stays in view in the menu's own sideways scroll.
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [current]);

  function go(id) {
    const sec = sections.find((x) => tabOfShelf(x.id) === id);
    const el = sec && document.querySelector(`.inv-shelves [data-section-id="${sec.id}"]`);
    if (!el) return;
    setCurrent(id);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - line() + 4, behavior: reduce ? "auto" : "smooth" });
  }

  return (
    <nav ref={navRef} className="inv-tabs" style={{ top }} aria-label={t("inventory.tabs.aria")}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-current={tab.id === current ? "true" : undefined}
          className={`inv-tab${tab.id === current ? " on" : ""}`}
          onClick={() => go(tab.id)}
        >
          {tab.label} <span className="inv-tab-count">{tab.count}</span>
        </button>
      ))}
    </nav>
  );
}

export function Inventory({
  user,
  items,
  onAdd,
  onRequestInventoryAdd,
  onUpdate,
  onDelete,
  onConsume,
  onPutBackRemoved,
  onSetStorage,
  onRestoreRows,
  recipes,
  onFindRecipes,
  onPlanMeal,
  onFindRecipesForSelection,
  locations,
  layout,
  onSaveLayout,
  onAddLocation,
  onRenameLocation,
  onDeleteLocation,
  onToast,
}) {
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [activeItemId, setActiveItemId] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  // The shelf a shelf's own + opened the form for (the title row's + Add item
  // starts in the fridge).
  const [addLocation, setAddLocation] = useState("fridge");
  const [showScan, setShowScan] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [view, setView] = useInventoryView(user.id);
  const [removed] = useRemovedItems();
  const [storageOpen, setStorageOpen] = useState(false);
  const [removedOpen, setRemovedOpen] = useState(false);
  const isPhone = useIsPhone();
  const showToast = onToast;
  const [editingId, setEditingId] = useState(null);
  const [deleting, setDeleting] = useState(null); // { id, count }: the shelf Delete shelf is asking about
  const [shelfSheetOpen, setShelfSheetOpen] = useState(false); // Add a shelf / Bring back
  // Select (the boxes on the items, for Used up / Tossed / Freeze on several) and Arrange (the
  // shelf tools: move, rename, resize, delete, add a shelf) are modes, off until asked for.
  const [mode, setMode] = useState(null);
  const selecting = mode === "select";
  const arranging = mode === "arrange";
  function toggleMode(next) {
    setMode((m) => (m === next ? null : next));
    setSelectedIds(new Set());
    setEditingId(null);
  }

  useEffect(() => {
    if (activeItemId && !items.some((i) => i.id === activeItemId)) setActiveItemId(null);
  }, [items, activeItemId]);

  // A pop-up only ever closes itself. Used up, Tossed and Remove take the item off
  // at once (which closes its pop-up, above) and close it again once the server
  // answers; by then another item may be open, and it must stay open.
  const closeItem = (id) => () => setActiveItemId((current) => (current === id ? null : current));

  useEffect(() => {
    if (!activeItemId) return;
    function handleKey(e) {
      if (e.key === "Escape") setActiveItemId(null);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [activeItemId]);

  // A drag never opens the item it lifted: the click that follows a drop (or a
  // still hold let go) is swallowed, and so is any click for a moment after it.
  const carrying = useRef(false);
  const calmUntil = useRef(0);
  useDndMonitor({
    onDragStart: (e) => {
      if (e.active.data.current?.inventoryItemId) carrying.current = true;
    },
    onDragEnd: () => {
      if (carrying.current) calmUntil.current = Date.now() + 250;
      carrying.current = false;
    },
    onDragCancel: () => {
      if (carrying.current) calmUntil.current = Date.now() + 250;
      carrying.current = false;
    },
  });
  function swallowClick(e) {
    if (!carrying.current && Date.now() >= calmUntil.current) return;
    e.preventDefault();
    e.stopPropagation();
  }

  function toggleSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleConsumeSelected(action) {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    setSelectedIds(new Set());
    await onConsume(ids, action);
  }

  async function handleFreezeSelected() {
    const ids = [...selectedIds];
    setSelectedIds(new Set());
    for (const id of ids) {
      const item = items.find((i) => i.id === id);
      if (item?.isLeftover) {
        // Leftovers keep the leftover freezer time, from today.
        const now = new Date();
        const recipe = recipes.find((r) => r.id === item.recipeId);
        if (item.location !== "freezer") await onUpdate(id, { location: "freezer", purchasedAt: now.toISOString(), expiresAt: leftoverExpiry(recipe, "freezer", now) });
        continue;
      }
      const freezerData = item?.locations?.freezer;
      if (freezerData) await onUpdate(id, { location: "freezer", expiresAt: freezerData.expiresAt });
    }
  }

  const activeItem = items.find((i) => i.id === activeItemId);
  // "Soon" is today to 3 days (the use-by day itself is not expired); expired
  // items (a day before today or earlier) are counted on their own.
  const soonCount = items.filter((i) => i.expiresAt && daysUntil(i.expiresAt) >= 0 && daysUntil(i.expiresAt) <= 3).length;
  const expiredCount = items.filter((i) => i.expiresAt && daysUntil(i.expiresAt) < 0).length;

  // Built-in shelves (Fridge/Freezer/Pantry, USDA-backed, and Leftovers) and the
  // user's own custom sections, in the user's order, with their names and sizes.
  const sections = orderedSections(locations, layout);
  // The shelves on the page; a deleted one is not drawn (Bring back), and its items show on the
  // shelf it moved to. `shelfIds` is what `shelfOf` asks (lib/shelves.js).
  const showing = sections.filter((sec) => !sec.hidden);
  const shelfIds = shelfSetOf(sections);
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;

  function scrollToShelf(id) {
    document.querySelector(`.inv-shelves [data-section-id="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // A shelf dropped on another takes that shelf's place and the others close up
  // around it (the shared reorder piece, as Grocery's stores). Saved at once, with
  // the widths and heights as they were.
  function moveSection(id, overId) {
    // A deleted shelf keeps its place in the saved order, so Bring back puts it where it was.
    const from = sections.findIndex((sec) => sec.id === id);
    const to = sections.findIndex((sec) => sec.id === overId);
    if (from < 0 || to < 0 || from === to) return;
    onSaveLayout(layoutPayload(arrayMove(sections, from, to)));
  }
  useReorderDrop(SHELF_DRAG, (carried, target) => moveSection(carried.shelf, target.shelf));

  function moveSectionByKey(id, dir, e) {
    e.preventDefault();
    const i = showing.findIndex((sec) => sec.id === id);
    const target = showing[i + dir];
    if (target) moveSection(id, target.id);
  }

  // The shelves slide to where the 12-column grid will put them (lib/reorderGrid.js).
  const gridRef = useRef(null);
  const shelfStrategy = useMemo(() => gridSortingStrategy({ columns: GRID_COLUMNS, getGrid: () => gridRef.current }), []);

  function updateSection(id, patch) {
    onSaveLayout(layoutPayload(sections.map((sec) => (sec.id === id ? { ...sec, ...patch } : sec))));
  }

  async function renameSection(sec, name) {
    if (sec.custom) await onRenameLocation(sec.id, name);
    else updateSection(sec.id, { label: name });
  }

  // Delete shelf (any shelf) hides it, going to the shelf picked in the sheet; nothing is deleted
  // and no item is changed. Undo shows it again exactly as it was (its row keeps the name, place
  // and size), and so does Bring back. A refusal (the server won't hide the last shelf) is shown
  // in the sheet.
  async function saveHiding(change) {
    const error = await onSaveLayout(layoutPayload(sectionsRef.current, change));
    if (error) throw new Error(error);
  }

  async function confirmDelete(sec, targetId) {
    await saveHiding({ id: sec.id, hidden: true, movedTo: targetId });
    setDeleting(null);
    showToast(t("inventory.shelfDeleted", { name: sec.label, target: shelfName(targetId) }), () => saveHiding({ id: sec.id, hidden: false }));
  }

  async function bringBack(shelf) {
    const movedTo = sections.find((sec) => sec.id === shelf.id)?.movedTo ?? null;
    await saveHiding({ id: shelf.id, hidden: false });
    showToast(t("inventory.shelfBack", { name: shelf.label }), () => saveHiding({ id: shelf.id, hidden: true, movedTo }));
    setTimeout(() => scrollToShelf(shelf.id), 50);
  }

  // The one-time list after the move to two fields: items whose storage was lost, and an old shelf
  // that is now an empty copy of a built-in one. Nothing here changes by itself.
  const unknownStorage = unknownStorageItems(items);
  const oldShelves = emptyDuplicateShelves(locations, layout, items)
    .map((shelf) => ({
      id: shelf.id,
      name: shelf.name,
      twin: sections.find((sec) => !sec.custom && normalizeName(sec.label) === normalizeName(shelf.name)),
    }))
    // The sheet says its items are on the built-in shelf: not when that one is deleted.
    .filter((shelf) => !shelf.twin?.hidden)
    .map((shelf) => ({ id: shelf.id, name: shelf.name, builtIn: shelf.twin?.label || shelf.name }));
  const oldCopyIds = new Set(oldShelves.map((shelf) => shelf.id));
  const shelfName = (id) => sections.find((sec) => sec.id === id)?.label || "";

  async function confirmStorage(choices) {
    const before = await onSetStorage(choices);
    setStorageOpen(false);
    showToast(t("inventory.storageSheet.done", { count: choices.length }), () => onRestoreRows(before));
  }

  async function deleteOldShelf(shelf) {
    await onDeleteLocation(shelf.id);
    showToast(t("inventory.storageSheet.oldDeleted", { name: shelf.name }), () => onAddLocation(shelf.name, { restore: true }));
  }

  async function addShelf(name) {
    const created = await onAddLocation(name);
    // Scroll to it once it's on the page.
    if (created?.id) setTimeout(() => scrollToShelf(created.id), 50);
  }

  async function putBack(entry) {
    try {
      await onPutBackRemoved(entry);
      showToast(t("inventory.removed.putBackDone", { name: entry.item.name }));
    } catch {
      showToast(t("inventory.removed.putBackFailed", { name: entry.item.name }));
    }
  }

  const eatFirst = eatFirstItems(items);
  const tabbed = isPhone && !arranging && showing.length > 1;
  const tabs = [];
  for (const sec of showing) {
    const id = tabOfShelf(sec.id);
    const count = items.filter((i) => onShelf(i, sec.id, shelfIds)).length;
    const tab = tabs.find((x) => x.id === id);
    if (tab) tab.count += count;
    else tabs.push({ id, label: id === MEALS_TAB ? t("inventory.tabs.meals") : sec.label, count });
  }
  // Prepared meals and Leftovers are one "Meals" shelf (Matt, Dec 18 2026), on the computer as on
  // the phone's Meals tab: the Leftovers shelf folds into Prepared meals, which keeps its place, its
  // drop target and its +. Arrange shows the two apart, to rename, move or delete either.
  const mealsMerged = !arranging && showing.some((sec) => sec.id === "prepared") && showing.some((sec) => sec.id === "leftovers");
  const shown = mealsMerged
    ? showing
        .filter((sec) => sec.id !== "leftovers")
        .map((sec) => (sec.id === "prepared" ? { ...sec, label: t("inventory.tabs.meals"), meals: true } : sec))
    : showing;
  const onScreen = shown;
  const itemsOn = (loc) =>
    items.filter((i) => onShelf(i, loc.id, shelfIds) || (loc.meals && onShelf(i, "leftovers", shelfIds)));

  return (
    <div className="riso-theme riso-inv inv-page" data-theme="light">
      <div className="riso-inv-header">
        <div className="riso-inv-title-block">
          <p className="riso-inv-summary">
            <span>{t("inventory.itemCount", { count: items.length })}</span>
            <span>{t("inventory.soonCount", { count: soonCount })}</span>
            {expiredCount > 0 && <span className="expired">{t("inventory.expiredCount", { count: expiredCount })}</span>}
          </p>
          <h1 className="riso-inv-title">
            {t("inventory.title")} <span className="accent">{t("inventory.titleAccent")}</span>
          </h1>
        </div>
        <div className="riso-inv-header-actions">
          <button type="button" className="riso-inv-btn" onClick={() => setShowScan(true)}>
            {t("inventory.scanReceipt")}
          </button>
          <button type="button" className="riso-inv-btn" onClick={() => setShowLink(true)}>
            {t("inventory.storeLink.button")}
          </button>
          <button
            type="button"
            className="riso-inv-btn primary"
            onClick={() => {
              setAddLocation("fridge");
              setShowAdd(true);
            }}
          >
            {t("inventory.addItem")}
          </button>
        </div>
      </div>

      {(unknownStorage.length > 0 || oldShelves.length > 0) && (
        <div className="riso-inv-storagebanner" role="status">
          <span className="riso-inv-storagebanner-text">
            {unknownStorage.length > 0 && t("inventory.storageBanner.unknown", { count: unknownStorage.length })}
            {unknownStorage.length > 0 && oldShelves.length > 0 ? " " : ""}
            {oldShelves.length > 0 && t("inventory.storageBanner.oldShelf", { name: oldShelves[0].name })}
          </span>
          <button type="button" className="riso-inv-btn" onClick={() => setStorageOpen(true)}>
            {t("inventory.storageBanner.review")}
          </button>
        </div>
      )}

      {items.length === 0 && <p className="empty-state">{t("inventory.empty")}</p>}

      {eatFirst.length > 0 && <EatFirst items={eatFirst} onOpen={setActiveItemId} onFindRecipes={onFindRecipes} />}

      <div className="inv-toolbar">
        <ViewToggle view={view} onChange={setView} />
        <span className="inv-toolbar-spacer" />
        {arranging && (
          <AddSectionButton hasHidden={sections.some((sec) => sec.hidden)} onOpenSheet={() => setShelfSheetOpen(true)} onAdd={addShelf} />
        )}
        <button type="button" className={`inv-mode-btn${selecting ? " on" : ""}`} aria-pressed={selecting} onClick={() => toggleMode("select")}>
          {selecting ? t("inventory.mode.doneSelecting") : t("inventory.mode.select")}
        </button>
        <button type="button" className={`inv-mode-btn${arranging ? " on" : ""}`} aria-pressed={arranging} onClick={() => toggleMode("arrange")}>
          {arranging ? t("inventory.mode.doneArranging") : t("inventory.mode.arrange")}
        </button>
      </div>

      {tabbed && <ShelfMenu tabs={tabs} sections={onScreen} />}

      <div className="inv-shelves" ref={gridRef} onClickCapture={swallowClick}>
        <ReorderList ids={onScreen.map((loc) => shelfDragId(loc.id))} strategy={shelfStrategy}>
          {onScreen.map((loc) => (
            <ShelfColumn
              key={loc.id}
              location={loc}
              items={itemsOn(loc)}
              spiceRack={shelfIds.spiceRacks?.has(loc.id) ?? false}
              shelfIds={shelfIds}
              view={view}
              onUpdate={onUpdate}
              recipes={recipes}
              activeItemId={activeItemId}
              selectedIds={selectedIds}
              onSelect={setActiveItemId}
              onToggleSelect={selecting ? toggleSelect : null}
              arranging={arranging}
              editing={editingId === loc.id}
              onEdit={(on) => setEditingId(on ? loc.id : null)}
              onAddHere={() => {
                setAddLocation(loc.id);
                setShowAdd(true);
              }}
              onRename={(name) => renameSection(loc, name)}
              onDelete={() => {
                setEditingId(null);
                setDeleting({ id: loc.id, count: countOnShelf(items, sections, loc.id) });
              }}
              focusName={!isPhone}
              oldCopy={oldCopyIds.has(loc.id)}
              resizable={!isPhone}
              onResize={({ span, height }) => updateSection(loc.id, { span, height })}
              onMoveByKey={moveSectionByKey}
            />
          ))}
        </ReorderList>
      </div>

      <RemovedStrip
        className="riso-inv-removed"
        collapsible
        open={removedOpen}
        onToggle={() => setRemovedOpen((o) => !o)}
        label={t("inventory.removed.title")}
        items={removed.map((entry) => ({
          key: entry.id,
          name: entry.item.name,
          meta: `${removedHowLabel(entry.how)} · ${removedWhenLabel(entry.removedAt)}`,
          putBackLabel: t("inventory.removed.putBack"),
          ariaLabel: t("inventory.removed.putBackAria", { name: entry.item.name }),
          onPutBack: () => putBack(entry),
        }))}
      />

      {activeItem && (
        <InventoryItemForm
          key={activeItem.id}
          mode="edit"
          item={activeItem}
          sections={sections}
          recipes={recipes}
          onSave={onUpdate}
          onDelete={onDelete}
          onConsume={onConsume}
          onFindRecipes={onFindRecipes}
          onPlanMeal={onPlanMeal}
          onToast={showToast}
          onClose={closeItem(activeItem.id)}
          isPhone={isPhone}
        />
      )}

      {deleting && sections.some((sec) => sec.id === deleting.id) && (
        <DeleteShelfSheet
          key={deleting.id}
          shelf={sections.find((sec) => sec.id === deleting.id)}
          count={deleting.count}
          choices={moveChoices(sections, deleting.id)}
          initial={defaultMoveTarget(sections, deleting.id)}
          isPhone={isPhone}
          onConfirm={(target) => confirmDelete(sections.find((sec) => sec.id === deleting.id), target)}
          onClose={() => setDeleting(null)}
        />
      )}

      {shelfSheetOpen && (
        <AddShelfSheet
          hidden={hiddenShelves(sections, items)}
          isPhone={isPhone}
          onAdd={addShelf}
          onBringBack={bringBack}
          onClose={() => setShelfSheetOpen(false)}
        />
      )}

      {storageOpen && (
        <InventoryStorageSheet
          items={unknownStorage}
          shelfName={shelfName}
          shelfIds={shelfIds}
          oldShelves={oldShelves}
          isPhone={isPhone}
          onConfirm={confirmStorage}
          onDeleteShelf={deleteOldShelf}
          onClose={() => setStorageOpen(false)}
        />
      )}

      {selectedIds.size > 0 && (
        <FloatingActionBar
          count={selectedIds.size}
          onFindRecipes={onFindRecipesForSelection}
          onConsume={handleConsumeSelected}
          onFreeze={handleFreezeSelected}
          onClear={() => setSelectedIds(new Set())}
        />
      )}

      {showAdd && (
        <InventoryItemForm
          key={addLocation}
          mode="add"
          sections={sections}
          defaultLocation={addLocation}
          recipes={recipes}
          onAdd={onAdd}
          onDelete={onDelete}
          onToast={showToast}
          onClose={() => setShowAdd(false)}
          isPhone={isPhone}
        />
      )}
      {showScan && (
        <Modal title={t("inventory.scanReceipt")} onClose={() => setShowScan(false)}>
          <ReceiptScanPanel onRequestInventoryAdd={onRequestInventoryAdd} onDone={() => setShowScan(false)} />
        </Modal>
      )}
      {showLink && (
        <Modal title={t("inventory.storeLink.title")} onClose={() => setShowLink(false)}>
          <StoreLinkPanel onRequestInventoryAdd={onRequestInventoryAdd} onDone={() => setShowLink(false)} />
        </Modal>
      )}
    </div>
  );
}
