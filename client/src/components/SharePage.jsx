import { useEffect, useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { formatRecipeTime } from "../lib/mealSlots.js";
import { RecipePhoto } from "./RecipePhoto.jsx";

// The page a share link opens: /share/<token> (server: routes/share.js). Open to everyone, signed
// in or not, so AuthGate shows it ahead of the app. It shows who sent it and the recipe (or, for a
// plain invite from Friends, who invites you), then:
//   signed in   "Save my copy" (or "Accept"): saves the copy, which makes you friends, then opens
//               the app on Recipes' From friends tab with a message.
//   signed out  "Sign up to save it" / "I have an account": the usual auth form, and the copy is
//               saved as soon as the account is in.
// Your own link only says so. Nothing is saved before the button.

const SHARE_PREFIX = "/share/";
export const SHARE_SAVED_KEY = "share-saved"; // { name, kind }, read once by App.jsx for its message
const RECIPES_TAB_KEY = "recipes-tab"; // Recipes.jsx's tab

export function shareTokenOf(pathname) {
  if (!pathname.startsWith(SHARE_PREFIX)) return null;
  const token = pathname.slice(SHARE_PREFIX.length).replace(/\/+$/, "");
  return /^[A-Za-z0-9_-]{8,64}$/.test(token) ? token : null;
}

function Preview({ recipe }) {
  const total = (recipe.prepTimeMinutes || 0) + (recipe.cookTimeMinutes || 0);
  const more = recipe.ingredientCount - recipe.ingredients.length;
  return (
    <div className="share-page-recipe">
      <div className="share-page-photo">
        {recipe.photoUrl ? <RecipePhoto src={recipe.photoUrl} alt="" /> : <span aria-hidden="true">{recipe.title.charAt(0)}</span>}
      </div>
      <h2 className="share-page-title">{recipe.title}</h2>
      <p className="share-page-facts">
        {[total > 0 && formatRecipeTime(total), recipe.baseServings && t("sharing.page.serves", { count: recipe.baseServings }), t("sharing.page.ingredients", { count: recipe.ingredientCount })]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {recipe.ingredients.length > 0 && (
        <p className="share-page-ings">
          {recipe.ingredients.join(", ")}
          {more > 0 ? `, ${t("sharing.page.andMore", { count: more })}` : ""}
        </p>
      )}
    </div>
  );
}

// "What is this?": what the app is (for someone signed out), what saving does, and what a friend
// can and can't see. Plain enough for someone who has never heard of the app.
function Explain({ kind, name, group, newcomer }) {
  const lines = [
    newcomer && t("sharing.page.explain.app"),
    t(`sharing.page.explain.${kind === "group" ? "group" : kind === "invite" ? "invite" : "recipe"}`, { name, group }),
    t("sharing.page.explain.private"),
    t("sharing.page.explain.leave"),
  ].filter(Boolean);
  return (
    <section className="share-page-explain" aria-label={t("sharing.page.explain.title")}>
      <h3 className="share-page-explain-title">{t("sharing.page.explain.title")}</h3>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

// `Shell` and `AuthForm` come from AuthGate (the same card and form as the login page).
export function SharePage({ token, user, onAuthed, Shell, AuthForm }) {
  const [preview, setPreview] = useState(undefined); // undefined loading, null not found
  const [authMode, setAuthMode] = useState(null); // "signup" | "login" while the form shows
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [own, setOwn] = useState(false);

  useEffect(() => {
    api
      .sharePreview(token)
      .then(setPreview)
      .catch(() => setPreview(null));
  }, [token]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await api.saveShare(token);
      if (res.own) {
        setOwn(true);
        return;
      }
      sessionStorage.setItem(SHARE_SAVED_KEY, JSON.stringify({ name: res.friendName || preview?.senderName || null, kind: preview?.kind || "recipe", group: preview?.group?.name || null }));
      if (preview?.kind !== "invite") sessionStorage.setItem(RECIPES_TAB_KEY, "friends");
      window.location.replace("/");
    } catch (err) {
      setError(err.message || t("sharing.page.failed"));
    } finally {
      setSaving(false);
    }
  }

  // Signed in from this page: save the copy straight away.
  function authed(account) {
    onAuthed(account);
    setAuthMode(null);
  }
  const [autoSave, setAutoSave] = useState(false);
  useEffect(() => {
    if (autoSave && user) {
      setAutoSave(false);
      save();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, user]);

  if (preview === undefined || user === undefined) return null;
  const name = preview?.senderName || t("sharing.someone");

  if (authMode) {
    return (
      <AuthForm
        initialMode={authMode}
        note={t("sharing.page.signUpNote", { name })}
        onAuthed={(account) => {
          authed(account);
          setAutoSave(true);
        }}
      />
    );
  }

  const invite = preview?.kind === "invite" || preview?.kind === "group";
  const group = preview?.kind === "group" ? preview.group : null;
  const dead = !preview ? t("sharing.page.notFound") : preview.expired ? t("sharing.page.expired", { name }) : preview.gone ? t("sharing.page.gone", { name }) : null;

  return (
    <Shell>
      <div className="share-page">
        {preview && <p className="share-page-eyebrow">{t(invite ? "sharing.page.inviteEyebrow" : "sharing.page.eyebrow", { name: name.toUpperCase() })}</p>}
        {dead ? (
          <p className="auth-hint" role="status">
            {dead}
          </p>
        ) : own ? (
          <p className="auth-hint" role="status">
            {t("sharing.page.own")}
          </p>
        ) : (
          <>
            {invite ? (
              <div className="share-page-recipe">
                <h2 className="share-page-title">{group ? t("sharing.page.groupTitle", { group: group.name }) : t("sharing.page.inviteTitle", { name })}</h2>
                <p className="share-page-ings">{t(group ? "sharing.page.groupText" : "sharing.page.inviteText")}</p>
              </div>
            ) : (
              preview.recipe && <Preview recipe={preview.recipe} />
            )}
            {error && <p className="auth-error">{error}</p>}
            <div className="riso-auth-actions">
              {user ? (
                <button type="button" className="riso-auth-submit" disabled={saving} onClick={save}>
                  {saving ? t("sharing.page.saving") : t(group ? "sharing.page.groupJoin" : invite ? "sharing.page.accept" : "sharing.page.save")}
                </button>
              ) : (
                <>
                  <button type="button" className="riso-auth-submit" onClick={() => setAuthMode("signup")}>
                    {t("sharing.page.signUpToSave")}
                  </button>
                  <button type="button" className="riso-auth-link" onClick={() => setAuthMode("login")}>
                    {t("sharing.page.haveAccount")}
                  </button>
                </>
              )}
            </div>
            <Explain kind={preview.kind} name={name} group={group?.name} newcomer={!user} />
          </>
        )}
        {(dead || own || user) && (
          <a className="riso-auth-link share-page-open" href="/">
            {t("sharing.page.openApp")}
          </a>
        )}
      </div>
    </Shell>
  );
}
