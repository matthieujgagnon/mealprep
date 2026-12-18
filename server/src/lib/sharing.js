import { randomBytes } from "node:crypto";

// Sharing recipes with friends (design: the "Cookbook | Sharing with friends" canvas, Dec 2026).
// Four rules hold everywhere:
//  - Both say yes: nothing arrives from someone you are not friends with. A share link is the
//    friend request: whoever SAVES it becomes the sender's friend (routes/share.js).
//  - A copy, not a link: a shared recipe is copied into the friend's account (copyRecipeTo). They
//    can change theirs; the sender's never changes.
//  - Private by default: friends only ever see each other's first name and the recipes they send.
//    Never an email, a plan, an Inventory or what anyone buys.
//  - Leave anytime: removing a friend deletes only the Friendship row; copies stay put.

export const LINK_DAYS = 14; // a share link stops working after two weeks
const DAY_MS = 24 * 60 * 60 * 1000;

// A random token for /share/<token>: 18 bytes, 24 URL-safe characters.
export function newToken() {
  return randomBytes(18).toString("base64url");
}

export function linkExpiry(now = new Date()) {
  return new Date(now.getTime() + LINK_DAYS * DAY_MS);
}

// The pair of ids in the order the Friendship table keeps them (the smaller first), so one pair
// is one row whoever asks.
export function pairOf(a, b) {
  return a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a };
}

// What a friend sees of someone: the name Home uses (the nickname, else the first word of the
// full name). Never the email. Null when the account has neither.
export function friendName(user) {
  const nick = user?.nickname?.trim();
  if (nick) return nick;
  const first = user?.name?.trim().split(/\s+/)[0];
  return first || null;
}

const IMAGE_PATH = /^\/api\/recipe-images\/([A-Za-z0-9_-]+)$/;

// The fields of a recipe that travel with a copy. Not its place in the sender's account
// (Cookbook, category, position, hidden from Makeable) and not its example mark.
const COPIED = [
  "title",
  "sourceUrl",
  "notes",
  "baseServings",
  "prepTimeMinutes",
  "cookTimeMinutes",
  "fridgeLifeDays",
  "instructions",
  "tags",
  "mealSlots",
  "isPrepared",
];

// Copies `source` (a recipe with its ingredients) into `recipientId`'s account as a recipe from
// `sender` ({ id, name }): in From friends (not the Cookbook, not Imported), New until opened.
// Photos the sender uploaded (/api/recipe-images/<id>, readable only by their owner) are copied
// too, so the friend's copy shows them; web photos are kept as they are. `db` is prisma or a
// transaction. `shelf` ({ groupId, toCookbook }) is a copy taken from a group's shelf: it goes
// straight into the Cookbook (+ Cookbook), or stays off the Recipes page (onShelf, Plan it) until
// the person keeps it; it is never New.
export async function copyRecipeTo(db, source, recipientId, sender, now = new Date(), shelf = null) {
  const photos = parsePhotos(source.photos);
  const urls = [...new Set([source.photoUrl, ...photos].filter(Boolean))];
  const moved = new Map();
  for (const url of urls) {
    const id = IMAGE_PATH.exec(url)?.[1];
    if (!id) continue;
    const image = await db.recipeImage.findFirst({ where: { id, userId: source.userId } });
    if (!image) continue;
    const copy = await db.recipeImage.create({ data: { userId: recipientId, mimeType: image.mimeType, data: image.data } });
    moved.set(url, `/api/recipe-images/${copy.id}`);
  }
  const swap = (url) => (url && moved.has(url) ? moved.get(url) : url);
  const data = Object.fromEntries(COPIED.map((key) => [key, source[key]]));
  return db.recipe.create({
    data: {
      ...data,
      userId: recipientId,
      photoUrl: swap(source.photoUrl) ?? null,
      photos: JSON.stringify(photos.map(swap)),
      inCookbook: Boolean(shelf?.toCookbook),
      inImported: false,
      isExample: false,
      sharedAt: now,
      sharedById: sender.id,
      sharedByName: sender.name,
      sharedSourceId: source.id,
      sharedSeen: Boolean(shelf),
      onShelf: Boolean(shelf && !shelf.toCookbook),
      sharedGroupId: shelf?.groupId ?? null,
      ingredients: {
        create: (source.ingredients || []).map((ing) => ({
          name: ing.name,
          quantity: ing.quantity,
          unit: ing.unit,
          notes: ing.notes,
          group: ing.group,
          position: ing.position,
        })),
      },
    },
    include: { ingredients: true },
  });
}

function parsePhotos(text) {
  try {
    const list = JSON.parse(text || "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// The preview a share link shows before anyone signs in: the sender's first name and, for a
// recipe link, what the recipe is (title, times, servings, the first ingredient names and a web
// photo). Nothing else from either account.
export function previewOf(link, sender, recipe, now = new Date(), group = null) {
  const expired = link.expiresAt < now;
  const kind = link.recipeId ? "recipe" : link.groupId ? "group" : "invite";
  const base = { senderName: friendName(sender), expired, kind, ...(link.groupId && { group: group ? { name: group.name, colour: group.colour } : null }) };
  if (link.groupId) return { ...base, recipe: null, gone: !group };
  if (!recipe) return { ...base, recipe: null, gone: Boolean(link.recipeId) };
  const photo = recipe.photoUrl && /^https?:\/\//.test(recipe.photoUrl) ? recipe.photoUrl : null;
  const ingredients = [...(recipe.ingredients || [])].sort((a, b) => a.position - b.position).map((i) => i.name);
  return {
    ...base,
    gone: false,
    recipe: {
      title: recipe.title,
      photoUrl: photo,
      prepTimeMinutes: recipe.prepTimeMinutes,
      cookTimeMinutes: recipe.cookTimeMinutes,
      baseServings: recipe.baseServings,
      ingredientCount: ingredients.length,
      ingredients: ingredients.slice(0, 4),
    },
  };
}
