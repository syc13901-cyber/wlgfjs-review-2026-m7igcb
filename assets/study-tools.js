(function () {
  'use strict';

  var NOTEBOOK_KEY = 'wlgfjs:notebook:v1';
  var HIGHLIGHTS_KEY = 'wlgfjs:highlights:v1';
  var HIGHLIGHT_NAME = 'study-notes';
  var LABELS = {
    pdf: 'PDF',
    report: '实验报告',
    summary: '出题老师总结',
    chat: '助教回复'
  };
  var notebook = [];
  var highlights = [];
  var currentTab = 'notebook';
  var highlightSupported = !!(window.CSS && window.CSS.highlights && typeof window.Highlight === 'function');
  var pendingRange = null;
  var pendingRoot = null;
  var bubble = null;
  var bubbleTimer = 0;
  var toastTimer = 0;
  var panel = null;
  var listEl = null;
  var tabs = null;

  function readArray(key) {
    try {
      var raw = window.localStorage.getItem(key);
      if (raw === null) return null;
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }

  function saveNotebook() {
    try { window.localStorage.setItem(NOTEBOOK_KEY, JSON.stringify(notebook)); } catch (e) {}
  }

  function saveHighlights() {
    try { window.localStorage.setItem(HIGHLIGHTS_KEY, JSON.stringify(highlights)); } catch (e) {}
  }

  function validNotebookEntry(e) {
    return e && e.id && e.text;
  }

  function validHighlightEntry(e) {
    return e && e.id && e.text && Number.isFinite(e.start) && Number.isFinite(e.end) && e.end > e.start;
  }

  function loadData() {
    var rawNotebook = readArray(NOTEBOOK_KEY);
    var rawHighlights = readArray(HIGHLIGHTS_KEY);
    notebook = (rawNotebook || []).filter(validNotebookEntry);
    if (rawHighlights === null) {
      // One-time migration from the old combined "highlight + notebook" entries.
      highlights = notebook.filter(validHighlightEntry).map(function (e) {
        return JSON.parse(JSON.stringify(e));
      });
      saveHighlights();
    } else {
      highlights = rawHighlights.filter(validHighlightEntry);
    }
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
    highlights.forEach(function (entry) {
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

  function selectionData(range, root) {
    if (!range || !root) return null;
    var text = range.toString().replace(/\r/g, '').trim();
    if (!text) return null;
    var start = textOffset(root, range.startContainer, range.startOffset);
    var end = textOffset(root, range.endContainer, range.endOffset);
    if (start < 0 || end <= start) return null;
    var pageAttr = root.getAttribute('data-note-page');
    return {
      source: root.getAttribute('data-note-source') || 'chat',
      key: root.getAttribute('data-note-key') || '',
      title: root.getAttribute('data-note-title') || document.title,
      url: root.getAttribute('data-note-url') || (window.location.pathname + window.location.search),
      text: text,
      start: start,
      end: end,
      studyDate: currentStudyDate(),
      page: pageAttr ? Number(pageAttr) : null
    };
  }

  function sameRange(a, b) {
    return a && b && a.source === b.source && a.key === b.key && a.start === b.start && a.end === b.end;
  }

  function addHighlightFromRange(range, root) {
    if (!highlightSupported) {
      showToast('当前浏览器不支持高光，可用「加入笔记本」保存文字');
      return null;
    }
    var data = selectionData(range, root);
    if (!data) return null;
    if (highlights.some(function (e) { return sameRange(e, data); })) {
      showToast('这段文字已经高光过了');
      return null;
    }
    var entry = Object.assign({ id: newId(), createdAt: new Date().toISOString() }, data);
    highlights.push(entry);
    saveHighlights();
    rebuildHighlights();
    updateCounts();
    if (panel && !panel.hidden && currentTab === 'highlights') renderList();
    showToast('已高光（未加入笔记本）');
    return entry;
  }

  function addNotebookFromRange(range, root) {
    var data = selectionData(range, root);
    if (!data) return null;
    if (notebook.some(function (e) { return sameRange(e, data); })) {
      showToast('这段文字已经在笔记本里了');
      return null;
    }
    var entry = Object.assign({ id: newId(), createdAt: new Date().toISOString() }, data);
    notebook.push(entry);
    saveNotebook();
    updateCounts();
    if (panel && !panel.hidden && currentTab === 'notebook') renderList();
    showToast('已加入笔记本（未高光）');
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

  function hideBubble() {
    pendingRange = null;
    pendingRoot = null;
    if (bubble) bubble.hidden = true;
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
    var bw = bubble.offsetWidth || 235;
    var bh = bubble.offsetHeight || 38;
    var left = Math.min(Math.max(10, rect.left + rect.width / 2 - bw / 2), window.innerWidth - bw - 10);
    var top = rect.top - bh - 9;
    if (top < 8) top = Math.min(window.innerHeight - bh - 8, rect.bottom + 9);
    bubble.style.left = Math.max(8, left) + 'px';
    bubble.style.top = Math.max(8, top) + 'px';
  }

  function createBubble() {
    bubble = document.createElement('div');
    bubble.id = 'nb-selection-bubble';
    bubble.className = 'nb-selection-bubble';
    bubble.hidden = true;
    bubble.innerHTML =
      '<div class="nb-bubble-label">选中的文字</div>' +
      '<div class="nb-bubble-actions">' +
        '<button type="button" id="nb-highlight-button" class="nb-mark-button">高光</button>' +
        '<button type="button" id="nb-notebook-button" class="nb-mark-button nb-notebook-button">加入笔记本</button>' +
      '</div>';
    document.body.appendChild(bubble);
    wireBubbleButton('#nb-highlight-button', function () { commitHighlightAction(); });
    wireBubbleButton('#nb-notebook-button', function () { commitNotebookAction(); });
  }

  function wireBubbleButton(selector, action) {
    var btn = bubble.querySelector(selector);
    if (!btn) return;
    var pointerTriggered = false;
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      pointerTriggered = true;
      action();
      window.setTimeout(function () { pointerTriggered = false; }, 600);
    });
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      if (pointerTriggered) return;
      action();
    });
  }

  function commitHighlightAction() {
    if (!pendingRange || !pendingRoot || !pendingRoot.isConnected) { hideBubble(); return; }
    addHighlightFromRange(pendingRange, pendingRoot);
  }

  function commitNotebookAction() {
    if (!pendingRange || !pendingRoot || !pendingRoot.isConnected) { hideBubble(); return; }
    addNotebookFromRange(pendingRange, pendingRoot);
  }

  function scheduleSelectionCheck() {
    window.clearTimeout(bubbleTimer);
    bubbleTimer = window.setTimeout(showBubbleForSelection, 90);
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
    toastTimer = window.setTimeout(function () { toast.classList.remove('is-visible'); }, 2300);
  }

  function updateCounts() {
    document.querySelectorAll('[data-nb-count]').forEach(function (el) { el.textContent = String(notebook.length); });
    document.querySelectorAll('[data-hl-count]').forEach(function (el) { el.textContent = String(highlights.length); });
  }

  function createUI() {
    var fab = document.createElement('button');
    fab.id = 'notebook-fab';
    fab.type = 'button';
    fab.className = 'nb-fab';
    fab.setAttribute('aria-label', '打开学习记录');
    fab.setAttribute('aria-expanded', 'false');
    fab.innerHTML = '<span class="nb-fab-icon" aria-hidden="true">记</span><span class="nb-fab-label">笔记本</span><span class="nb-fab-count" data-nb-count>0</span>';
    document.body.appendChild(fab);

    panel = document.createElement('aside');
    panel.id = 'notebook-panel';
    panel.className = 'nb-panel';
    panel.hidden = true;
    panel.setAttribute('aria-label', '高光与笔记本');
    panel.innerHTML =
      '<header class="nb-head">' +
        '<div>' +
          '<div class="nb-kicker">STUDY NOTES</div>' +
          '<div class="nb-heading">学习记录</div>' +
        '</div>' +
        '<button type="button" id="nb-close" class="nb-close" aria-label="关闭学习记录" title="关闭学习记录">×</button>' +
      '</header>' +
      '<div class="nb-tabs" role="tablist" aria-label="学习记录分类">' +
        '<button type="button" class="nb-tab is-active" id="nb-tab-notebook" role="tab" aria-selected="true">笔记本 <span class="nb-tab-count" data-nb-count>0</span></button>' +
        '<button type="button" class="nb-tab" id="nb-tab-highlights" role="tab" aria-selected="false">高光 <span class="nb-tab-count" data-hl-count>0</span></button>' +
      '</div>' +
      '<div class="nb-tab-hint" id="nb-tab-hint">笔记本只收录你点「加入笔记本」的摘录；高光互不影响。</div>' +
      '<div id="nb-list" class="nb-list"></div>';
    document.body.appendChild(panel);
    listEl = document.getElementById('nb-list');
    tabs = panel.querySelectorAll('.nb-tab');

    fab.addEventListener('click', function () {
      if (panel.hidden) openPanel(); else closePanel();
    });
    document.getElementById('nb-close').addEventListener('click', closePanel);
    document.getElementById('nb-tab-notebook').addEventListener('click', function () { setTab('notebook'); });
    document.getElementById('nb-tab-highlights').addEventListener('click', function () { setTab('highlights'); });
    listEl.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-nb-del]') : null;
      if (btn) {
        deleteNotebook(btn.getAttribute('data-nb-del'));
        return;
      }
      var hlBtn = e.target.closest ? e.target.closest('[data-hl-del]') : null;
      if (hlBtn) deleteHighlight(hlBtn.getAttribute('data-hl-del'));
    });
    setTab('notebook');
    updateCounts();
    renderList();
  }

  function deleteNotebook(id) {
    var hit = notebook.filter(function (x) { return x.id === id; })[0];
    if (!hit) return;
    if (!window.confirm('从笔记本中删除这条摘录？高光记录不受影响。')) return;
    notebook = notebook.filter(function (x) { return x.id !== id; });
    saveNotebook();
    updateCounts();
    renderList();
    showToast('已从笔记本删除');
  }

  function deleteHighlight(id) {
    var hit = highlights.filter(function (x) { return x.id === id; })[0];
    if (!hit) return;
    if (!window.confirm('移除这条高光？笔记本中的摘录不受影响。')) return;
    highlights = highlights.filter(function (x) { return x.id !== id; });
    saveHighlights();
    rebuildHighlights();
    updateCounts();
    renderList();
    showToast('已移除高光');
  }

  function setTab(tab) {
    currentTab = tab === 'highlights' ? 'highlights' : 'notebook';
    if (tabs) {
      tabs.forEach(function (btn) {
        var active = btn.id === ('nb-tab-' + currentTab);
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    var hint = document.getElementById('nb-tab-hint');
    if (hint) {
      hint.textContent = currentTab === 'notebook'
        ? '笔记本只收录你点「加入笔记本」的摘录；高光互不影响。'
        : '高光只是标在原文上；不会自动进入笔记本，两者互不影响。';
    }
    renderList();
  }

  function openPanel() {
    if (!panel) return;
    hideBubble();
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

  function renderItem(e, highlightMode) {
    var label = LABELS[e.source] || e.source || '摘录';
    var dateBit = e.studyDate ? formatStudyDate(e.studyDate) : '';
    var sourceTitle = escapeHTML(e.title || '');
    var url = e.url || '';
    var sourceLine = '<span class="nb-source-title">' + sourceTitle + '</span>';
    if (url) sourceLine += '<a class="nb-source-link" href="' + escapeHTML(url) + '" target="_blank" rel="noopener">看原文 ↗</a>';
    return '<article class="nb-item' + (highlightMode ? ' nb-highlight-item' : '') + '">' +
      '<div class="nb-item-head">' +
        '<span class="nb-badge nb-badge-' + escapeHTML(e.source) + '">' + escapeHTML(label) + '</span>' +
        (dateBit ? '<span class="nb-item-date">' + escapeHTML(dateBit) + '</span>' : '') +
        (highlightMode ? '<span class="nb-hl-label">高光</span>' : '') +
        '<button type="button" class="nb-del" ' + (highlightMode ? 'data-hl-del' : 'data-nb-del') + '="' + escapeHTML(e.id) + '" aria-label="删除" title="删除">×</button>' +
      '</div>' +
      '<blockquote class="nb-quote">' + escapeHTML(e.text) + '</blockquote>' +
      '<div class="nb-item-foot">' + sourceLine + '</div>' +
    '</article>';
  }

  function renderList() {
    if (!listEl) return;
    var items = currentTab === 'highlights' ? highlights : notebook;
    if (!items.length) {
      if (currentTab === 'highlights') {
        listEl.innerHTML = '<div class="nb-empty"><div class="nb-empty-mark" aria-hidden="true">▣</div><p><strong>还没有高光</strong></p><p>在出题老师总结、实验报告、PDF 或 DeepSeek 助教回复中选中文字，点「高光」。</p><p class="nb-empty-tip">高光只标在原文上；需要记录到笔记本请另点「加入笔记本」。</p></div>';
      } else {
        listEl.innerHTML = '<div class="nb-empty"><div class="nb-empty-mark" aria-hidden="true">✎</div><p><strong>还没有笔记本摘录</strong></p><p>在出题老师总结、实验报告、PDF 或 DeepSeek 助教回复中选中文字，点「加入笔记本」。</p><p class="nb-empty-tip">摘录只保存在本机浏览器。高光和笔记本互不影响。</p></div>';
      }
      updateCounts();
      return;
    }
    var sorted = items.slice().sort(function (a, b) { return Date.parse(b.createdAt) - Date.parse(a.createdAt); });
    listEl.innerHTML = sorted.map(function (e) { return renderItem(e, currentTab === 'highlights'); }).join('');
    updateCounts();
  }

  function removeChatHighlights(studyDate) {
    var before = highlights.length;
    highlights = highlights.filter(function (e) { return !(e.source === 'chat' && e.studyDate === studyDate); });
    if (highlights.length !== before) {
      saveHighlights();
      rebuildHighlights();
      updateCounts();
      if (panel && !panel.hidden) renderList();
    }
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
      }, 105);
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
      if (e.key === NOTEBOOK_KEY || e.key === HIGHLIGHTS_KEY) {
        loadData();
        updateCounts();
        if (panel && !panel.hidden) renderList();
        rebuildHighlights();
      }
    });
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
      window.setTimeout(rebuildHighlights, 0);
    }
  }

  loadData();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.StudyTools = {
    addHighlightFromRange: addHighlightFromRange,
    addNotebookFromRange: addNotebookFromRange,
    applyStoredHighlights: applyStoredHighlights,
    rebuildHighlights: rebuildHighlights,
    openNotebook: openPanel,
    closeNotebook: closePanel,
    hideBubble: hideBubble,
    removeChatHighlights: removeChatHighlights,
    getNotebook: function () { return notebook.slice(); },
    getHighlights: function () { return highlights.slice(); },
    getEntries: function () { return notebook.slice(); },
    highlightSupported: highlightSupported
  };
})();
