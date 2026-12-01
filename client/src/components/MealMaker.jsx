import { useMemo, useState } from "react";
import { Popup } from "./RisoControls.jsx";
import { ItemPhoto } from "./ItemPhoto.jsx";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { useDeals } from "../lib/dealsStore.js";
import { PLATE_KINDS, makerTiles, plateParts, plateReady, plateTitle, saleMark } from "../lib/mealMaker.js";
import { t } from "../i18n/index.js";

// The meal maker (« Composer un repas », design: the "Cookbook | Meal Maker" mockup, Dec 1 2026):
// opened from an empty Planner slot's card. Three rows of tiles, Protein, Starch and Vegetables
// (lib/mealMaker.js makerTiles: what you have, then this week's deals, then the usual foods); one
// protein, one starch, as many vegetables as you like. The plate fills in as you tap, after Canada's
// Food Guide (half vegetables, a quarter protein, a quarter starch). "Add to <slot>" saves the plate
// (POST /api/recipes/plate) and plans it in that slot, through the caller's `onSave`.
//
//   slotName  "Thursday supper", for the button
//   kitchen   { inventory } for the matcher
//   onSave(parts, title)  resolves when planned; a rejection shows its message
//   onClose

const ROW_TITLE = { protein: "mealMaker.protein", starch: "mealMaker.starch", veg: "mealMaker.veg" };
const EMPTY = { protein: null, starch: null, veg: [] };

