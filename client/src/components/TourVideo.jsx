import { useEffect, useRef, useState } from "react";
import { t, useLang } from "../i18n/index.js";
import { prefersReducedMotion } from "../lib/motion.js";

// The one video player for the app's short how-to videos (design: the "Cookbook | Startup video
// storyboard" canvas). The videos have no sound and their words are drawn in, so each one is
// played muted, in the language shown (`/videos/<name>-<lang>.webm`, then `.mp4` for the browsers
// that can't play WebM, and a poster `<name>-<lang>.jpg`),
// with what it says written out for screen readers (`tour.<name>.transcript`).
//
// The 45-second startup video ("startup") opens the first open (FirstOpen.jsx). The "Watch how"
// clips of each screen will use this player too.
//
//   name     the video's name: its files in client/public/videos/ and its words in `tour.<name>`
//   onDone   called once when the person goes on: Skip, Continue after the end, or a video that
//            will not load (then nothing is shown and the flow goes on by itself)
//   doneLabel  the button's words once the video has ended (Continue by default)
export function TourVideo({ name, onDone, doneLabel }) {
  const lang = useLang();
  const video = useRef(null);
  const still = prefersReducedMotion();
  const [ended, setEnded] = useState(false);
  const [paused, setPaused] = useState(still);
  const [failed, setFailed] = useState(false);
  const done = useRef(false);

  function finish() {
    if (done.current) return;
    done.current = true;
    onDone?.();
  }

  useEffect(() => {
    if (failed) finish();
  }, [failed]);

  // A phone that blocks autoplay (low-power mode) leaves the video still: show the play button.
  useEffect(() => {
    const id = setTimeout(() => {
      if (video.current?.paused && !video.current.ended) setPaused(true);
    }, 1500);
    return () => clearTimeout(id);
  }, [lang]);

  function toggle() {
    const v = video.current;
    if (!v) return;
    if (v.paused || v.ended) {
      setEnded(false);
      v.play()?.catch?.(() => setPaused(true));
    } else v.pause();
  }

  function replay() {
    const v = video.current;
    if (!v) return;
    v.currentTime = 0;
    setEnded(false);
    v.play()?.catch?.(() => setPaused(true));
  }

  const base = `/videos/${name}-${lang}`;
  const files = { webm: `${base}.webm`, mp4: `${base}.mp4`, poster: `${base}.jpg` };
  return (
    <div className="tour">
      <div className="tour-frame">
        <video
          key={base}
          ref={video}
          className="tour-video"
          poster={files.poster}
          muted
          playsInline
          autoPlay={!still}
          aria-label={t(`tour.${name}.label`)}
          aria-describedby={`tour-${name}-words`}
          onClick={toggle}
          onPlay={() => setPaused(false)}
          onPause={() => setPaused(true)}
          onEnded={() => setEnded(true)}
        >
          <source src={files.webm} type="video/webm" />
          {/* The last source failing means no version plays. */}
          <source src={files.mp4} type="video/mp4" onError={() => setFailed(true)} />
        </video>
        {paused && !ended && (
          <button type="button" className="tour-play" onClick={toggle} aria-label={t("tour.play")}>
            <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          </button>
        )}
      </div>
      <p id={`tour-${name}-words`} className="riso-pill-sr">
        {t(`tour.${name}.transcript`)}
      </p>
      <div className="tour-bar">
        {ended ? (
          <button type="button" className="tour-link" onClick={replay}>
            {t("tour.replay")}
          </button>
        ) : (
          <span className="tour-hint">{t(`tour.${name}.length`)}</span>
        )}
        <button type="button" className={`tour-next${ended ? " on" : ""}`} onClick={finish}>
          {ended ? doneLabel ?? t("tour.continue") : t("tour.skip")}
        </button>
      </div>
    </div>
  );
}
