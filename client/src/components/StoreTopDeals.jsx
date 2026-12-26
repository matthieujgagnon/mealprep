import { DealPhoto, StoreMark, shelfPrice } from "./FlyerDeals.jsx";
import { ListMark } from "./RisoPills.jsx";
import { readStoreColors } from "../lib/storeColors.js";
import { formatMoney, formatNumber, formatShortDay } from "../i18n/format.js";
import { t } from "../i18n/index.js";

// "5 best discounts per store", at the top of Flyers' This week's deals (rules
// in lib/storeTopDeals.js). One card per store: its biggest discount large, the
// next four as rows. Cards sit side by side on a computer; on a phone they are
// one row you swipe. A product's photo or name opens the deal card; its button
// puts it on the grocery list under that store, and again takes it off.
//   rows       - storeTopDeals(...)
//   isListedAt(g, store), onList(g, deal), onOpenDeal(deal) - FlyerDeals' own
//   onSeeAll(store) - every deal of that store, in All deals below
export function StoreTopDeals({ rows, isListedAt, onList, onOpenDeal, onSeeAll }) {
  if (rows.length === 0) return null;
  const colors = readStoreColors();
  const off = (d) => t("flyers.top.off", { pct: Math.round(d.pct * 100) });
  const listLabel = (d, on) => t(on ? "flyers.takeOff" : "flyers.addAt", { name: d.name, store: d.deal.store });

  return (
    <section className="riso-top" aria-labelledby="riso-top-title">
      <div className="riso-top-head">
        <h3 id="riso-top-title" className="riso-top-title">{t("flyers.top.title")}</h3>
        <span className="riso-top-note">{t("flyers.top.note")}</span>
      </div>
      <div className="riso-top-stores">
        {rows.map(({ store, total, endsOn, deals }) => {
          const [first, ...rest] = deals;
          const firstPrice = shelfPrice(first.deal);
          const firstOn = isListedAt(first.g, store);
          return (
            <article key={store} className="riso-top-store" aria-label={store}>
              <header className="riso-top-store-head">
                <StoreMark name={store} colors={colors} />
                <h4>{store}</h4>
                {endsOn && <span>{t("flyers.top.ends", { date: formatShortDay(new Date(`${endsOn}T12:00:00`)) })}</span>}
              </header>
              <button type="button" className="riso-top-photo" onClick={() => onOpenDeal(first.deal)} aria-label={t("flyers.top.open", { name: first.name })}>
                <DealPhoto deal={first.deal} fill />
                <span className="riso-sticker yellow">{off(first)}</span>
              </button>
              <div className="riso-top-first">
                <button type="button" className="riso-top-text" onClick={() => onOpenDeal(first.deal)}>
                  <span className="riso-top-name">{first.name}</span>
                  <span className="riso-top-price">
                    <b>{firstPrice.main}</b> {firstPrice.unit}
                  </span>
                  <span className="riso-top-was">
                    {t(first.basis === "regular" ? "flyers.top.regular" : "flyers.top.usual", { price: formatMoney(first.was) })}
                  </span>
                </button>
                <button
                  type="button"
                  className={`riso-top-add${firstOn ? " on" : ""}`}
                  aria-pressed={firstOn}
                  aria-label={listLabel(first, firstOn)}
                  onClick={() => onList(first.g, first.deal)}
                >
                  {firstOn ? (
                    <>
                      <ListMark on /> {t("flyers.top.onList")}
                    </>
                  ) : (
                    t("flyers.plusList")
                  )}
                </button>
              </div>
              {rest.length > 0 && (
                <ul className="riso-top-rows">
                  {rest.map((d) => {
                    const price = shelfPrice(d.deal);
                    const on = isListedAt(d.g, store);
                    return (
                      <li key={d.deal.id}>
                        <button type="button" className="riso-top-row" onClick={() => onOpenDeal(d.deal)}>
                          <DealPhoto deal={d.deal} size={48} />
                          <span className="riso-top-row-text">
                            <span className="riso-top-name">{d.name}</span>
                            <span className="riso-pill tone-yellow riso-top-off">{off(d)}</span>
                          </span>
                          <span className="riso-top-row-price">
                            <b>{price.main}</b>
                            {price.unit && <span>{price.unit}</span>}
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`riso-top-mark${on ? " on" : ""}`}
                          aria-pressed={on}
                          aria-label={listLabel(d, on)}
                          onClick={() => onList(d.g, d.deal)}
                        >
                          <ListMark on={on} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <button type="button" className="riso-top-all" onClick={() => onSeeAll(store)}>
                {t("flyers.top.seeAll", { count: total, n: formatNumber(total), store })}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
