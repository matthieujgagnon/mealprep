// "To sort" (Flyers step 3, Matt's pick Dec 13 2026, mockup "Cookbook | Fair
// Prices and To Sort"): the flyer lines the app can't read as one clear
// product, asked one at a time in the shared Popup. Each screen has the
// flyer photo, the store and price, the app's reading and one question:
// "Yes, right", "No, fix it" or "Skip for now". The answer is kept for every
// account (server lib/toSort.js, POST /api/admin/to-sort), so next week's
// same line sorts itself. Admin only.
import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import { dict, t, useLang } from "../i18n/index.js";
import { localizePrice } from "../i18n/format.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { DealPhoto } from "./FlyerDeals.jsx";
import { CountPill } from "./RisoPills.jsx";
import { Popup } from "./RisoControls.jsx";

const FORMS = ["fresh", "frozen", "canned", "prepared"];

// A kind's name: the Flyers card name when it has one, else its own here;
// an aisle (the broad kinds) by the aisle's name.
export function kindName(id) {
  const d = dict();
  return d.flyers?.groupName?.[id] || d.admin?.toSort?.kinds?.[id] || d.aisles?.[id] || id;
}

function sizeOf(label, lang) {
  return label?.size?.[lang] || label?.size?.en || "";
}

// The card on Admin's Database page: how many lines wait, and Start. `onCount` hears the count once it is known.
export function ToSortCard({ onForbidden, onCount }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    setError(false);
    api
      .adminToSort()
      .then(setData)
      .catch((err) => (err.status === 403 ? onForbidden() : setError(true)));
  }, [onForbidden]);
  useEffect(load, [load]);

  const count = data?.items.length ?? 0;
  useEffect(() => {
    if (data) onCount?.(data.items.length);
  }, [data, onCount]);
  return (
    <section className="riso-admin-card riso-tosort-card" aria-labelledby="admin-tosort-title">
      <div className="riso-admin-card-head">
        <h2 id="admin-tosort-title" className="riso-admin-card-title">
          {t("admin.toSort.title")}
        </h2>
        {data ? <CountPill count={count} /> : null}
      </div>
      <p className="riso-admin-card-text">{t("admin.toSort.intro")}</p>
      {error ? (
        <p className="riso-admin-status">
          {t("admin.toSort.error")}{" "}
          <button type="button" className="riso-btn small" onClick={load}>
            {t("app.tryAgain")}
          </button>
        </p>
      ) : !data ? (
        <p className="riso-admin-status">{t("admin.toSort.loading")}</p>
      ) : count === 0 ? (
        <p className="riso-admin-status">{t("admin.toSort.none")}</p>
      ) : (
        <div>
          <button type="button" className="riso-btn primary" onClick={() => setOpen(true)}>
            {t("admin.toSort.start", { count })}
          </button>
        </div>
      )}
      {open && data ? (
        <ToSortFlow
          data={data}
          onClose={() => {
            setOpen(false);
            load();
          }}
          onForbidden={onForbidden}
        />
      ) : null}
    </section>
  );
}

