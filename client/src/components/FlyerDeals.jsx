import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { dealEmoji } from "../lib/dealEmoji.js";
import { groceryCore } from "../lib/groceryDedupe.js";
import { invalidateGroceryShared } from "../lib/groceryCache.js";
import { refreshDeals, useDeals } from "../lib/dealsStore.js";
import { useGroceryToBuy } from "../lib/groceryToBuy.js";
import { compareStores } from "../lib/storeCompare.js";
import { quebecDay } from "../lib/quebecDay.js";
import { StoreCompare, useComparePrices } from "./StoreCompare.jsx";
import { applySplit } from "../lib/applySplit.js";
import { SavingsHistorySheet, monthName, useSavingsSummary } from "./Savings.jsx";
import {
  brandOf,
  buildIngredients,
  foldText,
  RANKS,
  DEAL_KINDS,
  splitBilingual,
  tilePrice,
  unitLabel,
  dealVerdict,
  ingredientNames,
  savingText,
  isSixMonthLow,
} from "../lib/flyerIngredients.js";
import { daysUntil } from "../lib/pantryInventory.js";
import { Segmented, Switch } from "./RisoControls.jsx";
import { flyerUrl, merchantMatches } from "../lib/flyerLinks.js";
import { dict, getLang, locale, t, tx } from "../i18n/index.js";
import { formatDate, formatDayRange, formatMoney, formatMonthDay, formatNumber, formatShortDay, localizePrice } from "../i18n/format.js";

const ENDS_SOON_DAYS = 2;
const money = (n) => formatMoney(n);

const aisleLabel = (id) => t(`aisles.${id || "other"}`);

// "Sep" / "SEPT" for the chart's months.
const monthShort = (month) => dict().months.short[Number(String(month).slice(5, 7)) - 1].replace(/\.$/, "").toUpperCase();

// How a flyer photo check went, in the app's language (see the server's
// checkDealPhoto); older answers carry only the English reason.
function photoWhy(attempt) {
  if (!attempt) return t("flyers.photoUnreadable");
  if (attempt.code) return t(`flyers.photoWhy.${attempt.code}`, { status: attempt.status, detail: attempt.detail });
  return attempt.reason || t("flyers.photoUnreadable");
}

// What the weekly import found, in the app's language (lastImportInfo),
// or the sentence an older import saved.
function importNote(settings) {
  const info = settings.lastImportInfo;
  if (!info) return settings.lastImportMessage || null;
  const failure = (f) => `${f.store}: ${f.code ? t(`flyers.flipp.${f.code}`, f.vars) : f.message}`;
  if (!info.ok) {
    const why =
      info.code === "storesFailed"
        ? (info.vars?.failures || []).map(failure).join("; ")
        : info.code
          ? t(`flyers.flipp.${info.code}`, info.vars)
          : info.detail;
    return t("flyers.importFailed", { why });
  }
  const photos = info.photos === info.count ? t("flyers.importNoteAll") : formatNumber(info.photos);
  const note = t("flyers.importNote", { stores: info.stores, count: info.count, photos });
  const failed = info.failures ? info.failures.map(failure).join("; ") : info.failed;
  return failed ? `${note} ${t("flyers.importNoteFailed", { failed })}` : note;
}

function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or storage full: the choice just isn't remembered.
  }
}

function endsInDays(validUntil) {
  if (!validUntil) return null;
  const days = daysUntil(validUntil);
  return days >= 0 && days <= ENDS_SOON_DAYS ? days : null;
}

// Where this deal's unitPrice sits in its own 6-month range, and the
// verdict/color that position earns - see design_handoff_riso/README.md's
// "Price meter" component spec. null when there's no real range yet
// (isNew, or no unitPrice at all) - the caller shows "NEW" instead.
// "Reg. $6.49 · 31% off" when the flyer states the usual price.
function regularLabel(deal) {
  if (!deal.regularPrice || deal.unitPrice == null) return null;
  const off = Math.round(((deal.regularPrice - deal.unitPrice) / deal.regularPrice) * 100);
  const per = deal.unitBasis && deal.unitBasis !== "each" ? `/${deal.unitBasis}` : "";
  return t("flyers.regular", { price: `${money(deal.regularPrice)}${per}`, off });
}

// Where a deal's usual range comes from (GET /api/deals -> rangeSource).
const RANGE_SOURCE = {
  store: { get long() { return t("flyers.rangeStoreLong"); } },
  stores: { get long() { return t("flyers.rangeStoresLong"); } },
  quebec: { get long() { return t("flyers.rangeQuebecLong"); } },
};

// The deal's price on the same footing as its range: per lb / per L when
// the package size is known.
const comparePriceOf = (deal) => deal.comparePrice ?? deal.unitPrice;
const compareBasisOf = (deal) => deal.compareBasis || deal.unitBasis;

function meterFor(deal) {
  if (deal.isNew || deal.sixMonthLow == null || deal.sixMonthHigh == null) return null;
  const { sixMonthLow: low, sixMonthHigh: high } = deal;
  const cur = comparePriceOf(deal);
  const source = RANGE_SOURCE[deal.rangeSource] || RANGE_SOURCE.store;
  const quebec = deal.rangeSource === "quebec";
  // The same price every week isn't a low.
  if (high <= low && !quebec) {
    return { low, high, pos: "50%", dot: "var(--riso-surface)", key: "same", verdict: t("flyers.meterSame"), good: false, source };
  }
  const at = high > low ? (cur - low) / (high - low) : cur < low ? -1 : cur > high ? 2 : 0.5;
  const clamped = Math.max(0, Math.min(1, at));
  const key = quebec
    ? at <= 0.02
      ? "underQc"
      : at < 0.4
        ? "goodQc"
        : "usualQc"
    : isSixMonthLow(deal)
      ? deal.rangeSource === "stores"
        ? "lowestAround"
        : "low6"
      : at < 0.4
        ? "good"
        : "usual";
  const verdict = t(`flyers.meter${key[0].toUpperCase()}${key.slice(1)}`);
  const good = at < 0.4;
  return { low, high, pos: `${Math.round(clamped * 100)}%`, dot: good ? "var(--riso-green)" : "var(--riso-surface)", key, verdict, good, source };
}

function monthLabel(month) {
  const [y, m] = String(month || "").split("-").map(Number);
  if (!y || !m) return "";
  return formatDate(new Date(Date.UTC(y, m - 1, 1)), { month: "short", year: "numeric", timeZone: "UTC" });
}

// Web photos come through the app's own server (GET /api/deals/:id/photo),
// since flyer sites may refuse to show their images on another site.
function dealPhotoSrc(deal) {
  if (!deal.imageUrl) return null;
  return /^https?:/i.test(deal.imageUrl) ? api.dealPhotoUrl(deal.id) : deal.imageUrl;
}

function photoHostLabel(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return t("flyers.thePhoto");
  }
}

// The item's own photo from the flyer; a food emoji when there isn't one or
// it won't load. `fill` makes it fill its parent (a product card's photo area,
// whose own box sets the size) instead of a square of `size`, and its
// placeholder is the striped paper; `emoji` is what that placeholder shows
// instead of the food's own (a category's).
export function DealPhoto({ deal, size, fill = false, emoji }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [deal.imageUrl]);
  const src = dealPhotoSrc(deal);
  return src && !failed ? (
    <img
      className={`riso-deal-photo${fill ? " fill" : ""}`}
      src={src}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      style={fill ? undefined : { width: size, height: size }}
    />
  ) : (
    <div
      className={`riso-deal-photo placeholder${fill ? " fill" : ""}`}
      style={fill ? undefined : { width: size, height: size, fontSize: Math.round(size * 0.5) }}
      aria-hidden="true"
    >
      {emoji ?? dealEmoji(deal)}
    </div>
  );
}

