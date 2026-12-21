import { useEffect, useState } from "react";
import { api } from "../api.js";
import { getLang, t } from "../i18n/index.js";
import { ALLERGIES, COOKING, EATS, HEARD, PEOPLE_MAX, STORES } from "../lib/aboutYou.js";
import { Popup } from "./RisoControls.jsx";

// About you (account menu › About you, and Home's one-time card; design: the "Cookbook | Profile
// Pictures" canvas, step 2). Private answers, all optional, each with why it is asked; rules and
// choices in lib/aboutYou.js, kept by server routes/aboutYou.js. Allergies are kept only with
// their own tick box (health information).

function Lock() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function Field({ id, label, why, problem, children }) {
  return (
    <fieldset className="ay-field" aria-describedby={`${id}-why`}>
      <legend className="ay-legend">
        <span>{label}</span>
        <span className="ay-only">
          <Lock />
          {t("aboutYou.onlyYou")}
        </span>
      </legend>
      {children}
      {problem && (
        <p className="ay-problem" role="alert">
          {problem}
        </p>
      )}
      <p className="ay-why" id={`${id}-why`}>
        {why}
      </p>
    </fieldset>
  );
}

// One choice (radio-like: tapping the picked one clears it) or several (`many`).
function Chips({ options, value, many = false, label, onChange }) {
  const on = (o) => (many ? value.includes(o) : value === o);
  const toggle = (o) => {
    if (many) onChange(on(o) ? value.filter((v) => v !== o) : [...value, o]);
    else onChange(on(o) ? null : o);
  };
  return (
    <div className="ay-chips">
      {options.map((o) => (
        <button key={o} type="button" className={`ay-chip${on(o) ? " on" : ""}`} aria-pressed={on(o)} onClick={() => toggle(o)}>
          {label(o)}
        </button>
      ))}
    </div>
  );
}

function Stepper({ label, value, onChange }) {
  const n = value ?? 0;
  return (
    <span className="ay-stepper">
      <span className="ay-stepper-label">{label}</span>
      <button type="button" aria-label={t("aboutYou.less", { who: label })} disabled={n <= 0} onClick={() => onChange(Math.max(0, n - 1))}>
        −
      </button>
      <output aria-live="polite">{value ?? "–"}</output>
      <button type="button" aria-label={t("aboutYou.more", { who: label })} disabled={n >= PEOPLE_MAX} onClick={() => onChange(Math.min(PEOPLE_MAX, n + 1))}>
        +
      </button>
    </span>
  );
}

const num = (s) => (s === "" || s == null ? null : Number(s));

