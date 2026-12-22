import { useState } from "react";
import { dict, t, useLang } from "../i18n/index.js";
import { HelpText } from "./HelpCopies.jsx";
import { useFeedback } from "./Feedback.jsx";
import { helpLinesFor } from "../lib/helpCopies.js";
import { PRIVACY_PATH } from "./PrivacyPage.jsx";

// The in-app guide: one section per screen, a FAQ and the outside sources.
// Every word lives in en.js / fr.js under "help" (the sections and answers
// are lists of sentences, so they're read from the dictionary directly). A
// sentence that names a button writes [[id]] there, and HelpText draws a
// small copy of that button in its place. Text between <admin> and </admin> is
// only shown to an admin (lib/helpCopies.js helpLinesFor).

const SECTION_IDS = [
  "home",
  "recipes",
  "recipeCard",
  "cookMode",
  "planner",
  "makeable",
  "grocery",
  "flyers",
  "inventory",
  "account",
];
const FAQ_IDS = ["flyers", "import", "groceryItem", "shelfLife", "language", "data"];

// What each source is used for is translated; so is Statistics Canada's name,
// its credit and its pages (a French page in French). The other names are
// the same in both languages (same.*), and so are their addresses.
const SOURCES = [
  {
    id: "statcan",
    name: "help.sources.statcan.name",
    hrefKey: "help.sources.statcan.tableUrl",
    licence: true,
  },
  { id: "healthCanada", name: "help.sources.healthCanada.name", hrefKey: "help.sources.healthCanada.url", licence: true },
  { id: "cpma", name: "help.sources.cpma.name", href: "https://www.halfyourplate.ca/wp-content/uploads/2022/08/cpma_fruits_and_vegetables_storage_guide-final2.pdf" },
  { id: "foodGuide", name: "help.sources.foodGuide.name", hrefKey: "help.sources.foodGuide.url" },
  { id: "usda", name: "same.usdaName", href: "https://www.foodsafety.gov/keep-food-safe/foodkeeper-app" },
  { id: "mealdb", name: "same.mealdb", href: "https://www.themealdb.com/" },
  { id: "flipp", name: "same.flipp", href: "https://flipp.com/" },
  { id: "leRabais", name: "same.leRabais", href: "https://lerabais.com/" },
  { id: "gemini", name: "same.gemini", href: "https://ai.google.dev/gemini-api" },
];

// A credit's link button: full width of its card, the words on the left
// (wrapping inside the button when long) and the arrow on the right.
function SourceLink({ href, label }) {
  return (
    <a className="riso-btn riso-help-source-link" href={href} target="_blank" rel="noopener noreferrer">
      <span className="riso-help-source-link-label">{label}</span>
      <span className="riso-help-source-link-arrow" aria-hidden="true">
        ↗
      </span>
    </a>
  );
}

