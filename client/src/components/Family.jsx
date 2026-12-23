import { useCallback, useEffect, useMemo, useState } from "react";
import { FaceInside, firstLetter, useMyPhoto } from "./ProfileFace.jsx";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { formatList, formatWeekday } from "../i18n/format.js";
import { currentWeekStart, shiftWeek } from "../lib/dates.js";
import { DAYS, DIET_TAGS, PICKS_MAX, PICKS_MIN, ROLES, canEditAway, canRunVote, homeByDay, rankingOf, tally, toggleRank } from "../lib/family.js";
import { dietClashes } from "../lib/familyDiet.js";
import { saleFor } from "../lib/finder.js";
import { matchesSearch } from "../lib/recipeSearch.js";
import { isPreparedRecipe } from "../lib/mealSlots.js";
import { ConfirmDialog } from "./ConfirmDialog.jsx";
import { RecipePhoto } from "./RecipePhoto.jsx";
import { ExampleTag, Pill, SalePill } from "./RisoPills.jsx";
import { HintStrip, Popup, Segmented } from "./RisoControls.jsx";
import { FamilyKidMode } from "./FamilyKidMode.jsx";

// Family vote, step 1 (design: the "Cookbook | Family Meal Voting" canvas, page "Updated design
// (Dec 20)"; rules: lib/family.js; server: routes/family.js). One screen on the owner's account:
// pick who is voting ("Voting as"), the parents' bar (three steps, picks each, the family), flyer
// suggestions, the ballot, and on the side the voter's top picks, the week's menu and who's home.
// On a phone the side is its own tab (Ballot / The week). The vote is kept apart from the Planner
// (Matt, Dec 20 2026): approving a meal for a day only records the family's choice, and a parent
// adds it to the Planner if they want with "Add to Planner" (`onPlan`, the app's own slot picker).

const dayDate = (weekStart, day) => {
  const d = new Date(`${weekStart}T12:00:00`);
  d.setDate(d.getDate() + day);
  return d;
};
const dayShort = (weekStart, day) => formatWeekday(dayDate(weekStart, day), "short");
const dayLong = (weekStart, day) => formatWeekday(dayDate(weekStart, day), "long");

function photoOf(recipe) {
  return recipe?.photoUrl || recipe?.photos?.[0] || null;
}

// The best sale among a recipe's ingredients, and how many are on sale (the shared saleFor).
function recipeSales(recipe, deals) {
  const sales = (recipe?.ingredients || []).map((i) => saleFor(i.name, deals)).filter(Boolean);
  const best = sales.reduce((a, b) => ((b.percent ?? 0) > (a?.percent ?? -1) ? b : a), null);
  return { count: sales.length, best };
}

// A family member's dot: their letter on their colour, or, for your own row, your profile photo
// (MyPhotoContext, components/ProfileFace.jsx). Kids keep their letter (no photos of kids).
function MemberDot({ member, rank }) {
  const myPhoto = useMyPhoto();
  return (
    <span className={`fam-dot c-${member.colour}`} title={member.name}>
      <FaceInside photoUrl={member.isSelf ? myPhoto : null} letter={firstLetter(member.name)} />
      {rank ? <sup>{rank}</sup> : null}
    </span>
  );
}

