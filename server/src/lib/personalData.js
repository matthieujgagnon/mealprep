import { prisma } from "./prisma.js";
import { msg } from "./i18n.js";
import { makeZip } from "./zip.js";

// Law 25 (Quebec): everything the app keeps about one person, for the two
// admin buttons on Admin › Members (routes/admin.js):
//  - "Download their info": a .zip with report.html (a readable page in the
//    person's language), data.json (all of it, for another app: the
//    portability right) and the photos and flyer files they uploaded;
//  - "Delete account…": the account and everything below go in one delete.
//
// RELATIONS lists every list on User in schema.prisma, so nothing is left out
// of the report. personalData.test.js fails when a new one is added to User and
// not here. Every one of them goes with the account (onDelete: Cascade), except
// ingredientNameChanges: an admin's edits to the shared names table stay for
// everyone and only lose the link to the account (SetNull).
//
// `group` is the report's section, `name` the one line each row gets on the
// readable page (data.json has every field).
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");

export const RELATIONS = {
  sessions: { group: "account", name: (r) => `${day(r.createdAt)} → ${day(r.expiresAt)}` },
  passwordResetTokens: { group: "account", name: (r) => day(r.createdAt) },
  flyerSettings: { group: "account", name: (r) => r.postalCode },
  inventorySections: { group: "account", name: (r) => r.label || r.sectionId },
  pantryLocations: { group: "account", name: (r) => r.name },
  recipes: { group: "recipes", name: (r) => r.title },
  recipeCategories: { group: "recipes", name: (r) => r.name },
  recipeImages: { group: "recipes", name: (r) => `photos/${imageFile(r)}` },
  plannerEntries: { group: "planner", name: (r) => `${plannedDay(r)} · ${r.mealType} · ${r.recipe?.title ?? ""}` },
  groceryExtraItems: { group: "grocery", name: (r) => r.name },
  groceryCheckedItems: { group: "grocery", name: (r) => r.core },
  groceryItemOverrides: { group: "grocery", name: (r) => r.key },
  grocerySections: { group: "grocery", name: (r) => r.name },
  groceryAssignments: { group: "grocery", name: (r) => r.core },
  pantryStaples: { group: "grocery", name: (r) => r.core },
  savingsTrips: { group: "grocery", name: (r) => `${day(r.createdAt)} · ${Number(r.total).toFixed(2)} $` },
  pantryInventoryItems: { group: "inventory", name: (r) => r.name },
  pantryRemovedItems: { group: "inventory", name: (r) => `${day(r.removedAt)} · ${r.item?.name ?? ""}` },
  pantryConsumptionLogs: { group: "inventory", name: (r) => `${day(r.createdAt)} · ${r.name} · ${r.action}` },
  inventoryLinks: { group: "inventory", name: (r) => `${r.recipeLabel} = ${r.itemLabel}` },
  exampleRemoval: { group: "inventory", name: (r) => day(r.removedAt) },
  flyerUploads: { group: "flyers", name: (r) => `flyers/${flyerFile(r)}` },
  flyerDeals: { group: "flyers", name: (r) => `${r.store ?? ""} · ${r.item}` },
  watchlistItems: { group: "flyers", name: (r) => r.matchName },
  feedback: { group: "messages", name: (r) => `${day(r.createdAt)} · ${r.message}` },
  aiUsage: { group: "counts", name: (r) => `${r.day} · ${r.count}` },
  usageEvents: { group: "counts", name: (r) => `${day(r.createdAt)} · ${r.name}${r.detail ? ` · ${r.detail}` : ""}` },
  // Sharing with friends (lib/sharing.js): who the person is friends with (the other person's id
  // only: their name is theirs) and the links they made (dates only: the token is a key).
  friendshipsA: { group: "account", name: (r) => `${day(r.createdAt)} · ${r.userBId}` },
  friendshipsB: { group: "account", name: (r) => `${day(r.createdAt)} · ${r.userAId}` },
  shareLinks: { group: "recipes", name: (r) => `${day(r.createdAt)} → ${day(r.expiresAt)}` },
  groupMemberships: { group: "account", name: (r) => `${day(r.createdAt)} · ${r.groupId} · ${r.status}` },
  groupShares: { group: "recipes", name: (r) => `${day(r.createdAt)} · ${r.groupId} · ${r.recipeId}` },
  // Family vote (routes/family.js): the people the account keeps profiles for (names, roles, diets)
  // and each week's ballot, votes and away days.
  familyMembers: { group: "account", name: (r) => `${r.name} · ${r.role}` },
  // About you (routes/aboutYou.js): what the person told the app about themselves (data.json has
  // every answer).
  aboutYou: { group: "account", name: (r) => [r.city, r.postalCode, r.birthMonth ? `${r.birthYear ?? "—"}-${r.birthMonth}-${r.birthDay ?? "—"}` : null].filter(Boolean).join(" · ") || "—" },
  // The profile photo (lib/profilePhoto.js): the file itself is in the zip as photos/profile.jpg.
  profilePhoto: { group: "account", name: () => "photos/profile.jpg" },
  // Alerts (lib/alerts.js): the devices that said yes. Dates only: the address and keys work as a key.
  pushDevices: { group: "account", name: (r) => day(r.createdAt) },
  familyWeeks: { group: "planner", name: (r) => `${r.weekStart} · ${r.nominations?.length ?? 0}` },
  ingredientNameChanges: { group: "counts", name: (r) => `${r.enOne} / ${r.frOne}` },
};

