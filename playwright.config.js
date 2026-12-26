import { defineConfig } from "@playwright/test";

// What both test servers share. No real flyer imports or Statistics Canada calls during tests: no
// hourly timer, and every outside address refuses the connection.
const serverEnv = {
  FLYER_AUTO_IMPORT: "off",
  FLIPP_BASE_URL: "http://127.0.0.1:9/flipp",
  STATCAN_WDS_URL: "http://127.0.0.1:9/wds",
  // "Paste a link" never opens a store's page in the tests: the row comes from the link itself
  // (server/src/lib/storeLink.js), as when a store refuses the app.
  STORE_LINK_PAGES: "off",
  // The admins e2e/admin.spec.js, e2e/ingredient-names.spec.js, e2e/admin-reset-link.spec.js,
  // e2e/feedback.spec.js, e2e/inventory-links.spec.js and
  // e2e/ingredient-name-edits.spec.js, e2e/ingredient-matcher.spec.js and e2e/stats.spec.js log in as
  // (and one with no account).
  ADMIN_EMAILS:
    "e2e-admin@example.com, e2e-unclaimed@example.com, e2e-reset-admin@example.com, e2e-feedback-admin@example.com, e2e-feedback-admin-menu@example.com, e2e-feedback-admin-fr@example.com, e2e-links-admin@example.com, e2e-names-admin@example.com, e2e-name-edits-admin@example.com, e2e-matcher-admin@example.com, e2e-stats-admin@example.com, e2e-family-admin@example.com, e2e-kidmode-admin@example.com, e2e-photo-admin@example.com",
  // No email goes to Matt about feedback in the tests (FEEDBACK_EMAIL_TO unset).
  FEEDBACK_EMAIL_TO: "",
  // Email is never set up in the tests (nothing is ever sent), whatever the
  // machine running them has set: "Forgot password" says it can't send.
  RESEND_API_KEY: "",
  EMAIL_FROM: "",
  RESET_EMAIL_FROM: "",
  // No alert leaves for a real push service in the tests (server/src/lib/alerts.js).
  PUSH_ALERTS: "off",
  // The tests sign up hundreds of accounts from one address: no limit on tries (lib/rateLimit.js).
  AUTH_RATE_LIMIT: "off",
  // The week's deals are built when a test asks, never ahead of it in the background (routes/deals.js warmDeals).
  DEALS_WARM: "off",
};

const server = (port) => ({
  command: "npm start",
  url: `http://localhost:${port}/api/health`,
  reuseExistingServer: !process.env.CI,
  timeout: 30_000,
});

// Runs against the already-built production server (client/dist served by
// Express) - `npm run build` must be run first. See README's "Running
// tests" section.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:4000",
    trace: "retain-on-failure",
  },
  // The browser tests sign up their own accounts and expect them empty, so their server runs with
  // NEW_ACCOUNT_EXAMPLES=off (every new account starting with examples is the product's default, see
  // server/src/lib/examples.js). The specs about examples and the first open, e2e/examples.spec.js
  // and e2e/first-open.spec.js, run on a second server with them on (that server is also the one
  // that asks a new account how it wants to start).
  // The main server also runs with STILL_GOOD_CHECK=off: the specs fill Inventory with items whose
  // use-by is close or past, and "Still good?" would open over the page under test. Its own spec,
  // e2e/still-good.spec.js, runs on the second server, and so does e2e/what-goes-where.spec.js (the
  // screen that follows it the evening before a pickup day).
  projects: [
    { name: "app", testIgnore: /(examples|first-open|still-good|what-goes-where)\.spec\.js/ },
    { name: "examples", testMatch: /(examples|first-open|still-good|what-goes-where)\.spec\.js/, use: { baseURL: "http://localhost:4001" } },
  ],
  webServer: [
    { ...server(4000), env: { ...serverEnv, PORT: "4000", NEW_ACCOUNT_EXAMPLES: "off", STILL_GOOD_CHECK: "off" } },
    { ...server(4001), env: { ...serverEnv, PORT: "4001", NEW_ACCOUNT_EXAMPLES: "on" } },
  ],
});
