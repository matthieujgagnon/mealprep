import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api.js";
import { getLang, t } from "../i18n/index.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { Popup } from "./RisoControls.jsx";

// Sharing a recipe with friends (server: routes/share.js, lib/sharing.js). Two sheets, both in
// the shared Popup (a bottom sheet on a phone):
//   ShareSheet    the recipe card's ⋯ "Share with a friend": your friends, each with Send, then a
//                 link to send by text, another app or a copy. The friend always gets a COPY; your
//                 recipe never changes. Saving a link's copy is what makes two people friends.
//   FriendsSheet  the account menu's Friends: invites to groups (Join / No thanks), your groups
//                 (Invite, Leave, + New group), then your friends (Remove, asked once; the copies
//                 stay) and an invite link with no recipe.
// Groups (server routes/groups.js): the share sheet lists them first; a recipe shared to a group
// sits on its shelf (Recipes' From friends tab, components/GroupShelf.jsx) until each member
// takes their own copy.
// Only first names show (lib/sharing.js friendName), never an email.

// The link buttons: Messages (sms:), More apps (the phone's share sheet, where there is one) and
// Copy link. The link itself is made on the first tap and kept while the sheet is open.
function LinkButtons({ makeLink, messageFor, onToast }) {
  const [url, setUrl] = useState(null);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function link() {
    if (url) return url;
    try {
      const made = await makeLink();
      const full = `${window.location.origin}${made.path}`;
      setUrl(full);
      return full;
    } catch {
      onToast?.(t("sharing.linkFailed"));
      return null;
    }
  }
  async function sms() {
    const full = await link();
    if (full) window.location.href = `sms:?&body=${encodeURIComponent(messageFor(full))}`;
  }
  async function more() {
    const full = await link();
    if (!full) return;
    try {
      await navigator.share({ text: messageFor(full), url: full });
    } catch {
      // Closing the phone's share sheet is not an error.
    }
  }
  async function copy() {
    const full = await link();
    if (!full) return;
    try {
      await navigator.clipboard.writeText(full);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      onToast?.(t("sharing.linkFailed"));
    }
  }

  return (
    <div className="share-links">
      <button type="button" className="share-link-btn" onClick={sms}>
        <span className="share-link-glyph" aria-hidden="true">💬</span>
        {t("sharing.messages")}
      </button>
      {canShare && (
        <button type="button" className="share-link-btn" onClick={more}>
          <span className="share-link-glyph" aria-hidden="true">↗</span>
          {t("sharing.moreApps")}
        </button>
      )}
      <button type="button" className={`share-link-btn${copied ? " done" : ""}`} onClick={copy}>
        <span className="share-link-glyph" aria-hidden="true">🔗</span>
        {copied ? t("sharing.copied") : t("sharing.copy")}
      </button>
    </div>
  );
}

function Initial({ name }) {
  return (
    <span className="share-friend-initial" aria-hidden="true">
      {(name || "?").trim().charAt(0).toUpperCase()}
    </span>
  );
}

// A group's colour as a round tile with its first letter (the friend tiles' look).
export function GroupDot({ colour, name }) {
  return (
    <span className={`share-friend-initial group-dot c-${colour}`} aria-hidden="true">
      {(name || "?").trim().charAt(0).toUpperCase()}
    </span>
  );
}

// Over the recipe card, so it lives in its own layer above it (like the "I have it as" pop-up).
function Layer({ children }) {
  return createPortal(
    <div className="riso-theme riso-link-layer" data-theme="light">
      {children}
    </div>,
    document.body
  );
}

