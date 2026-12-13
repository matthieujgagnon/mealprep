import { InStockPill, ListMark, SalePill } from "./RisoPills.jsx";
import { useIngredientNames } from "../lib/ingredientDisplay.js";
import { t } from "../i18n/index.js";

// The ingredient pills for the Planner's planned-meal card (so it agrees with the
// recipe card and every other page). Three groups, each with its own mark (Matt, Dec 13 2026):
//   In your Inventory       a white pill with the blue ✓; nothing to do
//   On your grocery list    a soft green pill with the green cart (ListMark on); tap to take
//                           it off (the caller's onToggleList shows the Undo toast)
//   Not on your list yet    a dashed pill with the white + (ListMark); tap to put it on the
//                           list, or "+ Add all N" (`onAddAll(names)`) for every one of them
// A pill moves to its new group when tapped. `have` and `buy` are [{ key, name }] from
// lib/inventoryMatch.js recipeHave. `saleOf(name)` (optional) gives a real flyer deal's green
// pill. `Section` is the wrapper each caller uses; `headingTag` the heading level.
// "I have it" and "I have it as…" are not here: they are on the recipe card's rows.
export function IngredientMarks({ have, buy, isOnList, onToggleList, onAddAll, saleOf, Section = "section", headingTag: H = "h3" }) {
  // What is drawn is in the language shown; the list and the sale lookup keep the recipe's own name.
  const shown = useIngredientNames().name;
  const listed = buy.filter((item) => isOnList(item.name));
  const toAdd = buy.filter((item) => !isOnList(item.name));

  const buyPill = (item, on) => {
    const sale = saleOf?.(item.name);
    return (
      <span key={item.key} className="ing-marks-buy">
        <button
          type="button"
          className={`riso-pill size-chip has-mark ing-marks-buy-pill${on ? " listed" : " to-add"}`}
          aria-pressed={on}
          aria-label={on ? t("finder.takeOffListAria", { name: shown(item.name) }) : t("makeable.addToList", { name: shown(item.name) })}
          title={on ? t("finder.onListTitle") : t("makeable.addToListTitle")}
          onClick={() => onToggleList(item.name)}
        >
          <ListMark on={on} className="riso-pill-mark" />
          {shown(item.name)}
        </button>
        {sale && <SalePill size="tag" percent={sale.percent} store={sale.store} price={sale.price} />}
      </span>
    );
  };

  return (
    <>
      {have.length > 0 && (
        <Section>
          <H className="ing-marks-caps">{t("marks.inInventory", { count: have.length })}</H>
          <div className="ing-marks-pills ing-marks-have">
            {have.map((item) => (
              <InStockPill key={item.key} title={t("finder.haveTitle")}>
                {shown(item.name)}
              </InStockPill>
            ))}
          </div>
        </Section>
      )}

      {buy.length === 0 && <p className="ing-marks-allhere">{t("finder.allHere")}</p>}

      {listed.length > 0 && (
        <Section>
          <H className="ing-marks-caps">{t("marks.onList", { count: listed.length })}</H>
          <div className="ing-marks-pills ing-marks-listed">{listed.map((item) => buyPill(item, true))}</div>
        </Section>
      )}

      {toAdd.length > 0 && (
        <Section>
          <div className="ing-marks-head">
            <H className="ing-marks-caps">{t("marks.notOnList", { count: toAdd.length })}</H>
            {onAddAll && toAdd.length > 1 && (
              <button type="button" className="ing-marks-addall" onClick={() => onAddAll(toAdd.map((item) => item.name))}>
                {t("marks.addAll", { count: toAdd.length })}
              </button>
            )}
          </div>
          <div className="ing-marks-pills ing-marks-toadd">{toAdd.map((item) => buyPill(item, false))}</div>
          <p className="ing-marks-hint">{t("marks.hint")}</p>
        </Section>
      )}
    </>
  );
}
