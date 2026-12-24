import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { ConfirmDialog } from "./ConfirmDialog.jsx";
import { FilePicker } from "./FilePicker.jsx";
import { ImportHead, ImportIcon, usePastedPictures } from "./RecipeImportMenu.jsx";
import { Popup } from "./RisoControls.jsx";
import { UnitSelect } from "./UnitSelect.jsx";
import { useFileDrop } from "../hooks/useFileDrop.js";
import { RECIPE_SLOTS } from "../lib/mealSlots.js";
import { shrink } from "../lib/photoUpload.js";
import { MAX_RECIPE_PHOTOS, RECIPE_PHOTO_EDGE, RECIPE_PHOTO_TYPES, badAmount, draftFromReading, draftProblems, emptyRow, parseMinutes, parseServings, payloadFromDraft, rowAmount } from "../lib/photoRecipe.js";
import { makeLocalId } from "../lib/recipeForm.js";
import { stepHeadingText, stepIsHeading } from "../lib/steps.js";
import { t } from "../i18n/index.js";

const MOST_DOTS = 12; // the used-up readings are drawn one by one up to here

// A recipe from photos: Your photos, reading, Check your recipe, then Save to Imported. The
// server reads (POST /api/recipes/from-photos) and saves nothing; nothing exists until the person
// presses Save, and the photos are never kept. Drawn in the shared Popup: the whole screen on a
// phone, and on a computer the photos beside the recipe while it is checked.
//
//   files, camera   the first pictures picked, and whether "Add a page" should open the camera again
//   onSaved         (recipe) after it was saved
//   onPasteLink, onTypeIt   the two other ways out when it can't be read
//   onClose
export function RecipePhotoImport({ isPhone, files, camera, onSaved, onPasteLink, onTypeIt, onClose }) {
  const [step, setStep] = useState("photos"); // photos | reading | check | none | limit
  const [photos, setPhotos] = useState([]); // { id, blob, url }
  const [error, setError] = useState(null);
  const [limit, setLimit] = useState(null); // { count } or { paused: message }
  const [draft, setDraft] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const urls = useRef([]);
  const started = useRef(false);
  const reading = useRef(null);
  const titleRef = useRef(null);

  async function addFiles(picked) {
    setError(null);
    const good = picked.filter((f) => f.type.startsWith("image/") || f.type === "");
    const ready = [];
    let refused = good.length < picked.length;
    for (const file of good) {
      const blob = await shrink(file, RECIPE_PHOTO_EDGE);
      if (!RECIPE_PHOTO_TYPES.includes(blob.type)) {
        refused = true;
        continue;
      }
      const url = URL.createObjectURL(blob);
      urls.current.push(url);
      ready.push({ id: makeLocalId(), blob, url });
    }
    setPhotos((now) => [...now, ...ready].slice(0, MAX_RECIPE_PHOTOS));
    if (refused) setError(t("recipes.imp.wrongType"));
    else if (photos.length + ready.length > MAX_RECIPE_PHOTOS) setError(t("recipes.imp.tooMany", { max: MAX_RECIPE_PHOTOS }));
  }

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      addFiles(files);
    }
    return () => {
      reading.current?.abort();
      urls.current.forEach((url) => URL.revokeObjectURL(url));
      urls.current = [];
    };
  }, []);
  // Each step starts at its title, for the eye and for a screen reader.
  useEffect(() => titleRef.current?.focus(), [step]);
  usePastedPictures(step === "photos", addFiles);

  async function read() {
    const run = new AbortController();
    reading.current = run;
    setError(null);
    setStep("reading");
    try {
      const recipe = await api.readRecipePhotos(photos.map((p) => p.blob), { signal: run.signal });
      const next = draftFromReading(recipe);
      const [guess] = await api.suggestRecipeTypes([{ title: next.title, ingredients: next.rows.map((r) => ({ name: r.name })) }]).catch(() => []);
      if (run.signal.aborted) return;
      setDraft({ ...next, slots: guess?.slots || [] });
      setStep("check");
    } catch (err) {
      if (run.signal.aborted) return;
      if (err.code === "recipePhotos.unreadable") setStep("none");
      else if (err.code === "aiLimit" || err.code === "aiPaused") {
        setLimit(err.code === "aiLimit" ? { count: err.limit } : { paused: err.message });
        setStep("limit");
      } else {
        setError(err.status ? err.message : t("recipes.imp.offline"));
        setStep("photos");
      }
    }
  }

  function askToClose() {
    if (step === "reading") {
      reading.current?.abort();
      setStep("photos");
    } else if (step === "check" || (step === "photos" && photos.length > 0)) setLeaving(true);
    else onClose();
  }
  const headX = isPhone ? askToClose : undefined;

  function tryAgain() {
    setPhotos([]);
    setStep("photos");
  }

  return (
    <>
      <Popup label={t(`recipes.imp.${step}.title`)} onClose={askToClose} isPhone={isPhone} full narrow={step !== "check"} wide={step === "check"}>
        {step === "photos" && (
          <PhotosStep photos={photos} camera={isPhone && camera} isPhone={isPhone} error={error} titleRef={titleRef} onX={headX} onAdd={addFiles} onRemove={(id) => setPhotos((now) => now.filter((p) => p.id !== id))} onRead={read} />
        )}
        {step === "reading" && (
          <div className="rimp-step">
            <ImportHead title={t("recipes.imp.reading.title")} note={t("recipes.imp.reading.note")} onClose={headX} titleRef={titleRef} />
            <div className="rimp-stack" aria-hidden="true">
              {photos.slice(0, 2).map((p) => (
                <img key={p.id} src={p.url} alt="" />
              ))}
            </div>
            <div className="rimp-bar" role="progressbar" aria-label={t("recipes.imp.reading.title")}>
              <span />
            </div>
            <p className="rimp-note centre">{t("recipes.imp.reading.promise")}</p>
          </div>
        )}
        {step === "check" && <CheckStep photos={photos} draft={draft} setDraft={setDraft} isPhone={isPhone} titleRef={titleRef} onX={headX} onCancel={askToClose} onSaved={onSaved} />}
        {step === "none" && (
          <div className="rimp-step">
            <ImportHead title={t("recipes.imp.none.title")} note={t("recipes.imp.none.note")} onClose={headX} titleRef={titleRef} />
            {photos[0] && (
              <div className="rimp-blurry" aria-hidden="true">
                <img src={photos[0].url} alt="" />
              </div>
            )}
            <ol className="rimp-tips">
              {["flat", "whole", "still"].map((tip) => (
                <li key={tip}>{t(`recipes.imp.none.${tip}`)}</li>
              ))}
            </ol>
            <div className="rimp-actions">
              <button type="button" className="riso-btn primary rimp-main" onClick={tryAgain}>
                {t("recipes.imp.none.again")}
              </button>
              <button type="button" className="riso-btn rimp-main" onClick={onTypeIt}>
                {t("recipes.imp.typeIt")}
              </button>
            </div>
          </div>
        )}
        {step === "limit" && (
          <div className="rimp-step">
            <ImportHead title={t(limit.paused ? "recipes.imp.limit.pausedTitle" : "recipes.imp.limit.title")} note={limit.paused || t("recipes.imp.limit.note", { count: limit.count })} onClose={headX} titleRef={titleRef} />
            {limit.count > 0 && limit.count <= MOST_DOTS && (
              <div className="rimp-dots" aria-hidden="true">
                {Array.from({ length: limit.count }, (_, i) => (
                  <span key={i}>
                    <ImportIcon name="check" stroke={3} />
                  </span>
                ))}
              </div>
            )}
            <div className="rimp-actions">
              <p className="rimp-body">{t("recipes.imp.limit.other")}</p>
              <button type="button" className="riso-btn rimp-main" onClick={onPasteLink}>
                <ImportIcon name="link" size={18} />
                {t("recipes.imp.link")}
              </button>
              <button type="button" className="riso-btn rimp-main" onClick={onTypeIt}>
                <ImportIcon name="pen" size={18} />
                {t("recipes.imp.typeIt")}
              </button>
            </div>
          </div>
        )}
      </Popup>
      {leaving && <ConfirmDialog message={t("recipes.imp.leave.message")} stayLabel={t("recipes.imp.leave.stay")} leaveLabel={t("recipes.imp.leave.leave")} onStay={() => setLeaving(false)} onLeave={onClose} />}
    </>
  );
}

