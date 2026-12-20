(function () {
  'use strict';

  var SCHEDULE = window.DAILY_SCHEDULE;
  if (!SCHEDULE || !Array.isArray(SCHEDULE.days)) return;

  var TASK_STORE = 'wlgfjs:task-progress:v1';
  var COLLAPSE_STORE = 'wlgfjs:task-window-collapsed:v1';
  var KEY_STORE = 'wlgfjs:deepseek-api-key:v1';
  var CHAT_STORE = 'wlgfjs:deepseek-chatlog:v1';
  var DS_ENDPOINT = 'https://api.deepseek.com/chat/completions';
  var dateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  });

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function chinaDateISO(now) {
    var parts = dateFormatter.formatToParts(now || new Date());
    var y = 0, m = 0, d = 0;
    parts.forEach(function (p) {
      if (p.type === 'year') y = p.value;
      if (p.type === 'month') m = p.value;
      if (p.type === 'day') d = p.value;
    });
    return y + '-' + m + '-' + d;
  }

  function pickDay(iso) {
    var days = SCHEDULE.days;
    var exact = days.filter(function (x) { return x.date === iso; })[0];
    if (exact) return { day: exact, mode: 'today', iso: iso };
    if (iso < SCHEDULE.start) return { day: days[0], mode: 'before', iso: iso };
    if (iso > SCHEDULE.end) return { day: days[days.length - 1], mode: 'after', iso: iso };
    var past = days.filter(function (x) { return x.date <= iso; });
    return { day: past[past.length - 1] || days[0], mode: 'today', iso: iso };
  }

  function getToday() {
    return pickDay(chinaDateISO(new Date()));
  }

  function getActiveInfo() {
    var requested = '';
    try {
      requested = new URLSearchParams(window.location.search).get('date') || '';
    } catch (e) {}
    if (requested) {
      var exact = SCHEDULE.days.filter(function (x) { return x.date === requested; })[0];
      if (exact) {
        return {
          day: exact,
          mode: exact.date === chinaDateISO(new Date()) ? 'today' : 'selected',
          iso: exact.date,
          source: 'query'
        };
      }
    }
    var info = getToday();
    info.source = 'today';
    return info;
  }

  function dateShort(date) {
    var p = date.split('-');
    return Number(p[1]) + '月' + Number(p[2]) + '日';
  }

  function readJSON(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function writeJSON(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function escapeHTML(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ------------------------------------------------------------
  // 今日任务：固定悬浮小窗（主页面、资料库、PDF/报告阅读器共用）
  // ------------------------------------------------------------
  var taskState = readJSON(TASK_STORE, {});
  var todayInfo = getActiveInfo();
  var todayDay = todayInfo.day;
  var isActualToday = todayDay.date === chinaDateISO(new Date());
  var taskLabel = isActualToday ? '今日任务' : '当日任务';

  var taskRoot = document.createElement('aside');
  taskRoot.id = 'today-task-window';
  taskRoot.className = 'tn-window';
  taskRoot.setAttribute('aria-label', '学习任务悬浮窗');
  var savedCollapsed = null;
  try { savedCollapsed = window.localStorage.getItem(COLLAPSE_STORE); } catch (e) {}
  if (savedCollapsed === null && window.matchMedia && window.matchMedia('(max-width: 720px)').matches) {
    taskRoot.classList.add('is-collapsed');
  } else if (savedCollapsed === '1') {
    taskRoot.classList.add('is-collapsed');
  }

  var taskHTML = '';
  todayDay.tasks.forEach(function (task, i) {
    var id = 'tn-' + todayDay.date + '-' + i;
    taskHTML += '<li class="tn-task" data-task-index="' + i + '">' +
      '<input type="checkbox" id="' + id + '" data-task-id="' + id + '" aria-label="任务 ' + (i + 1) + '">' +
      '<div class="tn-task-text" data-for="' + id + '">' + task + '</div>' +
      '</li>';
  });

  taskRoot.innerHTML =
    '<div class="tn-head">' +
      '<div class="tn-head-icon" aria-hidden="true">任</div>' +
      '<div class="tn-head-main">' +
        '<div class="tn-head-title">' + taskLabel + ' <span>Day ' + pad2(todayDay.day) + ' · ' + dateShort(todayDay.date) + '</span></div>' +
      '</div>' +
      '<span class="tn-head-count" data-tn-count></span>' +
      '<button type="button" class="tn-toggle" data-tn-toggle aria-label="收起学习任务" title="收起/展开学习任务">−</button>' +
    '</div>' +
    '<div class="tn-body">' +
      '<div class="tn-progress-row">' +
        '<div class="tn-progress" role="progressbar" aria-label="学习任务完成进度" aria-valuemin="0" aria-valuemax="' + todayDay.tasks.length + '"><span data-tn-bar></span></div>' +
        '<span class="tn-progress-text" data-tn-progress></span>' +
      '</div>' +
      '<ul class="tn-task-list">' + taskHTML + '</ul>' +
      '<div class="tn-foot"><span>进度只保存在本机浏览器</span><a href="library.html#schedule">查看总日程</a></div>' +
    '</div>';

  document.body.appendChild(taskRoot);
  var tnToggle = taskRoot.querySelector('[data-tn-toggle]');
  var tnCount = taskRoot.querySelector('[data-tn-count]');
  var tnProgress = taskRoot.querySelector('[data-tn-progress]');
  var tnBar = taskRoot.querySelector('[data-tn-bar]');
  var tnBarWrap = taskRoot.querySelector('.tn-progress');
  var tnWindowEl = taskRoot;

  function taskDone(i) {
    var arr = taskState[todayDay.date];
    return !!(arr && arr[i]);
  }

  function updateTaskDisplay() {
    var arr = taskState[todayDay.date] || [];
    var done = 0;
    taskRoot.querySelectorAll('.tn-task').forEach(function (li) {
      var i = Number(li.getAttribute('data-task-index'));
      var input = li.querySelector('input[type="checkbox"]');
      var ok = !!arr[i];
      input.checked = ok;
      li.classList.toggle('is-done', ok);
      if (ok) done++;
    });
    tnCount.textContent = done + '/' + todayDay.tasks.length;
    tnProgress.textContent = done + ' / ' + todayDay.tasks.length;
    tnBar.style.width = (todayDay.tasks.length ? Math.round(done / todayDay.tasks.length * 100) : 0) + '%';
    if (tnBarWrap) tnBarWrap.setAttribute('aria-valuenow', String(done));
  }

  taskRoot.querySelectorAll('.tn-task').forEach(function (li) {
    var i = Number(li.getAttribute('data-task-index'));
    var input = li.querySelector('input[type="checkbox"]');
    var text = li.querySelector('.tn-task-text');
    input.addEventListener('change', function () {
      var arr = taskState[todayDay.date] || [];
      arr[i] = input.checked;
      taskState[todayDay.date] = arr;
      writeJSON(TASK_STORE, taskState);
      updateTaskDisplay();
    });
    if (text) {
      text.addEventListener('click', function (e) {
        if (e.target.closest && e.target.closest('a, button')) return;
        input.click();
      });
    }
  });

  function applyTaskCollapse() {
    var collapsed = taskRoot.classList.contains('is-collapsed');
    tnToggle.textContent = collapsed ? '+' : '−';
    tnToggle.setAttribute('aria-label', collapsed ? '展开学习任务' : '收起学习任务');
  }

  tnToggle.addEventListener('click', function () {
    autoCollapsedForChat = false;
    taskRoot.classList.toggle('is-collapsed');
    try { window.localStorage.setItem(COLLAPSE_STORE, taskRoot.classList.contains('is-collapsed') ? '1' : '0'); } catch (e) {}
    applyTaskCollapse();
  });

  window.addEventListener('storage', function (e) {
    if (e.key === TASK_STORE) {
      taskState = readJSON(TASK_STORE, {});
      updateTaskDisplay();
    }
  });

  updateTaskDisplay();
  applyTaskCollapse();

  // ------------------------------------------------------------
  // DeepSeek API 悬浮球 / 对话界面
  // ------------------------------------------------------------
  var dsWrap = document.createElement('div');
  dsWrap.id = 'deepseek-widget';
  dsWrap.innerHTML =
    '<button type="button" id="ds-ball" class="ds-ball" aria-label="打开 DeepSeek 助教对话" aria-expanded="false" title="DeepSeek 助教">DS</button>' +
    '<section class="ds-panel" id="ds-panel" hidden aria-label="DeepSeek 助教对话窗口">' +
      '<header class="ds-head">' +
        '<div class="ds-head-icon" aria-hidden="true">DS</div>' +
        '<div class="ds-head-text">' +
          '<div class="ds-head-title">DeepSeek 助教</div>' +
          '<div class="ds-head-sub">当前 <span>Day ' + pad2(todayDay.day) + '</span> · ' + escapeHTML(todayDay.title) + '</div>' +
        '</div>' +
        '<button type="button" class="ds-icon" id="ds-key-btn" title="设置或更换 API Key" aria-label="设置或更换 API Key">Key</button>' +
        '<button type="button" class="ds-icon" id="ds-clear-btn" title="清空当前日期聊天记录" aria-label="清空当前日期聊天记录">↺</button>' +
        '<button type="button" class="ds-icon" id="ds-close-btn" title="关闭对话" aria-label="关闭 DeepSeek 对话">×</button>' +
      '</header>' +
      '<div class="ds-messages" id="ds-messages" aria-live="polite"></div>' +
      '<div class="ds-setup" id="ds-setup" hidden>' +
        '<div class="ds-setup-title">连接 DeepSeek API</div>' +
        '<p>填入你自己的 DeepSeek API Key。Key 只会保存在这个浏览器（localStorage），并直接发送到 api.deepseek.com；本站不会上传或记录它。</p>' +
        '<input class="ds-key-input" id="ds-key-input" type="password" autocomplete="off" spellcheck="false" placeholder="sk-…">' +
        '<div class="ds-setup-actions">' +
          '<button type="button" class="ds-btn" id="ds-key-save">保存 Key</button>' +
          '<button type="button" class="ds-btn ghost" id="ds-key-clear">清除 Key</button>' +
          '<button type="button" class="ds-btn ghost" id="ds-setup-close">取消</button>' +
          '<a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener">获取 API Key ↗</a>' +
        '</div>' +
        '<p class="ds-hint">推荐使用最小权限/单独 Key；不要在公共电脑上保存。也可以直接打开 <a href="https://chat.deepseek.com/" target="_blank" rel="noopener">DeepSeek 网页版</a>。</p>' +
        '<div class="ds-key-status" id="ds-key-status"></div>' +
      '</div>' +
      '<form class="ds-form" id="ds-form" hidden>' +
        '<textarea class="ds-input" id="ds-input" rows="1" placeholder="问一个今天的问题…（Enter 发送，Shift+Enter 换行）"></textarea>' +
        '<button class="ds-send" id="ds-send" type="submit">发送</button>' +
      '</form>' +
      '<div class="ds-status" id="ds-status" aria-live="polite"></div>' +
    '</section>';
  document.body.appendChild(dsWrap);

  var dsBall = document.getElementById('ds-ball');
  var dsPanel = document.getElementById('ds-panel');
  var dsClose = document.getElementById('ds-close-btn');
  var dsKeyBtn = document.getElementById('ds-key-btn');
  var dsClearBtn = document.getElementById('ds-clear-btn');
  var dsMessages = document.getElementById('ds-messages');
  var dsSetup = document.getElementById('ds-setup');
  var dsKeyInput = document.getElementById('ds-key-input');
  var dsKeySave = document.getElementById('ds-key-save');
  var dsKeyClear = document.getElementById('ds-key-clear');
  var dsSetupClose = document.getElementById('ds-setup-close');
  var dsKeyStatus = document.getElementById('ds-key-status');
  var dsForm = document.getElementById('ds-form');
  var dsInput = document.getElementById('ds-input');
  var dsSend = document.getElementById('ds-send');
  var dsStatus = document.getElementById('ds-status');

  var dsHistory = [];
  var dsSending = false;
  var autoCollapsedForChat = false;

  function getKey() {
    try { return window.localStorage.getItem(KEY_STORE) || ''; } catch (e) { return ''; }
  }

  function setKey(k) {
    try {
      if (k) window.localStorage.setItem(KEY_STORE, k); else window.localStorage.removeItem(KEY_STORE);
    } catch (e) {}
  }

  function readChatLog() {
    try {
      var raw = window.localStorage.getItem(CHAT_STORE);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) { return {}; }
  }

  function newChatMessageId() {
    return 'chat-' + todayDay.date + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  function getStoredConversation() {
    var log = readChatLog();
    var arr = log[todayDay.date];
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (m) {
      return m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim();
    }).map(function (m) {
      return {
        id: m.id || newChatMessageId(),
        role: m.role,
        content: m.content,
        createdAt: m.createdAt || new Date().toISOString()
      };
    });
  }

  function saveConversation() {
    try {
      var log = readChatLog();
      log[todayDay.date] = dsHistory.map(function (m) {
        return { id: m.id, role: m.role, content: m.content, createdAt: m.createdAt };
      });
      window.localStorage.setItem(CHAT_STORE, JSON.stringify(log));
    } catch (e) {}
  }

  function renderMarkdown(source) {
    if (!window.marked || !window.DOMPurify) return '';
    try {
      var raw = window.marked.parse(source, { gfm: true, breaks: true });
      return window.DOMPurify.sanitize(raw, {
        ALLOWED_TAGS: ['p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'del', 's', 'ul', 'ol', 'li',
          'blockquote', 'pre', 'code', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
          'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'sup', 'sub', 'span'],
        ALLOWED_ATTR: ['href', 'title', 'colspan', 'rowspan', 'start', 'align', 'class']
      });
    } catch (e) { return ''; }
  }

  function copyText(text, btn) {
    function done() {
      btn.title = '已复制';
      btn.classList.add('copied');
      window.setTimeout(function () {
        btn.title = '复制代码';
        btn.classList.remove('copied');
      }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(); });
    } else {
      fallbackCopy();
    }
    function fallbackCopy() {
      try {
        var area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
        done();
      } catch (e) {}
    }
  }

  function decorateMarkdown(el) {
    el.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (!/^(https?:|mailto:|#|\/|\.?\.?\/|viewer\.html|library\.html|index\.html)/i.test(href)) {
        a.removeAttribute('href');
        return;
      }
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    });
    el.querySelectorAll('table').forEach(function (table) {
      var wrap = document.createElement('div');
      wrap.className = 'ds-table-wrap';
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
    el.querySelectorAll('pre').forEach(function (pre) {
      var wrap = document.createElement('div');
      wrap.className = 'ds-code-wrap';
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(pre);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ds-copy';
      btn.textContent = '复制';
      btn.title = '复制代码';
      btn.addEventListener('click', function () { copyText(pre.innerText, btn); });
      wrap.appendChild(btn);
    });
  }

  function addMessage(role, text, extraClass, messageId) {
    var el = document.createElement('div');
    el.className = 'ds-msg ' + role + (extraClass ? ' ' + extraClass : '');
    var isAssistant = role === 'assistant' && !extraClass;
    if (isAssistant) {
      var html = renderMarkdown(text);
      if (html) {
        el.classList.add('md-rendered');
        var md = document.createElement('div');
        md.className = 'ds-md';
        md.innerHTML = html;
        el.appendChild(md);
        decorateMarkdown(md);
      } else {
        el.textContent = text;
      }
      el.setAttribute('data-note-source', 'chat');
      el.setAttribute('data-note-key', messageId || newChatMessageId());
      el.setAttribute('data-note-title', 'DeepSeek 助教 · Day ' + pad2(todayDay.day) + ' · ' + todayDay.title);
      el.setAttribute('data-note-url', './?date=' + todayDay.date);
    } else {
      el.textContent = text;
    }
    dsMessages.appendChild(el);
    dsMessages.scrollTop = dsMessages.scrollHeight;
    return el;
  }

  function welcomeMessage() {
    var day = todayInfo.day;
    var text = '你好，我是 DeepSeek 助教。当前学习计划是 Day ' + pad2(day.day) + '「' + day.title + '」。可以让我解释出题老师总结里的概念、抽问你、或者一起推演一道题。对话记录保存在本机浏览器；选中我的回复文字，也可以单独高光或加入笔记本。';
    addMessage('assistant', text, '', 'chat-welcome-' + day.date);
  }

  function refreshKeyUI(showSetup) {
    var has = !!getKey();
    if (showSetup) {
      dsSetup.hidden = false;
      dsForm.hidden = true;
      dsKeyInput.value = '';
      dsKeyStatus.textContent = has ? '已保存 API Key（仅本机）。输入新的 Key 可替换。' : '';
      dsSetupClose.hidden = !has;
    } else if (has) {
      dsSetup.hidden = true;
      dsForm.hidden = false;
    } else {
      dsSetup.hidden = false;
      dsForm.hidden = true;
      dsKeyStatus.textContent = '';
      dsSetupClose.hidden = true;
    }
  }

  function openPanel() {
    // On narrow screens the chat panel would sit under the task list.
    // Keep the task window present as a small header while chatting.
    if (window.matchMedia && window.matchMedia('(max-width: 960px)').matches &&
        !taskRoot.classList.contains('is-collapsed')) {
      taskRoot.classList.add('is-collapsed');
      autoCollapsedForChat = true;
      applyTaskCollapse();
    }
    dsPanel.hidden = false;
    document.body.classList.add('chat-open');
    dsBall.setAttribute('aria-expanded', 'true');
    refreshKeyUI(false);
    dsStatus.textContent = '';
    dsStatus.classList.remove('error');
    window.setTimeout(function () {
      if (getKey()) dsInput.focus(); else dsKeyInput.focus();
    }, 30);
  }

  function closePanel() {
    dsPanel.hidden = true;
    document.body.classList.remove('chat-open');
    dsBall.setAttribute('aria-expanded', 'false');
    if (autoCollapsedForChat) {
      taskRoot.classList.remove('is-collapsed');
      autoCollapsedForChat = false;
      applyTaskCollapse();
    }
    dsBall.focus();
  }

  dsBall.addEventListener('click', function () {
    if (dsPanel.hidden) openPanel(); else closePanel();
  });
  dsClose.addEventListener('click', closePanel);
  dsKeyBtn.addEventListener('click', function () { refreshKeyUI(true); dsKeyInput.focus(); });
  dsSetupClose.addEventListener('click', function () { refreshKeyUI(false); if (getKey()) dsInput.focus(); });

  dsKeySave.addEventListener('click', function () {
    var k = dsKeyInput.value.trim();
    if (!k) {
      dsKeyStatus.textContent = '请先输入 API Key。';
      dsKeyInput.focus();
      return;
    }
    setKey(k);
    dsKeyInput.value = '';
    dsKeyStatus.textContent = '';
    refreshKeyUI(false);
    dsStatus.textContent = 'API Key 已保存到本机浏览器。';
    dsStatus.classList.remove('error');
    dsInput.focus();
  });

  dsKeyClear.addEventListener('click', function () {
    setKey('');
    dsKeyInput.value = '';
    dsKeyStatus.textContent = '已清除本机保存的 API Key。';
    refreshKeyUI(true);
    dsKeyStatus.textContent = '已清除本机保存的 API Key。';
    dsStatus.textContent = '';
  });

  dsClearBtn.addEventListener('click', function () {
    if (dsSending) return;
    if (!window.confirm('清空当前日期与 DeepSeek 助教的聊天记录？该日期的聊天高光也会移除；笔记本摘录不受影响。')) return;
    dsHistory = [];
    var log = readChatLog();
    delete log[todayDay.date];
    try { window.localStorage.setItem(CHAT_STORE, JSON.stringify(log)); } catch (e) {}
    dsMessages.innerHTML = '';
    welcomeMessage();
    if (window.StudyTools) {
      if (window.StudyTools.removeChatHighlights) window.StudyTools.removeChatHighlights(todayDay.date);
      if (window.StudyTools.rebuildHighlights) window.StudyTools.rebuildHighlights();
      if (window.StudyTools.hideBubble) window.StudyTools.hideBubble();
    }
    dsStatus.textContent = '';
    dsStatus.classList.remove('error');
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !dsPanel.hidden) closePanel();
  });

  function contextText() {
    function plain(html) {
      var box = document.createElement('div');
      box.innerHTML = html;
      return (box.textContent || '').replace(/\s+/g, ' ').trim();
    }
    var day = todayInfo.day;
    return [
      '日期：' + day.date + '（' + day.weekday + '），Day ' + pad2(day.day) + '，' + day.title,
      '一、出题老师总结：' + plain(day.summary_html),
      '二、PPT 重点：' + plain(day.ppt_html),
      '三、实验报告：' + plain(day.report_html)
    ].join('\n').slice(0, 5000);
  }

  var systemPrompt = '你是我的「网络攻防技术」期末复习助教，按顶流 985 的 90+ 标准帮我。' +
    '请用中文、分点、术语准确；先回答问题，再给可能的考试问法和易错点。' +
    '如果涉及代码或计算，请写出关键步骤和结果，不要只给结论。' +
    '下面的当前学习上下文只是参考资料，可能有 OCR/摘录错误；不确定时明确说不确定并给出判断依据。\n\n' + contextText();

  function trimHistory() {
    if (dsHistory.length > 200) dsHistory = dsHistory.slice(-200);
  }

  function setSending(value) {
    dsSending = value;
    dsSend.disabled = value;
    dsInput.disabled = value;
    dsSend.textContent = value ? '…' : '发送';
  }

  function sendMessage() {
    var text = dsInput.value.trim();
    if (!text || dsSending) return;
    var key = getKey();
    if (!key) {
      refreshKeyUI(true);
      dsKeyInput.focus();
      return;
    }
    dsInput.value = '';
    var userMessage = { id: newChatMessageId(), role: 'user', content: text, createdAt: new Date().toISOString() };
    addMessage('user', text, '', userMessage.id);
    dsHistory.push(userMessage);
    trimHistory();
    saveConversation();
    setSending(true);
    dsStatus.textContent = 'DeepSeek 正在思考…';
    dsStatus.classList.remove('error');
    var typing = addMessage('assistant', 'DeepSeek 正在思考…', 'typing');
    var controller = new AbortController();
    var timer = window.setTimeout(function () { controller.abort(); }, 90000);

    fetch(DS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: [{ role: 'system', content: systemPrompt }].concat(dsHistory.slice(-24).map(function (m) {
          return { role: m.role, content: m.content };
        })),
        temperature: 0.3,
        max_tokens: 1600,
        stream: false
      }),
      signal: controller.signal
    }).then(function (res) {
      return res.text().then(function (raw) {
        var data = null;
        try { data = JSON.parse(raw); } catch (e) {}
        if (!res.ok) {
          var message = data && data.error && data.error.message ? data.error.message : ('HTTP ' + res.status);
          throw new Error(message);
        }
        var answer = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        if (!answer) throw new Error('API 返回中没有回答内容。');
        return answer.trim();
      });
    }).then(function (answer) {
      typing.remove();
      var assistantMessage = { id: newChatMessageId(), role: 'assistant', content: answer, createdAt: new Date().toISOString() };
      dsHistory.push(assistantMessage);
      trimHistory();
      saveConversation();
      addMessage('assistant', answer, '', assistantMessage.id);
      dsStatus.textContent = '';
      dsStatus.classList.remove('error');
    }).catch(function (err) {
      typing.remove();
      dsStatus.textContent = '请求失败：' + (err && err.message ? err.message : '未知错误');
      dsStatus.classList.add('error');
      addMessage('error', '请求没有完成：' + (err && err.message ? err.message : '未知错误') +
        '\n请检查网络、API Key 是否正确、账户是否有余额；也可以在 Key 设置里更换 Key。', 'error');
      if (err && /401|invalid|unauthorized|authenticat/i.test(String(err.message))) {
        refreshKeyUI(true);
      }
    }).finally(function () {
      window.clearTimeout(timer);
      setSending(false);
      dsMessages.scrollTop = dsMessages.scrollHeight;
    });
  }

  dsForm.addEventListener('submit', function (e) {
    e.preventDefault();
    sendMessage();
  });
  dsInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  function restoreConversation() {
    dsHistory = getStoredConversation();
    welcomeMessage();
    dsHistory.forEach(function (m) {
      addMessage(m.role, m.content, '', m.id);
    });
    saveConversation();
    dsMessages.scrollTop = dsMessages.scrollHeight;
  }
  restoreConversation();

  // Make today's schedule available to the page scripts.
  window.DailyWidget = {
    schedule: SCHEDULE,
    dateISO: chinaDateISO,
    pickDay: pickDay,
    getToday: getToday,
    getActiveInfo: getActiveInfo,
    pad2: pad2
  };
})();
