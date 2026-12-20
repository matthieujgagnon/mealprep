import { getLang, t } from "../i18n/index.js";

// When something happened, on the Friends page and a group's shelf: "today", "yesterday", the
// weekday within the last week ("Thursday"), else a short date ("Dec 12"). Days are the viewer's own.
export function whenLabel(iso, now = new Date()) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const locale = getLang() === "fr" ? "fr-CA" : "en-CA";
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  if (days <= 0) return t("sharing.hub.today");
  if (days === 1) return t("sharing.hub.yesterday");
  if (days < 7) return date.toLocaleDateString(locale, { weekday: "long" });
  return date.toLocaleDateString(locale, { month: "short", day: "numeric" });
}
