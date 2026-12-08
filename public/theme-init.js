// Runs before the page is painted. Plain JS in public/ because Manifest V3 forbids inline scripts.
// A saved choice wins; otherwise the theme follows the system, live.
(() => {
  let saved = null;
  try {
    saved = localStorage.getItem("rohan-theme");
  } catch {
    // Storage unavailable: the system theme applies.
  }
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    document.documentElement.dataset.theme = saved === "light" || saved === "dark" ? saved : media.matches ? "dark" : "light";
  };
  apply();
  media.addEventListener("change", () => {
    try {
      saved = localStorage.getItem("rohan-theme");
    } catch {
      // Same as above.
    }
    apply();
  });
})();
