import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { DEFAULT_KIND, ERROR_KIND, EXPECTED_MAX_LENGTH, FEEDBACK_KINDS, FEEDBACK_MAX_LENGTH, canSend, feedbackContext, showCounter } from "../lib/feedback.js";
import { clearTrail, openNow, readTrail, trailForSend } from "../lib/feedbackTrail.js";
import { openText, problemText, stepText, trailClock } from "../lib/feedbackTrailText.js";
import { takeScreenshot } from "../lib/feedbackScreenshot.js";
import { ConfirmDialog } from "./ConfirmDialog.jsx";
import { Popup, Switch } from "./RisoControls.jsx";

// The Feedback form (design: Matt's plan in the Feedback pull request; shared
// pieces: Popup, ConfirmDialog, the chips and buttons). It is one form for every
// way in: the avatar menu's "Send feedback", the button at the end of Help, a
// "Report a problem" link beside an error message, and the crash screen.
//
// App.jsx keeps it open or closed and provides FeedbackContext, whose value opens
// it: openFeedback({ kind?, errorName? }). A place that wants to offer it reads
// `useFeedback()` (null when there is no form to open, so it shows nothing).
//
// The tester writes a message and picks a kind; for "Something's wrong" a second,
// optional box asks what they expected. The app adds what lib/feedback.js
// `feedbackContext` lists, and the last few minutes of this visit
// (lib/feedbackTrail.js: steps, problems, what was open), which the form lists under
// "Sent with it", each with a switch to leave it out, and shows line by line on
// "See exactly what's sent". "Add a screenshot" (lib/feedbackScreenshot.js) takes a
// picture of the screen behind the form only when pressed, shows it, and Remove takes it
// off; nothing is sent without it being seen. A failed send keeps the text and says so. Closing with
// something typed asks first.

export const FeedbackContext = createContext(null);
export const useFeedback = () => useContext(FeedbackContext);

// "Report a problem": a small link beside an error message that opens the form with
// "Something's wrong" chosen. `errorName` is a fixed label for the message the
// person saw ("LoadError"), never its text. Nothing when there is no form to open.
export function ReportProblemLink({ errorName, className = "riso-report-link" }) {
  const open = useFeedback();
  if (!open) return null;
  return (
    <button type="button" className={className} onClick={() => open({ kind: ERROR_KIND, errorName })}>
      {t("feedback.reportProblem")}
    </button>
  );
}

