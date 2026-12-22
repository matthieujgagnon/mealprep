import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { Popup, Switch } from "./RisoControls.jsx";
import { PreparedMealSwitch } from "./PreparedMealSwitch.jsx";
import { ReportProblemLink } from "./Feedback.jsx";
import { ERROR_LABELS } from "../lib/feedback.js";
import { ItemPhoto, photoFor } from "./ItemPhoto.jsx";
import { UnitSelect } from "./UnitSelect.jsx";
import { categoryLabel } from "../lib/pantryInventory.js";
import { formatFractionQuantity, parseQuantityInput, unitLabel } from "../lib/units.js";
import { isImageFile, uploadPhoto } from "../lib/photoUpload.js";
import {
  ADD_QUICK,
  EDIT_QUICK,
  USE_BY_CHIPS,
  buildAddPayload,
  buildEditPatch,
  commitQuantity,
  dateFromDays,
  daysFromDate,
  expiryTag,
  lineForDays,
  rangeText,
  startDays,
  stepQuantity,
  useByKind,
} from "../lib/inventoryForm.js";
import { leftoverExpiry, leftoverKeepDays, thawPatch, FRIDGE_DAYS } from "../lib/leftovers.js";
import { linksFromItem, recipesUsingItem } from "../lib/inventoryMatch.js";
import { useInventoryLinks } from "./InventoryLinks.js";
import { isMealItem } from "../lib/mealItem.js";
import { LEFTOVERS_SHELF, STORAGES, defaultShelfOf, followHidden, isStorage, shelfSetOf } from "../lib/shelves.js";
import { FreshTag, MealTag } from "./InventoryItems.jsx";
import { PreparedTag } from "./RisoPills.jsx";
import { expiryDay } from "../lib/quebecDay.js";
import { t } from "../i18n/index.js";
import { formatDate } from "../i18n/format.js";

// The one form behind "+ Add item" and a tapped item card (design handoff:
// docs/design/inventory-item-form/README.md). Add mode adds as many items as you
// like (Enter or "Add and next" keeps the form open); Edit mode works on a copy of
// the item that only Save changes commits. Typing an item in here counts as
// confirming it, so Add goes straight to Inventory (see CLAUDE.md).
//
// Leftovers are the same form in its Leftovers mode (the Leftovers chip, or the
// Leftovers shelf's +, or a leftover item opened): portions, Fridge or Freezer with
// the leftover keep times (lib/leftovers.js), and the recipe they're from, if any.

function Step({ n, children }) {
  return (
    <div className="riso-itemform-step">
      {n != null && <span className="riso-itemform-step-n">{n}</span>}
      <span className="riso-itemform-label">{children}</span>
    </div>
  );
}

// The photo box: drop a picture, upload one, or paste a link. Only http(s) links.
function PhotoPanel({ item, photo, onChange, optional }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [link, setLink] = useState("");
  const own = photo && photo !== "none" ? photo : null;
  const generic = !own && photoFor({ name: item.name, imageUrl: photo });
  const hidden = photo === "none";

  async function attach(file) {
    if (!file) return;
    if (!isImageFile(file)) return setError(t("inventory.pickImage"));
    setBusy(true);
    setError(null);
    try {
      onChange(await uploadPhoto(file));
    } catch (err) {
      setError(err.message || t("inventory.uploadFailed"));
    } finally {
      setBusy(false);
    }
  }

  function applyLink() {
    const url = link.trim();
    if (!url) return;
    if (!/^https?:\/\/\S+$/i.test(url)) return setError(t("inventory.linkHttp"));
    setError(null);
    setLink("");
    onChange(url);
  }

  return (
    <div>
      <div className="riso-itemform-label">{optional ? t("inventory.form.photoOptional") : t("inventory.form.photo")}</div>
      <div
        className="riso-itemform-photo"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          attach(e.dataTransfer.files?.[0]);
        }}
      >
        {own ? (
          <div className="riso-itemform-photo-row">
            <img className="riso-itemform-thumb" src={own} alt="" />
            <button type="button" className="riso-itemform-small" onClick={() => fileRef.current?.click()} disabled={busy}>
              {busy ? t("inventory.uploading") : t("inventory.changePhoto")}
            </button>
            <button type="button" className="link-btn subtle" onClick={() => onChange(null)}>
              {t("inventory.removePhoto")}
            </button>
          </div>
        ) : (
          <>
            <div className="riso-itemform-drop">{t("inventory.form.dropPicture")}</div>
            <button type="button" className="riso-itemform-pillbtn" onClick={() => fileRef.current?.click()} disabled={busy}>
              {busy ? t("inventory.uploading") : t("inventory.form.uploadPhoto")}
            </button>
            <div className="riso-itemform-or">{t("inventory.form.or")}</div>
            <div className="riso-itemform-linkrow">
              <input
                type="url"
                value={link}
                placeholder={t("inventory.form.linkPlaceholder")}
                aria-label={t("inventory.photoLink")}
                onChange={(e) => setLink(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyLink();
                  }
                }}
              />
              <button type="button" className="riso-itemform-pillbtn small" onClick={applyLink}>
                {t("inventory.form.use")}
              </button>
            </div>
          </>
        )}
        {error && <div className="riso-itemform-error" role="alert">{error}</div>}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden aria-label={t("inventory.itemPhoto")}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            attach(file);
          }}
        />
      </div>
      {generic && !hidden && (
        <div className="riso-itemform-stock">
          {t("inventory.stockPhoto")}{" "}
          <button type="button" className="link-btn subtle" onClick={() => onChange("none")}>
            {t("inventory.hideIt")}
          </button>
        </div>
      )}
      {hidden && photoFor({ name: item.name, imageUrl: null }) && (
        <div className="riso-itemform-stock">
          <button type="button" className="link-btn subtle" onClick={() => onChange(null)}>
            {t("inventory.showStock")}
          </button>
        </div>
      )}
    </div>
  );
}

// The picture editor (the item pop-up's own screen, Matt Dec 2026): a big preview of what the
// item will show, one switch for where the picture comes from (Upload, a Link, the app's Stock
// picture, or None), then Back (changes nothing) and Save picture (saves it right away). A picture
// from a link is copied into the app (api.photoFromLink) so it keeps showing if the page changes;
// when the site won't hand it over, the link itself is kept.
const sourceOf = (photo) => (photo === "none" ? "none" : !photo ? "stock" : /^https?:/i.test(photo) ? "link" : "upload");

