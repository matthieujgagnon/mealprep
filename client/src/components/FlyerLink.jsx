import { useMemo } from "react";
import { colorOfStore, readStoreColors, textOn } from "../lib/storeColors.js";
import { t } from "../i18n/index.js";

// The one way to open a flyer, everywhere: a little flyer in the store's
// colour (folded corner, yellow SALE sticker, grey lines), opening in a new
// tab. `tile` is the big one in a grid (My stores); the default is a row with
// a small flyer beside its words (the deal card). `href` is the store's
// flyer (lib/flyerLinks.js flyerUrl) or an uploaded flyer page; `title` and
// `sub` say which, and `label` is what a screen reader hears.
export function FlyerLink({ store, href, title, sub, label, tile = false }) {
  const colors = useMemo(readStoreColors, []);
  const bg = colorOfStore(colors, store);
  if (tile) {
    return (
      <a className="riso-mystores-flyer" href={href} target="_blank" rel="noreferrer" aria-label={label}>
        <span className="riso-mystores-flyer-top" style={{ background: bg, color: textOn(bg) }}>
          {store}
        </span>
        <span className="riso-mystores-flyer-sale" aria-hidden="true">
          {t("flyers.my.saleSticker")}
        </span>
        <span className="riso-mystores-flyer-lines" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="riso-mystores-flyer-open" aria-hidden="true">
          {t("flyers.my.open")}
        </span>
      </a>
    );
  }
  return (
    <a className="riso-flyer-link" href={href} target="_blank" rel="noreferrer" aria-label={label}>
      <span className="riso-flyer-link-thumb" aria-hidden="true">
        <span className="riso-flyer-link-thumb-top" style={{ background: bg }} />
        <span className="riso-flyer-link-thumb-sale" />
        <i />
        <i />
      </span>
      <span className="riso-flyer-link-text" aria-hidden="true">
        <strong>{title}</strong>
        {sub && <small>{sub}</small>}
      </span>
      <span className="riso-flyer-link-open" aria-hidden="true">
        {t("flyers.my.open")}
      </span>
    </a>
  );
}