function jumpTo(id) {
  const el = document.getElementById(`help-${id}`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  el.focus({ preventScroll: true });
}

function FaqItem({ id, open, onToggle, question, answer, isAdmin }) {
  const buttonId = `help-faq-q-${id}`;
  const panelId = `help-faq-a-${id}`;
  return (
    <div className={`riso-help-faq-item${open ? " open" : ""}`}>
      <h3 className="riso-help-faq-heading">
        <button
          type="button"
          id={buttonId}
          className="riso-help-faq-q"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
        >
          <span>{question}</span>
          <span className="riso-help-faq-mark" aria-hidden="true">
            {open ? "−" : "+"}
          </span>
        </button>
      </h3>
      <div id={panelId} role="region" aria-labelledby={buttonId} className="riso-help-faq-a" hidden={!open}>
        {helpLinesFor(answer, isAdmin).map((paragraph) => (
          <p key={paragraph}>
            <HelpText text={paragraph} />
          </p>
        ))}
      </div>
    </div>
  );
}

export function Help({ isAdmin = false }) {
  useLang(); // re-render when the language changes: the lists below come straight from the dictionary
  const [openFaq, setOpenFaq] = useState(() => new Set());
  const help = dict().help;
  const openFeedback = useFeedback();

  function toggleFaq(id) {
    setOpenFaq((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="riso-theme riso-help" data-theme="light">
      <div className="riso-recipes-heading">
        <div className="riso-eyebrow">{t("help.eyebrow")}</div>
        <h1 className="riso-recipes-title">
          {t("help.titleStart")} <span className="accent">{t("help.titleAccent")}</span>
        </h1>
        <p className="riso-help-intro">{t("help.intro")}</p>
      </div>

      <nav className="riso-chip-row riso-help-menu" aria-label={t("help.menuLabel")}>
        {[...SECTION_IDS, "faq", "credits"].map((id) => (
          <button key={id} type="button" className="riso-chip" onClick={() => jumpTo(id)}>
            {id === "faq" ? t("same.faq") : t(`help.nav.${id}`)}
          </button>
        ))}
      </nav>

      {SECTION_IDS.map((id) => (
        <section key={id} id={`help-${id}`} tabIndex={-1} className="riso-help-card" aria-labelledby={`help-${id}-title`}>
          <h2 id={`help-${id}-title`} className="riso-help-card-title">
            {t(`help.sections.${id}.title`)}
          </h2>
          <ul className="riso-help-lines">
            {helpLinesFor(help.sections[id].lines, isAdmin).map((line) => (
              <li key={line}>
                <HelpText text={line} />
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section id="help-faq" tabIndex={-1} className="riso-help-card" aria-labelledby="help-faq-title">
        <h2 id="help-faq-title" className="riso-help-card-title">
          {t("help.faqTitle")}
        </h2>
        <div className="riso-help-faq">
          {FAQ_IDS.map((id) => (
            <FaqItem
              key={id}
              id={id}
              open={openFaq.has(id)}
              onToggle={() => toggleFaq(id)}
              question={help.faq[id].q}
              answer={help.faq[id].a}
              isAdmin={isAdmin}
            />
          ))}
        </div>
      </section>

      <section id="help-credits" tabIndex={-1} className="riso-help-card" aria-labelledby="help-credits-title">
        <h2 id="help-credits-title" className="riso-help-card-title">
          {t("help.creditsTitle")}
        </h2>
        <p className="riso-help-credits-intro">{t("help.creditsIntro")}</p>
        <ul className="riso-help-sources">
          {SOURCES.map((source) => (
            <li key={source.id} className="riso-help-source">
              <h3 className="riso-help-source-name">{t(source.name)}</h3>
              <p>{t(`help.sources.${source.id}.use`)}</p>
              {source.licence && <p className="riso-help-licence">{t(`help.sources.${source.id}.credit`)}</p>}
              <div className="riso-help-source-links">
                <SourceLink href={source.hrefKey ? t(source.hrefKey) : source.href} label={t("help.visit", { name: t(source.name) })} />
                {source.licence && <SourceLink href={t(`help.sources.${source.id}.licenceUrl`)} label={t(`help.sources.${source.id}.licenceLink`)} />}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section id="help-privacy" tabIndex={-1} className="riso-help-card" aria-labelledby="help-privacy-title">
        <h2 id="help-privacy-title" className="riso-help-card-title">
          {t("privacy.helpTitle")}
        </h2>
        <p>{t("privacy.helpText")}</p>
        <div className="riso-help-source-links">
          <a className="riso-btn riso-help-source-link" href={PRIVACY_PATH}>
            <span className="riso-help-source-link-label">{t("privacy.menu")}</span>
            <span className="riso-help-source-link-arrow" aria-hidden="true">
              →
            </span>
          </a>
        </div>
      </section>

      {openFeedback && (
        <section id="help-feedback" tabIndex={-1} className="riso-help-card riso-help-feedback" aria-labelledby="help-feedback-title">
          <h2 id="help-feedback-title" className="riso-help-card-title">
            {t("feedback.helpTitle")}
          </h2>
          <p>{t("feedback.helpText")}</p>
          <button type="button" className="riso-btn primary" onClick={() => openFeedback()}>
            {t("feedback.menu")}
          </button>
        </section>
      )}
    </div>
  );
}
