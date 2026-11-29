import { dict, t } from "../i18n/index.js";
import { Pill } from "./RisoPills.jsx";

// "How to read your Stats" on the Stats page: six picture cards, one idea each
// (design: the "Cookbook | Stats guide" canvas). Each card has a small example
// drawing and a black strip with the one thing to do. The drawings use made-up
// numbers (the card says so) and are decoration for a screen reader: the words
// beside them say the same thing. Strings: admin.stats.guideCards (en.js, fr.js).

const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" };

const ICONS = {
  wrench: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  again: <path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" />,
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  cross: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="m5 12 5 5 9-10" />,
  lines: <path d="M4 7h16M7 12h10M10 17h4" />,
  home: <path d="M3 11 12 4l9 7v9H3zM10 20v-5h4v5" />,
  hide: <path d="M3 3l18 18M10.6 6.1A9.7 9.7 0 0 1 12 6c5 0 9 6 9 6a15 15 0 0 1-3 3.5M6.5 7.6C4.3 9.2 3 12 3 12s4 6 9 6c1.4 0 2.7-.4 3.9-1" />,
  arrow: <path d="M3 12h16M14 7l5 5-5 5" />,
};

function Icon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...STROKE}>
      {ICONS[name]}
    </svg>
  );
}

function Card({ n, copy, children }) {
  return (
    <article className="riso-guide-card">
      <h3 className="riso-guide-card-title">
        <span className="riso-guide-num" aria-hidden="true">
          {n}
        </span>
        {copy.title}
      </h3>
      <div className="riso-guide-body">
        <span className="riso-guide-label">{copy.label}</span>
        {children}
      </div>
      <p className="riso-guide-action">{copy.action}</p>
    </article>
  );
}

const TOP_TONES = ["hot", "yellow", "green"];
const TOP_ICONS = [
  ["wrench", "hot"],
  ["calendar", "yellow"],
  ["again", "green"],
];

function TopCard({ copy }) {
  return (
    <Card n={1} copy={copy}>
      <ul className="riso-guide-rows">
        {copy.rows.map((text, i) => (
          <li key={text} className={i === 0 ? "first" : ""}>
            <Pill size="tag" tone={TOP_TONES[i]}>
              {copy.tags[i]}
            </Pill>
            {text}
          </li>
        ))}
      </ul>
      <ol className="riso-guide-loop">
        {copy.steps.map((step, i) => (
          <li key={step}>
            {i > 0 && (
              <span className="riso-guide-loop-arrow">
                <Icon name="arrow" size={18} />
              </span>
            )}
            <span className={`riso-guide-dot ${TOP_ICONS[i][1]}`}>
              <Icon name={TOP_ICONS[i][0]} size={22} />
            </span>
            {step}
          </li>
        ))}
      </ol>
    </Card>
  );
}

// The funnel's example people, step by step: the third step loses the most.
const FUNNEL = [20, 16, 6, 5, 4];
const BIGGEST = 2;

function DropCard({ copy }) {
  return (
    <Card n={2} copy={copy}>
      <ol className="riso-guide-funnel">
        {copy.steps.map((step, i) => (
          <li key={step} className={i === BIGGEST ? "drop" : ""}>
            <span className="riso-guide-funnel-text">
              {step} · {FUNNEL[i]}
              {i === BIGGEST && (
                <Pill size="mini" tone="hot">
                  {t("admin.stats.guideCards.drop.lost", { count: FUNNEL[i - 1] - FUNNEL[i] })}
                </Pill>
              )}
            </span>
            <span className="riso-guide-bar" style={{ width: `${(FUNNEL[i] / FUNNEL[0]) * 100}%` }} aria-hidden="true" />
          </li>
        ))}
      </ol>
      <p className="riso-guide-text">{copy.text}</p>
    </Card>
  );
}

// Monday first, as dict().days: Thursday flyers, Sunday planning.
const MOMENT_DAYS = { 3: "yellow", 6: "blue" };
const MOMENT_KEYS = ["yellow", "blue", "green"];

