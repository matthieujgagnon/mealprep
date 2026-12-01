import { describe, expect, it } from "vitest";
import { cleanTripItems } from "./savings.js";

describe("cleanTripItems", () => {
  it("keeps a trip's sale items in the shape the client sends, rounded to the cent", () => {
    expect(cleanTripItems([{ name: " Chicken breast ", store: "Maxi", saved: 3.004, paid: 7.98, basis: "regular" }])).toEqual([
      { name: "Chicken breast", store: "Maxi", saved: 3, paid: 7.98, basis: "regular" },
    ]);
    // An amount-off deal has no price paid.
    expect(cleanTripItems([{ name: "Coffee", store: "IGA", saved: 3, paid: null, basis: "off" }])[0].paid).toBe(null);
  });

  it("drops what isn't a saving: nothing saved, no name or store, a number out of reach, junk", () => {
    expect(
      cleanTripItems([
        { name: "Rice", store: "Maxi", saved: 0 },
        { name: "Rice", store: "Maxi", saved: -2 },
        { name: "", store: "Maxi", saved: 1 },
        { name: "Rice", saved: 1 },
        { name: "Rice", store: "Maxi", saved: 9999 },
        { name: "Rice", store: "Maxi", saved: "1" },
        null,
        "rice",
      ])
    ).toEqual([]);
    expect(cleanTripItems("nope")).toEqual([]);
    // A basis it doesn't know reads as the regular price.
    expect(cleanTripItems([{ name: "Rice", store: "Maxi", saved: 1, basis: "high" }])[0].basis).toBe("regular");
  });
});
