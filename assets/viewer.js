(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var main = document.getElementById('viewerMain');
  var titleEl = document.getElementById('viewerTitle');
  var loading = document.getElementById('viewerLoading');
  var backLink = document.querySelector('.viewer-back');
  var dateParam = params.get('date');
  var widget = window.DailyWidget;
  var schedule = widget && widget.schedule;
  var activeInfo = widget && widget.getActiveInfo ? widget.getActiveInfo() : null;
  var activeDate = activeInfo ? activeInfo.day.date : '';

  if (backLink && dateParam && schedule &&
      schedule.days.some(function (d) { return d.date === dateParam; })) {
    backLink.href = './?date=' + encodeURIComponent(dateParam);
  }
  if (!main) return;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function viewerError(message) {
    if (loading) loading.remove();
    main.innerHTML = '<div class="viewer-error">' + esc(message) +
      '<div><a href="./">← 返回学习计划</a></div></div>';
  }

  function setTitle(title) {
    document.title = title + ' | 网络攻防技术';
    if (titleEl) titleEl.textContent = title;
  }

  var pdfId = params.get('pdf');
  var oldId = params.get('old');
  var reportId = params.get('report');
  var moimId = params.get('moim');
  var initialPage = Math.max(1, Math.trunc(Number(params.get('page') || 1)) || 1);
  var reportMeta = schedule && schedule.reportMeta ? schedule.reportMeta : {};

  if (moimId === '1') {
    openPdf({
      file: 'files/moim/moim-network-attack-review.pdf',
      baseTitle: 'moim 网络攻防复习提纲（新资料）',
      id: 'moim',
      kind: 'moim'
    });
  } else if (pdfId && /^p\d{2}$/.test(pdfId) && schedule && schedule.pptMeta && schedule.pptMeta[pdfId]) {
    openPdf({
      file: 'files/pdf/' + pdfId + '.pdf',
      baseTitle: 'PPT ' + pdfId.slice(1) + ' · ' + schedule.pptMeta[pdfId].title,
      id: pdfId,
      kind: 'pdf'
    });
  } else if (oldId && /^[A-Za-z0-9_-]+$/.test(oldId)) {
    openPdf({
      file: 'files/old/' + oldId + '.pdf',
      baseTitle: '旧版 PDF 讲义 · ' + oldId,
      id: oldId,
      kind: 'old'
    });
  } else if (reportId && /^lab\d{2}$/.test(reportId) && reportMeta[reportId]) {
    openReport(reportId, '实验报告 · ' + reportMeta[reportId]);
  } else {
    viewerError('没有找到要打开的文件。返回今日学习重新选择。');
    if (titleEl) titleEl.textContent = '无法打开';
  }

  // ============================================================
  // 实验报告：内联到 viewer 页面（这样和首页的摘录高光共用一套选区）
  // ============================================================
  function loadReportStyles() {
    return new Promise(function (resolve) {
      if (document.getElementById('reportStyles')) return resolve();
      var link = document.createElement('link');
      link.id = 'reportStyles';
      link.rel = 'stylesheet';
      link.href = 'assets/report.css';
      link.onload = resolve;
      link.onerror = resolve;
      document.head.appendChild(link);
    });
  }

  async function openReport(reportId, baseTitle) {
    document.body.classList.add('report-mode');
    var hint = document.querySelector('.viewer-hint');
    if (hint) hint.textContent = '选中文字可高光或加入笔记本';
    setTitle(baseTitle);
    await loadReportStyles();
    try {
      var res = await fetch('reports/' + reportId + '.html', { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var html = await res.text();
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var host = document.createElement('div');
      host.className = 'viewer-report';
      host.innerHTML = doc.body.innerHTML;
      if (loading) loading.remove();
      main.innerHTML = '';
      main.classList.add('report-mode');
      main.appendChild(host);
      var root = host.querySelector('.report-doc');
      if (root) {
        root.setAttribute('data-note-source', 'report');
        root.setAttribute('data-note-key', reportId);
        root.setAttribute('data-note-title', baseTitle);
        root.setAttribute('data-note-url', 'viewer.html?report=' + reportId + (activeDate ? '&date=' + encodeURIComponent(activeDate) : ''));
      }
      if (window.StudyTools && window.StudyTools.applyStoredHighlights) {
        window.StudyTools.applyStoredHighlights();
      }
    } catch (e) {
      viewerError('载入实验报告失败：' + (e && e.message ? e.message : '未知错误'));
    }
  }

  // ============================================================
  // PDF：PDF.js 单页阅读器 + 可选文字层（用于选字高光）
  // ============================================================
  async function openPdf(spec) {
    var toolbar = document.getElementById('pdfToolbar');
    var pdfPrev = document.getElementById('pdfPrev');
    var pdfNext = document.getElementById('pdfNext');
    var pdfPageInput = document.getElementById('pdfPageInput');
    var pdfPageCount = document.getElementById('pdfPageCount');
    var pdfZoomLabel = document.getElementById('pdfZoomLabel');
    var pdfZoomIn = document.getElementById('pdfZoomIn');
    var pdfZoomOut = document.getElementById('pdfZoomOut');
    var pdfFit = document.getElementById('pdfFit');
    var pdfHint = document.getElementById('pdfHint');

    document.body.classList.add('pdf-mode');
    if (toolbar) toolbar.hidden = false;
    if (pdfHint) pdfHint.textContent = '选中文字可高光或加入笔记本';

    var pdfjsLib;
    try {
      pdfjsLib = await import(new URL('assets/vendor/pdfjs/pdf.min.mjs', document.baseURI).href);
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('assets/vendor/pdfjs/pdf.worker.min.mjs', document.baseURI).href;
    } catch (e) {
      viewerError('PDF 引擎载入失败：' + (e && e.message ? e.message : '未知错误'));
      return;
    }

    var doc;
    try {
      doc = await pdfjsLib.getDocument({
        url: new URL(spec.file, document.baseURI).href,
        cMapUrl: new URL('assets/vendor/pdfjs/cmaps/', document.baseURI).href,
        cMapPacked: true,
        standardFontDataUrl: new URL('assets/vendor/pdfjs/standard_fonts/', document.baseURI).href,
        wasmUrl: new URL('assets/vendor/pdfjs/wasm/', document.baseURI).href
      }).promise;
    } catch (e) {
      viewerError('PDF 载入失败：' + (e && e.message ? e.message : '未知错误'));
      return;
    }

    if (loading) loading.remove();
    main.innerHTML = '';
    main.classList.add('pdf-mode');
    var stage = document.createElement('div');
    stage.className = 'pdf-stage';
    stage.id = 'pdfStage';
    var pageBox = document.createElement('div');
    pageBox.className = 'pdf-page';
    pageBox.id = 'pdfPage';
    stage.appendChild(pageBox);
    main.appendChild(stage);

    var state = {
      doc: doc,
      total: doc.numPages,
      page: 1,
      scale: 1,
      fitScale: 1,
      zoomMode: 'fit',
      pageWidthAt1: 0,
      token: 0,
      renderTask: null,
      currentPage: null,
      textLayerEl: null,
      stage: stage,
      pageBox: pageBox,
      baseTitle: spec.baseTitle,
      spec: spec
    };

    if (pdfPageCount) pdfPageCount.textContent = String(state.total);
    if (pdfPageInput) pdfPageInput.max = String(state.total);
    if (pdfPrev) pdfPrev.disabled = false;
    if (pdfNext) pdfNext.disabled = false;

    function availableWidth() {
      var cs = window.getComputedStyle(stage);
      var width = stage.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0');
      return Math.max(180, width || main.clientWidth - 40);
    }

    function computeFitScale() {
      if (!state.pageWidthAt1) return state.scale;
      return Math.max(0.25, Math.min(3.2, availableWidth() / state.pageWidthAt1));
    }

    function updateTitle() {
      var pageBit = ' · P' + state.page;
      setTitle(state.baseTitle + pageBit);
      if (pdfPageInput && document.activeElement !== pdfPageInput) pdfPageInput.value = String(state.page);
      if (pdfPrev) pdfPrev.disabled = state.page <= 1;
      if (pdfNext) pdfNext.disabled = state.page >= state.total;
      if (pdfZoomLabel) pdfZoomLabel.textContent = Math.round(state.scale * 100) + '%';
    }

    function rememberUrlPage() {
      try {
        var u = new URL(window.location.href);
        u.searchParams.set('page', String(state.page));
        window.history.replaceState(null, '', u.pathname + u.search + u.hash);
      } catch (e) {}
    }

    async function renderCurrent(options) {
      options = options || {};
      var num = state.page;
      var token = ++state.token;
      if (state.renderTask) {
        try { state.renderTask.cancel(); } catch (e) {}
        state.renderTask = null;
      }
      var page = state.currentPage;
      if (!page || page.pageNumber !== num) {
        page = await state.doc.getPage(num);
        if (token !== state.token) return;
        state.currentPage = page;
      }
      state.pageWidthAt1 = page.getViewport({ scale: 1 }).width;
      if (state.zoomMode === 'fit') state.scale = computeFitScale();
      var cssViewport = page.getViewport({ scale: state.scale });
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var renderViewport = page.getViewport({ scale: state.scale * dpr });
      var canvas = document.createElement('canvas');
      canvas.className = 'pdf-canvas';
      canvas.width = Math.max(1, Math.floor(renderViewport.width));
      canvas.height = Math.max(1, Math.floor(renderViewport.height));
      canvas.style.width = Math.round(cssViewport.width) + 'px';
      canvas.style.height = Math.round(cssViewport.height) + 'px';
      var textLayerEl = document.createElement('div');
      textLayerEl.className = 'textLayer';
      textLayerEl.style.width = cssViewport.width + 'px';
      textLayerEl.style.height = cssViewport.height + 'px';
      textLayerEl.style.setProperty('--scale-factor', String(state.scale));
      textLayerEl.style.setProperty('--user-unit', '1');
      textLayerEl.style.setProperty('--total-scale-factor', String(state.scale));
      textLayerEl.style.setProperty('--scale-round-x', '1px');
      textLayerEl.style.setProperty('--scale-round-y', '1px');
      pageBox.innerHTML = '';
      pageBox.appendChild(canvas);
      pageBox.appendChild(textLayerEl);
      pageBox.style.width = Math.round(cssViewport.width) + 'px';
      pageBox.style.height = Math.round(cssViewport.height) + 'px';

      var ctx = canvas.getContext('2d');
      var renderTask = page.render({ canvasContext: ctx, viewport: renderViewport, background: '#ffffff' });
      state.renderTask = renderTask;
      try {
        await renderTask.promise;
      } catch (e) {
        if (e && e.name === 'RenderingCancelledException') return;
        if (token === state.token) viewerError('PDF 页面渲染失败：' + (e && e.message ? e.message : '未知错误'));
        return;
      }
      if (token !== state.token) return;
      state.renderTask = null;
      var textContent = await page.getTextContent();
      if (token !== state.token) return;
      try {
        var textLayer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: textLayerEl,
          viewport: cssViewport
        });
        await textLayer.render();
      } catch (e) {
        if (token === state.token) {
          // The page image still works even if the transparent text layer fails.
          console.warn('PDF text layer failed', e);
        }
      }
      if (token !== state.token) return;
      state.textLayerEl = textLayerEl;
      state.textLayerEl.setAttribute('data-note-source', 'pdf');
      state.textLayerEl.setAttribute('data-note-key', spec.id + '-' + num);
      state.textLayerEl.setAttribute('data-note-title', state.baseTitle + ' · P' + num);
      var noteBase = spec.kind === 'moim'
        ? 'moim=1'
        : (spec.kind === 'old' ? 'old=' : 'pdf=') + encodeURIComponent(spec.id);
      state.textLayerEl.setAttribute('data-note-url', 'viewer.html?' + noteBase +
        '&page=' + num + (activeDate ? '&date=' + encodeURIComponent(activeDate) : ''));
      state.textLayerEl.setAttribute('data-note-page', String(num));
      updateTitle();
      rememberUrlPage();
      if (window.StudyTools && window.StudyTools.applyStoredHighlights) {
        window.StudyTools.applyStoredHighlights();
      }
      if (options.keepScroll !== undefined) {
        var extent = Math.max(1, main.scrollHeight - main.clientHeight);
        var ratio = options.keepScroll === true ? 0.5 : options.keepScroll;
        main.scrollTop = Math.max(0, ratio * extent);
      }
    }

    async function goToPage(num, options) {
      options = options || {};
      if (!Number.isFinite(num)) return;
      num = Math.max(1, Math.min(state.total, Math.trunc(num)));
      if (num === state.page && state.currentPage && !options.force) {
        if (pdfPageInput) pdfPageInput.value = String(state.page);
        return;
      }
      var token = ++state.token;
      var previousScroll = 0;
      if (options.keepScroll) {
        previousScroll = main.scrollTop / Math.max(1, main.scrollHeight - main.clientHeight);
      }
      var page;
      try { page = await state.doc.getPage(num); }
      catch (e) { viewerError('无法读取 PDF 第 ' + num + ' 页：' + (e && e.message ? e.message : '未知错误')); return; }
      if (token !== state.token) return;
      state.page = num;
      state.currentPage = page;
      state.pageWidthAt1 = page.getViewport({ scale: 1 }).width;
      if (state.zoomMode === 'fit') state.scale = computeFitScale();
      await renderCurrent({ keepScroll: options.keepScroll ? previousScroll : 0 });
    }

    async function refitCurrent() {
      if (!state.currentPage) return;
      state.zoomMode = 'fit';
      state.scale = computeFitScale();
      var ratio = main.scrollTop / Math.max(1, main.scrollHeight - main.clientHeight);
      await renderCurrent({ keepScroll: ratio });
    }

    if (pdfPrev) pdfPrev.addEventListener('click', function () { goToPage(state.page - 1); });
    if (pdfNext) pdfNext.addEventListener('click', function () { goToPage(state.page + 1); });
    if (pdfPageInput) {
      pdfPageInput.addEventListener('focus', function () { pdfPageInput.select(); });
      pdfPageInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); goToPage(Number(pdfPageInput.value)); pdfPageInput.blur(); }
      });
      pdfPageInput.addEventListener('change', function () { goToPage(Number(pdfPageInput.value)); });
    }
    if (pdfZoomIn) pdfZoomIn.addEventListener('click', function () {
      state.zoomMode = 'manual';
      state.scale = Math.min(3.2, state.scale * 1.15);
      var ratio = main.scrollTop / Math.max(1, main.scrollHeight - main.clientHeight);
      renderCurrent({ keepScroll: ratio });
    });
    if (pdfZoomOut) pdfZoomOut.addEventListener('click', function () {
      state.zoomMode = 'manual';
      state.scale = Math.max(0.25, state.scale / 1.15);
      var ratio = main.scrollTop / Math.max(1, main.scrollHeight - main.clientHeight);
      renderCurrent({ keepScroll: ratio });
    });
    if (pdfFit) pdfFit.addEventListener('click', refitCurrent);

    var resizeTimer = 0;
    var lastWidth = window.innerWidth;
    window.addEventListener('resize', function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        if (window.innerWidth === lastWidth) return;
        lastWidth = window.innerWidth;
        if (state.zoomMode === 'fit' && state.currentPage) refitCurrent();
      }, 180);
    });

    // Initial page: fall back to 1 if the caller's page is invalid.
    var startPage = Math.max(1, Math.min(state.total, initialPage || 1));
    state.page = startPage;
    await goToPage(startPage, { force: true });
  }
})();
