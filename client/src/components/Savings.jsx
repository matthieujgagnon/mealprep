// The savings total on screen (the count is lib/savings.js):
//   SavingsTripSheet    - after Done shopping: "You saved $9.50", item by item
//   SavingsHistorySheet - every trip this month and a bar for each month,
//                         opened from the two below
//   SavingsScoreboard   - the bottom of Flyers: the month, each month's bar,
//                         the month's biggest wins (Matt's pick, Dec 20 2026)
//   MonthReport         - Home's green "Your December" card: saved, meals
//                         cooked, foods used up (Matt's pick, Dec 20 2026)
//   MonthBars           - the bar for each month, shared by the sheet and
//                         the scoreboard
// The sheets are drawn in the shared Popup (a bottom sheet on a phone).
import { getLang, locale, t } from "../i18n/index.js";
import { formatMoney } from "../i18n/format.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { useEffect, useState } from "react";
import { api } from "../api.js";
import { biggestWins, monthStart, savingsSummary, useSavings } from "../lib/savings.js";
import { Popup } from "./RisoControls.jsx";

// "December" / « décembre », in the language shown.
export const monthName = (date) => date.toLocaleDateString(locale(getLang()), { month: "long" });
const shortMonth = (date) => date.toLocaleDateString(locale(getLang()), { month: "short" });
const tripDay = (iso) => new Date(iso).toLocaleDateString(locale(getLang()), { weekday: "short", month: "short", day: "numeric" });

// "IGA and Maxi" / « IGA et Maxi »
export function storesOf(trip) {
  const stores = [...new Set((trip?.items || []).map((i) => i.store))];
  if (stores.length <= 1) return stores[0] || "";
  return t("savings.storesJoin", { first: stores.slice(0, -1).join(", "), last: stores[stores.length - 1] });
}

// "2 lb at $3.99/lb, regular $5.49" is too much for a sheet: what it cost and
// what it would have cost.
function howLine(item) {
  if (item.basis === "off" || item.paid == null) return t("savings.howOff");
  const usual = formatMoney(item.paid + item.saved);
  return t(item.basis === "usual" ? "savings.howUsual" : "savings.howRegular", { paid: formatMoney(item.paid), usual });
}

// The month's summary, read the same way everywhere.
export function useSavingsSummary() {
  const { trips, loaded } = useSavings();
  return { ...savingsSummary(trips), loaded, any: trips.length > 0 };
}

export function SavingsTripSheet({ trip, onClose }) {
  const phone = useIsPhone();
  const { month } = useSavingsSummary();
  const now = new Date();
  return (
    <Popup label={t("savings.tripAria")} onClose={onClose} isPhone={phone} narrow>
      <div className="riso-savings-sheet trip">
        <div className="riso-savings-hero">
          <span className="riso-savings-kicker">{t("savings.tripKicker", { stores: storesOf(trip) })}</span>
          <span className="riso-savings-title">
            {t("savings.youSaved")} <b>{formatMoney(trip.total)}</b>
          </span>
        </div>
        <ul className="riso-savings-list">
          {trip.items.map((item, i) => (
            <li key={i}>
              <span className="riso-savings-name">{t("savings.itemAt", { name: item.name, store: item.store })}</span>
              <span className="riso-savings-amount">{formatMoney(item.saved)}</span>
              <span className="riso-savings-how">{howLine(item)}</span>
            </li>
          ))}
          <li className="riso-savings-month">
            <span>{t("savings.monthSoFar", { month: monthName(now) })}</span>
            <b>{formatMoney(month)}</b>
          </li>
        </ul>
        <button type="button" className="riso-btn primary riso-savings-ok" onClick={onClose}>
          {t("savings.nice")}
        </button>
      </div>
    </Popup>
  );
}

