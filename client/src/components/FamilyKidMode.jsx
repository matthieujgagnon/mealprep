import { useEffect, useRef, useState } from "react";
import { FaceInside, firstLetter, useMyPhoto } from "./ProfileFace.jsx";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { ideasLeft, onBallot, rankingOf, toggleRank } from "../lib/family.js";
import { dietClashes } from "../lib/familyDiet.js";
import { matchesSearch } from "../lib/recipeSearch.js";
import { RecipePhoto } from "./RecipePhoto.jsx";

// Family vote's Kid mode (design: the "Cookbook | Family Meal Voting" canvas, page "Kid mode
// (proposal, Dec 20)"). A parent opens it from the family vote and hands the phone over. It covers
// the whole app: "Who's voting?" (big faces, a check on who's done), then for that person only the
// choices (big photos, tap 1, 2, 3; no points, prices or Veto; a meal they can't eat is greyed with
// why) and "Suggest a meal" (the family's recipes by photo; an idea waits for a parent, see
// KID_IDEAS_PER_WEEK in lib/family.js). Leaving takes a parent's press-and-hold on Exit, so a kid
// can't wander into the rest of the app.

const HOLD_MS = 800;

function photoOf(recipe) {
  return recipe?.photoUrl || recipe?.photos?.[0] || null;
}

// Exit: held down for HOLD_MS (the parent's lock), with the fill showing how long is left.
function HoldToExit({ onExit }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  const stop = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className={`kid-exit${holding ? " holding" : ""}`}
      style={{ "--hold": `${HOLD_MS}ms` }}
      aria-label={t("family.kid.exitLabel")}
      onPointerDown={() => {
        setHolding(true);
        timer.current = setTimeout(() => {
          setHolding(false);
          onExit();
        }, HOLD_MS);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onExit()}
    >
      <span className="kid-exit-fill" aria-hidden="true" />
      <span>{t("family.kid.exit")} 🔒</span>
    </button>
  );
}

