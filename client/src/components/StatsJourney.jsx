import { useEffect, useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { formatDate } from "../i18n/format.js";
import { FIRST_WINS, eventWords, journey, pageKey, spanParts, timeByPage, visitPath, visitReading } from "../lib/admin.js";
import { dayText } from "./Admin.jsx";
import { Pill } from "./RisoPills.jsx";
import { StatsIcon as Icon } from "./StatsIcons.jsx";

// A person's journey on the Stats page (design: the "Cookbook | Stats guide"
// canvas, "A person's journey"). From the top: chips (signed up, visits, time
// in the app, long pauses), the five first wins as a strip that fills in green,
// then each visit as a path of screen icons read left to right: how long they
// stayed between stops, the longest stop in yellow, quick page-hopping folded
// into one "Looked around" box, a long pause as a pink dashed line, a first win
// in green and where they left in pink. Under each path, where the time went
// and one line on what the visit says. Steps the app takes on its own are left
// out and counted in a note (isAppStep). The logic is in lib/admin.js
// (journey, visitPath, timeByPage, visitReading).

const clock = (date) => formatDate(date, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// A value in plain words, its keys filled in: { key } is looked up too.
export function words({ key, vars }) {
  const filled = Object.fromEntries(Object.entries(vars || {}).map(([k, v]) => [k, v && typeof v === "object" ? t(v.key) : v]));
  return t(key, filled);
}

// "5 minutes", "2 days".
export function spanText(ms) {
  const { unit, count } = spanParts(ms);
  return t(`admin.stats.span.${unit}`, { count });
}

const PAGE_ICONS = {
  home: "home",
  collection: "book",
  planner: "calendar",
  makeable: "pot",
  grocery: "cart",
  flyers: "tag",
  inventory: "box",
  help: "help",
};
const EVENT_ICONS = {
  signup: "person",
  login: "person",
  recipe_imported: "download",
  recipe_import_failed: "cross",
  meal_cooked: "pot",
  recipe_opened: "book",
  cook_mode_opened: "pot",
  store_mode_opened: "cart",
  api: "pen",
};
const WIN_ICONS = { imported: "download", recipeSaved: "bookmark", planned: "calendar", cooked: "pot", grocery: "cart" };

const failed = (event) => Number(event.props?.status) >= 400 || event.name === "recipe_import_failed";

// A stop's short name: a page by its name ("Planner"), anything else in words.
function stopName(event) {
  if (event.name === "screen_view") {
    const key = pageKey(event.detail);
    return key ? t(key) : event.detail || "?";
  }
  return words(eventWords(event));
}

function stopIcon(event) {
  if (event.name === "screen_view") return PAGE_ICONS[event.detail] || "dot";
  return EVENT_ICONS[event.name] || "dot";
}

function Wins({ path }) {
  const done = new Map(path.wins.map((win) => [win.key, win]));
  return (
    <div className="riso-journey-block">
      <div className="riso-journey-block-head">
        <h3 className="riso-admin-subtitle">{t("admin.stats.winsTitle")}</h3>
        <span className="riso-journey-mono">{t("admin.stats.winsCount", { count: done.size, total: FIRST_WINS.length })}</span>
      </div>
      <ol className="riso-journey-wins">
        {FIRST_WINS.map((key) => {
          const win = done.get(key);
          return (
            <li key={key} className={win ? "done" : ""}>
              <span className="riso-journey-win-dot">
                <Icon name={win ? "check" : WIN_ICONS[key]} size={22} />
              </span>
              <span className="riso-journey-win-name">{t(`admin.stats.win.${key}`)}</span>
              <span className="riso-journey-mono">{win ? (win.afterSignup != null ? t("admin.stats.winAfter", { span: spanText(win.afterSignup) }) : "✓") : t("admin.stats.winNotYet")}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// The line between two stops: how long they stayed on the one before (thick
// when that was the longest stop), or a pink dashed pause.
function Link({ item, afterLongest }) {
  if (item.gapBefore == null) return null;
  if (item.pauseBefore) {
    return (
      <span className="riso-journey-link pause">
        <span className="riso-journey-pause">
          <Icon name="clock" size={16} />
          {t("admin.stats.pause", { span: spanText(item.gapBefore) })}
        </span>
      </span>
    );
  }
  return (
    <span className={`riso-journey-link${afterLongest ? " long" : ""}`}>
      {item.gapBefore >= 1000 && <span className="riso-journey-gap">{spanText(item.gapBefore)}</span>}
      <span className="riso-journey-line" />
    </span>
  );
}

function Stop({ item }) {
  const { step } = item;
  const tone = step.stopped ? "stop" : step.firstWin ? "win" : item.longest ? "long" : failed(step.event) ? "fail" : step.event.name === "signup" ? "start" : "";
  return (
    <span className={`riso-journey-stop ${tone}`}>
      <span className="riso-journey-tile">
        <Icon name={step.firstWin ? "star" : stopIcon(step.event)} size={22} />
      </span>
      <span className="riso-journey-stop-name">{stopName(step.event)}</span>
      {failed(step.event) && (
        <Pill size="mini" tone="pink">
          {t("admin.stats.failed")}
        </Pill>
      )}
      {step.firstWin && (
        <Pill size="mini" tone="green">
          {t("admin.stats.firstWin")}
        </Pill>
      )}
      {item.longest && <span className="riso-journey-mono">{t("admin.stats.longest")}</span>}
      {step.stopped && (
        <Pill size="mini" tone="hot">
          {t("admin.stats.stoppedHere")}
        </Pill>
      )}
    </span>
  );
}

function Group({ item }) {
  const last = item.steps[item.steps.length - 1];
  return (
    <span className={`riso-journey-group${last.stopped ? " stop" : ""}`}>
      <strong>
        {t("admin.stats.lookedAround", {
          pages: t("admin.stats.pageCount", { count: item.steps.length }),
          span: spanText(item.duration),
        })}
      </strong>
      <span className="riso-journey-chips">
        {item.steps.map((step) => (
          <span key={step.event.id} className={step.event.name === "screen_view" ? "" : "action"}>
            {stopName(step.event)}
          </span>
        ))}
      </span>
      {last.stopped && (
        <Pill size="mini" tone="hot">
          {t("admin.stats.stoppedHere")}
        </Pill>
      )}
    </span>
  );
}

const TIME_TONES = ["yellow", "blue", "tint", "paper"];

function TimeBar({ visit }) {
  const rows = timeByPage(visit);
  const total = rows.reduce((sum, row) => sum + row.ms, 0);
  if (total < 1000) return null;
  const pages = rows.filter((row) => row.page !== "other");
  const shown = pages.slice(0, 3);
  const rest = total - shown.reduce((sum, row) => sum + row.ms, 0);
  const parts = [...shown.map((row) => ({ name: pageKey(row.page) ? t(pageKey(row.page)) : row.page, ms: row.ms })), ...(rest > 0 ? [{ name: t("admin.stats.timeOther"), ms: rest }] : [])];
  return (
    <div className="riso-journey-time">
      <span className="riso-journey-label">{t("admin.stats.timeTitle")}</span>
      <span className="riso-journey-timebar" aria-hidden="true">
        {parts.map((part, i) => (
          <span key={part.name + i} className={TIME_TONES[i]} style={{ width: `${(part.ms / total) * 100}%` }}>
            {part.ms / total >= 0.2 ? part.name : ""}
          </span>
        ))}
      </span>
      <span className="riso-journey-time-key">{parts.map((part) => `${part.name} ${spanText(part.ms)}`).join(" · ")}</span>
    </div>
  );
}

function readingText(reading) {
  if (reading.key === "paused") return t("admin.stats.reading.paused", { span: spanText(reading.step.gap), step: stopName(reading.step.event) });
  if (reading.key === "tour") return t("admin.stats.reading.tour", { count: reading.count });
  return t("admin.stats.reading.win", { win: t(`admin.stats.win.${reading.win}`) });
}

function Visit({ visit, n }) {
  const items = visitPath(visit);
  const reading = visitReading(visit, items);
  return (
    <div className="riso-journey-block riso-stats-visit">
      <div className="riso-journey-block-head">
        <h3 className="riso-admin-subtitle">{t("admin.stats.visitN", { n })}</h3>
        <span className="riso-journey-mono">
          {t("admin.stats.visitMeta", { date: clock(visit.start), span: spanText(visit.duration), steps: t("admin.stats.steps", { count: visit.steps.length }) })}
        </span>
      </div>
      <ol className="riso-journey-path">
        {items.map((item, i) => (
          <li key={item.kind === "group" ? `g-${item.steps[0].event.id}` : item.step.event.id} className={item.pauseBefore ? "pause" : ""}>
            <Link item={item} afterLongest={Boolean(items[i - 1]?.longest)} />
            {item.kind === "group" ? <Group item={item} /> : <Stop item={item} />}
          </li>
        ))}
      </ol>
      <TimeBar visit={visit} />
      {reading && (
        <p className="riso-journey-reading">
          <Pill size="tag" tone="yellow">
            {t("admin.stats.readingLabel")}
          </Pill>
          <span>{readingText(reading)}</span>
        </p>
      )}
    </div>
  );
}

function Legend() {
  const keys = ["long", "win", "pause", "group", "action", "stop"];
  return (
    <ul className="riso-journey-legend">
      {keys.map((key) => (
        <li key={key}>
          <span className={`riso-journey-swatch ${key}`} aria-hidden="true" />
          {t(`admin.stats.legend.${key}`)}
        </li>
      ))}
    </ul>
  );
}

export default function Journey({ person, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const who = person.name || person.email;
  useEffect(() => {
    let live = true;
    setData(null);
    setError(false);
    api
      .adminTimeline(person.id)
      .then((res) => live && setData(res))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [person.id]);
  const path = data ? journey(data.events, data.signedUpAt) : null;
  const inApp = path ? path.visits.reduce((sum, visit) => sum + visit.duration, 0) : 0;
  return (
    <section className="riso-admin-card riso-stats-timeline" aria-labelledby="stats-timeline-title">
      <div className="riso-admin-card-head">
        <h2 id="stats-timeline-title" className="riso-admin-card-title">
          {t("admin.stats.journeyTitle", { who })}
        </h2>
        <button type="button" className="riso-btn small" onClick={onClose}>
          {t("common.close")}
        </button>
      </div>
      {error ? (
        <p className="riso-admin-status">{t("admin.stats.timelineError")}</p>
      ) : !data ? (
        <p className="riso-admin-status">{t("admin.stats.timelineLoading")}</p>
      ) : path.visits.length === 0 ? (
        <p className="riso-admin-card-text">{t("admin.stats.timelineEmpty")}</p>
      ) : (
        <>
          <ul className="riso-journey-chips summary">
            <li>{t("admin.stats.signedUpChip", { date: dayText(data.signedUpAt) })}</li>
            <li>{t("admin.stats.visits", { count: path.visits.length })}</li>
            <li className="yellow">{t("admin.stats.inApp", { span: spanText(inApp) })}</li>
            <li>{t("admin.stats.pauses", { count: path.pauses })}</li>
          </ul>
          <Wins path={path} />
          {path.visits.map((visit, i) => (
            <Visit key={visit.start} visit={visit} n={path.visits.length - i} />
          ))}
          {path.hidden > 0 && (
            <p className="riso-journey-hidden">
              <Icon name="help" size={18} />
              {t("admin.stats.hiddenSteps", { count: path.hidden })}
            </p>
          )}
          <Legend />
        </>
      )}
    </section>
  );
}
