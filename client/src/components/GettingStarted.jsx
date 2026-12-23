import { useEffect, useState } from "react";
import { t } from "../i18n/index.js";
import {
  GETTING_STARTED_STEPS,
  RECIPES_GOAL,
  allDone,
  gettingStartedDone,
  hasOpenedGrocery,
  hideGettingStarted,
  isGettingStartedHidden,
  ownRecipeCount,
} from "../lib/gettingStarted.js";
import { TourVideo } from "./TourVideo.jsx";

// Home's "Getting started" card (design: "Cookbook | Startup video storyboard", the split plan):
// four first steps that tick themselves (lib/gettingStarted.js), each with a Go button to its
// tab, a link to watch the 45-second tour again (TourVideo) and Hide. It goes away for good
// once all four are done, or when hidden (both kept per person on this device, like the hint
// strips), so a week with nothing planned does not bring it back. Home renders it only once the
// recipes, Inventory and planned meals have loaded.
export function GettingStarted({ user, recipes, pantryInventory, plannerEntries, onNavigate }) {
  const [hidden, setHidden] = useState(() => isGettingStartedHidden(user.id));
  const [watching, setWatching] = useState(false);
  const done = gettingStartedDone({
    pantryInventory,
    recipes,
    plannerEntries,
    groceryOpened: hasOpenedGrocery(user.id),
  });

  useEffect(() => {
    if (!watching) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setWatching(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [watching]);

  const finished = allDone(done);
  useEffect(() => {
    if (!finished) return;
    hideGettingStarted(user.id);
    setHidden(true);
  }, [finished, user.id]);

  if (hidden || finished) return null;
  const count = GETTING_STARTED_STEPS.filter((s) => done[s.id]).length;
  const recipeCount = Math.min(ownRecipeCount(recipes), RECIPES_GOAL);

  return (
    <section className="riso-home-start" aria-labelledby="home-start-title">
      <div className="riso-home-start-head">
        <h2 id="home-start-title">{t("home.start.title")}</h2>
        <span className="riso-home-start-count">{t("home.start.count", { done: count, total: GETTING_STARTED_STEPS.length })}</span>
      </div>
      <ol className="riso-home-start-steps">
        {GETTING_STARTED_STEPS.map((step) => (
          <li key={step.id} className={done[step.id] ? "done" : undefined}>
            <span className="riso-home-start-check" aria-hidden="true">
              {done[step.id] ? "✓" : ""}
            </span>
            <span className="riso-home-start-text">
              {t(`home.start.${step.id}`)}
              {step.id === "recipes" && !done.recipes && recipeCount > 0 && (
                <span className="riso-home-start-sub"> {t("home.start.recipesSoFar", { count: recipeCount, total: RECIPES_GOAL })}</span>
              )}
              <span className="riso-pill-sr">{done[step.id] ? t("home.start.doneSr") : t("home.start.todoSr")}</span>
            </span>
            {!done[step.id] && (
              <button
                type="button"
                className="riso-home-start-go"
                aria-label={t("home.start.goAria", { step: t(`home.start.${step.id}`) })}
                onClick={() => onNavigate(step.tab)}
              >
                {t("home.start.go")}
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="riso-home-start-foot">
        <button type="button" className="riso-home-mini-link" onClick={() => setWatching(true)}>
          {t("home.start.watch")}
        </button>
        <button
          type="button"
          className="riso-home-start-hide"
          onClick={() => {
            hideGettingStarted(user.id);
            setHidden(true);
          }}
        >
          {t("home.start.hide")}
        </button>
      </div>
      {watching && (
        <div className="riso-home-tour" role="dialog" aria-modal="true" aria-label={t("tour.startup.label")} onClick={() => setWatching(false)}>
          <div className="riso-home-tour-box" onClick={(e) => e.stopPropagation()}>
            <TourVideo name="startup" doneLabel={t("common.close")} onDone={() => setWatching(false)} />
          </div>
        </div>
      )}
    </section>
  );
}
