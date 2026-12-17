(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var main = document.getElementById('viewerMain');
  var titleEl = document.getElementById('viewerTitle');
  var loading = document.getElementById('viewerLoading');
  var backLink = document.querySelector('.viewer-back');
  var dateParam = params.get('date');

  if (backLink && dateParam && window.DailyWidget && window.DailyWidget.schedule &&
      window.DailyWidget.schedule.days.some(function (d) { return d.date === dateParam; })) {
    backLink.href = './?date=' + encodeURIComponent(dateParam);
  }

  if (!main) return;

  var widget = window.DailyWidget;
  var schedule = widget && widget.schedule;
  var pdf = params.get('pdf');
  var old = params.get('old');
  var report = params.get('report');
  var page = Number(params.get('page') || 0);
  var src = '';
  var title = '';

  if (pdf && /^p\d{2}$/.test(pdf) && schedule && schedule.pptMeta && schedule.pptMeta[pdf]) {
    var meta = schedule.pptMeta[pdf];
    src = 'files/pdf/' + pdf + '.pdf';
    title = 'PPT ' + pdf.slice(1) + ' · ' + meta.title + (page > 0 ? ' · P' + page : '');
  } else if (old && /^[A-Za-z0-9_-]+$/.test(old)) {
    src = 'files/old/' + old + '.pdf';
    title = '旧版 PDF 讲义 · ' + old;
  } else if (report && /^lab\d{2}$/.test(report) && schedule && schedule.reportMeta && schedule.reportMeta[report]) {
    src = 'reports/' + report + '.html';
    title = '实验报告 · ' + schedule.reportMeta[report];
  }

  if (!src) {
    if (loading) loading.textContent = '没有找到要打开的文件。返回今日学习重新选择。';
    if (titleEl) titleEl.textContent = '无法打开';
    return;
  }

  document.title = title + ' | 网络攻防技术';
  if (titleEl) titleEl.textContent = title;

  var frame = document.createElement('iframe');
  frame.className = 'viewer-frame';
  frame.title = title;
  frame.src = pdf ? (src + (page > 0 ? '#page=' + page + '&view=FitH' : '#view=FitH')) : src;
  if (loading) loading.remove();
  main.appendChild(frame);
})();
