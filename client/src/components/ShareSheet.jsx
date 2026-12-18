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
//   FriendsSheet  the account menu's Friends: the list, Remove (asked once, the copies stay), and
//                 an invite link with no recipe.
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
  const [sending, setSending] = useState(null);

  useEffect(() => {
    let live = true;
    api
      .friends(recipe.id)
      .then((list) => live && setFriends(list))
      .catch(() => live && setFriends([]));
    return () => {
      live = false;
    };
  }, [recipe.id]);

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

        <section className="share-section">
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
