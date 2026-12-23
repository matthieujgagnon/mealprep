// The small line icons of the Stats page: the guide's cards (StatsGuide.jsx)
// and a person's journey (StatsJourney.jsx), and the account menu's rows and
// admin tiles (App.jsx). Decoration only (aria-hidden):
// the words beside an icon always say the same thing. currentColor strokes.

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
  book: <path d="M4 4h7a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-7v16" />,
  pot: <path d="M4 11h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6zM2 11h2M20 11h2M9 7c0-1 1-1 1-2M14 7c0-1 1-1 1-2" />,
  cart: (
    <>
      <path d="M3 4h2l2.5 11h11L21 7H6.5" />
      <circle cx="9" cy="19" r="1.5" />
      <circle cx="17" cy="19" r="1.5" />
    </>
  ),
  tag: (
    <>
      <path d="M3 12V4h8l10 10-8 8z" />
      <circle cx="7.5" cy="8.5" r="1.5" />
    </>
  ),
  box: <path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10" />,
  // Two people: the account menu's Family vote.
  family: (
    <>
      <circle cx="8.5" cy="8" r="3" />
      <circle cx="16.5" cy="9.5" r="2.4" />
      <path d="M2.5 20c.6-3.6 3-5.6 6-5.6s5.4 2 6 5.6" />
      <path d="M15.2 14.6c2.8-.4 5.4 1.3 6.3 4.6" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
    </>
  ),
  download: <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />,
  bookmark: <path d="M6 3h12v18l-6-4-6 4z" />,
  pen: <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6M12 17v.5" />
    </>
  ),
  bell: <path d="M6 17V11a6 6 0 0 1 12 0v6l2 1H4zM10 21h4M12 5V3" />,
  // The iPhone's own Share and Add to Home Screen marks, so the steps look like the phone.
  iosShare: <path d="M12 14V3M8 6.5 12 3l4 3.5M8 10H5v11h14V10h-3" />,
  iosAdd: <path d="M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM12 8.5v7M8.5 12h7" />,
  dot: <circle cx="12" cy="12" r="4" />,
  // The account menu's own.
  fridge: (
    <>
      <rect x="5" y="2" width="14" height="20" rx="2" />
      <path d="M5 10h14M9 6v1M9 13v3" />
    </>
  ),
  sparkle: <path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />,
  message: <path d="M4 5h16v11H9l-5 4z" />,
  shield: <path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" />,
  bars: <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />,
  sliders: (
    <>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </>
  ),
  inbox: <path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 2h6l1-2h5" />,
  chart: <path d="M5 20v-8M12 20V4M19 20v-6" />,
  logout: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />,
};

export function StatsIcon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...STROKE}>
      {ICONS[name] || ICONS.dot}
    </svg>
  );
}
