import { useMemo, useState } from "react";
import { RecipePhotoCard } from "./RecipePhotoCard.jsx";
import { DealPhoto } from "./FlyerDeals.jsx";
import { cookFromDeals, recipesUsingDeal, weekFromDeals } from "../lib/cookFromDeals.js";
import { dealName, dealSavings } from "../lib/flyerIngredients.js";
import { useIngredientNames } from "../lib/ingredientDisplay.js";
import { isPreparedRecipe, recipeSlotCaption, recipeTotalMinutes } from "../lib/mealSlots.js";
import { cardCaption } from "../lib/photoCard.js";
import { formatList, formatMoney, localizePrice } from "../i18n/format.js";
import { t } from "../i18n/index.js";

// Flyers' "Cook from the deals" view (Matt, Dec 16 2026; mockup "Cookbook | For
// My Kitchen", top row): the flyers choose the week's meals.
//   1 Best deals to cook with: each deal one of your meals uses, proteins first
//     (lib/cookFromDeals.js). Tapping one shows only its recipes; tapping it
//     again, or "Show every deal", shows them all. The % off sits beside the
//     price, never on the photo: flyer photos are small and it hid them.
//   2 Cook these this week: those meals as the shared photo card (variant
//     "panel"), most sale food first, each sale line as a chip with its price.
//     Plan it is the one slot picker (`onPlan`, requestPlan in App.jsx); the
//     photo opens the recipe card. A planned meal's ingredients go on the grocery
//     list by themselves, as for any planned meal.
//   3 Your week: once a meal here is planned, a bar sums them up and opens
//     the grocery list.
//   The savings show where you choose (Matt, Dec 20 2026: prove the app is
//   worth it before you shop): "Save $X" on a deal, "Saves about $X" on a
//   meal and in Your week, the savings total's own count (dealSaves).
//
//   recipes, kitchen  the shown recipes and the Inventory matcher's kitchen
//   deals             this week's running deals
//   plannedIds        a Set of the recipe ids planned from today on
//   onPlan, onOpenRecipe, onOpenDeal(deal), onOpenGrocery
const DEALS_SHOWN = 8;
const RECIPES_SHOWN = 12;