function PhotoEditor({ item, photo, onBack, onSave }) {
  const fileRef = useRef(null);
  const [source, setSource] = useState(sourceOf(photo));
  const [draft, setDraft] = useState(photo ?? null);
  const [link, setLink] = useState(sourceOf(photo) === "link" ? photo : "");
  const [broken, setBroken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const changed = (draft ?? null) !== (photo ?? null);

  function choose(next) {
    setSource(next);
    setError(null);
    setBroken(false);
    if (next === "stock") setDraft(null);
    else if (next === "none") setDraft("none");
    else if (next === "link") setDraft(/^https?:\/\/\S+$/i.test(link.trim()) ? link.trim() : photo);
    else if (sourceOf(photo) === "upload") setDraft(photo);
  }

  function typeLink(value) {
    setLink(value);
    setBroken(false);
    const url = value.trim();
    if (!url) return setError(null);
    if (!/^https?:\/\/\S+$/i.test(url)) return setError(t("inventory.linkHttp"));
    setError(null);
    setDraft(url);
  }

  async function attach(file) {
    if (!file) return;
    if (!isImageFile(file)) return setError(t("inventory.pickImage"));
    setBusy(true);
    setError(null);
    try {
      setDraft(await uploadPhoto(file));
      setBroken(false);
    } catch (err) {
      setError(err.message || t("inventory.uploadFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!changed || broken || busy) return;
    setBusy(true);
    setError(null);
    try {
      let next = draft;
      if (source === "link" && /^https?:/i.test(draft || "")) {
        next = await api.photoFromLink(draft).then((res) => res.url).catch(() => draft);
      }
      await onSave(next);
    } catch (err) {
      setError(err.message || t("inventory.form.saveFailed"));
      setBusy(false);
    }
  }

  const sources = ["upload", "link", "stock", "none"];
  const shown = (source === "link" || source === "upload") && draft && draft !== "none" ? draft : null;
  return (
    <div className="riso-itemform riso-itemedit riso-photoeditor">
      <h2 className="riso-photoeditor-title">{t("inventory.photoEditor.title", { name: item.name || t("inventory.form.thisItem") })}</h2>
      <div
        className="riso-photoeditor-preview"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          choose("upload");
          attach(e.dataTransfer.files?.[0]);
        }}
      >
        {shown ? (
          <img src={shown} alt="" onError={() => setBroken(true)} onLoad={() => setBroken(false)} />
        ) : (
          <ItemPhoto item={{ ...item, imageUrl: draft }} />
        )}
        <span className="riso-photoeditor-badge">{changed ? t("inventory.photoEditor.new") : t(`inventory.photoEditor.now.${sourceOf(photo)}`)}</span>
      </div>

      <div className="riso-itemedit-field-block">
        <div className="riso-itemform-label">{t("inventory.photoEditor.from")}</div>
        <div className="riso-itemedit-seg" role="group" aria-label={t("inventory.photoEditor.from")}>
          {sources.map((id) => (
            <button key={id} type="button" className={source === id ? "on" : ""} aria-pressed={source === id} onClick={() => choose(id)}>
              {t(`inventory.photoEditor.source.${id}`)}
            </button>
          ))}
        </div>
      </div>

      {source === "upload" && (
        <div className="riso-photoeditor-drop">
          <span>{t("inventory.form.dropPicture")}</span>
          <button type="button" className="riso-itemedit-btn" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? t("inventory.uploading") : t("inventory.photoEditor.choose")}
          </button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden aria-label={t("inventory.itemPhoto")}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              attach(file);
            }}
          />
        </div>
      )}
      {source === "link" && (
        <div>
          <input
            className="riso-itemedit-field riso-photoeditor-link"
            type="url"
            value={link}
            placeholder={t("inventory.form.linkPlaceholder")}
            aria-label={t("inventory.photoLink")}
            onChange={(e) => typeLink(e.target.value)}
          />
          {link.trim() && !error && (
            <p className={`riso-photoeditor-check${broken ? " bad" : ""}`} role="status">
              {broken ? t("inventory.photoEditor.notPicture") : t("inventory.photoEditor.found")}
            </p>
          )}
        </div>
      )}
      {source === "stock" && <p className="riso-itemform-note">{t("inventory.photoEditor.stockNote")}</p>}
      {source === "none" && <p className="riso-itemform-note">{t("inventory.photoEditor.noneNote")}</p>}

      {error && <div className="riso-itemform-error" role="alert">{error}</div>}

      <div className="riso-itemedit-actions riso-itemedit-footer">
        <button type="button" className="riso-itemedit-btn" onClick={onBack}>
          {t("inventory.photoEditor.back")}
        </button>
        <button type="button" className="riso-itemedit-btn primary" onClick={save} disabled={!changed || broken || busy}>
          {t("inventory.photoEditor.save")}
        </button>
      </div>
    </div>
  );
}

