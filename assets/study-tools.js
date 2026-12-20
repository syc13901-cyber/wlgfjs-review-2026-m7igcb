(function () {
  'use strict';

  var NOTEBOOK_KEY = 'wlgfjs:notebook:v1';
  var HIGHLIGHTS_KEY = 'wlgfjs:highlights:v1';
  var HIGHLIGHT_NAME = 'study-notes';
  var LABELS = {
    pdf: 'PDF',
    report: '实验报告',
    summary: '出题老师总结',
    chat: '助教回复',
    manual: '自记'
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
  var editorMode = 'note';
  var editingId = null;
  var IMAGE_DB = 'wlgfjs-media';
  var IMAGE_STORE = 'images';
  var imageDbPromise = null;
  var imageUrlCache = {};
  var imageLoadPromises = {};
  var editorPendingImages = [];
  var editorOriginalImageIds = [];
  var editorNewImageFiles = {};
  var editorNewImageUrls = {};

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

  function openImageDb() {
    if (imageDbPromise) return imageDbPromise;
    imageDbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) return reject(new Error('当前浏览器不支持图片存储'));
      var req = window.indexedDB.open(IMAGE_DB, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(IMAGE_STORE)) db.createObjectStore(IMAGE_STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('无法打开图片存储')); };
    });
    return imageDbPromise;
  }

  function imageDbDo(mode, action) {
    return openImageDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(IMAGE_STORE, mode);
        var store = tx.objectStore(IMAGE_STORE);
        var req = action(store);
        tx.oncomplete = function () { resolve(req ? req.result : undefined); };
        tx.onerror = function () { reject(tx.error || (req && req.error) || new Error('图片存储失败')); };
        tx.onabort = function () { reject(tx.error || new Error('图片存储已中止')); };
        if (req) req.onerror = function () { reject(req.error || new Error('图片读取失败')); };
      });
    });
  }

  function putImageRecord(record) {
    return imageDbDo('readwrite', function (store) { return store.put(record); });
  }

  function getImageRecord(id) {
    return imageDbDo('readonly', function (store) { return store.get(id); });
  }

  function deleteImageRecord(id) {
    return imageDbDo('readwrite', function (store) { return store.delete(id); });
  }

  function getImageURL(id) {
    if (!id) return Promise.resolve('');
    if (imageUrlCache[id]) return Promise.resolve(imageUrlCache[id]);
    if (imageLoadPromises[id]) return imageLoadPromises[id];
    var p = getImageRecord(id).then(function (rec) {
      if (!rec || !rec.blob) return '';
      var url = URL.createObjectURL(rec.blob);
      imageUrlCache[id] = url;
      return url;
    }).catch(function () { return ''; });
    imageLoadPromises[id] = p;
    p.then(function () { delete imageLoadPromises[id]; }, function () { delete imageLoadPromises[id]; });
    return p;
  }

  function deleteImageCompletely(id) {
    if (!id) return Promise.resolve();
    if (imageUrlCache[id]) {
      try { URL.revokeObjectURL(imageUrlCache[id]); } catch (e) {}
      delete imageUrlCache[id];
    }
    delete imageLoadPromises[id];
    return deleteImageRecord(id).catch(function () {});
  }

  function validNotebookEntry(e) {
    return e && e.id && (e.text || (Array.isArray(e.images) && e.images.length) ||
      (Array.isArray(e.annotationImages) && e.annotationImages.length));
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
    showToast('已加入笔记本（未高光）· 可在笔记本里写批注');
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
      '<div class="nb-note-tools" id="nb-note-tools"><button type="button" id="nb-new-note" class="nb-new-note">＋ 新建笔记</button></div>' +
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
    document.getElementById('nb-new-note').addEventListener('click', function () { openNoteEditor(null); });
    listEl.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-nb-del]') : null;
      if (btn) {
        deleteNotebook(btn.getAttribute('data-nb-del'));
        return;
      }
      var editBtn = e.target.closest ? e.target.closest('[data-nb-edit]') : null;
      if (editBtn) {
        openNoteEditor(editBtn.getAttribute('data-nb-edit'));
        return;
      }
      var annotationBtn = e.target.closest ? e.target.closest('[data-nb-annotate]') : null;
      if (annotationBtn) {
        openAnnotationEditor(annotationBtn.getAttribute('data-nb-annotate'));
        return;
      }
      var hlBtn = e.target.closest ? e.target.closest('[data-hl-del]') : null;
      if (hlBtn) deleteHighlight(hlBtn.getAttribute('data-hl-del'));
    });
    createEditor();
    setTab('notebook');
    updateCounts();
    renderList();
  }

  function createEditor() {
    var backdrop = document.createElement('div');
    backdrop.id = 'nb-editor-backdrop';
    backdrop.className = 'nb-editor-backdrop';
    backdrop.hidden = true;
    backdrop.innerHTML =
      '<div class="nb-editor" role="dialog" aria-modal="true" aria-labelledby="nb-editor-title">' +
        '<div class="nb-editor-head">' +
          '<div><div class="nb-editor-kicker">NOTE</div><div class="nb-editor-title" id="nb-editor-title">新建笔记</div></div>' +
          '<button type="button" id="nb-editor-close" class="nb-close" aria-label="关闭编辑器" title="关闭">×</button>' +
        '</div>' +
        '<div class="nb-editor-body">' +
          '<div id="nb-editor-note-fields">' +
            '<label class="nb-editor-field"><span>标题（可选）</span><input id="nb-note-title" type="text" maxlength="100" placeholder="例如：TCP 三次握手易错点" autocomplete="off"></label>' +
            '<label class="nb-editor-field"><span>正文</span><textarea id="nb-note-body" rows="6" placeholder="写下你想记的内容…"></textarea></label>' +
          '</div>' +
          '<div id="nb-editor-annotation-fields" hidden>' +
            '<div class="nb-editor-excerpt">' +
              '<div class="nb-editor-excerpt-meta" id="nb-editor-excerpt-meta"></div>' +
              '<blockquote id="nb-editor-excerpt-text"></blockquote>' +
            '</div>' +
            '<label class="nb-editor-field"><span>我的批注</span><textarea id="nb-note-annotation" rows="4" placeholder="写下这条摘录为什么重要、怎么考、易错点…"></textarea></label>' +
          '</div>' +
          '<div class="nb-editor-images-wrap">' +
            '<div class="nb-editor-images-head">' +
              '<span>图片（可选）</span>' +
              '<button type="button" id="nb-add-images" class="nb-add-images">＋ 添加图片</button>' +
              '<input type="file" id="nb-image-input" accept="image/*" multiple hidden>' +
              '<span class="nb-editor-image-hint">可直接 Ctrl+V 粘贴截图</span>' +
            '</div>' +
            '<div class="nb-editor-images" id="nb-editor-images" hidden></div>' +
          '</div>' +
          '<div class="nb-editor-error" id="nb-editor-error" aria-live="polite"></div>' +
        '</div>' +
        '<div class="nb-editor-actions">' +
          '<button type="button" id="nb-editor-save" class="nb-editor-save">保存笔记</button>' +
          '<button type="button" id="nb-editor-cancel" class="nb-editor-cancel">取消</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(backdrop);
    document.getElementById('nb-editor-close').addEventListener('click', closeEditor);
    document.getElementById('nb-editor-cancel').addEventListener('click', closeEditor);
    document.getElementById('nb-editor-save').addEventListener('click', saveEditor);
    document.getElementById('nb-note-body').addEventListener('input', clearEditorError);
    document.getElementById('nb-note-annotation').addEventListener('input', clearEditorError);
    document.getElementById('nb-add-images').addEventListener('click', function () {
      document.getElementById('nb-image-input').click();
    });
    document.getElementById('nb-image-input').addEventListener('change', function (e) {
      if (e.target.files && e.target.files.length) addEditorImages(e.target.files);
      e.target.value = '';
    });
    document.getElementById('nb-editor-images').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-editor-image-remove]') : null;
      if (btn) removeEditorImage(btn.getAttribute('data-editor-image-remove'));
    });
    backdrop.addEventListener('paste', function (e) {
      var items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      var files = [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var f = items[i].getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length) {
        e.preventDefault();
        addEditorImages(files);
      }
    });
    backdrop.addEventListener('mousedown', function (e) { if (e.target === backdrop) closeEditor(); });
  }

  function findNotebookEntry(id) {
    return notebook.filter(function (x) { return x.id === id; })[0] || null;
  }

  function clearEditorError() {
    var el = document.getElementById('nb-editor-error');
    if (el) el.textContent = '';
  }

  function setEditorError(message) {
    var el = document.getElementById('nb-editor-error');
    if (el) el.textContent = message;
  }

  function clearEditorImagePreviews() {
    Object.keys(editorNewImageUrls).forEach(function (id) {
      try { URL.revokeObjectURL(editorNewImageUrls[id]); } catch (e) {}
    });
    editorNewImageUrls = {};
    editorNewImageFiles = {};
  }

  function initEditorImages(images) {
    clearEditorImagePreviews();
    editorPendingImages = (Array.isArray(images) ? images : []).filter(function (img) {
      return img && img.id;
    }).map(function (img) {
      return { id: img.id, name: img.name || '图片' };
    });
    editorOriginalImageIds = editorPendingImages.map(function (img) { return img.id; });
    renderEditorImages();
  }

  function addEditorImages(files) {
    var accepted = 0;
    var tooLarge = false;
    Array.prototype.forEach.call(files, function (file) {
      if (!file || !file.type || file.type.indexOf('image/') !== 0) return;
      if (file.size > 20 * 1024 * 1024) { tooLarge = true; return; }
      var id = newId();
      editorNewImageFiles[id] = file;
      editorNewImageUrls[id] = URL.createObjectURL(file);
      editorPendingImages.push({ id: id, name: file.name || '粘贴图片' });
      accepted++;
    });
    if (accepted) {
      clearEditorError();
      renderEditorImages();
    } else if (tooLarge) {
      setEditorError('单张图片请小于 20 MB。');
    } else {
      setEditorError('没有可读取的图片文件。');
    }
  }

  function removeEditorImage(id) {
    editorPendingImages = editorPendingImages.filter(function (img) { return img.id !== id; });
    if (editorNewImageUrls[id]) {
      try { URL.revokeObjectURL(editorNewImageUrls[id]); } catch (e) {}
      delete editorNewImageUrls[id];
    }
    delete editorNewImageFiles[id];
    renderEditorImages();
  }

  function renderEditorImages() {
    var container = document.getElementById('nb-editor-images');
    if (!container) return;
    if (!editorPendingImages.length) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }
    container.hidden = false;
    container.innerHTML = editorPendingImages.map(function (img) {
      var src = editorNewImageUrls[img.id] || imageUrlCache[img.id] || '';
      return '<div class="nb-editor-image-item" data-editor-image="' + escapeHTML(img.id) + '">' +
        '<img alt="' + escapeHTML(img.name || '图片') + '"' + (src ? ' src="' + escapeHTML(src) + '"' : '') + '>' +
        '<button type="button" data-editor-image-remove="' + escapeHTML(img.id) + '" aria-label="移除图片" title="移除图片">×</button>' +
      '</div>';
    }).join('');
    editorPendingImages.forEach(function (img) {
      if (editorNewImageUrls[img.id]) return;
      getImageURL(img.id).then(function (url) {
        if (!url) return;
        var im = container.querySelector('[data-editor-image="' + img.id + '"] img');
        if (im) im.src = url;
      });
    });
  }

  function openNoteEditor(id) {
    var entry = id ? findNotebookEntry(id) : null;
    if (id && !entry) return;
    hideBubble();
    editorMode = 'note';
    editingId = entry ? entry.id : null;
    document.getElementById('nb-editor-note-fields').hidden = false;
    document.getElementById('nb-editor-annotation-fields').hidden = true;
    document.getElementById('nb-editor-title').textContent = entry ? '编辑笔记' : '新建笔记';
    document.getElementById('nb-note-title').value = entry ? (entry.title || '') : '';
    document.getElementById('nb-note-body').value = entry ? (entry.text || '') : '';
    document.getElementById('nb-editor-save').textContent = '保存笔记';
    initEditorImages(entry ? entry.images : []);
    clearEditorError();
    document.getElementById('nb-editor-backdrop').hidden = false;
    window.setTimeout(function () {
      var el = entry ? document.getElementById('nb-note-body') : document.getElementById('nb-note-title');
      if (el) el.focus();
    }, 20);
  }

  function openAnnotationEditor(id) {
    var entry = findNotebookEntry(id);
    if (!entry || entry.source === 'manual') return;
    hideBubble();
    editorMode = 'annotation';
    editingId = entry.id;
    document.getElementById('nb-editor-note-fields').hidden = true;
    document.getElementById('nb-editor-annotation-fields').hidden = false;
    document.getElementById('nb-editor-title').textContent = entry.annotation ? '编辑批注' : '给摘录加批注';
    var label = LABELS[entry.source] || '摘录';
    document.getElementById('nb-editor-excerpt-meta').textContent = entry.title || label;
    document.getElementById('nb-editor-excerpt-text').textContent = entry.text || '';
    document.getElementById('nb-note-annotation').value = entry.annotation || '';
    document.getElementById('nb-editor-save').textContent = '保存批注';
    initEditorImages(entry.annotationImages);
    clearEditorError();
    document.getElementById('nb-editor-backdrop').hidden = false;
    window.setTimeout(function () {
      var el = document.getElementById('nb-note-annotation');
      if (el) el.focus();
    }, 20);
  }

  function closeEditor() {
    var backdrop = document.getElementById('nb-editor-backdrop');
    if (backdrop) backdrop.hidden = true;
    editingId = null;
    clearEditorError();
    clearEditorImagePreviews();
    editorPendingImages = [];
    editorOriginalImageIds = [];
    renderEditorImages();
    var input = document.getElementById('nb-image-input');
    if (input) input.value = '';
  }

  function persistEditorImages() {
    var pending = editorPendingImages.slice().map(function (img) {
      return { id: img.id, name: img.name || '图片' };
    });
    var writes = [];
    pending.forEach(function (meta) {
      var file = editorNewImageFiles[meta.id];
      if (file) {
        writes.push(putImageRecord({
          id: meta.id,
          name: meta.name,
          type: file.type || '',
          size: file.size || 0,
          blob: file,
          createdAt: new Date().toISOString()
        }));
      }
    });
    return Promise.all(writes).then(function () { return pending; });
  }

  async function saveEditor() {
    if (editorMode === 'note') {
      var title = (document.getElementById('nb-note-title').value || '').trim();
      var body = (document.getElementById('nb-note-body').value || '').trim();
      if (!body && !editorPendingImages.length) {
        setEditorError('正文不能为空，或请添加图片。');
        document.getElementById('nb-note-body').focus();
        return;
      }
      var pendingImages;
      try {
        pendingImages = await persistEditorImages();
      } catch (err) {
        setEditorError('图片保存失败：' + (err && err.message ? err.message : '未知错误'));
        return;
      }
      var removedIds = editorOriginalImageIds.filter(function (id) {
        return !pendingImages.some(function (img) { return img.id === id; });
      });
      var now = new Date().toISOString();
      if (editingId) {
        var editing = findNotebookEntry(editingId);
        if (!editing) { setEditorError('这条笔记已不存在。'); return; }
        editing.title = title || '无标题笔记';
        editing.text = body;
        editing.images = pendingImages;
        editing.updatedAt = now;
      } else {
        notebook.push({
          id: newId(),
          kind: 'note',
          source: 'manual',
          key: '',
          title: title || '无标题笔记',
          text: body,
          images: pendingImages,
          annotation: '',
          url: '',
          page: null,
          studyDate: currentStudyDate(),
          createdAt: now
        });
      }
      var wasEditing = !!editingId;
      saveNotebook();
      removedIds.forEach(function (id) { deleteImageCompletely(id); });
      updateCounts();
      closeEditor();
      renderList();
      showToast(wasEditing ? '笔记已更新' : '已新建笔记');
    } else {
      var entry = editingId ? findNotebookEntry(editingId) : null;
      if (!entry) { setEditorError('这条摘录已不存在。'); return; }
      var annotation = (document.getElementById('nb-note-annotation').value || '').trim();
      var pendingAnnotationImages;
      try {
        pendingAnnotationImages = await persistEditorImages();
      } catch (err2) {
        setEditorError('图片保存失败：' + (err2 && err2.message ? err2.message : '未知错误'));
        return;
      }
      var removedAnnotationIds = editorOriginalImageIds.filter(function (id) {
        return !pendingAnnotationImages.some(function (img) { return img.id === id; });
      });
      entry.annotation = annotation;
      entry.annotationImages = pendingAnnotationImages;
      entry.updatedAt = new Date().toISOString();
      saveNotebook();
      removedAnnotationIds.forEach(function (id) { deleteImageCompletely(id); });
      updateCounts();
      closeEditor();
      renderList();
      showToast(annotation || pendingAnnotationImages.length ? '批注已保存' : '已清除批注');
    }
  }

  function deleteNotebook(id) {
    var hit = notebook.filter(function (x) { return x.id === id; })[0];
    if (!hit) return;
    if (!window.confirm('从笔记本中删除这条记录？高光记录不受影响。')) return;
    var imageIds = [];
    (hit.images || []).concat(hit.annotationImages || []).forEach(function (img) { if (img && img.id) imageIds.push(img.id); });
    notebook = notebook.filter(function (x) { return x.id !== id; });
    saveNotebook();
    imageIds.forEach(function (imgId) { deleteImageCompletely(imgId); });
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
        ? '点「加入笔记本」收录摘录，也可「＋ 新建笔记」自己写；摘录可加批注。高光互不影响。'
        : '高光只是标在原文上；不会自动进入笔记本，两者互不影响。';
    }
    var noteTools = document.getElementById('nb-note-tools');
    if (noteTools) noteTools.hidden = currentTab !== 'notebook';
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

  function imageGridHtml(images) {
    if (!Array.isArray(images) || !images.length) return '';
    return '<div class="nb-pictures">' + images.map(function (img) {
      return '<a class="nb-picture-link" target="_blank" rel="noopener" title="打开图片">' +
        '<img class="nb-picture" data-nb-image="' + escapeHTML(img.id) + '" alt="' + escapeHTML(img.name || '图片') + '" loading="lazy">' +
        '</a>';
    }).join('') + '</div>';
  }

  function hydrateImages(container) {
    if (!container) return;
    container.querySelectorAll('img[data-nb-image]').forEach(function (img) {
      var id = img.getAttribute('data-nb-image');
      getImageURL(id).then(function (url) {
        if (!url) {
          var link = img.closest('.nb-picture-link');
          if (link) link.style.display = 'none';
          return;
        }
        img.src = url;
        var link = img.closest('.nb-picture-link');
        if (link) link.href = url;
      });
    });
  }

  function renderItem(e, highlightMode) {
    var isManual = e.source === 'manual';
    var label = LABELS[e.source] || e.source || '摘录';
    var dateBit = e.studyDate ? formatStudyDate(e.studyDate) : '';
    var sourceTitle = escapeHTML(e.title || '');
    var url = e.url || '';
    var sourceLine = '';
    if (!isManual) {
      sourceLine = '<span class="nb-source-title">' + sourceTitle + '</span>';
      if (url) sourceLine += '<a class="nb-source-link" href="' + escapeHTML(url) + '" target="_blank" rel="noopener">看原文 ↗</a>';
    }
    var titleHtml = isManual ? '<div class="nb-note-title">' + escapeHTML(e.title || '无标题笔记') + '</div>' : '';
    var noteImagesHtml = isManual ? imageGridHtml(e.images) : '';
    var hasAnnotation = !!(e.annotation || (Array.isArray(e.annotationImages) && e.annotationImages.length));
    var annotationHtml = hasAnnotation
      ? '<div class="nb-annotation"><div class="nb-annotation-label">我的批注</div>' +
        (e.annotation ? '<div class="nb-annotation-text">' + escapeHTML(e.annotation) + '</div>' : '') +
        imageGridHtml(e.annotationImages) + '</div>'
      : '';
    var actionHtml = '';
    if (!highlightMode) {
      if (isManual) {
        actionHtml = '<div class="nb-item-actions"><button type="button" class="nb-edit" data-nb-edit="' + escapeHTML(e.id) + '">编辑笔记</button></div>';
      } else {
        actionHtml = '<div class="nb-item-actions"><button type="button" class="nb-edit" data-nb-annotate="' + escapeHTML(e.id) + '">' + (hasAnnotation ? '编辑批注' : '＋ 加批注') + '</button></div>';
      }
    }
    var textHtml = e.text ? '<blockquote class="nb-quote' + (isManual ? ' nb-manual-quote' : '') + '">' + escapeHTML(e.text) + '</blockquote>' : '';
    return '<article class="nb-item' + (highlightMode ? ' nb-highlight-item' : '') + '">' +
      '<div class="nb-item-head">' +
        '<span class="nb-badge nb-badge-' + escapeHTML(e.source) + '">' + escapeHTML(label) + '</span>' +
        (dateBit ? '<span class="nb-item-date">' + escapeHTML(dateBit) + '</span>' : '') +
        (highlightMode ? '<span class="nb-hl-label">高光</span>' : '') +
        '<button type="button" class="nb-del" ' + (highlightMode ? 'data-hl-del' : 'data-nb-del') + '="' + escapeHTML(e.id) + '" aria-label="删除" title="删除">×</button>' +
      '</div>' +
      titleHtml +
      textHtml +
      noteImagesHtml +
      annotationHtml +
      actionHtml +
      (sourceLine ? '<div class="nb-item-foot">' + sourceLine + '</div>' : '') +
    '</article>';
  }

  function renderList() {
    if (!listEl) return;
    var items = currentTab === 'highlights' ? highlights : notebook;
    if (!items.length) {
      if (currentTab === 'highlights') {
        listEl.innerHTML = '<div class="nb-empty"><div class="nb-empty-mark" aria-hidden="true">▣</div><p><strong>还没有高光</strong></p><p>在出题老师总结、实验报告、PDF 或 DeepSeek 助教回复中选中文字，点「高光」。</p><p class="nb-empty-tip">高光只标在原文上；需要记录到笔记本请另点「加入笔记本」。</p></div>';
      } else {
        listEl.innerHTML = '<div class="nb-empty"><div class="nb-empty-mark" aria-hidden="true">✎</div><p><strong>还没有笔记本记录</strong></p><p>选中文字点「加入笔记本」，或点上方「＋ 新建笔记」自己写一条。</p><p class="nb-empty-tip">摘录和笔记只保存在本机浏览器。高光和笔记本互不影响。</p></div>';
      }
      updateCounts();
      return;
    }
    var sorted = items.slice().sort(function (a, b) { return Date.parse(b.createdAt) - Date.parse(a.createdAt); });
    listEl.innerHTML = sorted.map(function (e) { return renderItem(e, currentTab === 'highlights'); }).join('');
    hydrateImages(listEl);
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
        var editorBackdrop = document.getElementById('nb-editor-backdrop');
        if (editorBackdrop && !editorBackdrop.hidden) {
          closeEditor();
          return;
        }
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