function ToSortFlow({ data, onClose, onForbidden }) {
  const isPhone = useIsPhone();
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(0);
  const [fixing, setFixing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const items = data.items;
  const item = items[at];

  async function answer(body) {
    setBusy(true);
    setError(null);
    try {
      await api.adminSortLine({ key: item.key, currentGroupId: item.groupId, ...body });
      setDone((n) => n + 1);
      setFixing(false);
      setAt((i) => i + 1);
    } catch (err) {
      if (err.status === 403) onForbidden();
      else setError(err.message || t("admin.toSort.saveError"));
    } finally {
      setBusy(false);
    }
  }

  const skip = () => {
    setFixing(false);
    setError(null);
    setAt((i) => i + 1);
  };

  return (
    <Popup label={t("admin.toSort.title")} onClose={onClose} isPhone={isPhone} narrow>
      <div className="riso-itemform riso-itemedit riso-tosort">
        {!item ? (
          <Finished done={done} skipped={items.length - done} onClose={onClose} />
        ) : (
          <>
            <div className="riso-tosort-top">
              <span className="riso-tosort-eyebrow">{t("admin.toSort.eyebrow")}</span>
              <span className="riso-tosort-count">{t("admin.toSort.progress", { n: at + 1, count: items.length })}</span>
            </div>
            <div className="riso-tosort-bar" aria-hidden="true">
              <i style={{ width: `${Math.round((at / items.length) * 100)}%` }} />
            </div>
            {fixing ? (
              <FixForm key={item.key} item={item} data={data} busy={busy} error={error} onCancel={() => setFixing(false)} onSave={answer} />
            ) : (
              <Question key={item.key} item={item} busy={busy} error={error} onYes={() => answer({ parts: item.parts.length >= 2 ? item.parts : undefined })} onFix={() => setFixing(true)} onSkip={skip} />
            )}
          </>
        )}
      </div>
    </Popup>
  );
}

function Question({ item, busy, error, onYes, onFix, onSkip }) {
  const lang = useLang();
  const parts = item.parts.length >= 2 ? item.parts : null;
  const size = sizeOf(item.label, lang);
  const form = item.label.form;
  return (
    <>
      <div className="riso-tosort-photo">
        <DealPhoto deal={item} fill />
        <span className="riso-tosort-store">
          {item.store}
          {item.price ? ` · ${localizePrice(item.price)}` : ""}
        </span>
      </div>
      <p className="riso-tosort-printed" title={item.item}>
        {t("admin.toSort.printed")} <span>{item.item}</span>
      </p>
      <h3 className="riso-tosort-ask">{parts ? t("admin.toSort.askParts", { count: parts.length }) : t("admin.toSort.ask")}</h3>
      {parts ? (
        <ul className="riso-tosort-answer list">
          {parts.map((p, i) => (
            <li key={i}>
              <span>{[p.brand, p[lang] || p.en].filter(Boolean).join(" ")}</span>
              {p.size ? <span className="riso-tosort-tag">{p.size}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="riso-tosort-answer">
          <strong>{item.label[lang] || item.label.en}</strong>
          <div className="riso-tosort-tags">
            {item.label.brand ? <span className="riso-tosort-tag">{item.label.brand}</span> : null}
            {form ? <span className="riso-tosort-tag">{t(`admin.toSort.form.${form}`)}</span> : null}
            {size ? <span className="riso-tosort-tag">{size}</span> : null}
            {item.groupId ? <span className="riso-tosort-tag quiet">{kindName(item.groupId)}</span> : null}
          </div>
        </div>
      )}
      <p className="riso-tosort-why">{t(`admin.toSort.why.${item.why}`)}</p>
      {error ? (
        <p className="riso-tosort-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="riso-tosort-buttons">
        <button type="button" className="riso-itemedit-btn primary" onClick={onYes} disabled={busy}>
          {parts ? t("admin.toSort.yesParts", { count: parts.length }) : t("admin.toSort.yes")}
        </button>
        <button type="button" className="riso-itemedit-btn" onClick={onFix} disabled={busy}>
          {t("admin.toSort.fix")}
        </button>
      </div>
      <button type="button" className="riso-tosort-skip" onClick={onSkip} disabled={busy}>
        {t("admin.toSort.skip")}
      </button>
    </>
  );
}

function FixForm({ item, data, busy, error, onCancel, onSave }) {
  const lang = useLang();
  const choice = item.why === "choice" || item.parts.length >= 2;
  const [name, setName] = useState(item.label[lang] || item.label.en || "");
  const [kind, setKind] = useState(item.groupId || "");
  const [form, setForm] = useState(item.label.form || "fresh");
  const [brand, setBrand] = useState(item.label.brand || "");
  const [size, setSize] = useState(sizeOf(item.label, lang));
  const [parts, setParts] = useState(() =>
    item.parts.length >= 2 ? item.parts.map((p) => ({ name: [p.brand, p[lang] || p.en].filter(Boolean).join(" "), size: p.size || "" })) : [],
  );
  const kinds = [...data.groups, ...data.aisles.filter((a) => !data.groups.includes(a))];

  function setPart(i, field, value) {
    setParts((list) => list.map((p, j) => (j === i ? { ...p, [field]: value } : p)));
  }

  function save() {
    const kept = parts.filter((p) => p.name.trim());
    const split = choice && kept.length >= 2;
    onSave({
      groupId: kind && kind !== item.groupId ? kind : undefined,
      label: split
        ? undefined
        : {
            // Only what changed: an unchanged name would make both
            // languages the one shown.
            [lang]: name.trim() && name.trim() !== (item.label[lang] || item.label.en) ? name.trim() : undefined,
            brand: brand.trim() && brand.trim() !== (item.label.brand || "") ? brand.trim() : undefined,
            size: size.trim() && size.trim() !== sizeOf(item.label, lang) ? size.trim() : undefined,
            form,
          },
      parts: split ? kept.map((p) => ({ [lang]: p.name.trim(), size: p.size.trim() || undefined })) : undefined,
    });
  }

  return (
    <>
      <div className="riso-tosort-fixhead">
        <DealPhoto deal={item} size={56} />
        <div>
          <h3 className="riso-tosort-ask">{t("admin.toSort.fixTitle")}</h3>
          <p className="riso-tosort-why">{t("admin.toSort.fixHint")}</p>
        </div>
      </div>
      {choice ? (
        <div className="riso-itemedit-field-block">
          <span className="riso-itemform-label">{t("admin.toSort.products")}</span>
          <div className="riso-tosort-parts">
            {parts.map((p, i) => (
              <div key={i} className="riso-tosort-part">
                <input
                  className="riso-itemedit-field"
                  aria-label={t("admin.toSort.productName", { n: i + 1 })}
                  value={p.name}
                  onChange={(e) => setPart(i, "name", e.target.value)}
                />
                <input
                  className="riso-itemedit-field riso-tosort-size"
                  aria-label={t("admin.toSort.productSize", { n: i + 1 })}
                  placeholder={t("admin.toSort.sizePlaceholder")}
                  value={p.size}
                  onChange={(e) => setPart(i, "size", e.target.value)}
                />
                <button
                  type="button"
                  className="riso-tosort-remove"
                  aria-label={t("admin.toSort.removeProduct", { n: i + 1 })}
                  onClick={() => setParts((list) => list.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <button type="button" className="link-btn" onClick={() => setParts((list) => [...list, { name: "", size: "" }])} disabled={parts.length >= 8}>
            {t("admin.toSort.addProduct")}
          </button>
          {parts.filter((p) => p.name.trim()).length < 2 ? <p className="riso-tosort-why">{t("admin.toSort.oneProduct")}</p> : null}
        </div>
      ) : null}
      {!choice || parts.filter((p) => p.name.trim()).length < 2 ? (
        <>
          <label className="riso-itemedit-field-block">
            <span className="riso-itemform-label">{t("admin.toSort.name")}</span>
            <input className="riso-itemedit-field" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="riso-itemedit-row two">
            <label className="riso-itemedit-field-block">
              <span className="riso-itemform-label">{t("admin.toSort.brand")}</span>
              <input className="riso-itemedit-field" value={brand} list="riso-tosort-brands" onChange={(e) => setBrand(e.target.value)} />
              <datalist id="riso-tosort-brands">
                {item.brands.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </label>
            <label className="riso-itemedit-field-block">
              <span className="riso-itemform-label">{t("admin.toSort.size")}</span>
              <input className="riso-itemedit-field" value={size} placeholder={t("admin.toSort.sizePlaceholder")} onChange={(e) => setSize(e.target.value)} />
            </label>
          </div>
        </>
      ) : null}
      <label className="riso-itemedit-field-block">
        <span className="riso-itemform-label">{t("admin.toSort.kind")}</span>
        <select className="riso-itemedit-field" value={kind} onChange={(e) => setKind(e.target.value)}>
          {!kind ? <option value="">{t("admin.toSort.pickKind")}</option> : null}
          {kinds.map((id) => (
            <option key={id} value={id}>
              {kindName(id)}
            </option>
          ))}
        </select>
      </label>
      <div className="riso-itemedit-field-block">
        <span className="riso-itemform-label">{t("admin.toSort.fresh")}</span>
        <div className="riso-itemedit-seg" role="group" aria-label={t("admin.toSort.fresh")}>
          {FORMS.map((id) => (
            <button key={id} type="button" className={form === id ? "on" : ""} aria-pressed={form === id} onClick={() => setForm(id)}>
              {t(`admin.toSort.form.${id}`)}
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <p className="riso-tosort-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="riso-itemedit-actions riso-itemedit-footer">
        <button type="button" className="riso-itemedit-btn" onClick={onCancel} disabled={busy}>
          {t("common.cancel")}
        </button>
        <button type="button" className="riso-itemedit-btn primary" onClick={save} disabled={busy}>
          {t("admin.toSort.save")}
        </button>
      </div>
    </>
  );
}

function Finished({ done, skipped, onClose }) {
  return (
    <div className="riso-tosort-finished">
      <h3 className="riso-tosort-ask">{t("admin.toSort.finished")}</h3>
      <p className="riso-tosort-why">{t("admin.toSort.finishedText", { done, skipped })}</p>
      <div className="riso-tosort-buttons one">
        <button type="button" className="riso-itemedit-btn primary" onClick={onClose}>
          {t("admin.toSort.close")}
        </button>
      </div>
    </div>
  );
}
