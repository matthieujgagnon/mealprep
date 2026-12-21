// "Compare stores" on the grocery list: the list priced at every store, one
// card per store side by side (they swipe sideways on a phone). Every card has
// the same fixed-height rows in the same order (photo | name + amount | price +
// unit price), so an item lines up across stores. The prices come from
// lib/storeCompare.js: a green dot is this week's sale, a dashed underline is
// Quebec's average (an estimate), no mark is the last flyer price seen there;
// tapping a price says which. Tapping an item (its photo and name) opens that
// store's deal card, the shared one (DealDetailHost), with the same item at
// the other stores one tap away; an item priced only by Quebec's average has
// no deal behind it and isn't a button (Matt, Dec 20 2026). The cheapest store for an item has its price in
// green; the cheapest store overall is outlined in green, first.
// Design: the "Store compare" mockup Matt approved (Nov 30 2026).
// Over the cards, StoreSplit: the stores you'll go to, the cheapest single
// store and the cheapest split (the "Split Stores" mockup, Dec 1 2026); the
// cards then show only the stores you ticked.
import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { compareStores, loadSplitPrefs, saveSplitPrefs, splitStores } from "../lib/storeCompare.js";
import { StoreSplit } from "./StoreSplit.jsx";
import { colorOfStore, readStoreColors, textOn } from "../lib/storeColors.js";
import { displayQuantity } from "../lib/groceryQuantity.js";
import { capitalize, formatAmount } from "../lib/groceryList.js";
import { DealPhoto } from "./FlyerDeals.jsx";
import { DealDetailHost } from "./SaleTag.jsx";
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

// An item's photo and name. A button that opens its deal card when this
// store's price is a flyer deal (this week's sale or the last one seen).
function ItemCell({ row, item, onOpen }) {
  const body = (
    <>
      <DealPhoto deal={row.product || { item: item.name }} size={46} />
      <span className="riso-compare-text">
        <b>{item.label}</b>
        {item.size && <span>{item.size}</span>}
      </span>
    </>
  );
  if (row.product?.id == null || row.kind === "est") return <div className="riso-compare-open">{body}</div>;
  return (
    <button type="button" className="riso-compare-open" onClick={onOpen} aria-label={t("grocery.compare.openDeal", { name: item.label, store: row.product.store })}>
      {body}
    </button>
  );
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

// The split rules (stores you skip, most stops, the minimum an extra stop
// saves), kept in this browser and shared by every Compare on the page.
let splitPrefs = null;
const prefListeners = new Set();
export function useSplitPrefs() {
  const [prefs, setPrefs] = useState(() => (splitPrefs ??= loadSplitPrefs()));
  useEffect(() => {
    prefListeners.add(setPrefs);
    return () => prefListeners.delete(setPrefs);
  }, []);
  const update = (next) => {
    splitPrefs = next;
    saveSplitPrefs(next);
    for (const fn of prefListeners) fn(next);
  };
  return [prefs, update];
}

// The list as Compare prices it: { key, core, name, label, size, parts }.
export function compareItems(items) {
  return items.map((i) => ({ key: i.key, core: i.core, name: i.name, label: capitalize(i.label ?? i.name), size: sizeOf(i), parts: i.parts }));
}

// The list's cheapest split for the grocery list's Cost and savings section: null
// until the prices are in, else splitStores' answer, with `compared` (what
// compareStores returned) and `list` (the items as priced, for "Use this split").
export function useStoreSplit(items, deals) {
  const prices = useComparePrices();
  const [prefs] = useSplitPrefs();
  const list = useMemo(() => compareItems(items), [items]);
  return useMemo(() => {
    if (!prices || list.length === 0) return null;
    const result = compareStores(list, { deals, lastSeen: prices.lastSeen, quebec: prices.quebec });
    const split = splitStores(list, result, prefs);
    return split && { ...split, compared: result, list };
  }, [list, prices, deals, prefs]);
}

// items: the shopping list's items; deals: this week's deals still running
// (the list's own, from useDeals). onUseSplit(split, list): "Use this split"
// (a promise; no button without it).
// `storeOf(item)` is the store an item is filed under on the list and
// `onBuyAt(item, store)` moves it there, for the deal card's list button.
export function StoreCompare({ items, deals, onUseSplit, storeOf, onBuyAt }) {
  const prices = useComparePrices();
  const colors = useMemo(readStoreColors, []);
  const [prefs, setPrefs] = useSplitPrefs();
  const [using, setUsing] = useState(false);
  const [openDeal, setOpenDeal] = useState(null);

  const list = useMemo(() => compareItems(items), [items]);
  const result = useMemo(
    () => (prices ? compareStores(list, { deals, lastSeen: prices.lastSeen, quebec: prices.quebec }) : null),
    [list, prices, deals],
  );
  const split = useMemo(() => (result ? splitStores(list, result, prefs) : null), [list, result, prefs]);
  const labels = useMemo(() => new Map(list.map((i) => [i.key, i.label])), [list]);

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
  const shown = result.stores.filter((s) => !prefs.skip.includes(s.store));
  const takeSplit =
    onUseSplit &&
    (async () => {
      setUsing(true);
      try {
        await onUseSplit(split.split, list);
      } finally {
        setUsing(false);
      }
    });
  return (
    <div className="riso-compare">
      <StoreSplit
        stores={result.stores.map((s) => s.store)}
        split={split}
        prefs={prefs}
        onPrefs={setPrefs}
        labelOf={(key) => labels.get(key) ?? key}
        onUse={takeSplit}
        using={using}
      />
      {shown.length > 0 && <h3 className="riso-split-every">{t("grocery.compare.split.everyStore")}</h3>}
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
          {shown.map((s) => {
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
                      <ItemCell
                        row={row}
                        item={item}
                        onOpen={() =>
                          setOpenDeal({
                            item,
                            deal: row.product,
                            others: result.stores.map((o) => o.rows[i]?.product).filter((d) => d?.id != null && d.id !== row.product.id),
                          })
                        }
                      />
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
      {openDeal && (
        <DealDetailHost
          deal={openDeal.deal}
          others={openDeal.others}
          listedAt={storeOf ? storeOf(openDeal.item) : undefined}
          onList={onBuyAt ? (d) => onBuyAt(openDeal.item, d.store) : undefined}
          onClose={() => setOpenDeal(null)}
        />
      )}
    </div>
  );
}