function PhotosStep({ photos, camera, isPhone, error, titleRef, onX, onAdd, onRemove, onRead }) {
  const { dragging, dropProps } = useFileDrop(onAdd);
  return (
    <div className="rimp-step" {...dropProps}>
      <ImportHead title={t("recipes.imp.photos.title")} note={t("recipes.imp.photos.note")} onClose={onX} titleRef={titleRef} />
      <ul className="rimp-pages">
        {photos.map((p, i) => (
          <li key={p.id} className="rimp-page">
            <img src={p.url} alt={t("recipes.imp.page.photo", { n: i + 1 })} />
            <button type="button" className="rimp-page-x" aria-label={t("recipes.imp.page.remove", { n: i + 1 })} onClick={() => onRemove(p.id)}>
              <span>
                <ImportIcon name="x" size={14} stroke={3} />
              </span>
            </button>
          </li>
        ))}
        {photos.length < MAX_RECIPE_PHOTOS && (
          <li>
            <FilePicker className={`rimp-add${dragging ? " dragging" : ""}`} accept={RECIPE_PHOTO_TYPES.join(",")} read="file" multiple capture={camera ? "environment" : undefined} onFile={onAdd} ariaLabel={t("recipes.imp.photos.add")}>
              <ImportIcon name="plus" size={24} stroke={2.6} />
              {photos.length === 0 ? t("recipes.imp.photos.first") : t("recipes.imp.photos.add")}
            </FilePicker>
          </li>
        )}
      </ul>
      <div className="rimp-actions">
        {error && (
          <p className="rimp-error" role="alert">
            {error}
          </p>
        )}
        <div className="rimp-privacy">
          <ImportIcon name="lock" size={18} />
          <p>{t("recipes.imp.photos.privacy")}</p>
        </div>
        <button type="button" className="riso-btn primary rimp-main" disabled={photos.length === 0} onClick={onRead}>
          {t("recipes.imp.photos.read")}
        </button>
      </div>
    </div>
  );
}

