// The savings total on screen (the count is lib/savings.js):
//   SavingsTripSheet    - after Done shopping: "You saved $9.50", item by item
//   SavingsHistorySheet - every trip this month and a bar for each month,
//                         opened from Flyers' strip and Home's grocery card
// Both are drawn in the shared Popup (a bottom sheet on a phone).
import { getLang, locale, t } from "../i18n/index.js";
import { formatMoney } from "../i18n/format.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { savingsSummary, useSavings } from "../lib/savings.js";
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
  const top = Math.max(...months.map((m) => m.total), 1);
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
        <div className="riso-savings-months" role="img" aria-label={months.map((m) => `${monthName(m.date)} ${formatMoney(m.total)}`).join(", ")}>
          <span className="riso-savings-kicker">{t("savings.eachMonth")}</span>
          <div className="riso-savings-bars" aria-hidden="true">
            {months.map((m, i) => (
              <div key={m.key} className="riso-savings-bar">
                <span className="riso-savings-bar-amount">{formatMoney(m.total)}</span>
                <span className={`riso-savings-bar-fill${i === months.length - 1 ? " now" : ""}`} style={{ height: `${Math.max(6, Math.round((m.total / top) * 56))}px` }} />
                <span className="riso-savings-bar-name">{shortMonth(m.date)}</span>
              </div>
            ))}
          </div>
        </div>
        <p className="riso-savings-note">{t("savings.howCounted")}</p>
      </div>
    </Popup>
  );
}
