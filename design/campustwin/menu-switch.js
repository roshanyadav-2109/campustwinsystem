/* Comparison strip for the menu designs. It is a review tool, not part of CampusTwin, so it sits outside the page along the bottom edge. */
(function () {
  var L = ["Tabs on top", "Side by side, before", "Side by side, improved", "Old design, tabs on top"];
  var css = "html{--strip:44px}.mswitch{position:fixed;z-index:9999;left:0;right:0;bottom:0;height:44px;padding:0 16px;display:flex;align-items:center;gap:4px;background:#dbe6f5;color:#1c2b40;font:400 14px/20px Hanken,Inter,system-ui,sans-serif}.mswitch b{font-weight:600;margin-right:12px}.mswitch a{padding:6px 12px;border-radius:6px;color:#1c2b40;text-decoration:none}.mswitch a:hover{background:#c9d8ec}.mswitch a[aria-current]{background:#1c2b40;color:#fff}.mswitch a:focus-visible{outline:2px solid #1c2b40;outline-offset:1px}.mswitch span{margin-left:auto;color:#3d4f68}@media print{.mswitch{display:none}}";
  var s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
  window.menuSwitch = function (now, pick) {
    var n = document.querySelector(".mswitch") || document.body.appendChild(document.createElement("nav")); n.className = "mswitch"; n.setAttribute("aria-label", "Compare menus");
    n.innerHTML = "<b>Compare menus</b>" + L.map(function (t, i) { return '<a href="' + (i === 3 ? "student-home-tabs.html" : "dashboard-menus.html?menu=" + (i + 1)) + '" data-m="' + (i + 1) + '"' + (now === i + 1 ? ' aria-current="true"' : "") + ">" + (i + 1) + ". " + t + "</a>"; }).join("") + "<span>For review only, not part of CampusTwin</span>";
    n.onclick = function (e) { var a = e.target.closest("a"); if (!a || !pick || a.dataset.m === "4") return; e.preventDefault(); e.stopPropagation(); pick(+a.dataset.m); };
  };
})();