export function CookFromDeals({ recipes, kitchen, deals, plannedIds, onPlan, onOpenRecipe, onOpenDeal, onOpenGrocery }) {
  const names = useIngredientNames();
  const [picked, setPicked] = useState(null);
  const [moreDeals, setMoreDeals] = useState(false);
  const [moreRecipes, setMoreRecipes] = useState(false);
  const cook = useMemo(() => cookFromDeals(recipes, deals, kitchen, { plannedIds }), [recipes, deals, kitchen, plannedIds]);
  const pickedRow = picked == null ? null : cook.deals.find((d) => d.deal.id === picked) || null;
  const rows = recipesUsingDeal(cook.recipes, pickedRow ? picked : null);
  const week = weekFromDeals(cook.recipes);

  if (cook.recipes.length === 0) {
    return <p className="riso-empty cook-empty">{t("flyers.cook.empty")}</p>;
  }

  const dealTiles = moreDeals ? cook.deals : cook.deals.slice(0, DEALS_SHOWN);
  const recipeCards = moreRecipes || pickedRow ? rows : rows.slice(0, RECIPES_SHOWN);

  return (
    <div className={`cook${week.planned.length ? " has-week" : ""}`}>
      <section className="cook-section" aria-labelledby="cook-deals-h">
        <div className="cook-head">
          <h2 id="cook-deals-h">{t("flyers.cook.dealsTitle")}</h2>
          <span className="cook-hint">{t("flyers.cook.dealsHint")}</span>
        </div>
        <div className="cook-deals">
          {dealTiles.map(({ deal, recipeIds, saves }) => {
            const saving = dealSavings(deal);
            const on = picked === deal.id;
            return (
              <button
                key={deal.id}
                type="button"
                className={`cook-deal${on ? " is-picked" : ""}`}
                aria-pressed={on}
                onClick={() => setPicked(on ? null : deal.id)}
              >
                <span className="cook-deal-photo">
                  <DealPhoto deal={deal} fill />
                </span>
                <span className="cook-deal-cost">
                  <span className="cook-deal-price">{localizePrice(deal.price)}</span>
                  {saving?.pct != null && <span className="cook-deal-off">{t("flyers.cook.off", { pct: Math.round(saving.pct * 100) })}</span>}
                </span>
                <span className="cook-deal-name">{dealName(deal)}</span>
                <span className="cook-deal-meta">
                  {deal.store} · <span className="cook-uses">{t("flyers.cook.inRecipes", { count: recipeIds.length })}</span>
                </span>
                {saves > 0 && (
                  <span className="cook-save">
                    {t(deal.unitBasis === "lb" ? "flyers.cook.saveLb" : "flyers.cook.save", { amount: formatMoney(saves) })}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {cook.deals.length > DEALS_SHOWN && (
          <button type="button" className="riso-ing-more-btn cook-more" onClick={() => setMoreDeals((v) => !v)}>
            {moreDeals ? t("flyers.cook.fewerDeals") : t("flyers.cook.moreDeals", { count: cook.deals.length - DEALS_SHOWN })}
          </button>
        )}
      </section>

      {pickedRow && (
        <div className="cook-picked">
          <div className="cook-picked-text">
            <span className="cook-picked-cap">{pickedRow.deal.store}</span>
            <strong>
              {dealName(pickedRow.deal)}, {localizePrice(pickedRow.deal.price)}
            </strong>
            <span>{t("flyers.cook.pickedUses", { count: pickedRow.recipeIds.length })}</span>
          </div>
          <button type="button" className="riso-btn cook-picked-card" onClick={() => onOpenDeal?.(pickedRow.deal)}>
            {t("flyers.cook.dealCard")}
          </button>
        </div>
      )}

      <section className="cook-section" aria-labelledby="cook-recipes-h">
        <div className="cook-head">
          <h2 id="cook-recipes-h">{pickedRow ? t("flyers.cook.waysTitle", { count: rows.length }) : t("flyers.cook.recipesTitle")}</h2>
          {pickedRow ? (
            <button type="button" className="cook-clear" onClick={() => setPicked(null)}>
              {t("flyers.cook.showAll")}
            </button>
          ) : (
            <span className="cook-hint">{t("flyers.cook.recipesHint")}</span>
          )}
        </div>
        <div className="cook-recipes">
          {recipeCards.map((row) => (
            <RecipePhotoCard
              key={row.recipe.id}
              variant="panel"
              className={`cook-card${row.planned ? " is-planned" : ""}`}
              title={row.recipe.title}
              photoUrl={row.recipe.photoUrl}
              caption={cardCaption(isPreparedRecipe(row.recipe) ? "" : recipeSlotCaption(row.recipe), recipeTotalMinutes(row.recipe))}
              example={row.recipe.isExample === true}
              openLabel={t("planner.open", { title: row.recipe.title })}
              onOpen={() => onOpenRecipe?.(row.recipe)}
            >
              <div className="cook-panel">
                <span className="cook-cap">{t("flyers.cook.onSaleOf", { count: row.sales.length, total: row.total })}</span>
                <div className="cook-chips">
                  {row.sales.map((s) => (
                    <button key={s.deal.id} type="button" className="cook-chip" onClick={() => onOpenDeal?.(s.deal)}>
                      <span>{names.name(s.name)}</span> <b>{localizePrice(s.deal.price)}</b>
                    </button>
                  ))}
                </div>
                {row.saves > 0 && <span className="cook-save cook-card-save">{t("flyers.cook.savesAbout", { amount: formatMoney(row.saves) })}</span>}
                <div className="cook-foot">
                  <span className="cook-stores">
                    {row.stores.length === 1 ? t("flyers.cook.allAt", { store: row.stores[0] }) : formatList(row.stores)}
                  </span>
                  <button type="button" className={`riso-btn ${row.planned ? "ink" : "primary"} cook-plan`} onClick={() => onPlan?.(row.recipe)}>
                    {row.planned ? t("flyers.cook.planned") : t("flyers.cook.plan")}
                  </button>
                </div>
              </div>
            </RecipePhotoCard>
          ))}
        </div>
        {!pickedRow && rows.length > RECIPES_SHOWN && (
          <button type="button" className="riso-ing-more-btn cook-more" onClick={() => setMoreRecipes((v) => !v)}>
            {moreRecipes ? t("flyers.cook.fewerRecipes") : t("flyers.cook.moreRecipes", { count: rows.length - RECIPES_SHOWN })}
          </button>
        )}
      </section>

      {week.planned.length > 0 && (
        <div className="cook-week" role="status">
          <strong>{t("flyers.cook.weekTitle")}</strong>
          <span className="cook-week-text">
            {t("flyers.cook.weekPlanned", { count: week.planned.length })} · {t("flyers.cook.weekSales", { count: week.saleCount, stores: formatList(week.stores) })}
            {week.saves > 0 && (
              <>
                {" · "}
                <b className="cook-week-save">{t("flyers.cook.weekSaves", { amount: formatMoney(week.saves) })}</b>
              </>
            )}
          </span>
          <button type="button" className="riso-btn cook-week-btn" onClick={() => onOpenGrocery?.()}>
            {t("flyers.cook.openList")}
          </button>
        </div>
      )}
    </div>
  );
}
