(function () {
  'use strict';

  function keepStudyDate() {
    var params = new URLSearchParams(window.location.search);
    var date = params.get('date');
    if (!date || !window.DailyWidget || !window.DailyWidget.schedule) return;
    var valid = window.DailyWidget.schedule.days.some(function (d) { return d.date === date; });
    if (!valid) return;

    document.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (!/^(index\.html|library\.html|moim\.html|source-reading\.html)([?#]|$)/.test(href)) return;
      try {
        var u = new URL(href, window.location.href);
        if (u.searchParams.has('date')) return;
        u.searchParams.set('date', date);
        a.setAttribute('href', u.pathname.split('/').pop() + u.search + u.hash);
      } catch (e) {}
    });

    ['sourceBrand', 'sourceBackToPlan'].forEach(function (id) {
      var a = document.getElementById(id);
      if (!a) return;
      try {
        var u = new URL(a.getAttribute('href'), window.location.href);
        u.searchParams.set('date', date);
        a.setAttribute('href', (id === 'sourceBrand' ? './' : 'index.html') + '?' + u.searchParams.toString());
      } catch (e) {}
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', keepStudyDate);
  } else {
    keepStudyDate();
  }
})();
