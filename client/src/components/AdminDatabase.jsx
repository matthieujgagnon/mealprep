import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { t, useLang } from "../i18n/index.js";
import { formatDate, formatNumber } from "../i18n/format.js";
import { gapLines, ingredientGaps } from "../lib/ingredientGaps.js";
import { getIngredientOverrides, ingredientRows, useIngredientOverridesVersion } from "../lib/ingredientDisplay.js";
import { cardRows, changedCards, rowName, searchCards } from "../lib/ingredientNameForm.js";
import { cleanOverride, rowFromOverride } from "../lib/ingredientTable.js";
import { useRecipeStore } from "../lib/recipeStore.js";
import { CopyButton, Heading, NotAllowed } from "./Admin.jsx";
import { IngredientNameForm } from "./IngredientNameForm.jsx";
import { CountPill, Pill } from "./RisoPills.jsx";
import { StatsIcon } from "./StatsIcons.jsx";
import { ToSortCard } from "./ToSort.jsx";

// The Database page (address /admin/database), for admins only: the lists every account
// shares. Three boxes at the top, each with what waits in it, open one tool at a time:
// Ingredient names (give the names from the recipes that have no translation theirs, and correct
// any row of the names table), Flyers to sort (components/ToSort.jsx) and Flipp requests.
// The three stay on the page while hidden, so the boxes know their counts and a search or a
// half-read list is still there when you come back to it.

// The ingredient names. The names from the recipes that the names table (ingredientDisplay.txt
// and Matt's own changes) has no line for yet, each one a tap away from a form to give it its
// English and French names; a search over every row to correct one (built-in or already changed);
// and Matt's changes with "Back to built-in". What is saved applies to everyone (lib/nameSaves.js
// keeps it, the server stores it, lib/ingredientDisplay.js reads it). The prep notes with no
// translation are only listed, with a Copy button: they are still added in the table file.
// The names wait ten at a time, most used first; his changes and the prep notes are folded.
const NAMES_SHOWN = 10; // and ten more at each press of "Show 10 more"
const STATUS_TONE = { "built-in": "dash", changed: "blue", added: "green", hidden: "ink" };
const STATUS_KEY = { "built-in": "builtIn", changed: "changed", added: "added", hidden: "hidden" };

function NameList({ entries, label }) {
  return (
    <ul className="riso-admin-namelist" aria-label={label}>
      {entries.map((entry) => (
        <li key={entry.name}>
          <span className="riso-admin-name">{entry.name}</span>
          <span className="riso-admin-name-uses">{t("admin.names.usedIn", { count: entry.recipes })}</span>
        </li>
      ))}
    </ul>
  );
}

// One row of the table in the search results and in Matt's changes: "garlic clove → gousse d'ail",
// where it stands, and (for a change of his) who changed it, when, and a way back.
function NameCard({ card, me, onOpen, onBack }) {
  const { override } = card;
  const when = override?.updatedAt ? formatDate(override.updatedAt, { month: "short", day: "numeric" }) : null;
  const who = override?.updatedBy ? (override.updatedBy === me ? t("admin.names.you") : override.updatedBy) : null;
  const name = `${rowName(card.row, "en")} → ${rowName(card.row, "fr")}`;
  return (
    <li className="riso-admin-namecard" data-status={card.status}>
      <button type="button" className="riso-admin-namecard-main" onClick={() => onOpen(card)}>
        <span className="riso-admin-name">{name}</span>
        <span className="riso-admin-name-end">
          <Pill size="tag" tone={STATUS_TONE[card.status]}>
            {t(`admin.names.status.${STATUS_KEY[card.status]}`)}
          </Pill>
          <span className="riso-admin-name-go" aria-hidden="true">›</span>
        </span>
      </button>
      {override && (
        <div className="riso-admin-namecard-meta">
          {when && (
            <span className="riso-admin-name-uses">
              {who ? t("admin.names.changedBy", { who, date: when }) : t("admin.names.changedOn", { date: when })}
            </span>
          )}
          <button type="button" className="riso-btn small" onClick={() => onBack(card)}>
            {t(card.status === "added" ? "admin.names.form.remove" : "admin.names.form.backToBuiltIn")}
          </button>
        </div>
      )}
    </li>
  );
}

