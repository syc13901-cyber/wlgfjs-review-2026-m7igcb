(function () {
  'use strict';

  function adjustDateLinks() {
    var params = new URLSearchParams(window.location.search);
    var date = params.get('date');
    if (!date || !window.DailyWidget || !window.DailyWidget.schedule) return;
    var valid = window.DailyWidget.schedule.days.some(function (d) { return d.date === date; });
    if (!valid) return;

    document.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (href.indexOf('viewer.html?moim=1') !== 0) return;
      try {
        var u = new URL(href, window.location.href);
        u.searchParams.set('date', date);
        a.setAttribute('href', 'viewer.html?' + u.searchParams.toString() + u.hash);
      } catch (e) {}
    });

    document.querySelectorAll('a[href^="source-reading.html"]').forEach(function (a) {
      try {
        var u = new URL(a.getAttribute('href'), window.location.href);
        u.searchParams.set('date', date);
        a.setAttribute('href', 'source-reading.html?' + u.searchParams.toString() + u.hash);
      } catch (e) {}
    });

    ['moimBrand', 'moimBackToPlan'].forEach(function (id) {
      var a = document.getElementById(id);
      if (!a) return;
      try {
        var u = new URL(a.getAttribute('href'), window.location.href);
        u.searchParams.set('date', date);
        a.setAttribute('href', (id === 'moimBrand' ? './' : 'index.html') + '?' + u.searchParams.toString());
      } catch (e) {}
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', adjustDateLinks);
  } else {
    adjustDateLinks();
  }
})();