export function SavingsHistorySheet({ onClose }) {
  const phone = useIsPhone();
  const { month, monthTrips, months } = useSavingsSummary();
  const now = new Date();
  return (
    <Popup label={t("savings.historyAria")} onClose={onClose} isPhone={phone} narrow>
      <div className="riso-savings-sheet">
        <div className="riso-savings-hero">
          <span className="riso-savings-kicker">{t("savings.kicker")}</span>
          <span className="riso-savings-title">
            {monthName(now)} <b className="green">{formatMoney(month)}</b>
          </span>
        </div>
        {monthTrips.length ? (
          <ul className="riso-savings-list">
            {monthTrips.map((trip) => (
              <li key={trip.id}>
                <span className="riso-savings-name strong">{tripDay(trip.createdAt)}</span>
                <span className="riso-savings-amount">{formatMoney(trip.total)}</span>
                <span className="riso-savings-how">
                  {t("savings.tripLine", { stores: storesOf(trip), count: trip.items.length })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="riso-savings-empty">{t("savings.noTripsMonth")}</p>
        )}
        <MonthBars months={months} />
        <p className="riso-savings-note">{t("savings.howCounted")}</p>
      </div>
    </Popup>
  );
}

// A bar for each month, this month in green, with its amount on top.
export function MonthBars({ months, height = 56 }) {
  const top = Math.max(...months.map((m) => m.total), 1);
  return (
    <div className="riso-savings-months" role="img" aria-label={months.map((m) => `${monthName(m.date)} ${formatMoney(m.total)}`).join(", ")}>
      <span className="riso-savings-kicker">{t("savings.eachMonth")}</span>
      <div className="riso-savings-bars" aria-hidden="true">
        {months.map((m, i) => (
          <div key={m.key} className="riso-savings-bar">
            <span className="riso-savings-bar-amount">{formatMoney(m.total)}</span>
            <span className={`riso-savings-bar-fill${i === months.length - 1 ? " now" : ""}`} style={{ height: `${Math.max(6, Math.round((m.total / top) * height))}px` }} />
            <span className="riso-savings-bar-name">{shortMonth(m.date)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// The bottom of Flyers: what the app saved you, as proof. This month's total
// and trips, the last four months together, a bar for each month, and the
// month's biggest single savings; Every trip › opens the sheet. Before the
// first trip with a sale item it says where savings will show, and how.
export function SavingsScoreboard() {
  const savings = useSavingsSummary();
  const [history, setHistory] = useState(false);
  if (!savings.loaded) return null;
  const now = new Date();
  const span = savings.months.reduce((sum, m) => sum + m.total, 0);
  const first = savings.months.find((m) => m.total > 0);
  const wins = biggestWins(savings.monthTrips, 4);
  return (
    <section className="riso-savings-board" aria-label={t("savings.boardAria")}>
      <div className="riso-savings-board-main">
        <span className="riso-savings-kicker">{t("savings.boardKicker")}</span>
        {savings.any ? (
          <>
            <span className="riso-savings-board-amount">{formatMoney(savings.month)}</span>
            <span className="riso-savings-board-line">{t("savings.boardMonth", { month: monthName(now), count: savings.monthTrips.length })}</span>
            {first && first.key !== savings.months[savings.months.length - 1].key && (
              <span className="riso-savings-board-note">{t("savings.boardSince", { amount: formatMoney(Math.round(span * 100) / 100), month: monthName(first.date) })}</span>
            )}
            <button type="button" className="riso-btn riso-savings-board-btn" onClick={() => setHistory(true)}>
              {t("savings.everyTrip")}
            </button>
          </>
        ) : (
          <span className="riso-savings-board-note">{t("savings.boardNone")}</span>
        )}
      </div>
      {savings.any && <MonthBars months={savings.months} height={110} />}
      {savings.any && (
        <div className="riso-savings-board-wins">
          <span className="riso-savings-kicker">{t("savings.boardWins")}</span>
          {wins.length ? (
            <ul>
              {wins.map((w, i) => (
                <li key={i}>
                  <span>
                    {w.name} <small>· {w.store}, {new Date(w.day).toLocaleDateString(locale(getLang()), { month: "short", day: "numeric" })}</small>
                  </span>
                  <b>{formatMoney(w.saved)}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="riso-savings-board-note">{t("savings.noTripsMonth")}</p>
          )}
        </div>
      )}
      <p className="riso-savings-board-how">{t("savings.howCounted")}</p>
      {history && <SavingsHistorySheet onClose={() => setHistory(false)} />}
    </section>
  );
}

// The rest of the month for Home's report (GET /api/savings/month): meals
// cooked, foods used up and tossed. null until loaded or if it fails.
export function useMonthReport() {
  const [report, setReport] = useState(null);
  useEffect(() => {
    let live = true;
    api
      .savingsMonth(monthStart().toISOString())
      .then((r) => live && setReport(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return report;
}

// Home's green card: the month with the app, in three numbers. Money saved on
// sale items (opens every trip), meals cooked at home, and foods used up (with
// how many were tossed). Shown once the month has any of them.
export function MonthReport() {
  const savings = useSavingsSummary();
  const report = useMonthReport();
  const [history, setHistory] = useState(false);
  if (!savings.loaded || !report) return null;
  if (!savings.month && !report.cooked && !report.usedUp) return null;
  const month = monthName(new Date());
  return (
    <section className="riso-month-report" aria-label={t("savings.reportAria", { month })}>
      <span className="riso-savings-kicker">{t("savings.reportKicker", { month: month.toUpperCase() })}</span>
      <div className="riso-month-report-tiles">
        <button type="button" className="riso-month-report-tile" onClick={() => setHistory(true)}>
          <b>{formatMoney(savings.month)}</b>
          <span>{t("savings.reportSaved")}</span>
          <small>{t("savings.everyTrip")}</small>
        </button>
        <div className="riso-month-report-tile">
          <b>{report.cooked}</b>
          <span>{t("savings.reportCooked", { count: report.cooked })}</span>
        </div>
        <div className="riso-month-report-tile">
          <b>{report.usedUp}</b>
          <span>{t("savings.reportUsedUp", { count: report.usedUp })}</span>
          {report.tossed > 0 && <small>{t("savings.reportTossed", { count: report.tossed })}</small>}
        </div>
      </div>
      {history && <SavingsHistorySheet onClose={() => setHistory(false)} />}
    </section>
  );
}
