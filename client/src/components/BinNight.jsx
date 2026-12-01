import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/index.js";
import { capitalize } from "../lib/ingredientNames.js";
import { BINS, binParts } from "../lib/binRules.js";
import { ItemPhoto } from "./ItemPhoto.jsx";

// "What goes where": what the app opens with the evening before a pickup day (lib/binNight.js),
// when there is something to put out. Design: the "Cookbook | Check-in" canvas, screen 3, on the
// first open's page (`.fo`) with the check-in's cards (`.sg-*`, components/StillGood.jsx) plus `.bn-*`.
//
// One card per food: a food past its date that is still in Inventory, or one tossed since the last
// time. Each card says where the food goes and where its packaging goes, from the one table in
// lib/binRules.js (public Quebec guidance). A pill for one of the three bins can be tapped to say
// where that kind goes "in my town": the correction is saved on the account at once and wins from
// then on, for every food of that kind. A food still in Inventory has a tick, "It's out": the
// ticked ones leave Inventory as Tossed when the screen is left with the main button. It never adds
// anything to Inventory.
//
//   rows     [{ item, days, tossed }] from binNightRows
//   bins     the bins that go out tomorrow (["garbage"]), for the line at the bottom
//   fixes    the account's corrections ({ "food:meat": "garbage" })
//   onFix    (part, bin) => void: saves a correction
//   onDone   ({ out: [item] }) => void: the foods ticked; [] for "Not tonight"
export function BinNight({ rows, bins, fixes, onFix, onDone }) {
  const [out, setOut] = useState({}); // item id -> true
  const [fixing, setFixing] = useState(null); // `${item id}|${part key}`
  const top = useRef(null);
  useEffect(() => {
    top.current?.focus?.();
  }, []);

  const toSort = rows.filter(({ item, tossed }) => !tossed && !out[item.id]).length;
  const ticked = rows.filter(({ item, tossed }) => !tossed && out[item.id]).map(({ item }) => item);
  const what = (item, part) => (part.part === "food" ? capitalize(item.name) : t(`binNight.pack.${part.kind}`));

  return (
    <div className="riso-theme fo sg bn" role="dialog" aria-modal="true" aria-labelledby="bn-title">
      <div className="fo-page">
        <div className="sg-head">
          <p className="fo-eyebrow">{t("binNight.eyebrow", { bins: bins.map((bin) => t(`pickup.bin.${bin}`)).join(", ") })}</p>
          <h1 id="bn-title" className="fo-title" tabIndex={-1} ref={top}>
            {t("binNight.title")} <span className="accent">{t("binNight.titleAccent")}</span>
          </h1>
          <p className="fo-lede">{t("binNight.lede")}</p>
        </div>
        <ul className="sg-list">
          {rows.map(({ item, days, tossed }) => {
            const done = tossed || out[item.id];
            const parts = binParts(item, fixes);
            const open = parts.find((part) => fixing === `${item.id}|${part.key}`);
            return (
              <li key={item.id} className={`sg-card bn-card${done ? " done" : ""}`}>
                <div className="sg-row">
                  <span className="sg-photo">
                    <ItemPhoto item={item} />
                  </span>
                  <div className="sg-text">
                    <strong>{capitalize(item.name)}</strong>
                    <span>{tossed ? t("binNight.line.tossed") : out[item.id] ? t("binNight.line.out") : t("stillGood.line.passed", { count: -days })}</span>
                  </div>
                  {!tossed && (
                    <button
                      type="button"
                      className={`bn-tick${out[item.id] ? " on" : ""}`}
                      aria-pressed={Boolean(out[item.id])}
                      aria-label={t("binNight.tick", { name: capitalize(item.name) })}
                      onClick={() => setOut((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                    >
                      {out[item.id] && (
                        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 12l6 6L20 6" />
                        </svg>
                      )}
                    </button>
                  )}
                </div>
                <div className="bn-parts">
                  {parts.map((part) => {
                    const label = (
                      <>
                        {what(item, part)}
                        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 12h15" />
                          <path d="M13 5l7 7-7 7" />
                        </svg>
                        {t(`binNight.to.${part.to}`)}
                      </>
                    );
                    // The sink and the deposit are not bins: nothing to correct.
                    if (!BINS.includes(part.usual)) return <span key={part.key} className={`bn-pill ${part.to}`}>{label}</span>;
                    const id = `${item.id}|${part.key}`;
                    return (
                      <button key={part.key} type="button" className={`bn-pill ${part.to}`} aria-expanded={fixing === id} onClick={() => setFixing(fixing === id ? null : id)}>
                        {label}
                      </button>
                    );
                  })}
                </div>
                {open && (
                  <div className="bn-fix" role="group" aria-label={t("binNight.fix", { what: what(item, open) })}>
                    <p>{t("binNight.fix", { what: what(item, open) })}</p>
                    <div className="sg-actions">
                      {BINS.map((bin) => (
                        <button
                          key={bin}
                          type="button"
                          className={`sg-btn bn-choice ${bin}${open.to === bin ? " on" : ""}`}
                          aria-pressed={open.to === bin}
                          onClick={() => {
                            if (open.to !== bin) onFix(open, bin);
                            setFixing(null);
                          }}
                        >
                          {t(`pickup.bin.${bin}`)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="bn-note">{t("binNight.note")}</p>
        <div className="fo-foot stacked">
          <button type="button" className="fo-next wide" onClick={() => onDone({ out: ticked })}>
            {ticked.length > 0 ? t("binNight.doneOut", { count: ticked.length }) : t("binNight.done")}
          </button>
          {toSort > 0 && ticked.length === 0 && (
            <button type="button" className="fo-link" onClick={() => onDone({ out: [] })}>
              {t("binNight.later")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