export function Family({ user, recipes, deals, isPhone, onToast, onOpenRecipe, onPlan }) {
  const [weekStart, setWeekStart] = useState(currentWeekStart());
  const [data, setData] = useState(null);
  const [viewerId, setViewerId] = useState(null);
  const [phoneTab, setPhoneTab] = useState("ballot");
  const [dayPickerFor, setDayPickerFor] = useState(null);
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [kidMode, setKidMode] = useState(false);

  useEffect(() => {
    let stale = false;
    api.family(weekStart).then((d) => !stale && setData(d)).catch(() => !stale && onToast(t("family.error")));
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart]);

  const members = data?.members ?? [];
  const viewer = members.find((m) => m.id === viewerId) ?? members.find((m) => m.isSelf) ?? null;
  const isParent = canRunVote(viewer);
  const picksEach = data?.picksEach ?? 3;
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // Every save answers with the whole screen.
  const save = useCallback(
    async (call, after) => {
      try {
        const next = await call();
        if (next?.members) setData(next);
        after?.(next);
        return next;
      } catch {
        onToast(t("family.error"));
        return null;
      }
    },
    [onToast]
  );

  const rows = useMemo(() => tally(data?.nominations ?? [], data?.votes ?? [], picksEach), [data, picksEach]);
  const myRanking = viewer ? rankingOf(viewer.id, data?.votes ?? []) : [];
  const home = useMemo(() => homeByDay(members, data?.away ?? []), [members, data]);

  const onBallot = new Set((data?.nominations ?? []).map((n) => n.recipe.id));
  const suggestions = useMemo(() => {
    if (!deals?.length) return [];
    return (recipes || [])
      .filter((r) => !r.isPlaceholder && r.inCookbook !== false && !isPreparedRecipe(r) && !onBallot.has(r.id))
      .map((r) => ({ recipe: r, ...recipeSales(r, deals) }))
      .filter((s) => s.count > 0)
      .sort((a, b) => b.count - a.count || (b.best?.percent ?? 0) - (a.best?.percent ?? 0))
      .slice(0, 4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipes, deals, data]);

  const rank = (nominationId) =>
    viewer &&
    save(() => api.familyVotes(weekStart, viewer.id, toggleRank(myRanking, nominationId, picksEach)));

  const approve = (row, day) =>
    save(
      () => api.familyApprove(row.id, day),
      () => {
        setDayPickerFor(null);
        onToast(t("family.approvedToast", { title: row.recipe.title, day: dayLong(weekStart, day) }));
      }
    );
  const unapprove = (row) => save(() => api.familyUnapprove(row.id));
  const veto = (row) => save(() => api.familyNomination(row.id, { vetoed: !row.vetoed }));
  const removeRow = (row) => save(() => api.familyRemoveNomination(row.id));
  const nominate = (recipe, parentsPick) =>
    save(() => api.familyNominate(weekStart, recipe.id, { parentsPick, addedById: parentsPick ? null : viewer?.id }), () => onToast(t("family.added", { title: recipe.title })));

  const toggleAway = (member, day) => {
    const mine = (data?.away ?? []).filter((a) => a.memberId === member.id).map((a) => a.dayOfWeek);
    const days = mine.includes(day) ? mine.filter((d) => d !== day) : [...mine, day];
    save(() => api.familyAway(weekStart, member.id, days));
  };

  if (!data) {
    return (
      <main className="riso-theme fam-page">
        <p className="fam-loading">…</p>
      </main>
    );
  }

  const header = (
    <header className="fam-head">
      <div>
        <p className="fam-kicker">{t("family.kicker")}</p>
        <h2 className="fam-title">
          {t("family.title")} <span className="accent">{t("family.titleAccent")}</span>
        </h2>
      </div>
      <Segmented
        ariaLabel={t("family.thisWeek")}
        value={weekStart === currentWeekStart() ? "this" : "next"}
        onChange={(id) => setWeekStart(id === "this" ? currentWeekStart() : shiftWeek(currentWeekStart(), 1))}
        options={[
          { id: "this", label: t("family.thisWeek") },
          { id: "next", label: t("family.nextWeek") },
        ]}
      />
    </header>
  );

  const voterBar = (
    <section className="fam-voters" aria-label={t("family.viewingAs")}>
      <span className="fam-label">{t("family.viewingAs")}</span>
      <div className="fam-voter-chips">
        {members.map((m) => (
          <button key={m.id} type="button" className={`fam-voter${viewer?.id === m.id ? " on" : ""}`} aria-pressed={viewer?.id === m.id} onClick={() => setViewerId(m.id)}>
            <MemberDot member={m} />
            <span className="fam-voter-name">{m.name}</span>
            <span className="fam-role">
              {t(`family.roles.${m.role}`)}
              {m.role === "kid" ? ` · ${t("family.noLogin")}` : ""}
            </span>
          </button>
        ))}
      </div>
    </section>
  );

  const parentsBar = isParent && (
    <section className="fam-parents">
      <ol className="fam-steps">
        {["pick", "vote", "days"].map((s, i) => (
          <li key={s}>
            <span className="fam-step-n">{i + 1}</span>
            {t(`family.steps.${s}`)}
          </li>
        ))}
      </ol>
      <div className="fam-parents-tools">
        <span className="fam-label">{t("family.picksEach")}</span>
        <Segmented
          ariaLabel={t("family.picksEach")}
          value={picksEach}
          onChange={(n) => save(() => api.familyWeek(weekStart, n))}
          options={Array.from({ length: PICKS_MAX - PICKS_MIN + 1 }, (_, i) => ({ id: PICKS_MIN + i, label: String(PICKS_MIN + i) }))}
        />
        <button type="button" className="fam-btn" onClick={() => setKidMode(true)}>
          {t("family.kid.open")}
        </button>
        <button type="button" className="fam-btn" onClick={() => setManaging(true)}>
          {t("family.manage")} · {members.length}
        </button>
      </div>
    </section>
  );

  const flyers = isParent && suggestions.length > 0 && (
    <section className="fam-flyers">
      <h3>{t("family.flyerTitle")}</h3>
      <p className="fam-hint">{t("family.flyerHint")}</p>
      <div className="fam-flyer-row">
        {suggestions.map(({ recipe, count, best }) => (
          <div key={recipe.id} className="fam-flyer-card">
            <button type="button" className="fam-flyer-photo" onClick={() => onOpenRecipe(recipe)}>
              <RecipePhoto src={photoOf(recipe)} alt="" />
            </button>
            <div className="fam-flyer-body">
              <strong>{recipe.title}</strong>
              <SalePill percent={best?.percent} store={best?.store} />
              <span className="fam-hint">{t("family.flyerOnSale", { count })}</span>
              <button type="button" className="fam-btn main" onClick={() => nominate(recipe, true)}>
                {t("family.parentsPickAdd")}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );

  const ideas = (data?.nominations ?? []).filter((n) => n.status === "suggested");
  const kidIdeas = isParent && ideas.length > 0 && (
    <section className="fam-ideas">
      <h3>{t("family.ideasTitle")}</h3>
      <p className="fam-hint">{t("family.ideasWaiting", { count: ideas.length })}</p>
      <ul>
        {ideas.map((n) => (
          <li key={n.id} className="fam-idea">
            <button type="button" className="fam-flyer-photo" onClick={() => onOpenRecipe(n.recipe)}>
              <RecipePhoto src={photoOf(n.recipe)} alt="" />
            </button>
            <div className="fam-flyer-body">
              <strong>{n.recipe.title}</strong>
              <span className="fam-label">{t("family.ideaFrom", { name: byId.get(n.addedById)?.name ?? "?" })}</span>
              <span className="fam-idea-actions">
                <button type="button" className="fam-btn main" onClick={() => save(() => api.familyNomination(n.id, { status: "ballot" }))}>
                  {t("family.ideaAdd")}
                </button>
                <button type="button" className="fam-btn" onClick={() => save(() => api.familyNomination(n.id, { status: "declined" }))}>
                  {t("family.ideaDecline")}
                </button>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );

  const ballot = (
    <section className="fam-ballot">
      <div className="fam-section-head">
        <h3>{t("family.ballot")}</h3>
        <button type="button" className="fam-btn" onClick={() => setAdding(true)}>
          {t("family.addMeal")}
        </button>
      </div>
      {rows.length === 0 && <p className="fam-empty">{t("family.ballotEmpty")}</p>}
      <ul className="fam-cards">
        {rows.map((row) => {
          const myRank = myRanking.indexOf(row.id) + 1;
          const clashes = dietClashes(row.recipe, members);
          const sale = recipeSales(row.recipe, deals).best;
          const adder = row.addedById ? byId.get(row.addedById) : null;
          return (
            <li key={row.id} className={`fam-card${row.vetoed ? " vetoed" : ""}${row.approvedDay != null ? " approved" : ""}`}>
              <button type="button" className="fam-card-photo" onClick={() => onOpenRecipe(row.recipe)}>
                <RecipePhoto src={photoOf(row.recipe)} alt="" />
                {row.recipe.isExample && <ExampleTag sticker className="fam-example" />}
              </button>
              <div className="fam-card-body">
                <div className="fam-card-tags">
                  {row.parentsPick ? <span className="fam-tag blue">{t("family.parentsPick")}</span> : adder ? <span className="fam-tag">{t("family.addedBy", { name: adder.name })}</span> : null}
                  {sale && <SalePill percent={sale.percent} store={sale.store} />}
                  {row.vetoed && <span className="fam-tag red">{t("family.vetoed")}</span>}
                  {row.approvedDay != null && <span className="fam-tag blue">{t("family.approvedFor", { day: dayLong(weekStart, row.approvedDay) })}</span>}
                </div>
                <button type="button" className="fam-card-title" onClick={() => onOpenRecipe(row.recipe)}>
                  {row.recipe.title}
                </button>
                {clashes.length > 0 && (
                  <p className="fam-warn">
                    {clashes.map((c) => t("family.dietWarn", { name: c.member.name, diet: t(`family.dietTags.${c.tag}`) })).join(" · ")}
                  </p>
                )}
                <div className="fam-card-foot">
                  <span className="fam-voters-row">
                    {row.voters.map((v) => byId.get(v.memberId) && <MemberDot key={v.memberId} member={byId.get(v.memberId)} rank={v.rank} />)}
                  </span>
                  <span className="fam-points">{t("family.points", { count: row.points })}</span>
                </div>
                <div className="fam-card-actions">
                  {!row.vetoed && (
                    <button
                      type="button"
                      className={`fam-rank${myRank ? " on" : ""}`}
                      aria-pressed={!!myRank}
                      disabled={!myRank && myRanking.length >= picksEach}
                      title={!myRank && myRanking.length >= picksEach ? t("family.rankFull", { count: picksEach }) : undefined}
                      onClick={() => rank(row.id)}
                    >
                      {myRank ? t(`family.rankNth.${myRank}`) : t("family.rankIt")}
                    </button>
                  )}
                  {isParent && !row.vetoed && (
                    <button type="button" className="fam-btn main" aria-expanded={dayPickerFor === row.id} onClick={() => setDayPickerFor(dayPickerFor === row.id ? null : row.id)}>
                      {row.approvedDay != null ? t("family.changeDay") : t("family.approve")}
                    </button>
                  )}
                  {isParent && row.approvedDay != null && (
                    <button type="button" className="fam-btn" onClick={() => onPlan(row.recipe)}>
                      {t("family.addToPlanner")}
                    </button>
                  )}
                  {isParent && row.approvedDay != null && (
                    <button type="button" className="fam-link" onClick={() => unapprove(row)}>
                      {t("family.unapprove", { day: dayShort(weekStart, row.approvedDay) })}
                    </button>
                  )}
                  {isParent && (
                    <button type="button" className="fam-btn red" onClick={() => veto(row)}>
                      {row.vetoed ? t("family.unveto") : t("family.veto")}
                    </button>
                  )}
                  {(isParent || row.addedById === viewer?.id) && (
                    <button type="button" className="fam-link" onClick={() => removeRow(row)}>
                      {t("family.remove")}
                    </button>
                  )}
                </div>
                {dayPickerFor === row.id && (
                  <div className="fam-days" role="group" aria-label={t("family.approve")}>
                    {DAYS.map((d) => {
                      const dayClash = dietClashes(row.recipe, members.filter((m) => home.get(d).includes(m.id)), d);
                      return (
                        <button key={d} type="button" className={`fam-day${row.approvedDay === d ? " on" : ""}${dayClash.length ? " clash" : ""}`} onClick={() => approve(row, d)}>
                          <strong>{dayShort(weekStart, d)}</strong>
                          <span>{t("family.home", { count: home.get(d).length })}</span>
                          {dayClash.length > 0 && <span className="fam-day-clash">{formatList([...new Set(dayClash.map((c) => c.member.name))])}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );

  const myTop = (
    <section className="fam-top">
      <h3>{t("family.topTitle", { count: picksEach })}</h3>
      {myRanking.length === 0 ? (
        <p>{t("family.topEmpty")}</p>
      ) : (
        <ol>
          {myRanking.map((id, i) => {
            const n = rows.find((r) => r.id === id);
            return n ? (
              <li key={id}>
                <span className="fam-top-n">{t(`family.rankNth.${i + 1}`)}</span>
                {n.recipe.title}
              </li>
            ) : null;
          })}
        </ol>
      )}
    </section>
  );

  const menu = (
    <section className="fam-menu">
      <h3>{t("family.menuTitle")}</h3>
      <p className="fam-hint">{t("family.menuHint")}</p>
      <ul>
        {DAYS.map((d) => {
          const meals = rows.filter((r) => r.approvedDay === d);
          return (
            <li key={d}>
              <span className="fam-menu-day">{dayShort(weekStart, d)}</span>
              <span className="fam-menu-meal">{meals.length ? meals.map((m) => m.recipe.title).join(", ") : "—"}</span>
              {meals.length > 0 && <Pill size="tag">{t("family.forN", { count: home.get(d).length || 1 })}</Pill>}
            </li>
          );
        })}
      </ul>
    </section>
  );

  const homeGrid = (
    <section className="fam-home">
      <h3>{t("family.homeTitle")}</h3>
      <p className="fam-hint">{t("family.homeHint")}</p>
      <table>
        <thead>
          <tr>
            <th />
            {DAYS.map((d) => (
              <th key={d}>{dayShort(weekStart, d)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id}>
              <th>
                <MemberDot member={m} /> {m.name}
              </th>
              {DAYS.map((d) => {
                const isHome = home.get(d).includes(m.id);
                const label = t(isHome ? "family.homeYes" : "family.homeNo", { name: m.name, day: dayLong(weekStart, d) });
                return (
                  <td key={d}>
                    <button type="button" className={`fam-home-cell${isHome ? " on" : ""}`} aria-label={label} aria-pressed={isHome} disabled={!canEditAway(viewer, m)} onClick={() => toggleAway(m, d)}>
                      {isHome ? "✓" : ""}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="fam-home-total">
            <th />
            {DAYS.map((d) => (
              <td key={d}>{home.get(d).length}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </section>
  );

  const side = (
    <aside className="fam-side">
      {myTop}
      {menu}
      {homeGrid}
    </aside>
  );

  return (
    <main className="riso-theme fam-page">
      {header}
      <HintStrip userId={user.id} screenKey="family-v1">
        {t("family.stepsHint")}
      </HintStrip>
      {voterBar}
      {parentsBar}
      {isPhone && (
        <Segmented
          className="fam-phone-tabs"
          ariaLabel={t("family.tabBallot")}
          value={phoneTab}
          onChange={setPhoneTab}
          options={[
            { id: "ballot", label: t("family.tabBallot") },
            { id: "week", label: t("family.tabWeek") },
          ]}
        />
      )}
      <div className="fam-layout">
        {(!isPhone || phoneTab === "ballot") && (
          <div className="fam-main">
            {kidIdeas}
            {flyers}
            {ballot}
          </div>
        )}
        {(!isPhone || phoneTab === "week") && side}
      </div>
      {adding && <AddMeal recipes={recipes} onBallot={onBallot} isParent={isParent} isPhone={isPhone} onClose={() => setAdding(false)} onPick={(r, asParent) => nominate(r, asParent)} />}
      {kidMode && <FamilyKidMode data={data} weekStart={weekStart} recipes={recipes} onData={setData} onExit={() => setKidMode(false)} onToast={onToast} />}
      {managing && <ManageFamily members={members} isPhone={isPhone} onClose={() => setManaging(false)} save={save} weekStart={weekStart} />}
    </main>
  );
}

function AddMeal({ recipes, onBallot, isParent, isPhone, onClose, onPick }) {
  const [query, setQuery] = useState("");
  const [asParent, setAsParent] = useState(isParent);
  const shown = (recipes || []).filter((r) => !r.isPlaceholder && !onBallot.has(r.id) && matchesSearch(r, query)).slice(0, 40);
  return (
    <Popup label={t("family.addTitle")} onClose={onClose} isPhone={isPhone}>
      <div className="fam-pop">
        <h3>{t("family.addTitle")}</h3>
        <input className="fam-input" type="search" autoFocus placeholder={t("family.addSearch")} aria-label={t("family.addSearch")} value={query} onChange={(e) => setQuery(e.target.value)} />
        {isParent && (
          <label className="fam-check">
            <input type="checkbox" checked={asParent} onChange={(e) => setAsParent(e.target.checked)} /> {t("family.addAsParent")}
          </label>
        )}
        <ul className="fam-pick-list">
          {shown.length === 0 && <li className="fam-empty">{t("family.addNone")}</li>}
          {shown.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={async () => {
                  await onPick(r, asParent);
                  onClose();
                }}
              >
                <RecipePhoto src={photoOf(r)} alt="" />
                <span>{r.title}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Popup>
  );
}

function ManageFamily({ members, isPhone, onClose, save, weekStart }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("kid");
  const [removing, setRemoving] = useState(null);

  const setDiet = (m, tag, days) => {
    const others = (m.diets || []).filter((d) => d.tag !== tag);
    const diets = days === null ? others : [...others, { tag, days }];
    save(() => api.familyUpdateMember(m.id, { diets }).then(() => api.family(weekStart)));
  };

  return (
    <Popup label={t("family.manageTitle")} onClose={onClose} isPhone={isPhone}>
      <div className="fam-pop">
        <h3>{t("family.manageTitle")}</h3>
        <p className="fam-hint">{t("family.manageHint")}</p>
        <ul className="fam-people">
          {members.map((m) => (
            <li key={m.id} className="fam-person">
              <div className="fam-person-top">
                <MemberDot member={m} />
                <strong>{m.name}</strong>
                {m.isSelf ? (
                  <span className="fam-role">{t("family.roles.parent")} · {t("family.you")}</span>
                ) : (
                  <select
                    className="fam-select"
                    aria-label={t("family.role")}
                    value={m.role}
                    onChange={(e) => save(() => api.familyUpdateMember(m.id, { role: e.target.value }).then(() => api.family(weekStart)))}
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {t(`family.roles.${r}`)}
                      </option>
                    ))}
                  </select>
                )}
                {!m.isSelf && (
                  <button type="button" className="fam-link" onClick={() => setRemoving(m)}>
                    {t("family.removePerson", { name: m.name })}
                  </button>
                )}
              </div>
              <div className="fam-diets">
                <span className="fam-label">{t("family.diets")}</span>
                {DIET_TAGS.map((tag) => {
                  const row = (m.diets || []).find((d) => d.tag === tag);
                  return (
                    <span key={tag} className="fam-diet">
                      <Pill size="chip" className={row ? "fam-diet-on" : undefined} aria-pressed={!!row} onClick={() => setDiet(m, tag, row ? null : [])}>
                        {t(`family.dietTags.${tag}`)}
                      </Pill>
                      {row && (
                        <span className="fam-diet-days" role="group" aria-label={t("family.onlyOn")}>
                          {DAYS.map((d) => {
                            const on = row.days.length === 0 || row.days.includes(d);
                            return (
                              <button
                                key={d}
                                type="button"
                                className={on ? "on" : ""}
                                aria-pressed={on}
                                onClick={() => {
                                  const current = row.days.length === 0 ? [...DAYS] : row.days;
                                  const next = on ? current.filter((x) => x !== d) : [...current, d];
                                  setDiet(m, tag, next.length === 0 ? null : next.length === 7 ? [] : next.sort());
                                }}
                              >
                                {formatWeekday(dayDate("2026-01-05", d), "narrow")}
                              </button>
                            );
                          })}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
        <form
          className="fam-add-person"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            const person = { name, role };
            setName("");
            setRole("kid");
            save(() => api.familyAddMember(person).then(() => api.family(weekStart)));
          }}
        >
          <span className="fam-label">{t("family.addPerson")}</span>
          <input className="fam-input" aria-label={t("family.name")} placeholder={t("family.name")} value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          <select className="fam-select" aria-label={t("family.role")} value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`family.roles.${r}`)}
              </option>
            ))}
          </select>
          <button type="submit" className="fam-btn main" disabled={!name.trim()}>
            {t("family.save")}
          </button>
        </form>
      </div>
      {removing && (
        <ConfirmDialog
          message={t("family.removeAsk", { name: removing.name })}
          lines={[t("family.removeLines")]}
          stayLabel={t("family.keep")}
          leaveLabel={t("family.remove")}
          onStay={() => setRemoving(null)}
          onLeave={() => {
            const m = removing;
            setRemoving(null);
            save(() => api.familyRemoveMember(m.id).then(() => api.family(weekStart)));
          }}
        />
      )}
    </Popup>
  );
}
