import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/index.js";
import { capitalize } from "../lib/ingredientNames.js";
import { EXTRA_DAYS, checkLine } from "../lib/stillGood.js";
import { ItemPhoto } from "./ItemPhoto.jsx";

// "Still good?": the check-in the app opens with, at most once a day, when a food's use-by has
// passed or is close (lib/stillGood.js). Design: the "Cookbook | Check-in" canvas, screen 1, drawn
// like the first open (the `.fo` page of components/FirstOpen.jsx, plus `.sg-*`).
//
// One card per food, one tap each: Ate it, Still good, Tossed. An answered card says what will
// happen and has Undo, which only takes the answer back. Nothing is changed until the screen is
// left: "Done" (and "Ask me later") hand the answers to `onDone`, and a food left unanswered is
// asked about again another day. It never adds anything to Inventory.
//
//   checks   [{ item, days }] from itemsToCheck
//   onDone   ({ ate: [item], good: [item], tossed: [item] }) => void
export function StillGood({ checks, onDone }) {
  const [answers, setAnswers] = useState({}); // item id -> "ate" | "good" | "tossed"
  const top = useRef(null);
  useEffect(() => {
    top.current?.focus?.();
  }, []);

  const left = checks.filter(({ item }) => !answers[item.id]).length;
  const answer = (id, value) =>
    setAnswers((prev) => {
      const next = { ...prev };
      if (value) next[id] = value;
      else delete next[id];
      return next;
    });
  const finish = () => {
    const of = (value) => checks.filter(({ item }) => answers[item.id] === value).map(({ item }) => item);
    onDone({ ate: of("ate"), good: of("good"), tossed: of("tossed") });
  };

  return (
    <div className="riso-theme fo sg" role="dialog" aria-modal="true" aria-labelledby="sg-title">
      <div className="fo-page">
        <div className="sg-head">
          <p className="fo-eyebrow">{t("stillGood.eyebrow", { count: left })}</p>
          <h1 id="sg-title" className="fo-title" tabIndex={-1} ref={top}>
            {t("stillGood.title")} <span className="accent">{t("stillGood.titleAccent")}</span>
          </h1>
          <p className="fo-lede">{t("stillGood.lede")}</p>
        </div>
        <ul className="sg-list">
          {checks.map(({ item, days }) => {
            const said = answers[item.id];
            const line = checkLine(days);
            const tone = said ? "done" : days < 0 ? "passed" : "soon";
            return (
              <li key={item.id} className={`sg-card ${tone}`}>
                <div className="sg-row">
                  <span className="sg-photo">
                    <ItemPhoto item={item} />
                  </span>
                  <div className="sg-text">
                    <strong>{capitalize(item.name)}</strong>
                    <span>{said ? t(`stillGood.said.${said}`, { count: EXTRA_DAYS }) : t(`stillGood.line.${line.key}`, { count: line.count })}</span>
                  </div>
                  {said && (
                    <button type="button" className="fo-link" onClick={() => answer(item.id, null)}>
                      {t("stillGood.undo")}
                    </button>
                  )}
                </div>
                {!said && (
                  <div className="sg-actions" role="group" aria-label={capitalize(item.name)}>
                    {["ate", "good", "tossed"].map((value) => (
                      <button key={value} type="button" className="sg-btn" onClick={() => answer(item.id, value)}>
                        {t(`stillGood.${value}`)}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="fo-foot stacked">
          <button type="button" className="fo-next wide" onClick={finish}>
            {left === 0 ? t("stillGood.allDone") : t("stillGood.done")}
          </button>
          {left > 0 && Object.keys(answers).length === 0 && (
            <button type="button" className="fo-link" onClick={finish}>
              {t("stillGood.later")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