function UploadFlyerForm({ onUploaded }) {
  const [open, setOpen] = useState(false);
  const [store, setStore] = useState("");
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);

  async function handleUpload(e) {
    e.preventDefault();
    if (!store.trim() || !file) return;
    setUploading(true);
    setError(null);
    try {
      await api.uploadFlyer(store.trim(), file);
      setStore("");
      setFile(null);
      setOpen(false);
      onUploaded();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="riso-btn" onClick={() => setOpen(true)}>
        {t("flyers.uploadFlyer")}
      </button>
    );
  }

  return (
    <form className="riso-upload-form" onSubmit={handleUpload}>
      <label className="form-label">
        {t("flyers.uploadStore")}
        <input
          type="text"
          value={store}
          onChange={(e) => setStore(e.target.value)}
          placeholder={t("flyers.uploadStorePlaceholder")}
          required
        />
      </label>
      <label className="form-label">
        {t("flyers.uploadFile")}
        <input
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          onChange={(e) => setFile(e.target.files?.[0] || null)}
          required
        />
      </label>
      <button type="submit" className="riso-btn primary" disabled={uploading}>
        {uploading ? t("flyers.reading") : t("flyers.extract")}
      </button>
      <button type="button" className="riso-btn" onClick={() => setOpen(false)}>
        {t("flyers.cancel")}
      </button>
      {error && <p className="riso-error">{error}</p>}
    </form>
  );
}

function endsLabel(days) {
  return endsText(days).toUpperCase();
}

