/* ============================================================
   모닝스터디 — 앱 로직
   - 달력 / 학습 상세 / 완료 저장 / 발음 듣기 / .ics 저장
   - PWA 설치 안내 모달 (beforeinstallprompt · 인앱 브라우저 · Android/iOS 수동 안내)
   ============================================================ */
(() => {
  'use strict';

  const DATA_URL = 'data/lessons.json';
  const STORAGE_KEY = 'morning_study_done_v1';
  const ICS_FILENAME = '아침학습_캘린더.ics';

  const $ = (sel, root = document) => root.querySelector(sel);

  /* ---------- 인라인 SVG 아이콘 (동적 렌더링용) ---------- */
  const SVG_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
  const ICONS = {
    check: `${SVG_OPEN}<path d="m5 12.5 4.5 4.5L19 7.5"/></svg>`,
    checkCircle: `${SVG_OPEN}<circle cx="12" cy="12" r="9"/><path d="m8.2 12.3 2.7 2.7 5-5.5"/></svg>`,
    chevronLeft: `${SVG_OPEN}<path d="m14.5 18-6-6 6-6"/></svg>`,
    chevronRight: `${SVG_OPEN}<path d="m9.5 18 6-6-6-6"/></svg>`,
    download: `${SVG_OPEN}<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/></svg>`,
    speaker: `${SVG_OPEN}<path d="M11 5 6.5 9H3.5v6h3L11 19z"/><path d="M14.8 9.2a4 4 0 0 1 0 5.6"/><path d="M17.6 6.6a7.8 7.8 0 0 1 0 10.8"/></svg>`,
    book: `${SVG_OPEN}<path d="M12 6.8C10.4 5.4 8.2 4.8 5 4.8H3v13.4h2c3.2 0 5.4.6 7 2 1.6-1.4 3.8-2 7-2h2V4.8h-2c-3.2 0-5.4.6-7 2z"/><path d="M12 6.8v13.4"/></svg>`,
    chat: `${SVG_OPEN}<path d="M20.5 11.8a8 8 0 0 1-11.6 7.2L4 20.5l1.5-4.6A8 8 0 1 1 20.5 11.8z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg>`,
    warning: `${SVG_OPEN}<path d="M12 4.5 3.5 19.5h17z"/><path d="M12 10v4.2"/><path d="M12 17.2v.1"/></svg>`,
    refresh: `${SVG_OPEN}<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></svg>`,
  };

  /* ---------- 상태 ---------- */
  const state = {
    meta: null,
    lessons: [],
    byDate: new Map(),
    selectedDate: null,
    viewYear: 2026,
    viewMonth: 11, // 0-index (11 = 12월)
    done: {},
  };

  let installPromptEvent = null;
  let toastTimer = null;
  let lastFocusedEl = null;
  let speakingBtn = null;

  /* ---------- 유틸 ---------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const pad2 = (n) => String(n).padStart(2, '0');

  function parseYMD(s) {
    const [y, m, d] = String(s).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function toYMD(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }
  function todayYMD() {
    return toYMD(new Date());
  }
  function formatLongDate(s) {
    const d = parseYMD(s);
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
  }
  function formatShortDate(s) {
    const d = parseYMD(s);
    return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  }

  /* ---------- 완료 상태 저장 ---------- */
  function loadDone() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (err) {
      return {};
    }
  }
  function persistDone() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.done));
    } catch (err) {
      /* 저장공간을 쓸 수 없는 환경(사생활 보호 모드 등)에서는 조용히 무시 */
    }
  }

  /* ---------- 토스트 ---------- */
  function showToast(message) {
    const el = $('#toast');
    if (!el) return;
    el.innerHTML = `${ICONS.checkCircle}<span>${esc(message)}</span>`;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2800);
  }

  /* ---------- 달력 렌더링 ---------- */
  function renderSummary() {
    const el = $('#calSummary');
    if (!el) return;
    const regular = state.lessons.filter((l) => !l.isPreview);
    const vocab = regular.reduce((n, l) => n + (Array.isArray(l.vocab) ? l.vocab.length : 0), 0);
    const eng = regular.reduce((n, l) => n + (Array.isArray(l.english) ? l.english.length : 0), 0);
    el.textContent = `정기 학습 ${regular.length}일 · 어휘 ${vocab}개 · 영어 ${eng}문장`;
  }

  function renderCalendar() {
    const grid = $('#calendarGrid');
    const title = $('#calendarTitle');
    if (!grid || !title) return;

    const { viewYear, viewMonth } = state;
    title.textContent = `${viewYear}년 ${viewMonth + 1}월`;

    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const today = todayYMD();

    let html = '';
    for (let i = 0; i < firstDay; i++) {
      html += '<span class="cal-cell-blank" aria-hidden="true"></span>';
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(day)}`;
      const lesson = state.byDate.get(dateStr);
      const isToday = dateStr === today;

      if (!lesson) {
        html += `<span class="cal-day is-plain${isToday ? ' is-today' : ''}" aria-hidden="true"><span class="day-num">${day}</span></span>`;
        continue;
      }

      const isSelected = dateStr === state.selectedDate;
      const isDone = !!state.done[dateStr];
      const cls = [
        'cal-day',
        'has-lesson',
        lesson.isPreview ? 'is-preview' : 'is-regular',
        isSelected ? 'selected' : '',
        isDone ? 'is-done' : '',
        isToday ? 'is-today' : '',
      ].filter(Boolean).join(' ');
      const badge = lesson.isPreview ? '예시' : '학습';
      const kind = lesson.isPreview ? '미리보기' : '정기 학습';
      const aria = `${viewMonth + 1}월 ${day}일, ${kind} · ${lesson.topic}${isDone ? ', 학습 완료' : ''}`;

      html += `<button type="button" class="${cls}" data-date="${dateStr}" aria-pressed="${isSelected}" aria-label="${esc(aria)}">`
        + `<span class="day-num">${day}</span>`
        + `<span class="day-badge">${badge}</span>`
        + (isDone ? `<span class="day-check" aria-hidden="true">${ICONS.check}</span>` : '')
        + '</button>';
    }

    grid.innerHTML = html;
    renderSummary();
  }

  /* ---------- 학습 상세 렌더링 ---------- */
  function renderDetail() {
    const card = $('#detailCard');
    if (!card) return;
    const lesson = state.byDate.get(state.selectedDate);
    if (!lesson) {
      card.innerHTML = '<p class="detail-empty">표시할 학습이 없어요.</p>';
      return;
    }
    const isDone = !!state.done[lesson.date];
    const idx = state.lessons.findIndex((l) => l.date === lesson.date);
    const prev = idx > 0 ? state.lessons[idx - 1] : null;
    const next = idx >= 0 && idx < state.lessons.length - 1 ? state.lessons[idx + 1] : null;

    const badgeText = lesson.isPreview ? '미리보기' : '정기 학습';
    const badgeClass = lesson.isPreview ? 'badge badge-preview' : 'badge badge-regular';
    const subtitle = [lesson.tag, lesson.topic].filter(Boolean).join(' · ');

    const vocab = Array.isArray(lesson.vocab) ? lesson.vocab : [];
    const english = Array.isArray(lesson.english) ? lesson.english : [];

    const vocabHtml = vocab.map((v) => `
      <li class="vocab-item">
        <p class="vocab-word">${esc(v.word)}${v.hanja ? ` <span class="vocab-hanja-word">(${esc(v.hanja)})</span>` : ''}</p>
        <p class="vocab-hanja">${esc(v.hanjaBreak)}</p>
        <p class="vocab-meaning">${esc(v.meaning)}</p>
        <p class="vocab-example"><span class="example-label">예문:</span> ${esc(v.example)}</p>
      </li>`).join('');

    const engHtml = english.map((e) => `
      <li class="eng-item">
        <div class="eng-text">
          <p class="eng-en" lang="en">${esc(e.en)}</p>
          <p class="eng-pron">${esc(e.pron)}</p>
          <p class="eng-ko">${esc(e.ko)}</p>
        </div>
        <button type="button" class="speak-btn" data-say="${esc(e.en)}" aria-label="${esc(e.en)} 발음 듣기">
          ${ICONS.speaker}<span>발음 듣기</span>
        </button>
      </li>`).join('');

    const prevBtn = prev
      ? `<button type="button" class="btn btn-outline nav-btn prev" id="prevLessonBtn" data-date="${prev.date}">${ICONS.chevronLeft}<span class="nav-text"><small>이전 학습</small><strong>${formatShortDate(prev.date)}</strong></span></button>`
      : `<button type="button" class="btn btn-outline nav-btn prev" id="prevLessonBtn" disabled>${ICONS.chevronLeft}<span class="nav-text"><small>이전 학습</small><strong>없음</strong></span></button>`;
    const nextBtn = next
      ? `<button type="button" class="btn btn-outline nav-btn next" id="nextLessonBtn" data-date="${next.date}"><span class="nav-text"><small>다음 학습</small><strong>${formatShortDate(next.date)}</strong></span>${ICONS.chevronRight}</button>`
      : `<button type="button" class="btn btn-outline nav-btn next" id="nextLessonBtn" disabled><span class="nav-text"><small>다음 학습</small><strong>없음</strong></span>${ICONS.chevronRight}</button>`;

    card.innerHTML = `
      <div class="detail-head">
        <div class="detail-title-row">
          <h2 class="detail-date" id="detailDate">${formatLongDate(lesson.date)}</h2>
          <span class="${badgeClass}">${badgeText}</span>
        </div>
        <div class="detail-meta-row">
          <p class="detail-topic">${esc(subtitle)}</p>
          <button id="completeBtn" class="complete-btn${isDone ? ' is-done' : ''}" type="button" aria-pressed="${isDone}" aria-label="오늘 학습 완료 표시 ${isDone ? '해제' : '하기'}">
            ${ICONS.checkCircle}<span>오늘 학습 완료</span>
          </button>
        </div>
      </div>

      <section class="detail-section" aria-labelledby="vocabTitle">
        <h3 class="section-title" id="vocabTitle">${ICONS.book}<span>고급 어휘 ${vocab.length}가지</span></h3>
        <ul class="vocab-list">${vocabHtml}</ul>
      </section>

      <section class="detail-section" aria-labelledby="engTitle">
        <h3 class="section-title" id="engTitle">${ICONS.chat}<span>미국 영어 회화 ${english.length}문장</span></h3>
        <ul class="eng-list">${engHtml}</ul>
      </section>

      <nav class="detail-nav" aria-label="학습 날짜 이동">
        ${prevBtn}
        ${nextBtn}
      </nav>
    `;
  }

  /* ---------- 날짜 선택 ---------- */
  function selectDate(dateStr, opts = {}) {
    if (!state.byDate.has(dateStr)) return;
    state.selectedDate = dateStr;
    const d = parseYMD(dateStr);
    state.viewYear = d.getFullYear();
    state.viewMonth = d.getMonth();

    if (opts.updateHash !== false) {
      const hash = `#${dateStr}`;
      if (location.hash !== hash) {
        try {
          history.replaceState(null, '', hash);
        } catch (err) {
          location.hash = dateStr;
        }
      }
    }

    renderCalendar();
    renderDetail();

    if (opts.scroll && window.matchMedia('(max-width: 900px)').matches) {
      const detail = $('#detailCard');
      if (detail) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function shiftMonth(delta) {
    const d = new Date(state.viewYear, state.viewMonth + delta, 1);
    state.viewYear = d.getFullYear();
    state.viewMonth = d.getMonth();
    renderCalendar();
  }

  /* ---------- 오늘 학습 완료 토글 ---------- */
  function toggleDone() {
    const date = state.selectedDate;
    if (!date || !state.byDate.has(date)) return;
    if (state.done[date]) {
      delete state.done[date];
      showToast('완료 표시를 해제했어요.');
    } else {
      state.done[date] = true;
      showToast('오늘 학습을 완료했어요.');
    }
    persistDone();
    renderCalendar();
    renderDetail();
    const btn = $('#completeBtn');
    if (btn) btn.focus({ preventScroll: true });
  }

  /* ---------- 발음 듣기 (Web Speech API) ---------- */
  function stopSpeaking() {
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (err) { /* ignore */ }
    }
    if (speakingBtn) {
      speakingBtn.classList.remove('is-speaking');
      speakingBtn = null;
    }
  }

  function speakText(text, btn) {
    if (!('speechSynthesis' in window) || typeof window.SpeechSynthesisUtterance === 'undefined') {
      showToast('이 브라우저에서는 발음 듣기를 지원하지 않아요.');
      return;
    }
    try {
      stopSpeaking();
      const utter = new window.SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      utter.rate = 0.92;
      utter.pitch = 1;

      const voices = typeof window.speechSynthesis.getVoices === 'function' ? window.speechSynthesis.getVoices() : [];
      const voice = voices.find((v) => /^en[-_]us$/i.test(v.lang || '')) || voices.find((v) => /^en/i.test(v.lang || ''));
      if (voice) utter.voice = voice;

      const clear = () => {
        if (speakingBtn === btn) {
          btn.classList.remove('is-speaking');
          speakingBtn = null;
        }
      };
      utter.onend = clear;
      utter.onerror = clear;

      speakingBtn = btn;
      btn.classList.add('is-speaking');
      window.speechSynthesis.speak(utter);

      // 일부 환경에서 onend 이벤트가 오지 않을 때를 위한 안전 해제
      const fallbackMs = Math.max(2500, String(text).length * 110);
      setTimeout(clear, fallbackMs);
    } catch (err) {
      showToast('발음 듣기를 시작하지 못했어요.');
    }
  }

  /* ---------- .ics 생성 및 다운로드 ---------- */
  function icsEscapeText(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r\n|\r|\n/g, '\\n');
  }

  // RFC 5545 line folding: 75 옥텟 제한, 이어지는 줄은 공백(1옥텟)으로 시작
  function foldICSLine(line) {
    const enc = new TextEncoder();
    const chunks = [];
    let current = '';
    let bytes = 0;
    let limit = 75;
    for (const ch of line) {
      const size = enc.encode(ch).length;
      if (bytes + size > limit && current.length > 0) {
        chunks.push(current);
        current = '';
        bytes = 0;
        limit = 74;
      }
      current += ch;
      bytes += size;
    }
    chunks.push(current);
    return chunks.join('\r\n ');
  }

  function buildICS() {
    const now = new Date();
    const dtstamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}`
      + `T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//MorningStudy//KOR//EN',
      'CALSCALE:GREGORIAN',
    ];

    for (const lesson of state.lessons) {
      const ymd = lesson.date.replace(/-/g, '');
      const [y, m, d] = lesson.date.split('-').map(Number);
      const vocab = Array.isArray(lesson.vocab) ? lesson.vocab : [];
      const english = Array.isArray(lesson.english) ? lesson.english : [];
      const words = vocab.map((v) => v.word).join('·');
      const summary = lesson.isPreview ? `[미리보기] 아침학습 · ${words}` : `아침학습 · ${words}`;

      const descLines = [`${y}년 ${m}월 ${d}일 아침학습`, `${lesson.tag} · ${lesson.topic}`, '', '고급 어휘'];
      vocab.forEach((v, i) => {
        descLines.push(v.hanja ? `${v.word}(${v.hanja})` : v.word);
        descLines.push(v.hanjaBreak);
        descLines.push(v.meaning);
        descLines.push(`예문: ${v.example}`);
        if (i < vocab.length - 1) descLines.push('');
      });
      descLines.push('', '미국 영어 회화');
      english.forEach((e, i) => {
        descLines.push(e.en);
        descLines.push(e.pron);
        descLines.push(e.ko);
        if (i < english.length - 1) descLines.push('');
      });

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:morning-study-${ymd}@morning-study.jinsoo-ai.github.io`);
      lines.push(`DTSTAMP:${dtstamp}`);
      lines.push(`DTSTART;TZID=Asia/Seoul:${ymd}T070000`);
      lines.push(`DTEND;TZID=Asia/Seoul:${ymd}T071000`);
      lines.push(`SUMMARY:${icsEscapeText(summary)}`);
      lines.push(`DESCRIPTION:${icsEscapeText(descLines.join('\n'))}`);
      lines.push('TRANSP:TRANSPARENT');
      lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');
    return lines.map(foldICSLine).join('\r\n') + '\r\n';
  }

  function downloadICS() {
    if (!state.lessons.length) {
      showToast('저장할 학습이 아직 없어요.');
      return;
    }
    try {
      const blob = new Blob([buildICS()], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = ICS_FILENAME;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast(`${ICS_FILENAME} 파일을 저장했어요.`);
    } catch (err) {
      showToast('달력 파일을 만들지 못했어요.');
    }
  }

  /* ---------- 공유·링크 복사 ---------- */
  function shareUrl() {
    return `${location.origin}${location.pathname}`;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (err) { /* 아래 대체 방법 시도 */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (err) {
      return false;
    }
  }

  async function shareApp() {
    const url = shareUrl();
    const payload = {
      title: '모닝스터디',
      text: '매일 아침 7시 · 품격 있는 한국어 어휘 3개와 미국 영어 3문장',
      url,
    };
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share(payload);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    const ok = await copyText(url);
    showToast(ok ? '공유 기능을 지원하지 않아 링크를 복사했어요.' : '이 브라우저에서는 공유를 지원하지 않아요.');
  }

  async function copyLink() {
    const ok = await copyText(shareUrl());
    showToast(ok ? '링크를 복사했어요.' : '복사하지 못했어요. 주소창의 링크를 복사해 주세요.');
  }

  /* ---------- PWA 설치 경험 ---------- */
  const IN_APP_RE = /kakaotalk|kakaostory|naver\(inapp|instagram|fbav|fban|line\/|daumapps|everytime|bandapp|snapchat|tiktok|musical_ly|; wv\)/i;

  function isInAppBrowser() {
    return IN_APP_RE.test(navigator.userAgent || '');
  }

  function detectPlatform() {
    const ua = navigator.userAgent || '';
    if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
    if (/android/i.test(ua)) return 'android';
    if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return 'ios';
    return 'android';
  }

  function isStandalone() {
    try {
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    } catch (err) { /* ignore */ }
    return window.navigator.standalone === true;
  }

  function updateInstallUI() {
    const btn = $('#installBtn');
    if (!btn) return;
    const installed = isStandalone();
    if (installed) {
      if (btn.dataset.installed !== 'true') {
        btn.dataset.installed = 'true';
        btn.classList.add('is-installed');
        btn.innerHTML = `${ICONS.checkCircle}<span id="installBtnLabel">설치됨</span>`;
        btn.setAttribute('aria-label', '앱이 설치되어 실행 중입니다');
      }
    } else if (btn.dataset.installed === 'true') {
      delete btn.dataset.installed;
      btn.classList.remove('is-installed');
      btn.innerHTML = `${ICONS.download}<span id="installBtnLabel">앱 설치</span>`;
      btn.removeAttribute('aria-label');
    }

    const promptWrap = $('#installPromptWrap');
    if (promptWrap) promptWrap.hidden = !(installPromptEvent && !isInAppBrowser());
    const notice = $('#inappNotice');
    if (notice) notice.hidden = !isInAppBrowser();
  }

  function setPlatform(platform) {
    const isIos = platform === 'ios';
    const tabAndroid = $('#tabAndroid');
    const tabIos = $('#tabIos');
    const androidPanel = $('#androidSteps');
    const iosPanel = $('#iosSteps');
    if (!tabAndroid || !tabIos || !androidPanel || !iosPanel) return;
    tabAndroid.classList.toggle('is-active', !isIos);
    tabIos.classList.toggle('is-active', isIos);
    tabAndroid.setAttribute('aria-selected', String(!isIos));
    tabIos.setAttribute('aria-selected', String(isIos));
    tabAndroid.tabIndex = isIos ? -1 : 0;
    tabIos.tabIndex = isIos ? 0 : -1;
    androidPanel.hidden = isIos;
    iosPanel.hidden = !isIos;
  }

  function openInstallModal() {
    const modal = $('#installModal');
    if (!modal) return;
    lastFocusedEl = document.activeElement;
    setPlatform(detectPlatform());
    updateInstallUI();
    modal.hidden = false;
    document.body.classList.add('modal-open');
    const closeBtn = modal.querySelector('.modal-close');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }

  function closeInstallModal() {
    const modal = $('#installModal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove('modal-open');
    if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
      lastFocusedEl.focus({ preventScroll: true });
    }
  }

  async function handleInstallNow() {
    if (!installPromptEvent) {
      showToast('설치 버튼을 지금 사용할 수 없어요. 아래 안내를 따라 주세요.');
      return;
    }
    const ev = installPromptEvent;
    installPromptEvent = null;
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      if (choice && choice.outcome === 'accepted') {
        showToast('설치를 시작했어요. 홈 화면의 모닝스터디를 열어 보세요.');
        closeInstallModal();
      } else {
        showToast('설치를 취소했어요. 아래 안내로도 직접 추가할 수 있어요.');
      }
    } catch (err) {
      showToast('설치 창을 열지 못했어요. 아래 안내를 따라 주세요.');
    }
    updateInstallUI();
  }

  /* ---------- 모달 포커스 트랩 ---------- */
  function trapModalFocus(ev) {
    const modal = $('#installModal');
    if (!modal || modal.hidden || ev.key !== 'Tab') return;
    const focusables = Array.from(modal.querySelectorAll(
      'button:not([disabled]):not([hidden]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    )).filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (ev.shiftKey && document.activeElement === first) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  }

  /* ---------- 데이터 로드 ---------- */
  async function loadData() {
    const card = $('#detailCard');
    if (card) {
      card.innerHTML = '<div class="detail-loading"><span class="spinner" aria-hidden="true"></span><p>학습을 불러오는 중…</p></div>';
    }
    try {
      const res = await fetch(DATA_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || !Array.isArray(data.lessons) || !data.lessons.length) {
        throw new Error('학습 데이터가 비어 있어요.');
      }

      state.meta = data.meta || {};
      state.lessons = data.lessons
        .filter((l) => l && typeof l.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(l.date))
        .slice()
        .sort((a, b) => a.date.localeCompare(b.date));
      state.byDate = new Map(state.lessons.map((l) => [l.date, l]));
      state.done = loadDone();

      if (!state.lessons.length) throw new Error('학습 데이터가 비어 있어요.');

      const hashDate = decodeURIComponent(location.hash.replace(/^#/, ''));
      const latest = state.lessons[state.lessons.length - 1].date;
      const initial = state.byDate.has(hashDate) ? hashDate : latest;
      state.selectedDate = null;
      selectDate(initial, { updateHash: false });
    } catch (err) {
      renderSummary();
      if (card) {
        card.innerHTML = `
          <div class="detail-error">
            ${ICONS.warning}
            <p>학습 데이터를 불러오지 못했어요.<br>연결을 확인하고 다시 시도해 주세요.</p>
            <button type="button" class="btn btn-outline" id="retryBtn">${ICONS.refresh}<span>다시 시도</span></button>
          </div>`;
      }
    }
  }

  /* ---------- 이벤트 연결 ---------- */
  function bindEvents() {
    const grid = $('#calendarGrid');
    if (grid) {
      grid.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-date]');
        if (!btn) return;
        selectDate(btn.dataset.date, { updateHash: true, scroll: true });
      });
    }

    const prevMonth = $('#prevMonth');
    const nextMonth = $('#nextMonth');
    if (prevMonth) prevMonth.addEventListener('click', () => shiftMonth(-1));
    if (nextMonth) nextMonth.addEventListener('click', () => shiftMonth(1));

    const recentBtn = $('#recentBtn');
    if (recentBtn) {
      recentBtn.addEventListener('click', () => {
        if (!state.lessons.length) return;
        const latest = state.lessons[state.lessons.length - 1].date;
        selectDate(latest, { updateHash: true, scroll: true });
      });
    }

    const icsBtn = $('#icsBtn');
    if (icsBtn) icsBtn.addEventListener('click', downloadICS);

    const shareBtn = $('#shareBtn');
    if (shareBtn) shareBtn.addEventListener('click', shareApp);

    const installBtn = $('#installBtn');
    if (installBtn) {
      installBtn.addEventListener('click', () => {
        if (isStandalone()) {
          showToast('이미 앱으로 설치되어 실행 중이에요.');
          return;
        }
        openInstallModal();
      });
    }

    const detail = $('#detailCard');
    if (detail) {
      detail.addEventListener('click', (ev) => {
        const completeBtn = ev.target.closest('#completeBtn');
        if (completeBtn) {
          toggleDone();
          return;
        }
        const speakBtn = ev.target.closest('.speak-btn');
        if (speakBtn) {
          speakText(speakBtn.dataset.say || '', speakBtn);
          return;
        }
        const navBtn = ev.target.closest('.nav-btn[data-date]');
        if (navBtn) {
          selectDate(navBtn.dataset.date, { updateHash: true });
          const cardTop = $('#detailCard');
          if (cardTop && window.matchMedia('(max-width: 900px)').matches) {
            cardTop.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }
        const retry = ev.target.closest('#retryBtn');
        if (retry) loadData();
      });
    }

    // 모달
    const modal = $('#installModal');
    if (modal) {
      modal.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-close-modal]')) closeInstallModal();
      });
      const installNowBtn = $('#installNowBtn');
      if (installNowBtn) installNowBtn.addEventListener('click', handleInstallNow);
      const tabAndroid = $('#tabAndroid');
      const tabIos = $('#tabIos');
      if (tabAndroid) tabAndroid.addEventListener('click', () => setPlatform('android'));
      if (tabIos) tabIos.addEventListener('click', () => setPlatform('ios'));
      const copyLinkBtn = $('#copyLinkBtn');
      if (copyLinkBtn) copyLinkBtn.addEventListener('click', copyLink);
      const modalShareBtn = $('#modalShareBtn');
      if (modalShareBtn) modalShareBtn.addEventListener('click', shareApp);
    }

    document.addEventListener('keydown', (ev) => {
      const modal = $('#installModal');
      if (modal && !modal.hidden) {
        if (ev.key === 'Escape') {
          closeInstallModal();
          return;
        }
        trapModalFocus(ev);
      }
    });

    window.addEventListener('hashchange', () => {
      const date = decodeURIComponent(location.hash.replace(/^#/, ''));
      if (state.byDate.has(date) && date !== state.selectedDate) {
        selectDate(date, { updateHash: false });
      }
    });

    // beforeinstallprompt / appinstalled
    window.addEventListener('beforeinstallprompt', (ev) => {
      ev.preventDefault();
      installPromptEvent = ev;
      updateInstallUI();
    });
    window.addEventListener('appinstalled', () => {
      installPromptEvent = null;
      updateInstallUI();
      showToast('모닝스터디가 홈 화면에 설치되었어요.');
    });

    // standalone 전환 감지
    try {
      const mq = window.matchMedia('(display-mode: standalone)');
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', updateInstallUI);
      else if (typeof mq.addListener === 'function') mq.addListener(updateInstallUI);
    } catch (err) { /* ignore */ }

    // 페이지를 떠날 때 발음 중지
    window.addEventListener('pagehide', stopSpeaking);
  }

  /* ---------- 서비스워커 등록 ---------- */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('서비스워커를 등록하지 못했어요:', err);
      });
    });
  }

  function init() {
    bindEvents();
    updateInstallUI();
    registerServiceWorker();
    loadData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
