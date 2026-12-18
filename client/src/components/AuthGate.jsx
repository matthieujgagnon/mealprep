import { useEffect, useState } from "react";
import { api } from "../api.js";
import { getLang, setLang, t, tx, useLang } from "../i18n/index.js";
import { useIngredientOverridesVersion } from "../lib/ingredientDisplay.js";
import { LanguageSwitch } from "./RisoControls.jsx";
import { setUsageSharing } from "../lib/usage.js";
import { PRIVACY_PATH, PrivacyPage, isPrivacyPath } from "./PrivacyPage.jsx";
import { SharePage, shareTokenOf } from "./SharePage.jsx";

// The page around every auth card: a "MEAL PREP" pill and the title above
// a cream card with a blue offset shadow (Riso Login handoff), and FR | EN
// to pick the language before signing in.
function AuthShell({ children }) {
  return (
    <div className="auth-page riso-theme riso-auth">
      <div className="riso-auth-col">
        <div className="riso-auth-lang">
          <LanguageSwitch persist={false} />
        </div>
        <div className="riso-auth-head">
          <span className="riso-auth-eyebrow">{t("auth.eyebrow")}</span>
          <h1 className="riso-auth-title">{t("auth.title")}</h1>
        </div>
        <div className="auth-card riso-auth-card">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, ...input }) {
  return (
    <label className="riso-auth-field">
      {label}
      <input {...input} />
    </label>
  );
}