// A deal's own detail: its picture, the price, the last 6 months as bars
// (lowest price seen each month) with the lowest/average/highest, any
// storage tip, and add-to-list / watch.
// A flyer item up close: photo, price, how it compares, its 6-month chart.
// Used by the Flyers page, the grocery list's deal tags, the recipe card's sale
// tag and the sale marks on a Makeable card (DealDetailHost in SaleTag.jsx);
// `others` lists the same product at other stores, and the list / watch /
// "See in Flyers" buttons show only when given a handler.
export function DealDetailModal({ deal, onClose, onList, onToggleWatch, onOpenCirculaires, others = [], postalCode, onOpenOther }) {
  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [photoCheck, setPhotoCheck] = useState(null);
  // Opening another product from "Also on sale" swaps the deal in place.
  useEffect(() => {
    setPhotoFailed(false);
    setPhotoCheck(null);
  }, [deal.id]);

  // When the photo doesn't show, ask the server what the photo site said.
  useEffect(() => {
    if (!photoFailed || !deal.imageUrl || !/^https?:/i.test(deal.imageUrl)) return;
    let live = true;
    api
      .checkDealPhoto(deal.id)
      .then((r) => live && setPhotoCheck(r))
      .catch((err) => live && setPhotoCheck({ ok: false, tries: [{ reason: err.message }] }));
    return () => {
      live = false;
    };
  }, [photoFailed, deal.id, deal.imageUrl]);

  const meter = meterFor(deal);
  const history = deal.history || [];
  const prices = history.map((m) => m.price).filter((p) => p != null);
  // The same 6-month range the table's meter uses; the bars are each
  // month's lowest price, so a mid-month high only shows up here.
  const low = deal.sixMonthLow ?? (prices.length ? Math.min(...prices) : null);
  const high = deal.sixMonthHigh ?? (prices.length ? Math.max(...prices) : null);
  const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null;
  const barMax = prices.length ? Math.max(...prices) : 0;
  const floor = low != null ? low * 0.9 : 0;
  const span = barMax > floor ? barMax - floor : 1;
  const isLow = meter && meter.key === "low6";
  const unitText = comparePriceOf(deal) != null ? `${money(comparePriceOf(deal))}/${compareBasisOf(deal)}` : null;
  const quebecRange = deal.rangeSource === "quebec";
  // Skip the unit price when the printed price already says the same thing.
  const unit = unitText && unitText.replace(/\s/g, "") !== localizePrice(deal.price).replace(/\s/g, "") ? unitText : null;
  // A manually uploaded flyer keeps its page; imported items have their own photo.
  const flyerPage =
    !deal.imageUrl && deal.source && !["Le Rabais", "Flipp"].includes(deal.source) ? api.flyerUploadImageUrl(deal.source) : null;
  // This month's bar is green for a good price: by its own history, or
  // - with none yet - against Quebec's average.
  const goodNow = isGoodPrice(deal);

  return (
    <div className="riso-theme riso-deal-backdrop" onClick={onClose}>
      <div
        className="riso-deal-detail"
        role="dialog"
        aria-modal="true"
        aria-label={deal.item}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="riso-deal-detail-photo">
          {deal.imageUrl && !photoFailed ? (
            <img src={dealPhotoSrc(deal)} alt="" onError={() => setPhotoFailed(true)} />
          ) : (
            <span className="riso-deal-detail-letter" aria-hidden="true">
              {dealEmoji(deal)}
            </span>
          )}
          {isLow && <span className="riso-deal-detail-low">{t("flyers.lowBadge")}</span>}
          {photoCheck && (
            <p className="riso-deal-detail-photo-why">
              {photoCheck.ok
                ? t("flyers.photoServerOk")
                : t("flyers.photoFailed", { host: photoHostLabel(photoCheck.url), reason: photoWhy(photoCheck.tries.at(-1)) })}{" "}
              {photoCheck.url && (
                <a href={photoCheck.url} target="_blank" rel="noreferrer">
                  {t("flyers.openPhoto")}
                </a>
              )}
            </p>
          )}
          {flyerPage && (
            <a className="riso-deal-detail-page" href={flyerPage} target="_blank" rel="noreferrer">
              {t("flyers.seePage")}
            </a>
          )}
        </div>
        <div className="riso-deal-detail-body">
          <button
            type="button"
            className="riso-deal-detail-close"
            aria-label={t("flyers.close")}
            title={t("flyers.close")}
            onClick={onClose}
          >
            ×
          </button>
          <div className="riso-deal-detail-head">
            <span className="riso-deal-detail-eyebrow">
              {deal.store.toUpperCase()} · {aisleLabel(deal.aisle).toUpperCase()}
            </span>
            <h3 className="riso-deal-detail-name">{deal.item}</h3>
            {brandOf(deal) && <span className="riso-deal-detail-brand">{t("grocery.brand", { brand: brandOf(deal) })}</span>}
            {deal.endsInDays != null && <span className="riso-deal-detail-ends">{endsLabel(deal.endsInDays)}</span>}
          </div>
          <div className="riso-deal-detail-price">
            <strong>{localizePrice(deal.price)}</strong>
            {unit && <span>{unit}</span>}
          </div>
          {regularLabel(deal) && <p className="riso-deal-detail-reg">{t("flyers.saysFlyer", { regular: regularLabel(deal) })}</p>}
          <Verdict deal={deal} />
          {deal.baseline && (
            <div className={`riso-deal-detail-avg ${goodNow ? "stock-up" : deal.baseline.verdict === "high" ? "high" : "normal"}`}>
              <div>
                <span className="riso-deal-detail-avg-label">
                  {t("flyers.quebecAverage", { month: monthLabel(deal.baseline.month).toUpperCase() })}
                </span>
                <strong>
                  {money(deal.baseline.price)}/{deal.baseline.basis || compareBasisOf(deal)}
                </strong>
              </div>
              <p>
                <b>{quebecHeadline(deal.baseline, goodNow)}</b>
                {" · "}
                {quebecCompare(deal.baseline)}{" "}
                <span className="riso-deal-detail-avg-source">{t("flyers.statcanSource", { product: statcanName(deal.baseline) })}</span>
              </p>
            </div>
          )}
          {history.length > 0 && (
            <div className="riso-deal-detail-history">
              <div className="riso-deal-detail-history-head">
                <strong>
                  {quebecRange ? t("flyers.quebecLast6") : t("flyers.last6")}
                  <small className="riso-deal-detail-history-source">
                    {meter ? ` · ${meter.source.long}` : ""} · {unitLabel(compareBasisOf(deal))}
                  </small>
                </strong>
                <span className={meter?.good ? "good" : ""}>{meter ? meter.verdict : t("flyers.newNoHistory")}</span>
              </div>
              <div className="riso-deal-bars">
                {history.map((m, i) => {
                  const current = !quebecRange && i === history.length - 1;
                  return (
                    <div key={m.month} className="riso-deal-bar-col">
                      <span className="riso-deal-bar-price">{m.price != null ? money(m.price) : "—"}</span>
                      <div
                        className={`riso-deal-bar${m.price == null ? " empty" : ""}${current ? (goodNow ? " now good" : " now") : ""}`}
                        style={{ height: m.price != null ? `${Math.round(18 + ((m.price - floor) / span) * 82)}%` : "12%" }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="riso-deal-bar-months">
                {history.map((m, i) => (
                  <span key={m.month} className={!quebecRange && i === history.length - 1 ? "now" : ""}>
                    {monthShort(m.month)}
                  </span>
                ))}
              </div>
              {/* With only this week's price, a lowest / average / highest of
                  the same number reads like a real average - it isn't. */}
              {!quebecRange && history.filter((m) => m.price != null).length <= 1 ? (
                <p className="riso-deal-stats-none">{t("flyers.onlyThisWeek")}</p>
              ) : (
              <div className="riso-deal-stats">
                <div>
                  <span>{t("flyers.lowest")}</span>
                  <strong className="good">{low != null ? money(low) : "—"}</strong>
                </div>
                <div>
                  <span>{t("flyers.average")}</span>
                  <strong>{avg != null ? money(avg) : "—"}</strong>
                </div>
                <div>
                  <span>{t("flyers.highest")}</span>
                  <strong>{high != null ? money(high) : "—"}</strong>
                </div>
              </div>
              )}
            </div>
          )}
          {deal.freezeTip && <p className="riso-deal-detail-tip">❄ {freezeText(deal)}</p>}
          {others.length > 0 && (
            <div className="riso-deal-detail-others">
              <span className="riso-deal-detail-others-label">{t("flyers.alsoOnSale")}</span>
              {others.slice(0, 4).map((o) =>
                onOpenOther ? (
                  <button
                    key={o.id}
                    type="button"
                    className="riso-deal-detail-other"
                    title={t("flyers.openAt", { item: o.item, store: o.store })}
                    onClick={() => onOpenOther(o)}
                  >
                    {o.store} · {localizePrice(o.price)} →
                  </button>
                ) : (
                  <span key={o.id} className="riso-deal-detail-other">
                    {o.store} · {localizePrice(o.price)}
                  </span>
                )
              )}
            </div>
          )}
          <a className="riso-deal-detail-flyer" href={flyerUrl(deal.store, postalCode)} target="_blank" rel="noreferrer">
            {t("flyers.openFlyer", { store: deal.store })}
          </a>
          {onOpenCirculaires && (
            <button type="button" className="riso-deal-detail-circulaires" onClick={onOpenCirculaires}>
              {t("flyers.seeInFlyers")}
            </button>
          )}
          {(onList || onToggleWatch) && (
            <div className="riso-deal-detail-actions">
              {onList && (
                <button type="button" className={`riso-deal-detail-list${deal.isListed ? " on" : ""}`} onClick={onList}>
                  {deal.isListed ? t("flyers.onList") : t("flyers.addToList")}
                </button>
              )}
              {onToggleWatch && (
                <button type="button" className={`riso-deal-detail-watch${deal.isWatching ? " on" : ""}`} onClick={onToggleWatch}>
                  {deal.isWatching ? t("flyers.watching") : t("flyers.watch")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function formatPostal(pc) {
  return pc && pc.length === 6 ? `${pc.slice(0, 3)} ${pc.slice(3)}` : pc || "";
}

function formatWhen(iso) {
  if (!iso) return null;
  return formatShortDay(new Date(iso));
}

// Where the weekly import reads from: postal code, which stores, on/off.
// The store chips are only the stores Flipp has a grocery flyer from near
// that postal code - a store Flipp doesn't list can't be imported, so a
// saved one that isn't there any more is dropped (and said so).
function ImportSettings({ settings, onSaved, onClose }) {
  const [postalCode, setPostalCode] = useState(formatPostal(settings.postalCode));
  const [stores, setStores] = useState(settings.stores);
  const [autoImport, setAutoImport] = useState(settings.autoImport);
  const [nearby, setNearby] = useState(null);
  const [nearbyError, setNearbyError] = useState(null);
  const [dropped, setDropped] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  function loadNearby(pc) {
    setNearby(null);
    setNearbyError(null);
    api
      .listFlyerStores(pc.replace(/\s/g, ""))
      .then((r) => {
        setNearby(r.stores);
        // Keep the picks Flipp lists here, under Flipp's own name.
        setStores((prev) => {
          const kept = [];
          const gone = [];
          for (const s of prev) {
            const match = r.stores.find((m) => merchantMatches(m, s));
            if (match) kept.push(match);
            else gone.push(s);
          }
          setDropped(gone);
          return [...new Set(kept)];
        });
      })
      .catch((err) => setNearbyError(err.message));
  }

  useEffect(() => {
    loadNearby(settings.postalCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isOn = (name) => stores.some((s) => s.toLowerCase() === name.toLowerCase());
  const toggle = (name) =>
    setStores((prev) => (isOn(name) ? prev.filter((s) => s.toLowerCase() !== name.toLowerCase()) : [...prev, name]));
  const choices = nearby || stores;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      onSaved(await api.updateFlyerSettings({ postalCode, stores, autoImport }));
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="riso-import-settings">
      <div className="riso-import-settings-row">
        <label className="riso-import-field">
          <span>{t("flyers.postalCode")}</span>
          <input
            value={postalCode}
            onChange={(e) => setPostalCode(e.target.value.toUpperCase())}
            onBlur={() => /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/.test(postalCode.trim()) && loadNearby(postalCode)}
            placeholder="H2T 2S3"
            maxLength={7}
          />
        </label>
        <div className="riso-import-auto">
          <Switch on={autoImport} onToggle={() => setAutoImport((v) => !v)} label={t("flyers.importWeekly")} />
          <span>{t("flyers.importThursday")}</span>
        </div>
      </div>
      <div className="riso-import-field">
        <span>{stores.length === 0 ? t("flyers.storesNone") : t("flyers.storesPicked", { count: stores.length })}</span>
        <div className="riso-import-stores">
          {choices.map((name) => (
            <button
              key={name}
              type="button"
              className={`riso-chip${isOn(name) ? " active" : ""}`}
              aria-pressed={isOn(name)}
              onClick={() => toggle(name)}
            >
              {isOn(name) ? "✓ " : ""}
              {name}
            </button>
          ))}
        </div>
        <p className="riso-import-note">
          {nearbyError
            ? t("flyers.nearbyError", { error: nearbyError })
            : nearby
              ? nearby.length
                ? t("flyers.nearbyCount", { postal: formatPostal(postalCode.replace(/\s/g, "")), count: nearby.length })
                : t("flyers.nearbyNone")
              : t("flyers.nearbyLooking")}
        </p>
        {dropped.length > 0 && (
          <p className="riso-import-note riso-import-dropped">
            {t("flyers.dropped", { count: dropped.length, stores: dropped.join(", ") })}
          </p>
        )}
      </div>
      {error && <p className="riso-error">{error}</p>}
      <div className="riso-import-actions">
        <button type="button" className="riso-btn" onClick={onClose}>
          {t("flyers.cancel")}
        </button>
        <button type="button" className="riso-btn primary" onClick={save} disabled={saving}>
          {saving ? t("flyers.saving") : t("flyers.save")}
        </button>
      </div>
    </div>
  );
}

function shortDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return formatMonthDay(d);
}

const pct = (n, total) => (total ? formatNumber(n / total, { style: "percent", maximumFractionDigits: 0 }) : "—");

// "Did the import work?": what each store's flyer gave this week, the
// prices that couldn't be read, what the prices are compared with, the
// weeks of prices kept for the 6-month history - and a fix for older
// prices saved per item that were per lb (GET /api/flyers/report).
function ImportReport({ onFixed }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [fixing, setFixing] = useState(false);
  const [fixedCount, setFixedCount] = useState(null);

  function load() {
    setError(null);
    api
      .getImportReport()
      .then(setReport)
      .catch((err) => setError(err.message));
  }
  useEffect(load, []);

  async function fix() {
    setFixing(true);
    try {
      const { fixed } = await api.fixPerLbPrices();
      setFixedCount(fixed);
      onFixed();
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setFixing(false);
    }
  }

  if (error) return <p className="riso-error">{t("flyers.reportError", { error })}</p>;
  if (!report) return <p className="riso-import-note">{t("flyers.reportChecking")}</p>;

  const c = report.compared;
  const comparable = c.store + c.stores + c.quebec + c.none;
  return (
    <div className="riso-report" aria-label={t("flyers.reportAria")}>
      <h4 className="riso-report-title">{t("flyers.reportTitle")}</h4>
      {report.stores.length === 0 ? (
        <p className="riso-import-note">{t("flyers.reportNone")}</p>
      ) : (
        <div className="riso-report-table" role="table">
          <div className="riso-report-row head" role="row">
            <span role="columnheader">{t("flyers.colStore")}</span>
            <span role="columnheader">{t("flyers.colFrom")}</span>
            <span role="columnheader">{t("flyers.colItems")}</span>
            <span role="columnheader">{t("flyers.colPriceRead")}</span>
            <span role="columnheader">{t("flyers.colPerUnit")}</span>
            <span role="columnheader">{t("flyers.colPhotos")}</span>
            <span role="columnheader">{t("flyers.colEnds")}</span>
            <span role="columnheader">{t("flyers.colImported")}</span>
          </div>
          {report.stores.map((s) => (
            <div key={`${s.store}|${s.source}`} className="riso-report-row" role="row">
              <span role="cell" className="store">{s.store}</span>
              <span role="cell" data-label={t("flyers.colFrom")}>{s.source || t("flyers.upload")}</span>
              <span role="cell" data-label={t("flyers.colItems")}>{s.items}</span>
              <span role="cell" data-label={t("flyers.colPriceRead")} className={s.priced < s.items ? "warn" : ""}>
                {s.priced} · {pct(s.priced, s.items)}
              </span>
              <span role="cell" data-label={t("flyers.colPerUnit")}>{s.perUnit}</span>
              <span role="cell" data-label={t("flyers.colPhotos")}>{pct(s.photos, s.items)}</span>
              <span role="cell" data-label={t("flyers.colEnds")}>{shortDate(s.endsOn)}</span>
              <span role="cell" data-label={t("flyers.colImported")}>{shortDate(s.importedAt)}</span>
            </div>
          ))}
        </div>
      )}

      <p className="riso-report-line">
        <b>{t("flyers.comparedLabel")}</b>{" "}
        {t("flyers.comparedLine", { store: c.store, stores: c.stores, quebec: c.quebec, none: c.none })}
        {comparable > 0 && ` ${t("flyers.comparedShare", { pct: pct(comparable - c.none, comparable) })}`}
      </p>

      <p className="riso-report-line">
        <b>{t("flyers.historyLabel")}</b>{" "}
        {report.historyWeeks.length === 0
          ? t("flyers.historyNone")
          : t("flyers.historyWeeks", { count: report.historyWeeks.length, date: shortDate(report.historyWeeks.at(-1).week) })}
      </p>
      {report.historyWeeks.length > 0 && (
        <div className="riso-report-weeks">
          {report.historyWeeks.map((w) => (
            <span key={w.week} title={w.sources.join(", ")}>
              {shortDate(w.week)} · {w.rows}
            </span>
          ))}
        </div>
      )}

      {report.unreadableCount > 0 && (
        <details className="riso-report-details">
          <summary>{t("flyers.unreadable", { count: report.unreadableCount })}</summary>
          <ul>
            {report.unreadable.map((u, i) => (
              <li key={i}>
                {u.store}: {u.item} - "{u.price}"
              </li>
            ))}
          </ul>
        </details>
      )}

      {report.fixable.count > 0 && (
        <div className="riso-report-fix">
          <p>
            <b>{t("flyers.fixableHead", { count: report.fixable.count })}</b>{" "}
            {t("flyers.fixableExamples", {
              examples: report.fixable.examples
                .slice(0, 3)
                .map((e) => `${e.store} ${e.item} ${localizePrice(e.price)}`)
                .join(", "),
            })}
          </p>
          <button type="button" className="riso-btn primary small" onClick={fix} disabled={fixing}>
            {fixing ? t("flyers.fixing") : t("flyers.markPerLb")}
          </button>
        </div>
      )}
      {fixedCount != null && <p className="riso-import-note">{t("flyers.fixed", { count: fixedCount })}</p>}
    </div>
  );
}

// The strip under the title: what the weekly import does, how the last
// run went, Import now and its settings.
function AutoImportStrip({ settings, importing, onImport, onSettingsSaved, onDealsChanged }) {
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const where = settings.stores.length ? settings.stores.join(", ") : t("flyers.everyFlyer");
  const last = settings.lastImportAt
    ? settings.lastImportOk
      ? t("flyers.lastOk", {
          when: formatWhen(settings.lastImportAt),
          count: settings.lastImportCount,
          source: settings.lastImportSource,
        })
      : t("flyers.lastFailed", { when: formatWhen(settings.lastImportAt) })
    : t("flyers.nothingYet");
  const note = importNote(settings);

  return (
    <section className={`riso-auto-import${settings.lastImportAt && !settings.lastImportOk ? " failed" : ""}`}>
      <div className="riso-auto-import-main">
        <span className={`riso-auto-import-badge${settings.autoImport ? " on" : ""}`}>
          {settings.autoImport ? t("flyers.autoOn") : t("flyers.autoOff")}
        </span>
        <div className="riso-auto-import-text">
          <p>
            {tx("flyers.autoText", {
              when: settings.autoImport ? t("flyers.everyThursday") : t("flyers.whenYouPress"),
              where: <strong>{where}</strong>,
              postal: formatPostal(settings.postalCode),
            })}
          </p>
          <p className="riso-auto-import-last">
            {last}
            {note && <span> {note}</span>}
          </p>
        </div>
        <div className="riso-auto-import-buttons">
          <button type="button" className="riso-btn" onClick={() => setChecking((o) => !o)} aria-expanded={checking}>
            {t("flyers.checkImport")}
          </button>
          <button type="button" className="riso-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {t("flyers.settings")}
          </button>
          <button type="button" className="riso-btn primary" onClick={onImport} disabled={importing}>
            {importing ? t("flyers.importing") : t("flyers.importNow")}
          </button>
        </div>
      </div>
      {checking && <ImportReport key={settings.lastImportAt || "none"} onFixed={onDealsChanged} />}
      {open && <ImportSettings settings={settings} onSaved={onSettingsSaved} onClose={() => setOpen(false)} />}
    </section>
  );
}

// The last week of deals this page loaded: coming back to Flyers shows it
// straight away while a fresh copy loads.
let lastDeals = null;

// The deals show this many cards at a time, then "Show more" (a week is a few
// hundred ingredients; drawing them all at once made the page slow to appear).
const PAGE = 24;

const RANK_KEY = "flyers-rank";

// Quebec's average against this price, in words.
function quebecCompare(baseline) {
  if (baseline.pct === 0) return t("flyers.sameAsQuebec");
  return t(baseline.pct < 0 ? "flyers.lessThanQuebec" : "flyers.moreThanQuebec", { pct: Math.abs(baseline.pct) });
}

// Statistics Canada's own name for the product, in French when it gave one.
function statcanName(baseline) {
  return (getLang() === "fr" && baseline.productFr) || baseline.product;
}

// "Freezes 3–6 months." from the USDA range the server sends.
function freezeText(deal) {
  if (!deal.freezeRange) return deal.freezeTip;
  return t("flyers.freezes", { range: formatDayRange(deal.freezeRange.min, deal.freezeRange.max) });
}

// What you pay at the shelf and, for a pack worked out per lb / per L from
// its size, that figure as well: a $5.99 3 lb bag is "$5.99" and "$2.00/lb",
// so it's never mistaken for 99¢/lb loose apples or read as a $2 price.
function shelfPrice(deal) {
  const p = tilePrice(deal);
  if (!p) return { main: localizePrice(deal.price), unit: "" };
  if (deal.unitBasis === "each" && p.basis !== "each" && deal.unitPrice != null) {
    return { main: money(deal.unitPrice), unit: `${money(p.price)}/${p.basis}` };
  }
  return { main: money(p.price), unit: unitLabel(p.basis) };
}

function endsText(days) {
  if (days <= 0) return t("flyers.endsToday");
  if (days === 1) return t("flyers.endsTomorrow");
  return t("flyers.endsInDays", { count: days });
}

const cardId = (key) => `flyer-ing-${key.replace(/[^a-z0-9]+/gi, "-")}`;

// The product photo across the top of an ingredient card; a food emoji on
// the striped placeholder when there's none.
function CoverPhoto({ deal }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [deal.imageUrl]);
  const src = dealPhotoSrc(deal);
  return src && !failed ? (
    <img className="riso-ing-cover" src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
  ) : (
    <span className="riso-ing-cover-emoji" aria-hidden="true">
      {dealEmoji(deal)}
    </span>
  );
}

// "30% UNDER QC AVG": a no-history deal against Quebec's average price.
function baselineVerdict({ pct }) {
  if (pct <= -1) return t("flyers.baselineUnder", { pct: -pct });
  if (pct >= 1) return t("flyers.baselineOver", { pct });
  return t("flyers.baselineSame");
}

// One test for "good price" everywhere a deal is judged: in the lowest 40%
// of its own 6-month range when it has one, else well under Quebec's
// average. The Quebec banner and the chart's verdict both use it, so they
// can't contradict each other.
function isGoodPrice(deal) {
  const meter = meterFor(deal);
  if (meter) return meter.good;
  return ["good", "stock-up"].includes(deal.baseline?.verdict);
}

// The Quebec banner's headline, judged by isGoodPrice.
function quebecHeadline(baseline, good) {
  if (good) return t("flyers.headlineStockUp");
  return baseline.verdict === "high" ? t("flyers.headlinePricier") : t("flyers.headlineNear");
}

// Lowest / average / highest over the 6 months.
function historyStats(deal) {
  const history = deal.history || [];
  const prices = history.map((m) => m.price).filter((p) => p != null);
  return {
    history,
    low: deal.sixMonthLow ?? (prices.length ? Math.min(...prices) : null),
    high: deal.sixMonthHigh ?? (prices.length ? Math.max(...prices) : null),
    avg: prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null,
  };
}

const BAR_MAX = 96;
const BAR_MIN = 26;

// The open card's price history (Flyers v4 update): Quebec's average,
// the last 6 months as bars (0 to the 6-month high) and the lowest,
// average and highest prices.
function PriceHistory({ deal }) {
  const meter = meterFor(deal);
  const good = isGoodPrice(deal);
  const basis = compareBasisOf(deal);
  const { history, low, high, avg } = historyStats(deal);
  const quebecRange = deal.rangeSource === "quebec";
  const ownHistory = !deal.isNew && !quebecRange && history.some((m) => m.price != null);
  const b = deal.baseline;
  // Statistics Canada's monthly Quebec average, drawn as a line on each
  // month, so every chart has 6 months to compare with from day one -
  // even before the weekly imports have built a history of their own.
  const qcByMonth = new Map(!quebecRange && b?.history ? b.history.map((m) => [m.month, m.price]) : []);
  const qcPrices = [...qcByMonth.values()].filter((p) => p != null);
  const showChart = ownHistory || quebecRange || qcPrices.length > 0;
  const scaleMax = Math.max(high ?? 0, ...qcPrices, ...history.map((m) => m.price ?? 0)) || 1;
  const height = (price) => Math.max(BAR_MIN, Math.round((price / scaleMax) * BAR_MAX));
  const qcStats = qcPrices.length
    ? { low: Math.min(...qcPrices), high: Math.max(...qcPrices), avg: qcPrices.reduce((a, c) => a + c, 0) / qcPrices.length }
    : null;
  const stats = ownHistory || quebecRange ? { low, avg, high, qc: false } : qcStats ? { ...qcStats, qc: true } : null;
  const weeks = deal.historyWeeks;
  const unit = unitLabel(basis);

  return (
    <div className="riso-ing-history">
      {b && (
        <div className={`riso-ing-qc${good ? " good" : ""}`}>
          <div className="riso-ing-qc-top">
            <span className="riso-ing-qc-label">{t("flyers.quebecAverage", { month: monthLabel(b.month).toUpperCase() })}</span>
            <strong>
              {money(b.price)}/{b.basis || basis}
            </strong>
          </div>
          <p className="riso-ing-qc-line">
            <b>{quebecHeadline(b, good)}</b>
            {" · "}
            {quebecCompare(b)}
          </p>
          <p className="riso-ing-qc-source">{t("flyers.statcanSource", { product: statcanName(b) })}</p>
        </div>
      )}
      {showChart ? (
        <>
          <div className="riso-ing-chart-head">
            <span>
              <strong>{quebecRange ? t("flyers.quebecLast6") : t("flyers.last6")}</strong>
              <small>
                {" "}
                ·{" "}
                {quebecRange
                  ? t("flyers.statcan")
                  : ownHistory
                    ? weeks
                      ? `${t("flyers.cheapestStore")}, ${t("flyers.weeksOfFlyers", { count: weeks })}`
                      : t("flyers.cheapestStore")
                    : t("flyers.thisWeeksFlyer")}{" "}
                · {unit}
              </small>
            </span>
            <span className={`riso-ing-verdict${good ? " good" : ""}`}>
              {meter ? meter.verdict : b ? baselineVerdict(b) : t("flyers.noHistoryYet")}
            </span>
          </div>
          <div className="riso-ing-bars">
            {history.map((m, i) => {
              const now = !quebecRange && i === history.length - 1;
              const qc = qcByMonth.get(m.month);
              return (
                <div key={m.month} className="riso-ing-bar-col">
                  <span className="riso-ing-bar-price">{m.price != null ? money(m.price) : "–"}</span>
                  <span className="riso-ing-bar-slot">
                    <span
                      className={`riso-ing-bar${m.price == null ? " empty" : ""}${now && good ? " good" : ""}`}
                      style={{ height: m.price != null ? height(m.price) : 24 }}
                    />
                    {qc != null && (
                      <span
                        className="riso-ing-qc-mark"
                        style={{ bottom: height(qc) }}
                        title={t("flyers.qcMarkTitle", { price: `${money(qc)}/${basis}` })}
                        aria-label={t("flyers.qcMarkAria", { price: money(qc) })}
                      />
                    )}
                  </span>
                  <span className="riso-ing-bar-month">{monthShort(m.month)}</span>
                </div>
              );
            })}
          </div>
          {qcByMonth.size > 0 && (
            <p className="riso-ing-legend">
              <span className="riso-ing-legend-bar" /> {t("flyers.legendBar")}
              <span className="riso-ing-legend-mark" /> {t("flyers.legendMark")}
            </p>
          )}
          {stats && (
            <div className="riso-ing-stats">
              <div>
                <span>{stats.qc ? t("flyers.qcLowest") : t("flyers.lowest")}</span>
                <strong className="good">{stats.low != null ? money(stats.low) : "—"}</strong>
              </div>
              <div>
                <span>{stats.qc ? t("flyers.qcAverage") : t("flyers.average")}</span>
                <strong>{stats.avg != null ? money(stats.avg) : "—"}</strong>
              </div>
              <div>
                <span>{stats.qc ? t("flyers.qcHighest") : t("flyers.highest")}</span>
                <strong>{stats.high != null ? money(stats.high) : "—"}</strong>
              </div>
            </div>
          )}
          {!ownHistory && !quebecRange && (
            <p className="riso-ing-range-none">{t("flyers.noFlyerHistory")}</p>
          )}
        </>
      ) : (
        <p className="riso-ing-range-none">{t("flyers.noHistory")}</p>
      )}
    </div>
  );
}


// One ingredient: its photo, names and a price tile per store (the
// cheapest tinted green). Open, it spans the row and lists every store's
// product, cheapest first, with + List and the 6-month range.
// "Stock up · Its lowest price in 6 months, and it freezes." - the plain
// answer to "would I buy it?" (see dealVerdict).
function Verdict({ deal, compact = false }) {
  const v = dealVerdict(deal);
  if (!v) return null;
  if (compact) {
    return (
      <p className={`riso-verdict ${v.key}`} title={v.reason}>
        <b>{v.label}</b> <span>{v.reason}</span>
      </p>
    );
  }
  return (
    <div className={`riso-deal-verdict ${v.key}`}>
      <span className="riso-deal-verdict-label">{t("flyers.wouldIBuy")}</span>
      <strong>{v.label}</strong>
      <p>{v.reason}</p>
    </div>
  );
}

function IngredientCard({ g, open, onToggle, isListedAt, onList, onOpenDeal }) {
  const low = g.low;
  const names = ingredientNames(g);
  // The product the card leads with: the one with the real saving, else the cheapest.
  const lead = g.saving?.deal || g.best;
  const shelf = shelfPrice(lead);
  const sub = [lead.store, names.sub, g.freeze ? t("flyers.freezesShort", { range: g.freeze }) : null].filter(Boolean).join(" · ");
  const pill = low ? t("flyers.lowPill") : g.saving ? savingText(g.saving) : null;
  const others = g.tiles.length - 1;
  const listed = isListedAt(g, lead.store);

  return (
    <article id={cardId(g.key)} className={`riso-ing-card${open ? " open" : ""}${low ? " low" : ""}`} data-kind={g.kind}>
      <div className="riso-ing-face">
      <div
        className="riso-ing-main"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-label={t("flyers.cardAria", { name: names.name })}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        }}
      >
        <div className="riso-ing-photo">
          <CoverPhoto deal={g.photoDeal} />
          {g.endsIn != null && g.endsIn <= ENDS_SOON_DAYS && (
            <span className="riso-ing-ends">
              {g.endsIn <= 1 ? endsLabel(g.endsIn) : t("flyers.endsInShort", { count: g.endsIn })}
            </span>
          )}
        </div>
        <div className="riso-ing-head">
          <h4 className="riso-ing-name">{names.name}</h4>
          <p className="riso-ing-sub">{sub}</p>
          <p className="riso-ing-price">
            <b>{shelf.main}</b>
            {shelf.unit && <span>{shelf.unit}</span>}
          </p>
          {pill && (
            <span className={`riso-ing-save${low ? " low" : ""}`} title={g.saving ? `${g.saving.deal.store}: ${savingText(g.saving)}` : undefined}>
              {pill}
            </span>
          )}
        </div>
      </div>
      <div className="riso-ing-foot">
        <span className="riso-ing-kind">{t(`flyers.kind.${g.kind}`)}</span>
        {others > 0 && <span className="riso-ing-more">{t("flyers.moreStores", { count: others })}</span>}
        {!open && (
        <button
          type="button"
          className={`riso-ing-quick${listed ? " on" : ""}`}
          aria-pressed={listed}
          aria-label={listed ? t("flyers.takeOff", { name: names.name, store: lead.store }) : t("flyers.addAt", { name: names.name, store: lead.store })}
          onClick={() => onList(g, lead)}
        >
          {listed ? t("flyers.onListShort") : t("flyers.plusList")}
        </button>
        )}
      </div>
      </div>
      {open && (
        <div className="riso-ing-panel">
          <p className="riso-ing-panel-label">{t("flyers.allStores")}</p>
          {g.variants.map((d) => {
            const halves = splitBilingual(d.item);
            // Each product's name in the app's language first, the other under it.
            const [en, fr] = getLang() === "fr" && halves.fr ? [halves.fr, halves.en] : [halves.en, halves.fr];
            const listed = isListedAt(g, d.store);
            return (
              <div key={d.id} className="riso-ing-variant">
                <DealPhoto deal={d} size={40} />
                <span className="riso-ing-variant-store">{d.store.toUpperCase()}</span>
                <button type="button" className="riso-ing-variant-names" aria-label={t("flyers.detailsAria", { item: d.item })} onClick={() => onOpenDeal(d)}>
                  <span className="riso-ing-variant-name">{en}</span>
                  {brandOf(d) && <span className="riso-ing-variant-brand">{brandOf(d)}</span>}
                  {(fr || regularLabel(d)) && <span className="riso-ing-variant-fr">{fr || regularLabel(d)}</span>}
                </button>
                <span className="riso-ing-variant-price">
                  {shelfPrice(d).main}
                  {d.unitBasis === "each" && tilePrice(d) && tilePrice(d).basis !== "each" ? (
                    <small className="per">{shelfPrice(d).unit}</small>
                  ) : (
                    shelfPrice(d).unit && <small>{shelfPrice(d).unit}</small>
                  )}
                </span>
                <button
                  type="button"
                  className={`riso-ing-list${listed ? " on" : ""}`}
                  aria-pressed={listed}
                  aria-label={
                    listed ? t("flyers.takeOff", { name: names.name, store: d.store }) : t("flyers.addAt", { name: names.name, store: d.store })
                  }
                  onClick={() => onList(g, d)}
                >
                  {listed ? "✓" : t("flyers.plusList")}
                </button>
              </div>
            );
          })}
          <PriceHistory deal={g.best} />
        </div>
      )}
    </article>
  );
}

// Flyers' two views: this week's deals, and the grocery list priced at every
// store (the same StoreCompare as Grocery › Compare).
const VIEW_KEY = "flyers-view";
const FLYER_VIEWS = [
  { id: "deals", get label() { return t("flyers.viewDeals"); } },
  { id: "compare", get label() { return t("flyers.viewCompare"); } },
];
const KIND_KEY = "flyers-kind";

// The import, its settings and report, the stores' own flyers and Clear all:
// behind the settings button, so the page leads with the deals.
function FlyerSettingsPanel({ settings, importing, onImport, onSettingsSaved, onDealsChanged, stores, onClearAll, clearing, canClear }) {
  return (
    <section className="riso-flyer-settings" aria-label={t("flyers.settingsPanel")}>
      {settings && (
        <AutoImportStrip settings={settings} importing={importing} onImport={onImport} onSettingsSaved={onSettingsSaved} onDealsChanged={onDealsChanged} />
      )}
      {stores.length > 0 && (
        <p className="riso-flyer-links">
          <span>{t("flyers.openTheFlyer")}</span>
          {stores.map((s) => (
            <a key={s} href={flyerUrl(s, settings?.postalCode)} target="_blank" rel="noreferrer">
              {s} ↗
            </a>
          ))}
        </p>
      )}
      {canClear && (
        <button type="button" className="riso-btn" onClick={onClearAll} disabled={clearing}>
          {clearing ? t("flyers.clearing") : t("flyers.clearAll")}
        </button>
      )}
    </section>
  );
}

// The green strip at the top: what the app saved you this month (the savings
// total, lib/savings.js; "Every trip ›" opens each trip), the last trip, and
// what your grocery list costs this week at its cheapest store, with a way
// into Compare my list.
function FlyersSavingsStrip({ items, deals, onCompare }) {
  const prices = useComparePrices();
  const savings = useSavingsSummary();
  const [history, setHistory] = useState(false);
  const result = useMemo(
    () => (prices && items.length ? compareStores(items.map((i) => ({ key: i.key, name: i.name, parts: i.parts })), { deals, lastSeen: prices.lastSeen, quebec: prices.quebec }) : null),
    [items, deals, prices],
  );
  const best = result?.best ? result.stores.find((s) => s.store === result.best) : null;
  const hasList = Boolean(result && result.stores.length);
  if (!savings.loaded && !hasList) return null;
  // A list total is only worth showing when it covers the whole list;
  // otherwise the box just invites a comparison.
  const whole = best && best.priced === items.length;
  const now = new Date();
  const last = savings.lastTrip;
  return (
    <section className="riso-flyers-strip" aria-label={t("flyers.stripAria")}>
      <div className="riso-flyers-strip-cell">
        <span className="riso-flyers-strip-kicker">{t("savings.kickerMonth", { month: monthName(now).toUpperCase() })}</span>
        {savings.any ? (
          <span className="riso-flyers-strip-amount">{formatMoney(savings.month)}</span>
        ) : (
          <span className="riso-flyers-strip-note">{t("savings.none")}</span>
        )}
        {savings.any && (
          <button type="button" className="riso-flyers-strip-pill" onClick={() => setHistory(true)}>
            {t("savings.everyTrip")}
          </button>
        )}
      </div>
      <div className="riso-flyers-strip-minis">
        {last && (
          <div className="riso-flyers-strip-mini">
            <span>{t("savings.lastTrip", { day: new Date(last.createdAt).toLocaleDateString(locale(), { weekday: "short" }) })}</span>
            <b>{formatMoney(last.total)}</b>
          </div>
        )}
        {hasList && (
          <div className="riso-flyers-strip-mini">
            <span>{t("savings.listNow")}</span>
            {whole ? (
              <b>
                {formatMoney(best.total)} <small>{t("flyers.stripAt", { store: best.store })}</small>
              </b>
            ) : (
              <b>{t("flyers.stripItems", { count: items.length })}</b>
            )}
            <button type="button" className="riso-flyers-strip-link" onClick={onCompare}>
              {t("flyers.stripCompare")}
            </button>
          </div>
        )}
      </div>
      {history && <SavingsHistorySheet onClose={() => setHistory(false)} />}
    </section>
  );
}

// The one quiet line under the title: where the flyers come from and the
// last import (a failed import says so in red).
function ImportLine({ settings }) {
  if (!settings) return null;
  const failed = settings.lastImportAt && !settings.lastImportOk;
  const where = settings.stores.length ? settings.stores.join(", ") : t("flyers.everyFlyer");
  const last = settings.lastImportAt
    ? failed
      ? t("flyers.lastFailed", { when: formatWhen(settings.lastImportAt) })
      : t("flyers.lastOk", { when: formatWhen(settings.lastImportAt), count: settings.lastImportCount, source: settings.lastImportSource })
    : t("flyers.nothingYet");
  return (
    <p className={`riso-flyers-import-line${failed ? " failed" : ""}`}>
      {t(settings.autoImport ? "flyers.importLineAuto" : "flyers.importLineManual", { where })} {last}
    </p>
  );
}

export function FlyerDeals({
  user,
  recipes,
  kitchen,
  isOnGroceryList,
  onAddToGroceryList,
  onRemoveFromGroceryList,
  openDealId = null,
  onDealOpened,
  onOpenGrocery,
  onToast,
}) {
  const [deals, setDeals] = useState(() => lastDeals);
  const [watchlist, setWatchlist] = useState(new Set());
  const [storeFilter, setStoreFilter] = useState(null);
  const [kind, setKind] = useState(() => readStored(KIND_KEY, "all"));
  const [rank, setRank] = useState(() => readStored(RANK_KEY, "best"));
  const [view, setView] = useState(() => (openDealId != null ? "deals" : readStored(VIEW_KEY, "deals")));
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(() => new Set());
  const [shown, setShown] = useState(PAGE);
  const [sections, setSections] = useState([]);
  const [clearing, setClearing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // A deal Home asked for opens straight away (its card shows once the
  // deals are in).
  const [detailId, setDetailId] = useState(openDealId);
  const [importSettings, setImportSettings] = useState(null);
  const [runningImport, setRunningImport] = useState(false);
  // The grocery list, for the strip and Compare my list: what's left to buy.
  const grocery = useGroceryToBuy(kitchen);
  const listItems = useMemo(() => grocery.toBuy.filter((i) => !grocery.checked[i.key]), [grocery.toBuy, grocery.checked]);
  // Compare prices from the real deals still running today, like the grocery list.
  const { deals: realDeals } = useDeals();
  const today = quebecDay();
  const runningDeals = useMemo(() => realDeals.filter((d) => !d.validUntil || d.validUntil >= today), [realDeals, today]);

  // The grocery list caches deals and stores between visits; anything
  // here can change them (an import, + List), so it reloads them next time.
  // Called on arrival and after anything that changes deals (an import, an
  // upload, a fix); the other tabs' shared copy refreshes with it.
  function loadDeals({ changed = false } = {}) {
    if (changed) {
      invalidateGroceryShared();
      refreshDeals();
    }
    api
      .getDeals()
      .then((d) => {
        lastDeals = d;
        setDeals(d);
      })
      .catch(() => setDeals((cur) => cur));
  }
  const reloadChanged = () => loadDeals({ changed: true });

  useEffect(() => {
    if (openDealId != null) onDealOpened?.();
    loadDeals();
    api.getFlyerSettings().then(setImportSettings).catch(() => setImportSettings(null));
    api
      .listWatchlist()
      .then((items) => setWatchlist(new Set(items.map((i) => i.matchName))))
      .catch(() => setWatchlist(new Set()));
    api
      .listGrocerySections()
      .then(setSections)
      .catch(() => setSections([]));
  }, []);

  async function toggleWatch(deal) {
    const key = (deal.matchName || deal.item).trim().toLowerCase();
    const watching = watchlist.has(key);
    setWatchlist((prev) => {
      const next = new Set(prev);
      if (watching) next.delete(key);
      else next.add(key);
      return next;
    });
    try {
      if (watching) await api.removeFromWatchlist(key);
      else await api.addToWatchlist(key);
    } catch {
      // Revert on failure - the optimistic toggle above assumed success.
      setWatchlist((prev) => {
        const next = new Set(prev);
        if (watching) next.add(key);
        else next.delete(key);
        return next;
      });
    }
  }

  // The grocery store each listed ingredient is filed under.
  const storeOfCore = useMemo(() => {
    const map = new Map();
    for (const s of sections) for (const a of s.assignments || []) map.set(a.core, s.name);
    return map;
  }, [sections]);
  const sameStore = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

  // An ingredient goes on the list under the name it's shown with (French
  // in French); one put there in the other language still counts.
  const listNames = (g) => [...new Set([ingredientNames(g).name, g.name])];
  const listedName = (g) => listNames(g).find((n) => isOnGroceryList(n)) || null;

  function isListedAt(g, store) {
    const name = listedName(g);
    return !!name && sameStore(storeOfCore.get(groceryCore(name)), store);
  }

  function fileUnder(core, sectionId) {
    setSections((prev) =>
      prev.map((s) => ({
        ...s,
        assignments: [...(s.assignments || []).filter((a) => a.core !== core), ...(s.id === sectionId ? [{ core, sectionId }] : [])],
      }))
    );
  }

  // + List puts the ingredient on this week's list under that store; again
  // takes it off.
  async function listAt(g, deal) {
    invalidateGroceryShared();
    if (isListedAt(g, deal.store)) {
      const name = listedName(g);
      const core = groceryCore(name);
      onRemoveFromGroceryList(name);
      fileUnder(core, null);
      api.unassignFromGrocerySection(core).catch(() => {});
      return;
    }
    const name = listedName(g) || ingredientNames(g).name;
    const core = groceryCore(name);
    if (!isOnGroceryList(name)) await onAddToGroceryList([name], { dealId: deal.id });
    try {
      let section = sections.find((s) => sameStore(s.name, deal.store));
      if (!section) {
        section = await api.createGrocerySection(deal.store);
        setSections((prev) => [...prev, section]);
      }
      fileUnder(core, section.id);
      await api.assignToGrocerySection(section.id, core);
    } catch {
      // Still on the list; it just isn't filed under that store.
    }
  }

  async function clearAllDeals() {
    if (!window.confirm(t("flyers.clearConfirm"))) return;
    setClearing(true);
    try {
      await api.clearFlyerDeals();
      setStoreFilter(null);
      reloadChanged();
    } finally {
      setClearing(false);
    }
  }

  async function runImport() {
    setRunningImport(true);
    try {
      setImportSettings(await api.runFlyerImport());
      reloadChanged();
    } catch (err) {
      setImportSettings((prev) => (prev ? { ...prev, lastImportOk: false, lastImportAt: new Date().toISOString(), lastImportMessage: err.message } : prev));
    } finally {
      setRunningImport(false);
    }
  }

  function pickView(id) {
    setView(id);
    writeStored(VIEW_KEY, id);
  }
  function pickKind(id) {
    setKind(id);
    setShown(PAGE);
    writeStored(KIND_KEY, id);
  }
  function pickRank(id) {
    setRank(id);
    writeStored(RANK_KEY, id);
  }
  function toggleCard(key) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const stores = deals?.stores || [];

  // Recomputed only when the deals or the store change - not on every
  // click (a week of flyers is 1,500+ items).
  // Savings and freezer times are worded in the app's language, so a
  // language change recomputes too.
  const lang = getLang();
  const ingredients = useMemo(
    () => buildIngredients(deals?.deals || [], { store: storeFilter, storeOrder: stores }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deals, storeFilter, stores, lang]
  );

  if (!deals) return <p className="riso-theme riso-flyers riso-empty">{t("flyers.loading")}</p>;

  const detailRaw = detailId != null ? deals.deals.find((d) => d.id === detailId) : null;
  const detailDeal = detailRaw && {
    ...detailRaw,
    isWatching: watchlist.has((detailRaw.matchName || detailRaw.item).trim().toLowerCase()),
    endsInDays: endsInDays(detailRaw.validUntil),
  };

  const words = foldText(query).split(/\s+/).filter(Boolean);
  const searched = ingredients.filter((g) => !words.length || words.every((w) => g.search.includes(w)));
  const kindCount = (id) => (id === "all" ? searched.length : searched.filter((g) => g.kind === id).length);
  const ranked = searched.filter((g) => kind === "all" || g.kind === kind).sort(RANKS[rank]?.sort || RANKS.best.sort);
  const visible = ranked.filter((g, i) => i < shown || expanded.has(g.key));

  const itemCount = deals.deals.length;
  const settingsShown = settingsOpen;

  return (
    <div className="riso-theme riso-flyers">
      <div className="riso-flyers-header">
        <div>
          <p className="riso-eyebrow">
            {[
              ...(deals.weekOf ? [t("flyers.weekOf", { date: /^\d{4}-\d{2}-\d{2}$/.test(deals.weekOf) ? formatMonthDay(deals.weekOf) : deals.weekOf })] : []),
              t("flyers.storesCount", { count: stores.length }),
              t("flyers.itemsCount", { count: itemCount }),
            ].join(" · ")}
          </p>
          <h2 className="riso-flyers-title">
            {t("flyers.title")} <span className="accent">{t("flyers.titleAccent")}</span>
          </h2>
        </div>
        <div className="riso-flyers-actions">
          <UploadFlyerForm onUploaded={reloadChanged} />
          <button
            type="button"
            className={`riso-flyers-gear${settingsShown ? " on" : ""}`}
            aria-label={t("flyers.settingsButton")}
            title={t("flyers.settingsButton")}
            aria-expanded={settingsShown}
            onClick={() => setSettingsOpen((o) => !o)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
            </svg>
          </button>
        </div>
      </div>

      <ImportLine settings={importSettings} />

      {settingsShown && (
        <FlyerSettingsPanel
          settings={importSettings}
          importing={runningImport}
          onImport={runImport}
          onSettingsSaved={setImportSettings}
          onDealsChanged={reloadChanged}
          stores={storeFilter ? [storeFilter] : stores}
          onClearAll={clearAllDeals}
          clearing={clearing}
          canClear={!deals.isMockData}
        />
      )}

      {deals.isMockData && (
        <p className="riso-flyers-sample-note">
          <span className="riso-sticker yellow">{t("flyers.sample")}</span>
          {t("flyers.sampleNote")}
        </p>
      )}

      <FlyersSavingsStrip items={listItems} deals={runningDeals} onCompare={() => pickView("compare")} />

      <div className="riso-flyers-viewbar">
        <Segmented options={FLYER_VIEWS} value={view} onChange={pickView} ariaLabel={t("flyers.viewAria")} />
        {view === "deals" && (
          <label className="riso-flyers-sort">
            <span>{t("flyers.sortLabel")}</span>
            <select value={rank} onChange={(e) => pickRank(e.target.value)}>
              {Object.entries(RANKS).map(([id, r]) => (
                <option key={id} value={id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {view === "compare" ? (
        !grocery.loaded ? (
          <div className="riso-grocery-loading" aria-busy="true" aria-label={t("grocery.loading")}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="riso-grocery-loading-row" />
            ))}
          </div>
        ) : listItems.length === 0 ? (
          <p className="riso-empty">{t("flyers.compareEmpty")}</p>
        ) : (
          <StoreCompare
            items={listItems}
            deals={runningDeals}
            onUseSplit={async (plan, list) => {
              try {
                await applySplit(plan, list);
              } catch {
                onToast?.(t("grocery.compare.split.failed"));
                return;
              }
              onToast?.(t("grocery.compare.split.applied", { stores: plan.stores.map((s) => s.store).join(", ") }));
              onOpenGrocery?.();
            }}
          />
        )
      ) : (
        <>
          <div className="riso-flyer-controls">
            <input
              type="search"
              className="riso-flyer-search"
              value={query}
              placeholder={t("flyers.searchPlaceholder", { count: formatNumber(itemCount) })}
              aria-label={t("flyers.searchAria")}
              onChange={(e) => {
                setQuery(e.target.value);
                setShown(PAGE);
              }}
            />
            <div className="riso-flyer-chips" role="group" aria-label={t("flyers.kindAria")}>
              {["all", ...DEAL_KINDS].map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`riso-kind-chip${kind === id ? " active" : ""}`}
                  aria-pressed={kind === id}
                  onClick={() => pickKind(id)}
                >
                  {t(`flyers.kindChip.${id}`)} <span>{kindCount(id)}</span>
                </button>
              ))}
            </div>
            {stores.length > 1 && (
              <div className="riso-store-switch" role="group" aria-label={t("flyers.storeAria")}>
                {[null, ...stores].map((s) => (
                  <button
                    key={s || "all"}
                    type="button"
                    className={storeFilter === s ? "active" : ""}
                    aria-pressed={storeFilter === s}
                    onClick={() => {
                      setStoreFilter(s);
                      setShown(PAGE);
                    }}
                  >
                    {s || t("flyers.allStoresChip")}
                  </button>
                ))}
              </div>
            )}
          </div>

          {ranked.length === 0 ? (
            <p className="riso-ing-empty">{words.length ? t("flyers.nothingMatches", { query: query.trim() }) : t("flyers.noIngredients")}</p>
          ) : (
            <div className="riso-ing-grid">
              {visible.map((g) => (
                <IngredientCard
                  key={g.key}
                  g={g}
                  open={expanded.has(g.key)}
                  onToggle={() => toggleCard(g.key)}
                  isListedAt={isListedAt}
                  onList={listAt}
                  onOpenDeal={(d) => setDetailId(d.id)}
                />
              ))}
            </div>
          )}
          {ranked.length > visible.length && (
            <button type="button" className="riso-ing-more-btn" onClick={() => setShown((n) => n + PAGE)}>
              {t("flyers.showMore", { count: ranked.length - visible.length })}
            </button>
          )}
        </>
      )}

      {detailDeal && (
        <DealDetailModal
          deal={detailDeal}
          others={(ingredients.find((g) => g.variants.some((d) => d.id === detailDeal.id))?.variants || []).filter((d) => d.id !== detailDeal.id)}
          onClose={() => setDetailId(null)}
          onToggleWatch={() => toggleWatch(detailDeal)}
          onOpenOther={(o) => setDetailId(o.id)}
          postalCode={importSettings?.postalCode}
        />
      )}
    </div>
  );
}
