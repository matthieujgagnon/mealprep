import { useEffect, useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { captionTime } from "../lib/photoCard.js";
import { whenLabel } from "../lib/friendsWhen.js";
import { RecipePhotoCard } from "./RecipePhotoCard.jsx";

// A friend group's shelf, on Recipes' From friends tab (its chip): what the members shared, each
// as the same photo card. Nothing is in your account until you take it:
//   Plan it      your own copy, kept off the Recipes page (onShelf), then the slot picker. After
//                cooking it, the finished view asks "Did you like it?" (CookedView.jsx).
//   + Cookbook   your own copy, straight into the Cookbook.
// Tapping a card opens your copy if you have one (taking one for Plan it if not); your own
// shared recipe opens as itself. Server: routes/groups.js.
export function GroupShelf({ group, recipes, onTaken, onPlan, onOpenRecipe, onToast }) {
  const [shelf, setShelf] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    let live = true;
    setShelf(null);
    api
      .groupShelf(group.id)
      .then((list) => live && setShelf(list))
      .catch(() => live && setShelf([]));
    return () => {
      live = false;
    };
  }, [group.id]);

  async function take(card, toCookbook) {
    setBusy(card.id);
    try {
      const { recipe } = await api.takeFromShelf(group.id, card.id, toCookbook);
      onTaken(recipe);
      setShelf((list) => list.map((c) => (c.id === card.id ? { ...c, copy: { id: recipe.id, inCookbook: recipe.inCookbook, onShelf: recipe.onShelf } } : c)));
      return recipe;
    } catch {
      onToast?.(t("sharing.groups.takeFailed"));
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function open(card, rect) {
    if (card.mine) return onOpenRecipe(card.ownRecipeId, rect);
    if (card.copy && recipes.some((r) => r.id === card.copy.id)) return onOpenRecipe(card.copy.id, rect);
    const recipe = await take(card, false);
    if (recipe) onOpenRecipe(recipe, rect);
  }
  async function planIt(card) {
    const recipe = card.copy && recipes.find((r) => r.id === card.copy.id);
    onPlan(recipe || (await take(card, false)));
  }
  async function keep(card) {
    const recipe = await take(card, true);
    if (recipe) onToast?.(t("recipeCard.moveNote.cookbook"));
  }

  if (shelf === null) return <p className="riso-recipes-empty">{t("sharing.loading")}</p>;
  return (
    <>
      <p className="group-shelf-intro">{t("sharing.groups.shelfIntro")}</p>
      {shelf.length === 0 ? (
        <p className="riso-recipes-empty">{t("sharing.groups.shelfEmpty", { group: group.name })}</p>
      ) : (
        <div className="rv2-grid">
          {shelf.map((card) => {
            const time = captionTime((card.recipe.prepTimeMinutes || 0) + (card.recipe.cookTimeMinutes || 0));
            const kept = card.copy?.inCookbook;
            return (
              <div key={card.id} className="rv2-friend-card group-shelf-card">
                <RecipePhotoCard
                  variant="grid"
                  title={card.recipe.title}
                  photoUrl={card.recipe.photoUrl}
                  prepared={card.recipe.isPrepared}
                  openLabel={t("planner.open", { title: card.recipe.title })}
                  onOpen={(rect) => open(card, rect)}
                  caption={<span className="rpc-cap-left">{time && <span className="rpc-cap-time">{time}</span>}</span>}
                />
                <span className="rv2-friend-from">{card.mine ? t("sharing.groups.shelfYours") : t("sharing.groups.shelfFrom", { name: card.from || t("sharing.someone") })}</span>
                {/* Who cooked it (the Friends page's rule: only members whose cooking shows, only on your own recipe). */}
                {card.cookedBy?.length > 0 && (
                  <span className="group-shelf-cooked">{t("sharing.hub.cookedBy", { names: card.cookedBy.map((c) => c.name || t("sharing.someone")).join(", ") })}</span>
                )}
                {card.iCookedAt && <span className="group-shelf-cooked">{t("sharing.hub.youCooked", { date: whenLabel(card.iCookedAt) })}</span>}
                {!card.mine &&
                  (kept ? (
                    <span className="group-shelf-kept">{t("sharing.groups.inCookbook")}</span>
                  ) : (
                    <div className="group-shelf-actions">
                      <button type="button" className="rv2-friend-add primary" disabled={busy === card.id} onClick={() => planIt(card)}>
                        {t("sharing.groups.planIt")}
                      </button>
                      <button type="button" className="rv2-friend-add" disabled={busy === card.id} onClick={() => keep(card)}>
                        {t("sharing.addToCookbook")}
                      </button>
                    </div>
                  ))}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