// Full-page login/signup form, shown instead of the app until there's a
// valid session. Each account is entirely its own cookbook/planner/grocery
// list/flyer deals - nothing is shared between accounts (a friend's recipe
// arrives as a copy of its own). A share link's page opens it on Sign up with a
// line (`note`) saying the recipe goes straight in.
function AuthForm({ onAuthed, initialMode = "login", note = null }) {
  const [mode, setMode] = useState(initialMode); // "login" | "signup" | "forgot"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState("");
  const [shareUsage, setShareUsage] = useState(false); // "help improve the app", off unless ticked
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // After asking for a reset link: "sent" (an email went out, or would have for
  // an email with an account) or "unavailable" (the server can't send emails).
  const [forgotResult, setForgotResult] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (mode === "forgot") {
        const res = await api.forgotPassword(email.trim());
        setForgotResult(res?.sent === false ? "unavailable" : "sent");
        return;
      }
      const user =
        mode === "login"
          ? await api.login(email.trim(), password)
          : await api.signup(email.trim(), password, name.trim(), shareUsage, nickname.trim());
      // The language on screen while signing in becomes the account's.
      api.saveLocale(getLang()).catch(() => {});
      onAuthed({ ...user, locale: getLang() });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function switchMode(next) {
    setMode(next);
    setError(null);
    setForgotResult(null);
  }

  if (mode === "forgot") {
    return (
      <AuthShell>
        {forgotResult ? (
          <p className="auth-hint" role="status">
            {t(forgotResult === "sent" ? "auth.forgotSent" : "auth.forgotUnavailable")}
          </p>
        ) : (
          <form className="auth-form" onSubmit={handleSubmit}>
            <Field
              label={t("auth.email")}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
            {error && <p className="auth-error">{error}</p>}
            <button type="submit" className="riso-auth-submit" disabled={loading}>
              {loading ? t("common.working") : t("auth.sendReset")}
            </button>
          </form>
        )}
        <button type="button" className="riso-auth-link" onClick={() => switchMode("login")}>
          {t("auth.backToLogIn")}
        </button>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="auth-mode-tabs" role="group" aria-label={t("auth.modeLabel")}>
        {[
          ["login", t("auth.logIn")],
          ["signup", t("auth.signUp")],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`auth-mode-tab${mode === value ? " active" : ""}`}
            aria-pressed={mode === value}
            onClick={() => switchMode(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {note && <p className="auth-hint share-auth-note">{note}</p>}
      <form className="auth-form" onSubmit={handleSubmit}>
        {mode === "signup" && (
          <Field
            label={t("auth.name")}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("auth.namePlaceholder")}
            autoComplete="name"
            maxLength={80}
          />
        )}
        {mode === "signup" && (
          <Field
            label={t("auth.nickname")}
            type="text"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder={t("auth.nicknamePlaceholder")}
            autoComplete="nickname"
            maxLength={40}
          />
        )}
        <Field
          label={t("auth.email")}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
        />
        <Field
          label={t("auth.password")}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={mode === "signup" ? 8 : undefined}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
        />
        {mode === "signup" && <p className="auth-hint">{t("auth.passwordHint")}</p>}
        {mode === "signup" && (
          <label className="riso-auth-consent">
            <input type="checkbox" name="shareUsage" checked={shareUsage} onChange={(e) => setShareUsage(e.target.checked)} />
            <span>
              {t("auth.shareUsage")}
              <small className="auth-hint">{t("auth.shareUsageHint")}</small>
            </span>
          </label>
        )}
        {mode === "signup" && (
          <p className="auth-hint riso-auth-privacy">
            {tx("privacy.signupLink", {
              link: (
                <a href={PRIVACY_PATH} target="_blank" rel="noopener">
                  {t("privacy.menu")}
                </a>
              ),
            })}
          </p>
        )}
        {error && <p className="auth-error">{error}</p>}
        <div className="riso-auth-actions">
          <button type="submit" className="riso-auth-submit" disabled={loading}>
            {loading ? t("common.working") : mode === "login" ? t("auth.logIn") : t("auth.createAccount")}
          </button>
          {mode === "login" && (
            <button type="button" className="riso-auth-link" onClick={() => switchMode("forgot")}>
              {t("auth.forgot")}
            </button>
          )}
        </div>
      </form>
    </AuthShell>
  );
}

// Shown instead of the login form when the URL is a password-reset link
// (?token=... from the emailed link) - works whether or not there's an
// existing session, since resetting is exactly what someone needs when
// they're locked out.
function ResetPasswordForm({ token }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError(t("auth.mismatch"));
      return;
    }
    setLoading(true);
    try {
      await api.resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell>
      {done ? (
        <>
          <p className="auth-hint">{t("auth.updated")}</p>
          <a className="riso-auth-submit" href="/">
            {t("auth.goToLogIn")}
          </a>
        </>
      ) : (
        <form className="auth-form" onSubmit={handleSubmit}>
          <Field
            label={t("auth.newPassword")}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
          />
          <Field
            label={t("auth.confirmPassword")}
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
          />
          <p className="auth-hint">{t("auth.passwordHint")}</p>
          {error && <p className="auth-error">{error}</p>}
          <button type="submit" className="riso-auth-submit" disabled={loading}>
            {loading ? t("common.working") : t("auth.setPassword")}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

// Gates the whole app behind a session check: shows nothing meaningful
// while checking, the login/signup form if there's no session, and renders
// its children (the real app) once there is one. A password-reset link's
// ?token= is checked first, ahead of the session check, since resetting a
// password needs to work whether or not the visitor happens to already be
// logged in on this browser.
export function AuthGate({ children }) {
  // Re-renders the whole app when the language changes, and when Matt's changes to the ingredient
  // names arrive or change (a name drawn by a plain function, like a Grocery row's, follows too).
  useLang();
  useIngredientOverridesVersion();
  const [user, setUser] = useState(undefined); // undefined = still checking, null = logged out, object = logged in
  const [resetToken] = useState(() => new URLSearchParams(window.location.search).get("token"));
  // The Privacy page is open to everyone, signed in or not.
  const [onPrivacy] = useState(() => isPrivacyPath(window.location.pathname));
  // A share link (/share/<token>) is open to everyone too, and needs to know who is signed in.
  const [shareToken] = useState(() => shareTokenOf(window.location.pathname));

  useEffect(() => {
    if (resetToken || onPrivacy) return; // no need to check a session just to show the reset form
    api.me().then((me) => {
      // The account's language wins; an account without one takes this
      // device's.
      if (me?.locale) setLang(me.locale);
      else if (me) api.saveLocale(getLang()).catch(() => {});
      setUser(me);
    });
  }, [resetToken, onPrivacy]);

  if (resetToken) return <ResetPasswordForm token={resetToken} />;
  if (onPrivacy) return <PrivacyPage />;
  if (shareToken) return <SharePage token={shareToken} user={user} onAuthed={setUser} Shell={AuthShell} AuthForm={AuthForm} />;

  // Usage events (lib/usage.js) are sent only for an account that said yes.
  setUsageSharing(Boolean(user?.shareUsage));

  if (user === undefined) return null;
  if (user === null) return <AuthForm onAuthed={setUser} />;
  return children(user, () => setUser(null));
}