export const GROUPS = ["account", "recipes", "planner", "grocery", "inventory", "flyers", "messages", "counts"];

// Never in the report: the scrambled password, and anything that works as a
// key. A session's id IS the sign-in cookie, and a reset token's id is the
// link, so those two lists keep their dates only.
const ACCOUNT_LEFT_OUT = new Set(["passwordHash", "inviteCodeId"]);
const KEYS_ONLY_DATES = {
  sessions: ({ createdAt, expiresAt }) => ({ createdAt, expiresAt }),
  passwordResetTokens: ({ createdAt, expiresAt, usedAt }) => ({ createdAt, expiresAt, usedAt }),
  pushDevices: ({ createdAt }) => ({ createdAt }),
  shareLinks: ({ recipeId, groupId, createdAt, expiresAt }) => ({ recipeId, groupId, createdAt, expiresAt }),
};

function include() {
  const out = {};
  for (const key of Object.keys(RELATIONS)) out[key] = true;
  out.recipes = { include: { ingredients: true } };
  out.plannerEntries = { include: { recipe: { select: { title: true } } } };
  out.familyWeeks = { include: { nominations: true, votes: true, away: true } };
  // The files themselves are read one at a time in personalReport.
  out.recipeImages = { select: { id: true, mimeType: true, createdAt: true } };
  out.profilePhoto = { select: { mimeType: true, updatedAt: true } };
  out.flyerUploads = { select: { id: true, source: true, mimeType: true, createdAt: true } };
  out.feedback = { include: { screenshot: { select: { type: true, createdAt: true } } } };
  return out;
}

// The person's data as plain JSON-ready objects, or null when there is no such account.
export async function collectPersonalData(userId, db = prisma) {
  const user = await db.user.findUnique({ where: { id: userId }, include: include() });
  if (!user) return null;
  const account = {};
  const lists = {};
  for (const [key, value] of Object.entries(user)) {
    if (RELATIONS[key]) {
      const rows = value == null ? [] : Array.isArray(value) ? value : [value];
      lists[key] = KEYS_ONLY_DATES[key] ? rows.map(KEYS_ONLY_DATES[key]) : rows;
    } else if (!ACCOUNT_LEFT_OUT.has(key)) {
      account[key] = value;
    }
  }
  return { account, lists };
}