export function AboutYouSheet({ isPhone, onClose, onToast }) {
  const [form, setForm] = useState(null);
  const [problems, setProblems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api
      .getAboutYou()
      .then((res) => live && setForm(res.profile))
      .catch(() => live && setError(t("aboutYou.failed")));
    return () => {
      live = false;
    };
  }, []);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const months = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(getLang() === "fr" ? "fr-CA" : "en-CA", { month: "long" }).format(new Date(2026, i, 1)));

  async function save() {
    setBusy(true);
    setError("");
    try {
      const res = await api.saveAboutYou(form);
      setProblems(res.problems || []);
      setForm(res.profile);
      if ((res.problems || []).length === 0) {
        onToast?.(t("aboutYou.saved"));
        onClose();
        return;
      }
    } catch {
      setError(t("aboutYou.failed"));
    }
    setBusy(false);
  }

  return (
    <Popup label={t("aboutYou.menu")} onClose={onClose} isPhone={isPhone}>
      <div className="ay-sheet">
        <h2 className="ay-title">{t("aboutYou.title")}</h2>
        <p className="ay-intro">{t("aboutYou.intro")}</p>
        {!form && !error && <p className="ay-intro">…</p>}
        {form && (
          <div className="ay-card">
            <Field id="ay-birthday" label={t("aboutYou.birthday")} why={t("aboutYou.birthdayWhy")} problem={problems.includes("birthday") ? t("aboutYou.birthdayProblem") : null}>
              <div className="ay-row">
                <label className="ay-grow">
                  <span className="ay-sr">{t("aboutYou.month")}</span>
                  <select className="ay-input" value={form.birthMonth ?? ""} onChange={(e) => set("birthMonth")(num(e.target.value))}>
                    <option value="">{t("aboutYou.month")}</option>
                    {months.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ay-small">
                  <span className="ay-sr">{t("aboutYou.day")}</span>
                  <input className="ay-input" inputMode="numeric" placeholder={t("aboutYou.day")} value={form.birthDay ?? ""} onChange={(e) => set("birthDay")(num(e.target.value.replace(/\D/g, "").slice(0, 2)))} />
                </label>
                <label className="ay-mid">
                  <span className="ay-sr">{t("aboutYou.year")}</span>
                  <input className="ay-input" inputMode="numeric" placeholder={t("aboutYou.year")} value={form.birthYear ?? ""} onChange={(e) => set("birthYear")(num(e.target.value.replace(/\D/g, "").slice(0, 4)))} />
                </label>
              </div>
            </Field>

            <Field id="ay-where" label={t("aboutYou.where")} why={t("aboutYou.whereWhy")} problem={problems.includes("postalCode") ? t("aboutYou.postalProblem") : null}>
              <div className="ay-row">
                <label className="ay-grow">
                  <span className="ay-sr">{t("aboutYou.city")}</span>
                  <input className="ay-input" placeholder={t("aboutYou.city")} autoComplete="address-level2" value={form.city ?? ""} onChange={(e) => set("city")(e.target.value)} />
                </label>
                <label className="ay-mid">
                  <span className="ay-sr">{t("aboutYou.postal")}</span>
                  <input className="ay-input" placeholder="H2T 2S3" autoComplete="postal-code" value={form.postalCode ?? ""} onChange={(e) => set("postalCode")(e.target.value)} />
                </label>
              </div>
            </Field>

            <Field id="ay-people" label={t("aboutYou.people")} why={t("aboutYou.peopleWhy")}>
              <div className="ay-row wrap">
                <Stepper label={t("aboutYou.adults")} value={form.adults} onChange={set("adults")} />
                <Stepper label={t("aboutYou.kids")} value={form.kids} onChange={set("kids")} />
              </div>
            </Field>

            <Field id="ay-eats" label={t("aboutYou.eats")} why={t("aboutYou.eatsWhy")}>
              <Chips options={EATS} value={form.eats} label={(o) => t(`aboutYou.eat.${o}`)} onChange={set("eats")} />
            </Field>

            <Field id="ay-allergies" label={t("aboutYou.allergies")} why={t("aboutYou.allergiesWhy")}>
              <label className="ay-consent">
                <input type="checkbox" checked={form.allergiesOk} onChange={(e) => setForm((f) => ({ ...f, allergiesOk: e.target.checked, ...(e.target.checked ? {} : { allergies: [], allergiesOther: null }) }))} />
                <span>{t("aboutYou.allergiesOk")}</span>
              </label>
              {form.allergiesOk && (
                <>
                  <Chips options={ALLERGIES} many value={form.allergies} label={(o) => t(`aboutYou.allergy.${o}`)} onChange={set("allergies")} />
                  <label>
                    <span className="ay-sr">{t("aboutYou.allergiesOther")}</span>
                    <input className="ay-input" placeholder={t("aboutYou.allergiesOther")} value={form.allergiesOther ?? ""} onChange={(e) => set("allergiesOther")(e.target.value)} />
                  </label>
                </>
              )}
            </Field>

            <Field id="ay-cooking" label={t("aboutYou.cooking")} why={t("aboutYou.cookingWhy")}>
              <Chips options={COOKING} value={form.cookingLevel} label={(o) => t(`aboutYou.cook.${o}`)} onChange={set("cookingLevel")} />
            </Field>

            <Field id="ay-stores" label={t("aboutYou.stores")} why={t("aboutYou.storesWhy")}>
              <Chips options={STORES} many value={form.favouriteStores} label={(o) => o} onChange={set("favouriteStores")} />
            </Field>

            <Field id="ay-heard" label={t("aboutYou.heard")} why={t("aboutYou.heardWhy")}>
              <Chips options={HEARD} value={form.heardFrom} label={(o) => t(`aboutYou.heardOpt.${o}`)} onChange={set("heardFrom")} />
            </Field>
          </div>
        )}
        {error && (
          <p className="ay-problem" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="share-send ay-save" onClick={save} disabled={busy || !form}>
          {busy ? t("aboutYou.saving") : t("aboutYou.save")}
        </button>
        <p className="ay-footer">{t("aboutYou.footer")}</p>
      </div>
    </Popup>
  );
}

// Home's one-time card: an account a week old that hasn't answered or skipped (lib/aboutYou.js
// shouldAsk, worked out by the server). Answer opens the sheet; Skip never asks again.
export function AboutYouAsk({ onOpen }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    let live = true;
    api
      .getAboutYou()
      .then((res) => live && setAsk(Boolean(res.ask)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!ask) return null;
  return (
    <section className="riso-theme ay-ask" aria-labelledby="ay-ask-title">
      <h2 id="ay-ask-title" className="ay-ask-title">
        {t("aboutYou.askTitle")}
      </h2>
      <p className="ay-ask-text">{t("aboutYou.askText")}</p>
      <div className="ay-ask-actions">
        <button
          type="button"
          className="share-send"
          onClick={() => {
            setAsk(false);
            onOpen();
          }}
        >
          {t("aboutYou.askGo")}
        </button>
        <button
          type="button"
          className="share-send quiet"
          onClick={() => {
            setAsk(false);
            api.skipAboutYou().catch(() => {});
          }}
        >
          {t("aboutYou.askSkip")}
        </button>
      </div>
    </section>
  );
}
