import { useState } from "react";
import { Popup } from "./RisoControls.jsx";
import { RecipesLine } from "./RecipesLine.jsx";
import { cleanQuantityTyping, displayQuantity, GROCERY_UNITS, ownUnit, quantityToSave, stepQuantity } from "../lib/groceryQuantity.js";
import { unitOptionLabel } from "../lib/units.js";
import { t } from "../i18n/index.js";

// Edit item (« Modifier l'article »): a grocery row's name, how many to buy, what that number
// counts and a short note, in the shared Popup (the bottom sheet on a phone). It opens from the
// row's name (GroceryItem's `onEdit`). Everything is saved on the row's GroceryItemOverride, so
// the recipes themselves never change, and a recipe row keeps counting for its meals under its
// new name. Design: "Cookbook | Grocery edit" (Dec 21 2026).
//
// `onSave({ name, quantity, note })` gets null for anything back to how it was.
export function GroceryEditSheet({ item, isPhone, onSave, onClose }) {
  const base = item.baseLabel ?? item.label;
  const [name, setName] = useState(item.label);
  const [qty, setQty] = useState(displayQuantity(item));
  const [unit, setUnit] = useState(ownUnit(item));
  const [note, setNote] = useState(item.note || "");
  const units = GROCERY_UNITS.includes(unit) || !unit ? GROCERY_UNITS : [...GROCERY_UNITS, unit];

  const trimmedName = name.trim().replace(/\s+/g, " ");
  const quantity = quantityToSave(qty, item, unit);
  const bad = quantity === undefined;

  function save() {
    if (bad) return;
    onSave({
      name: trimmedName && trimmedName !== base ? trimmedName : null,
      quantity,
      note: note.trim() || null,
    });
  }

  return (
    <Popup label={t("grocery.edit.title")} onClose={onClose} isPhone={isPhone} narrow>
      <form
        className="riso-itemform riso-itemedit riso-groceryedit"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <h2 className="riso-groceryedit-title">{t("grocery.edit.title")}</h2>

        <label className="riso-itemedit-field-block">
          <span className="riso-itemform-label">{t("grocery.edit.name")}</span>
          <input className="riso-itemedit-field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          {(item.usedIn || []).length > 0 && (
            <p className="riso-groceryedit-hint">
              {t("grocery.edit.stillFor")} <RecipesLine usedIn={item.usedIn} className="riso-groceryedit-recipes" />
            </p>
          )}
          {trimmedName !== base && (
            <p className="riso-groceryedit-hint">
              {t("grocery.edit.was", { name: base })}
              <button type="button" className="link-btn" onClick={() => setName(base)}>
                {t("grocery.edit.undoName")}
              </button>
            </p>
          )}
        </label>

        <div className="riso-itemedit-field-block">
          <span className="riso-itemform-label">{t("grocery.edit.howMany")}</span>
          <div className="riso-itemedit-row">
            <div className="riso-itemedit-stepper">
              <button type="button" aria-label={t("grocery.edit.less")} onClick={() => setQty((q) => stepQuantity(q, -1))}>
                −
              </button>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-label={t("grocery.edit.howMany")}
                aria-invalid={bad || undefined}
                value={qty}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setQty(cleanQuantityTyping(e.target.value))}
              />
              <button type="button" aria-label={t("grocery.edit.more")} onClick={() => setQty((q) => stepQuantity(q, 1))}>
                +
              </button>
            </div>
          </div>
        </div>

        <fieldset className="riso-itemedit-field-block riso-groceryedit-units">
          <legend className="riso-itemform-label">{t("grocery.edit.ofWhat")}</legend>
          <div className="riso-chip-row">
            <button type="button" className={`riso-chip${!unit ? " active" : ""}`} aria-pressed={!unit} onClick={() => setUnit("")}>
              {t("grocery.edit.justNumber")}
            </button>
            {units.map((u) => (
              <button key={u} type="button" className={`riso-chip${unit === u ? " active" : ""}`} aria-pressed={unit === u} onClick={() => setUnit(u)}>
                {unitOptionLabel(u)}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="riso-itemedit-field-block">
          <span className="riso-itemform-label">{t("grocery.edit.note")}</span>
          <input
            className="riso-itemedit-field"
            value={note}
            maxLength={120}
            placeholder={t("grocery.edit.notePlaceholder")}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>

        <div className="riso-itemedit-actions riso-itemedit-footer">
          <button type="button" className="riso-itemedit-btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="riso-itemedit-btn primary" disabled={bad}>
            {t("grocery.edit.save")}
          </button>
        </div>
      </form>
    </Popup>
  );
}
