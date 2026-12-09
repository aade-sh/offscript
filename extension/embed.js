// Inside YouTube, the extension's pages (feed, topics, settings) run in a frame on
// youtube.com/feed/offscript, opened as "page.html?embed=1&theme=dark". This marks the
// page, follows YouTube's light or dark theme, and keeps links between the pages embedded.
(function () {
  "use strict";
  const params = new URLSearchParams(location.search);
  if (!params.has("embed")) return;
  const dark = params.get("theme") === "dark";
  const root = document.documentElement;
  root.classList.add("embed", dark ? "dark" : "light");
  Object.assign(root.style, { colorScheme: dark ? "dark" : "light", background: dark ? "#0f0f0f" : "#fff", color: dark ? "#f1f1f1" : "#0f0f0f" });
  document.addEventListener("click", (event) => {
    const link = event.target.closest && event.target.closest('a[href$=".html"]');
    if (link) link.setAttribute("href", link.getAttribute("href") + location.search);
  }, true);
})();
