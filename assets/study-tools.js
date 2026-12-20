(function () {
  'use strict';

  var STORE_KEY = 'wlgfjs:notebook:v1';
  var HIGHLIGHT_NAME = 'study-notes';
  var LABELS = {
    pdf: 'PDF',
    report: '实验报告',
    summary: '出题老师总结',
    chat: '助教回复'
  };
  var entries = loadEntries();
  var highlightSupported = !!(window.CSS && window.CSS.highlights && typeof window.Highlight === 'function');
  var pendingRange = null;
  var pendingRoot = null;
  var bubble = null;
  var bubbleTimer = 0;
  var toastTimer = 0;
  var panel = null;
  var listEl = null;

  function loadEntries() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(function (e) {
        return e && e.id && e.text && Number.isFinite(e.start) && Number.isFinite(e.end);
      }) : [];
    } catch (e) { return []; }
  }

  function saveEntries() {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(entries)); } catch (e) {}
  }

  function escapeHTML(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function newId() {
    return 'nb-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function currentStudyDate() {
    try {
      if (window.DailyWidget && window.DailyWidget.getActiveInfo) {
        return window.DailyWidget.getActiveInfo().day.date;
      }
    } catch (e) {}
    return '';
  }

  function rootsByKey() {
    var map = {};
    document.querySelectorAll('[data-note-source][data-note-key]').forEach(function (root) {
      map[root.getAttribute('data-note-source') + '\u0000' + root.getAttribute('data-note-key')] = root;
    });
    return map;
  }

  function textOffset(root, container, offset) {
    try {
      var pre = document.createRange();
      pre.setStart(root, 0);
      pre.setEnd(container, offset);
      return pre.toString().length;
    } catch (e) { return -1; }
  }

  function rangeFromOffsets(root, start, end) {
    if (!root || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var pos = 0;
    var startNode = null, startOffset = 0, endNode = null, endOffset = 0;
    var node;
    while ((node = walker.nextNode())) {
      var len = node.nodeValue.length;
      var next = pos + len;
      if (!startNode && start >= pos && start <= next) {
        startNode = node;
        startOffset = start - pos;
      }
      if (end >= pos && end <= next) {
        endNode = node;
        endOffset = end - pos;
        break;
      }
      pos = next;
    }
    if (!startNode || !endNode) return null;
    try {
      var r = document.createRange();
      r.setStart(startNode, startOffset);
      r.setEnd(endNode, endOffset);
      return r.collapsed ? null : r;
    } catch (e) { return null; }
  }

  function rootOf(node) {
    var el = node && node.nodeType === 3 ? node.parentElement : node;
    return el && el.closest ? el.closest('[data-note-source][data-note-key]') : null;
  }

  function rebuildHighlights() {
    if (!highlightSupported) return;
    var roots = rootsByKey();
    var ranges = [];
    entries.forEach(function (entry) {
      var root = roots[entry.source + '\u0000' + entry.key];
      if (!root) return;
      var r = rangeFromOffsets(root, entry.start, entry.end);
      if (r) ranges.push(r);
    });
    try {
      if (ranges.length) window.CSS.highlights.set(HIGHLIGHT_NAME, new window.Highlight(...ranges));
      else window.CSS.highlights.delete(HIGHLIGHT_NAME);
    } catch (e) {}
  }

  function applyStoredHighlights() {
    rebuildHighlights();
  }

  function addEntryFromRange(range, root) {
    if (!range || !root) return;
    var text = range.toString().replace(/\r/g, '').trim();
    if (!text) return;
    var start = textOffset(root, range.startContainer, range.startOffset);
    var end = textOffset(root, range.endContainer, range.endOffset);
    if (start < 0 || end <= start) return;
    var source = root.getAttribute('data-note-source') || 'chat';
    var title = root.getAttribute('data-note-title') || document.title;
    var url = root.getAttribute('data-note-url') || (window.location.pathname + window.location.search);
    var pageAttr = root.getAttribute('data-note-page');
    var entry = {
      id: newId(),
      source: source,
      key: root.getAttribute('data-note-key') || '',
      title: title,
      url: url,
      text: text,
      start: start,
      end: end,
      studyDate: currentStudyDate(),
      page: pageAttr ? Number(pageAttr) : null,
      createdAt: new Date().toISOString()
    };
    entries.push(entry);
    saveEntries();
    rebuildHighlights();
    updateCounts();
    if (panel && !panel.hidden) renderList();
    showToast('已高光并记入笔记本');
    return entry;
  }

  function getPendingRange() {
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    var range = sel.getRangeAt(0);
    if (!range.toString().trim()) return null;
    var root = rootOf(range.startContainer);
    if (!root || !root.contains(range.endContainer)) return null;
    if (root.closest('#ds-panel') && root.closest('.ds-msg.error, .ds-msg.typing, .ds-setup')) return null;
    return { range: range.cloneRange(), root: root };
  }

  function showBubbleForSelection() {
    var got = getPendingRange();
    if (!got) { hideBubble(); return; }
    pendingRange = got.range;
    pendingRoot = got.root;
    if (!bubble) createBubble();
    var rect = pendingRange.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) { hideBubble(); return; }
    bubble.hidden = false;
    var bw = bubble.offsetWidth || 210;
    var bh = bubble.offsetHeight || 38;
    var left = Math.min(Math.max(10, rect.left + rect.width / 2 - bw / 2), window.innerWidth - bw - 10);
    var top = rect.top - bh - 9;
    if (top < 8) top = Math.min(window.innerHeight - bh - 8, rect.bottom + 9);
    bubble.style.left = Math.max(8, left) + 'px';
    bubble.style.top = Math.max(8, top) + 'px';
  }

  function hideBubble() {
    pendingRange = null;
    pendingRoot = null;
    if (bubble) bubble.hidden = true;
  }

  function createBubble() {
    bubble = document.createElement('div');
    bubble.id = 'nb-selection-bubble';
    bubble.className = 'nb-selection-bubble';
    bubble.hidden = true;
    bubble.innerHTML = '<button type="button" id="nb-mark-button" class="nb-mark-button"><span aria-hidden="true">☑</span> 高光并记入笔记本</button>';
    document.body.appendChild(bubble);
    var btn = bubble.querySelector('#nb-mark-button');
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      commitPendingHighlight();
    });
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      commitPendingHighlight();
    });
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        commitPendingHighlight();
      }
    });
  }

  function commitPendingHighlight() {
    if (!pendingRange || !pendingRoot || !pendingRoot.isConnected) { hideBubble(); return; }
    var range = pendingRange;
    var root = pendingRoot;
    var sel = window.getSelection();
    addEntryFromRange(range, root);
    try { if (sel) sel.removeAllRanges(); } catch (e) {}
    hideBubble();
  }

  function scheduleSelectionCheck() {
    window.clearTimeout(bubbleTimer);
    bubbleTimer = window.setTimeout(function () {
      if (bubble && !bubble.hidden) {
        var got = getPendingRange();
        if (!got) hideBubble();
        return;
      }
      showBubbleForSelection();
    }, 90);
  }

  function showToast(message) {
    var toast = document.getElementById('nb-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'nb-toast';
      toast.className = 'nb-toast';
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.classList.remove('is-visible'); }, 2200);
  }

  function updateCounts() {
    document.querySelectorAll('[data-nb-count]').forEach(function (el) { el.textContent = String(entries.length); });
  }

  function createUI() {
    var fab = document.createElement('button');
    fab.id = 'notebook-fab';
    fab.type = 'button';
    fab.className = 'nb-fab';
    fab.setAttribute('aria-label', '打开笔记本');
    fab.setAttribute('aria-expanded', 'false');
    fab.innerHTML = '<span class="nb-fab-icon" aria-hidden="true">记</span><span class="nb-fab-label">笔记本</span><span class="nb-fab-count" data-nb-count>0</span>';
    document.body.appendChild(fab);

    panel = document.createElement('aside');
    panel.id = 'notebook-panel';
    panel.className = 'nb-panel';
    panel.hidden = true;
    panel.setAttribute('aria-label', '高光笔记本');
    panel.innerHTML =
      '<header class="nb-head">' +
        '<div>' +
          '<div class="nb-kicker">NOTEBOOK</div>' +
          '<div class="nb-heading">笔记本</div>' +
        '</div>' +
        '<button type="button" id="nb-close" class="nb-close" aria-label="关闭笔记本" title="关闭笔记本">×</button>' +
      '</header>' +
      '<div class="nb-summary"><span><strong data-nb-count>0</strong> 条摘录</span><span class="nb-summary-hint">高光 · 回看 · 整理</span></div>' +
      '<div id="nb-list" class="nb-list"></div>';
    document.body.appendChild(panel);
    listEl = document.getElementById('nb-list');

    fab.addEventListener('click', function () {
      if (panel.hidden) openPanel(); else closePanel();
    });
    document.getElementById('nb-close').addEventListener('click', closePanel);
    listEl.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-nb-del]') : null;
      if (!btn) return;
      var id = btn.getAttribute('data-nb-del');
      var hit = entries.filter(function (x) { return x.id === id; })[0];
      if (!hit) return;
      if (window.confirm('从笔记本中删除这条摘录？')) {
        entries = entries.filter(function (x) { return x.id !== id; });
        saveEntries();
        rebuildHighlights();
        updateCounts();
        renderList();
        showToast('已从笔记本删除');
      }
    });
    updateCounts();
    renderList();
  }

  function openPanel() {
    if (!panel) return;
    renderList();
    panel.hidden = false;
    document.body.classList.add('notebook-open');
    var fab = document.getElementById('notebook-fab');
    if (fab) fab.setAttribute('aria-expanded', 'true');
    var close = document.getElementById('nb-close');
    if (close) close.focus();
  }

  function closePanel() {
    if (!panel) return;
    panel.hidden = true;
    document.body.classList.remove('notebook-open');
    var fab = document.getElementById('notebook-fab');
    if (fab) {
      fab.setAttribute('aria-expanded', 'false');
      fab.focus();
    }
  }

  function formatStudyDate(iso) {
    if (!iso) return '';
    var p = String(iso).split('-');
    return Number(p[1]) + '月' + Number(p[2]) + '日';
  }

  function renderList() {
    if (!listEl) return;
    if (!entries.length) {
      listEl.innerHTML =
        '<div class="nb-empty">' +
          '<div class="nb-empty-mark" aria-hidden="true">✎</div>' +
          '<p><strong>还没有摘录</strong></p>' +
          '<p>在出题老师总结、实验报告、PDF 或 DeepSeek 助教回复中选中文字，再点「高光并记入笔记本」。</p>' +
          '<p class="nb-empty-tip">摘录只保存在本机浏览器，可随时回来查看。</p>' +
        '</div>';
      updateCounts();
      return;
    }
    var sorted = entries.slice().sort(function (a, b) { return Date.parse(b.createdAt) - Date.parse(a.createdAt); });
    listEl.innerHTML = sorted.map(function (e) {
      var label = LABELS[e.source] || e.source || '摘录';
      var dateBit = e.studyDate ? formatStudyDate(e.studyDate) : '';
      var metaDate = dateBit;
      var txt = escapeHTML(e.text);
      var sourceTitle = escapeHTML(e.title || '');
      var url = e.url || '';
      var sourceLine = '<span class="nb-source-title">' + sourceTitle + '</span>';
      if (url) sourceLine += '<a class="nb-source-link" href="' + escapeHTML(url) + '" target="_blank" rel="noopener">看原文 ↗</a>';
      return '<article class="nb-item" data-nb-id="' + escapeHTML(e.id) + '">' +
        '<div class="nb-item-head">' +
          '<span class="nb-badge nb-badge-' + escapeHTML(e.source) + '">' + escapeHTML(label) + '</span>' +
          (metaDate ? '<span class="nb-item-date">' + escapeHTML(metaDate) + '</span>' : '') +
          '<button type="button" class="nb-del" data-nb-del="' + escapeHTML(e.id) + '" aria-label="删除摘录" title="删除摘录">×</button>' +
        '</div>' +
        '<blockquote class="nb-quote">' + txt + '</blockquote>' +
        '<div class="nb-item-foot">' + sourceLine + '</div>' +
      '</article>';
    }).join('');
    updateCounts();
  }

  function init() {
    createUI();
    window.setTimeout(rebuildHighlights, 0);
    document.addEventListener('selectionchange', function () {
      window.clearTimeout(bubbleTimer);
      bubbleTimer = window.setTimeout(function () {
        var got = getPendingRange();
        if (got) showBubbleForSelection();
        else hideBubble();
      }, 110);
    });
    document.addEventListener('mouseup', scheduleSelectionCheck);
    document.addEventListener('touchend', scheduleSelectionCheck);
    document.addEventListener('keyup', function (e) {
      if (e.shiftKey || e.key === 'Shift') scheduleSelectionCheck();
    });
    window.addEventListener('scroll', function () { if (bubble && !bubble.hidden) hideBubble(); }, true);
    window.addEventListener('resize', function () { if (bubble && !bubble.hidden) hideBubble(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        hideBubble();
        if (panel && !panel.hidden) closePanel();
      }
    });
    window.addEventListener('storage', function (e) {
      if (e.key === STORE_KEY) {
        entries = loadEntries();
        updateCounts();
        if (panel && !panel.hidden) renderList();
        rebuildHighlights();
      }
    });
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
      window.setTimeout(rebuildHighlights, 0);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.StudyTools = {
    addEntryFromRange: addEntryFromRange,
    applyStoredHighlights: applyStoredHighlights,
    rebuildHighlights: rebuildHighlights,
    openNotebook: openPanel,
    closeNotebook: closePanel,
    hideBubble: hideBubble,
    getEntries: function () { return entries.slice(); },
    highlightSupported: highlightSupported
  };
})();
