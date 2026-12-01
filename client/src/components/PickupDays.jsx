import { useEffect, useRef, useState } from "react";
import { dict, t } from "../i18n/index.js";

// "When is pickup?": the account's compost, recycling and garbage days (the account menu's "Pickup
// days"). Design: the "Cookbook | Check-in" canvas, screen 2, on the first open's page (`.fo`, plus
// `.pk-*`). Each bin is a row of seven day buttons, Monday first; one day at most, and a tap on the
// chosen day clears it (a town without compost pickup leaves it empty). One switch: remind me the
// evening before. Nothing is saved until Save.
//
//   pickup   { compost, recycling, garbage, remind }: a day 0 (Monday) to 6, or null
//   onSave   (pickup) => Promise: saves it on the account
//   onClose  () => void
export const PICKUP_BINS = ["compost", "recycling", "garbage"];

export function PickupDays({ pickup, onSave, onClose }) {
  const [draft, setDraft] = useState(pickup);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const top = useRef(null);
  useEffect(() => {
    top.current?.focus?.();
  }, []);
  const days = dict().days.long;

  async function save() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave(draft);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <div className="riso-theme fo pk" role="dialog" aria-modal="true" aria-labelledby="pk-title">
      <div className="fo-page">
        <div className="fo-bar">
          <button type="button" className="fo-link" onClick={onClose}>
            {t("pickup.cancel")}
          </button>
        </div>
        <h1 id="pk-title" className="fo-title small" tabIndex={-1} ref={top}>
          {t("pickup.title")} <span className="accent">{t("pickup.titleAccent")}</span>
        </h1>
        <p className="fo-lede pk-lede">{t("pickup.lede")}</p>
        <div className="pk-bins">
          {PICKUP_BINS.map((bin) => (
            <section key={bin} className={`pk-bin ${bin}`} aria-label={t(`pickup.bin.${bin}`)}>
              <header>
                <h2>{t(`pickup.bin.${bin}`)}</h2>
                <span>{draft[bin] == null ? t("pickup.notSet") : days[draft[bin]]}</span>
              </header>
              <div className="pk-days">
                {days.map((name, day) => (
                  <button
                    key={name}
                    type="button"
                    className={`pk-day${draft[bin] === day ? " on" : ""}`}
                    aria-pressed={draft[bin] === day}
                    aria-label={name}
                    onClick={() => setDraft((prev) => ({ ...prev, [bin]: prev[bin] === day ? null : day }))}
                  >
                    {name.charAt(0).toUpperCase()}
                  </button>
                ))}
              </div>
            </section>
          ))}
          <button type="button" className="pk-remind" role="switch" aria-checked={draft.remind} onClick={() => setDraft((prev) => ({ ...prev, remind: !prev.remind }))}>
            <span className="pk-remind-text">
              <strong>{t("pickup.remind")}</strong>
              <span>{t("pickup.remindSub")}</span>
            </span>
            <span className={`pk-switch${draft.remind ? " on" : ""}`} aria-hidden="true">
              <span />
            </span>
          </button>
        </div>
        <div className="fo-foot stacked">
          {failed && <p className="fo-error" role="alert">{t("pickup.failed")}</p>}
          <button type="button" className="fo-next wide" disabled={busy} onClick={save}>
            {t("pickup.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
