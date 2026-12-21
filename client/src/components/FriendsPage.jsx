import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { whenLabel } from "../lib/friendsWhen.js";
import { captionTime } from "../lib/photoCard.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { Popup } from "./RisoControls.jsx";
import { FaceInside, firstLetter, useMyPhoto } from "./ProfileFace.jsx";
import { GroupShelf } from "./GroupShelf.jsx";
import { GroupDot, GroupRow, GroupsSection, LinkButtons, sinceLabel } from "./ShareSheet.jsx";

// The Friends page (design: the "Cookbook | Friends page" canvas, Dec 2026), from the account
// menu's Friends and the From friends tab's Friends button. Three screens in one page:
//   main     Lately (who cooked what, who sent what), your recipes friends cooked, your friends,
//            your groups (invites, + New group), the invite link, and the "Friends can see when I
//            cook their recipes" switch.
//   friend   one friend: your recipes they cooked, their recipes you have, groups you share, Remove.
//   group    one group: who is in it (Invite, Leave) and its shelf, with who cooked each recipe.
// Server: GET /api/friends/page, /api/friends/:id and /api/groups (lib/friendsPage.js). A friend's
// cooking shows only once they said yes (asked once, after "I cooked this" on a friend's recipe).

const LATELY_SHORT = 4;

function Back({ label, onClick }) {
  return (
    <button type="button" className="fp-back" onClick={onClick}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      {label}
    </button>
  );
}

