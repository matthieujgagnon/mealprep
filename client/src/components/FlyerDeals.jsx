import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { dealEmoji } from "../lib/dealEmoji.js";
import { groceryCore } from "../lib/groceryDedupe.js";
import { invalidateGroceryShared } from "../lib/groceryCache.js";
import { refreshDeals, useDeals } from "../lib/dealsStore.js";
import { useGroceryToBuy } from "../lib/groceryToBuy.js";
import { quebecDay } from "../lib/quebecDay.js";
import { StoreCompare } from "./StoreCompare.jsx";
import { applySplit } from "../lib/applySplit.js";
import { SavingsScoreboard } from "./Savings.jsx";
import { itemSaving } from "../lib/savings.js";
import {
  brandOf,
  buildIngredients,
  dealName,
  dealSize,
  foldText,
  RANKS,
  DEAL_KINDS,
  tilePrice,
  basisKind,
  basisText,
  perGramOrMl,
  unitLabel,
  dealVerdict,
  ingredientNames,
  savingText,
  isSixMonthLow,
  alsoOnSaleRows,
  comparePriceOf,
  compareBasisOf,
} from "../lib/flyerIngredients.js";
import { daysUntil } from "../lib/pantryInventory.js";
import { Popup, Segmented, Switch } from "./RisoControls.jsx";
import { FlyerLink } from "./FlyerLink.jsx";
import { CookFromDeals } from "./CookFromDeals.jsx";
import { StoreTopDeals } from "./StoreTopDeals.jsx";
import { storeTopDeals } from "../lib/storeTopDeals.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { colorOfStore, readStoreColors, textOn } from "../lib/storeColors.js";
import { flyerUrl, merchantMatches } from "../lib/flyerLinks.js";
import { dict, getLang, t, tx } from "../i18n/index.js";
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
// instead of the food's own (a category's). While the photo is still on its
// way the placeholder shows, never an empty white box (Matt, Dec 16 2026):
// the photo loads unseen beside it (1px, in the placeholder's place) and
// takes its place once it has arrived.
export function DealPhoto({ deal, size, fill = false, emoji }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef(null);
  useEffect(() => {
    setFailed(false);
    // Already in the browser's cache: complete before React heard its load.
    setLoaded(Boolean(imgRef.current?.complete && imgRef.current.naturalWidth));
  }, [deal.imageUrl]);
  const src = dealPhotoSrc(deal);
  const showPhoto = src && !failed;
  const img = showPhoto && (
    <img
      ref={imgRef}
      className={`riso-deal-photo${fill ? " fill" : ""}${loaded ? "" : " waiting"}`}
      src={src}
      alt=""
      loading="lazy"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      style={fill || !loaded ? undefined : { width: size, height: size }}
    />
  );
  if (showPhoto && loaded) return img;
  return (
    <>
      <div
        className={`riso-deal-photo placeholder${fill ? " fill" : ""}`}
        style={fill ? undefined : { width: size, height: size, fontSize: Math.round(size * 0.5) }}
        aria-hidden="true"
      >
        {emoji ?? dealEmoji(deal)}
      </div>
      {img}
    </>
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

// A deal's name in the language shown, with its size when the server knows it
// ("Organic pasta, 500 g"); never the raw two-language flyer text.
function dealTitle(deal) {
  const size = dealSize(deal);
  return [dealName(deal), size].filter(Boolean).join(", ");
}

// How a row of "Also on sale" compares with the open deal, per 100 g (or per lb...).
// (The price per 100 g sits right after it, so it doesn't repeat the unit.)
function compareText(compare) {
  if (compare.kind === "same") return t("flyers.alsoSame");
  if (compare.kind === "less") return t("flyers.alsoLess", { pct: compare.pct });
  if (compare.times != null) return t("flyers.alsoTimes", { times: formatNumber(compare.times) });
  return t("flyers.alsoMore", { pct: compare.pct });
}

// The deal card's "Also on sale", in two parts (alsoOnSaleRows): first the
// very same product at other stores, one line each (store, price, how it
// compares), with the open deal in the list ("You're here") so you see where
// it ranks; then a smaller list of other products of the same kind (name and
// size, store, brand, price per 100 g and how it compares), cheapest per
// 100 g first, 4 then "Show N more". Both stay quieter than the deal itself.
// Tapping a line swaps the card to that deal.
const ALSO_SHOWN = 4;

// A store's name on a sticker in its own colour (the one from My stores and
// Store mode), so you can tell at a glance which store a deal is at.
function StoreSticker({ store, small = false }) {
  const bg = colorOfStore(readStoreColors(), store);
  return (
    <span className={`riso-deal-detail-store${small ? " small" : ""}`} style={{ background: bg, color: textOn(bg) }}>
      {!small && (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
          <path d="M3 9l1.5-5h15L21 9" />
          <path d="M4 9v11h16V9" />
          <path d="M9 20v-6h6v6" />
        </svg>
      )}
      {store}
    </span>
  );
}
function AlsoOnSale({ deal, others, onOpenOther }) {
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [deal.id]);
  const { same, other } = alsoOnSaleRows(deal, others);
  const shownOther = all ? other : other.slice(0, ALSO_SHOWN);
  const hidden = other.length - shownOther.length;
  const basis = compareBasisOf(deal);
  const cp = comparePriceOf(deal);

  function line({ deal: o, isThis, compare }, compact) {
    const name = [dealName(o), dealSize(o)].filter(Boolean).join(" · ");
    const brand = brandOf(o);
    const ocp = comparePriceOf(o);
    // "Each" says nothing the price doesn't.
    const unit = ocp != null && compareBasisOf(o) !== "each" ? `${money(ocp)}/${basisText(compareBasisOf(o))}` : null;
    const tag = compare && <span className={`riso-deal-detail-other-tag ${compare.kind}`}>{compareText(compare)}</span>;
    const body = compact ? (
      <>
        <span className="riso-deal-detail-other-text">
          <span className="riso-deal-detail-other-name">{name}</span>
          <span className="riso-deal-detail-other-meta">
            <StoreSticker store={o.store} small />
            {brand && <span className="riso-deal-detail-other-brand">{brand}</span>}
          </span>
        </span>
        <span className="riso-deal-detail-other-price">
          <strong>{unit || localizePrice(o.price)}</strong>
          {tag}
        </span>
      </>
    ) : (
      <>
        <span className="riso-deal-detail-other-text">
          <span className="riso-deal-detail-other-name">
            <StoreSticker store={o.store} small />
            {isThis && <span className="riso-deal-detail-other-here">{t("flyers.alsoYoureHere")}</span>}
          </span>
          {tag && <span className="riso-deal-detail-other-meta">{tag}</span>}
        </span>
        <span className="riso-deal-detail-other-price">
          <strong>{localizePrice(o.price)}</strong>
          {unit && <span className="riso-deal-detail-other-unit">{unit}</span>}
        </span>
      </>
    );
    return (
      <li key={o.id}>
        {isThis ? (
          <div className="riso-deal-detail-other this" aria-current="true">
            {body}
          </div>
        ) : onOpenOther ? (
          <button type="button" className="riso-deal-detail-other" title={t("flyers.openAt", { item: name, store: o.store })} onClick={() => onOpenOther(o)}>
            {body}
            <svg className="riso-deal-detail-other-go" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        ) : (
          <div className="riso-deal-detail-other">{body}</div>
        )}
      </li>
    );
  }

  return (
    <section className="riso-deal-detail-others" aria-label={t("flyers.alsoOnSaleLabel")}>
      {same.length > 0 && (
        <div className="riso-deal-detail-others-part">
          <div className="riso-deal-detail-others-head">
            <span className="riso-deal-detail-others-label">{t("flyers.alsoSameProduct")}</span>
            <span className="riso-deal-detail-others-label">{t("flyers.alsoCheapestFirstPlain")}</span>
          </div>
          <ul className="riso-deal-detail-other-list same">{same.map((r) => line(r, false))}</ul>
        </div>
      )}
      {other.length > 0 && (
        <div className="riso-deal-detail-others-part">
          <div className="riso-deal-detail-others-head">
            <span className="riso-deal-detail-others-label">{same.length ? t("flyers.alsoOtherProducts") : t("flyers.alsoOnSale")}</span>
            {basis !== "each" && cp != null && (
              <span className="riso-deal-detail-others-label">{t("flyers.alsoVs", { unit: `${money(cp)}/${basisText(basis)}`.toUpperCase() })}</span>
            )}
          </div>
          <ul className="riso-deal-detail-other-list other">{shownOther.map((r) => line(r, true))}</ul>
          {hidden > 0 && (
            <button type="button" className="riso-deal-detail-others-more" onClick={() => setAll(true)}>
              {t("flyers.alsoShowMore", { count: hidden })}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

// A deal's own detail: its picture, the price, the last 6 months as bars
// (lowest price seen each month) with the lowest/average/highest, any
// storage tip, and add-to-list / watch.
// A flyer item up close: photo, price, how it compares, its 6-month chart.
// Used by the Flyers page, the grocery list's deal tags, the recipe card's sale
// tag and the sale marks on a Makeable card (DealDetailHost in SaleTag.jsx);
// `others` lists the same product at other stores, and the list / watch /
// "See in Flyers" buttons show only when given a handler.
// `listedAt` says where the item already is on the grocery list: null = not
// on it, a store name = filed under that store, "" = on it with no store.
// Left out, the card goes by `deal.isListed` alone. The list button always
// names the deal's store: add it there, it's there (tap to take it off), or
// it's on the list at another store (the button files it here instead).
export function DealDetailModal({ deal, onClose, onList, listedAt, onToggleWatch, onOpenCirculaires, others = [], postalCode, onOpenOther }) {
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
  const unitText = comparePriceOf(deal) != null ? `${money(comparePriceOf(deal))}/${basisText(compareBasisOf(deal))}` : null;
  const quebecRange = deal.rangeSource === "quebec";
  // Skip the unit price when the printed price already says the same thing.
  // A box priced by the box ("each") says it once, in the big price.
  const unit = unitText && !(compareBasisOf(deal) === "each" && comparePriceOf(deal) === deal.unitPrice) && unitText.replace(/\s/g, "") !== localizePrice(deal.price).replace(/\s/g, "") ? unitText : null;
  // A manually uploaded flyer keeps its page; imported items have their own photo.
  const flyerPage =
    !deal.imageUrl && deal.source && !["Le Rabais", "Flipp"].includes(deal.source) ? api.flyerUploadImageUrl(deal.source) : null;
  // This month's bar is green for a good price: by its own history, or
  // - with none yet - against Quebec's average.
  const goodNow = isGoodPrice(deal);
  const listPlace =
    listedAt === undefined
      ? deal.isListed
        ? "here"
        : "none"
      : listedAt === null
        ? "none"
        : listedAt && listedAt.toLowerCase() === deal.store.toLowerCase()
          ? "here"
          : "elsewhere";

  return (
    <div className="riso-theme riso-deal-backdrop" onClick={onClose}>
      <div
        className="riso-deal-detail"
        role="dialog"
        aria-modal="true"
        aria-label={dealTitle(deal)}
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
            <span className="riso-deal-detail-where">
              <StoreSticker store={deal.store} />
              <span className="riso-deal-detail-eyebrow">{aisleLabel(deal.aisle).toUpperCase()}</span>
            </span>
            <h3 className="riso-deal-detail-name">{dealTitle(deal)}</h3>
            {brandOf(deal) && <span className="riso-deal-detail-brand">{t("grocery.brand", { brand: brandOf(deal) })}</span>}
            {deal.endsInDays != null && <span className="riso-deal-detail-ends">{endsLabel(deal.endsInDays)}</span>}
          </div>
          <div className="riso-deal-detail-price">
            <strong>{localizePrice(deal.price)}</strong>
            {unit && <span>{unit}</span>}
            <span className="riso-deal-detail-price-at">{t("flyers.priceAt", { store: deal.store })}</span>
          </div>
          {regularLabel(deal) && <p className="riso-deal-detail-reg">{t("flyers.saysFlyer", { regular: regularLabel(deal) })}</p>}
          {(onList || onToggleWatch || listPlace !== "none") && (
            <div className="riso-deal-detail-actions">
              {listPlace === "elsewhere" && (
                <p className="riso-deal-detail-listed-elsewhere">
                  {listedAt ? t("flyers.listedElsewhere", { store: listedAt }) : t("flyers.listedNoStore")}
                </p>
              )}
              {onList ? (
                <button type="button" className={`riso-deal-detail-list${listPlace === "here" ? " on" : ""}`} onClick={onList}>
                  {listPlace === "here"
                    ? t("flyers.onListAt", { store: deal.store })
                    : listPlace === "elsewhere"
                      ? t("flyers.buyHereInstead", { store: deal.store })
                      : t("flyers.addToListAt", { store: deal.store })}
                </button>
              ) : (
                listPlace === "here" && <span className="riso-deal-detail-list on">{t("flyers.onListAt", { store: deal.store })}</span>
              )}
              {onToggleWatch && (
                <button type="button" className={`riso-deal-detail-watch${deal.isWatching ? " on" : ""}`} onClick={onToggleWatch}>
                  {deal.isWatching ? t("flyers.watching") : t("flyers.watch")}
                </button>
              )}
            </div>
          )}
          <Verdict deal={deal} />
          {deal.baseline && (
            <div className={`riso-deal-detail-avg ${goodNow ? "stock-up" : deal.baseline.verdict === "high" ? "high" : "normal"}`}>
              <div>
                <span className="riso-deal-detail-avg-label">
                  {t("flyers.quebecAverage", { month: monthLabel(deal.baseline.month).toUpperCase() })}
                </span>
                <strong>
                  {money(deal.baseline.price)}/{basisText(deal.baseline.basis || compareBasisOf(deal))}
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
          {others.length > 0 && <AlsoOnSale deal={deal} others={others} onOpenOther={onOpenOther} />}
          <div className="riso-deal-detail-flyers">
            <FlyerLink
              store={deal.store}
              href={flyerUrl(deal.store, postalCode)}
              title={t("flyers.flyerOf", { store: deal.store })}
              sub={t("flyers.my.step3Sub")}
              label={t("flyers.openFlyer", { store: deal.store })}
            />
            {flyerPage && (
              <FlyerLink store={deal.store} href={flyerPage} title={t("flyers.flyerPage")} sub={t("flyers.flyerPageSub")} label={t("flyers.seePage")} />
            )}
          </div>
          {onOpenCirculaires && (
            <button type="button" className="riso-deal-detail-circulaires" onClick={onOpenCirculaires}>
              {t("flyers.seeInFlyers")}
            </button>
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

      {report.products && report.products.total > 0 && (
        <p className="riso-report-line">
          <b>{t("flyers.productsLabel")}</b>{" "}
          {t("flyers.productsLine", {
            linked: report.products.linked,
            total: report.products.total,
            pct: pct(report.products.linked, report.products.total),
            products: report.products.products,
            atStores: report.products.atStores,
            seenBefore: report.products.seenBefore,
          })}{" "}
          {t("flyers.productsWhy", {
            choice: report.products.why.choice,
            range: report.products.why["size-range"],
            brands: report.products.why["several-brands"],
          })}
        </p>
      )}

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
export function shelfPrice(deal) {
  const p = tilePrice(deal);
  if (!p) return { main: localizePrice(deal.price), unit: "" };
  if (deal.unitBasis === "each" && p.basis !== "each" && deal.unitPrice != null) {
    return { main: money(deal.unitPrice), unit: `${money(p.price)}/${basisText(p.basis)}` };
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

// "Save $3.50 · regular $15.49": the saving on one pack (or one lb for a
// price per lb) in dollars, from the one savings count (lib/savings.js).
function savingLine(deal) {
  const s = itemSaving(deal);
  if (!s) return null;
  const per = deal.unitBasis && deal.unitBasis !== "each" ? `/${deal.unitBasis}` : "";
  const amount = `${money(s.saved)}${per}`;
  if (s.usual == null) return t("flyers.card.save", { amount });
  return t(s.basis === "regular" ? "flyers.card.saveRegular" : "flyers.card.saveUsual", { amount, price: `${money(s.usual)}${per}` });
}

const HIST_MAX = 72;
const HIST_MIN = 18;

// The open card's history: this product at this store only, one bar a week
// (GET /api/deals storeWeeks), never an empty month or another store's
// product. Quebec's average, when Statistics Canada has one, is one line.
function StoreWeeks({ deal, good }) {
  const weeks = deal.storeWeeks || [];
  const basis = compareBasisOf(deal);
  const max = Math.max(...weeks.map((w) => w.price), 0) || 1;
  const b = deal.baseline;
  return (
    <section className="riso-ing-weeks" aria-label={t("flyers.card.historyTitle", { store: deal.store })}>
      <h5 className="riso-ing-section-title">
        {t("flyers.card.historyTitle", { store: deal.store })} <small>· {unitLabel(basis)}</small>
      </h5>
      {weeks.length > 1 ? (
        <>
          <div className="riso-ing-week-bars">
            {weeks.map((w, i) => {
              const now = i === weeks.length - 1;
              return (
                <div key={w.week} className="riso-ing-week">
                  <span className="riso-ing-week-price">{money(w.price)}</span>
                  <span
                    className={`riso-ing-week-bar${now ? " now" : ""}${now && good ? " good" : ""}`}
                    style={{ height: Math.max(HIST_MIN, Math.round((w.price / max) * HIST_MAX)) }}
                  />
                  <span className="riso-ing-week-when">{now ? t("flyers.card.thisWeek") : shortDate(w.week)}</span>
                </div>
              );
            })}
          </div>
          <p className="riso-ing-weeks-note">{t("flyers.card.historyWeeks", { count: weeks.length })}</p>
        </>
      ) : (
        <p className="riso-ing-weeks-note">{t("flyers.card.historyFirst", { store: deal.store })}</p>
      )}
      {b && (
        <p className="riso-ing-weeks-note">
          {t("flyers.card.quebec", { month: monthLabel(b.month), price: `${money(b.price)}/${basisText(b.basis || basis)}` })}
        </p>
      )}
    </section>
  );
}


// One ingredient: its photo, names and a price tile per store (the
// cheapest tinted green). Open, it spans the row and lists every store's
// product, cheapest first, with + List and the 6-month range.
// "Stock up · Its lowest price in 6 months, and it freezes." - the plain
// answer to "would I buy it?" (see dealVerdict).
function Verdict({ deal, compact = false, children }) {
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
      {children}
    </div>
  );
}

function IngredientCard({ g, open, onToggle, isListedAt, onList, onOpenDeal, kin = [], onOpenKin }) {
  const low = g.low;
  const names = ingredientNames(g);
  // The product the card leads with: the one with the real saving, else the cheapest.
  const lead = g.saving?.deal || g.best;
  const shelf = shelfPrice(lead);
  // A card split by product group names the product it prices, in the app's
  // language, never another store's product.
  // Store · this product's name · its size (Matt, Dec 13 2026: names that make sense).
  const sub = [lead.store, lead.label ? dealName(lead) : names.sub, dealSize(lead), g.freeze ? t("flyers.freezesShort", { range: g.freeze }) : null].filter(Boolean).join(" · ");
  const pill = low ? t("flyers.lowPill") : g.saving ? savingText(g.saving) : null;
  const others = g.tiles.length - 1;
  const listed = isListedAt(g, lead.store);
  // Same kind of product for less at another store, on the card's footing.
  const leadP = tilePrice(lead);
  const bestP = tilePrice(g.best);
  const cheaper = g.best.id !== lead.id && leadP && bestP && basisKind(leadP.basis) === basisKind(bestP.basis) && perGramOrMl(bestP) < perGramOrMl(leadP);
  const perBasis = g.mainBasis && g.mainBasis !== "each" ? unitLabel(g.mainBasis) : null;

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
          <Verdict deal={lead}>
            {savingLine(lead) && <p className="riso-ing-saving">{savingLine(lead)}</p>}
            {cheaper ? (
              <p>{t(perBasis ? "flyers.card.cheaperPer" : "flyers.card.cheaper", { store: g.best.store, per: perBasis })}</p>
            ) : g.tiles.length > 1 ? (
              <p>{t("flyers.card.cheapest", { count: g.tiles.length })}</p>
            ) : null}
          </Verdict>
          <button
            type="button"
            className={`riso-ing-add${listed ? " on" : ""}`}
            aria-pressed={listed}
            onClick={() => onList(g, lead)}
          >
            {listed ? t("flyers.card.onListAt", { store: lead.store }) : t("flyers.card.addAt", { store: lead.store })}
          </button>
          <h5 className="riso-ing-section-title">
            {t("flyers.card.sameKind", { name: names.name })}{" "}
            <small>· {perBasis ? t("flyers.card.cheapestFirstPer", { per: perBasis }) : t("flyers.card.cheapestFirst")}</small>
          </h5>
          {g.variants.map((d) => {
            const listed = isListedAt(g, d.store);
            const isLead = d.id === lead.id;
            const size = dealSize(d);
            const brand = d.label ? d.label.brand : brandOf(d);
            return (
              <div key={d.id} className={`riso-ing-variant${isLead ? " lead" : ""}`}>
                <DealPhoto deal={d} size={40} />
                <span className="riso-ing-variant-store">
                  {d.store.toUpperCase()}
                  {isLead && g.variants.length > 1 && <em>{t("flyers.card.thisOne")}</em>}
                </span>
                <button type="button" className="riso-ing-variant-names" aria-label={t("flyers.detailsAria", { item: dealName(d) })} onClick={() => onOpenDeal(d)}>
                  <span className="riso-ing-variant-name">{dealName(d)}</span>
                  {(size || brand || d.label?.choice) && (
                    <span className="riso-ing-variant-tags">
                      {size && <span className="riso-ing-tag">{size}</span>}
                      {brand && <span className="riso-ing-tag brand">{brand}</span>}
                      {d.label?.choice && <span className="riso-ing-tag pick">{t("flyers.card.yourPick")}</span>}
                    </span>
                  )}
                  {regularLabel(d) && <span className="riso-ing-variant-fr">{regularLabel(d)}</span>}
                </button>
                <span className="riso-ing-variant-price">
                  {shelfPrice(d).main}
                  {d.unitBasis === "each" && tilePrice(d) && tilePrice(d).basis !== "each" ? (
                    <small className={`per${d.id === g.best.id && g.variants.length > 1 ? " low" : ""}`}>{shelfPrice(d).unit}</small>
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
          {kin.length > 0 && (
            <section className="riso-ing-kin" aria-label={t("flyers.card.otherKinds")}>
              <h5 className="riso-ing-section-title">{t("flyers.card.otherKinds")}</h5>
              <div className="riso-ing-kin-links">
                {kin.map((k) => {
                  const kl = k.saving?.deal || k.best;
                  const kp = tilePrice(kl);
                  const price = kp ? (kp.basis === "each" ? money(kp.price) : `${money(kp.price)}/${basisText(kp.basis)}`) : shelfPrice(kl).main;
                  return (
                    <button key={k.key} type="button" className="riso-ing-kin-link" onClick={() => onOpenKin?.(k.key)}>
                      <span>{ingredientNames(k).name} · {kl.store} · {price}</span>
                      <span aria-hidden="true">›</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          <StoreWeeks deal={lead} good={["stock-up", "buy"].includes(dealVerdict(lead)?.key)} />
        </div>
      )}
    </article>
  );
}

// Flyers' three views: Cook from the deals (the meals this week's deals make
// cheap, see CookFromDeals; the first and the one Flyers opens on), this week's
// deals, and the grocery list priced at every store (the same StoreCompare as
// Grocery › Compare). The key changed when Cook arrived, so everyone sees it once.
const VIEW_KEY = "flyers-view-2";
const FLYER_VIEWS = [
  { id: "cook", get label() { return t("flyers.viewCook"); } },
  { id: "deals", get label() { return t("flyers.viewDeals"); } },
  { id: "compare", get label() { return t("flyers.viewCompare"); } },
];
const KIND_KEY = "flyers-kind";

// The shop drawn on the "My stores" button and on the panel it opens.
function ShopIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9l1.5-5h15L21 9" />
      <path d="M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" />
      <path d="M5 13v7h14v-7" />
      <path d="M10 20v-4h4v4" />
    </svg>
  );
}

// A store's little square: its initials on the store's colour (the same
// colour as its sticker in Store mode, lib/storeColors.js), never its logo.
function storeInitials(name) {
  const words = String(name).split(/[\s-]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : String(name).slice(0, 2)).toUpperCase();
}

export function StoreMark({ name, colors }) {
  const bg = colorOfStore(colors, name);
  return (
    <span className="riso-mystores-mark" style={{ background: bg, color: textOn(bg) }} aria-hidden="true">
      {storeInitials(name)}
    </span>
  );
}

// "+ Add a store": the stores with a grocery flyer on Flipp near the postal
// code, yours first, with a search. Each tap adds or removes the store at once.
function AddStoreSheet({ postalCode, picked, onToggle, onClose, colors, isPhone }) {
  const [nearby, setNearby] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    api
      .listFlyerStores(postalCode)
      .then((r) => setNearby(r.stores))
      .catch((err) => setError(err.message));
  }, [postalCode]);

  const isPicked = (name) => picked.some((s) => merchantMatches(name, s) || s.toLowerCase() === name.toLowerCase());
  const q = query.trim().toLowerCase();
  const all = nearby || [];
  const shown = q ? all.filter((n) => n.toLowerCase().includes(q)) : all;
  const yours = shown.filter(isPicked);
  const others = shown.filter((n) => !isPicked(n));

  const row = (name) => {
    const on = isPicked(name);
    return (
      <li key={name} className="riso-mystores-row">
        <StoreMark name={name} colors={colors} />
        <span className="riso-mystores-row-name">{name}</span>
        <button
          type="button"
          className={`riso-mystores-pick${on ? " on" : ""}`}
          aria-pressed={on}
          aria-label={t(on ? "flyers.my.removeStore" : "flyers.my.addStoreNamed", { store: name })}
          onClick={() => onToggle(name, on)}
        >
          {on ? "✓" : "+"}
        </button>
      </li>
    );
  };

  return (
    <Popup label={t("flyers.my.addTitle")} onClose={onClose} isPhone={isPhone} narrow>
      <div className="riso-mystores-add">
        <h3 className="riso-mystores-title">{t("flyers.my.addTitle")}</h3>
        <p className="riso-mystores-sub">{t("flyers.my.addSub", { postal: formatPostal(postalCode) })}</p>
        {error ? (
          <p className="riso-error">{t("flyers.nearbyError", { error })}</p>
        ) : !nearby ? (
          <p className="riso-mystores-sub">{t("flyers.nearbyLooking")}</p>
        ) : nearby.length === 0 ? (
          <p className="riso-mystores-sub">{t("flyers.nearbyNone")}</p>
        ) : (
          <>
            <input
              className="riso-mystores-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("flyers.my.search", { count: nearby.length })}
              aria-label={t("flyers.my.search", { count: nearby.length })}
            />
            {yours.length > 0 && (
              <>
                <p className="riso-mystores-section">{t("flyers.my.yourStores")}</p>
                <ul className="riso-mystores-list">{yours.map(row)}</ul>
              </>
            )}
            {others.length > 0 && (
              <>
                <p className="riso-mystores-section">{t("flyers.my.otherStores")}</p>
                <ul className="riso-mystores-list">{others.map(row)}</ul>
              </>
            )}
            {shown.length === 0 && <p className="riso-mystores-sub">{t("flyers.my.noMatch", { query: query.trim() })}</p>}
          </>
        )}
        <button type="button" className="riso-btn primary riso-mystores-done" onClick={onClose}>
          {t("flyers.my.done")}
        </button>
      </div>
    </Popup>
  );
}

// How the last import went, in one box: green when it worked, red when it
// didn't (with why), and a note when some stores' flyers didn't come in.
function ImportStatus({ settings }) {
  if (!settings.lastImportAt) {
    return <p className="riso-mystores-status">{t("flyers.nothingYet")}</p>;
  }
  const when = formatWhen(settings.lastImportAt);
  if (!settings.lastImportOk) {
    const why = importNote(settings);
    return (
      <p className="riso-mystores-status bad" role="status">
        <span className="riso-mystores-status-dot" aria-hidden="true">!</span>
        <span>
          <b>{t("flyers.my.failed", { when })}</b>
          {why && <> {why}</>}
        </span>
      </p>
    );
  }
  const info = settings.lastImportInfo;
  const failures = info?.failures?.length ? info.failures.map((f) => f.store).join(", ") : info?.failed || null;
  return (
    <p className={`riso-mystores-status ok${failures ? " partly" : ""}`} role="status">
      <span className="riso-mystores-status-dot" aria-hidden="true">✓</span>
      <span>
        <b>{t("flyers.my.worked", { when })}</b>{" "}
        {t("flyers.my.workedCount", { count: settings.lastImportCount, source: settings.lastImportSource })}
        {failures && <span className="riso-mystores-status-miss"> {t("flyers.my.missing", { stores: failures })}</span>}
      </span>
    </p>
  );
}

// "My stores", behind the button of the same name: three plain steps (your
// stores, new flyers every Thursday, each store's own flyer), each change
// saved at once with Undo, and the import check and Clear all tucked under
// Import details at the bottom.
function FlyerSettingsPanel({ settings, importing, onImport, onSettingsSaved, onDealsChanged, stores, onClearAll, clearing, canClear, onClose, onToast }) {
  const isPhone = useIsPhone();
  const colors = useMemo(readStoreColors, []);
  const [adding, setAdding] = useState(false);
  const [details, setDetails] = useState(false);
  const [postal, setPostal] = useState(null); // the postal code being typed, or null
  const [error, setError] = useState(null);
  const [nearby, setNearby] = useState(null);

  useEffect(() => {
    if (!settings?.postalCode) return;
    api
      .listFlyerStores(settings.postalCode)
      .then((r) => setNearby(r.stores))
      .catch(() => setNearby(null));
  }, [settings?.postalCode]);

  if (!settings) return null;

  // Saves at once; the screen changes first and goes back if the save fails.
  async function save(patch) {
    const before = settings;
    setError(null);
    onSettingsSaved({ ...settings, ...patch });
    try {
      onSettingsSaved(await api.updateFlyerSettings(patch));
      return true;
    } catch (err) {
      onSettingsSaved(before);
      setError(err.message);
      return false;
    }
  }

  function removeStore(name) {
    const prev = settings.stores;
    save({ stores: prev.filter((s) => s !== name) }).then((ok) => {
      if (ok) onToast?.(t("flyers.my.removed", { store: name }), () => save({ stores: prev }));
    });
  }

  function toggleStore(name, on) {
    const list = settings.stores;
    if (on) save({ stores: list.filter((s) => !(merchantMatches(name, s) || s.toLowerCase() === name.toLowerCase())) });
    else save({ stores: [...list, name] });
  }

  async function savePostal(e) {
    e.preventDefault();
    if (await save({ postalCode: postal })) setPostal(null);
  }

  const noFlyer = (name) => nearby && !nearby.some((m) => merchantMatches(m, name) || m.toLowerCase() === name.toLowerCase());
  const failed = settings.lastImportAt && !settings.lastImportOk;
  // Step 3: your stores' flyers, or this week's stores when none is picked.
  const flyerStores = settings.stores.length ? settings.stores : stores;

  return (
    <section className="riso-flyer-settings riso-mystores" aria-label={t("flyers.settingsPanel")}>
      <div className="riso-mystores-head">
        <div>
          <h3 className="riso-mystores-title">{t("flyers.my.title")}</h3>
          <p className="riso-mystores-sub">{t("flyers.my.sub")}</p>
        </div>
        <button type="button" className="riso-mystores-close" aria-label={t("common.close")} onClick={onClose}>
          ×
        </button>
      </div>

      <div className="riso-mystores-steps">
        <section className="riso-mystores-step" aria-labelledby="mystores-step1">
          <h4 id="mystores-step1" className="riso-mystores-step-title">
            <span className="riso-mystores-num" aria-hidden="true">1</span>
            {t("flyers.my.step1")}
          </h4>
          {postal == null ? (
            <p className="riso-mystores-near">
              {t("flyers.my.near")} <span className="riso-mystores-postal">{formatPostal(settings.postalCode)}</span>
              <button type="button" className="riso-mystores-link" onClick={() => setPostal(formatPostal(settings.postalCode))}>
                {t("flyers.my.change")}
              </button>
            </p>
          ) : (
            <form className="riso-mystores-postal-form" onSubmit={savePostal}>
              <input
                value={postal}
                onChange={(e) => setPostal(e.target.value.toUpperCase())}
                placeholder="H2T 2S3"
                maxLength={7}
                aria-label={t("flyers.my.postalLabel")}
                autoFocus
              />
              <button type="submit" className="riso-btn small primary">
                {t("flyers.save")}
              </button>
              <button type="button" className="riso-btn small" onClick={() => { setPostal(null); setError(null); }}>
                {t("flyers.cancel")}
              </button>
            </form>
          )}
          <ul className="riso-mystores-tiles">
            {settings.stores.map((name) => (
              <li key={name} className={`riso-mystores-tile${noFlyer(name) ? " gone" : ""}`}>
                <StoreMark name={name} colors={colors} />
                <span className="riso-mystores-tile-name">
                  {name}
                  {noFlyer(name) && <small>{t("flyers.my.noFlyer")}</small>}
                </span>
                <button type="button" className="riso-mystores-x" aria-label={t("flyers.my.removeStore", { store: name })} onClick={() => removeStore(name)}>
                  ×
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="riso-mystores-tile add" onClick={() => setAdding(true)}>
                {t("flyers.my.addStore")}
              </button>
            </li>
          </ul>
          {settings.stores.length === 0 && <p className="riso-mystores-sub">{t("flyers.my.none")}</p>}
          {error && <p className="riso-error">{error}</p>}
        </section>

        <section className="riso-mystores-step" aria-labelledby="mystores-step2">
          <h4 id="mystores-step2" className="riso-mystores-step-title">
            <span className="riso-mystores-num" aria-hidden="true">2</span>
            {t("flyers.my.step2")}
          </h4>
          <div className="riso-mystores-auto">
            <Switch on={settings.autoImport} onToggle={() => save({ autoImport: !settings.autoImport })} label={t("flyers.my.auto")} />
            <span>{t("flyers.my.auto")}</span>
          </div>
          <ImportStatus settings={settings} />
          <button type="button" className="riso-btn small" onClick={onImport} disabled={importing}>
            {importing ? t("flyers.my.getting") : failed ? t("flyers.my.tryAgain") : t("flyers.my.getNow")}
          </button>
        </section>

        {flyerStores.length > 0 && (
          <section className="riso-mystores-step" aria-labelledby="mystores-step3">
            <h4 id="mystores-step3" className="riso-mystores-step-title">
              <span className="riso-mystores-num" aria-hidden="true">3</span>
              {t("flyers.my.step3")}
            </h4>
            <p className="riso-mystores-sub">{t("flyers.my.step3Sub")}</p>
            <ul className="riso-mystores-flyers">
              {flyerStores.map((s) => (
                <li key={s}>
                  <FlyerLink tile store={s} href={flyerUrl(s, settings.postalCode)} label={t("flyers.openFlyer", { store: s })} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="riso-mystores-foot">
        <button type="button" className="riso-mystores-details" onClick={() => setDetails((o) => !o)} aria-expanded={details}>
          <span aria-hidden="true">{details ? "▾" : "▸"}</span> {t("flyers.my.details")}
        </button>
        {canClear && (
          <button type="button" className="riso-mystores-link quiet" onClick={onClearAll} disabled={clearing}>
            {clearing ? t("flyers.clearing") : t("flyers.clearAll")}
          </button>
        )}
      </div>
      {details && <ImportReport key={settings.lastImportAt || "none"} onFixed={onDealsChanged} />}

      {adding && (
        <AddStoreSheet
          postalCode={settings.postalCode}
          picked={settings.stores}
          onToggle={toggleStore}
          onClose={() => setAdding(false)}
          colors={colors}
          isPhone={isPhone}
        />
      )}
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
  upcomingEntries = [],
  onPlan,
  onOpenRecipe,
}) {
  const [deals, setDeals] = useState(() => lastDeals);
  const [watchlist, setWatchlist] = useState(new Set());
  const [storeFilter, setStoreFilter] = useState(null);
  const [kind, setKind] = useState(() => readStored(KIND_KEY, "all"));
  const [rank, setRank] = useState(() => readStored(RANK_KEY, "best"));
  const [view, setView] = useState(() => (openDealId != null ? "deals" : readStored(VIEW_KEY, "cook")));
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
  // Cook from the deals marks the recipes already planned from today on.
  const plannedIds = useMemo(
    () => new Set(upcomingEntries.filter((e) => !e.isLeftover && !e.cookedAt).map((e) => e.recipe?.id || e.recipeId).filter(Boolean)),
    [upcomingEntries]
  );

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

  // The other kinds of the same food on this week's list (a card split by
  // product group or form, lib/flyerIngredients.js: whole ham next to sliced
  // ham, fresh potatoes next to frozen ones).
  function kinOf(g) {
    const base = g.key.split("#")[0];
    return ranked.filter((o) => o.key !== g.key && o.key.split("#")[0] === base);
  }

  // Opens another kind's card and brings it into view.
  function openKin(key) {
    setExpanded((prev) => new Set(prev).add(key));
    requestAnimationFrame(() => document.getElementById(cardId(key))?.scrollIntoView({ behavior: "smooth", block: "start" }));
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
  // Each store's 5 best discounts: every store, whatever the filters below say.
  const topDeals = useMemo(
    () => storeTopDeals(storeFilter ? buildIngredients(deals?.deals || [], { storeOrder: stores }) : ingredients, { stores, today }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deals, ingredients, stores, today, lang]
  );
  const allDealsRef = useRef(null);
  // "See all Maxi deals": every deal of that store, nothing else filtered.
  function seeAllAt(store) {
    setStoreFilter(store);
    setQuery("");
    pickKind("all");
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => allDealsRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }));
  }

  if (!deals) return <p className="riso-theme riso-flyers riso-empty">{t("flyers.loading")}</p>;

  const detailRaw = detailId != null ? deals.deals.find((d) => d.id === detailId) : null;
  const detailDeal = detailRaw && {
    ...detailRaw,
    isWatching: watchlist.has((detailRaw.matchName || detailRaw.item).trim().toLowerCase()),
    endsInDays: endsInDays(detailRaw.validUntil),
  };
  const detailGroup = detailDeal ? ingredients.find((g) => g.variants.some((d) => d.id === detailDeal.id)) : null;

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
            className={`riso-btn riso-flyers-mystores${settingsShown ? " on" : ""}`}
            aria-expanded={settingsShown}
            onClick={() => setSettingsOpen((o) => !o)}
          >
            <ShopIcon />
            {t("flyers.my.button")}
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
          onClose={() => setSettingsOpen(false)}
          onToast={onToast}
        />
      )}

      {deals.isMockData && (
        <p className="riso-flyers-sample-note">
          <span className="riso-sticker yellow">{t("flyers.sample")}</span>
          {t("flyers.sampleNote")}
        </p>
      )}

      <div className="riso-flyers-viewbar">
        <Segmented options={FLYER_VIEWS} value={view} onChange={pickView} ariaLabel={t("flyers.viewAria")} />
      </div>

      {view === "cook" ? (
        <CookFromDeals
          recipes={recipes}
          kitchen={kitchen}
          deals={runningDeals}
          plannedIds={plannedIds}
          onPlan={onPlan}
          onOpenRecipe={onOpenRecipe}
          onOpenDeal={(d) => setDetailId(d.id)}
          onOpenGrocery={onOpenGrocery}
        />
      ) : view === "compare" ? (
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
          <StoreTopDeals rows={topDeals} isListedAt={isListedAt} onList={listAt} onOpenDeal={(d) => setDetailId(d.id)} onSeeAll={seeAllAt} />
          <div className="riso-flyers-all-head" ref={allDealsRef}>
            <h3 className="riso-top-title">{t("flyers.top.allDeals")}</h3>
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
          </div>
          <div className="riso-flyer-controls">
            <div className="fnd-searchbar riso-flyer-search">
              <span className="fnd-searchlabel" aria-hidden="true">{t("recipes.search")}</span>
              <input
                type="search"
                value={query}
                placeholder={t("flyers.searchPlaceholder", { count: formatNumber(itemCount) })}
                aria-label={t("flyers.searchAria")}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShown(PAGE);
                }}
              />
            </div>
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
                  kin={expanded.has(g.key) ? kinOf(g) : []}
                  onOpenKin={openKin}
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

      <SavingsScoreboard />

      {detailDeal && (
        <DealDetailModal
          deal={detailDeal}
          others={(detailGroup?.variants || []).filter((d) => d.id !== detailDeal.id)}
          onList={detailGroup ? () => listAt(detailGroup, detailDeal) : undefined}
          listedAt={detailGroup ? (listedName(detailGroup) ? (storeOfCore.get(groceryCore(listedName(detailGroup))) ?? "") : null) : undefined}
          onClose={() => setDetailId(null)}
          onToggleWatch={() => toggleWatch(detailDeal)}
          onOpenOther={(o) => setDetailId(o.id)}
          postalCode={importSettings?.postalCode}
        />
      )}
    </div>
  );
}