export function FamilyKidMode({ data, weekStart, recipes, onData, onExit, onToast }) {
  const myPhoto = useMyPhoto();
  const [kidId, setKidId] = useState(null);
  const [tab, setTab] = useState("vote");
  const [query, setQuery] = useState("");
  const [asking, setAsking] = useState(null);

  const members = data.members;
  const ballot = data.nominations.filter((n) => onBallot(n) && !n.vetoed);
  const picksEach = data.picksEach;
  const kid = members.find((m) => m.id === kidId) ?? null;
  // A person ranks picksEach meals, or fewer when the ballot has fewer they can eat.
  const needed = (m) => Math.min(picksEach, ballot.filter((n) => dietClashes(n.recipe, [m]).length === 0).length);
  const picked = (m) => rankingOf(m.id, data.votes).length;

  const save = async (call) => {
    try {
      const next = await call();
      if (next?.members) onData(next);
      return next;
    } catch (err) {
      onToast(err?.message || t("family.error"));
      return null;
    }
  };

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && setAsking(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const top = (
    <div className="kid-top">
      {kid ? (
        <button type="button" className="kid-who" onClick={() => setKidId(null)} aria-label={t("family.kid.switch")}>
          <span className={`fam-dot c-${kid.colour}`}>{kid.name.slice(0, 1).toUpperCase()}</span>
          {kid.name}
        </button>
      ) : (
        <span className="fam-label">{t("family.kid.kicker")}</span>
      )}
      <HoldToExit onExit={onExit} />
    </div>
  );

  if (!kid) {
    return (
      <div className="riso-theme kid-mode" role="dialog" aria-modal="true" aria-label={t("family.kid.title")}>
        <div className="kid-inner">
          {top}
          <h2 className="kid-title">{t("family.kid.whoTitle")}</h2>
          <p className="kid-lead">{t("family.kid.whoLead")}</p>
          <div className="kid-faces">
            {members.map((m) => {
              const done = needed(m) > 0 && picked(m) >= needed(m);
              return (
                <button key={m.id} type="button" className={`kid-face${done ? " done" : ""}`} onClick={() => { setKidId(m.id); setTab("vote"); }}>
                  <span className={`kid-face-big c-${m.colour}`}>{done ? "✓" : <FaceInside photoUrl={m.isSelf ? myPhoto : null} letter={firstLetter(m.name)} />}</span>
                  <strong>{m.name}</strong>
                  <small>{done ? t("family.kid.done") : t("family.kid.picksLeft", { count: needed(m) - picked(m) })}</small>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const ranking = rankingOf(kid.id, data.votes);
  const mine = data.nominations.filter((n) => n.addedById === kid.id);
  const left = ideasLeft(kid.id, data.nominations);
  const taken = new Set(data.nominations.map((n) => n.recipe.id));
  const browse = (recipes || []).filter((r) => !r.isPlaceholder && !taken.has(r.id) && matchesSearch(r, query)).slice(0, 30);
  const full = ranking.length >= needed(kid);

  return (
    <div className="riso-theme kid-mode" role="dialog" aria-modal="true" aria-label={t("family.kid.title")}>
      <div className="kid-inner">
        {top}
        <div className="kid-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "vote"} className={tab === "vote" ? "act" : ""} onClick={() => setTab("vote")}>
            {t("family.kid.tabVote")}
          </button>
          <button type="button" role="tab" aria-selected={tab === "suggest"} className={tab === "suggest" ? "act" : ""} onClick={() => setTab("suggest")}>
            {t("family.kid.tabSuggest")}
          </button>
        </div>

        {tab === "vote" ? (
          <>
            <h2 className="kid-title sm">{t("family.kid.voteTitle")}</h2>
            {ballot.length === 0 && <p className="kid-lead">{t("family.kid.voteEmpty")}</p>}
            <div className="kid-cards">
              {ballot.map((n) => {
                const rank = ranking.indexOf(n.id) + 1;
                const clash = dietClashes(n.recipe, [kid])[0];
                return (
                  <button
                    key={n.id}
                    type="button"
                    className={`kid-meal${rank ? " on" : ""}${clash ? " off" : ""}`}
                    aria-pressed={!!rank}
                    disabled={!!clash || (!rank && full)}
                    onClick={() => save(() => api.familyVotes(weekStart, kid.id, toggleRank(ranking, n.id, picksEach)))}
                  >
                    <span className="kid-meal-pic">
                      <RecipePhoto src={photoOf(n.recipe)} alt="" />
                    </span>
                    {rank > 0 && <span className="kid-rank">{rank}</span>}
                    {clash && <span className="kid-why">{t("family.kid.notForYou", { diet: t(`family.dietTags.${clash.tag}`) })}</span>}
                    <span className="kid-meal-name">{n.recipe.title}</span>
                    {n.parentsPick ? <span className="fam-tag blue">{t("family.parentsPick")}</span> : n.addedById === kid.id ? <span className="fam-tag">{t("family.kid.yourIdea")}</span> : null}
                  </button>
                );
              })}
            </div>
            <div className="kid-bar">
              <div className="kid-slots" aria-label={t("family.kid.picked", { count: ranking.length, total: needed(kid) })}>
                {Array.from({ length: needed(kid) }, (_, i) => (
                  <span key={i} className={`kid-slot${i < ranking.length ? " full" : ""}`}>
                    {i + 1}
                  </span>
                ))}
              </div>
              <button
                type="button"
                className="kid-go"
                disabled={!full || needed(kid) === 0}
                onClick={() => {
                  onToast(t("family.kid.thanks", { name: kid.name }));
                  setKidId(null);
                }}
              >
                {full ? t("family.kid.doneButton") : t("family.kid.pickMore", { count: needed(kid) - ranking.length })}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="kid-lead">{left > 0 ? t("family.kid.ideasLeft", { count: left }) : t("family.kid.ideasNone")}</p>
            <input className="fam-input kid-search" type="search" placeholder={t("family.kid.search")} aria-label={t("family.kid.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
            {mine.length > 0 && (
              <ul className="kid-mine">
                {mine.map((n) => (
                  <li key={n.id}>
                    <span>{n.recipe.title}</span>
                    <span className={`kid-status s-${n.status}`}>{t(`family.kid.status.${n.status}`)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="kid-cards">
              {browse.map((r) => (
                <button key={r.id} type="button" className="kid-meal" disabled={left === 0} onClick={() => setAsking(r)}>
                  <span className="kid-meal-pic">
                    <RecipePhoto src={photoOf(r)} alt="" />
                  </span>
                  <span className="kid-meal-name">{r.title}</span>
                </button>
              ))}
            </div>
            {asking && (
              <div className="kid-ask" role="dialog" aria-label={asking.title}>
                <strong>{asking.title}</strong>
                <p>{t("family.kid.askLead")}</p>
                <button
                  type="button"
                  className="kid-go"
                  onClick={async () => {
                    const r = asking;
                    setAsking(null);
                    const ok = await save(() => api.familyNominate(weekStart, r.id, { addedById: kid.id, suggest: true }));
                    if (ok) onToast(t("family.kid.asked", { title: r.title }));
                  }}
                >
                  {t("family.kid.ask")}
                </button>
                <button type="button" className="fam-link" onClick={() => setAsking(null)}>
                  {t("family.kid.notThis")}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
