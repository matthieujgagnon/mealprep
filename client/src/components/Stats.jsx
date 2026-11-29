import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { dict, t } from "../i18n/index.js";
import { eventWords, pageKey, sortPeople } from "../lib/admin.js";
import { Heading, NotAllowed, dayText } from "./Admin.jsx";
import { Switch } from "./RisoControls.jsx";
import StatsGuide from "./StatsGuide.jsx";
import Journey from "./StatsJourney.jsx";
import { CountPill, Pill } from "./RisoPills.jsx";

// The Stats page (address /admin/stats), for admins only: what people actually
// do in the app, and what to do about it. "What to work on" (plain sentences
// worked out from the numbers, most important first, each with what it means
// and one thing to try: insightSignals in server/src/lib/usage.js), "How to
// read your Stats", four number tiles, the first-steps funnel (where new people
// stop), the most-opened pages this week, one sortable row per person, and a
// person's journey drawn as a path (StatsJourney.jsx; journey and visitPath
// in lib/admin.js). Built from the Admin page's pieces
// (its heading, cards, table and denied card) and the shared switch and pills.
// The numbers come from GET /api/admin/stats (server/src/lib/usage.js
// statsSummary): counts of what each person has in the app for everyone, and
// what they did (pages, active days, import failures, timeline) only for people
// who share their usage. Admins (ADMIN_EMAILS) are left out unless "Include
// admins" is on. The server checks ADMIN_EMAILS on every /api/admin call.

const COLUMNS = [
  "name",
  "email",
  "signedUpAt",
  "lastActiveAt",
  "activeDays",
  "recipesSaved",
  "recipesImported",
  "importFailures",
  "mealsPlanned",
  "mealsCooked",
  "groceryItems",
  "aiUses",
];
const DATE_COLUMNS = new Set(["signedUpAt", "lastActiveAt"]);
// The words of one insight: its numbers filled in, a day number read as the
// day's name and a list of pages as their names.
function insightVars(vars) {
  const out = { ...vars };
  if (typeof vars.day === "number") out.day = dict().days.long[vars.day];
  if (Array.isArray(vars.pages)) out.pages = vars.pages.map((page) => (pageKey(page) ? t(pageKey(page)) : page)).join(", ");
  return out;
}

const LEVEL_TONES = { 3: "pink", 2: "yellow", 1: "canvas" };

