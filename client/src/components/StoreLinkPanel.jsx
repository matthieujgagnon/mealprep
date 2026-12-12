import { useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";

// « Coller un lien » / "Paste a store link": a grocery store's product link becomes one row of
// the Inventory confirmation sheet (server/src/lib/storeLink.js reads it). Like every way of
// adding, nothing is added until that sheet is confirmed, and Cancel adds nothing (CLAUDE.md).
// When the store won't let the page be read (Metro), the name, barcode and shelf still come from
// the link, and the sheet's intro says the photo and size are missing.
export function StoreLinkPanel({ onRequestInventoryAdd, onDone }) {
  const [url, setUrl] = useState("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState(null);

  async function read(e) {
    e.preventDefault();
    const link = url.trim();
    if (!link || reading) return;
    setReading(true);
    setError(null);
    let draft;
    try {
      draft = await api.readStoreLink(link);
    } catch (err) {
      setError(err.message);
      setReading(false);
      return;
    }
    setReading(false);
    const store = draft.store || t("inventory.storeLink.theStore");
    // The link box closes as the sheet opens, so only one window is on screen.
    onDone?.();
    await onRequestInventoryAdd(
      [
        {
          ref: 0,
          name: draft.name,
          quantity: draft.quantity,
          unit: draft.unit,
          location: draft.location,
          // A prepared meal shows on Prepared meals, kept where the store keeps it.
          shelf: draft.isPreparedMeal ? "prepared" : undefined,
          isPreparedMeal: draft.isPreparedMeal,
          imageUrl: draft.imageUrl,
        },
      ],
      {
        title: t("inventory.storeLink.sheetTitle"),
        intro: draft.pageRead
          ? t("inventory.storeLink.introRead", { store })
          : t("inventory.storeLink.introLinkOnly", { store }),
      }
    );
  }

  return (
    <form className="riso-storelink" onSubmit={read}>
      <label className="riso-storelink-label" htmlFor="riso-storelink-url">
        {t("inventory.storeLink.label")}
      </label>
      <div className="riso-storelink-row">
        <input
          id="riso-storelink-url"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://www.metro.ca/…/p/…"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={reading}
          autoFocus
        />
        <button type="submit" className="riso-inv-btn primary" disabled={reading || !url.trim()}>
          {reading ? t("inventory.reading") : t("inventory.storeLink.get")}
        </button>
      </div>
      <p className="riso-storelink-hint">{t("inventory.storeLink.hint")}</p>
      {error && <p className="riso-confirm-error">{error}</p>}
    </form>
  );
}