// preset  { kind?, errorName? } from the place that opened it
// page    the page the person is on ("planner"), sent with the message
// onSent  called once the server has saved it (the caller closes the form and says thanks)
// onClose called when the person leaves without sending
export function FeedbackForm({ preset = {}, page, onSent, onClose }) {
  const isPhone = useIsPhone();
  const [message, setMessage] = useState("");
  const [expected, setExpected] = useState("");
  const [kind, setKind] = useState(preset.kind || DEFAULT_KIND);
  // What was open and what happened, as it was when the form opened.
  const [opened] = useState(() => openNow());
  const [trail] = useState(() => readTrail());
  const [sendParts, setSendParts] = useState({ steps: true, problems: true, open: true });
  const [showAll, setShowAll] = useState(false);
  // The screenshot: null, "taking", "failed" or { url } (a JPEG data URL).
  const [shot, setShot] = useState(null);
  async function addScreenshot() {
    setShot("taking");
    try {
      setShot({ url: await takeScreenshot() });
    } catch {
      setShot("failed");
    }
  }
  const flip = (part) => setSendParts((parts) => ({ ...parts, [part]: !parts[part] }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    boxRef.current?.focus();
  }, []);

  function requestClose() {
    if (busy) return;
    if (message.trim() || expected.trim()) setAsking(true);
    else onClose();
  }

  // Escape closes this form and only this one: the page or pop-up under it (the
  // Inventory item form, the recipe form) keeps its own state. It is taken in the
  // capture phase, as ConfirmDialog does, and left to the question while that is up.
  const escape = useRef({});
  escape.current = { asking, requestClose };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || escape.current.asking) return;
      e.preventDefault();
      e.stopPropagation();
      escape.current.requestClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (!canSend(message, busy)) return;
    setBusy(true);
    setError(null);
    try {
      await api.sendFeedback({
        message,
        kind,
        ...(kind === ERROR_KIND && expected.trim() ? { expected } : {}),
        ...feedbackContext({ page, errorName: preset.errorName }),
        trail: trailForSend(sendParts, opened),
        ...(shot?.url ? { screenshot: shot.url } : {}),
      });
      clearTrail();
      onSent();
    } catch (err) {
      // The server's own words (in the reader's language) for "too long" and "you've
      // sent a lot"; anything else, including no connection, is the general message.
      setError(err.status === 400 || err.status === 429 ? err.message : t("feedback.sendFailed"));
      setBusy(false);
    }
  }

  return createPortal(
    <div className="riso-theme riso-feedback-layer" data-theme="light">
      <Popup label={t("feedback.menu")} onClose={requestClose} isPhone={isPhone} narrow>
        <form className="riso-feedback" onSubmit={submit} noValidate>
          <header className="riso-feedback-head">
            <h2 className="riso-feedback-title">
              {t("feedback.titleStart")} <span className="accent">{t("feedback.titleAccent")}</span>
            </h2>
            <p className="riso-feedback-intro">{t("feedback.intro")}</p>
          </header>

          <fieldset className="riso-feedback-kinds">
            <legend className="riso-feedback-label">{t("feedback.kindLabel")}</legend>
            <div className="riso-chip-row">
              {FEEDBACK_KINDS.map((k) => (
                <button key={k} type="button" className={`riso-chip${kind === k ? " active" : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {t(`feedback.kinds.${k}`)}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="riso-feedback-field">
            <label className="riso-feedback-label" htmlFor="feedback-message">
              {t("feedback.messageLabel")}
            </label>
            <textarea
              id="feedback-message"
              ref={boxRef}
              rows={isPhone ? 5 : 6}
              maxLength={FEEDBACK_MAX_LENGTH}
              value={message}
              placeholder={t("feedback.placeholder")}
              onChange={(e) => setMessage(e.target.value)}
            />
            {showCounter(message) && (
              <span className="riso-feedback-count" aria-live="polite">
                {t("feedback.counter", { count: message.length, max: FEEDBACK_MAX_LENGTH })}
              </span>
            )}
          </div>

          {kind === ERROR_KIND && (
            <div className="riso-feedback-field">
              <label className="riso-feedback-label" htmlFor="feedback-expected">
                {t("feedback.expectedLabel")} <span className="riso-feedback-optional">{t("feedback.optional")}</span>
              </label>
              <textarea
                id="feedback-expected"
                rows={2}
                maxLength={EXPECTED_MAX_LENGTH}
                value={expected}
                placeholder={t("feedback.expectedPlaceholder")}
                onChange={(e) => setExpected(e.target.value)}
              />
            </div>
          )}

          <div className="riso-feedback-shot">
            {shot?.url ? (
              <>
                <img className="riso-feedback-shot-img" src={shot.url} alt={t("feedback.shot.alt")} />
                <div className="riso-feedback-part-text">
                  <span className="riso-feedback-part-label">{t("feedback.shot.added")}</span>
                  <span className="riso-feedback-part-note">{t("feedback.shot.check")}</span>
                  <button type="button" className="riso-btn small riso-feedback-shot-remove" onClick={() => setShot(null)}>
                    {t("feedback.shot.remove")}
                  </button>
                </div>
              </>
            ) : (
              <div className="riso-feedback-part-text">
                <button type="button" className="riso-btn small" disabled={shot === "taking"} onClick={addScreenshot}>
                  {t(shot === "taking" ? "feedback.shot.taking" : "feedback.shot.add")}
                </button>
                <span className="riso-feedback-part-note" role={shot === "failed" ? "alert" : undefined}>
                  {t(shot === "failed" ? "feedback.shot.failed" : "feedback.shot.note")}
                </span>
              </div>
            )}
          </div>

          <section className="riso-feedback-trail" aria-labelledby="feedback-trail-title">
            <h3 id="feedback-trail-title" className="riso-feedback-trail-title">
              {t("feedback.trail.title")}
            </h3>
            <SendPart
              label={t("feedback.trail.steps")}
              note={trail.steps.length ? t("feedback.trail.stepsCount", { count: trail.steps.length }) : t("feedback.trail.stepsNote")}
              on={sendParts.steps}
              onToggle={() => flip("steps")}
            />
            <SendPart
              label={t("feedback.trail.problems")}
              note={trail.problems.length ? t("feedback.trail.problemsCount", { count: trail.problems.length }) : t("feedback.trail.problemsNone")}
              on={sendParts.problems}
              onToggle={() => flip("problems")}
            />
            <SendPart label={t("feedback.trail.open")} note={openText(opened)} on={sendParts.open} onToggle={() => flip("open")} />
            <button type="button" className="riso-feedback-showall" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
              {t(showAll ? "feedback.trail.hideAll" : "feedback.trail.showAll")}
            </button>
            {showAll && <ExactlySent trail={trail} opened={opened} parts={sendParts} />}
            <p className="riso-feedback-attached">{t("feedback.attached")}</p>
          </section>

          {error && (
            <p className="riso-feedback-error" role="alert">
              {error}
            </p>
          )}

          <div className="riso-feedback-actions">
            <button type="button" className="riso-btn" onClick={requestClose}>
              {t("common.cancel")}
            </button>
            <button type="submit" className="riso-btn primary" disabled={!canSend(message, busy)}>
              {busy ? t("feedback.sending") : t("feedback.send")}
            </button>
          </div>
        </form>
      </Popup>
      {asking && (
        <ConfirmDialog
          message={t("feedback.discardAsk")}
          stayLabel={t("feedback.keepWriting")}
          leaveLabel={t("feedback.discard")}
          onStay={() => setAsking(false)}
          onLeave={onClose}
        />
      )}
    </div>,
    document.body
  );
}

// One part of what's sent, with its switch (the shared Switch).
function SendPart({ label, note, on, onToggle }) {
  return (
    <div className="riso-feedback-part">
      <div className="riso-feedback-part-text">
        <span className="riso-feedback-part-label">{label}</span>
        {note && <span className="riso-feedback-part-note">{note}</span>}
      </div>
      <Switch on={on} onToggle={onToggle} label={label} />
    </div>
  );
}

// "See exactly what's sent": every line, as the inbox will show it (a part switched
// off is not listed). Recipe titles are not shown here: only the inbox has them.
function ExactlySent({ trail, opened, parts }) {
  const lines = [
    ...(parts.steps ? trail.steps.map((step) => ({ at: step.at, text: stepText(step), problem: false })) : []),
    ...(parts.problems ? trail.problems.map((problem) => ({ at: problem.at, text: problemText(problem), problem: true })) : []),
  ].sort((a, b) => a.at - b.at);
  return (
    <div className="riso-feedback-exact">
      {lines.length === 0 && !parts.open ? (
        <p className="riso-feedback-part-note">{t("feedback.trail.nothing")}</p>
      ) : (
        <ol className="riso-feedback-lines">
          {lines.map((line, i) => (
            <li key={i} className={line.problem ? "problem" : undefined}>
              <span className="riso-feedback-line-time">{trailClock(line.at)}</span> {line.text}
            </li>
          ))}
          {parts.open && (
            <li>
              <span className="riso-feedback-line-time">{t("feedback.trail.openShort")}</span> {openText(opened)}
            </li>
          )}
        </ol>
      )}
    </div>
  );
}
