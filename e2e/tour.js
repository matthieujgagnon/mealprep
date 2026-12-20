// The first open starts with the 45-second startup video (client/src/components/TourVideo.jsx):
// a spec that is about what comes after it skips it, in either language.
export async function skipTour(page) {
  await page.getByRole("dialog").getByRole("button", { name: /^(Skip|Passer)$/ }).click();
}
