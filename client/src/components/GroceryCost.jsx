// "Cost and savings": the one place on the grocery list that talks about money,
// under the list (design: "Cookbook | Grocery Just a List", Matt, Dec 18 2026).
// The list above it is only a list. Three cards:
//   Estimated total - the list bought the cheapest way at your stores (the split
//                     when there is one, else the cheapest single store), from
//                     lib/storeCompare.js: sale price, last seen, or Quebec's
//                     average (an estimate)
//   Sale savings    - what the list's sales save (lib/savings.js), saved so far,
//                     and the soonest sale to end, in pink (hurry)
//   Where to shop   - one store against the split, as bars, with "Use this split"
//                     when the list isn't filed that way yet; "See every store"
//                     opens the full comparison
import { t } from "../i18n/index.js";
import { formatMoney } from "../i18n/format.js";

const join = (stores) => stores.join(" + ");

function TotalCard({ split, count }) {
  const plan = split?.split;
  const single = split?.single;
  if (!single) {
    return (
      <section className="riso-cost-card">
        <div className="riso-eyebrow">{t("grocery.cost.totalEyebrow")}</div>
        <p className="riso-cost-copy">{t("grocery.cost.noTotal")}</p>
      </section>
    );
  }
  const total = plan ? plan.total : single.total;
  const priced = plan ? plan.priced : single.priced;
  const rows = plan
    ? plan.stores.flatMap((s) => s.rows)
    : (split.compared?.stores.find((s) => s.store === single.store)?.rows || []).filter((r) => r.cost != null);
  const kinds = { sale: 0, last: 0, est: 0 };
  for (const r of rows) if (r.kind in kinds) kinds[r.kind] += 1;
  const missing = count - priced;
  return (
    <section className="riso-cost-card" data-cost="total">
      <div className="riso-eyebrow">{t("grocery.cost.totalEyebrow")}</div>
      <div className="riso-cost-amount">{formatMoney(total)}</div>
      <p className="riso-cost-copy">
        {missing > 0 ? t("grocery.cost.somePriced", { priced, count }) : t("grocery.cost.allPriced", { count })}
        {missing > 0 && ` ${t("grocery.cost.noPrice", { count: missing })}`}
      </p>
      <p className="riso-cost-kinds">{t("grocery.cost.kinds", kinds)}</p>
    </section>
  );
}

function SavingsCard({ savings, endingSoon }) {
  const { total, saved, count } = savings;
  const pct = total > 0 ? Math.min(100, Math.round((saved / total) * 100)) : 0;
  return (
    <section className="riso-cost-card savings" data-cost="savings">
      <div className="riso-eyebrow">{t("grocery.cost.savingsEyebrow")}</div>
      {total > 0 ? (
        <>
          <div className="riso-cost-amount">{formatMoney(total)}</div>
          <p className="riso-cost-copy">{t("grocery.savingsWhy", { count })}</p>
          <div className="riso-cost-track" role="img" aria-label={t("grocery.savingsBarAria", { saved: formatMoney(saved), total: formatMoney(total) })}>
            <div style={{ width: `${pct}%` }} />
          </div>
          <div className="riso-cost-foot">
            <b>{t("grocery.savingsSoFar", { amount: formatMoney(saved) })}</b>
            {endingSoon && <span className="riso-cost-hurry">{t("grocery.cost.endsSoon", endingSoon)}</span>}
          </div>
        </>
      ) : (
        <p className="riso-cost-copy">{t("grocery.cost.noSavings")}</p>
      )}
    </section>
  );
}

function ShopCard({ split, nudge, onUseSplit, onSeeAll }) {
  const single = split.single;
  const plan = split.split;
  // A single store only stands beside the split when it prices as many items: "All at IGA" for
  // half the list would look cheap and isn't.
  const need = plan ? plan.priced : single.priced;
  const full = [single, ...single.others].filter((s) => s.priced === need);
  const bars = [
    ...full.map((s) => ({ key: s.store, label: t("grocery.cost.allAt", { store: s.store }), total: s.total, best: !plan && s === single })),
    ...(plan ? [{ key: "split", label: t("grocery.cost.splitRow", { stores: join(plan.stores.map((s) => s.store)) }), total: plan.total, best: true }] : []),
  ];
  const top = Math.max(...bars.map((b) => b.total), 0.01);
  const stores = plan ? join(plan.stores.map((s) => s.store)) : "";
  return (
    <section className="riso-cost-card wide" data-cost="shop">
      <div className="riso-cost-head">
        <div className="riso-eyebrow">{t("grocery.cost.shopEyebrow")}</div>
        <button type="button" className="riso-cost-link" onClick={onSeeAll}>
          {t("grocery.cost.seeAll")} ›
        </button>
      </div>
      <ul className="riso-cost-bars">
        {bars.map((b) => (
          <li key={b.key} className={b.best ? "best" : ""}>
            <span className="riso-cost-bar-name">{b.label}</span>
            <span className="riso-cost-bar-track" aria-hidden="true">
              <span style={{ width: `${Math.max(4, Math.round((b.total / top) * 100))}%` }} />
            </span>
            <b className="riso-cost-bar-total">{formatMoney(b.total)}</b>
          </li>
        ))}
      </ul>
      <div className="riso-cost-split">
        <p>
          {plan && split.saving > 0 ? (
            nudge ? (
              <>
                <b>{t("grocery.cost.splitSaves", { stores, amount: formatMoney(split.saving) })}</b>
                {t("grocery.cost.splitSavesRest", { store: single.store })}
              </>
            ) : (
              <>
                <b>{t("grocery.cost.alreadySplit")}</b>
                {t("grocery.cost.alreadySplitRest", { stores, amount: formatMoney(split.saving), store: single.store })}
              </>
            )
          ) : plan ? (
            <b>{t("grocery.cost.together", { stores })}</b>
          ) : (
            <b>{t("grocery.cost.oneStore", { store: single.store })}</b>
          )}
        </p>
        {plan && nudge && onUseSplit && (
          <button type="button" className="riso-cost-btn" onClick={onUseSplit}>
            {t("grocery.cost.useSplit")}
          </button>
        )}
      </div>
    </section>
  );
}

// split: useStoreSplit's answer (null while the prices load); count: items left
// to buy; savings: { total, saved, count }; endingSoon: { name, ends } or null;
// nudge: the list isn't filed the split's way yet; onUseSplit, onSeeAll: buttons.
export function GroceryCost({ split, count, savings, endingSoon, nudge, onUseSplit, onSeeAll }) {
  return (
    <section className="riso-cost" aria-label={t("grocery.cost.aria")}>
      <div className="riso-cost-title">
        <div className="riso-eyebrow">{t("grocery.cost.eyebrow")}</div>
        <h2>{t("grocery.cost.title")}</h2>
      </div>
      <div className="riso-cost-grid">
        <TotalCard split={split} count={count} />
        <SavingsCard savings={savings} endingSoon={endingSoon} />
      </div>
      {split?.single && <ShopCard split={split} nudge={nudge} onUseSplit={onUseSplit} onSeeAll={onSeeAll} />}
    </section>
  );
}