// The photos next to what was read: one page at a time, a tap or a click zooms in on that spot.
function PhotoViewer({ photos, children }) {
  const [page, setPage] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const boxRef = useRef(null);
  function toggle(e) {
    const box = boxRef.current;
    const rect = box.querySelector("img").getBoundingClientRect();
    // From the keyboard there is no spot: the middle.
    const at = e.detail === 0 ? { x: 0.5, y: 0.5 } : { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    const next = !zoomed;
    setZoomed(next);
    requestAnimationFrame(() => {
      box.scrollLeft = next ? at.x * box.scrollWidth - box.clientWidth / 2 : 0;
      box.scrollTop = next ? at.y * box.scrollHeight - box.clientHeight / 2 : 0;
    });
  }
  return (
    <>
      <div className="rimp-viewer-head">
        <h3 className="rimp-heading">{t("recipes.imp.photos.title")}</h3>
        {photos.length > 1 && (
          <div className="rimp-viewer-tabs">
            {photos.map((p, i) => (
              <button
                key={p.id}
                type="button"
                className={`re-slot${i === page ? " on" : ""}`}
                aria-pressed={i === page}
                onClick={() => {
                  setPage(i);
                  setZoomed(false);
                }}
              >
                {t("recipes.imp.page.tab", { n: i + 1 })}
              </button>
            ))}
          </div>
        )}
        {children}
      </div>
      <div className="rimp-viewer-box" ref={boxRef}>
        <button type="button" className={`rimp-viewer-photo${zoomed ? " zoomed" : ""}`} aria-label={t(zoomed ? "recipes.imp.page.zoomOut" : "recipes.imp.page.zoomIn")} onClick={toggle}>
          <img src={photos[page].url} alt={t("recipes.imp.page.photo", { n: page + 1 })} />
        </button>
      </div>
    </>
  );
}

function Field({ id, label, value, onChange, dashed, invalid, ...rest }) {
  return (
    <label className="rimp-field">
      <span>{label}</span>
      <input id={`rimp-${id}`} type="text" value={value} onChange={(e) => onChange(e.target.value)} className={dashed && !value ? "dashed" : ""} aria-invalid={invalid || undefined} {...rest} />
    </label>
  );
}

function CheckStep({ photos, draft, setDraft, isPhone, titleRef, onX, onCancel, onSaved }) {
  const [editing, setEditing] = useState(null); // the ingredient or step being typed in
  const [viewing, setViewing] = useState(false); // the photos, over the recipe, on a phone
  const [showProblems, setShowProblems] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const patch = (change) => setDraft((d) => ({ ...d, ...change }));
  const patchRow = (id, change) => setDraft((d) => ({ ...d, rows: d.rows.map((r) => (r._id === id ? { ...r, ...change } : r)) }));
  const patchStep = (id, text) => setDraft((d) => ({ ...d, steps: d.steps.map((s) => (s._id === id ? { ...s, text } : s)) }));

  // Leaving a row: one left with no name, or a step left blank, goes away.
  function done(id) {
    setEditing((now) => (now === id ? null : now));
    setDraft((d) => ({ ...d, rows: d.rows.filter((r) => r._id !== id || r.name.trim()), steps: d.steps.filter((s) => s._id !== id || s.text.trim()) }));
  }
  function remove(id) {
    setEditing(null);
    setDraft((d) => ({ ...d, rows: d.rows.filter((r) => r._id !== id), steps: d.steps.filter((s) => s._id !== id) }));
  }
  function open(id) {
    if (editing && editing !== id) done(editing);
    setEditing(id);
  }
  function addRow() {
    const row = emptyRow(draft.rows.at(-1)?.group ?? null);
    if (editing) done(editing);
    setDraft((d) => ({ ...d, rows: [...d.rows, row] }));
    setEditing(row._id);
  }
  function addStep() {
    const next = { _id: makeLocalId(), text: "" };
    if (editing) done(editing);
    setDraft((d) => ({ ...d, steps: [...d.steps, next] }));
    setEditing(next._id);
  }

  const problems = showProblems ? draftProblems(draft) : [];
  const wrong = (name) => problems.includes(name);
  const unsure = draft.rows.filter((r) => r.unsure).length;
  const stillMissing = draft.missing.filter((name) => !draft[name].trim());

  async function save() {
    if (saving) return;
    const found = draftProblems(draft);
    if (found.length > 0) {
      setShowProblems(true);
      const [kind, id] = found[0].split(/:(.*)/);
      if (id) setEditing(id);
      requestAnimationFrame(() => {
        const target = document.getElementById(id ? `rimp-row-${id}` : `rimp-${kind}`);
        target?.scrollIntoView({ block: "center" });
        if (target?.matches("input")) target.focus();
      });
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onSaved(await api.createRecipe(payloadFromDraft(draft)));
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  let number = 0; // of the step, headings not counted
  return (
    <div className={`rimp-check${isPhone ? "" : " two"}`}>
      {!isPhone && (
        <aside className="rimp-viewer">
          <PhotoViewer photos={photos} />
          <p className="rimp-note centre">{t("recipes.imp.check.zoomNote")}</p>
        </aside>
      )}
      <div className="rimp-check-main">
        <div className="rimp-check-scroll">
          <ImportHead title={t("recipes.imp.check.title")} note={`${t(isPhone ? "recipes.imp.check.tap" : "recipes.imp.check.click")}${unsure > 0 ? ` ${t("recipes.imp.check.look", { count: unsure })}` : ""}`} onClose={onX} titleRef={titleRef} />
          {isPhone && (
            <button type="button" className="rimp-compare" onClick={() => setViewing(true)}>
              {photos.slice(0, 2).map((p) => (
                <img key={p.id} src={p.url} alt="" />
              ))}
              <span>{t("recipes.imp.check.compare")}</span>
              <ImportIcon name="eye" />
            </button>
          )}

          <Field id="title" label={t("recipes.imp.check.name")} value={draft.title} onChange={(title) => patch({ title })} dashed placeholder={t("recipes.imp.check.add")} invalid={wrong("title")} maxLength={200} />
          {wrong("title") && <p className="rimp-error">{t("recipes.imp.check.needName")}</p>}

          <div className="rimp-group" role="group" aria-label={t("recipes.imp.check.when")}>
            <span className="rimp-label">{t("recipes.imp.check.when")}</span>
            <div className="rimp-chips">
              {RECIPE_SLOTS.map((slot) => {
                const on = draft.slots.includes(slot.id);
                return (
                  <button
                    key={slot.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    className={`re-slot${on ? " on" : ""}`}
                    onClick={() => patch({ slots: RECIPE_SLOTS.map((s) => s.id).filter((id) => (id === slot.id ? !on : draft.slots.includes(id))) })}
                  >
                    {on ? "✓ " : ""}
                    {slot.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rimp-group">
            <div className="rimp-numbers">
              <Field id="servings" label={t("recipes.imp.check.servings")} value={draft.servings} onChange={(servings) => patch({ servings })} dashed inputMode="numeric" placeholder={t("recipes.imp.check.add")} invalid={Number.isNaN(parseServings(draft.servings))} />
              <Field id="prep" label={t("recipes.imp.check.prep")} value={draft.prep} onChange={(prep) => patch({ prep })} dashed placeholder={t("recipes.imp.check.add")} invalid={wrong("prep")} />
              <Field id="cook" label={t("recipes.imp.check.cook")} value={draft.cook} onChange={(cook) => patch({ cook })} dashed placeholder={t("recipes.imp.check.add")} invalid={wrong("cook")} />
            </div>
            {stillMissing.length > 0 && <p className="rimp-small">{stillMissing.map((name) => t(`recipes.imp.check.missing.${name}`)).join(" ")}</p>}
            {(wrong("servings") || [draft.prep, draft.cook].some((v) => showProblems && Number.isNaN(parseMinutes(v)))) && <p className="rimp-error">{t("recipes.imp.check.badNumber")}</p>}
          </div>

          <div className="rimp-lists">
            <section id="rimp-ingredients">
              <h3 className="rimp-heading">{t("recipes.imp.check.ingredients", { count: draft.rows.length })}</h3>
              {wrong("ingredients") && <p className="rimp-error">{t("recipes.imp.check.needIngredient")}</p>}
              <div className="rimp-rows">
                {draft.rows.map((row, i) => {
                  const heading = row.group && row.group !== draft.rows[i - 1]?.group ? <div className="rimp-rowgroup">{row.group}</div> : null;
                  const boxed = row.unsure || editing === row._id;
                  return (
                    <div key={row._id} id={`rimp-row-${row._id}`}>
                      {heading}
                      {boxed ? (
                        <IngredientBox row={row} editing={editing === row._id} onChange={(change) => patchRow(row._id, change)} onRight={() => (patchRow(row._id, { unsure: false }), done(row._id))} onRemove={() => remove(row._id)} />
                      ) : (
                        <button type="button" className="rimp-row" onClick={() => open(row._id)}>
                          <b>{rowAmount(row)}</b>
                          <span>
                            {row.name}
                            {row.notes && <small>{row.notes}</small>}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <button type="button" className="rimp-more" onClick={addRow}>
                {t("recipes.imp.check.addIngredient")}
              </button>
            </section>
            <section>
              <h3 className="rimp-heading">{t("recipes.imp.check.steps", { count: draft.steps.filter((s) => !stepIsHeading(s.text)).length })}</h3>
              <div className="rimp-rows">
                {draft.steps.map((s) => {
                  const head = stepIsHeading(s.text);
                  if (!head) number += 1;
                  if (editing === s._id) {
                    return (
                      <div key={s._id} className="rimp-box">
                        <textarea autoFocus rows={4} aria-label={t("recipes.imp.check.step", { n: number })} value={s.text} onChange={(e) => patchStep(s._id, e.target.value)} />
                        <BoxButtons label={t("common.done")} onDone={() => done(s._id)} onRemove={() => remove(s._id)} />
                      </div>
                    );
                  }
                  return (
                    <button key={s._id} type="button" className={`rimp-row step${head ? " head" : ""}`} onClick={() => open(s._id)}>
                      {!head && <b>{number}</b>}
                      <span>{head ? stepHeadingText(s.text) : s.text}</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="rimp-more" onClick={addStep}>
                {t("recipes.imp.check.addStep")}
              </button>
            </section>
          </div>
        </div>
        <div className="rimp-foot">
          {error && (
            <p className="rimp-error" role="alert">
              {error}
            </p>
          )}
          {!isPhone && (
            <button type="button" className="riso-btn rimp-main" onClick={onCancel} disabled={saving}>
              {t("common.cancel")}
            </button>
          )}
          <button type="button" className="riso-btn primary rimp-main" onClick={save} disabled={saving}>
            {t(saving ? "recipes.imp.check.saving" : "recipes.imp.check.save")}
          </button>
        </div>
      </div>
      {viewing && (
        <div className="rimp-viewer over" role="dialog" aria-modal="true" aria-label={t("recipes.imp.check.compare")}>
          <PhotoViewer photos={photos}>
            <button type="button" className="rimp-x" aria-label={t("common.close")} onClick={() => setViewing(false)}>
              <ImportIcon name="x" size={18} stroke={2.6} />
            </button>
          </PhotoViewer>
        </div>
      )}
    </div>
  );
}

function BoxButtons({ label, icon, onDone, onRemove }) {
  return (
    <div className="rimp-box-buttons">
      <button type="button" className="riso-btn" onClick={onDone}>
        {icon && <ImportIcon name={icon} size={18} />}
        {label}
      </button>
      <button type="button" className="rimp-remove" onClick={onRemove}>
        {t("common.remove")}
      </button>
    </div>
  );
}

// One ingredient's fields: open because it was tapped, or because it was hard to read.
function IngredientBox({ row, editing, onChange, onRight, onRemove }) {
  const nameRef = useRef(null);
  useEffect(() => {
    if (editing) nameRef.current?.focus();
  }, [editing]);
  const bad = badAmount(row);
  const enter = (e) => {
    if (e.key === "Enter" && !bad) {
      e.preventDefault();
      onRight();
    }
  };
  return (
    <div className="rimp-box" onKeyDown={enter}>
      {row.unsure && (
        <p className="rimp-unsure">
          <ImportIcon name="eye" size={18} />
          {t("recipes.imp.check.unsure")}
        </p>
      )}
      <div className="rimp-box-fields">
        <input type="text" className="qty" aria-label={t("recipes.imp.check.amount")} placeholder={t("recipes.imp.check.amountShort")} value={row.quantity} aria-invalid={bad || undefined} onChange={(e) => onChange({ quantity: e.target.value })} />
        <UnitSelect aria-label={t("recipes.imp.check.unit")} value={row.unit} onChange={(unit) => onChange({ unit })} />
        <input type="text" ref={nameRef} className="name" aria-label={t("recipes.imp.check.ingredient")} placeholder={t("recipes.imp.check.ingredient")} value={row.name} onChange={(e) => onChange({ name: e.target.value })} />
        <input type="text" className="name" aria-label={t("recipes.imp.check.note")} placeholder={t("recipes.imp.check.note")} value={row.notes} onChange={(e) => onChange({ notes: e.target.value })} />
      </div>
      {bad && <p className="rimp-error">{t("recipes.imp.check.badAmount")}</p>}
      <BoxButtons label={row.unsure ? t("recipes.imp.check.right") : t("common.done")} icon={row.unsure ? "check" : undefined} onDone={onRight} onRemove={onRemove} />
    </div>
  );
}
