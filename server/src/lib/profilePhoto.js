import sharp from "sharp";
import { prisma } from "./prisma.js";

// Profile photos (account menu › Add a photo; model ProfilePhoto). The browser crops the photo to
// the circle and sends a square; the server shrinks it again here, whatever it was sent, so what is
// kept is only ever a small JPEG:
//  - SIZE px square, cut from the middle if it is not square;
//  - turned the right way up from the camera's own note (`rotate()`), then every note in the file
//    is dropped (sharp keeps none unless asked), so no location, camera or date is kept (Law 25:
//    only what is needed).
// Who may see it (`canSeeProfilePhoto`): the person, their friends (a Friendship either way) and
// the people in a group with them (both members). Never the public share page.

export const SIZE = 320;
export const MAX_BYTES = 10 * 1024 * 1024;
export const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif"];

export async function shrinkProfilePhoto(buffer) {
  return sharp(buffer, { failOn: "error" })
    .rotate()
    .resize(SIZE, SIZE, { fit: "cover", position: "centre" })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
}

// The address the app shows a photo at. `v` changes with every new photo, so the browser can keep
// each one for good and still shows a new one at once. null when there is no photo.
export function profilePhotoUrl(userId, updatedAt) {
  if (!userId || !updatedAt) return null;
  return `/api/profile-photo/${userId}?v=${new Date(updatedAt).getTime()}`;
}

// For a Prisma select or include on User: just enough to make the address.
export const PHOTO_STAMP = { profilePhoto: { select: { updatedAt: true } } };

export async function canSeeProfilePhoto(viewerId, ownerId, db = prisma) {
  if (!viewerId || !ownerId) return false;
  if (viewerId === ownerId) return true;
  const friends = await db.friendship.findFirst({
    where: { OR: [{ userAId: viewerId, userBId: ownerId }, { userAId: ownerId, userBId: viewerId }] },
    select: { id: true },
  });
  if (friends) return true;
  const together = await db.groupMember.findFirst({
    where: { userId: viewerId, status: "member", group: { members: { some: { userId: ownerId, status: "member" } } } },
    select: { id: true },
  });
  return Boolean(together);
}