function Chevron() {
  return (
    <svg className="fp-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function Photo({ url, title }) {
  return url ? <img className="fp-thumb" src={url} alt="" loading="lazy" /> : <span className="fp-thumb fp-thumb-empty" aria-hidden="true">{(title || "?").charAt(0)}</span>;
}

function eventText(e) {
  const name = e.who?.name || t("sharing.someone");
  const vars = { name, title: e.recipe.title, group: e.group?.name };
  return t(`sharing.hub.ev.${e.kind}`, vars);
}

// A friend's colour, the same on every visit: picked from their id.
const FACE_COLOURS = ["pink", "teal", "yellow", "green", "orange"];
export function faceColour(id = "") {
  let n = 0;
  for (const ch of String(id)) n = (n * 31 + ch.charCodeAt(0)) % 9973;
  return FACE_COLOURS[n % FACE_COLOURS.length];
}

// A person's face: their profile photo when they have one, otherwise their letter on their colour
// (components/ProfileFace.jsx). `me`: the signed-in person ("You"), whose photo is in MyPhotoContext.
function Face({ id, name, photoUrl, me = false, size = "md", ring = false }) {
  const myPhoto = useMyPhoto();
  return (
    <span className={`share-friend-initial fp-face fp-face-${size} c-${id ? faceColour(id) : "yellow"}${ring ? " fp-ring" : ""}`} aria-hidden="true">
      <FaceInside photoUrl={me ? myPhoto : photoUrl} letter={firstLetter(name)} />
    </span>
  );
}

// A recipe's tile: its photo, or its name on a colour.
function Dish({ title, photoUrl, className = "" }) {
  return (
    <span className={`fp-dish c-${faceColour(title)} ${className}`}>
      {photoUrl && <img src={photoUrl} alt="" loading="lazy" />}
      <span className="fp-dish-title">{title}</span>
    </span>
  );
}

function Lately({ events }) {
  const [all, setAll] = useState(false);
  if (events.length === 0) return null;
  const shown = all ? events : events.slice(0, LATELY_SHORT);
  return (
    <section className="fp-card fp-side-card" aria-labelledby="fp-lately">
      <h2 id="fp-lately" className="share-kicker">{t("sharing.hub.lately")}</h2>
      <ul className="fp-lately">
        {shown.map((e, i) => (
          <li key={`${e.kind}-${e.at}-${i}`}>
            {e.kind === "iCooked" || e.kind === "youSent" ? <Face name={t("sharing.hub.you")} me size="sm" /> : <Face id={e.who?.id} name={e.who?.name} photoUrl={e.who?.photoUrl} size="sm" />}
            <span className="fp-row-text">
              <span className="fp-ev">{eventText(e)}</span>
              <span className="fp-meta">
                <small className="fp-when">{whenLabel(e.at)}</small>
                {e.kind === "theyCooked" && e.kept && <span className="fp-tag kept">{t("sharing.hub.kept")}</span>}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {events.length > LATELY_SHORT && (
        <button type="button" className="share-send quiet fp-more" onClick={() => setAll(!all)}>
          {all ? t("sharing.hub.seeLess") : t("sharing.hub.seeAll")}
        </button>
      )}
    </section>
  );
}

// "Send a recipe" on a friend's card: your Cookbook recipes, with a search; each sends a copy.
function SendRecipeSheet({ friend, recipes, onClose, onToast }) {
  const isPhone = useIsPhone();
  const [query, setQuery] = useState("");
  const [sent, setSent] = useState(() => new Set());
  const name = friend.name || t("sharing.someone");
  const mine = recipes.filter((r) => r.inCookbook && !r.isPlaceholder && !r.isPlate && !r.isExample && !r.sharedById);
  const q = query.trim().toLowerCase();
  const shown = (q ? mine.filter((r) => r.title.toLowerCase().includes(q)) : mine).slice(0, 40);
  async function send(recipe) {
    try {
      await api.sendToFriend(friend.id, recipe.id);
      setSent((s) => new Set(s).add(recipe.id));
      onToast?.(t("sharing.sentToast", { name }));
    } catch {
      onToast?.(t("sharing.sendFailed"));
    }
  }
  return (
    <Popup label={t("sharing.hub.sendTo", { name })} onClose={onClose} isPhone={isPhone} narrow>
      <div className="share-sheet">
        <header className="share-head">
          <h2 className="share-title">{t("sharing.hub.sendTo", { name })}</h2>
          <p className="share-intro">{t("sharing.hub.sendIntro", { name })}</p>
        </header>
        <input type="search" className="fp-search" value={query} placeholder={t("sharing.hub.sendSearch")} aria-label={t("sharing.hub.sendSearch")} onChange={(e) => setQuery(e.target.value)} />
        {mine.length === 0 ? (
          <p className="share-note">{t("sharing.hub.sendNone")}</p>
        ) : (
          <ul className="share-friends">
            {shown.map((r) => (
              <li key={r.id} className="share-friend">
                <Dish title={r.title} photoUrl={r.photoUrl} className="fp-dish-xs" />
                <span className="share-friend-name">{r.title}</span>
                <button type="button" className="share-send" disabled={sent.has(r.id)} onClick={() => send(r)}>
                  {sent.has(r.id) ? t("sharing.sent") : t("sharing.send")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Popup>
  );
}

function FriendCard({ friend, onOpen, onSend }) {
  const name = friend.name || t("sharing.someone");
  const chips = [
    friend.lastCooked && { key: "cooked", text: t("sharing.hub.chipCooked", { title: friend.lastCooked.title }), tone: "kept" },
    friend.youSent > 0 && { key: "sent", text: t("sharing.hub.chipYouSent", { count: friend.youSent }) },
    friend.sentYou > 0 && { key: "got", text: t("sharing.hub.chipSentYou", { count: friend.sentYou }) },
  ].filter(Boolean);
  return (
    <li className="fp-card fp-friend-card">
      <div className="fp-friend-head">
        <Face id={friend.id} name={name} photoUrl={friend.photoUrl} size="lg" ring={friend.hasNew} />
        <span className="fp-row-text">
          <span className="fp-friend-name">{name}</span>
          <small className="share-kicker">{t("sharing.friends.since", { date: sinceLabel(friend.since) })}</small>
        </span>
      </div>
      {friend.swapped.length > 0 ? (
        <div className="fp-swapped">
          {friend.swapped.map((r, i) => (
            <Dish key={`${r.title}-${i}`} title={r.title} photoUrl={r.photoUrl} />
          ))}
          {friend.moreSwapped > 0 && <span className="fp-dish fp-dish-more">{t("sharing.hub.more", { count: friend.moreSwapped })}</span>}
        </div>
      ) : (
        <p className="share-note">{t("sharing.hub.nothingSwapped", { name })}</p>
      )}
      {chips.length > 0 && (
        <div className="fp-chips">
          {chips.map((c) => (
            <span key={c.key} className={`fp-tag${c.tone ? ` ${c.tone}` : " plain"}`}>{c.text}</span>
          ))}
        </div>
      )}
      <div className="fp-friend-actions">
        <button type="button" className="share-send fp-grow" onClick={onSend}>{t("sharing.hub.sendRecipe")}</button>
        <button type="button" className="share-send quiet" aria-label={t("sharing.hub.open", { name })} onClick={onOpen}>{t("sharing.hub.seeAllShort")}</button>
      </div>
    </li>
  );
}

function AddFriendCard({ onToast, innerRef, inline = false }) {
  const Tag = inline ? "div" : "li";
  return (
    <Tag className="fp-add-card" ref={innerRef}>
      <span className="share-friend-initial fp-face fp-face-lg fp-face-add" aria-hidden="true">+</span>
      <span className="fp-friend-name">{t("sharing.hub.addFriend")}</span>
      <p className="share-note">{t("sharing.hub.addFriendText")}</p>
      <LinkButtons makeLink={() => api.makeShareLink(null)} messageFor={(url) => t("sharing.inviteMessage", { url })} onToast={onToast} />
    </Tag>
  );
}

function FromFriends({ rows, recipes, onOpenRecipe, onPlan, onTaken, onToast }) {
  if (rows.length === 0) return null;
  const toTry = rows.filter((r) => !r.inCookbook).length;
  async function keep(row) {
    try {
      onTaken(await api.updateRecipe(row.id, { inCookbook: true, onShelf: false }));
      onToast?.(t("recipeCard.moveNote.cookbook"));
    } catch {
      onToast?.(t("recipeCard.moveNote.error"));
    }
  }
  return (
    <section className="fp-section" aria-labelledby="fp-from">
      <div className="fp-h2-row">
        <h2 id="fp-from" className="fp-h2">{t("sharing.hub.fromHeading")}</h2>
        {toTry > 0 && <span className="share-kicker">{t("sharing.hub.toTry", { count: toTry })}</span>}
      </div>
      <ul className="fp-from">
        {rows.map((r) => {
          const recipe = recipes.find((x) => x.id === r.id);
          return (
            <li key={r.id} className="fp-from-card">
              <button type="button" className="fp-dish-btn" aria-label={t("planner.open", { title: r.title })} onClick={(e) => onOpenRecipe(r.id, e.currentTarget.getBoundingClientRect())}>
                <Dish title={r.title} photoUrl={r.photoUrl} className="fp-dish-big" />
                {r.isNew && <span className="fp-new">{t("sharing.newTag")}</span>}
                {r.fromId && (
                  <span className="fp-from-face">
                    <Face id={r.fromId} name={r.from} photoUrl={r.fromPhotoUrl} size="sm" />
                  </span>
                )}
              </button>
              <span className="share-kicker">
                {[t("sharing.fromFriend", { name: r.from || t("sharing.someone") }), r.iCookedAt ? t("sharing.hub.youCooked", { date: whenLabel(r.iCookedAt) }) : captionTime(r.minutes)].filter(Boolean).join(" · ")}
              </span>
              {r.inCookbook ? (
                <span className="fp-tag plain">{t("sharing.groups.inCookbook")}</span>
              ) : (
                <span className="fp-friend-actions">
                  <button type="button" className="share-send" disabled={!recipe} onClick={() => recipe && onPlan(recipe)}>{t("sharing.groups.planIt")}</button>
                  <button type="button" className="share-send quiet" onClick={() => keep(r)}>{t("sharing.addToCookbook")}</button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function YouShared({ rows }) {
  if (rows.length === 0) return null;
  return (
    <section className="fp-section" aria-labelledby="fp-shared">
      <h2 id="fp-shared" className="fp-h2">{t("sharing.hub.youSharedHeading")}</h2>
      <ul className="fp-card fp-list">
        {rows.map((r) => {
          const holders = r.holders.map((h) => h.name || t("sharing.someone")).join(", ");
          const cooks = r.cooks.map((c) => c.name || t("sharing.someone")).join(", ");
          return (
            <li key={r.recipeId} className="fp-row fp-shared-row">
              <Dish title={r.title} photoUrl={r.photoUrl} className="fp-dish-sm" />
              <span className="fp-row-text">
                <span className="fp-name">{r.title}</span>
                <small className="fp-when">{t("sharing.hub.hasIt", { names: holders, count: r.holders.length })}</small>
              </span>
              {r.cooks.length > 0 ? (
                <span className="fp-tag kept">{t("sharing.hub.cookedItWhen", { names: cooks, date: whenLabel(r.lastCookedAt) })}</span>
              ) : (
                <span className="fp-tag plain dashed">{t("sharing.hub.notYet")}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PrivacySwitch({ value, onChange }) {
  return (
    <label className="fp-card fp-side-card fp-switch">
      <span className="fp-row-text">
        <span className="fp-name fp-name-sm">{t("sharing.hub.privacyLabel")}</span>
        <small className="fp-when">{t("sharing.hub.privacyHelp")}</small>
      </span>
      <input type="checkbox" role="switch" className="fp-toggle" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function MainScreen({ page, groups, recipes, onOpenFriend, onOpenGroup, onOpenRecipe, onPlan, onTaken, onShowCooking, onToast, onBack, reloadGroups }) {
  const [sendTo, setSendTo] = useState(null);
  const [adding, setAdding] = useState(false);
  const isPhone = useIsPhone();
  const addRef = useRef(null);
  const memberGroups = groups.filter((g) => g.status === "member");
  const counts = [
    page.friends.length > 0 && t("sharing.hub.friendsCount", { count: page.friends.length }),
    memberGroups.length > 0 && t("sharing.hub.groupsCount", { count: memberGroups.length }),
    page.cooksThisMonth > 0 && t("sharing.hub.cooksCount", { count: page.cooksThisMonth }),
  ].filter(Boolean);
  function invite() {
    addRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    addRef.current?.querySelector("button")?.focus();
  }
  return (
    <>
      <div className="fp-top">
        <header className="fp-head">
          <Back label={t("app.nav.recipes")} onClick={onBack} />
          <h1 className="fp-title">
            {t("sharing.hub.titleLead")} <span className="fp-accent">{t("sharing.hub.titleAccent")}</span>
          </h1>
          {counts.length > 0 && <p className="share-kicker">{counts.join(" · ")}</p>}
        </header>
        <button type="button" className="share-send fp-invite-top" onClick={invite}>{t("sharing.hub.inviteTop")}</button>
      </div>

      <div className="fp-cols">
        <div className="fp-col-main">
          {/* On a phone: a row of faces, and Invite opens the add card under it. On a computer: a card per friend. */}
          {isPhone ? (
            <>
              <ul className="fp-faces-row" aria-label={t("sharing.friendsHeading")}>
                {page.friends.map((f) => (
                  <li key={f.id}>
                    <button type="button" className="fp-face-btn" aria-label={t("sharing.hub.open", { name: f.name || t("sharing.someone") })} onClick={() => onOpenFriend(f.id)}>
                      <Face id={f.id} name={f.name} photoUrl={f.photoUrl} size="lg" ring={f.hasNew} />
                      <span>{f.name || t("sharing.someone")}</span>
                    </button>
                  </li>
                ))}
                <li>
                  <button type="button" className="fp-face-btn" aria-expanded={adding} onClick={() => setAdding(!adding)}>
                    <span className="share-friend-initial fp-face fp-face-lg fp-face-add" aria-hidden="true">+</span>
                    <span>{t("sharing.hub.invite")}</span>
                  </button>
                </li>
              </ul>
              {(adding || page.friends.length === 0) && <AddFriendCard inline onToast={onToast} innerRef={addRef} />}
            </>
          ) : (
            <ul className="fp-friend-cards" aria-label={t("sharing.friendsHeading")}>
              {page.friends.map((f) => (
                <FriendCard key={f.id} friend={f} onOpen={() => onOpenFriend(f.id)} onSend={() => setSendTo(f)} />
              ))}
              <AddFriendCard onToast={onToast} innerRef={addRef} />
            </ul>
          )}
          <FromFriends rows={page.fromFriends} recipes={recipes} onOpenRecipe={onOpenRecipe} onPlan={onPlan} onTaken={onTaken} onToast={onToast} />
          <YouShared rows={page.youShared} />
          {page.fromFriends.length === 0 && page.youShared.length === 0 && <p className="share-note fp-empty">{t("sharing.hub.startEmpty")}</p>}
        </div>
        <div className="fp-col-side">
          <Lately events={page.lately} />
          <section className="fp-card fp-side-card" aria-labelledby="fp-groups">
            <h2 id="fp-groups" className="share-kicker">{t("sharing.groups.kicker")}</h2>
            {memberGroups.length === 0 && groups.every((g) => g.status !== "invited") && (
              <>
                <span className="fp-name">{t("sharing.hub.startGroup")}</span>
                <small className="fp-when">{t("sharing.hub.startGroupText")}</small>
              </>
            )}
            <GroupsSection friends={page.friends} groups={groups} onChanged={reloadGroups} onOpenGroup={onOpenGroup} onToast={onToast} suggestions={memberGroups.length === 0} bare />
          </section>
          <PrivacySwitch value={page.showCooking} onChange={onShowCooking} />
        </div>
      </div>
      {sendTo && <SendRecipeSheet friend={sendTo} recipes={recipes} onClose={() => setSendTo(null)} onToast={onToast} />}
    </>
  );
}

function FriendScreen({ friendId, onBack, onOpenGroup, onOpenRecipe, onRemoved, onToast }) {
  const [friend, setFriend] = useState(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .friend(friendId)
      .then((f) => live && setFriend(f))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [friendId]);

  async function remove() {
    const name = friend.name || t("sharing.someone");
    try {
      await api.removeFriend(friend.id);
      onToast?.(t("sharing.friends.removed", { name }));
      onRemoved();
    } catch {
      onToast?.(t("sharing.friends.removeFailed"));
    }
  }

  if (failed) return <><Back label={t("sharing.friends.title")} onClick={onBack} /><p className="share-note">{t("sharing.friends.loadFailed")}</p></>;
  if (!friend) return <><Back label={t("sharing.friends.title")} onClick={onBack} /><p className="share-note">{t("sharing.loading")}</p></>;
  const name = friend.name || t("sharing.someone");
  return (
    <>
      <Back label={t("sharing.friends.title")} onClick={onBack} />
      <header className="fp-person">
        <Face id={friend.id} name={name} photoUrl={friend.photoUrl} size="xl" />
        <span>
          <h1 className="fp-title fp-title-sm">{name}</h1>
          <p className="share-kicker">{t("sharing.friends.since", { date: sinceLabel(friend.since) })}</p>
        </span>
      </header>

      <div className="fp-stats">
        {!friend.private && (
          <span className="fp-card fp-stat"><b>{friend.stats.cookedMine}</b><small>{t("sharing.hub.statMine", { name })}</small></span>
        )}
        <span className="fp-card fp-stat"><b>{friend.stats.iCooked}</b><small>{t("sharing.hub.statTheirs")}</small></span>
        <span className="fp-card fp-stat"><b>{friend.stats.shared}</b><small>{t("sharing.hub.statShared")}</small></span>
      </div>

      <section className="fp-section" aria-labelledby="fp-yours">
        <h2 id="fp-yours" className="share-kicker">{t("sharing.hub.yoursHeading", { name })}</h2>
        {friend.private ? (
          <p className="share-note">{t("sharing.hub.privateNote", { name, count: friend.hasOfYours })}</p>
        ) : friend.yours.length === 0 ? (
          <p className="share-note">{t("sharing.hub.yoursNone", { name })}</p>
        ) : (
          <ul className="fp-card fp-list">
            {friend.yours.map((r, i) => (
              <li key={`${r.title}-${i}`} className="fp-row">
                <Photo url={r.photoUrl} title={r.title} />
                <span className="fp-row-text">
                  <span className="fp-name">{r.title}</span>
                  <small className="fp-when">{r.count ? t("sharing.hub.timesLast", { count: r.count, date: whenLabel(r.lastAt) }) : t("sharing.hub.notYet")}</small>
                  {r.kept && <span className="fp-tag kept">{t("sharing.hub.kept")}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="fp-section" aria-labelledby="fp-theirs">
        <h2 id="fp-theirs" className="share-kicker">{t("sharing.hub.theirsHeading", { name })}</h2>
        {friend.theirs.length === 0 ? (
          <p className="share-note">{t("sharing.hub.theirsNone", { name })}</p>
        ) : (
          <ul className="fp-card fp-list">
            {friend.theirs.map((r) => (
              <li key={r.id}>
                <button type="button" className="fp-row fp-row-btn" aria-label={t("planner.open", { title: r.title })} onClick={(e) => onOpenRecipe(r.id, e.currentTarget.getBoundingClientRect())}>
                  <Photo url={r.photoUrl} title={r.title} />
                  <span className="fp-row-text">
                    <span className="fp-name">{r.title}</span>
                    <small className="fp-when">{r.count ? t("sharing.hub.youTimesLast", { count: r.count, date: whenLabel(r.lastAt) }) : t("sharing.hub.notYet")}</small>
                    {r.inCookbook && <span className="fp-tag kept">{t("sharing.groups.inCookbook")}</span>}
                  </span>
                  <Chevron />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {friend.groups.length > 0 && (
        <section className="fp-section" aria-labelledby="fp-together">
          <h2 id="fp-together" className="share-kicker">{t("sharing.hub.groupsTogether")}</h2>
          <div className="fp-chips">
            {friend.groups.map((g) => (
              <button key={g.id} type="button" className={`riso-filter-chip rv2-chip group-chip c-${g.colour}`} onClick={() => onOpenGroup(g.id)}>
                <span className="group-chip-dot" aria-hidden="true" />
                {g.name}
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="fp-foot">
        {asking ? (
          <span className="share-confirm" role="group" aria-label={t("sharing.friends.confirmRemove", { name })}>
            <button type="button" className="share-send danger" onClick={remove}>{t("sharing.friends.confirmYes")}</button>
            <button type="button" className="share-send quiet" onClick={() => setAsking(false)}>{t("sharing.friends.cancel")}</button>
          </span>
        ) : (
          <button type="button" className="fp-danger-link" onClick={() => setAsking(true)}>{t("sharing.hub.removeFriend", { name })}</button>
        )}
      </div>
    </>
  );
}

function GroupScreen({ group, friends, recipes, onBack, onChanged, onTaken, onPlan, onOpenRecipe, onToast }) {
  return (
    <>
      <Back label={t("sharing.friends.title")} onClick={onBack} />
      <header className="fp-person">
        <span className="fp-big-initial"><GroupDot colour={group.colour} name={group.name} /></span>
        <span>
          <h1 className="fp-title fp-title-sm">{group.name}</h1>
          <p className="share-kicker">{t("sharing.groups.members", { count: group.members.length })}</p>
        </span>
      </header>
      <section className="fp-section" aria-label={t("sharing.hub.membersHeading")}>
        <h2 className="share-kicker">{t("sharing.hub.membersHeading")}</h2>
        <ul className="share-friends">
          <GroupRow group={group} friends={friends} onChanged={onChanged} onToast={onToast} />
        </ul>
      </section>
      <section className="fp-section" aria-label={t("sharing.hub.shelfHeading")}>
        <h2 className="share-kicker">{t("sharing.hub.shelfHeading")}</h2>
        <GroupShelf group={group} recipes={recipes} onTaken={onTaken} onPlan={onPlan} onOpenRecipe={onOpenRecipe} onToast={onToast} />
      </section>
    </>
  );
}

export function FriendsPage({ recipes, onBack, onOpenRecipe, onTaken, onPlan, onShowCookingChange, onToast }) {
  const [page, setPage] = useState(null);
  const [groups, setGroups] = useState([]);
  const [failed, setFailed] = useState(false);
  const [screen, setScreen] = useState({ kind: "main" });

  function load() {
    api
      .friendsPage()
      .then(setPage)
      .catch(() => setFailed(true));
    reloadGroups();
  }
  function reloadGroups() {
    api
      .groups()
      .then(setGroups)
      .catch(() => setGroups([]));
  }
  useEffect(load, []);
  // A new screen starts at the top (braces: scrollTo returns a promise in newer browsers).
  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, [screen]);

  async function showCooking(next) {
    const before = page.showCooking;
    setPage((p) => ({ ...p, showCooking: next }));
    try {
      await api.saveShowCooking(next);
      onShowCookingChange?.(next);
      onToast?.(t(next ? "sharing.hub.ask.savedYes" : "sharing.hub.ask.savedNo"));
    } catch {
      setPage((p) => ({ ...p, showCooking: before }));
      onToast?.(t("sharing.groups.actionFailed"));
    }
  }

  const main = () => setScreen({ kind: "main" });
  const openGroup = (id) => setScreen({ kind: "group", id });
  let body;
  if (failed) body = <p className="share-note">{t("sharing.friends.loadFailed")}</p>;
  else if (!page) body = <p className="share-note">{t("sharing.loading")}</p>;
  else if (screen.kind === "friend")
    body = (
      <FriendScreen
        friendId={screen.id}
        onBack={main}
        onOpenGroup={openGroup}
        onOpenRecipe={onOpenRecipe}
        onRemoved={() => {
          main();
          load();
        }}
        onToast={onToast}
      />
    );
  else if (screen.kind === "group" && groups.some((g) => g.id === screen.id && g.status === "member"))
    body = (
      <GroupScreen
        group={groups.find((g) => g.id === screen.id)}
        friends={page.friends}
        recipes={recipes}
        onBack={main}
        onChanged={load}
        onTaken={onTaken}
        onPlan={onPlan}
        onOpenRecipe={onOpenRecipe}
        onToast={onToast}
      />
    );
  else
    body = (
      <MainScreen
        page={page}
        groups={groups}
        recipes={recipes}
        onOpenRecipe={onOpenRecipe}
        onPlan={onPlan}
        onTaken={onTaken}
        onBack={onBack}
        onOpenFriend={(id) => setScreen({ kind: "friend", id })}
        onOpenGroup={openGroup}
        onShowCooking={showCooking}
        onToast={onToast}
        reloadGroups={reloadGroups}
      />
    );
  return (
    <div className="riso-theme fp-page" data-theme="light">
      <div className="fp-inner">{body}</div>
    </div>
  );
}
