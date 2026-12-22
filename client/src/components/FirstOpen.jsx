import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { capitalize } from "../lib/ingredientNames.js";
import { ingredientName } from "../lib/ingredientDisplay.js";
import { dateFromDays, daysFromDate, startDays } from "../lib/inventoryForm.js";
import { KITCHEN_FIRST, KITCHEN_FOODS, KITCHEN_PLACES, kitchenKey } from "../lib/kitchenStart.js";
import { ItemPhoto } from "./ItemPhoto.jsx";
import { TourVideo } from "./TourVideo.jsx";

// The first open, and "Fill my kitchen" (design: the "Cookbook | First open" canvas, the calm
// version). One full-screen flow of three screens, over the app:
//
//   tour     the 45-second startup video (TourVideo.jsx, "startup"): the first thing a new account
//            sees. Skip or Continue goes to the welcome, which can play it again.
//   welcome  "What's in your kitchen?": Fill my kitchen, Look around first (the examples), or
//            Start empty. Shown once, to an account that has just signed up (`user.welcomePending`).
//   pick     "Tap what you have.": Fridge, Freezer and Pantry tabs, a grid of food tiles (the
//            picture is the shared <ItemPhoto>, the name comes from the ingredient names table), a
//            search that also takes a food that is not listed, and a counter beside the button.
//            "Add N to my kitchen" is the confirmation that adds the ticked foods (CLAUDE.md): until
//            it is pressed nothing is in Inventory, and "Do this later" adds nothing.
//
// Setup asks nothing about dates (Matt, Nov 30 2026: a date asked at setup is a guess anyway). Each
// food goes in with the app's own use-by guess for where it is kept, the same suggestion the Add
// item form shows; asking "still good?" when a guess gets close belongs to the expired check-in.
//
//   start      "welcome" (the first open, which starts with the tour) or "pick" (Fill my kitchen from
//              the account menu)
//   onChoose   the welcome's answer ("kitchen" | "examples" | "empty"), saved on the account
//   addItem    adds one confirmed food to Inventory (App.jsx handleAddPantryItem)
//   onClose    leaves the flow; `added` is how many foods went in
export function FirstOpen({ start = "welcome", name, onChoose, addItem, onClose }) {
  const [screen, setScreen] = useState(start === "welcome" ? "tour" : start);
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState(KITCHEN_PLACES[0]);
  const [picked, setPicked] = useState({}); // kitchenKey -> { place, name }
  const [more, setMore] = useState({});
  const [search, setSearch] = useState("");
  const [failed, setFailed] = useState(false);
  const top = useRef(null);

  const pickedList = useMemo(() => Object.entries(picked).map(([key, food]) => ({ key, ...food })), [picked]);
  const count = pickedList.length;
  const shown = (food) => capitalize(ingredientName(food));

  useEffect(() => {
    top.current?.focus?.();
  }, [screen]);

  async function choose(choice) {
    if (busy) return;
    setBusy(true);
    try {
      await onChoose?.(choice);
      if (choice === "kitchen") setScreen("pick");
      else onClose({ added: 0, choice });
    } finally {
      setBusy(false);
    }
  }

  function toggle(placeId, food) {
    const key = kitchenKey(placeId, food);
    setPicked((prev) => {
      const next = { ...prev };
      if (next[key]) delete next[key];
      else next[key] = { place: placeId, name: food };
      return next;
    });
  }

  // What the grid shows: the place's list (the first screenful until "Show more"), or what the
  // search finds in it; a typed food that is not listed can be added as it is written.
  const typed = search.trim();
  const listed = KITCHEN_FOODS[place];
  const found = typed ? listed.filter((food) => `${food} ${ingredientName(food)}`.toLowerCase().includes(typed.toLowerCase())) : listed;
  const tiles = typed || more[place] ? found : found.slice(0, KITCHEN_FIRST);
  const own = pickedList.filter((food) => food.place === place && !listed.includes(food.name)).map((food) => food.name);
  const canAddTyped = typed.length > 1 && !found.some((food) => shown(food).toLowerCase() === typed.toLowerCase()) && !own.includes(typed);

  // The confirmation: every ticked food goes in, where it is kept, with the app's use-by guess
  // (what its place keeps by default when there is none). A food that would not save stays ticked
  // (the rest are in), so a retry adds it once.
  async function addAll() {
    if (count === 0 || busy) return;
    setBusy(true);
    let added = 0;
    const left = {};
    for (const food of pickedList) {
      try {
        const guess = await api.suggestPantryExpiration(food.name, food.place).catch(() => null);
        const days = daysFromDate(guess?.expiresAt) ?? startDays(null, food.place, guess?.tips?.[food.place]).days;
        // Saved under the name shown (French in French), like anything typed into Inventory.
        await addItem({ name: shown(food.name), location: food.place, expiresAt: dateFromDays(days) });
        added += 1;
      } catch {
        left[food.key] = { place: food.place, name: food.name };
      }
    }
    setBusy(false);
    if (Object.keys(left).length > 0) {
      setPicked(left);
      setFailed(true);
      return;
    }
    onClose({ added, choice: "kitchen" });
  }

  const arrow = (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12h15" />
      <path d="M13 5l7 7-7 7" />
    </svg>
  );

  return (
    <div className={`riso-theme fo fo-${screen}`} role="dialog" aria-modal="true" aria-labelledby="fo-title">
      <div className="fo-page">
        {screen === "tour" && <TourVideo name="startup" onDone={() => setScreen("welcome")} />}

        {screen === "welcome" && (
          <>
            <div className="fo-stickers" aria-hidden="true">
              {["milk", "carrots", "cheddar"].map((food) => (
                <span key={food} className="fo-sticker">
                  <ItemPhoto item={{ name: food }} />
                </span>
              ))}
            </div>
            <div className="fo-head">
              <p className="fo-eyebrow">{name ? t("firstOpen.hello", { name }) : t("firstOpen.helloPlain")}</p>
              <h1 id="fo-title" className="fo-title" tabIndex={-1} ref={top}>
                {t("firstOpen.title")} <span className="accent">{t("firstOpen.titleAccent")}</span>
              </h1>
              <p className="fo-lede">{t("firstOpen.lede")}</p>
            </div>
            <div className="fo-choices">
              <button type="button" className="fo-choice primary" disabled={busy} onClick={() => choose("kitchen")}>
                <span className="fo-choice-text">
                  <strong>{t("firstOpen.kitchen")}</strong>
                  <span>{t("firstOpen.kitchenSub")}</span>
                </span>
                {arrow}
              </button>
              <button type="button" className="fo-choice" disabled={busy} onClick={() => choose("examples")}>
                <span className="fo-choice-text">
                  <strong>{t("firstOpen.examples")}</strong>
                  <span>{t("firstOpen.examplesSub")}</span>
                </span>
                {arrow}
              </button>
              <button type="button" className="fo-link" disabled={busy} onClick={() => choose("empty")}>
                {t("firstOpen.empty")}
              </button>
              <button type="button" className="fo-link fo-watch" onClick={() => setScreen("tour")}>
                {t("firstOpen.watchTour")}
              </button>
            </div>
          </>
        )}

        {screen === "pick" && (
          <>
            <div className="fo-bar">
              <button type="button" className="fo-link" onClick={() => onClose({ added: 0, choice: "kitchen" })}>
                {t("firstOpen.later")}
              </button>
            </div>
            <h1 id="fo-title" className="fo-title small" tabIndex={-1} ref={top}>
              {t("firstOpen.pickTitle")} <span className="accent">{t("firstOpen.pickTitleAccent")}</span>
            </h1>
            <div className="fo-tabs" role="tablist" aria-label={t("firstOpen.places")}>
              {KITCHEN_PLACES.map((id) => {
                const n = pickedList.filter((food) => food.place === id).length;
                return (
                  <button key={id} type="button" role="tab" aria-selected={place === id} className={`fo-tab${place === id ? " on" : ""}`} onClick={() => { setPlace(id); setSearch(""); }}>
                    {t(`firstOpen.place.${id}`)}
                    {n > 0 && <span className="fo-tab-count">{n}</span>}
                  </button>
                );
              })}
            </div>
            <div className="fo-body">
              <input
                className="fo-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("firstOpen.search")}
                aria-label={t("firstOpen.search")}
              />
              <div className="fo-grid">
                {[...tiles, ...own].map((food) => {
                  const on = Boolean(picked[kitchenKey(place, food)]);
                  return (
                    <button key={food} type="button" className={`fo-tile${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle(place, food)}>
                      {on && (
                        <span className="fo-check" aria-hidden="true">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4 12l6 6L20 6" />
                          </svg>
                        </span>
                      )}
                      <ItemPhoto item={{ name: food }} />
                      <span className="fo-tile-name">{shown(food)}</span>
                    </button>
                  );
                })}
              </div>
              {canAddTyped && (
                <button type="button" className="fo-more" onClick={() => { toggle(place, typed); setSearch(""); }}>
                  {t("firstOpen.addTyped", { name: typed })}
                </button>
              )}
              {!typed && !more[place] && listed.length > KITCHEN_FIRST && (
                <button type="button" className="fo-more" onClick={() => setMore((prev) => ({ ...prev, [place]: true }))}>
                  {t("firstOpen.more", { count: listed.length - KITCHEN_FIRST })}
                </button>
              )}
            </div>
            <div className="fo-foot stacked">
              {failed && <p className="fo-error" role="alert">{t("firstOpen.failed")}</p>}
              <button type="button" className="fo-next wide inventory" disabled={count === 0 || busy} onClick={addAll}>
                {count === 0 ? t("firstOpen.addNone") : t("firstOpen.add", { count })}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
