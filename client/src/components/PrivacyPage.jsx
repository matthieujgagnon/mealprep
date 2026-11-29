import { dict, t, useLang } from "../i18n/index.js";
import { LanguageSwitch } from "./RisoControls.jsx";

// The Privacy page (/privacy): what the app keeps, why, who else handles it and
// how to ask for your information or have it deleted. Open to everyone, signed in
// or not (AuthGate shows it ahead of the session check), so the signup screen can
// link to it. Every word lives in en.js / fr.js under "privacy"; the contact
// address is same.privacyEmail. The text must match what lib/usage.js (server)
// records: change both together.
//
// Linked from the signup form, the account menu and Help.

export const PRIVACY_PATH = "/privacy";

export function isPrivacyPath(pathname) {
  return pathname.replace(/\/+$/, "") === PRIVACY_PATH;
}

const SECTION_IDS = ["who", "keeps", "never", "why", "others", "howLong", "choices"];

// One line of a section: **words** are bold, and {email} becomes a mailto link.
function PrivacyLine({ text }) {
  const email = t("same.privacyEmail");
  return text.split(/(\*\*[^*]+\*\*|\{email\})/).map((part, i) => {
    if (part === "{email}")
      return (
        <a key={i} href={`mailto:${email}`}>
          {email}
        </a>
      );
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    return part;
  });
}

export function PrivacyPage() {
  useLang(); // the sections come straight from the dictionary
  const sections = dict().privacy.sections;
  return (
    <div className="auth-page riso-theme riso-auth riso-privacy">
      <div className="riso-auth-col riso-privacy-col">
        <div className="riso-privacy-top">
          <a className="riso-auth-link" href="/">
            {t("privacy.back")}
          </a>
          <div className="riso-auth-lang">
            <LanguageSwitch persist={false} />
          </div>
        </div>
        <div className="riso-auth-head">
          <span className="riso-auth-eyebrow">{t("privacy.eyebrow")}</span>
          <h1 className="riso-auth-title">{t("privacy.title")}</h1>
          <p className="riso-privacy-updated">{t("privacy.updated")}</p>
        </div>
        <div className="auth-card riso-auth-card riso-privacy-card">
          {SECTION_IDS.map((id) => (
            <section key={id} className="riso-privacy-section" aria-labelledby={`privacy-${id}`}>
              <h2 id={`privacy-${id}`} className="riso-privacy-heading">
                {sections[id].title}
              </h2>
              <ul className="riso-privacy-lines">
                {sections[id].lines.map((line) => (
                  <li key={line}>
                    <PrivacyLine text={line} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
