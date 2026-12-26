import { useState } from "react";
import { askClosed, closeAsk, isNewFromFriend, useAlerts } from "../lib/alerts.js";
import { useIsPhone } from "../hooks/useIsPhone.js";
import { t } from "../i18n/index.js";
import { Popup, Switch } from "./RisoControls.jsx";
import { StatsIcon } from "./StatsIcons.jsx";

// Alerts when a friend sends a recipe (design: the "Cookbook | Friend alerts" canvas; the device side
// is lib/alerts.js): the dot, the card that offers alerts, the iPhone's steps, the Notifications page.

// The pink dot: something new is waiting behind this tab. It goes inside the tab's button, which
// points at `id` with aria-describedby, so the button keeps its name and the news is said after it.
export function NewDot({ id }) {
  return (
    <>
      <span className="new-dot" aria-hidden="true" />
      <span id={id} hidden>
        {t("alerts.dot")}
      </span>
    </>
  );
}

// What turning alerts on says, once the phone has answered.
async function turnOnAndTell(alerts, onToast) {
  try {
    const status = await alerts.turnOn();
    if (status === "on") onToast(t("alerts.onToast"));
    if (status === "blocked") onToast(t("alerts.blockedToast"));
  } catch {
    onToast(t("alerts.failed"));
  }
}

// iPhone, in the browser: alerts work only once the app is on the Home Screen.
export function InstallSheet({ onClose, onNotNow }) {
  const isPhone = useIsPhone();
  return (
    <Popup label={t("alerts.install.title")} onClose={onClose} isPhone={isPhone} narrow>
      <div className="al-install">
        <h2 className="al-install-title">{t("alerts.install.title")}</h2>
        <p className="al-text">{t("alerts.install.why")}</p>
        <ol className="al-steps">
          {["share", "add", "open"].map((step) => (
            <li key={step}>
              <span>
                <b>{t(`alerts.install.${step}`)}</b>
                <small>{t(`alerts.install.${step}Hint`)}</small>
              </span>
              {step !== "open" && <StatsIcon name={step === "share" ? "iosShare" : "iosAdd"} size={26} />}
            </li>
          ))}
        </ol>
        <div className="al-actions">
          <button type="button" className="riso-btn primary" onClick={onClose}>
            {t("common.gotIt")}
          </button>
          {onNotNow && (
            <button type="button" className="al-quiet" onClick={onNotNow}>
              {t("alerts.ask.notNow")}
            </button>
          )}
        </div>
      </div>
    </Popup>
  );
}

// On From friends, on a phone, once a friend's recipe has been opened: the moment the offer makes
// sense. "Not now" closes it for good on this device (the Notifications page is still there).
export function AlertsAsk({ user, recipes, onToast }) {
  const isPhone = useIsPhone();
  const alerts = useAlerts(user.id);
  const [closed, setClosed] = useState(askClosed);
  const [installing, setInstalling] = useState(false);
  const opened = recipes.some((r) => r.sharedAt && r.sharedSeen && !r.onShelf && !isNewFromFriend(r));
  if (!isPhone || closed || !opened || !["off", "install"].includes(alerts.status)) return null;

  function notNow() {
    closeAsk();
    setClosed(true);
  }
  return (
    <section className="al-ask" aria-label={t("alerts.ask.title")}>
      <span className="al-ask-icon">
        <StatsIcon name="bell" size={24} />
      </span>
      <div className="al-ask-words">
        <b className="al-ask-title">{t("alerts.ask.title")}</b>
        <p className="al-text">{t("alerts.ask.text")}</p>
      </div>
      <div className="al-actions">
        <button
          type="button"
          className="riso-btn primary"
          disabled={alerts.busy}
          onClick={() => (alerts.status === "install" ? setInstalling(true) : turnOnAndTell(alerts, onToast))}
        >
          {t("alerts.ask.turnOn")}
        </button>
        <button type="button" className="al-quiet" onClick={notNow}>
          {t("alerts.ask.notNow")}
        </button>
      </div>
      {installing && <InstallSheet onClose={() => setInstalling(false)} onNotNow={notNow} />}
    </section>
  );
}

// The account menu's Notifications: one switch, for this device.
export function AlertsPage({ user, onBack, onToast }) {
  const isPhone = useIsPhone();
  const alerts = useAlerts(user.id);
  const [installing, setInstalling] = useState(false);
  const { status } = alerts;
  const label = t(isPhone ? "alerts.page.thisPhone" : "alerts.page.thisDevice");

  async function toggle() {
    if (alerts.busy) return;
    if (status !== "on") return turnOnAndTell(alerts, onToast);
    await alerts.turnOff();
    onToast(t("alerts.offToast"));
  }
  const hint = { install: "alerts.page.install", blocked: "alerts.page.blocked", unsupported: "alerts.page.unsupported" }[status] ?? "alerts.page.hint";
  return (
    <div className="riso-theme fp-page" data-theme="light">
      <div className="fp-inner al-page">
        <button type="button" className="fp-back" onClick={onBack}>
          ← {t("alerts.page.back")}
        </button>
        <h1 className="fp-title fp-accent">{t("alerts.menu")}</h1>
        <section className="fp-section">
          <h2 className="share-kicker">{t("alerts.page.kicker")}</h2>
          <div className="fp-card al-row">
            <StatsIcon name="bell" size={24} />
            <div className="al-row-words">
              <b>{label}</b>
              <p className="al-text">{t(hint)}</p>
            </div>
            {(status === "on" || status === "off") && <Switch on={status === "on"} onToggle={toggle} label={label} />}
            {status === "install" && (
              <button type="button" className="riso-btn small" onClick={() => setInstalling(true)}>
                {t("alerts.page.showMe")}
              </button>
            )}
          </div>
          <p className="al-note">
            <span className="new-dot" aria-hidden="true" />
            <span>{t("alerts.page.dotNote")}</span>
          </p>
        </section>
      </div>
      {installing && <InstallSheet onClose={() => setInstalling(false)} />}
    </div>
  );
}
