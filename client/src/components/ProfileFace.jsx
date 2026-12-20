import { createContext, useContext, useEffect, useState } from "react";

// Profile photos (account menu › Add a photo; server lib/profilePhoto.js). Every face in the app
// draws its inside through FaceInside: the person's photo when they have one, otherwise the
// coloured letter, as before. A photo that cannot load (a removed photo, someone who is no longer
// a friend) falls back to the letter too. The circle, its size and colour stay the caller's.
//
// MyPhotoContext holds the signed-in person's own photo address (App.jsx), so a face that stands
// for "you" (the header, the account menu, your own row in the family vote, "You" in the Friends
// page's Lately) shows it without passing it through every screen.
export const MyPhotoContext = createContext(null);

export function useMyPhoto() {
  return useContext(MyPhotoContext);
}

export function FaceInside({ photoUrl, letter }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photoUrl]);
  if (photoUrl && !broken) {
    return <img className="face-photo" src={photoUrl} alt="" draggable="false" onError={() => setBroken(true)} />;
  }
  return <>{letter}</>;
}

export function firstLetter(text) {
  return (String(text || "?").trim().charAt(0) || "?").toUpperCase();
}
