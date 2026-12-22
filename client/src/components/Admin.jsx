import { Fragment, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { formatDate } from "../i18n/format.js";
import { dayKind, limitReached, parseAiLimit } from "../lib/admin.js";
import { CountPill, Pill } from "./RisoPills.jsx";
import { DeleteMemberPopup, MemberMenu, downloadMemberReport } from "./AdminMemberActions.jsx";

// The Admin page (address /admin, "Tools" in the account menu), for running the beta: the
// Members list, a card that opens Stats (how people use the app, its own page
// at /admin/stats, components/Stats.jsx) and AI usage (the daily limit on reading flyers and receipts, and
// what each account used today). The lists every account shares (ingredient names, flyers to sort,
// Flipp requests) are on their own page, /admin/database (components/AdminDatabase.jsx).
// Only admins get here from the avatar menu; anyone else who opens the address sees "Not allowed".
// That is only what the screen shows: the server checks ADMIN_EMAILS on every
// /api/admin call and refuses everyone else (server/src/lib/admin.js).

// The heading of every admin page (Admin, and the Feedback inbox with its own words).
export function Heading({ start = t("admin.titleStart"), accent = t("admin.titleAccent") }) {
  return (
    <div className="riso-recipes-heading">
      <div className="riso-eyebrow">{t("admin.eyebrow")}</div>
      <h1 className="riso-recipes-title riso-admin-title">
        {start} <span className="accent">{accent}</span>
      </h1>
    </div>
  );
}

export function NotAllowed({ onHome }) {
  return (
    <div className="riso-theme riso-admin" data-theme="light">
      <Heading />
      <section className="riso-admin-card riso-admin-denied" role="alert">
        <h2 className="riso-admin-card-title">{t("admin.notAllowed.title")}</h2>
        <p className="riso-admin-card-text">{t("admin.notAllowed.text")}</p>
        <button type="button" className="riso-btn primary" onClick={onHome}>
          {t("admin.notAllowed.home")}
        </button>
      </section>
    </div>
  );
}

export function dayText(date) {
  const kind = dayKind(date);
  if (kind === "never") return t("admin.members.never");
  if (kind === "today") return t("admin.members.today");
  if (kind === "yesterday") return t("admin.members.yesterday");
  return formatDate(date, { year: "numeric", month: "short", day: "numeric" });
}

function Members({ me, onForbidden }) {
  const [members, setMembers] = useState(null);
  const [error, setError] = useState(false);
  // The reset link just made for each member (by id), shown under their row
  // until the page closes: { url }, or { error } when it couldn't be made. It
  // isn't kept anywhere else: pressing the button again makes a new one, which
  // replaces it.
  const [links, setLinks] = useState({});
  const [busyId, setBusyId] = useState(null);
  // Law 25 (components/AdminMemberActions.jsx): the member whose delete check is open.
  const [deleting, setDeleting] = useState(null);
  const [downloadError, setDownloadError] = useState(null);

  function load() {
    setError(false);
    api
      .adminMembers()
      .then((res) => setMembers(res.members))
      .catch((err) => {
        if (err.status === 403) onForbidden();
        else setError(true);
      });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function makeLink(member) {
    setBusyId(member.id);
    try {
      const { url } = await api.adminResetLink(member.id);
      setLinks((all) => ({ ...all, [member.id]: { url } }));
    } catch (err) {
      if (err.status === 403) onForbidden();
      else setLinks((all) => ({ ...all, [member.id]: { error: true } }));
    } finally {
      setBusyId(null);
    }
  }

  async function download(member) {
    setBusyId(member.id);
    setDownloadError(null);
    try {
      await downloadMemberReport(member.id);
    } catch (err) {
      if (err.status === 403) onForbidden();
      else setDownloadError(member.id);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="riso-admin-card riso-admin-members" aria-labelledby="admin-members-title">
      <div className="riso-admin-card-head">
        <h2 id="admin-members-title" className="riso-admin-card-title">
          {t("admin.members.title")}
        </h2>
        {members && <CountPill count={members.length} tone="blue" aria-label={t("admin.members.count", { count: members.length })} />}
      </div>
      <p className="riso-admin-card-text">{t("admin.members.intro")}</p>
      {error ? (
        <p className="riso-admin-status">
          {t("admin.members.error")}{" "}
          <button type="button" className="riso-btn small" onClick={load}>
            {t("app.tryAgain")}
          </button>
        </p>
      ) : !members ? (
        <p className="riso-admin-status">{t("admin.members.loading")}</p>
      ) : (
        <table className="riso-admin-table">
          <thead>
            <tr>
              <th scope="col">{t("admin.members.email")}</th>
              <th scope="col">{t("admin.members.signedUp")}</th>
              <th scope="col">{t("admin.members.lastActive")}</th>
              <th scope="col">
                <span className="riso-pill-sr">{t("admin.members.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const link = links[member.id];
              return (
                <Fragment key={member.id}>
                  <tr>
                    <th scope="row" className="riso-admin-email">
                      <span>{member.email}</span>
                      {member.email === me && (
                        <Pill size="tag" tone="ink">
                          {t("admin.members.you")}
                        </Pill>
                      )}
                    </th>
                    <td data-label={t("admin.members.signedUp")}>{dayText(member.signedUpAt)}</td>
                    <td data-label={t("admin.members.lastActive")}>{dayText(member.lastActiveAt)}</td>
                    <td className="riso-admin-actions">
                      <MemberMenu
                        member={member}
                        self={member.email === me}
                        busy={busyId === member.id}
                        onResetLink={() => makeLink(member)}
                        onDownload={() => download(member)}
                        onDelete={() => setDeleting(member)}
                      />
                    </td>
                  </tr>
                  {downloadError === member.id && (
                    <tr className="riso-admin-link-row">
                      <td colSpan={4}>
                        <p className="riso-admin-status" role="alert">
                          {t("admin.members.downloadError")}
                        </p>
                      </td>
                    </tr>
                  )}
                  {link && (
                    <tr className="riso-admin-link-row">
                      <td colSpan={4}>
                        {link.url ? (
                          <div className="riso-admin-reset" role="status">
                            <code className="riso-admin-reset-url">{link.url}</code>
                            <div className="riso-admin-reset-foot">
                              <span>{t("admin.members.resetReady", { email: member.email })}</span>
                              <CopyButton text={link.url} label={t("admin.members.copyLinkLabel", { email: member.email })} />
                            </div>
                          </div>
                        ) : (
                          <p className="riso-admin-status" role="alert">
                            {t("admin.members.resetError")}
                          </p>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
      {deleting && (
        <DeleteMemberPopup
          member={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(id) => setMembers((all) => all.filter((m) => m.id !== id))}
          onForbidden={onForbidden}
        />
      )}
    </section>
  );
}

// "✓ Copied" on the button for a moment. If the browser won't copy, nothing
// changes: the code is also shown selectable on its own line.
export function CopyButton({ text, label }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button type="button" className="riso-btn small" aria-label={label} onClick={copy}>
      {copied ? t("admin.copied") : t("admin.copy")}
    </button>
  );
}

function AiUsage({ me, onForbidden }) {
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState(false);
  const [limitText, setLimitText] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [limitError, setLimitError] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  function load() {
    setError(false);
    api
      .adminAiUsage()
      .then((res) => {
        setUsage(res);
        setLimitText(String(res.limit));
      })
      .catch((err) => {
        if (err.status === 403) onForbidden();
        else setError(true);
      });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(e) {
    e.preventDefault();
    setSaved(false);
    const limit = parseAiLimit(limitText, usage.maxLimit);
    if (limit === null) {
      setLimitError(t("admin.ai.limitError", { max: usage.maxLimit }));
      return;
    }
    setLimitError(null);
    setSaving(true);
    try {
      await api.adminSetAiLimit(limit);
      setUsage((current) => ({ ...current, limit }));
      setLimitText(String(limit));
      setSaved(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      if (err.status === 403) onForbidden();
      else setLimitError(err.message || t("admin.ai.saveError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="riso-admin-card riso-admin-ai" aria-labelledby="admin-ai-title">
      <div className="riso-admin-card-head">
        <h2 id="admin-ai-title" className="riso-admin-card-title">
          {t("admin.ai.title")}
        </h2>
      </div>
      <p className="riso-admin-card-text">{t("admin.ai.intro")}</p>
      {error ? (
        <p className="riso-admin-status">
          {t("admin.ai.error")}{" "}
          <button type="button" className="riso-btn small" onClick={load}>
            {t("app.tryAgain")}
          </button>
        </p>
      ) : !usage ? (
        <p className="riso-admin-status">{t("admin.ai.loading")}</p>
      ) : (
        <>
          <form className="riso-admin-limit" onSubmit={save} noValidate>
            <label className="riso-import-field">
              <span>{t("admin.ai.limitLabel")}</span>
              <input
                name="ai-limit"
                type="number"
                inputMode="numeric"
                min={0}
                max={usage.maxLimit}
                step={1}
                value={limitText}
                onChange={(e) => {
                  setLimitText(e.target.value);
                  setSaved(false);
                }}
              />
            </label>
            <button type="submit" className="riso-btn primary" disabled={saving}>
              {saving ? t("common.saving") : t("common.save")}
            </button>
            {saved && (
              <span className="riso-admin-saved" role="status">
                {t("admin.ai.saved")}
              </span>
            )}
          </form>
          <p className="riso-admin-hint">{t("admin.ai.limitHint")}</p>
          {limitError && (
            <p className="riso-admin-status" role="alert">
              {limitError}
            </p>
          )}
          {usage.limit === 0 && (
            <p className="riso-admin-status" role="status">
              {t("admin.ai.paused")}
            </p>
          )}
          <h3 className="riso-admin-subtitle">{t("admin.ai.todayTitle")}</h3>
          <table className="riso-admin-table riso-admin-usage">
            <thead>
              <tr>
                <th scope="col">{t("admin.members.email")}</th>
                <th scope="col">{t("admin.ai.today")}</th>
              </tr>
            </thead>
            <tbody>
              {usage.members.map((member) => (
                <tr key={member.email}>
                  <th scope="row" className="riso-admin-email">
                    <span>{member.email}</span>
                    {member.email === me && (
                      <Pill size="tag" tone="ink">
                        {t("admin.members.you")}
                      </Pill>
                    )}
                  </th>
                  <td data-label={t("admin.ai.today")}>
                    <span className="riso-admin-used">{t("admin.ai.of", { used: member.used, limit: usage.limit })}</span>
                    {limitReached(member.used, usage.limit) && (
                      <Pill size="tag" tone="pink">
                        {t("admin.ai.reached")}
                      </Pill>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export function Admin({ user, onHome, onOpenStats }) {
  // Turns to "Not allowed" if the server refuses, whatever this page was told.
  const [forbidden, setForbidden] = useState(false);
  if (!user.isAdmin || forbidden) return <NotAllowed onHome={onHome} />;

  return (
    <div className="riso-theme riso-admin" data-theme="light">
      <Heading />
      <p className="riso-admin-intro">{t("admin.intro")}</p>
      <div className="riso-admin-grid">
        <div className="riso-admin-col">
          <Members me={user.email} onForbidden={() => setForbidden(true)} />
        </div>
        <div className="riso-admin-col">
          <section className="riso-admin-card riso-admin-stats-link" aria-labelledby="admin-stats-title">
            <h2 id="admin-stats-title" className="riso-admin-card-title">
              {t("admin.stats.title")}
            </h2>
            <p className="riso-admin-card-text">{t("admin.stats.cardText")}</p>
            <button type="button" className="riso-btn primary" onClick={onOpenStats}>
              {t("admin.stats.open")}
            </button>
          </section>
          <AiUsage me={user.email} onForbidden={() => setForbidden(true)} />
        </div>
      </div>
    </div>
  );
}