function IngredientNames({ me, gaps, names, onToast }) {
  const lang = useLang();
  const overrides = getIngredientOverrides();
  const cards = useMemo(() => cardRows(ingredientRows, overrides), [overrides]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(null); // { gap } or { card } while the form is open
  const found = useMemo(() => searchCards(cards, query), [cards, query]);
  const mine = useMemo(() => changedCards(cards), [cards]);
  const [shown, setShown] = useState(NAMES_SHOWN);
  const more = Math.min(NAMES_SHOWN, gaps.names.length - shown);
  const translated = gaps.total - gaps.names.length;
  const searching = query.trim() !== "";

  // The name a toast calls the row by: its first spelling in the language shown.
  const called = (data, fallback) => (data?.hidden ? rowName(fallback.row, lang) : rowName(rowFromOverride(data), lang));

  function save({ data, ref }) {
    const card = open.card;
    const { ref: savedRef, before } = names.save(data, ref);
    setOpen(null);
    onToast(t(data.hidden ? "admin.names.hiddenToast" : "admin.names.saved", { name: called(data, card) }), () => names.restore(savedRef, before));
  }

  function hide(card) {
    const { data } = cleanOverride({ replaces: card.built.key, hidden: true });
    save({ data, ref: card.ref });
  }

  function back(card) {
    const before = names.remove(card.ref);
    setOpen(null);
    if (!before) return;
    onToast(t(card.status === "added" ? "admin.names.removedToast" : "admin.names.backToast", { name: rowName(card.status === "hidden" ? card.built : card.row, lang) }), () =>
      names.restore(card.ref, before)
    );
  }

  return (
    <section className="riso-admin-card riso-admin-names" aria-labelledby="admin-names-title">
      <div className="riso-admin-card-head">
        <h2 id="admin-names-title" className="riso-admin-card-title">
          {t("admin.names.title")}
        </h2>
      </div>
      <div className="riso-admin-names-why">
        <p>{t("admin.names.why")}</p>
        <div className="riso-admin-names-example">
          <Pill tone="pink">{t("same.nameBefore")}</Pill>
          <span>{t("admin.names.becomes")}</span>
          <Pill tone="green">{t("same.nameAfter")}</Pill>
        </div>
      </div>
      {gaps.total > 0 && (
        <div className="riso-admin-names-progress">
          <span className="done">{t("admin.names.done", { done: formatNumber(translated), total: formatNumber(gaps.total) })}</span>
          {gaps.names.length > 0 && <span>{t("admin.names.left", { count: gaps.names.length })}</span>}
          <span className="riso-stats-bar" aria-hidden="true">
            <span className="riso-stats-bar-fill green" style={{ width: `${Math.round((translated / gaps.total) * 100)}%` }} />
          </span>
        </div>
      )}
      <p className="riso-admin-hint">{t("admin.names.everyone")}</p>

      <label className="riso-admin-namesearch-field">
        {t("admin.names.searchLabel")}
        <input
          type="search"
          className="riso-admin-namesearch"
          value={query}
          placeholder={t("admin.names.searchPlaceholder")}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>

      {searching ? (
        found.length > 0 ? (
          <ul className="riso-admin-namelist" aria-label={t("admin.names.resultsLabel")}>
            {found.map((card) => (
              <NameCard key={card.ref} card={card} me={me} onOpen={(c) => setOpen({ card: c })} onBack={back} />
            ))}
          </ul>
        ) : (
          <p className="riso-admin-status">{t("admin.names.noMatch", { query: query.trim() })}</p>
        )
      ) : (
        <>
          {gaps.total === 0 ? (
            <p className="riso-admin-status">{t("admin.names.noRecipes")}</p>
          ) : gaps.names.length === 0 ? (
            <p className="riso-admin-status">{t("admin.names.none")}</p>
          ) : (
            <>
              <ul className="riso-admin-namelist" aria-label={t("admin.names.listLabel")}>
                {gaps.names.slice(0, shown).map((entry) => (
                  <li key={entry.name} className="riso-admin-gap">
                    <span className="riso-admin-gap-words">
                      <span className="riso-admin-name">{entry.name}</span>
                      <span className="riso-admin-name-uses">{t("admin.names.usedIn", { count: entry.recipes })}</span>
                    </span>
                    <button type="button" className="riso-btn small" aria-label={t("admin.names.nameIt", { name: entry.name })} onClick={() => setOpen({ gap: entry })}>
                      {t("admin.names.translate")}
                    </button>
                  </li>
                ))}
              </ul>
              {more > 0 && (
                <div>
                  <button type="button" className="riso-btn small" onClick={() => setShown((n) => n + NAMES_SHOWN)}>
                    {t("admin.names.showMore", { count: more })}
                  </button>
                </div>
              )}
            </>
          )}

          <div className="riso-admin-folds">
            <details className="riso-admin-fold">
              <summary>
                {t("admin.names.changesTitle")} <CountPill count={mine.length} />
              </summary>
              {mine.length > 0 ? (
                <ul className="riso-admin-namelist" aria-label={t("admin.names.changesLabel")}>
                  {mine.map((card) => (
                    <NameCard key={card.ref} card={card} me={me} onOpen={(c) => setOpen({ card: c })} onBack={back} />
                  ))}
                </ul>
              ) : (
                <p className="riso-admin-status">{t("admin.names.changesNone")}</p>
              )}
            </details>
            {gaps.notes.length > 0 && (
              <details className="riso-admin-fold">
                <summary>
                  {t("admin.names.notesTitle")} <CountPill count={gaps.notes.length} />
                </summary>
                <p className="riso-admin-card-text">{t("admin.names.notesText")}</p>
                <div>
                  <CopyButton text={gapLines({ names: [], notes: gaps.notes })} label={t("admin.names.copyAria")} />
                </div>
                <NameList entries={gaps.notes} label={t("admin.names.notesLabel")} />
              </details>
            )}
          </div>
        </>
      )}

      {open && (
        <IngredientNameForm
          gap={open.gap}
          card={open.card}
          overrides={overrides}
          onSave={save}
          onBack={() => back(open.card)}
          onHide={() => hide(open.card)}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

// How many requests the app sends Flipp, week by week (Thursday to
// Thursday), the latest imports and store-picker lists, and whether Flipp
// is paused because it refused us (server/src/lib/flippLog.js, flippPause.js).
const FLIPP_TONE = { paused: "pink", needsLook: "pink", watch: "yellow", running: "green" };

function FlippTracker({ onForbidden, onStatus }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [resuming, setResuming] = useState(false);

  function load() {
    setError(false);
    api
      .adminFlipp()
      .then(setData)
      .catch((err) => {
        if (err.status === 403) onForbidden();
        else setError(true);
      });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function resume() {
    setResuming(true);
    try {
      setData(await api.adminFlippResume());
    } catch (err) {
      if (err.status === 403) onForbidden();
      else setError(true);
    } finally {
      setResuming(false);
    }
  }

  const weeks = data?.weeks || [];
  // The warning signs (server/src/lib/flippAlerts.js); "refused" is the pause box below.
  const warnings = (data?.warnings || []).filter((w) => w.code !== "refused");
  const state = data && (data.pause ? "paused" : warnings.some((w) => w.level === "alert") ? "needsLook" : warnings.length ? "watch" : "running");
  useEffect(() => onStatus(state), [state, onStatus]);
  const thisWeek = weeks.at(-1);
  const lastWeek = weeks.at(-2);
  const top = Math.max(1, ...weeks.map((w) => w.calls));
  const number = (n) => formatNumber(n);
  const result = (r) => {
    if (r.status) return t("admin.flipp.refused", { status: r.status });
    if (!r.ok) return t("admin.flipp.someFailed");
    if (r.kind === "stores") return t("admin.flipp.storeList");
    if (!r.itemPages) return t("admin.flipp.alreadySaved");
    return t("admin.flipp.pages", { pages: number(r.itemPages), reused: number(r.reused) });
  };

  return (
    <section className="riso-admin-card riso-admin-flipp" aria-labelledby="admin-flipp-title">
      <div className="riso-admin-card-head">
        <h2 id="admin-flipp-title" className="riso-admin-card-title">
          {t("admin.flipp.title")}
        </h2>
        {state && (
          <Pill size="tag" tone={FLIPP_TONE[state]}>
            {t(`admin.flipp.${state}`)}
          </Pill>
        )}
      </div>
      <p className="riso-admin-card-text">{t("admin.flipp.intro")}</p>
      {error ? (
        <p className="riso-admin-status">
          {t("admin.flipp.error")}{" "}
          <button type="button" className="riso-btn small" onClick={load}>
            {t("app.tryAgain")}
          </button>
        </p>
      ) : !data ? (
        <p className="riso-admin-status">{t("admin.flipp.loading")}</p>
      ) : (
        <>
          {data.pause && (
            <div className="riso-admin-flipp-pause" role="status">
              <p>
                {t("admin.flipp.pausedText", {
                  status: data.pause.status ?? "?",
                  until: formatDate(data.pause.until, { weekday: "long", month: "long", day: "numeric" }),
                })}
              </p>
              <button type="button" className="riso-btn small" onClick={resume} disabled={resuming}>
                {t("admin.flipp.resume")}
              </button>
            </div>
          )}
          {warnings.map((w) => (
            <p key={w.code} className={`riso-admin-flipp-warn ${w.level}`} role="status">
              {t(`admin.flipp.warn.${w.code}`, Object.fromEntries(Object.entries(w.vars).map(([k, v]) => [k, typeof v === "number" ? number(v) : v])))}
            </p>
          ))}
          <p className="riso-admin-hint">{t(data.emails ? "admin.flipp.emailOn" : "admin.flipp.emailOff")}</p>
          <div className="riso-admin-flipp-totals">
            <div>
              <span className="riso-admin-flipp-big">{number(thisWeek?.calls || 0)}</span>
              <span className="riso-admin-flipp-label">{t("admin.flipp.thisWeek")}</span>
            </div>
            <div>
              <span className="riso-admin-flipp-big soft">{number(lastWeek?.calls || 0)}</span>
              <span className="riso-admin-flipp-label">{t("admin.flipp.lastWeek")}</span>
            </div>
          </div>
          <h3 className="riso-admin-subtitle">{t("admin.flipp.weeksTitle")}</h3>
          <ol className="riso-stats-bars">
            {weeks.map((w) => (
              <li key={w.start} className="riso-stats-bar-row">
                <span className="riso-stats-bar-label">{formatDate(w.start, { month: "short", day: "numeric" })}</span>
                <span className="riso-stats-bar" aria-hidden="true">
                  <span className={`riso-stats-bar-fill${w.refused ? "" : " blue"}`} style={{ width: `${Math.round((w.calls / top) * 100)}%` }} />
                </span>
                <span className="riso-stats-bar-value">{number(w.calls)}</span>
              </li>
            ))}
          </ol>
          <h3 className="riso-admin-subtitle">{t("admin.flipp.recentTitle")}</h3>
          {data.recent.length === 0 ? (
            <p className="riso-admin-card-text">{t("admin.flipp.none")}</p>
          ) : (
            <ol className="riso-admin-flipp-list">
              {data.recent.map((r) => (
                <li key={`${r.at}-${r.kind}-${r.postalCode}`} className={r.status ? "refused" : undefined}>
                  <span className="riso-admin-flipp-when">
                    {formatDate(r.at, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                  </span>
                  <span className="riso-admin-flipp-area">{r.postalCode}</span>
                  <span className="riso-admin-flipp-result">{result(r)}</span>
                  <span className="riso-admin-flipp-calls">{t("admin.flipp.calls", { count: r.calls, n: number(r.calls) })}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}

const SECTIONS = [
  { id: "names", icon: "lines" },
  { id: "toSort", icon: "tag" },
  { id: "flipp", icon: "download" },
];

export function AdminDatabase({ user, onHome, names, onToast }) {
  // Turns to "Not allowed" if the server refuses, whatever this page was told.
  const [forbidden, setForbidden] = useState(false);
  const forbid = useCallback(() => setForbidden(true), []);
  if (!user.isAdmin || forbidden) return <NotAllowed onHome={onHome} />;
  return <Database user={user} names={names} onToast={onToast} onForbidden={forbid} />;
}

function Database({ user, names, onToast, onForbidden }) {
  const [section, setSection] = useState("names");
  const [toSort, setToSort] = useState(null); // how many flyer lines wait, null until known
  const [flipp, setFlipp] = useState(null); // "running" | "watch" | "needsLook" | "paused"
  const { recipes } = useRecipeStore();
  const changes = useIngredientOverridesVersion();
  const gaps = useMemo(() => ingredientGaps(recipes), [recipes, changes]); // eslint-disable-line react-hooks/exhaustive-deps

  const waiting = (count) => ({ tone: count > 0 ? "pink" : "green", text: count > 0 ? t("admin.database.toDo", { count }) : t("admin.database.allDone") });
  const status = {
    names: gaps.total > 0 ? waiting(gaps.names.length) : null,
    toSort: toSort === null ? null : waiting(toSort),
    flipp: flipp && { tone: FLIPP_TONE[flipp], text: t(`admin.flipp.${flipp}`) },
  };

  return (
    <div className="riso-theme riso-admin riso-admin-db" data-theme="light">
      <Heading start={t("admin.database.titleStart")} accent={t("admin.database.titleAccent")} />
      <p className="riso-admin-intro">{t("admin.database.intro")}</p>
      <div className="riso-admin-db-boxes" role="group" aria-label={t("admin.database.boxesLabel")}>
        {SECTIONS.map(({ id, icon }) => (
          <button key={id} type="button" className="riso-admin-db-box" aria-pressed={section === id} onClick={() => setSection(id)}>
            <StatsIcon name={icon} />
            <span className="riso-admin-db-box-title">{t(`admin.${id}.title`)}</span>
            {status[id] && (
              <Pill size="tag" tone={status[id].tone}>
                {status[id].text}
              </Pill>
            )}
            <span className="riso-admin-db-box-text">{t(`admin.database.${id}`)}</span>
          </button>
        ))}
      </div>
      <div hidden={section !== "names"}>
        <IngredientNames me={user.email} gaps={gaps} names={names} onToast={onToast} />
      </div>
      <div hidden={section !== "toSort"}>
        <ToSortCard onForbidden={onForbidden} onCount={setToSort} />
      </div>
      <div hidden={section !== "flipp"}>
        <FlippTracker onForbidden={onForbidden} onStatus={setFlipp} />
      </div>
    </div>
  );
}
