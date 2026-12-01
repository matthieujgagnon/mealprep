// "Compare stores" on the grocery list: the list priced at every store, one
// card per store side by side (they swipe sideways on a phone). Every card has
// the same fixed-height rows in the same order (photo | name + amount | price +
// unit price), so an item lines up across stores. The prices come from
// lib/storeCompare.js: a green dot is this week's sale, a dashed underline is
// Quebec's average (an estimate), no mark is the last flyer price seen there;
// tapping a price says which. The cheapest store for an item has its price in
// green; the cheapest store overall is outlined in green, first.
// Design: the "Store compare" mockup Matt approved (Nov 30 2026).
import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { compareStores } from "../lib/storeCompare.js";
import { colorOfStore, readStoreColors, textOn } from "../lib/storeColors.js";
import { displayQuantity } from "../lib/groceryQuantity.js";
import { capitalize, formatAmount } from "../lib/groceryList.js";
import { DealPhoto } from "./FlyerDeals.jsx";
import { t } from "../i18n/index.js";
import { formatMoney, formatMonthDay } from "../i18n/format.js";

// The earlier flyer prices and Quebec's averages, fetched once per visit.
let cached = null;
export function useComparePrices() {
  const [prices, setPrices] = useState(cached);
  useEffect(() => {
    if (cached) return;
    let live = true;
    api
      .getComparePrices()
      .then((p) => {
        cached = p;
        if (live) setPrices(p);
      })
      .catch(() => live && setPrices({ lastSeen: [], quebec: [] }));
    return () => {
      live = false;
    };
  }, []);
  return prices;
}

// The amount under a name: the one you typed, else the recipes' amount
// ("1 kg", "500 g"), the same one the price is counted from.
function sizeOf(item) {
  if (item.customQuantity) return displayQuantity(item);
  return formatAmount(item.parts) || displayQuantity(item);
}

function unitText(unit) {
  if (!unit) return "";
  if (unit.per === "100g") return t("grocery.compare.per100g", { price: formatMoney(unit.value) });
  if (unit.per === "L") return t("grocery.compare.perL", { price: formatMoney(unit.value) });
  return t("grocery.compare.each", { price: formatMoney(unit.value) });
}

function sourceText(row) {
  if (row.kind === "sale") return t("grocery.compare.sourceSale");
  if (row.kind === "est") return t("grocery.compare.sourceEst");
  const seen = row.product?.seenOn;
  return seen ? t("grocery.compare.sourceLast", { date: formatMonthDay(new Date(`${seen}T12:00:00`)) }) : "";
}

function PriceCell({ row, low }) {
  const [open, setOpen] = useState(false);
  if (row.cost == null) {
    return (
      <div className="riso-compare-price none" aria-label={t("grocery.compare.noPrice")}>
        <b>—</b>
      </div>
    );
  }
  const cls = ["riso-compare-price", row.kind, low ? "low" : ""].filter(Boolean).join(" ");
  return (
    <button type="button" className={cls} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
      <b>{formatMoney(row.cost)}</b>
      <small>{open ? sourceText(row) : unitText(row.unit)}</small>
    </button>
  );
}

// items: the shopping list's items; deals: this week's deals still running
// (the list's own, from useDeals).
export function StoreCompare({ items, deals }) {
  const prices = useComparePrices();
  const colors = useMemo(readStoreColors, []);

  const list = useMemo(
    () => items.map((i) => ({ key: i.key, name: i.name, label: capitalize(i.label ?? i.name), size: sizeOf(i), parts: i.parts })),
    [items],
  );
  const result = useMemo(
    () => (prices ? compareStores(list, { deals, lastSeen: prices.lastSeen, quebec: prices.quebec }) : null),
    [list, prices, deals],
  );

  if (!result) {
    return (
      <div className="riso-grocery-loading" aria-busy="true" aria-label={t("grocery.loading")}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="riso-grocery-loading-row" />
        ))}
      </div>
    );
  }
  if (result.stores.length === 0) return <p className="riso-empty">{t("grocery.compare.noStores")}</p>;

  const bestTotal = result.stores.find((s) => s.store === result.best)?.total;
  return (
    <div className="riso-compare">
      <div className="riso-compare-key">
        <span>
          <i className="sale" />
          {t("grocery.compare.keySale")}
        </span>
        <span>
          <i className="est" />
          {t("grocery.compare.keyEst")}
        </span>
        <span className="low">{t("grocery.compare.keyLow")}</span>
      </div>
      <div className="riso-compare-scroller" tabIndex={0} aria-label={t("grocery.compare.aria")}>
        <div className="riso-compare-stores">
          {result.stores.map((s) => {
            const best = s.store === result.best;
            const color = colorOfStore(colors, s.store);
            return (
              <section key={s.store} className={`riso-compare-store${best ? " best" : ""}`} data-store={s.store}>
                <header className="riso-compare-head">
                  <span className="riso-compare-logo" style={{ background: color, color: textOn(color) }} aria-hidden="true">
                    {s.store.slice(0, 1).toUpperCase()}
                  </span>
                  <b className="riso-compare-name">{s.store}</b>
                  {best ? (
                    <span className="riso-compare-pill">{t("grocery.compare.cheapest")}</span>
                  ) : bestTotal != null && s.priced === result.stores[0].priced && s.total > bestTotal ? (
                    <span className="riso-compare-pill more">+{formatMoney(s.total - bestTotal)}</span>
                  ) : null}
                </header>
                {s.rows.map((row, i) => {
                  const item = list[i];
                  return (
                    <div key={row.key} className="riso-compare-row">
                      <DealPhoto deal={row.product || { item: item.name }} size={46} />
                      <div className="riso-compare-text">
                        <b>{item.label}</b>
                        {item.size && <span>{item.size}</span>}
                      </div>
                      <PriceCell row={row} low={row.cost != null && result.lows.get(row.key) === row.cost} />
                    </div>
                  );
                })}
                <footer className="riso-compare-foot">
                  <span>
                    {s.priced === list.length
                      ? t("grocery.compare.items", { count: list.length })
                      : t("grocery.compare.priced", { count: s.priced, total: list.length })}
                  </span>
                  <b>{formatMoney(s.total)}</b>
                </footer>
              </section>
            );
          })}
        </div>
      </div>
      <p className="riso-compare-note">{t("grocery.compare.note")}</p>
    </div>
  );
}