export function InventoryItemForm({
  mode,
  item,
  sections,
  defaultLocation = "fridge",
  recipes = [],
  onAdd,
  onSave,
  onDelete,
  onConsume,
  onFindRecipes,
  onPlanMeal,
  onToast,
  onClose,
  isPhone,
}) {
  const edit = mode === "edit";
  const labelFor = Object.fromEntries(sections.map((s) => [s.id, s.label]));
  const startLeftover = edit ? !!item.isLeftover : defaultLocation === "leftovers";
  // "Stored in" is WHERE IT IS KEPT: Fridge, Freezer or Pantry only (the use-by comes from it).
  // Which SHELF it shows on is the separate choice under it (`shelf`, lib/shelves.js). It is a fixed
  // list, in the order the shelves sit on the page: a shelf that is deleted is still a place to keep things.
  const pageOrder = new Map(sections.map((s, i) => [s.id, i]));
  const storage = STORAGES.map((id) => ({ id, label: labelFor[id] || t(`locations.${id}`) })).sort(
    (a, b) => (pageOrder.get(a.id) ?? STORAGES.length) - (pageOrder.get(b.id) ?? STORAGES.length)
  );
  // The shelves as the page shows them: a deleted shelf's items show on the shelf it moved to.
  const shelfSet = shelfSetOf(sections);
  const leftoversOn = followHidden(LEFTOVERS_SHELF, shelfSet);
  // Pressing a shelf's own + starts there: a storage shelf says where it is kept, Prepared meals
  // starts the Prepared meal switch on, one of the person's own shelves is the shelf chosen.
  const startLoc = edit ? item.location : startLeftover ? "fridge" : isStorage(defaultLocation) ? defaultLocation : "fridge";
  const startShelf = edit
    ? sections.some((s) => s.id === item.shelf) ? item.shelf : null
    : startLeftover || isStorage(defaultLocation) || defaultLocation === "prepared"
    ? null
    : sections.some((s) => s.id === defaultLocation)
    ? defaultLocation
    : null;
  const savedDate = edit ? expiryDay(item.expiresAt) || "" : "";
  // A saved date that isn't the lists' own figure for this food is the user's date.
  const listDate = edit ? expiryDay(item.locations?.[item.location]?.expiresAt) : null;

  const [leftover, setLeftover] = useState(startLeftover);
  // Prepared meal. A NEW item whose name looks like a ready meal starts on (`suggested`)
  // until the person touches the switch; an item already in Inventory is never changed
  // by its name, only by its saved flag and the switch.
  const [prepared, setPrepared] = useState(edit ? item.isPreparedMeal === true : defaultLocation === "prepared");
  const [preparedSuggested, setPreparedSuggested] = useState(false);
  const preparedTouched = useRef(!edit && defaultLocation === "prepared");
  const [recipeId, setRecipeId] = useState(edit ? item.recipeId || "" : "");
  const leftoverRecipe = recipes.find((r) => r.id === recipeId) || null;
  const [name, setName] = useState(edit ? item.name : "");
  const [qtyText, setQtyText] = useState(edit ? formatFractionQuantity(item.quantity ?? 0) : "1");
  const [qtyDraft, setQtyDraft] = useState(null);
  const [unit, setUnit] = useState(edit ? item.unit || "" : "");
  const [loc, setLoc] = useState(startLoc); // where it is KEPT
  const [locTouched, setLocTouched] = useState(false);
  // WHICH SHELF it shows on, when the person chose one; null = the default (where it is kept, or
  // Prepared meals for a prepared meal), which keeps following the two as they change.
  const [shelf, setShelf] = useState(startShelf);
  const [opts, setOpts] = useState(edit ? item.locations || {} : {});
  const [tips, setTips] = useState({}); // a short tip key for each place (add mode)
  // Edit: the photo box opens from the picture at the top (Matt's pop-up, option C, Dec 2026).
  const [photoOpen, setPhotoOpen] = useState(false);
  const [useByOpen, setUseByOpen] = useState(false);
  const [category, setCategory] = useState(edit ? item.category : "Other");
  const [expiresAt, setExpiresAt] = useState(
    edit ? savedDate : dateFromDays(startLeftover ? leftoverKeepDays(null, startLoc) : startDays(null, startLoc).days)
  );
  const [custom, setCustom] = useState(edit ? !!savedDate && savedDate !== listDate : false);
  const [photo, setPhoto] = useState(edit ? item.imageUrl ?? null : null);
  const [recent, setRecent] = useState([]);
  const [added, setAdded] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const nameRef = useRef(null);
  const qtyTouched = useRef(false);
  // What the lookup needs when it comes back a moment later.
  const live = useRef({});
  live.current = { loc, locTouched, custom, leftover };

  // Recent foods (add mode).
  useEffect(() => {
    if (edit) return undefined;
    let cancelled = false;
    api
      .listRecentPantryItems()
      .then((rows) => !cancelled && setRecent(rows))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [edit]);

  // Look up how long it keeps in every place as the name settles (add mode): the
  // shelf cards show it, the shelf and the use-by date follow it until you choose
  // your own.
  useEffect(() => {
    if (edit) return undefined;
    const q = name.trim();
    let cancelled = false;
    const timer = setTimeout(
      () => {
        if (!q) {
          setOpts({});
          setTips({});
          if (!preparedTouched.current) {
            setPrepared(false);
            setPreparedSuggested(false);
          }
          if (!live.current.custom && !live.current.leftover) setExpiresAt(dateFromDays(startDays(null, live.current.loc).days));
          return;
        }
        api
          .suggestPantryExpiration(q)
          .then((res) => {
            // Leftovers keep for the leftover times, not the ones for the name.
            if (cancelled || live.current.leftover) return;
            const locations = res.locations || {};
            const found = res.tips || {};
            setOpts(locations);
            setTips(found);
            if (res.category) setCategory(res.category);
            if (!preparedTouched.current) {
              setPrepared(res.readyMeal === true);
              setPreparedSuggested(res.readyMeal === true);
            }
            const cur = live.current;
            let nextLoc = cur.loc;
            if (!cur.locTouched && isStorage(res.location)) {
              nextLoc = res.location;
              setLoc(nextLoc);
            }
            if (!cur.custom) setExpiresAt(dateFromDays(startDays(locations[nextLoc], nextLoc, found[nextLoc]).days));
          })
          .catch(() => {});
      },
      q ? 300 : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, edit]);

  function chooseLocation(id) {
    setLoc(id);
    setLocTouched(true);
    if (!custom) setExpiresAt(dateFromDays(leftover ? leftoverKeepDays(leftoverRecipe, id) : startDays(opts[id], id, tips[id]).days));
  }

  // The Leftovers chip (add mode): portions in the fridge, kept the leftover time.
  function togglePrepared() {
    preparedTouched.current = true;
    setPrepared((on) => !on);
  }

  function toggleLeftover() {
    const on = !leftover;
    setLeftover(on);
    if (on) setPrepared(false);
    setUnit(on ? "portion" : "");
    setCategory(on ? "Deli & Prepared Foods" : "Other");
    const place = on ? (loc === "freezer" ? "freezer" : "fridge") : loc;
    setLoc(place);
    if (!custom) setExpiresAt(dateFromDays(on ? leftoverKeepDays(leftoverRecipe, place) : startDays(opts[place], place, tips[place]).days));
  }

  // The recipe the leftovers are from: it names them, until a name is typed.
  function chooseRecipe(id) {
    const recipe = recipes.find((r) => r.id === id) || null;
    setRecipeId(id);
    if (recipe && (!name.trim() || name === leftoverRecipe?.title)) setName(recipe.title);
    if (!custom) setExpiresAt(dateFromDays(leftoverKeepDays(recipe, loc)));
  }

  function useRecent(row, fillName) {
    if (fillName) setName(row.name);
    if (row.quantity != null) {
      setQtyText(formatFractionQuantity(row.quantity));
      setUnit(row.unit || "");
      qtyTouched.current = true;
    }
    if (isStorage(row.location)) {
      setLoc(row.location);
      setLocTouched(true);
    }
    nameRef.current?.focus();
  }

  function changeName(value) {
    setName(value);
    const same = !edit && !qtyTouched.current && recent.find((r) => r.name.toLowerCase() === value.trim().toLowerCase());
    if (same) useRecent(same, false);
  }

  function setUseBy(dateStr) {
    setExpiresAt(dateStr);
    setCustom(true);
  }

  function stepQty(dir) {
    qtyTouched.current = true;
    setQtyText(stepQuantity(qtyDraft ?? qtyText, unit, dir));
    setQtyDraft(null);
  }

  function commitQty() {
    if (qtyDraft == null) return;
    qtyTouched.current = true;
    setQtyText(commitQuantity(qtyDraft, qtyText));
    setQtyDraft(null);
  }

  const days = daysFromDate(expiresAt);
  const tag = expiryTag(days);
  const line = lineForDays(days);
  // The shelf it shows on: the one chosen, else the default (it follows where it is kept, and
  // Prepared meals while the switch is on). Choosing the default one is "no choice".
  const defaultShelf = defaultShelfOf({ isLeftover: leftover, isPreparedMeal: prepared, location: loc });
  const ownShelf = shelf ?? defaultShelf;
  const shownShelf = followHidden(ownShelf, shelfSet);
  const shelfChoices = sections.filter((s) => s.id !== "leftovers" && !s.hidden);
  const shelfName = labelFor[shownShelf] || "";
  const chooseShelf = (id) => setShelf(id === defaultShelf ? null : id);
  const here = startDays(opts[loc], loc, tips[loc]);
  const kind = useByKind({ days, custom, known: here.known });
  const trimmed = name.trim();
  const qtyNum = parseQuantityInput(qtyText);
  const unitText = unit ? unitLabel(unit, qtyNum) : "";
  const place = t(`inventory.form.place.${loc}`) === `inventory.form.place.${loc}` ? labelFor[loc] || "" : t(`inventory.form.place.${loc}`);
  const dateText = expiresAt
    ? formatDate(new Date(`${expiresAt}T12:00:00`), { month: "short", day: "numeric", year: Math.abs(days ?? 0) > 300 ? "numeric" : undefined })
    : "";
  const noteVars = { date: dateText, item: trimmed || t("inventory.form.thisItem"), place, range: opts[loc] ? rangeText(opts[loc]) : "" };
  // Nothing typed yet: no claim about a food, just the date.
  const bare = !edit && !trimmed && (kind === "known" || kind === "rough");
  const note = bare ? t("inventory.form.noteBare", noteVars) : {
    none: t("inventory.form.noteNone"),
    expired: t("inventory.form.noteExpired", noteVars),
    custom: t("inventory.form.noteCustom", noteVars),
    known: t("inventory.form.noteKnown", noteVars),
    rough: t("inventory.form.noteRough", noteVars),
  }[kind];
  // The tip says how to keep it there ("Once ripe..."), after the date that is ours or when there is none.
  const tip = !edit && !leftover && !prepared && trimmed && (kind === "known" || (kind === "none" && !custom)) && tips[loc] ? t(`storageTip.${tips[loc]}`) : "";
  const tagText = {
    none: t("inventory.form.tagNone"),
    expired: t("inventory.form.tagExpired"),
    today: t("days.today"),
    tomorrow: t("inventory.form.tagTomorrow"),
    days: t("inventory.form.tagDays", { count: tag.count }),
    months: t("inventory.form.tagMonths", { count: tag.count }),
  }[tag.kind];

  // Leftovers go in the fridge or the freezer, with their keep times on the cards.
  const leftoverRange = (id) =>
    id === "freezer"
      ? t("cookMode.freezerRange")
      : leftoverRecipe?.fridgeLifeDays && leftoverRecipe.fridgeLifeDays !== FRIDGE_DAYS
      ? t("cooked.leftovers.keepDays", { count: leftoverKeepDays(leftoverRecipe, "fridge") })
      : t("cookMode.fridgeRange");
  // Anything else can be kept in any of the three, editing too (Matt, Dec 1 2026: vol-au-vent
  // shells live in the pantry even though the lists only give them a fridge and a freezer time).
  // A place with no time just shows no range.
  const cards = leftover ? storage.filter((s) => s.id === "fridge" || s.id === "freezer") : storage;
  const canFreeze = edit && item.location !== "freezer" && (leftover || !!opts.freezer);
  const canThaw = edit && leftover && item.location === "freezer";
  const plannable = recipes.filter((r) => !r.isPlaceholder);
  // How many recipes use it: the one matcher decides (lib/inventoryMatch.js), so
  // « Poulet » finds the chicken recipes. A meal is not an ingredient: no count.
  const asShown = edit ? { ...item, isPreparedMeal: prepared } : null;
  const isMeal = edit && isMealItem(asShown);
  const recipeCount = edit ? recipesUsingItem(asShown, recipes).length : 0;
  // The recipe names you taught that count as this item (« Je l'ai comme… »), each with
  // a × that stops counting it (with an Undo).
  const links = useInventoryLinks();
  const alsoCounts = edit && links ? linksFromItem(item) : [];

  async function submitAdd(keepOpen) {
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const payload = buildAddPayload({ name, qtyText, unit, location: loc, shelf: leftover ? null : shelf, category, expiresAt, photo, isPreparedMeal: prepared && !leftover });
      const created = await onAdd(leftover ? { ...payload, unit: "portion", isLeftover: true, recipeId: recipeId || null } : payload);
      setAdded((rows) => [...rows, { id: created?.id, name: trimmed, qtyText, unit, loc: leftover ? leftoversOn : shownShelf }]);
      onToast(t("inventory.form.toastAdded", { name: trimmed, location: (leftover ? labelFor[leftoversOn] : shelfName) || "" }));
      if (keepOpen) {
        setName("");
        setQtyText("1");
        setQtyDraft(null);
        setUnit("");
        setPhoto(null);
        setCategory(leftover ? "Deli & Prepared Foods" : "Other");
        setUnit(leftover ? "portion" : "");
        setPrepared(false);
        setPreparedSuggested(false);
        preparedTouched.current = false;
        setOpts({});
        setCustom(false);
        qtyTouched.current = false;
        setExpiresAt(dateFromDays(leftover ? leftoverKeepDays(leftoverRecipe, loc) : startDays(null, loc).days));
        nameRef.current?.focus();
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || t("inventory.form.addFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function undo(row) {
    setAdded((rows) => rows.filter((r) => r !== row));
    if (row.id) {
      try {
        // Taking back an add: gone for good, not kept on Recently removed.
        await onDelete(row.id, { forget: true });
      } catch {
        /* already gone */
      }
    }
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const patch = buildEditPatch(item, { name, qtyText, unit, location: loc, shelf: leftover ? undefined : shelf, expiresAt, photo, isPreparedMeal: leftover ? undefined : prepared });
      if (leftover && (recipeId || null) !== (item.recipeId || null)) patch.recipeId = recipeId || null;
      if (Object.keys(patch).length > 0) await onSave(item.id, patch);
      onToast(t("inventory.form.toastSaved"));
      onClose();
    } catch (err) {
      setError(err.message || t("inventory.form.saveFailed"));
      setBusy(false);
    }
  }

  async function finish(action) {
    if (busy) return;
    setBusy(true);
    try {
      if (action === "freeze") {
        const now = new Date();
        await onSave(
          item.id,
          leftover
            ? { location: "freezer", purchasedAt: now.toISOString(), expiresAt: leftoverExpiry(leftoverRecipe, "freezer", now) }
            : { location: "freezer", expiresAt: opts.freezer.expiresAt }
        );
        onToast(t("inventory.form.toastFrozen", { name: item.name }));
      } else if (action === "thaw") {
        // In the fridge its days left start over with the fridge keep time; Undo
        // puts it back in the freezer as it was.
        const before = { location: item.location, purchasedAt: item.purchasedAt, expiresAt: item.expiresAt };
        await onSave(item.id, thawPatch(leftoverRecipe));
        onToast(t("inventory.thawed", { name: item.name, count: leftoverKeepDays(leftoverRecipe, "fridge") }), () => onSave(item.id, before));
      } else if (action === "remove") {
        await onDelete(item.id);
        onToast(t("inventory.form.toastRemoved", { name: item.name }));
      } else {
        await onConsume([item.id], action);
        onToast(t(action === "consumed" ? "inventory.form.toastUsedUp" : "inventory.form.toastTossed", { name: item.name }));
      }
      onClose();
    } catch (err) {
      setError(err.message || t("inventory.form.saveFailed"));
      setBusy(false);
    }
  }

  const quick = edit ? EDIT_QUICK : ADD_QUICK;
  const previewItem = { name: trimmed, category, imageUrl: photo || (leftover ? leftoverRecipe?.photoUrl : null) };

  const qtyBlock = (
    <div className="riso-itemform-block">
      <Step n={edit ? null : 2}>{leftover ? t("inventory.form.stepPortions") : edit ? t("inventory.form.stepLeft") : t("inventory.form.stepHowMuch")}</Step>
      <div className="riso-itemform-qty">
        <button type="button" className="riso-itemform-round" aria-label={t("inventory.form.less")} onClick={() => stepQty(-1)}>
          −
        </button>
        <input
          className="riso-itemform-qtyinput"
          type="text"
          inputMode="decimal"
          aria-label={t("inventory.quantity")}
          value={qtyDraft ?? qtyText}
          onChange={(e) => setQtyDraft(e.target.value)}
          onBlur={commitQty}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setQtyDraft(null);
            }
          }}
        />
        <button type="button" className="riso-itemform-round" aria-label={t("inventory.form.more")} onClick={() => stepQty(1)}>
          +
        </button>
        {leftover ? (
          <span className="riso-itemform-unit fixed">{unitLabel("portion", qtyNum ?? 2)}</span>
        ) : (
          <UnitSelect
            className="riso-itemform-unit"
            value={unit}
            onChange={(u) => setUnit(u)}
            emptyLabel={t("inventory.noMeasure")}
            aria-label={t("inventory.measure")}
          />
        )}
      </div>
      <div className="riso-itemform-quick" style={leftover ? { display: "none" } : undefined}>
        {quick.map(([label, v]) => (
          <button
            key={label}
            type="button"
            className="riso-itemform-chip small"
            aria-label={t("inventory.setTo", { value: label })}
            onClick={() => {
              qtyTouched.current = true;
              setQtyText(formatFractionQuantity(v));
              setQtyDraft(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
  const whereBlock = (extra) => (
    <div className="riso-itemform-block">
      <Step n={edit ? null : 3}>
        {edit ? t("inventory.form.stepKept") : t("inventory.form.stepWhere")}
      </Step>
      <div className={`riso-itemform-locs${edit ? " wide" : ""}`}>
        {cards.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`riso-itemform-loc${loc === s.id ? " on" : ""}`}
            aria-pressed={loc === s.id}
            onClick={() => chooseLocation(s.id)}
          >
            <span className="riso-itemform-loc-name">{s.label}</span>
            {leftover ? (
              <span className="riso-itemform-loc-range">{leftoverRange(s.id)}</span>
            ) : (
              opts[s.id] && <span className="riso-itemform-loc-range">{rangeText(opts[s.id])}</span>
            )}
          </button>
        ))}
      </div>
      {extra}
    </div>
  );
  const shelfSelect = !leftover && (
      <label className="riso-itemform-shelf">
        <span className="riso-itemform-shelf-name">{t("inventory.form.shelf")}</span>
        <select
          className="riso-itemform-shelf-select"
          aria-label={t("inventory.form.shelfAria", { name: trimmed || t("inventory.form.thisItem") })}
          value={shownShelf}
          onChange={(e) => chooseShelf(e.target.value)}
        >
          {shelfChoices.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
          {!shelfChoices.some((s) => s.id === shownShelf) && <option value={shownShelf}>…</option>}
        </select>
        <span className="re-help riso-itemform-shelf-hint">
          {ownShelf !== shownShelf
            ? t("inventory.form.shelfHintDeleted", { own: labelFor[ownShelf] || "", shelf: shelfName })
            : shelf !== null
            ? t("inventory.form.shelfHintChosen")
            : prepared
            ? t("inventory.form.shelfHintPrepared", { shelf: shelfName })
            : t("inventory.form.shelfHintFollows", { shelf: shelfName })}
        </span>
      </label>
  );
  const useByBlock = (
    <div className="riso-itemform-block">
      <Step n={edit ? null : 4}>{t("inventory.form.stepUseBy")}</Step>
      <div className="riso-itemform-useby">
        {USE_BY_CHIPS.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`riso-itemform-chip${days === c.days && expiresAt ? " on" : ""}`}
            aria-pressed={days === c.days && !!expiresAt}
            onClick={() => setUseBy(dateFromDays(c.days))}
          >
            {t(`inventory.form.useByChips.${c.id}`)}
          </button>
        ))}
        <button
          type="button"
          className={`riso-itemform-chip${!expiresAt ? " on" : ""}`}
          aria-pressed={!expiresAt}
          onClick={() => setUseBy("")}
        >
          {t("inventory.form.noDateChip")}
        </button>
        <label className="riso-itemform-chip dashed">
          {t("inventory.pickDate")}
          <input
            type="date"
            aria-label={t("inventory.useByDate")}
            value={expiresAt}
            onChange={(e) => setUseBy(e.target.value)}
          />
        </label>
      </div>
      <p className="riso-itemform-note">{tip ? `${note} ${tip}` : note}</p>
    </div>
  );

  // Edit is Matt's calmer pop-up (Dec 2026): the food on top (picture, name, how fresh, its date),
  // then one rule per kind of control: a choice is a field with ▾ (measure, shelf, use by), where it
  // is kept is one switch, Prepared meal is an on/off switch, the recipes are the one text link, the
  // ways of being done with it are buttons, then Cancel / Save changes, and Delete (a typo or a
  // duplicate) sits apart as a small red link. The picture opens its own screen (PhotoEditor).
  const fractions = !leftover && !!unit;
  const editBody = edit && (photoOpen ? (
    <PhotoEditor
      item={previewItem}
      photo={photo}
      onBack={() => setPhotoOpen(false)}
      onSave={async (next) => {
        await onSave(item.id, { imageUrl: next });
        setPhoto(next);
        setPhotoOpen(false);
        onToast(t("inventory.photoEditor.saved"));
      }}
    />
  ) : (
    <div className="riso-itemform riso-itemedit">
      <div className="riso-itemedit-head">
        <button type="button" className="riso-itemedit-photo" aria-label={t("inventory.form.photoButton")} onClick={() => setPhotoOpen(true)}>
          <ItemPhoto item={previewItem} />
          <span className="riso-itemedit-change" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            {t("inventory.photoEditor.change")}
          </span>
        </button>
        <div className="riso-itemedit-titles">
          <input className="riso-itemform-name" value={name} aria-label={t("inventory.itemName")} onChange={(e) => setName(e.target.value)} />
          <div className="riso-itemedit-pills">
            <FreshTag days={days} />
            <span className="riso-itemedit-date">{expiresAt ? t("inventory.form.useByOn", { date: dateText }) : t("inventory.form.tagNone")}</span>
            {leftover ? <MealTag item={{ isLeftover: true }} /> : prepared && <PreparedTag size="s" />}
          </div>
        </div>
      </div>

      <div className="riso-itemedit-field-block">
        <div className="riso-itemform-label">{leftover ? t("inventory.form.stepPortions") : t("inventory.form.stepLeft")}</div>
        <div className="riso-itemedit-row">
          <div className="riso-itemedit-stepper">
            <button type="button" aria-label={t("inventory.form.less")} onClick={() => stepQty(-1)}>
              −
            </button>
            <input
              type="text"
              inputMode="decimal"
              aria-label={t("inventory.quantity")}
              value={qtyDraft ?? qtyText}
              onChange={(e) => setQtyDraft(e.target.value)}
              onBlur={commitQty}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setQtyDraft(null);
                }
              }}
            />
            <button type="button" aria-label={t("inventory.form.more")} onClick={() => stepQty(1)}>
              +
            </button>
          </div>
          {leftover ? (
            <span className="riso-itemedit-unit-fixed">{unitLabel("portion", qtyNum ?? 2)}</span>
          ) : (
            <UnitSelect className="riso-itemedit-field" value={unit} onChange={(u) => setUnit(u)} emptyLabel={t("inventory.noMeasure")} aria-label={t("inventory.measure")} />
          )}
        </div>
        {fractions && (
          <div className="riso-itemform-quick">
            {quick.map(([label, v]) => (
              <button
                key={label}
                type="button"
                className="riso-itemform-chip small"
                aria-label={t("inventory.setTo", { value: label })}
                onClick={() => {
                  qtyTouched.current = true;
                  setQtyText(formatFractionQuantity(v));
                  setQtyDraft(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="riso-itemedit-field-block">
        <div className="riso-itemform-label">{t("inventory.form.stepKept")}</div>
        <div className="riso-itemedit-seg" role="group" aria-label={t("inventory.form.stepKept")}>
          {cards.map((s) => (
            <button key={s.id} type="button" className={loc === s.id ? "on" : ""} aria-pressed={loc === s.id} onClick={() => chooseLocation(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="riso-itemedit-row two">
        {!leftover && (
          <label className="riso-itemedit-field-block">
            <span className="riso-itemform-label">{t("inventory.form.shelf")}</span>
            <select
              className="riso-itemedit-field riso-itemform-shelf-select"
              aria-label={t("inventory.form.shelfAria", { name: trimmed || t("inventory.form.thisItem") })}
              value={shownShelf}
              onChange={(e) => chooseShelf(e.target.value)}
            >
              {shelfChoices.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
              {!shelfChoices.some((s) => s.id === shownShelf) && <option value={shownShelf}>…</option>}
            </select>
          </label>
        )}
        <div className="riso-itemedit-field-block">
          <span className="riso-itemform-label">{t("inventory.form.stepUseBy")}</span>
          <button type="button" className="riso-itemedit-field riso-itemedit-usebybtn" aria-expanded={useByOpen} onClick={() => setUseByOpen((open) => !open)}>
            {expiresAt ? formatDate(new Date(`${expiresAt}T12:00:00`), { weekday: "short", month: "short", day: "numeric" }) : t("inventory.form.noDateChip")}
          </button>
        </div>
      </div>
      {useByOpen && (
        <div className="riso-itemedit-useby">
          <div className="riso-itemform-useby">
            {USE_BY_CHIPS.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`riso-itemform-chip${days === c.days && expiresAt ? " on" : ""}`}
                aria-pressed={days === c.days && !!expiresAt}
                onClick={() => {
                  setUseBy(dateFromDays(c.days));
                  setUseByOpen(false);
                }}
              >
                {t(`inventory.form.useByChips.${c.id}`)}
              </button>
            ))}
            <button
              type="button"
              className={`riso-itemform-chip${!expiresAt ? " on" : ""}`}
              aria-pressed={!expiresAt}
              onClick={() => {
                setUseBy("");
                setUseByOpen(false);
              }}
            >
              {t("inventory.form.noDateChip")}
            </button>
            <label className="riso-itemform-chip dashed">
              {t("inventory.pickDate")}
              <input type="date" aria-label={t("inventory.useByDate")} value={expiresAt} onChange={(e) => setUseBy(e.target.value)} />
            </label>
          </div>
          <p className="riso-itemform-note">{tip ? `${note} ${tip}` : note}</p>
        </div>
      )}

      {!leftover && (
        <div className="riso-itemedit-toggle">
          <span>{t("preparedMeal.switch")}</span>
          <Switch tone="ink" on={prepared} onToggle={togglePrepared} label={t("preparedMeal.switch")} />
        </div>
      )}

      <div className="riso-itemedit-info">
        {!isMeal ? (
          <>
            {t("home.recipesUse", { count: recipeCount, name: item.name })}{" "}
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                onClose();
                onFindRecipes(item.name);
              }}
            >
              {t("home.seeThem")}
            </button>
          </>
        ) : (
          <>
            {t("preparedMeal.popupLine")}{" "}
            {isMealItem(item) && (
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  onClose();
                  onPlanMeal(item);
                }}
              >
                {t("preparedMeal.planIt")}
              </button>
            )}
          </>
        )}
      </div>
      {alsoCounts.length > 0 && !isMeal && (
        <div className="riso-itemform-also">
          <span className="riso-itemform-also-label">{t("links.alsoCounts")}</span>
          {alsoCounts.map((link) => (
            <span key={link.id} className="riso-linkchip">
              {link.recipeLabel}
              <button
                type="button"
                className="riso-linkchip-x"
                aria-label={t("links.removeAria", { item: link.itemLabel, recipe: link.recipeLabel })}
                onClick={() => links.remove([link])}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="riso-itemedit-done">
        <div className="riso-itemform-label">{t("inventory.form.doneWithIt")}</div>
        <div className="riso-itemedit-actions">
          <button type="button" className="riso-itemedit-btn" onClick={() => finish("consumed")} disabled={busy}>
            {t("inventory.usedUp")}
          </button>
          {canFreeze && (
            <button type="button" className="riso-itemedit-btn" onClick={() => finish("freeze")} disabled={busy}>
              {t("inventory.freeze")}
            </button>
          )}
          {canThaw && (
            <button type="button" className="riso-itemedit-btn" onClick={() => finish("thaw")} disabled={busy}>
              {t("inventory.thaw")}
            </button>
          )}
          <button type="button" className="riso-itemedit-btn" onClick={() => finish("wasted")} disabled={busy}>
            {t("inventory.tossed")}
          </button>
        </div>
      </div>

      {error && (
        <div className="riso-itemform-error" role="alert">
          {error} <ReportProblemLink errorName={ERROR_LABELS.itemForm} />
        </div>
      )}

      <div className="riso-itemedit-actions riso-itemedit-footer">
        <button type="button" className="riso-itemedit-btn" onClick={onClose}>
          {t("common.cancel")}
        </button>
        <button type="button" className="riso-itemedit-btn primary" onClick={save} disabled={busy || !trimmed}>
          {t("inventory.form.saveChanges")}
        </button>
      </div>
      <button type="button" className="riso-itemedit-delete" onClick={() => finish("remove")} disabled={busy}>
        {t("inventory.form.remove")}
      </button>
    </div>
  ));

  const body = edit ? editBody : (
    <div className="riso-itemform">
      <div className="riso-itemform-header">
        {edit ? (
          <>
            <input
              className="riso-itemform-name"
              value={name}
              aria-label={t("inventory.itemName")}
              onChange={(e) => setName(e.target.value)}
            />
            <span className="riso-itemform-category">
              {categoryLabel(category)}
              {prepared && !leftover ? ` · ${t("locations.prepared")}` : ""}
            </span>
          </>
        ) : (
          <>
            <h2 className="riso-itemform-title">
              {t("inventory.form.addTitleLead")} <span className="accent">{t("inventory.form.addTitleAccent")}</span>
            </h2>
            <span className="riso-itemform-hint">{t("inventory.form.addHint")}</span>
          </>
        )}
      </div>

      <div className="riso-itemform-cols">
        <div className="riso-itemform-main">
          {edit && !leftover && (
            <div className="riso-itemform-block">
              <PreparedMealSwitch on={prepared} onToggle={togglePrepared} />
            </div>
          )}
          {!edit && (
            <div className="riso-itemform-block">
              <Step n={1}>{t("inventory.form.stepName")}</Step>
              <input
                ref={nameRef}
                autoFocus
                className="riso-itemform-nameinput"
                type="text"
                value={name}
                placeholder={t("inventory.namePlaceholder")}
                aria-label={t("inventory.itemName")}
                onChange={(e) => changeName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submitAdd(true);
                  }
                }}
              />
              <div className="riso-itemform-leftover">
                <button
                  type="button"
                  className={`riso-itemform-chip small${leftover ? " on" : ""}`}
                  aria-pressed={leftover}
                  onClick={toggleLeftover}
                >
                  {t("inventory.form.leftovers")}
                </button>
                {leftover && plannable.length > 0 && (
                  <select className="riso-itemform-recipe" aria-label={t("inventory.form.fromRecipe")} value={recipeId} onChange={(e) => chooseRecipe(e.target.value)}>
                    <option value="">{t("inventory.form.noRecipe")}</option>
                    {plannable.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {!leftover && <PreparedMealSwitch on={prepared} onToggle={togglePrepared} hint={preparedSuggested && prepared ? t("preparedMeal.looksLike") : null} />}
              {!leftover && !trimmed && recent.length > 0 && (
                <div className="riso-itemform-recent" role="group" aria-label={t("inventory.form.recentAria")}>
                  <span className="riso-itemform-recent-label">{t("inventory.form.recent")}</span>
                  {recent.map((r) => (
                    <button key={r.name} type="button" className="riso-itemform-chip small" onClick={() => useRecent(r, true)}>
                      {r.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {qtyBlock}

          {whereBlock(shelfSelect)}

          {useByBlock}

          {edit && (
            <div className="riso-itemform-block">
              <div className="riso-itemform-label">{t("inventory.form.doneWithIt")}</div>
              <div className="riso-itemform-done">
                <button type="button" className="riso-itemform-chip big used" onClick={() => finish("consumed")} disabled={busy}>
                  {t("inventory.usedUp")}
                </button>
                <button type="button" className="riso-itemform-chip big tossed" onClick={() => finish("wasted")} disabled={busy}>
                  {t("inventory.tossed")}
                </button>
                {canFreeze && (
                  <button type="button" className="riso-itemform-chip big freeze" onClick={() => finish("freeze")} disabled={busy}>
                    {t("inventory.freeze")}
                  </button>
                )}
                {canThaw && (
                  <button type="button" className="riso-itemform-chip big freeze" onClick={() => finish("thaw")} disabled={busy}>
                    {t("inventory.thaw")}
                  </button>
                )}
              </div>
              {isPhone && (
                <button type="button" className="riso-itemform-remove" onClick={() => finish("remove")} disabled={busy}>
                  {t("inventory.form.remove")}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="riso-itemform-side">
          <div>
            <div className="riso-itemform-label">{t("inventory.form.previewLabel", { location: (leftover ? labelFor[leftoversOn] : shelfName) || "" })}</div>
            <div className="inv-card active riso-itemform-card" aria-hidden="true">
              {line?.height && (
                <span className="inv-card-line">
                  <span className={`inv-card-line-fill ${line.color}`} style={{ height: line.height }} />
                </span>
              )}
              <div className="inv-card-body">
                <span className="riso-itemform-card-photo">
                  {trimmed || photo ? <ItemPhoto item={previewItem} /> : <span className="inv-card-photo placeholder stripes">{t("inventory.form.photo")}</span>}
                  {prepared && !leftover && <PreparedTag size="s" sticker className="riso-itemform-card-prepared" />}
                </span>
                <div className="inv-card-main">
                  <span className={`inv-card-name${trimmed ? "" : " empty"}`}>{trimmed || t("inventory.form.itemNamePlaceholder")}</span>
                  {leftover && <MealTag item={{ isLeftover: true }} />}
                </div>
                <span className="inv-card-qty">
                  <span className="inv-card-qty-num">{qtyText}</span>
                  {unitText && <span className="inv-card-qty-unit"> {unitText}</span>}
                </span>
              </div>
            </div>
          </div>

          <div className="riso-itemform-tagrow">
            <span className={`riso-itemform-tag ${tag.tone}`}>{tagText}</span>
            <span className="riso-itemform-sorted">{days == null ? t("inventory.form.lastOnShelf") : t("inventory.form.sortedBy")}</span>
          </div>

          <PhotoPanel item={{ name: trimmed }} photo={photo} onChange={setPhoto} optional={!edit} />

          {edit && !isMeal && (
            <div className="riso-itemform-recipes">
              {t("home.recipesUse", { count: recipeCount, name: item.name })}{" "}
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  onClose();
                  onFindRecipes(item.name);
                }}
              >
                {t("home.seeThem")}
              </button>
            </div>
          )}
          {alsoCounts.length > 0 && !isMeal && (
            <div className="riso-itemform-also">
              <span className="riso-itemform-also-label">{t("links.alsoCounts")}</span>
              {alsoCounts.map((link) => (
                <span key={link.id} className="riso-linkchip">
                  {link.recipeLabel}
                  <button
                    type="button"
                    className="riso-linkchip-x"
                    aria-label={t("links.removeAria", { item: link.itemLabel, recipe: link.recipeLabel })}
                    onClick={() => links.remove([link])}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          {edit && isMeal && (
            <div className="riso-itemform-recipes">
              {t("preparedMeal.popupLine")}{" "}
              {isMealItem(item) && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    onClose();
                    onPlanMeal(item);
                  }}
                >
                  {t("preparedMeal.planIt")}
                </button>
              )}
            </div>
          )}

          {!edit && added.length > 0 && (
            <div className="riso-itemform-tray">
              <div className="riso-itemform-label">
                {t("inventory.form.addedThisTime")} · {added.length}
              </div>
              {added.map((row, i) => {
                const q = parseQuantityInput(row.qtyText);
                return (
                  <div key={row.id || i} className="riso-itemform-tray-row">
                    <span className="riso-itemform-tray-check" aria-hidden="true">✓</span>
                    <span className="riso-itemform-tray-name">{row.name}</span>
                    <span className="riso-itemform-tray-meta">
                      {row.qtyText}
                      {row.unit ? ` ${unitLabel(row.unit, q)}` : ""} · {labelFor[row.loc] || ""}
                    </span>
                    <button type="button" className="link-btn subtle" onClick={() => undo(row)}>
                      {t("inventory.form.undo")}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="riso-itemform-error" role="alert">
          {error} <ReportProblemLink errorName={ERROR_LABELS.itemForm} />
        </div>
      )}

      <div className="riso-itemform-footer">
        {edit ? (
          !isPhone && (
            <button type="button" className="riso-itemform-remove" onClick={() => finish("remove")} disabled={busy}>
              {t("inventory.form.remove")}
            </button>
          )
        ) : (
          <button type="button" className="riso-itemform-btn quiet" onClick={onClose}>
            {added.length > 0 ? t("inventory.done") : t("common.cancel")}
          </button>
        )}
        <span className="riso-itemform-spacer" />
        {edit ? (
          <>
            <button type="button" className="riso-itemform-btn quiet" onClick={onClose}>
              {t("common.cancel")}
            </button>
            <button type="button" className="riso-itemform-btn primary" onClick={save} disabled={busy || !trimmed}>
              {t("inventory.form.saveChanges")}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="riso-itemform-btn" onClick={() => submitAdd(true)} disabled={busy || !trimmed}>
              {t("inventory.form.addAndNext")}
            </button>
            <button type="button" className="riso-itemform-btn primary inventory" onClick={() => submitAdd(false)} disabled={busy || !trimmed}>
              {t("inventory.form.addToInventory")}
            </button>
          </>
        )}
      </div>
    </div>
  );

  const label = edit ? t("inventory.editName", { name: item.name }) : t("inventory.addItemTitle");
  return (
    <Popup label={label} onClose={onClose} isPhone={isPhone}>
      {body}
    </Popup>
  );
}
