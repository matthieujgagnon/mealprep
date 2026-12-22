# How the Flyers work

This explains where the flyer deals come from and where their past prices come from. It also covers how a deal is judged and how every number on a card is worked out. Code paths are given so each step can be checked.

## 1. How the deals are pulled

**Source.** Flipp (the app behind most Canadian grocery flyers) has a public JSON API. There is no key and no scraping of web pages (`server/src/lib/flipp.js`).

1. **Which flyers.** `GET /flyers?postal_code=H2T2S3` lists every flyer near your postal code. Only grocery flyers from the stores you picked are kept (Metro, IGA, Maxi, Super C and Provigo by default).
2. **Which items.** `GET /flyers/{id}` returns each flyer's items, but often only with a bare price ("3.0").
3. **Each item's own page.** `GET /items/{id}` is looked up for every priced item, 8 at a time and about 30 ms each. It holds the rest of the item:
   - the price texts ("2/", "/lb", "le 100 g");
   - the description ("format écono 1,2 kg");
   - the *sale story* ("SAVE $2", "375 points…");
   - the regular price and the photo.

   **Asking Flipp as little as possible.** A flyer is read once for every account (`lib/sharedFlyers.js`). On top of that:
   - a postal code's flyer list is asked for once per flyer week (Thursday 8 am to the next) and shared by every account's import and the store picker; a list with no flyer that started this week isn't kept;
   - household items (paper towels, soap) skip their page;
   - a tile a flyer repeats on several pages is looked up once;
   - item pages are kept for the week, so a flyer read again after a failed try isn't looked up again;
   - a failed import is tried again after 6 hours, not 3;
   - if Flipp answers 401, 403 or 429, the import stops at once and nothing is asked of Flipp (imports, the store picker, "Get this week's flyers now") until the next Thursday's flyers (`lib/flippPause.js`, `AppSettings.flippPausedUntil`).

   Each import and each store-picker list that reached Flipp is saved as a `FlippRequest` row (the postal code's area only, kept 26 weeks). Admin's **Flipp requests** card shows them: requests per flyer week, the latest ten, and the pause with a Resume now button (`lib/flippLog.js`, `GET /api/admin/flipp`).
4. **Turning it into a deal** (`normalizeFlippItem`):
   - **Price.** The printed price is rebuilt ("2/$5.00", "$4.99/lb") and reduced to one comparable number: per lb for weight, per L for volume, otherwise each. Per kg and per 100 g become per lb. "2 for $5" becomes $2.50 each. Loblaw stores (Maxi, Provigo) mark per-weight items with a `_KG` code; those prices are per lb.
   - **Amounts off.** "Rabais de 3$" / "save $3" is an amount off, not a price. The sale price is worked out when the regular price is given; otherwise the deal shows "$3.00 off".
   - **Not a price (new).** Some tiles carry a number that isn't what the item costs:
     - points offers where the number is the points' worth. Metro's "375 points à l'achat d'un pâté au poulet, valeur de 3$" used to come through as a $3.00 pot pie.
     - "GRATUIT … à l'achat de …" (free with another purchase);
     - "annoncé à … valeur de" bundles.

     These now read **Points offer**, **Free with purchase** or **Worth $X**, with no comparable price. They are never judged as a deal.
   - **Pack size.** A size printed only in the description ("3 lb bag") is added to the name, so a bag is compared per lb.
   - **Regular price.** It comes from the item page's `original_price`, dollars or percent off, or text such as "Reg. $6.99", "SAVE $2.00" or "économisez 25%". It is kept only when it makes sense: above the sale price and under 5× it.
   - **Regular price per kg (new).** IGA and Metro print meat's sale price per lb but its regular price per kg. "$11.99/lb … Rég. 30,19$/kg" used to read as $30.19/lb regular, so 60% off; it is really $13.69/lb, so 12% off. The unit after the regular price is now read and converted. This inflated most meat "savings" at those two stores. Flipp's own `original_price` field can be the per-kg figure too. Metro's chicken legs: "$3.99/lb – 8,80$/kg" came with an original price of 9.99 ("60% off") while the flyer prints "reg. 4,99/lb". When the item's text shows the sale per kg and the original sits just above it, the original is read as per kg.
   - **Match name** (`toMatchName`): the plain product name that everything else compares by. It lowercases the name and drops sizes and anything after "with/avec". Then it picks the right half or choice:
     - **Bilingual names.** For "French | English" names, the English half is used. If that half doesn't name a food, the French half is used instead. Example: "ESCALOPE DE POULET … | AIR CHILLED, UP TO 590 G" → *chicken cutlet*.
     - **Choices.** In "X or Y", the choice that names the product is used:
       - "Old fashioned or Black Forest smoked ham" → *black forest smoked ham*;
       - "Red or Green peppers" → *green peppers*;
       - "Beef or chicken pie" → *beef pie*.
     - **French-only names** are translated with a grocery glossary of about 220 phrases:
       - "PÂTÉ AU POULET" → *chicken pie*;
       - "AILLES DE POULET" → *chicken wings*;
       - "GIGOT D'AGNEAU" → *lamb leg*;
       - "LAIT CONDENSÉ SUCRÉ" → *sweetened condensed milk*.

       Before this change, unknown words were dropped, so a pot pie, wings, burgers and cutlets all came out as plain *chicken*. That is why the Chicken card mixed them together.
5. **Saving the week** (`server/src/lib/flyerImport.js`). The import runs every Thursday: hourly checks, plus a weekly GitHub Action that wakes the server. "Get this week's flyers now" in Flyers › My stores runs it on demand. After each import, and once each time the server starts, stored rows are renamed with the current naming rules, so old and new weeks line up.
   - **One copy for everyone (new, Dec 12 2026).** A Flipp flyer is the same for every account near the same stores, so each flyer is saved once (`FlyerDeal.shared`, no account, tagged with Flipp's flyer id in `flyerId`). An import lists the flyers for the account's postal code and stores, reads only the flyers nobody has saved yet, and remembers which flyers are this account's (`FlyerSettings.flyerIds`). Before this, each account kept its own copy: four accounts held the same 1,642 rows a week.
   - **This week's deals** for an account are its own uploads plus the shared rows of its flyers. **Its price history** is its own rows plus every shared row from the stores it picked, whoever imported them, so a new account starts with the full history (`server/src/lib/sharedFlyers.js`).
   - **Past weeks.** A flyer's rows stay saved after it ends; next week's flyer has a new id. Re-importing during the same week reuses the flyer already saved, so a fix to how items are read applies from the next flyer on.
   - **Uploads** (a flyer photo or PDF) stay private to the account that uploaded them.

## 2. How the price history is pulled

Each deal is compared with the first of three sources that exists (`server/src/lib/priceCompare.js`, `withPriceHistory` in `server/src/routes/deals.js`):

1. **"store" / "stores": the same product, at every store.** Each product keeps one history across stores, over the last 26 weeks of imported flyers, with prices from at least 2 different weeks. It says "store" when every price came from this deal's own store, "stores" otherwise.
   - **Product groups (new, Nov 30 2026).** Every item first gets a small product group (`server/src/lib/productGroups.js`): raw shrimp, cooked shrimp, shrimp rings and platters, breaded shrimp, fish, smoked fish, canned fish, shellfish, chicken parts, whole chicken, cooked chicken, breaded chicken, sliced deli meats (cold cuts), ham by form (ham steak, sliced deli ham, bone-in whole ham, boneless ham: Dec 1 2026), whole, ground and other turkey, ground beef, ground pork, steaks, roasts, pork chops, bacon, sausages, rice, pasta, potatoes, fries, bread, vegetables, frozen vegetables, fruit… or its aisle when nothing finer fits. A pack size like "2–175 g" is read as two packs of 175 g (`packageSize`, `lib/priceCompare.js`), so its price per lb is right. **Prices are only ever compared inside one group**, so a $12.99 shrimp ring never becomes the usual price of raw shrimp. Each group also says which part of a plate it fills: protein, starch (féculents) or vegetables (légumes).
   - **The product database (new).** Every flyer name is kept with its group in `ProductMatch` (`server/src/lib/productMatches.js`), written after each import and upload. A row sorted by the rules is kept up to date with them; a person's fix (`source: "admin"`) always wins and is never overwritten. So each name is sorted once, and later steps (a "To sort" list, an AI suggestion for the rare name the rules can't place) only look at new names.
   - **Products (new, Dec 13 2026).** Each flyer line is also linked to one product (`Product`, `FlyerDeal.productId`, `server/src/lib/products.js`): its brand from our own list (`server/src/lib/brands.js`, about 230 brands, store brands marked with their stores), its product group, its package size and the words that name it. "Yogourt Activia | yogurt, 650 g" and "Danone Activia yogurt, 650 g" are the same product at any store and in any week. A line that can't be one product is left unlinked: "this or that" tiles, size ranges ("170-280 g") and lines with two brands. Lines are linked after each import and upload, and every line of the last 6 months once at start-up (`server/src/lib/productLinks.js`), so an edit to the brand list re-links what's stored. Check import shows how many lines are one product. Nothing else uses products yet: the deal card comes next.
   - **Deal names (new, Dec 13 2026).** What a line is called on screen comes from `dealLabel` (`server/src/lib/dealNames.js`), sent with each deal as `label`: one name per language in sentence case, without the brand, the size, ®/MD or "sac de"; the brand and the size as their own tags ("10 lb bag" / « Sac de 10 lb », "16 × 100 g"); `choice` for "this or that" lines (the "your pick" tag); and `form` (frozen, canned, prepared). Only the same item is compared (Matt, Dec 13 2026): `buildIngredients` gives frozen, canned and prepared products, a food sold by the L next to the same food by the lb (drinkable yogurt next to tubs), and a line that names other foods ("ice cream or novelties") their own card, linked under "Other kinds on sale". The client reads it through `dealName` / `dealSize` (`client/src/lib/flyerIngredients.js`). A French-only line keeps its variety in French but may lose it in English ("Pommes de terre russet" reads "Potatoes").
   - **Same product.** Inside a group, products are matched by their words, after brands, sizes, plurals and filler ("fresh", "selected", "club"…) are removed. So *PC salmon fillets, 454 g* is `fillet salmon`.
   - **Shorter names.** Another product's name in the same group can stand in only if all its words are in this deal's name. *Atlantic salmon fillets* can use *salmon fillets*.
   - **Same cut and form.** The stand-in must also name the same cut ("breast", "ground"), the same form ("cooked", "breaded", "smoked") and the same food ("pie").
3. **"quebec": Statistics Canada's monthly Quebec average** for that kind of product, over its last 6 published months. This is table 18‑10‑0245‑01, built from retailers' checkout data (`server/src/lib/statcan.js`). It is refreshed in the background and stored in the database.

If neither exists, the deal is marked **New · no history yet**.

**Prices are compared on the same footing.** A pack price becomes a per-lb or per-L price from its size: *Butter, 454 g* at $4.99 is $4.99/lb. A counted bag becomes a price per item (new): a "5 un." avocado bag at $4.50 is $0.90 each. Eggs stay per dozen.

**Low / high** are the lowest and highest prices over those weeks, this week included (the range can span stores). **Usual price** (`usualPrice`) is the middle of **this store's own** past weeks' prices (each week counted once at its lowest), this week left out, and **past low** (`pastLow`, with `pastWeeks`) is this store's lowest before this week. Since Dec 1 2026 neither reads another store: a smaller, pricier pack of the same food at another store made a boneless ham look 52% off. A store with no weeks of its own has no usual price, so its saving can only come from the flyer's printed regular price.

**The open card** (Deal card mockup, Dec 1 2026) shows, for the product it leads with: one verdict (`dealVerdict`) with the saving in dollars (`itemSaving`, `lib/savings.js`) and whether another store has the same kind for less; the same kind at every store, cheapest per lb first; the other kinds of the same food (cards split by product group) as links; and **this product's weeks at this store only** (`storeWeeks`, up to 8, this week last), with Quebec's latest average as one line. The 6 monthly bars and the Lowest / Average / Highest boxes are gone: empty months and another store's whole ham made them contradict the price.

## 3. How the deals actually work

### The Quebec average ("the median price")

This is the number that "often didn't work with the article". Each Statistics Canada product is a specific thing at a specific size:

- *Whole chicken, per kilogram*
- *Chicken breasts, per kilogram*
- *Milk, 4 litres*
- *Potatoes, 4.54 kilograms*
- *Frozen broccoli, 500 grams*
- *Canned tuna, 170 grams*
- *Pork loin cuts, per kilogram*

There are about 110 in all.

The old rule matched a deal to the Quebec product whose words were all in the deal's name. "Whole" was ignored, so *Whole chicken* matched anything with "chicken" in it. Every chicken product was then compared with whole chicken:

| Chicken product | Shown vs whole chicken |
| --- | --- |
| Pot pie | −72% |
| Wings | +185% |
| Breaded fillets | +149% |
| Cutlets | +147% |
| Burgers | +111% |

Ice cream was compared with cream, cherry tomatoes with tomatoes, grape tomatoes with grapes, tomato paste with canned tomatoes and potato chips with a 10 lb bag of potatoes.

The match (`findBaseline`) now also requires the same product:

- **The product is the last food named.** *Grape tomatoes* are tomatoes and *chicken pie* is pie. A Quebec product only matches if no other food follows its words in the deal's name.
- **Same cut.** Chicken legs, wings, thighs and ground chicken don't match *Whole chicken*. A Quebec "cuts" product stands for its cuts: pork loin chops match *Pork loin cuts*, and side and back ribs match *Pork rib cuts*.
- **Same form.** Cooked, roasted, rotisserie, breaded, marinated, seasoned, stuffed, smoked (except bacon or ham), mock, boiling, burgers, nuggets, strips, cutlets, skewers and tournedos all have no Quebec match.
- **Not another product.** The French half counts too:
  - ice cream, sour cream, condensed and evaporated milk;
  - flour, paste, chips and *croustilles*, fries, crispy, dough, pops, pockets;
  - cherry and grape tomatoes;
  - juice, cake, pie, soup and the like.
- **Frozen and canned.** *Frozen broccoli* only matches frozen broccoli, not a fresh crown. *Canned tuna* only matches a can, not a fresh tuna steak or a 2 L basket of pears.
- **Closest size.** A 4 L milk jug is compared with *Milk, 4 litres* (not 1 L). Loose onions are compared with *Onions, per kilogram*, and a 3 lb bag with *Onions, 1.36 kilograms*.

When nothing fits, the card shows no Quebec comparison rather than a wrong one.

### The cards on the Flyers page

There is one card per product (`client/src/lib/flyerIngredients.js`). Since the revamp of Dec 1 2026 the card leads with one store: the one with the real saving, else the cheapest. It shows that store, the price, the saving (or "6-month low"), the kind of food (Protein, Starch, Veg from the product group's plate part, Fruit, else Other: `dealKind`), how many other stores have it, and + List for that store. Opened, it lists every store's product, cheapest first, with the 6-month history. The page shows 24 cards, then Show more; it is filtered by kind, store and search and sorted with the Sort menu.

**The page around the cards.** The import, its settings and report, the stores' own flyers and Clear all are behind the **My stores** button (a shop icon and the words), as three numbered steps: your stores (postal code, store tiles with ×, + Add a store opening the stores Flipp has near you, each change saved at once with Undo), new flyers every Thursday (the automatic switch, how the last import went in a green or red box, Get this week's flyers now / Try again now), and each store's own flyer; Import details (the import check) and Clear all deals sit under a dashed line at the bottom; one line under the title says where the flyers come from and how the last import went. A scoreboard at the bottom of Flyers says what the app saved you this month (the savings total, `lib/savings.js`: sale items bought at their sale's store, against the printed regular price or else the usual price) with each month's bar and the biggest wins; Cook from the deals shows the same count before you shop, per deal, per meal and for the planned week. The second view, Compare my list, is Grocery's `StoreCompare` on the same list (`lib/groceryToBuy.js`). The three summary panels (best deals, store gaps, ends soon), the category groups, Jump to and Sales only are gone.