export function MealMaker({ slotName, kitchen, onSave, onClose }) {
  const isPhone = useIsPhone();
  const { deals } = useDeals();
  const rows = useMemo(() => Object.fromEntries(PLATE_KINDS.map((kind) => [kind, makerTiles(kind, { deals, kitchen })])), [deals, kitchen]);
  const [picks, setPicks] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const isOn = (kind, tile) => (kind === "veg" ? picks.veg.some((v) => v.key === tile.key) : picks[kind]?.key === tile.key);

  function toggle(kind, tile) {
    setError(null);
    setPicks((p) => {
      if (kind !== "veg") return { ...p, [kind]: p[kind]?.key === tile.key ? null : tile };
      const has = p.veg.some((v) => v.key === tile.key);
      return { ...p, veg: has ? p.veg.filter((v) => v.key !== tile.key) : [...p.veg, tile] };
    });
  }

  // A plate picked for you: what you have or what's on sale first, a different one each time.
  function surprise() {
    const pickFrom = (kind, avoid) => {
      const tiles = rows[kind];
      const good = tiles.filter((tile) => tile.have || tile.saving);
      const pool = (good.length ? good : tiles).filter((tile) => tile.key !== avoid?.key);
      const from = pool.length ? pool : tiles;
      return from[Math.floor(Math.random() * from.length)] || null;
    };
    setError(null);
    setPicks((p) => ({ protein: pickFrom("protein", p.protein), starch: pickFrom("starch", p.starch), veg: [pickFrom("veg", p.veg[0])].filter(Boolean) }));
  }

  const ready = plateReady(picks);
  const parts = plateParts(picks);
  const picked = [picks.protein, picks.starch, ...picks.veg].filter(Boolean);
  const title = parts.length ? plateTitle(parts) : null;
  const haveCount = picked.filter((tile) => tile.have).length;
  const saleCount = picked.filter((tile) => !tile.have && tile.saving).length;
  const buyCount = picked.length - haveCount;

  async function save() {
    if (!ready || saving) return;
    setSaving(true);
    try {
      await onSave(parts, plateTitle(parts));
    } catch (err) {
      setError(err?.message || t("mealMaker.failed"));
      setSaving(false);
    }
  }

  return (
    <Popup label={t("mealMaker.title")} onClose={onClose} isPhone={isPhone} narrow>
      <div className="mm">
        <h2 className="riso-storagesheet-title">{t("mealMaker.title")}</h2>

        <div className="mm-plate">
          <PlateDrawing picks={picks} />
          <ul className="mm-legend">
            {PLATE_KINDS.map((kind) => {
              const names = kind === "veg" ? picks.veg.map((v) => v.label).join(" + ") : picks[kind]?.label;
              return (
                <li key={kind} className={`mm-legend-row ${kind}`}>
                  <span className="mm-dot" aria-hidden="true" />
                  <span className="mm-legend-text">
                    <span className={`mm-legend-name${names ? "" : " none"}`}>{names || t("mealMaker.pickOne")}</span>
                    <span className="mm-legend-share">{t(`mealMaker.share.${kind}`)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {PLATE_KINDS.map((kind) => (
          <section key={kind} className="mm-row" aria-label={t(ROW_TITLE[kind])}>
            <div className="mm-row-head">
              <h3 className="mm-row-title">{t(ROW_TITLE[kind])}</h3>
              <span className="mm-row-hint">{t(kind === "veg" ? "mealMaker.hintVeg" : "mealMaker.hintOne")}</span>
            </div>
            <div className="mm-tiles">
              {rows[kind].map((tile) => {
                const on = isOn(kind, tile);
                const mark = !tile.have && saleMark(tile.saving);
                return (
                  <button key={tile.key} type="button" className={`mm-tile ${kind}${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle(kind, tile)}>
                    {on && (
                      <span className="mm-check" aria-hidden="true">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 12l6 6L20 6" />
                        </svg>
                      </span>
                    )}
                    <ItemPhoto item={{ name: tile.name }} />
                    <span className="mm-tile-name">{tile.label}</span>
                    {tile.have ? (
                      <span className="mm-badge have">{t("mealMaker.have")}</span>
                    ) : mark ? (
                      <span className="mm-badge sale">{mark}</span>
                    ) : (
                      <span className="mm-badge none" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ))}

        <div className="mm-sum" aria-live="polite">
          <p className="mm-sum-title">{title ? (ready ? title : `${title}…`) : t("mealMaker.empty")}</p>
          <div className="mm-facts">
            {!ready && <span className="mm-fact">{t("mealMaker.tapEach")}</span>}
            {ready && haveCount > 0 && <span className="mm-fact have">{t("mealMaker.youHave", { count: haveCount })}</span>}
            {ready && saleCount > 0 && <span className="mm-fact sale">{t("mealMaker.onSale", { count: saleCount })}</span>}
            {ready && buyCount > 0 && <span className="mm-fact">{t("mealMaker.toBuy", { count: buyCount })}</span>}
          </div>
          {error && <p className="riso-storagesheet-error">{error}</p>}
          <div className="mm-actions">
            <button type="button" className="riso-btn" onClick={surprise} disabled={saving}>
              {t("mealMaker.surprise")}
            </button>
            <button type="button" className="riso-btn primary" onClick={save} disabled={!ready || saving}>
              {t("mealMaker.add", { slot: slotName })}
            </button>
          </div>
        </div>
      </div>
    </Popup>
  );
}

// The plate: half vegetables (left), a quarter protein (top right), a quarter starch (bottom
// right), each grey until picked.
function PlateDrawing({ picks }) {
  const fill = (kind, on) => (on ? `var(--mm-${kind})` : "var(--riso-track)");
  return (
    <svg className="mm-plate-svg" viewBox="0 0 132 132" role="img" aria-label={t("mealMaker.plateAria")}>
      <circle cx="66" cy="66" r="63" fill="var(--riso-surface)" stroke="var(--riso-ink)" strokeWidth="2" />
      <path d="M66 66 L66 14 A52 52 0 0 0 66 118 Z" fill={fill("veg", picks.veg.length > 0)} />
      <path d="M66 66 L66 14 A52 52 0 0 1 118 66 Z" fill={fill("protein", !!picks.protein)} />
      <path d="M66 66 L118 66 A52 52 0 0 1 66 118 Z" fill={fill("starch", !!picks.starch)} />
      <line x1="66" y1="14" x2="66" y2="118" stroke="var(--riso-surface)" strokeWidth="2.5" />
      <line x1="66" y1="66" x2="118" y2="66" stroke="var(--riso-surface)" strokeWidth="2.5" />
    </svg>
  );
}