function BackCard({ copy }) {
  const active = 8;
  const users = 20;
  const percent = Math.round((active / users) * 100);
  return (
    <Card n={3} copy={copy}>
      <div className="riso-guide-ring-row">
        <span className="riso-guide-ring" style={{ "--share": `${percent}%` }} aria-hidden="true">
          <span>{percent}%</span>
        </span>
        <p>
          <strong>{t("admin.stats.guideCards.back.of", { active, users })}</strong>
          <br />
          {copy.week}
          <br />
          <span className="riso-guide-good">{copy.higher}</span>
        </p>
      </div>
      <span className="riso-guide-label">{copy.momentsLabel}</span>
      <ol className="riso-guide-week" aria-hidden="true">
        {dict().days.short.map((day, i) => (
          <li key={day}>
            {day.charAt(0)}
            <span className={MOMENT_DAYS[i] || ""} />
          </li>
        ))}
      </ol>
      <ul className="riso-guide-key">
        {copy.moments.map((moment, i) => (
          <li key={moment}>
            <span className={`riso-guide-swatch ${MOMENT_KEYS[i]}`} aria-hidden="true" />
            {moment}
          </li>
        ))}
      </ul>
    </Card>
  );
}

const JOURNEY_TIMES = ["0:00", "0:40", "1:55", "14:02", ""];

function JourneyCard({ copy }) {
  return (
    <Card n={4} copy={copy}>
      <ol className="riso-guide-journey">
        {copy.steps.map((step, i) => (
          <li key={step} className={i === 3 ? "after-pause" : ""}>
            {i === 3 && (
              <span className="riso-guide-pause">
                <Icon name="clock" size={18} />
                {copy.pause}
              </span>
            )}
            <span className="riso-guide-journey-step">
              <span className={`riso-guide-node${i === 2 ? " win" : i === 4 ? " stop" : ""}`} aria-hidden="true">
                {i === 2 && <Icon name="star" size={16} />}
                {i === 4 && <Icon name="cross" size={14} />}
              </span>
              <span className={i === 2 ? "strong" : ""}>{step}</span>
              {i === 2 && (
                <Pill size="mini" tone="green">
                  {copy.firstWin}
                </Pill>
              )}
              {i === 4 && (
                <Pill size="mini" tone="hot">
                  {t("admin.stats.stoppedHere")}
                </Pill>
              )}
              <span className="riso-guide-time">{JOURNEY_TIMES[i]}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="riso-guide-text">{copy.text}</p>
    </Card>
  );
}

const PAGE_VISITS = [142, 117, 83, 57, 8];
const CHOICES = [
  ["lines", "blue"],
  ["home", "yellow"],
  ["hide", "canvas"],
];

function PagesCard({ copy }) {
  const most = PAGE_VISITS[0];
  return (
    <Card n={5} copy={copy}>
      <ul className="riso-guide-pages">
        {copy.names.map((name, i) => (
          <li key={name} className={i === PAGE_VISITS.length - 1 ? "empty" : ""}>
            <span>{name}</span>
            <span className="riso-guide-bar" style={{ width: `${Math.max(6, (PAGE_VISITS[i] / most) * 100)}%` }} aria-hidden="true" />
            <span className="riso-guide-time">{PAGE_VISITS[i]}</span>
          </li>
        ))}
      </ul>
      <p className="riso-guide-text">{copy.pick}</p>
      <ul className="riso-guide-choices">
        {copy.choices.map((choice, i) => (
          <li key={choice} className={CHOICES[i][1]}>
            <Icon name={CHOICES[i][0]} size={22} />
            {choice}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function HabitCard({ copy }) {
  return (
    <Card n={6} copy={copy}>
      <div className="riso-guide-dodont">
        <div className="do">
          <strong>
            <Icon name="check" size={18} />
            {copy.do}
          </strong>
          <ul>
            {copy.dos.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <div className="dont">
          <strong>
            <Icon name="cross" size={18} />
            {copy.dont}
          </strong>
          <ul>
            {copy.donts.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  );
}

export default function StatsGuide() {
  const cards = dict().admin.stats.guideCards;
  return (
    <details className="riso-admin-card riso-stats-guide">
      <summary className="riso-admin-card-title">
        {t("admin.stats.guideTitle")}
        <Pill size="tag" tone="yellow">
          {t("admin.stats.guideNote")}
        </Pill>
      </summary>
      <div className="riso-guide-grid">
        <TopCard copy={cards.top} />
        <DropCard copy={cards.drop} />
        <BackCard copy={cards.back} />
        <JourneyCard copy={cards.journey} />
        <PagesCard copy={cards.pages} />
        <HabitCard copy={cards.habit} />
      </div>
    </details>
  );
}
