(function () {
  'use strict';

  var widget = window.DailyWidget;
  if (!widget) return;

  var main = document.getElementById('dailyMain');
  if (!main) return;

  var schedule = widget.schedule;
  var info = widget.getActiveInfo();
  var day = info.day;
  var actualISO = widget.dateISO(new Date());
  var isActualToday = day.date === actualISO;
  var currentIndex = schedule.days.findIndex(function (d) { return d.date === day.date; });
  var prevDay = currentIndex > 0 ? schedule.days[currentIndex - 1] : null;
  var nextDay = currentIndex < schedule.days.length - 1 ? schedule.days[currentIndex + 1] : null;

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dateParts(iso) {
    var p = iso.split('-');
    return { y: Number(p[0]), m: Number(p[1]), d: Number(p[2]) };
  }
  function dateText(iso) {
    var p = dateParts(iso);
    return p.m + '月' + p.d + '日';
  }
  function dateUrl(iso) {
    return '?date=' + encodeURIComponent(iso);
  }

  var part = dateParts(day.date);
  document.title = 'Day ' + pad2(day.day) + ' · ' + day.title + ' | 每日学习';
  var topbarDate = document.getElementById('topbarDate');
  if (topbarDate) topbarDate.textContent = part.y + '.' + pad2(part.m) + '.' + pad2(part.d) + ' · ' + day.weekday;
  var navMoim = document.getElementById('navMoim');
  if (navMoim) navMoim.href = 'moim.html?date=' + encodeURIComponent(day.date);
  var navSourceReading = document.getElementById('navSourceReading');
  if (navSourceReading) navSourceReading.href = 'source-reading.html?date=' + encodeURIComponent(day.date);

  var note = '';
  if (info.source === 'query' && !isActualToday) {
    note = '<div class="today-note">正在查看 <strong>' + dateText(day.date) + '</strong>（' + esc(day.weekday) + '）的学习计划，不是今天。<a href="./">回到今天</a></div>';
  } else if (info.source !== 'query' && !isActualToday) {
    note = '<div class="today-note">今天不在 12.17–1.5 的 20 天计划范围内，下面显示最近一天的内容。可在上方日期选择器切换，或 <a href="library.html#schedule">查看总日程</a>。</div>';
  }

  var options = schedule.days.map(function (d) {
    var p = dateParts(d.date);
    var suffix = d.date === actualISO ? ' · 今天' : '';
    var selected = d.date === day.date ? ' selected' : '';
    return '<option value="' + d.date + '"' + selected + '>Day ' + pad2(d.day) + ' · ' + p.m + '月' + p.d + '日 ' + esc(d.weekday) + ' · ' + esc(d.title) + suffix + '</option>';
  }).join('');

  var prevControl = prevDay
    ? '<a class="day-step" href="' + dateUrl(prevDay.date) + '" title="' + esc(prevDay.title) + '">← 前一天</a>'
    : '<span class="day-step is-disabled" aria-disabled="true">← 前一天</span>';
  var nextControl = nextDay
    ? '<a class="day-step" href="' + dateUrl(nextDay.date) + '" title="' + esc(nextDay.title) + '">后一天 →</a>'
    : '<span class="day-step is-disabled" aria-disabled="true">后一天 →</span>';

  main.innerHTML =
    '<nav class="day-switcher" aria-label="切换学习日期">' +
      prevControl +
      '<label class="day-select-label" for="daySelect">学习日期</label>' +
      '<select class="day-select" id="daySelect" aria-label="选择学习日期">' + options + '</select>' +
      nextControl +
      '<a class="day-today-link" id="dayTodayLink" href="./"' + (isActualToday ? ' hidden' : '') + '>回到今天</a>' +
    '</nav>' +
    '<article class="day-article" data-day="' + day.day + '">' +
      '<header class="today-hero">' +
        '<div class="today-kicker">' + (isActualToday ? 'TODAY' : 'STUDY DAY') + ' · ' + esc(day.date) + ' · ' + esc(day.weekday) + ' · ' + esc(day.countdown) + '</div>' +
        '<h1><span class="today-day">Day ' + pad2(day.day) + '</span><span class="today-title">' + esc(day.title) + '</span></h1>' +
        '<div class="today-meta">' +
          '<span class="today-chip">' + esc(day.kind) + '</span>' +
          '<span class="today-chip">约 ' + esc(day.hours) + '</span>' +
          '<span>今日任务在悬浮窗</span>' +
        '</div>' +
        note +
      '</header>' +

      '<section class="day-section teacher-section" aria-labelledby="teacherTitle">' +
        '<div class="section-eyebrow"><span class="section-index">01</span> 先看这个</div>' +
        '<h2 id="teacherTitle">出题老师总结</h2>' +
        '<p class="teacher-intro">先看总结，再去点下面的 PPT 和实验报告。选中文字后，可单独「高光」或「加入笔记本」。</p>' +
        '<div class="rich" id="teacherBody" data-note-source="summary" data-note-key="' + day.date + '" data-note-title="' + esc('出题老师总结 · Day ' + pad2(day.day) + ' · ' + day.title) + '" data-note-url="./?date=' + day.date + '#teacherTitle">' + day.summary_html + '</div>' +
      '</section>' +

      '<section class="day-section materials-section" aria-labelledby="pptTitle">' +
        '<div class="section-eyebrow"><span class="section-index">02</span> PPT 重点</div>' +
        '<h2 id="pptTitle">需要看的 PPT</h2>' +
        '<p class="materials-hint">点页名打开阅读器；阅读器里仍有学习任务悬浮窗。</p>' +
        '<div class="rich">' + day.ppt_html + '</div>' +
      '</section>' +

      '<section class="day-section materials-section" aria-labelledby="reportTitle">' +
        '<div class="section-eyebrow"><span class="section-index">03</span> 实验报告</div>' +
        '<h2 id="reportTitle">需要看的实验报告</h2>' +
        '<p class="materials-hint">点“报告原文”在新标签打开带任务栏的阅读器；在报告中选中文字可单独高光或加入笔记本。</p>' +
        '<div class="rich">' + day.report_html + '</div>' +
      '</section>' +

      (day.acceptance_html ? '<div class="day-acceptance"><strong>今日验收</strong>' + day.acceptance_html + '</div>' : '') +
      '<p class="day-footnote">可以用上方「学习日期」选择器切换任意一天；任务勾选进度按日期分别保存在本机浏览器。全部课件、旧版对照、83 道报告原题与完整 20 天总日程都在 <a href="library.html">完整资料库</a>。</p>' +
    '</article>';

  // Keep the selected date when jumping into the PDF/report reader.
  main.querySelectorAll('a[href^="viewer.html"]').forEach(function (a) {
    try {
      var url = new URL(a.getAttribute('href'), window.location.href);
      url.searchParams.set('date', day.date);
      a.href = url.pathname + url.search + url.hash;
    } catch (e) {}
  });
  document.querySelectorAll('a[href^="source-reading.html"]').forEach(function (a) {
    try {
      var url = new URL(a.getAttribute('href'), window.location.href);
      url.searchParams.set('date', day.date);
      a.setAttribute('href', 'source-reading.html?' + url.searchParams.toString() + url.hash);
    } catch (e) {}
  });

  if (window.StudyTools && window.StudyTools.applyStoredHighlights) {
    window.StudyTools.applyStoredHighlights();
  }

  var daySelect = document.getElementById('daySelect');
  if (daySelect) {
    daySelect.addEventListener('change', function () {
      if (daySelect.value) window.location.href = dateUrl(daySelect.value);
    });
  }

  if (window.location.hash) {
    window.setTimeout(function () {
      var id = '';
      try { id = decodeURIComponent(window.location.hash.slice(1)); } catch (e) {}
      var target = id ? document.getElementById(id) : null;
      if (target) target.scrollIntoView({ block: 'start' });
    }, 30);
  }
})();