function Insights({ insights }) {
  return (
    <section className="riso-admin-card riso-stats-insights" aria-labelledby="stats-insights-title">
      <h2 id="stats-insights-title" className="riso-admin-card-title">
        {t("admin.stats.insightsTitle")}
      </h2>
      <p className="riso-admin-card-text">{t("admin.stats.insightsIntro")}</p>
      <ol className="riso-stats-insight-list">
        {insights.map((insight) => {
          const base = `admin.stats.insight.${insight.key}`;
          const vars = insightVars(insight.vars || {});
          return (
            <li key={insight.key} className={`riso-stats-insight level-${insight.level}`}>
              <div className="riso-stats-insight-head">
                <Pill size="tag" tone={LEVEL_TONES[insight.level]}>
                  {t(`admin.stats.level.${insight.level}`)}
                </Pill>
                <h3 className="riso-stats-insight-title">{t(`${base}.title`, vars)}</h3>
              </div>
              <p>
                <strong>{t("admin.stats.means")}: </strong>
                {t(`${base}.means`, vars)}
              </p>
              <p>
                <strong>{t("admin.stats.try")}: </strong>
                {t(`${base}.try`, vars)}
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Tiles({ totals }) {
  const tiles = [
    ["users", totals.users],
    ["active7", totals.active7],
    ["activeToday", totals.activeToday],
    ["aiToday", totals.aiToday],
  ];
  return (
    <div className="riso-stats-tiles">
      {tiles.map(([key, value]) => (
        <div key={key} className="riso-stats-tile">
          <span className="riso-stats-tile-value">{value}</span>
          <span className="riso-stats-tile-label">{t(`admin.stats.tiles.${key}`)}</span>
        </div>
      ))}
    </div>
  );
}

function Funnel({ steps }) {
  return (
    <section className="riso-admin-card riso-stats-funnel" aria-labelledby="stats-funnel-title">
      <h2 id="stats-funnel-title" className="riso-admin-card-title">
        {t("admin.stats.funnelTitle")}
      </h2>
      <ol className="riso-stats-bars">
        {steps.map((step) => (
          <li key={step.key} className="riso-stats-bar-row">
            <span className="riso-stats-bar-label">{t(`admin.stats.funnel.${step.key}`)}</span>
            <span className="riso-stats-bar" aria-hidden="true">
              <span className="riso-stats-bar-fill" style={{ width: `${step.percent}%` }} />
            </span>
            <span className="riso-stats-bar-value">
              {step.count} · {step.percent}%
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Pages({ pages }) {
  const top = pages[0]?.count || 1;
  const label = (page) => {
    const words_ = eventWords({ name: "screen_view", detail: page }).vars.page;
    return typeof words_ === "object" ? t(words_.key) : words_;
  };
  return (
    <section className="riso-admin-card riso-stats-pages" aria-labelledby="stats-pages-title">
      <h2 id="stats-pages-title" className="riso-admin-card-title">
        {t("admin.stats.pagesTitle")}
      </h2>
      {pages.length === 0 ? (
        <p className="riso-admin-card-text">{t("admin.stats.pagesEmpty")}</p>
      ) : (
        <ol className="riso-stats-bars">
          {pages.map((row) => (
            <li key={row.page} className="riso-stats-bar-row">
              <span className="riso-stats-bar-label">{label(row.page)}</span>
              <span className="riso-stats-bar" aria-hidden="true">
                <span className="riso-stats-bar-fill blue" style={{ width: `${Math.round((row.count / top) * 100)}%` }} />
              </span>
              <span className="riso-stats-bar-value">{row.count}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Cell({ column, person }) {
  const value = person[column];
  if (DATE_COLUMNS.has(column)) return dayText(value);
  if (column === "activeDays") {
    if (!value) return <span className="riso-stats-muted">{t("admin.stats.notSharing")}</span>;
    return (
      <span className="riso-stats-dots" aria-label={`${value.filter(Boolean).length}/14`}>
        {value.map((on, i) => (
          <span key={i} className={`riso-stats-dot${on ? " on" : ""}`} />
        ))}
      </span>
    );
  }
  if (value == null) return <span className="riso-stats-muted">–</span>;
  return value;
}

export function Stats({ user, onHome }) {
  const [forbidden, setForbidden] = useState(false);
  const [includeAdmins, setIncludeAdmins] = useState(false);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(false);
  const [sort, setSort] = useState({ column: "lastActiveAt", descending: true });
  const [open, setOpen] = useState(null); // the person whose timeline is shown
  const reads = useRef(0);

  function load(admins = includeAdmins) {
    const read = ++reads.current;
    setError(false);
    api
      .adminStats(admins)
      .then((res) => read === reads.current && setStats(res))
      .catch((err) => {
        if (read !== reads.current) return;
        if (err.status === 403 || err.status === 401) setForbidden(true);
        else setError(true);
      });
  }
  useEffect(() => {
    if (user.isAdmin) load(includeAdmins);
  }, [includeAdmins]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user.isAdmin || forbidden) return <NotAllowed onHome={onHome} />;

  function sortBy(column) {
    setSort((current) => (current.column === column ? { column, descending: !current.descending } : { column, descending: true }));
  }

  const people = stats ? sortPeople(stats.people, sort.column, sort.descending) : [];

  return (
    <div className="riso-theme riso-admin riso-stats" data-theme="light">
      <Heading start={t("admin.stats.title")} accent="" />
      <p className="riso-admin-intro">{t("admin.stats.intro")}</p>
      <div className="riso-stats-bar-top">
        <label className="riso-stats-switch">
          <Switch on={includeAdmins} onToggle={() => setIncludeAdmins((on) => !on)} label={t("admin.stats.includeAdmins")} />
          <span>{t("admin.stats.includeAdmins")}</span>
        </label>
        {stats && (
          <CountPill
            count={stats.totals.sharing}
            tone="blue"
            aria-label={t("admin.stats.sharing", { count: stats.totals.sharing })}
          />
        )}
        {stats && <span className="riso-stats-muted">{t("admin.stats.sharing", { count: stats.totals.sharing })}</span>}
      </div>
      {error ? (
        <p className="riso-admin-status">
          {t("admin.stats.error")}{" "}
          <button type="button" className="riso-btn small" onClick={() => load()}>
            {t("app.tryAgain")}
          </button>
        </p>
      ) : !stats ? (
        <p className="riso-admin-status">{t("admin.stats.loading")}</p>
      ) : (
        <>
          <Insights insights={stats.insights || []} />
          <StatsGuide />
          <Tiles totals={stats.totals} />
          <div className="riso-stats-grid">
            <Funnel steps={stats.funnel} />
            <Pages pages={stats.pages} />
          </div>
          {open && <Journey person={open} onClose={() => setOpen(null)} />}
          <section className="riso-admin-card riso-stats-people" aria-labelledby="stats-people-title">
            <div className="riso-admin-card-head">
              <h2 id="stats-people-title" className="riso-admin-card-title">
                {t("admin.stats.peopleTitle")}
              </h2>
              <CountPill count={people.length} tone="blue" aria-label={String(people.length)} />
            </div>
            <div className="riso-stats-scroll">
              <table className="riso-admin-table riso-stats-table">
                <thead>
                  <tr>
                    {COLUMNS.map((column) => (
                      <th
                        key={column}
                        scope="col"
                        aria-sort={sort.column === column ? (sort.descending ? "descending" : "ascending") : undefined}
                      >
                        <button
                          type="button"
                          className="riso-stats-sort"
                          aria-label={t("admin.stats.sortBy", { column: t(`admin.stats.col.${column}`) })}
                          onClick={() => sortBy(column)}
                        >
                          {t(`admin.stats.col.${column}`)}
                          {sort.column === column && <span aria-hidden="true">{sort.descending ? " ↓" : " ↑"}</span>}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {people.map((person) => (
                    <tr key={person.id} className={open?.id === person.id ? "open" : undefined}>
                      {COLUMNS.map((column) =>
                        column === "name" ? (
                          <th key={column} scope="row" className="riso-admin-email">
                            <button
                              type="button"
                              className="riso-stats-person"
                              aria-label={t("admin.stats.showTimeline", { who: person.name || person.email })}
                              onClick={() => setOpen(person)}
                            >
                              {person.name || t("admin.stats.noName")}
                            </button>
                            {person.admin && (
                              <Pill size="tag" tone="ink">
                                {t("same.admin")}
                              </Pill>
                            )}
                          </th>
                        ) : (
                          <td key={column} data-label={t(`admin.stats.col.${column}`)}>
                            <Cell column={column} person={person} />
                          </td>
                        )
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
