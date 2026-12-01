// "One store, or split it and save?" at the top of Compare my list (Flyers)
// and Grocery's Compare. You tick the stores you'll go to; the app shows the
// cheapest single store (its total, the other stores as bars) next to the
// cheapest split (each item from whichever of your stores has it cheapest),
// with what splitting saves. The math is lib/storeCompare.js splitStores;
// "Use this split" files each item under its store (lib/applySplit.js).
// Design: the "Split Stores" mockup Matt approved Dec 1 2026.
import { useState } from "react";
import { Popup, Segmented } from "./RisoControls.jsx";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { t } from "../i18n/index.js";
import { formatMoney } from "../i18n/format.js";

const MAX_OPTIONS = [1, 2, 3].map((n) => ({ id: n, label: String(n) }));

function sourceTag(kind) {
  if (kind === "sale") return t("grocery.compare.split.tagSale");
  if (kind === "est") return t("grocery.compare.split.tagEst");
  return t("grocery.compare.split.tagLast");
}

function RulesSheet({ prefs, onChange, onClose }) {
  const isPhone = useIsPhone();
  const step = (d) => onChange({ ...prefs, minSaving: Math.min(50, Math.max(0, prefs.minSaving + d)) });
  return (
    <Popup label={t("grocery.compare.split.rulesTitle")} onClose={onClose} isPhone={isPhone} narrow>
      <div className="riso-split-rules">
        <h3>{t("grocery.compare.split.rulesTitle")}</h3>
        <div>
          <p className="riso-split-rules-label">{t("grocery.compare.split.maxStores")}</p>
          <Segmented
            options={MAX_OPTIONS}
            value={prefs.maxStores}
            onChange={(n) => onChange({ ...prefs, maxStores: n })}
            ariaLabel={t("grocery.compare.split.maxStores")}
          />
          <p className="riso-split-rules-hint">{t("grocery.compare.split.maxHint")}</p>
        </div>
        <div className="riso-split-rules-step">
          <p className="riso-split-rules-label">{t("grocery.compare.split.minSaving")}</p>
          <div className="riso-split-stepper">
            <button type="button" onClick={() => step(-1)} aria-label={t("grocery.compare.split.less")} disabled={prefs.minSaving <= 0}>
              −
            </button>
            <b aria-live="polite">{formatMoney(prefs.minSaving)}</b>
            <button type="button" onClick={() => step(1)} aria-label={t("grocery.compare.split.more")}>
              +
            </button>
          </div>
        </div>
        <p className="riso-split-note">{t("grocery.compare.split.minHint", { amount: formatMoney(prefs.minSaving) })}</p>
        <button type="button" className="riso-split-btn" onClick={onClose}>
          {t("grocery.compare.split.done")}
        </button>
      </div>
    </Popup>
  );
}

// stores: every compared store's name; split: splitStores' answer (null when
// no chosen store prices anything); labelOf: an item key -> its name on screen.
export function StoreSplit({ stores, split, prefs, onPrefs, labelOf, onUse, using }) {
  const [rulesOpen, setRulesOpen] = useState(false);
  const toggle = (store) => {
    const skip = prefs.skip.includes(store) ? prefs.skip.filter((s) => s !== store) : [...prefs.skip, store];
    onPrefs({ ...prefs, skip });
  };
  const max = split ? Math.max(split.single.total, ...split.single.others.map((o) => o.total)) : 0;

  return (
    <section className="riso-split" aria-label={t("grocery.compare.split.aria")}>
      <div className="riso-split-top">
        <div className="riso-split-chips" role="group" aria-label={t("grocery.compare.split.storesAria")}>
          {stores.map((s) => {
            const on = !prefs.skip.includes(s);
            return (
              <button key={s} type="button" className={`riso-split-chip${on ? "" : " off"}`} aria-pressed={on} onClick={() => toggle(s)}>
                {on ? "✓ " : "+ "}
                {s}
              </button>
            );
          })}
        </div>
        <button type="button" className="riso-split-gear" onClick={() => setRulesOpen(true)} aria-label={t("grocery.compare.split.rulesTitle")}>
          ⚙︎
        </button>
      </div>

      {!split ? (
        <p className="riso-split-note">{t("grocery.compare.split.pickStores")}</p>
      ) : (
        <>
          <div className="riso-split-card">
            <div className="riso-split-line">
              <span className="riso-split-eyebrow">{t("grocery.compare.split.oneStore")}</span>
              <span>{split.single.store}</span>
            </div>
            <b className="riso-split-big">{formatMoney(split.single.total)}</b>
            <div className="riso-split-bars">
              {[split.single, ...split.single.others].map((s, i) => (
                <div key={s.store} className={`riso-split-bar${i === 0 ? "" : " dim"}`}>
                  <span>{s.store}</span>
                  <i>
                    <b style={{ width: `${max ? Math.round((s.total / max) * 100) : 0}%` }} />
                  </i>
                  <span className="n">{s.priced < split.single.priced ? t("grocery.compare.split.missing") : formatMoney(s.total)}</span>
                </div>
              ))}
            </div>
          </div>

          {split.split && (
            <div className="riso-split-card">
              {split.saving > 0 && <span className="riso-split-sticker">{t("grocery.compare.split.save", { amount: formatMoney(split.saving) })}</span>}
              <div className="riso-split-line">
                <span className="riso-split-eyebrow">{t("grocery.compare.split.stops", { count: split.split.stores.length })}</span>
                <span>{split.split.stores.map((s) => s.store).join(" + ")}</span>
              </div>
              <b className="riso-split-big">{formatMoney(split.split.total)}</b>
              {split.split.stores.map((s) => (
                <div key={s.store} className="riso-split-stop">
                  <div className="riso-split-stophead">
                    <span>{s.store}</span>
                    <span>{formatMoney(s.total)}</span>
                  </div>
                  {s.rows.map((r) => (
                    <div key={r.key} className="riso-split-row">
                      <span>{labelOf(r.key)}</span>
                      <span className="riso-split-price">
                        <span className={`riso-split-tag${r.kind === "sale" ? " sale" : ""}`}>{sourceTag(r.kind)}</span>
                        {formatMoney(r.cost)}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {split.skipped ? (
            <p className="riso-split-note">
              {t(split.split ? "grocery.compare.split.skippedMore" : "grocery.compare.split.skippedOne", {
                store: split.skipped.store,
                amount: formatMoney(split.skipped.saving),
                min: formatMoney(prefs.minSaving),
              })}
            </p>
          ) : (
            !split.split && <p className="riso-split-note">{t("grocery.compare.split.oneIsCheapest", { store: split.single.store })}</p>
          )}

          {split.split && onUse && (
            <button type="button" className="riso-split-btn" onClick={onUse} disabled={using}>
              {using ? t("grocery.compare.split.using") : t("grocery.compare.split.use")}
            </button>
          )}
        </>
      )}

      {rulesOpen && <RulesSheet prefs={prefs} onChange={onPrefs} onClose={() => setRulesOpen(false)} />}
    </section>
  );
}
