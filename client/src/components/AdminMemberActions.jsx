import { useEffect, useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { Popup } from "./RisoControls.jsx";

// Law 25 on Admin › Members (mockup "Cookbook | Account Delete and Report",
// Matt's go Dec 16 2026). Each member's row has a ⋯ menu (the recipe card's
// menu look, `riso-rc-menu`): Make a reset link, Download their info, and
// Delete account… (not on the admin's own row). The person asks by email, as
// the Privacy page says; these buttons are how the admin answers.
// Server: GET /api/admin/members/:id/summary, /report and DELETE /members/:id
// (server/src/lib/personalData.js).

export function MemberMenu({ member, self, busy, onResetLink, onDownload, onDelete }) {
  const [open, setOpen] = useState(false);
  const pick = (fn) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="riso-rc-menu-wrap">
      <button
        type="button"
        className="riso-btn small riso-admin-more"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("admin.members.actionsFor", { email: member.email })}
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
      >
        {busy ? t("admin.members.working") : "⋯"}
      </button>
      {open && (
        <>
          <div className="riso-rc-menu-catcher" onClick={() => setOpen(false)} />
          <div className="riso-rc-menu" role="menu">
            <button type="button" role="menuitem" onClick={pick(onResetLink)}>
              {t("admin.members.resetLink")}
            </button>
            <button type="button" role="menuitem" onClick={pick(onDownload)}>
              {t("admin.members.download")}
            </button>
            {!self && (
              <>
                <div className="riso-rc-menu-divider" />
                <button type="button" role="menuitem" className="danger" onClick={pick(onDelete)}>
                  {t("admin.members.delete")}
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Saves the member's .zip through the browser's own download.
export async function downloadMemberReport(id) {
  const { blob, fileName } = await api.adminMemberReport(id);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The kinds the check lists, in this order, when the account has any.
const COUNTED = ["recipes", "plannerEntries", "pantryInventoryItems", "groceryExtraItems", "flyerUploads", "recipeImages", "feedback", "usageEvents"];

// Step 1, the check: what goes, a nudge to download their info first, and the
// email typed to confirm. Step 2, done: what is left to do outside the app.
// No Undo: the delete is for good, so it never happens on one tap.
export function DeleteMemberPopup({ member, onClose, onDeleted, onForbidden }) {
  const isPhone = useIsPhone();
  const [summary, setSummary] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [typed, setTyped] = useState("");
  const [state, setState] = useState("ask"); // ask | deleting | done
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    api
      .adminMemberSummary(member.id)
      .then(setSummary)
      .catch((err) => (err.status === 403 ? onForbidden() : setLoadError(true)));
  }, [member.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const matches = typed.trim().toLowerCase() === member.email.trim().toLowerCase();

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      await downloadMemberReport(member.id);
      setDownloaded(true);
    } catch (err) {
      if (err.status === 403) return onForbidden();
      setError(t("admin.members.downloadError"));
    } finally {
      setDownloading(false);
    }
  }

  async function remove(e) {
    e.preventDefault();
    if (!matches || state !== "ask") return;
    setState("deleting");
    setError(null);
    try {
      await api.adminDeleteMember(member.id, typed);
      setState("done");
      onDeleted(member.id);
    } catch (err) {
      if (err.status === 403) return onForbidden();
      setError(err.message || t("admin.members.deleteError"));
      setState("ask");
    }
  }

  const close = state === "deleting" ? () => {} : onClose;
  const feedbackCount = summary?.counts.feedback ?? 0;

  return (
    <Popup label={t("admin.members.deleteTitle", { email: member.email })} onClose={close} isPhone={isPhone} narrow>
      {state === "done" ? (
        <div className="riso-admin-delete">
          <div className="riso-eyebrow riso-admin-delete-step done">{t("admin.members.doneStep")}</div>
          <h2 className="riso-admin-delete-title">{t("admin.members.doneTitle")}</h2>
          <p className="riso-admin-card-text">{t("admin.members.doneIntro")}</p>
          <ul className="riso-admin-delete-todo">
            {feedbackCount > 0 && <li>{t("admin.members.todoFeedback", { count: feedbackCount })}</li>}
            <li>{t("admin.members.todoReply")}</li>
            <li className="muted">{t("admin.members.todoBackups")}</li>
          </ul>
          <p className="riso-admin-delete-note">{t("admin.members.doneLog")}</p>
          <div className="riso-admin-delete-actions">
            <button type="button" className="riso-btn primary" onClick={onClose}>
              {t("common.close")}
            </button>
          </div>
        </div>
      ) : (
        <form className="riso-admin-delete" onSubmit={remove} noValidate>
          <div className="riso-eyebrow riso-admin-delete-step">{t("admin.members.checkStep")}</div>
          <h2 className="riso-admin-delete-title">{t("admin.members.deleteTitle", { email: member.email })}</h2>
          <p className="riso-admin-card-text">{t("admin.members.deleteIntro")}</p>
          {loadError ? (
            <p className="riso-admin-status" role="alert">
              {t("admin.members.summaryError")}
            </p>
          ) : !summary ? (
            <p className="riso-admin-status">{t("admin.members.loadingSummary")}</p>
          ) : (
            <ul className="riso-admin-delete-counts">
              {COUNTED.filter((key) => summary.counts[key] > 0).map((key) => (
                <li key={key}>{t(`admin.members.counts.${key}`, { count: summary.counts[key] })}</li>
              ))}
              <li>{t("admin.members.counts.account")}</li>
            </ul>
          )}
          <div className="riso-admin-delete-first">
            <span>{downloaded ? t("admin.members.downloaded") : t("admin.members.downloadFirst")}</span>
            <button type="button" className="riso-btn small" disabled={downloading} onClick={download}>
              {downloading ? t("admin.members.downloading") : t("admin.members.download")}
            </button>
          </div>
          <label className="riso-admin-delete-label" htmlFor="admin-delete-email">
            {t("admin.members.typeEmail")}
          </label>
          <input
            id="admin-delete-email"
            className="riso-admin-delete-input"
            type="email"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            placeholder={member.email}
            onChange={(e) => setTyped(e.target.value)}
          />
          {error && (
            <p className="riso-admin-status" role="alert">
              {error}
            </p>
          )}
          <div className="riso-admin-delete-actions">
            <button type="button" className="riso-btn" disabled={state === "deleting"} onClick={onClose}>
              {t("common.cancel")}
            </button>
            <button type="submit" className="riso-btn riso-admin-delete-go" disabled={!matches || state === "deleting"}>
              {state === "deleting" ? t("admin.members.deleting") : t("admin.members.deleteForever")}
            </button>
          </div>
        </form>
      )}
    </Popup>
  );
}
