import { useRef, useState } from "react";
import { dealVerdict } from "../lib/flyerIngredients.js";
import { findDealsFor } from "../lib/similarRecipes.js";
import { lowestProteinPrice, proteinCuts, proteinPicks, proteinProduct, proteinRows, recipesUsingProtein } from "../lib/proteins.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { DealPhoto } from "./FlyerDeals.jsx";
import { DealDetailHost } from "./SaleTag.jsx";
import { Popup } from "./RisoControls.jsx";
import { t } from "../i18n/index.js";

// Tofu's mark: a drawn block (its emoji, ⬜, read as a broken picture).
function TofuIcon({ size = 20 }) {
  return (
    <svg className="riso-protein-tofu" width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
      <path d="M3 8l8-4 8 4v7l-8 4-8-4z" fill="#fffdf8" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M3 8l8 4 8-4M11 12v7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

// A kind's mark: its emoji, or tofu's drawn block.
function ProteinMark({ protein, size }) {
  if (protein.id === "tofu") return <TofuIcon size={size} />;
  return <span aria-hidden="true">{protein.emoji}</span>;
}

// What a product's photo falls back to: the striped paper with the kind's mark.
const photoMark = (protein, size) => (protein.id === "tofu" ? <TofuIcon size={size} /> : protein.emoji);

// One of the three biggest savings: the best buy's photo with its % off on a
// sticker, the kind and store, the product and its price. The first (the
// biggest saving of all) gets the green shadow. Tapping it opens the kind.
function PickTile({ row, best, onOpen }) {
  const facts = proteinProduct(row.best);
  return (
    <li>
      <button
        type="button"
        className={`riso-protein-pick${best ? " best" : ""}`}
        onClick={onOpen}
        aria-label={t("proteins.pickLabel", { kind: row.protein.label, name: facts.name, store: facts.store, price: `${facts.amount}${facts.unit}`, off: facts.off || "" })}
      >
        <span className="riso-protein-pick-photo">
          <DealPhoto deal={row.best} fill emoji={photoMark(row.protein, 40)} />
          {facts.off && <span className="riso-protein-pick-off">{facts.off}</span>}
        </span>
        <span className="riso-protein-pick-body">
          <span className="riso-protein-pick-kicker">
            {row.protein.label} · {facts.store}
          </span>
          <span className="riso-protein-pick-name">{facts.name}</span>
          <span className="riso-protein-pick-price">
            {facts.amount}
            {facts.unit && <small>{facts.unit}</small>}
          </span>
        </span>
      </button>
    </li>
  );
}

// One product in a kind's pop-up, as a card like the three pictures (Matt,
// Dec 17 2026: cards suit main proteins better than rows): the photo with its
// % off on a sticker, the store, the name, the regular price and end day, the
// price, then its own list button. The card opens the deal card; the first
// (the best buy) gets the green shadow.
function ProductCard({ deal, protein, best, listed, busy, onOpen, onToggleList }) {
  const facts = proteinProduct(deal);
  const verdict = facts.off ? null : dealVerdict(deal);
  const sub = [facts.regular && t("proteins.regular", { price: facts.regular }), facts.ends && t("proteins.ends", { when: facts.ends })]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className={`riso-protein-product${best ? " best" : ""}`}>
      <button type="button" className="riso-protein-product-open" onClick={onOpen}>
        <span className="riso-protein-product-photo">
          <DealPhoto deal={deal} fill emoji={photoMark(protein, 36)} />
          {facts.off && <span className="riso-protein-off">{facts.off}</span>}
        </span>
        <span className="riso-protein-product-text">
          <span className="riso-protein-product-store">{facts.store}</span>
          <span className="riso-protein-product-name">{facts.name}</span>
          {sub && <span className="riso-protein-product-sub">{sub}</span>}
          <span className="riso-protein-product-price">
            {facts.amount}
            {facts.unit && <small>{facts.unit}</small>}
          </span>
          {verdict && <span className="riso-protein-unsure">{verdict.label}</span>}
        </span>
      </button>
      <button
        type="button"
        className={`riso-protein-list-btn${listed ? " listed" : ""}`}
        aria-busy={busy}
        aria-pressed={listed}
        aria-label={listed ? t("proteins.onListAria", { name: facts.name }) : t("proteins.addAria", { name: facts.name })}
        onClick={onToggleList}
      >
        {listed ? t("proteins.onList") : t("proteins.addShort")}
      </button>
    </li>
  );
}

// Home's "Proteins on sale" (Matt's pick B, Dec 13 2026; mockup "Cookbook |
// Protein Deals"): this week's three biggest savings as pictures, then a chip
// for every other kind with something on the flyers (see proteinPicks). A
// picture or a chip opens that kind in the shared Popup (a bottom sheet on a
// phone): every product as a row, best buy first, each with its own + List
// (the shared toggle, Undo toast included). Tapping a row opens the deal card
// every other sale opens (DealDetailHost); closing it comes back to the kind.
// At the bottom: the recipes that use it (Recipes with that protein's filter
// on) and Flyers.
//
// While the deals load the card shows quiet placeholder tiles; with none loaded, or
// none that are proteins, or the load failed (with Try again), it says so in one
// line.
export function ProteinsOnSale({
  deals,
  loaded = true,
  failed = false,
  onRetry,
  recipes = [],
  onNavigate,
  onFindProtein,
  onOpenFlyer,
  isOnGroceryList = () => false,
  onToggleOnList,
}) {
  const isPhone = useIsPhone();
  const [openId, setOpenId] = useState(null);
  const [dealId, setDealId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [retrying, setRetrying] = useState(false);
  const busyRef = useRef(false);
  const rows = proteinRows(deals);
  const { picks, rest } = proteinPicks(rows);

  const opened = rows.find((r) => r.protein.id === openId) || null;
  const openDeal = opened?.products.find((d) => d.id === dealId) || null;
  const using = opened ? recipesUsingProtein(recipes, opened.protein) : [];

  function open(id) {
    setOpenId(id);
    setDealId(null);
  }
  function close() {
    setOpenId(null);
    setDealId(null);
  }

  // The name a product is on the list under: the one it shows, or its English one
  // (put there before the language changed).
  const listedName = (facts) => [facts.name, facts.english].find((n) => isOnGroceryList(n)) || null;

  // One save at a time: a second tap while the first is still saving is ignored,
  // so two quick taps can't add twice or race an add with a removal.
  async function toggleOnList(deal) {
    if (busyRef.current) return;
    const facts = proteinProduct(deal);
    busyRef.current = true;
    setBusyId(deal.id);
    try {
      await onToggleOnList?.(listedName(facts) || facts.name, { dealId: deal.id });
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }

  async function retry() {
    if (retrying) return;
    setRetrying(true);
    try {
      await onRetry?.();
    } finally {
      setRetrying(false);
    }
  }

  const empty = rows.length === 0;
  const loading = !loaded && deals.length === 0;
  const loadFailed = loaded && failed && deals.length === 0;
  const kindName = (r) => t(`proteins.useName.${r.protein.id}`);

  return (
    <section className="riso-home-mini riso-home-proteins" aria-label={t("proteins.label")}>
      <div className="riso-home-mini-header">
        <h3>{t("proteins.title")}</h3>
        <button type="button" className="riso-home-mini-link" onClick={() => onNavigate("flyers")}>
          {t("proteins.flyersLink")}
        </button>
      </div>
      {loading && (
        <div className="riso-protein-skeleton" role="status" aria-busy="true" aria-label={t("proteins.loading")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="riso-protein-pick skeleton" />
          ))}
        </div>
      )}
      {loadFailed && (
        <div className="riso-protein-note" role="status">
          <p className="riso-empty-note">{t("proteins.loadFailed")}</p>
          <button type="button" className="riso-protein-retry" aria-busy={retrying} onClick={retry}>
            {t("proteins.tryAgain")}
          </button>
        </div>
      )}
      {loaded && !loadFailed && empty && (
        <p className="riso-empty-note" role="status">
          {deals.length === 0 ? t("proteins.noDeals") : t("proteins.noneOnSale")}
        </p>
      )}
      {picks.length > 0 && (
        <>
          <p className="riso-protein-cap">{t("proteins.picksCap", { count: picks.length })}</p>
          <ul className="riso-protein-picks">
            {picks.map((r, i) => (
              <PickTile key={r.protein.id} row={r} best={i === 0} onOpen={() => open(r.protein.id)} />
            ))}
          </ul>
        </>
      )}
      {rest.length > 0 && (
        <>
          {picks.length > 0 && <p className="riso-protein-cap">{t("proteins.alsoCap")}</p>}
          <ul className="riso-protein-chips">
            {rest.map((r) => (
              <li key={r.protein.id}>
                <button
                  type="button"
                  className="riso-protein-chip"
                  onClick={() => open(r.protein.id)}
                  aria-label={t("proteins.chipLabel", { kind: r.protein.label, price: lowestProteinPrice(r), count: r.products.length })}
                >
                  <ProteinMark protein={r.protein} size={18} />
                  <span className="riso-protein-chip-text">
                    <span className="riso-protein-chip-kind">{r.protein.label}</span>
                    <span className="riso-protein-chip-price">{t("proteins.from", { price: lowestProteinPrice(r) })}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="riso-home-mini-spacer" />

      {opened && openDeal && (
        <DealDetailHost
          key={openDeal.id}
          deal={openDeal}
          others={findDealsFor(proteinProduct(openDeal).english, deals).filter((d) => d.id !== openDeal.id)}
          listed={!!listedName(proteinProduct(openDeal))}
          onList={() => toggleOnList(openDeal)}
          onOpenCirculaires={onOpenFlyer}
          onClose={() => setDealId(null)}
        />
      )}
      {opened && !openDeal && (
        <Popup label={t("proteins.sheetTitle", { kind: opened.protein.label })} onClose={close} isPhone={isPhone}>
          <div className="riso-protein-sheet">
            <p className="riso-protein-cap">
              {opened.status === "deal"
                ? t("proteins.sheetCap", { count: opened.products.length })
                : t("proteins.sheetCapUnsure", { count: opened.products.length })}
            </p>
            <h2 className="riso-protein-sheet-title">
              <ProteinMark protein={opened.protein} size={24} />
              {t("proteins.sheetTitle", { kind: opened.protein.label })}
            </h2>
            {proteinCuts(opened.products, opened.protein.id).map((cut) => (
              <section key={cut.id} className="riso-protein-cut" aria-label={cut.label || undefined}>
                {cut.label && (
                  <h3 className="riso-protein-cut-title">
                    {cut.label} <span>{cut.products.length}</span>
                  </h3>
                )}
                <ul className="riso-protein-products">
                  {cut.products.map((deal) => (
                    <ProductCard
                      key={deal.id}
                      deal={deal}
                      protein={opened.protein}
                      best={deal.id === opened.products[0]?.id && opened.status === "deal"}
                      listed={!!listedName(proteinProduct(deal))}
                      busy={busyId === deal.id}
                      onOpen={() => setDealId(deal.id)}
                      onToggleList={() => toggleOnList(deal)}
                    />
                  ))}
                </ul>
              </section>
            ))}
            <div className="riso-protein-sheet-foot">
              {using.length > 0 ? (
                <button type="button" className="riso-protein-link" onClick={() => {
                    const id = opened.protein.id;
                    close();
                    onFindProtein?.(id);
                  }}>
                  {t("proteins.seeRecipes", { count: using.length, name: kindName(opened) })}
                </button>
              ) : (
                <p role="status">{t("proteins.barNone", { name: t(`proteins.useNameNone.${opened.protein.id}`) })}</p>
              )}
              <button
                type="button"
                className="riso-protein-link"
                onClick={() => {
                  close();
                  onNavigate("flyers");
                }}
              >
                {t("proteins.allInFlyers")}
              </button>
            </div>
          </div>
        </Popup>
      )}
    </section>
  );
}