export function ShareSheet({ recipe, onClose, onToast }) {
  const isPhone = useIsPhone();
  const [friends, setFriends] = useState(null); // null while loading
  const [groups, setGroups] = useState([]);
  const [shelved, setShelved] = useState(() => new Set()); // groups this recipe was put on here
  const [sending, setSending] = useState(null);

  useEffect(() => {
    let live = true;
    api
      .friends(recipe.id)
      .then((list) => live && setFriends(list))
      .catch(() => live && setFriends([]));
    api
      .groups()
      .then((list) => live && setGroups(list.filter((g) => g.status === "member")))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [recipe.id]);

  async function shareToGroup(group) {
    setSending(group.id);
    try {
      await api.shareToGroup(group.id, recipe.id);
      setShelved((prev) => new Set(prev).add(group.id));
      onToast?.(t("sharing.groups.sharedToast", { group: group.name }));
    } catch {
      onToast?.(t("sharing.sendFailed"));
    } finally {
      setSending(null);
    }
  }

  async function send(friend) {
    setSending(friend.id);
    try {
      const res = await api.sendToFriend(friend.id, recipe.id);
      setFriends((list) => list.map((f) => (f.id === friend.id ? { ...f, sentAt: res.sentAt || new Date().toISOString() } : f)));
      onToast?.(t("sharing.sentToast", { name: friend.name || t("sharing.someone") }));
    } catch {
      onToast?.(t("sharing.sendFailed"));
    } finally {
      setSending(null);
    }
  }

  return (
    <Layer>
      <Popup label={t("sharing.title")} onClose={onClose} isPhone={isPhone} narrow>
        <div className="share-sheet">
          <header className="share-head">
            <h2 className="share-title">{t("sharing.title")}</h2>
            <p className="share-intro">{t("sharing.intro", { title: recipe.title })}</p>
          </header>

          {groups.length > 0 && (
            <section className="share-section" aria-label={t("sharing.groups.shareHeading")}>
              <h3 className="share-kicker">{t("sharing.groups.shareHeading")}</h3>
              <ul className="share-friends">
                {groups.map((g) => {
                  const done = shelved.has(g.id);
                  return (
                    <li key={g.id} className="share-friend">
                      <GroupDot colour={g.colour} name={g.name} />
                      <span className="share-friend-text">
                        <span className="share-friend-name">{g.name}</span>
                        <small className="share-friend-since">{t("sharing.groups.members", { count: g.members.length })}</small>
                      </span>
                      <button type="button" className={`share-send${done ? " done" : ""}`} disabled={done || sending === g.id} onClick={() => shareToGroup(g)}>
                        {done ? t("sharing.groups.onShelf") : t("sharing.groups.shareToShelf")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="share-section" aria-label={t("sharing.friendsHeading")}>
            <h3 className="share-kicker">{t("sharing.friendsHeading")}</h3>
            {friends === null ? (
              <p className="share-note">{t("sharing.loading")}</p>
            ) : friends.length === 0 ? (
              <p className="share-note">{t("sharing.noFriends")}</p>
            ) : (
              <ul className="share-friends">
                {friends.map((f) => {
                  const name = f.name || t("sharing.someone");
                  const done = Boolean(f.sentAt || f.received);
                  return (
                    <li key={f.id} className="share-friend">
                      <Initial name={name} />
                      <span className="share-friend-name">{name}</span>
                      <button type="button" className={`share-send${done ? " done" : ""}`} disabled={done || sending === f.id} onClick={() => send(f)}>
                        {done ? t("sharing.sent") : t("sharing.send")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="share-section" aria-label={t("sharing.linkHeading")}>
            <h3 className="share-kicker">{t("sharing.linkHeading")}</h3>
            <LinkButtons
              makeLink={() => api.makeShareLink(recipe.id)}
              messageFor={(url) => t("sharing.message", { title: recipe.title, url })}
              onToast={onToast}
            />
          </section>

          <p className="share-foot">{t("sharing.footnote")}</p>
        </div>
      </Popup>
    </Layer>
  );
}

function sinceLabel(iso) {
  const date = new Date(iso);
  return date.toLocaleDateString(getLang() === "fr" ? "fr-CA" : "en-CA", { month: "long", year: "numeric" });
}

export function FriendsSheet({ onClose, onToast }) {
  const isPhone = useIsPhone();
  const [friends, setFriends] = useState(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(null); // the friend whose Remove is being asked

  useEffect(() => {
    let live = true;
    api
      .friends()
      .then((list) => live && setFriends(list))
      .catch(() => {
        if (!live) return;
        setFailed(true);
        setFriends([]);
      });
    return () => {
      live = false;
    };
  }, []);

  async function remove(friend) {
    const name = friend.name || t("sharing.someone");
    setAsking(null);
    try {
      await api.removeFriend(friend.id);
      setFriends((list) => list.filter((f) => f.id !== friend.id));
      onToast?.(t("sharing.friends.removed", { name }));
    } catch {
      onToast?.(t("sharing.friends.removeFailed"));
    }
  }

  return (
    <Popup label={t("sharing.friends.title")} onClose={onClose} isPhone={isPhone} narrow>
      <div className="share-sheet">
        <header className="share-head">
          <h2 className="share-title">{t("sharing.friends.title")}</h2>
          <p className="share-intro">{t("sharing.friends.intro")}</p>
        </header>

        <GroupsSection friends={friends || []} onToast={onToast} />

        <section className="share-section" aria-label={t("sharing.friendsHeading")}>
          <h3 className="share-kicker">{t("sharing.friendsHeading")}</h3>
          {friends === null ? (
            <p className="share-note">{t("sharing.loading")}</p>
          ) : failed ? (
            <p className="share-note">{t("sharing.friends.loadFailed")}</p>
          ) : friends.length === 0 ? (
            <p className="share-note">{t("sharing.friends.empty")}</p>
          ) : (
            <ul className="share-friends">
              {friends.map((f) => {
                const name = f.name || t("sharing.someone");
                return (
                  <li key={f.id} className="share-friend">
                    <Initial name={name} />
                    <span className="share-friend-text">
                      <span className="share-friend-name">{name}</span>
                      <small className="share-friend-since">{t("sharing.friends.since", { date: sinceLabel(f.since) })}</small>
                    </span>
                    {asking === f.id ? (
                      <span className="share-confirm" role="group" aria-label={t("sharing.friends.confirmRemove", { name })}>
                        <button type="button" className="share-send danger" onClick={() => remove(f)}>
                          {t("sharing.friends.confirmYes")}
                        </button>
                        <button type="button" className="share-send quiet" onClick={() => setAsking(null)}>
                          {t("sharing.friends.cancel")}
                        </button>
                      </span>
                    ) : (
                      <button type="button" className="share-send quiet" onClick={() => setAsking(f.id)}>
                        {t("sharing.friends.remove")}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="share-section" aria-label={t("sharing.friends.inviteHeading")}>
          <h3 className="share-kicker">{t("sharing.friends.inviteHeading")}</h3>
          <LinkButtons makeLink={() => api.makeShareLink(null)} messageFor={(url) => t("sharing.inviteMessage", { url })} onToast={onToast} />
        </section>

        <p className="share-foot">{t("sharing.footnote")}</p>
      </div>
    </Popup>
  );
}

const COLOURS = ["pink", "blue", "yellow", "green", "orange"];

// Ticks for the friends to invite (the ones not in the group already).
function FriendPicks({ friends, picked, onToggle }) {
  if (friends.length === 0) return <p className="share-note">{t("sharing.groups.pickNone")}</p>;
  return (
    <ul className="group-picks">
      {friends.map((f) => {
        const name = f.name || t("sharing.someone");
        return (
          <li key={f.id}>
            <label className={`group-pick${picked.has(f.id) ? " on" : ""}`}>
              <input type="checkbox" checked={picked.has(f.id)} onChange={() => onToggle(f.id)} />
              <Initial name={name} />
              <span className="share-friend-name">{name}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

function toggled(set, id) {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

// + New group: a name, a colour and the friends to invite. Each of them says yes (Join).
function NewGroupForm({ friends, onMade, onCancel, onToast }) {
  const [name, setName] = useState("");
  const [colour, setColour] = useState(COLOURS[0]);
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await api.createGroup(name.trim(), colour, [...picked]);
      onToast?.(t("sharing.groups.made", { name: name.trim() }));
      onMade();
    } catch {
      onToast?.(t("sharing.groups.makeFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="group-form" onSubmit={submit}>
      <label className="group-field">
        <span className="share-kicker">{t("sharing.groups.nameLabel")}</span>
        <input type="text" value={name} maxLength={40} placeholder={t("sharing.groups.namePlaceholder")} onChange={(e) => setName(e.target.value)} required />
      </label>
      <div className="group-field" role="radiogroup" aria-label={t("sharing.groups.colourLabel")}>
        <span className="share-kicker">{t("sharing.groups.colourLabel")}</span>
        <span className="group-swatches">
          {COLOURS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={colour === c}
              aria-label={t(`sharing.groups.colours.${c}`)}
              className={`group-swatch c-${c}${colour === c ? " on" : ""}`}
              onClick={() => setColour(c)}
            />
          ))}
        </span>
      </div>
      <div className="group-field">
        <span className="share-kicker">{t("sharing.groups.pickFriends")}</span>
        <FriendPicks friends={friends} picked={picked} onToggle={(id) => setPicked((p) => toggled(p, id))} />
      </div>
      <div className="group-form-actions">
        <button type="submit" className="share-send" disabled={busy || !name.trim()}>
          {t("sharing.groups.create")}
        </button>
        <button type="button" className="share-send quiet" onClick={onCancel}>
          {t("sharing.groups.cancel")}
        </button>
      </div>
    </form>
  );
}

// One of your groups: who is in it, Invite (friends to tick, and the group's link) and Leave.
function GroupRow({ group, friends, onChanged, onToast }) {
  const [open, setOpen] = useState(null); // null | "invite" | "leave"
  const [picked, setPicked] = useState(() => new Set());
  const inGroup = new Set([...group.members, ...group.invited].map((m) => m.id));
  const invitable = friends.filter((f) => !inGroup.has(f.id));
  const names = group.members.map((m) => m.name || t("sharing.someone")).join(", ");

  async function invite() {
    try {
      const res = await api.inviteToGroup(group.id, [...picked]);
      onToast?.(t("sharing.groups.invitedToast", { count: res.invited }));
      setPicked(new Set());
      setOpen(null);
      onChanged();
    } catch {
      onToast?.(t("sharing.groups.actionFailed"));
    }
  }
  async function leave() {
    try {
      await api.leaveGroup(group.id);
      onToast?.(t("sharing.groups.left", { group: group.name }));
      onChanged();
    } catch {
      onToast?.(t("sharing.groups.actionFailed"));
    }
  }

  return (
    <li className="group-row">
      <div className="share-friend">
        <GroupDot colour={group.colour} name={group.name} />
        <span className="share-friend-text">
          <span className="share-friend-name">{group.name}</span>
          <small className="share-friend-since">
            {names}
            {group.invited.length > 0 ? ` · ${t("sharing.groups.waiting", { count: group.invited.length })}` : ""}
          </small>
        </span>
        {open === "leave" ? (
          <span className="share-confirm" role="group" aria-label={t("sharing.groups.confirmLeave", { group: group.name })}>
            <button type="button" className="share-send danger" onClick={leave}>
              {t("sharing.groups.confirmLeaveYes")}
            </button>
            <button type="button" className="share-send quiet" onClick={() => setOpen(null)}>
              {t("sharing.groups.cancel")}
            </button>
          </span>
        ) : (
          <span className="share-confirm">
            <button type="button" className={`share-send${open === "invite" ? " quiet" : ""}`} aria-expanded={open === "invite"} onClick={() => setOpen(open === "invite" ? null : "invite")}>
              {t("sharing.groups.invite")}
            </button>
            <button type="button" className="share-send quiet" onClick={() => setOpen("leave")}>
              {t("sharing.groups.leave")}
            </button>
          </span>
        )}
      </div>
      {open === "invite" && (
        <div className="group-invite" aria-label={t("sharing.groups.inviteHeading", { group: group.name })}>
          {invitable.length > 0 && (
            <>
              <FriendPicks friends={invitable} picked={picked} onToggle={(id) => setPicked((p) => toggled(p, id))} />
              <button type="button" className="share-send" disabled={picked.size === 0} onClick={invite}>
                {t("sharing.groups.inviteFriends")}
              </button>
            </>
          )}
          <LinkButtons makeLink={() => api.makeGroupLink(group.id)} messageFor={(url) => t("sharing.groups.inviteMessage", { group: group.name, url })} onToast={onToast} />
        </div>
      )}
    </li>
  );
}

// Friends' groups part: invites first, then your groups, then + New group.
function GroupsSection({ friends, onToast }) {
  const [groups, setGroups] = useState(null);
  const [making, setMaking] = useState(false);

  function load() {
    api
      .groups()
      .then(setGroups)
      .catch(() => setGroups([]));
  }
  useEffect(load, []);

  async function answer(group, yes) {
    try {
      if (yes) await api.joinGroup(group.id);
      else await api.leaveGroup(group.id);
      if (yes) onToast?.(t("sharing.groups.joined", { group: group.name }));
      load();
    } catch {
      onToast?.(t("sharing.groups.actionFailed"));
    }
  }

  if (groups === null) return null;
  const invites = groups.filter((g) => g.status === "invited");
  const mine = groups.filter((g) => g.status === "member");

  return (
    <section className="share-section" aria-label={t("sharing.groups.heading")}>
      <h3 className="share-kicker">{t("sharing.groups.heading")}</h3>
      {invites.map((g) => (
        <div key={g.id} className="group-invite-card">
          <GroupDot colour={g.colour} name={g.name} />
          <span className="share-friend-text">
            <span className="share-friend-name">{g.invitedBy ? t("sharing.groups.invitedBy", { name: g.invitedBy, group: g.name }) : t("sharing.groups.invitedNoName", { group: g.name })}</span>
            <small className="share-friend-since">{t("sharing.groups.members", { count: g.members.length })}</small>
          </span>
          <span className="share-confirm">
            <button type="button" className="share-send" onClick={() => answer(g, true)}>
              {t("sharing.groups.join")}
            </button>
            <button type="button" className="share-send quiet" onClick={() => answer(g, false)}>
              {t("sharing.groups.decline")}
            </button>
          </span>
        </div>
      ))}
      {mine.length > 0 && (
        <ul className="share-friends">
          {mine.map((g) => (
            <GroupRow key={g.id} group={g} friends={friends} onChanged={load} onToast={onToast} />
          ))}
        </ul>
      )}
      {making ? (
        <NewGroupForm
          friends={friends}
          onToast={onToast}
          onCancel={() => setMaking(false)}
          onMade={() => {
            setMaking(false);
            load();
          }}
        />
      ) : (
        <button type="button" className="group-new" onClick={() => setMaking(true)}>
          {t("sharing.groups.newGroup")}
        </button>
      )}
    </section>
  );
}
