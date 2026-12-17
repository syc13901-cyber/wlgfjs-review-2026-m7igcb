(function () {
  'use strict';

  var widget = window.DailyWidget;
  if (!widget) return;

  var main = document.getElementById('dailyMain');
  if (!main) return;

  var info = widget.getToday();
  var day = info.day;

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

  var part = dateParts(day.date);
  document.title = 'Day ' + pad2(day.day) + ' · ' + day.title + ' | 每日学习';
  var topbarDate = document.getElementById('topbarDate');
  if (topbarDate) topbarDate.textContent = part.y + '.' + pad2(part.m) + '.' + pad2(part.d) + ' · ' + day.weekday;

  var note = '';
  if (info.mode === 'before') {
    note = '<div class="today-note">计划从 12 月 17 日开始；今天先预习 Day 01。</div>';
  } else if (info.mode === 'after') {
    note = '<div class="today-note">期末考试日已过。下面是最后一天的回看内容；完整资料仍在 <a href="library.html">资料库</a>。</div>';
  }

  main.innerHTML =
    '<article class="day-article" data-day="' + day.day + '">' +
      '<header class="today-hero">' +
        '<div class="today-kicker">TODAY · ' + esc(day.date) + ' · ' + esc(day.weekday) + ' · ' + esc(day.countdown) + '</div>' +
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
        '<p class="teacher-intro">先看总结，再去点下面的 PPT 和实验报告。</p>' +
        '<div class="rich">' + day.summary_html + '</div>' +
      '</section>' +

      '<section class="day-section materials-section" aria-labelledby="pptTitle">' +
        '<div class="section-eyebrow"><span class="section-index">02</span> PPT 重点</div>' +
        '<h2 id="pptTitle">需要看的 PPT</h2>' +
        '<p class="materials-hint">点页名打开阅读器；阅读器里仍有今日任务悬浮窗。</p>' +
        '<div class="rich">' + day.ppt_html + '</div>' +
      '</section>' +

      '<section class="day-section materials-section" aria-labelledby="reportTitle">' +
        '<div class="section-eyebrow"><span class="section-index">03</span> 实验报告</div>' +
        '<h2 id="reportTitle">需要看的实验报告</h2>' +
        '<p class="materials-hint">点“报告原文”在新标签打开带任务栏的阅读器；题号链接回到资料库原题。</p>' +
        '<div class="rich">' + day.report_html + '</div>' +
      '</section>' +

      (day.acceptance_html ? '<div class="day-acceptance"><strong>今日验收</strong>' + day.acceptance_html + '</div>' : '') +
      '<p class="day-footnote">全部课件、旧版对照、83 道报告原题与完整 20 天日程都在 <a href="library.html">完整资料库</a>。今日任务只保存在本机浏览器，可随时在悬浮小窗勾选。</p>' +
    '</article>';
})();
