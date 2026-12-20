import { useEffect, useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { whenLabel } from "../lib/friendsWhen.js";
import { GroupShelf } from "./GroupShelf.jsx";
import { GroupDot, GroupRow, GroupsSection, Initial, LinkButtons, sinceLabel } from "./ShareSheet.jsx";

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

function Lately({ events }) {
  const [all, setAll] = useState(false);
  const shown = all ? events : events.slice(0, LATELY_SHORT);
  return (
    <section className="fp-section" aria-labelledby="fp-lately">
      <h2 id="fp-lately" className="share-kicker">{t("sharing.hub.lately")}</h2>
      {events.length === 0 ? (
        <p className="share-note">{t("sharing.hub.latelyEmpty")}</p>
      ) : (
        <>
          <ul className="fp-card fp-list">
            {shown.map((e, i) => (
              <li key={`${e.kind}-${e.at}-${i}`} className="fp-row">
                <Initial name={e.kind === "iCooked" ? t("sharing.hub.you") : e.who?.name} />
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
        </>
      )}
    </section>
  );
}

function CookedMine({ rows, notCookedYet }) {
  if (rows.length === 0 && notCookedYet.length === 0) return null;
  return (
    <section className="fp-section" aria-labelledby="fp-cooked">
      <h2 id="fp-cooked" className="share-kicker">{t("sharing.hub.cookedMineHeading")}</h2>
      {rows.length > 0 && (
        <ul className="fp-tiles">
          {rows.map((r) => (
            <li key={r.recipeId} className="fp-card fp-tile">
              <Photo url={r.photoUrl} title={r.title} />
              <span className="fp-tile-title">{r.title}</span>
              <span className="fp-tile-foot">
                <span className="fp-faces">
                  {r.cooks.map((c) => (
                    <Initial key={c.id} name={c.name} />
                  ))}
                </span>
                <small>{t("sharing.hub.cookedTimes", { count: r.total })}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {notCookedYet.length > 0 && <p className="share-note">{t("sharing.hub.notCookedYet", { list: notCookedYet.join(", ") })}</p>}
    </section>
  );
}

function PrivacySwitch({ value, onChange }) {
  return (
    <section className="fp-section" aria-labelledby="fp-privacy">
      <h2 id="fp-privacy" className="share-kicker">{t("sharing.hub.privacyHeading")}</h2>
      <label className="fp-card fp-switch">
        <span className="fp-row-text">
          <span className="fp-ev">{t("sharing.hub.privacyLabel")}</span>
          <small className="fp-when">{t("sharing.hub.privacyHelp")}</small>
        </span>
        <input type="checkbox" role="switch" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
      </label>
    </section>
  );
}

function MainScreen({ page, groups, onOpenFriend, onOpenGroup, onShowCooking, onToast, onBack, reloadGroups }) {
  const memberGroups = groups.filter((g) => g.status === "member");
  return (
    <>
      <Back label={t("app.nav.recipes")} onClick={onBack} />
      <header className="fp-head">
        <h1 className="fp-title">
          {t("sharing.hub.titleLead")} <span className="fp-accent">{t("sharing.hub.titleAccent")}</span>
        </h1>
        <p className="share-kicker">
          {[t("sharing.hub.friendsCount", { count: page.friends.length }), t("sharing.hub.groupsCount", { count: memberGroups.length }), t("sharing.hub.cooksCount", { count: page.cooksThisMonth })].join(" · ")}
        </p>
      </header>

      <Lately events={page.lately} />
      <CookedMine rows={page.cookedMine} notCookedYet={page.notCookedYet} />

      <section className="fp-section" aria-labelledby="fp-friends">
        <h2 id="fp-friends" className="share-kicker">{t("sharing.friendsHeading")}</h2>
        {page.friends.length === 0 ? (
          <p className="share-note">{t("sharing.friends.empty")}</p>
        ) : (
          <ul className="fp-card fp-list">
            {page.friends.map((f) => {
              const name = f.name || t("sharing.someone");
              return (
                <li key={f.id}>
                  <button type="button" className="fp-row fp-row-btn" aria-label={t("sharing.hub.open", { name })} onClick={() => onOpenFriend(f.id)}>
                    <Initial name={name} />
                    <span className="fp-row-text">
                      <span className="fp-name">{name}</span>
                      <small className="fp-when">
                        {f.private ? t("sharing.hub.friendPrivate", { count: f.iCooked }) : t("sharing.hub.friendLine", { mine: f.cookedMine, theirs: f.iCooked })}
                      </small>
                    </span>
                    <Chevron />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <GroupsSection friends={page.friends} groups={groups} onChanged={reloadGroups} onOpenGroup={onOpenGroup} onToast={onToast} />

      <section className="fp-section" aria-labelledby="fp-invite">
        <h2 id="fp-invite" className="share-kicker">{t("sharing.friends.inviteHeading")}</h2>
        <LinkButtons makeLink={() => api.makeShareLink(null)} messageFor={(url) => t("sharing.inviteMessage", { url })} onToast={onToast} />
        <p className="share-foot">{t("sharing.footnote")}</p>
      </section>

      <PrivacySwitch value={page.showCooking} onChange={onShowCooking} />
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
        <span className="fp-big-initial"><Initial name={name} /></span>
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
