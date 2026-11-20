// First paint: moved out of index.html so the web build can run under a Content-Security-Policy without inline scripts.
// First paint: take the saved theme before any stylesheet loads, so there is no light flash in dark mode.
;(function () {
  try {
    var s = JSON.parse(localStorage.getItem("not.settings") || "null") || {}
    var dark = s.theme === "dark" || (s.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
    var r = document.documentElement, st = r.style
    if (s.theme === "light" || s.theme === "dark") r.dataset.theme = s.theme
    st.setProperty("--sp-bg", dark ? "#191c20" : "#fcfcfb")
    st.setProperty("--sp-text", dark ? "#e9eee9" : "#222923")
    st.setProperty("--sp-accent", s.accent ? (dark ? "color-mix(in oklab, " + s.accent + " 78%, #fff)" : s.accent) : dark ? "#65b5a7" : "#087f74")
    st.background = dark ? "#191c20" : "#fcfcfb"
    st.colorScheme = dark ? "dark" : "light"
  } catch (e) {}
})()