- **Which products share a card.** Products share a card when they reduce to the same name (brand, size and filler removed). A longer name joins a shorter one only when it is a variety of it: *maple bacon* joins *bacon*.
- **What never joins (new).** A name never joins after a food (*pizza bagels*, *chicken burgers*) or after a prepared form (*mock chicken*, *hot cooked chicken*, *boiling chicken*, *roasted chicken*). "Cooked", "roasted" and "strips" stay in the name. The old Chicken card is now about ten cards:
  - Chicken pie
  - Chicken wings
  - Chicken burgers
  - Chicken cutlet
  - Hot cooked chicken
  - Boiling chicken
  - Mock chicken
  - Roasted Portuguese chicken
  - Chicken breast strips
  - Chicken breasts
  - Chicken legs
  - Whole chicken
- **Aisles** come from the name, using rules checked in order (`server/src/lib/dealAisle.js`). The dish words of the "Deli & ready meals" rule are one list shared with Inventory's "Prepared meal" suggestion (`looksLikeReadyMeal` in the same file); flyers sort exactly as they did. New: Blue Water and High Liner fish go under Fish & seafood (not Drinks or Snacks), Nestlé "Drumstick" cones go under Frozen, and ground coffee is no longer meat.

## 4. How everything is calculated

**Comparable price** (`comparablePrice`, `server/src/lib/priceCompare.js`; Matt, Dec 13 2026). Each food is priced the way a Quebec shelf tag does it:

- **per lb** (or per L): food sold by weight, so produce, meat and fish, including a packaged chicken or a 10 lb bag of potatoes;
- **per 100 g or 100 mL:** packaged food with one printed size (a 650 g tub of yogurt, a 750 g bag of fries);
- **the package price only:** a size range ("550–800 g") or a "your pick" choice ("ketchup or mayonnaise"), where a unit price would be a guess.

The Quebec average (kept per lb or per L) is converted to the card's unit (`toBaselineBasis`). A product's price history is keyed by its kind *and* its form (`groupOf`), so frozen fries never borrow the weeks of a fresh potato bag.

**To sort** (Flyers step 3, Admin's Database page, `server/src/lib/toSort.js`, `components/ToSort.jsx`). The lines the rules can't read as one product (a choice, a size range, several brands: `productOf`'s `why`) are asked one at a time: the flyer photo, the app's reading, "Yes, right", "No, fix it" or "Skip for now". The answer is kept on the line's `ProductMatch` row (`sortedAt`, `label`, `parts`) for every account, so the same printed line sorts itself next week. A fix (`label`: name, brand, size, form) goes on top of the clean name (`labelWithFix`), and its size prices the deal per 100 g; a confirmed choice (`parts`) becomes one deal per product (`expandParts`, ids `<id>~n`), each with its own card and history. A changed kind is the row's `groupId`, like any admin fix.

**Saving** (`dealSavings`) is the best real evidence a deal has. It needs to be at least 5% to count, and it is capped at 95%. The evidence is:

- **the flyer's own regular price:** (regular − sale) ÷ regular;
- **at least 10% under Quebec's average:** that percentage;
- **under its usual price:** (usual − price) ÷ usual. Until Nov 30 2026 this was measured from the 6-month high, which made every sale look bigger than it was.

**Range position.** `t` = (price − 6-month low) ÷ (high − low): 0 is the low and 1 is the high. It only uses the app's own history, not Quebec's.

**Verdict** (`dealVerdict`):

| Verdict | When |
| --- | --- |
| **Stock up** | a real saving, and either its lowest price in 6 months (at or under every earlier week, with at least 6 earlier weeks: `isSixMonthLow`) or 25%+ off |
| **Buy** | a smaller real saving |
| **Skip** | in the top 40% of its range (t ≥ 0.6) or 10%+ over Quebec's average |
| **Only if you need it** | a normal price |
| **Can't tell yet** | nothing to compare with |
| **Not a price** | points offers and free-with-purchase items |

**Quebec comparison.** pct = (price − Quebec average) ÷ average:

- −25% or lower: *stock-up*;
- −10% or lower: *good*;
- up to +10%: *normal*;
- above that: *high*.

**Store gap.** (highest store price − lowest) ÷ highest, across the stores carrying the product this week.

**"Best deal" sort.** Saving + (1 − t) × 0.15 + gap × 0.1. Without a range, it is saving + gap × 0.2.

## The dashboard: proteins on sale this week

Home's old "On sale" box showed the first three flyer rows, whatever they were (waffles, deodorant, wine). It now shows **Proteins on sale**: a row for each kind that has something on this week's flyers (`client/src/lib/proteins.js`), always in the same order:

- Chicken
- Seafood
- Fish
- Beef
- Pork
- Tofu
- Turkey
- Lamb

A kind with nothing on sale has no row.

**Which items count.** Only plain cuts from the meat and fish aisles. Pies, burgers, nuggets, sausages, ham, bacon, deli meats, cooked or breaded items, soups and pet food are left out.

**Which recipes count.** `recipeUsesProtein` in `proteins.js` is the one rule for Home's count and for Recipes' protein filter (the Chicken chip that "See them" opens). It checks each ingredient on its own, and skips ingredients where the protein's name is only a flavour: fish sauce, oyster sauce, anchovy and shrimp paste, clam juice, stocks, broths, bouillon cubes and powders, bases, seasonings, rubs, sauces, salsas and soups (English and French, see `SEASONING_RE`). A recipe with no ingredients listed yet falls back to its title and tags.

**Each row shows** the kind's best buy:

- the biggest verdict first, then the biggest saving, then the lowest price per lb;
- its price per lb;
- the verdict (Stock up, Buy, or Can't tell yet when there is nothing to compare the price with);
- how many items of that kind are really on sale.

**Best deal.** One row says it, in place of its verdict: the row whose best buy has the biggest real saving, worked out the same way as the sale % on its pill (`dealSavings`). Two rows that read the same % are separated by the lower price per lb.

**Opening a row** shows every product on sale in that kind as a card, best buy first: its photo, name, store, price and sale %. A kind with only "Can't tell yet" prices shows those, with no sale %. Tapping a product shows what the flyers really say about it: the regular price (the flyer's own, per lb like the price), when the sale ends, and how the price compares with Quebec's average (Statistics Canada). Anything the flyers don't give is left out, not shown as a dash. "See in Flyers →" opens that deal's card on the Flyers page.

## Checking it against a live week

All of this was checked against the real flyers of the week ending October 7, 2026: 1,411 items from Metro, IGA, Maxi, Super C and Provigo around H2T 2S3. The check ran the app's own code in a temporary GitHub Action, since the dev sandbox can't reach Flipp. The unit tests use the real product names from that week (`server/src/lib/*.test.js`, `client/src/lib/flyerIngredients.test.js`).
