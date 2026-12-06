/* phones: lay each product screen out at its natural width, then scale it to fit */
(function () {
  var sel = ".fr-vis > .sc, .fr-vis > .sb-stage";
  function fit() {
    document.querySelectorAll(sel).forEach(function (el) {
      el.style.zoom = "";
      if (innerWidth > 760) return;
      var box = el.parentElement, cs = getComputedStyle(box);
      var room = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var natural = el.offsetWidth;
      if (natural > room) el.style.zoom = (room / natural).toFixed(3);
    });
  }
  fit(); addEventListener("resize", fit); addEventListener("load", fit);
})();