// How many rows of each kind: what the delete check shows.
export function personalCounts(data) {
  const counts = {};
  for (const key of Object.keys(RELATIONS)) counts[key] = data.lists[key]?.length ?? 0;
  return counts;
}

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/heic": "heic", "application/pdf": "pdf" };
function imageFile(r) {
  return `${r.id}.${EXT[r.mimeType] ?? "bin"}`;
}
function flyerFile(r) {
  const safe = String(r.source || "flyer").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "flyer";
  return `${safe}-${r.id}.${EXT[r.mimeType] ?? "bin"}`;
}
function plannedDay(r) {
  const d = new Date(`${r.weekStart}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return r.weekStart;
  d.setUTCDate(d.getUTCDate() + (r.dayOfWeek ?? 0));
  return d.toISOString().slice(0, 10);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// The readable page, in the person's own language (fr unless they chose en).
export function reportHtml(data, made = new Date()) {
  const lang = data.account.locale === "en" ? "en" : "fr";
  const m = (key, vars) => escapeHtml(msg(lang, `report.${key}`, vars));
  const a = data.account;
  const accountLines = [
    [m("field.email"), a.email],
    [m("field.name"), a.name || "—"],
    [m("field.language"), a.locale || "—"],
    [m("field.signedUp"), day(a.createdAt)],
    [m("field.lastActive"), day(a.lastActiveAt) || "—"],
    [m("field.shareUsage"), a.shareUsage ? m("yes") : m("no")],
    [m("field.friendsTab"), a.friendsTab === false ? m("no") : m("yes")],
    [m("field.showCooking"), a.showCooking === true ? m("yes") : a.showCooking === false ? m("no") : m("notAsked")],
  ];
  const parts = [];
  for (const group of GROUPS) {
    const blocks = [];
    for (const [key, rel] of Object.entries(RELATIONS)) {
      if (rel.group !== group) continue;
      const rows = data.lists[key] ?? [];
      if (!rows.length) continue;
      const items = rows.map((r) => `<li>${escapeHtml(rel.name(r))}</li>`).join("");
      blocks.push(`<h3>${m(`table.${key}`)} <span class="n">${rows.length}</span></h3><ul>${items}</ul>`);
    }
    const head = `<h2>${m(`group.${group}`)}</h2>`;
    if (group === "account") {
      const dl = accountLines.map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(v)}</dd>`).join("");
      parts.push(`<section>${head}<dl>${dl}</dl>${blocks.join("")}</section>`);
    } else {
      parts.push(`<section>${head}${blocks.length ? blocks.join("") : `<p class="none">${m("none")}</p>`}</section>`);
    }
  }
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${m("title")}</title>
<style>
body{margin:0;background:#f4f1ea;color:#16181f;font:16px/1.5 system-ui,sans-serif}
main{max-width:820px;margin:0 auto;padding:40px 24px}
.eyebrow{font:500 12px ui-monospace,monospace;letter-spacing:.12em;color:#5e5b52;text-transform:uppercase}
h1{font-size:34px;line-height:1.15;margin:6px 0 12px}
section{background:#fff;border:2px solid #16181f;border-radius:14px;padding:20px 24px;margin:18px 0}
h2{margin:0 0 10px;font-size:22px}
h3{margin:16px 0 4px;font-size:16px}
.n{font:500 12px ui-monospace,monospace;background:#e4e4ff;color:#2323ff;border-radius:99px;padding:1px 8px;margin-left:6px}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0}
dt{font-weight:600}dd{margin:0}
ul{margin:0;padding-left:20px}
.none{color:#5e5b52;margin:0}
.note{background:#fff1a8;border-radius:12px;padding:14px 18px}
</style>
</head>
<body>
<main>
<div class="eyebrow">${m("eyebrow", { date: day(made) })}</div>
<h1>${m("heading", { email: a.email })}</h1>
<p>${m("intro")}</p>
${parts.join("\n")}
<p class="note">${m("why")}</p>
<p class="note">${m("fix")}</p>
</main>
</body>
</html>
`;
}

// The .zip for "Download their info": report.html, data.json and the files
// they uploaded. Returns null when there is no such account.
export async function personalReport(userId, { db = prisma, now = new Date() } = {}) {
  const data = await collectPersonalData(userId, db);
  if (!data) return null;
  const files = [];
  for (const image of data.lists.recipeImages) {
    const row = await db.recipeImage.findUnique({ where: { id: image.id }, select: { data: true } });
    if (row) files.push({ name: `photos/${imageFile(image)}`, data: Buffer.from(row.data) });
  }
  if (data.lists.profilePhoto.length > 0) {
    const row = await db.profilePhoto.findUnique({ where: { userId }, select: { data: true } });
    if (row) files.push({ name: "photos/profile.jpg", data: Buffer.from(row.data) });
  }
  for (const upload of data.lists.flyerUploads) {
    const row = await db.flyerUpload.findUnique({ where: { id: upload.id }, select: { data: true } });
    if (row) files.push({ name: `flyers/${flyerFile(upload)}`, data: Buffer.from(row.data) });
  }
  for (const item of data.lists.feedback) {
    if (!item.screenshot) continue;
    const row = await db.feedbackScreenshot.findUnique({ where: { feedbackId: item.id }, select: { body: true } });
    if (row) files.push({ name: `feedback/${item.id}.jpg`, data: Buffer.from(row.body) });
  }
  const json = { madeAt: now.toISOString(), account: data.account, ...data.lists };
  const zip = makeZip(
    [
      { name: "report.html", data: reportHtml(data, now) },
      { name: "data.json", data: JSON.stringify(json, null, 2) },
      ...files,
    ],
    now
  );
  return { zip, fileName: reportFileName(data.account.email, now), counts: personalCounts(data) };
}

export function reportFileName(email, now = new Date()) {
  const who = String(email || "").split("@")[0].replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "account";
  return `cookbook-${who}-${day(now)}.zip`;
}

// "Delete account…": the account and everything it holds (every list above
// cascades), and one line in PrivacyRequest with the kind and the date only,
// no name or email, so it can be shown that requests were handled. Signs the
// person out everywhere (their sessions go too). Returns false when there was
// no such account. The saved copy of the week's deals built from their own
// uploads (DealsCache "own:<id>") goes in the same save.
export async function deleteAccount(userId, db = prisma) {
  try {
    await db.$transaction([
      db.dealsCache.deleteMany({ where: { key: `own:${userId}` } }),
      db.user.delete({ where: { id: userId } }),
      db.privacyRequest.create({ data: { kind: "delete" } }),
    ]);
    return true;
  } catch (err) {
    if (err?.code === "P2025") return false;
    throw err;
  }
}
