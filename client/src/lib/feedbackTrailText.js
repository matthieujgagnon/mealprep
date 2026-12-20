import { dict, t } from "../i18n/index.js";
import { formatDate } from "../i18n/format.js";
import { pageKey } from "./admin.js";

// How a feedback's trail (lib/feedbackTrail.js) reads, in the reader's language: in
// the Feedback form's "See exactly what's sent", in the admin Feedback inbox's
// timeline and in its "Copy for Claude". One reader for all three.

export const trailClock = (at) => formatDate(at, { hour: "numeric", minute: "2-digit" });

// A page's name ("Grocery"), or its raw name when the app has no word for it.
export function pageName(page) {
  const key = pageKey(page);
  return key ? t(key) : String(page || "?");
}

// The app's words for a label key, with "…" where a name went ("Check off …").
export function labelText(key) {
  let node = dict();
  for (const part of String(key || "").split(".")) node = node && typeof node === "object" ? node[part] : undefined;
  if (node && typeof node === "object") node = node.other ?? node.one;
  if (typeof node !== "string") return null;
  return node.replace(/\{\w+\}/g, "…");
}

// One step as a line. `titles` maps a recipe id to its title (the inbox only).
export function stepText(step, titles = {}) {
  if (step.kind === "page") return t("feedback.trail.page", { page: pageName(step.page) });
  if (step.kind === "recipe") {
    const title = titles[step.id];
    return title ? t("feedback.trail.recipeNamed", { title }) : t("feedback.trail.recipe");
  }
  const label = step.key ? labelText(step.key) : null;
  return label ? t("feedback.trail.tap", { label }) : t("feedback.trail.tapUnknown");
}

// One problem as a line.
export function problemText(problem) {
  if (problem.kind === "crash") return t("feedback.trail.crash", { name: problem.name || "Error" });
  const route = `${problem.method || "GET"} ${problem.path || "/"}`;
  if (problem.kind === "slow") return t("feedback.trail.slow", { route, seconds: Math.round((problem.ms || 0) / 1000) });
  if (!problem.status) return t("feedback.trail.noAnswer", { route });
  return t("feedback.trail.request", { route, status: problem.status });
}

// What was open, as one line: "Grocery · Add item · a recipe card".
export function openText(open, titles = {}) {
  if (!open) return "";
  const parts = [pageName(open.page), ...(open.dialogs || []).map((key) => labelText(key)).filter(Boolean)];
  if (open.recipeId) parts.push(titles[open.recipeId] ? t("feedback.trail.recipeCardNamed", { title: titles[open.recipeId] }) : t("feedback.trail.recipeCard"));
  return parts.join(" · ");
}

// Steps and problems in one list, oldest first: [{ at, text, problem }].
export function timeline(trail, titles = {}) {
  const rows = [
    ...(trail?.steps || []).map((step) => ({ at: step.at, text: stepText(step, titles), problem: false })),
    ...(trail?.problems || []).map((problem) => ({ at: problem.at, text: problemText(problem), problem: true })),
  ];
  return rows.sort((a, b) => new Date(a.at) - new Date(b.at));
}

// The whole feedback as plain text, to paste into a Claude thread ("Copy for Claude").
// In the reader's language; the details are the raw values, which Claude reads as they are.
export function reportForClaude(item, titles = {}) {
  const lines = [
    `Feedback (${t(`feedback.kinds.${item.kind}`)}) from ${item.email ?? "?"}, ${new Date(item.createdAt).toISOString()}`,
    `Page: ${pageName(item.page)} · ${item.locale} · ${item.device} ${item.screen} · ${item.browser} · app ${item.appVersion}${item.errorName ? ` · error ${item.errorName}` : ""}`,
    `Message: ${item.message}`,
  ];
  if (item.expected) lines.push(`Expected: ${item.expected}`);
  const rows = timeline(item.trail, titles);
  if (rows.length) {
    lines.push("What happened (oldest first):");
    for (const row of rows) lines.push(`- ${new Date(row.at).toISOString().slice(11, 19)} UTC ${row.problem ? "PROBLEM " : ""}${row.text}`);
  }
  if (item.trail?.open) lines.push(`Open when sent: ${openText(item.trail.open, titles)}`);
  if (item.hasScreenshot) lines.push("A screenshot came with it (see the Feedback inbox).");
  if (!item.trail) lines.push("(No steps were sent with this one.)");
  return lines.join("\n");
}
