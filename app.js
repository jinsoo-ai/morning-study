/* ============================================================
   모닝스터디 — 앱 로직
   - 달력 / 학습 상세 / 완료 저장 / 발음 듣기 / .ics 저장
   - 실전 미국 생활 회화: 말풍선 대화 · 1.0x/0.8x 듣기 · 전체 연속 듣기
   - 1단계 무료 발음 연습: 녹음 + Web Speech STT 단어 Diff + 비교 듣기
   - 2단계 Azure Speech: 16kHz mono PCM WAV 변환 · Edge Function 채점 · 음소 IPA
   - PWA 설치 안내 모달 (beforeinstallprompt · 인앱 브라우저 · Android/iOS 수동 안내)
   ============================================================ */
(() => {
  'use strict';

  const DATA_URL = 'data/lessons.json';
  const STORAGE_KEY = 'morning_study_done_v1';
  const ICS_FILENAME = '아침학습_캘린더.ics';
  const PRACTICE_MAX_MS = 28000;
  const AZURE_MAX_DURATION_SEC = 29.8;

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
    mic: `${SVG_OPEN}<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><path d="M12 18v2.5"/><path d="M8.5 20.5h7"/></svg>`,
    stop: `${SVG_OPEN}<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/></svg>`,
    play: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true" focusable="false"><path d="M8 5.2v13.6L19 12z"/></svg>',
    eyeOff: `${SVG_OPEN}<path d="m3.5 3.5 17 17"/><path d="M10.6 6.2A10.7 10.7 0 0 1 12 6c4.7 0 8 4.2 9 6-.4.7-1.4 2.2-2.9 3.6"/><path d="M6.6 7.7C4.9 9 4 10.7 3 12c1 1.8 4.3 6 9 6 1.2 0 2.3-.2 3.3-.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>`,
    eye: `${SVG_OPEN}<path d="M3 12c1-1.8 4.3-6 9-6s8 4.2 9 6c-1 1.8-4.3 6-9 6s-8-4.2-9-6z"/><circle cx="12" cy="12" r="3"/></svg>`,
    info: `${SVG_OPEN}<circle cx="12" cy="12" r="9"/><path d="M12 10.5v5.5"/><path d="M12 7.5h.01"/></svg>`,
    barChart: `${SVG_OPEN}<path d="M5 19.5V11"/><path d="M12 19.5V4.5"/><path d="M19 19.5v-6"/><path d="M3.5 19.5h17"/></svg>`,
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
    activeTab: 'expressions',
    dialogueRate: 1,
    dialoguePlaying: false,
  };

  let practice = null;
  let installPromptEvent = null;
  let toastTimer = null;
  let lastFocusedEl = null;
  let speakingBtn = null;
  let dialoguePlayToken = 0;

  /* ---------- 유틸 ---------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const pad2 = (n) => String(n).padStart(2, '0');
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const formatRate = (rate) => Number(rate).toFixed(1);
  const firstDefined = (...values) => {
    for (const value of values) {
      if (value !== undefined && value !== null) return value;
    }
    return undefined;
  };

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

  function currentLesson() {
    return state.byDate.get(state.selectedDate) || null;
  }

  function getAppConfig() {
    const cfg = (typeof window !== 'undefined' && window.MORNING_STUDY_CONFIG) || {};
    return {
      apiUrl: typeof cfg.pronunciationApiUrl === 'string' ? cfg.pronunciationApiUrl.trim() : '',
      anonKey: typeof cfg.anonKey === 'string' ? cfg.anonKey.trim() : '',
    };
  }
  function azureConfigured() {
    return !!getAppConfig().apiUrl;
  }

  function ttsSupported() {
    return 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';
  }

  function getSpeechRecognitionCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }
  function hasSpeechRecognition() {
    return !!getSpeechRecognitionCtor();
  }

  function recordingSupported() {
    return !!(navigator.mediaDevices
      && typeof navigator.mediaDevices.getUserMedia === 'function'
      && typeof window.MediaRecorder !== 'undefined');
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

  /* ---------- 실전 회화 UI ---------- */
  function buildDialogueTurnHtml(turn, index, rate) {
    if (!turn || typeof turn !== 'object') return '';
    const role = turn.role === 'me' ? 'me' : 'other';
    const textbook = turn.textbook ? String(turn.textbook) : '';
    const realUsNote = turn.realUsNote ? String(turn.realUsNote) : '';
    const speaker = turn.speaker || (role === 'me' ? '나' : '상대');
    const tip = turn.tip || '';
    return `
      <article class="turn turn-${role}" data-turn-index="${index}">
        <div class="turn-meta">
          <span class="turn-speaker">${esc(speaker)}</span>
          ${role === 'me' ? '<span class="turn-me-tag">내 대사</span>' : ''}
        </div>
        <div class="turn-bubble">
          <p class="turn-en" lang="en">${esc(turn.en)}</p>
          <p class="turn-pron">${esc(turn.pron)}</p>
          <p class="turn-ko">${esc(turn.ko)}</p>
        </div>
        <div class="turn-actions">
          <button type="button" class="turn-listen-btn" data-turn-say="${index}" aria-label="${esc(speaker)} 대사 듣기. ${esc(turn.en)}">
            ${ICONS.speaker}<span>듣기</span><small class="turn-rate-tag">${formatRate(rate)}x</small>
          </button>
          ${role === 'me' ? `<button type="button" class="turn-practice-btn" data-practice-turn="${index}" aria-pressed="false">${ICONS.mic}<span>이 대사 연습</span></button>` : ''}
        </div>
        <details class="turn-tips">
          <summary>
            ${textbook ? '<span class="tip-chip tip-chip-compare">교과서 vs 미국 현지</span>' : ''}
            <span class="tip-chip">연음 팁</span>
          </summary>
          <div class="turn-tip-body">
            ${textbook ? `<div class="compare-box">
              <div class="compare-row"><span class="compare-tag">교과서</span><p lang="en">${esc(textbook)}</p></div>
              <div class="compare-row compare-real"><span class="compare-tag">미국 현지</span><p lang="en">${esc(turn.en)}</p></div>
            </div>` : ''}
            ${realUsNote ? `<p class="real-note"><span class="note-label">현지 포인트</span>${esc(realUsNote)}</p>` : ''}
            ${tip ? `<p class="pron-tip"><span class="note-label">연음·강세</span>${esc(tip)}</p>` : ''}
          </div>
        </details>
      </article>`;
  }

  function buildPracticeHtml(lesson, p) {
    const dialogue = Array.isArray(lesson.dialogue) ? lesson.dialogue : [];
    const meTurns = dialogue
      .map((turn, index) => ({ turn, index }))
      .filter((item) => item.turn && item.turn.role === 'me');
    if (!p || p.turnIndex == null || !meTurns.length) return '';

    const activeTurn = dialogue[p.turnIndex] || meTurns[0].turn;
    const chips = meTurns.map((item, order) => {
      const on = item.index === p.turnIndex;
      return `<button type="button" class="practice-turn-chip${on ? ' is-active' : ''}" data-pick-turn="${item.index}" aria-pressed="${on}">내 대사 ${order + 1}</button>`;
    }).join('');

    return `
      <section class="practice-card" id="practiceCard" aria-label="1단계 무료 발음 연습">
        <div class="practice-head">
          <div class="practice-title-wrap">
            <h4 class="practice-title">${ICONS.mic}<span>발음 연습 · 무료 1단계</span></h4>
            <p class="practice-sub">내 대사를 따라 말하면 단어별 차이와 녹음을 바로 확인할 수 있어요.</p>
          </div>
          <span class="mode-badge" id="practiceModeBadge">1단계 무료</span>
        </div>
        <div class="api-status" id="apiStatusBadge" role="status"></div>

        <div class="practice-picker" role="group" aria-label="연습할 내 대사 선택">
          <span class="picker-label">연습할 대사</span>
          ${chips}
        </div>

        <div class="practice-target" id="practiceTarget">
          <div class="target-head">
            <span class="target-label">연습할 문장</span>
            <button type="button" class="blind-btn" id="blindToggleBtn" aria-pressed="false">${ICONS.eyeOff}<span>원문 가리고 연습</span></button>
          </div>
          <div class="target-en-wrap">
            <p class="target-en" id="targetEn" lang="en">${esc(activeTurn.en)}</p>
            <div class="blind-cover" id="blindCover" hidden>원문을 가렸어요. 기억해서 말한 뒤 ‘원문 보기’로 확인해 보세요.</div>
          </div>
          <p class="target-pron" id="targetPron">${esc(activeTurn.pron)}</p>
          <p class="target-ko" id="targetKo">${esc(activeTurn.ko)}</p>
        </div>

        <div class="record-row">
          <button type="button" class="btn btn-primary record-btn" id="recordBtn">${ICONS.mic}<span>따라 말하기</span></button>
          <button type="button" class="btn btn-outline record-stop-btn" id="recordStopBtn" hidden>${ICONS.stop}<span>중지하고 채점</span></button>
          <span class="record-hint">최대 28초 · 마이크 권한 필요</span>
        </div>

        <div class="stt-notice" id="sttNotice" hidden>${ICONS.info}<span>이 브라우저는 음성 인식이 제한돼요. Chrome에서는 단어 채점이 열리고, 지금은 녹음·비교 듣기와 원문 가리고 연습을 쓸 수 있어요.</span></div>

        <div class="record-live" id="recordLive" hidden role="status">
          <div class="live-head"><span class="live-dot" aria-hidden="true"></span><span class="live-label" id="liveLabel">듣는 중…</span></div>
          <p class="live-transcript" id="liveTranscript"></p>
        </div>

        <div class="practice-result" id="practiceResult" aria-live="polite">
          <div id="stageOneResult"></div>
          <div id="azureResult"></div>
        </div>

        <div class="compare-listen" id="compareListen" hidden>
          <button type="button" class="compare-listen-btn" id="playMineBtn" aria-pressed="false">${ICONS.play}<span>내 목소리 다시 듣기</span></button>
          <button type="button" class="compare-listen-btn" id="playNativeBtn">${ICONS.speaker}<span>원어민 발음 듣기</span></button>
          <audio id="practiceAudio" preload="none"></audio>
        </div>
      </section>`;
  }

  function buildDetailHtml(lesson) {
    const isDone = !!state.done[lesson.date];
    const idx = state.lessons.findIndex((l) => l.date === lesson.date);
    const prev = idx > 0 ? state.lessons[idx - 1] : null;
    const next = idx >= 0 && idx < state.lessons.length - 1 ? state.lessons[idx + 1] : null;

    const badgeText = lesson.isPreview ? '미리보기' : '정기 학습';
    const badgeClass = lesson.isPreview ? 'badge badge-preview' : 'badge badge-regular';
    const subtitle = [lesson.tag, lesson.topic].filter(Boolean).join(' · ');

    const vocab = Array.isArray(lesson.vocab) ? lesson.vocab : [];
    const english = Array.isArray(lesson.english) ? lesson.english : [];
    const dialogue = Array.isArray(lesson.dialogue) ? lesson.dialogue : [];
    const hasDialogue = dialogue.length > 0;
    const activeTab = (state.activeTab === 'dialogue' && hasDialogue) ? 'dialogue' : 'expressions';
    state.activeTab = activeTab;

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

    const tabsHtml = hasDialogue ? `
      <div class="detail-tabs" role="tablist" aria-label="학습 내용 보기">
        <button type="button" class="detail-tab${activeTab === 'expressions' ? ' is-active' : ''}" id="tabExpressions" role="tab" aria-selected="${activeTab === 'expressions'}" aria-controls="panelExpressions" tabindex="${activeTab === 'expressions' ? '0' : '-1'}" data-tab="expressions">
          ${ICONS.book}<span>오늘의 표현</span>
        </button>
        <button type="button" class="detail-tab${activeTab === 'dialogue' ? ' is-active' : ''}" id="tabDialogue" role="tab" aria-selected="${activeTab === 'dialogue'}" aria-controls="panelDialogue" tabindex="${activeTab === 'dialogue' ? '0' : '-1'}" data-tab="dialogue">
          ${ICONS.chat}<span>실전 회화 연습</span><span class="tab-count">${dialogue.length}턴</span>
        </button>
      </div>` : '';

    const dialogueTurnsHtml = hasDialogue
      ? dialogue.map((turn, i) => buildDialogueTurnHtml(turn, i, state.dialogueRate)).join('')
      : '';

    const dialoguePanelHtml = hasDialogue ? `
      <section id="panelDialogue" class="detail-panel" role="tabpanel" aria-labelledby="tabDialogue"${activeTab === 'dialogue' ? '' : ' hidden'}>
        <div class="dialogue-head">
          <h3 class="section-title" id="dialogueTitle">${ICONS.chat}<span>실전 미국 생활 영어</span></h3>
          <p class="dialogue-sub">${esc(lesson.topic || '실전 회화')} · ${dialogue.length}턴 · 실제 미국인 말투와 연음을 그대로</p>
        </div>
        <div class="dialogue-toolbar" aria-label="대화 듣기 도구">
          <div class="rate-group" role="group" aria-label="듣기 속도">
            <span class="rate-label">속도</span>
            <button type="button" class="rate-btn" data-rate="1" aria-pressed="false">1.0x</button>
            <button type="button" class="rate-btn" data-rate="0.8" aria-pressed="false">0.8x 느리게</button>
          </div>
          <div class="dialogue-play-controls">
            <button type="button" class="btn btn-primary dialogue-play-btn" id="dialoguePlayBtn">${ICONS.play}<span>전체 대화 연속 듣기</span></button>
            <button type="button" class="btn btn-outline dialogue-stop-btn" id="dialogueStopBtn" disabled>${ICONS.stop}<span>중지</span></button>
          </div>
        </div>
        <div class="dialogue-thread" id="dialogueThread">${dialogueTurnsHtml}</div>
        ${buildPracticeHtml(lesson, practice)}
      </section>` : '';

    return `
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

      ${tabsHtml}

      <section id="panelExpressions" class="detail-panel" role="tabpanel" aria-labelledby="tabExpressions"${(hasDialogue && activeTab === 'dialogue') ? ' hidden' : ''}>
        <section class="detail-section" aria-labelledby="vocabTitle">
          <h3 class="section-title" id="vocabTitle">${ICONS.book}<span>고급 어휘 ${vocab.length}가지</span></h3>
          <ul class="vocab-list">${vocabHtml}</ul>
        </section>
        <section class="detail-section" aria-labelledby="engTitle">
          <h3 class="section-title" id="engTitle">${ICONS.chat}<span>미국 영어 회화 ${english.length}문장</span></h3>
          <ul class="eng-list">${engHtml}</ul>
        </section>
      </section>

      ${dialoguePanelHtml}

      <nav class="detail-nav" aria-label="학습 날짜 이동">
        ${prevBtn}
        ${nextBtn}
      </nav>`;
  }

  /* ---------- 발음 연습 상태 ---------- */
  function createPracticeState(lesson) {
    const dialogue = Array.isArray(lesson && lesson.dialogue) ? lesson.dialogue : [];
    let firstMe = dialogue.findIndex((turn) => turn && turn.role === 'me');
    if (firstMe < 0) firstMe = null;
    return {
      date: lesson.date,
      turnIndex: firstMe,
      blind: false,
      recording: false,
      starting: false,
      processing: false,
      discard: false,
      finalized: false,
      stream: null,
      recorder: null,
      chunks: [],
      recognition: null,
      transcript: '',
      interim: '',
      sttError: null,
      sttBlocked: false,
      sttWaitTimer: null,
      recordingBlob: null,
      recordingUrl: null,
      audio: null,
      autoStopTimer: null,
      azureLoading: false,
      azureSeq: 0,
      azureResult: null,
      azureError: null,
      selectedWordIndex: null,
      lastDiff: null,
    };
  }

  function getPracticeTurn(p) {
    if (!p) return null;
    const lesson = state.byDate.get(p.date);
    const dialogue = lesson && Array.isArray(lesson.dialogue) ? lesson.dialogue : [];
    const turn = dialogue[p.turnIndex];
    return turn && turn.role === 'me' ? turn : null;
  }

  function updateApiStatusUI() {
    if (!practice) return;
    const badge = $('#apiStatusBadge');
    const mode = $('#practiceModeBadge');
    const ready = azureConfigured();
    if (badge) {
      badge.classList.toggle('is-ready', ready);
      badge.innerHTML = ready
        ? `${ICONS.barChart}<span>2단계 Azure 정밀 채점 연결됨 — 정확도·유창성·완성도·억양·음소 점수를 확인할 수 있어요.</span>`
        : `${ICONS.info}<span>정밀 채점 서버 연결 전 — 지금은 무료 단어·녹음 피드백 모드로 동작 중</span>`;
    }
    if (mode) mode.textContent = ready ? '1단계 + 2단계' : '1단계 무료';
  }

  function updateDialogueRateUI() {
    document.querySelectorAll('.rate-btn').forEach((btn) => {
      const on = Number(btn.dataset.rate) === state.dialogueRate;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    document.querySelectorAll('.turn-rate-tag').forEach((el) => {
      el.textContent = `${formatRate(state.dialogueRate)}x`;
    });
  }

  function syncDialoguePlaybackUI() {
    const playBtn = $('#dialoguePlayBtn');
    const stopBtn = $('#dialogueStopBtn');
    if (playBtn) {
      playBtn.disabled = state.dialoguePlaying;
      playBtn.classList.toggle('is-playing', state.dialoguePlaying);
      const span = playBtn.querySelector('span');
      if (span) span.textContent = state.dialoguePlaying ? '재생 중…' : '전체 대화 연속 듣기';
    }
    if (stopBtn) stopBtn.disabled = !state.dialoguePlaying;
  }

  function clearTurnHighlight() {
    document.querySelectorAll('.turn.is-playing-turn').forEach((el) => el.classList.remove('is-playing-turn'));
  }

  function updateBlindUI() {
    if (!practice) return;
    const target = $('#practiceTarget');
    const btn = $('#blindToggleBtn');
    const cover = $('#blindCover');
    if (target) target.classList.toggle('is-blind', !!practice.blind);
    if (cover) cover.hidden = !practice.blind;
    if (btn) {
      btn.setAttribute('aria-pressed', String(!!practice.blind));
      btn.innerHTML = practice.blind
        ? `${ICONS.eye}<span>원문 보기</span>`
        : `${ICONS.eyeOff}<span>원문 가리고 연습</span>`;
    }
  }

  function updatePracticeTurnIndicators() {
    if (!practice) return;
    document.querySelectorAll('.practice-turn-chip').forEach((btn) => {
      const on = Number(btn.dataset.pickTurn) === practice.turnIndex;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    document.querySelectorAll('.turn-practice-btn').forEach((btn) => {
      const on = Number(btn.dataset.practiceTurn) === practice.turnIndex;
      btn.classList.toggle('is-current', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  function updatePracticeTargetUI() {
    if (!practice) return;
    const turn = getPracticeTurn(practice);
    if (!turn) return;
    const en = $('#targetEn');
    const pron = $('#targetPron');
    const ko = $('#targetKo');
    if (en) en.textContent = turn.en || '';
    if (pron) pron.textContent = turn.pron || '';
    if (ko) ko.textContent = turn.ko || '';
    updatePracticeTurnIndicators();
    updateBlindUI();
  }

  function updateMyAudioButton(playing) {
    const btn = $('#playMineBtn');
    if (!btn) return;
    btn.classList.toggle('is-playing', !!playing);
    btn.setAttribute('aria-pressed', String(!!playing));
    const span = btn.querySelector('span');
    if (span) span.textContent = playing ? '내 목소리 재생 중…' : '내 목소리 다시 듣기';
  }

  function updateLiveUI(p) {
    if (!p) return;
    const live = $('#recordLive');
    if (!live) return;
    live.hidden = !p.recording;
    if (!p.recording) return;
    const label = $('#liveLabel');
    const tx = $('#liveTranscript');
    const listening = hasSpeechRecognition() && !p.sttBlocked;
    if (label) label.textContent = listening ? '듣는 중…' : '녹음 중…';
    if (tx) {
      if (listening) {
        tx.textContent = [p.transcript, p.interim].filter(Boolean).join(' ').trim();
      } else {
        tx.textContent = '문장을 다 말한 뒤 ‘중지하고 채점’을 눌러 주세요.';
      }
    }
  }

  function updateRecordingControlsUI(p) {
    if (!p) return;
    const recordBtn = $('#recordBtn');
    const stopBtn = $('#recordStopBtn');
    const busy = p.recording || p.starting || p.processing;
    if (recordBtn) {
      recordBtn.disabled = busy || !recordingSupported();
      const span = recordBtn.querySelector('span');
      if (span) {
        let label = '따라 말하기';
        if (p.starting) label = '마이크 여는 중…';
        else if (p.recording) label = '녹음 중…';
        else if (p.processing) label = '채점 준비 중…';
        else if (p.recordingBlob) label = '다시 말하기';
        span.textContent = label;
      }
    }
    if (stopBtn) {
      stopBtn.hidden = !p.recording;
      stopBtn.disabled = false;
    }
    document.querySelectorAll('.practice-turn-chip, .turn-practice-btn, #blindToggleBtn').forEach((btn) => {
      btn.disabled = busy;
    });
    updateLiveUI(p);
  }

  function applyPracticeSupportUI() {
    if (!practice) return;
    const notice = $('#sttNotice');
    if (notice) notice.hidden = hasSpeechRecognition();
    updateApiStatusUI();
    updateRecordingControlsUI(practice);
    if (!recordingSupported()) {
      const hint = document.querySelector('.record-hint');
      if (hint) hint.textContent = '이 브라우저는 마이크 녹음을 지원하지 않아요.';
    }
  }

  function clearPracticeOutput(p) {
    if (!p) return;
    if (p.recordingUrl) {
      try { URL.revokeObjectURL(p.recordingUrl); } catch (err) { /* ignore */ }
    }
    p.recordingUrl = null;
    p.recordingBlob = null;
    p.chunks = [];
    p.transcript = '';
    p.interim = '';
    p.sttError = null;
    p.sttBlocked = false;
    clearSttWaitTimer(p);
    p.azureSeq = (p.azureSeq || 0) + 1;
    p.azureLoading = false;
    p.azureResult = null;
    p.azureError = null;
    p.selectedWordIndex = null;
    p.lastDiff = null;
    p.processing = false;
    p.discard = false;
    p.finalized = false;

    const audio = p.audio || $('#practiceAudio');
    if (audio) {
      try { audio.pause(); } catch (err) { /* ignore */ }
      audio.removeAttribute('src');
      try { audio.load(); } catch (err) { /* ignore */ }
    }
    const stage = $('#stageOneResult');
    if (stage) stage.innerHTML = '';
    const azureSlot = $('#azureResult');
    if (azureSlot) azureSlot.innerHTML = '';
    const compare = $('#compareListen');
    if (compare) compare.hidden = true;
    updateMyAudioButton(false);
  }

  function showPracticeNote(message, isError = false) {
    const stage = $('#stageOneResult');
    if (!stage) return;
    stage.innerHTML = `<div class="stage-note${isError ? ' is-error' : ''}">${ICONS.info}<span>${esc(message)}</span></div>`;
  }

  /* ---------- 녹음 제어 ---------- */
  function pickRecorderMime() {
    if (typeof window.MediaRecorder === 'undefined') return '';
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (const type of candidates) {
      try {
        if (window.MediaRecorder.isTypeSupported(type)) return type;
      } catch (err) { /* ignore */ }
    }
    return '';
  }

  function clearSttWaitTimer(p) {
    if (p && p.sttWaitTimer) {
      clearTimeout(p.sttWaitTimer);
      p.sttWaitTimer = null;
    }
  }

  function stopStreamTracks(stream) {
    if (!stream) return;
    try {
      stream.getTracks().forEach((track) => track.stop());
    } catch (err) { /* ignore */ }
  }

  function abortPracticeRecording(p) {
    if (!p) return;
    p.discard = true;
    p.recording = false;
    p.starting = false;
    p.processing = false;
    clearTimeout(p.autoStopTimer);
    p.autoStopTimer = null;
    clearSttWaitTimer(p);

    const recog = p.recognition;
    p.recognition = null;
    if (recog) {
      recog.onresult = null;
      recog.onerror = null;
      recog.onend = null;
      try { if (typeof recog.abort === 'function') recog.abort(); else recog.stop(); } catch (err) { /* ignore */ }
    }

    const rec = p.recorder;
    p.recorder = null;
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      try { if (rec.state !== 'inactive') rec.stop(); } catch (err) { /* ignore */ }
    }
    stopStreamTracks(p.stream);
    p.stream = null;
  }

  function startRecognition(p) {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    let recog;
    try {
      recog = new Ctor();
    } catch (err) {
      p.sttError = 'unsupported';
      updateLiveUI(p);
      return;
    }
    recog.lang = 'en-US';
    recog.interimResults = true;
    recog.continuous = true;
    recog.maxAlternatives = 1;

    recog.onresult = (ev) => {
      if (practice !== p || p.recognition !== recog) return;
      let finalText = '';
      let interimText = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const result = ev.results[i];
        const transcript = (result && result[0] && result[0].transcript) ? result[0].transcript : '';
        if (result.isFinal) finalText += `${transcript} `;
        else interimText += transcript;
      }
      if (finalText.trim()) {
        p.transcript = `${p.transcript} ${finalText}`.replace(/\s+/g, ' ').trim();
      }
      p.interim = interimText.replace(/\s+/g, ' ').trim();
      if (p.transcript || p.interim) {
        p.sttError = null;
        clearSttWaitTimer(p);
      }
      updateLiveUI(p);
      if (!p.recording && p.recordingBlob) renderStageOneFeedback(p);
    };
    recog.onerror = (ev) => {
      if (practice !== p || p.recognition !== recog) return;
      const code = (ev && ev.error) || 'error';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        p.sttBlocked = true;
        clearSttWaitTimer(p);
      } else if (code === 'aborted') {
        /* 중지 동작은 오류로 표시하지 않음 */
      } else if (code === 'no-speech') {
        p.sttError = 'no-speech';
        clearSttWaitTimer(p);
      } else {
        p.sttError = code;
        clearSttWaitTimer(p);
      }
      if (p.recording) updateLiveUI(p);
    };
    recog.onend = () => {
      if (p.recognition !== recog) return;
      p.recognition = null;
      if (practice === p && !p.recording && p.recordingBlob) renderStageOneFeedback(p);
    };
    try {
      p.recognition = recog;
      recog.start();
    } catch (err) {
      if (p.recognition === recog) p.recognition = null;
      p.sttError = 'start-failed';
    }
  }

  async function startPracticeRecording() {
    if (!practice) return;
    const p = practice;
    if (p.recording || p.starting || p.processing) return;
    const turn = getPracticeTurn(p);
    if (!turn) return;
    if (!recordingSupported()) {
      showPracticeNote('이 브라우저에서는 마이크 녹음을 할 수 없어요. Chrome 최신 버전에서 다시 열어 주세요.', true);
      return;
    }

    stopDialoguePlayback();
    stopSpeaking();
    if (p.audio) { try { p.audio.pause(); } catch (err) { /* ignore */ } }
    updateMyAudioButton(false);

    p.starting = true;
    p.discard = false;
    p.finalized = false;
    updateRecordingControlsUI(p);

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      if (practice !== p) return;
      p.starting = false;
      updateRecordingControlsUI(p);
      const name = err && err.name;
      let message = '마이크를 켜지 못했어요. 잠시 후 다시 시도해 주세요.';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        message = '마이크 권한이 꺼져 있어요. 주소창의 마이크 아이콘에서 허용한 뒤 다시 눌러 주세요.';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        message = '마이크를 찾지 못했어요. 기기와 마이크 연결을 확인해 주세요.';
      } else if (name === 'NotReadableError') {
        message = '다른 앱이 마이크를 쓰고 있어요. 앱을 닫고 다시 시도해 주세요.';
      }
      showPracticeNote(message, true);
      return;
    }

    if (practice !== p) {
      stopStreamTracks(stream);
      return;
    }

    p.starting = false;
    p.stream = stream;
    clearPracticeOutput(p);

    // 이전 녹음의 음성 인식이 늦게 끝나 새 녹음에 섞이지 않게 정리한다.
    if (p.recognition) {
      const oldRecog = p.recognition;
      p.recognition = null;
      oldRecog.onresult = null;
      oldRecog.onerror = null;
      oldRecog.onend = null;
      try { if (typeof oldRecog.abort === 'function') oldRecog.abort(); else oldRecog.stop(); } catch (err) { /* ignore */ }
    }

    const mime = pickRecorderMime();
    let recorder;
    try {
      recorder = mime ? new window.MediaRecorder(stream, { mimeType: mime }) : new window.MediaRecorder(stream);
    } catch (err) {
      try {
        recorder = new window.MediaRecorder(stream);
      } catch (err2) {
        stopStreamTracks(stream);
        p.stream = null;
        updateRecordingControlsUI(p);
        showPracticeNote('이 브라우저에서는 녹음 형식을 만들지 못했어요. Chrome에서 다시 시도해 주세요.', true);
        return;
      }
    }

    p.recorder = recorder;
    p.chunks = [];
    recorder.ondataavailable = (ev) => {
      if (practice === p && ev.data && ev.data.size > 0) p.chunks.push(ev.data);
    };
    recorder.onerror = () => {
      if (practice !== p) return;
      p.recording = false;
      p.processing = false;
      updateRecordingControlsUI(p);
      showPracticeNote('녹음 중 문제가 생겼어요. 다시 말해 주세요.', true);
    };
    recorder.onstop = () => {
      if (practice === p) finalizePracticeRecording(p);
    };

    try {
      recorder.start();
    } catch (err) {
      stopStreamTracks(stream);
      p.stream = null;
      p.recorder = null;
      updateRecordingControlsUI(p);
      showPracticeNote('녹음을 시작하지 못했어요. 다시 시도해 주세요.', true);
      return;
    }

    p.recording = true;
    p.processing = false;
    startRecognition(p);
    updateRecordingControlsUI(p);

    clearTimeout(p.autoStopTimer);
    p.autoStopTimer = setTimeout(() => {
      if (practice === p && p.recording) stopPracticeRecording();
    }, PRACTICE_MAX_MS);
  }

  function stopPracticeRecording() {
    const p = practice;
    if (!p || (!p.recording && !p.processing)) return;
    if (!p.recording) return;

    clearTimeout(p.autoStopTimer);
    p.autoStopTimer = null;
    p.recording = false;
    p.processing = true;

    if (p.recognition) {
      const recog = p.recognition;
      try { recog.stop(); } catch (err) { /* ignore */ }
    }
    updateRecordingControlsUI(p);

    const rec = p.recorder;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch (err) {
        finalizePracticeRecording(p);
      }
    } else {
      finalizePracticeRecording(p);
    }
  }

  function finalizePracticeRecording(p) {
    if (p.finalized) return;
    p.finalized = true;
    p.recording = false;
    p.starting = false;
    p.processing = false;
    clearTimeout(p.autoStopTimer);
    p.autoStopTimer = null;

    if (p.discard) {
      p.discard = false;
      stopStreamTracks(p.stream);
      p.stream = null;
      return;
    }

    if (p.stream) {
      stopStreamTracks(p.stream);
      p.stream = null;
    }

    const recog = p.recognition;
    if (recog) {
      try { recog.stop(); } catch (err) { /* ignore */ }
    }

    const type = (p.recorder && p.recorder.mimeType) || 'audio/webm';
    let blob = null;
    try {
      blob = new Blob(p.chunks, { type });
    } catch (err) {
      blob = null;
    }
    p.chunks = [];
    if (p.recordingUrl) {
      try { URL.revokeObjectURL(p.recordingUrl); } catch (err) { /* ignore */ }
    }
    p.recordingUrl = null;
    p.recordingBlob = blob && blob.size > 0 ? blob : null;

    if (p.recordingBlob) {
      try {
        p.recordingUrl = URL.createObjectURL(p.recordingBlob);
        const audio = p.audio || $('#practiceAudio');
        if (audio) {
          audio.src = p.recordingUrl;
          audio.load();
        }
      } catch (err) {
        p.recordingUrl = null;
      }
    }

    const compare = $('#compareListen');
    if (compare) compare.hidden = !p.recordingUrl;
    updateMyAudioButton(false);
    updateRecordingControlsUI(p);

    if (!p.recordingBlob || p.recordingBlob.size < 120) {
      showPracticeNote('녹음이 너무 짧아요. 버튼을 누르고 문장을 다 말한 뒤 ‘중지하고 채점’을 눌러 주세요.');
      return;
    }

    renderStageOneFeedback(p);

    if (hasSpeechRecognition() && !p.sttBlocked && !p.sttError && !p.transcript && !p.interim) {
      clearSttWaitTimer(p);
      p.sttWaitTimer = setTimeout(() => {
        if (practice !== p || !p.recordingBlob) return;
        p.sttWaitTimer = null;
        if (p.transcript || p.interim) return;
        if (!p.sttError) p.sttError = 'no-result';
        renderStageOneFeedback(p);
      }, 2500);
    }

    if (azureConfigured()) {
      const turn = getPracticeTurn(p);
      if (turn && turn.en) runAzureAssessment(p, p.recordingBlob, turn.en);
    }
  }

  function selectPracticeTurn(index) {
    const p = practice;
    if (!p) return;
    const lesson = state.byDate.get(p.date);
    const dialogue = lesson && Array.isArray(lesson.dialogue) ? lesson.dialogue : [];
    const turn = dialogue[index];
    if (!turn || turn.role !== 'me') return;
    if (p.turnIndex === index) return;

    if (p.recording || p.starting || p.processing) {
      abortPracticeRecording(p);
    }
    p.turnIndex = index;
    clearPracticeOutput(p);
    updatePracticeTargetUI();
    updateRecordingControlsUI(p);
  }

  function toggleBlindMode() {
    const p = practice;
    if (!p || p.recording || p.starting || p.processing) return;
    p.blind = !p.blind;
    updateBlindUI();
  }

  function toggleMyAudioPlayback() {
    const p = practice;
    const audio = $('#practiceAudio');
    if (!p || !audio || !p.recordingUrl) return;
    stopDialoguePlayback();
    stopSpeaking();
    if (!audio.paused) {
      audio.pause();
      audio.currentTime = 0;
      updateMyAudioButton(false);
      return;
    }
    audio.currentTime = 0;
    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => showToast('녹음을 재생하지 못했어요.'));
    }
  }

  /* ---------- 1단계: 단어 Diff ---------- */
  function normalizeWord(word) {
    return String(word || '')
      .replace(/[’‘`]/g, "'")
      .toLowerCase()
      .replace(/^[^a-z0-9]+|[^a-z0-9']+$/g, '')
      .replace(/^'+|'+$/g, '');
  }

  function tokenizeEnglish(text) {
    const matches = String(text || '').match(/[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*/g) || [];
    return matches.map((raw) => ({ raw, norm: normalizeWord(raw) })).filter((w) => w.norm);
  }

  function computeWordDiff(reference, heard) {
    const refWords = tokenizeEnglish(reference);
    const heardWords = tokenizeEnglish(heard);
    const n = refWords.length;
    const m = heardWords.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (refWords[i].norm === heardWords[j].norm) {
          dp[i][j] = 1 + dp[i + 1][j + 1];
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }

    const segments = [];
    let matched = 0;
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (refWords[i].norm === heardWords[j].norm) {
        segments.push({ type: 'match', text: refWords[i].raw });
        matched += 1;
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        segments.push({ type: 'missing', text: refWords[i].raw });
        i += 1;
      } else {
        segments.push({ type: 'extra', text: heardWords[j].raw });
        j += 1;
      }
    }
    while (i < n) {
      segments.push({ type: 'missing', text: refWords[i].raw });
      i += 1;
    }
    while (j < m) {
      segments.push({ type: 'extra', text: heardWords[j].raw });
      j += 1;
    }

    return {
      matched,
      total: n,
      heardCount: m,
      accuracy: n > 0 ? Math.round((matched / n) * 100) : 0,
      segments,
    };
  }

  function renderDiffHtml(diff, heard) {
    const segmentsHtml = diff.segments.map((seg) => {
      let cls = 'diff-word--extra';
      let title = '추가로 인식된 단어';
      if (seg.type === 'match') {
        cls = 'diff-word--match';
        title = '일치';
      } else if (seg.type === 'missing') {
        cls = 'diff-word--missing';
        title = '누락 또는 다르게 인식된 단어';
      }
      return `<span class="diff-word ${cls}" title="${title}">${esc(seg.text)}</span>`;
    }).join('');

    return `
      <div class="diff-card" aria-label="1단계 단어별 발음 피드백">
        <div class="diff-score-row">
          <div class="diff-accuracy"><strong>${diff.accuracy}%</strong><span>단어 정확도</span></div>
          <div class="diff-meta">
            <span>${diff.matched}/${diff.total}개 단어 일치</span>
            <span class="diff-heard">인식된 문장: “${esc(heard)}”</span>
          </div>
        </div>
        <div class="diff-words" aria-label="단어별 일치 결과">${segmentsHtml}</div>
        <div class="diff-legend">
          <span><i class="dot-match" aria-hidden="true"></i>일치</span>
          <span><i class="dot-missing" aria-hidden="true"></i>누락·오인식</span>
          <span><i class="dot-extra" aria-hidden="true"></i>추가</span>
        </div>
      </div>`;
  }

  function renderStageOneFeedback(p) {
    if (practice !== p) return;
    if (!p.recordingBlob) return;
    const turn = getPracticeTurn(p);
    if (!turn) return;
    const heard = `${p.transcript || ''} ${p.interim || ''}`.replace(/\s+/g, ' ').trim();
    if (!heard) {
      let message;
      if (!hasSpeechRecognition() || p.sttBlocked) {
        message = '이 브라우저는 음성 인식이 제한돼요. 녹음은 저장됐으니 ‘내 목소리 다시 듣기’와 ‘원어민 발음 듣기’로 비교해 보세요.';
      } else if (p.sttError === 'no-speech') {
        message = '영어 음성이 인식되지 않았어요. 마이크 가까이에서 조금 크게 다시 말해 보세요. 녹음은 저장돼 있어요.';
      } else if (p.sttError) {
        message = '음성 인식 결과를 받지 못했어요. 녹음은 저장됐으니 비교 듣기로 연습해 보세요.';
      } else {
        message = '음성 인식을 기다리는 중이에요. 잠시 후 결과가 나타나지 않으면 다시 말해 보세요.';
      }
      const stage = $('#stageOneResult');
      if (stage) stage.innerHTML = `<div class="stage-note">${ICONS.info}<span>${esc(message)}</span></div>`;
      return;
    }
    const diff = computeWordDiff(turn.en, heard);
    p.lastDiff = diff;
    const stage = $('#stageOneResult');
    if (stage) stage.innerHTML = renderDiffHtml(diff, heard);
  }

  /* ---------- 2단계: Azure Speech 정밀 채점 ---------- */
  function asScore(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  function scoreTone(score) {
    if (score === null || score === undefined) return 'none';
    if (score >= 85) return 'high';
    if (score >= 70) return 'mid';
    return 'low';
  }

  function ringColor(tone) {
    if (tone === 'high') return '#2c7a63';
    if (tone === 'mid') return '#c08a2d';
    if (tone === 'low') return '#b6534a';
    return '#c5d5cf';
  }

  function normalizeAzureResult(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const rawScores = (src.assessment && typeof src.assessment === 'object')
      ? src.assessment
      : ((src.scores && typeof src.scores === 'object') ? src.scores : {});
    const nestedPa = (rawScores.PronunciationAssessment && typeof rawScores.PronunciationAssessment === 'object')
      ? rawScores.PronunciationAssessment
      : {};
    const assessment = {
      overall: asScore(firstDefined(rawScores.overall, rawScores.pronScore, rawScores.PronScore, nestedPa.PronScore)),
      accuracy: asScore(firstDefined(rawScores.accuracy, rawScores.AccuracyScore, nestedPa.AccuracyScore)),
      fluency: asScore(firstDefined(rawScores.fluency, rawScores.FluencyScore, nestedPa.FluencyScore)),
      completeness: asScore(firstDefined(rawScores.completeness, rawScores.CompletenessScore, nestedPa.CompletenessScore)),
      prosody: asScore(firstDefined(rawScores.prosody, rawScores.ProsodyScore, nestedPa.ProsodyScore)),
    };

    const rawWords = Array.isArray(src.words) ? src.words : (Array.isArray(src.Words) ? src.Words : []);
    const words = rawWords.map((item) => {
      const w = item && typeof item === 'object' ? item : {};
      const pa = (w.pronunciationAssessment && typeof w.pronunciationAssessment === 'object')
        ? w.pronunciationAssessment
        : ((w.PronunciationAssessment && typeof w.PronunciationAssessment === 'object') ? w.PronunciationAssessment : {});
      const rawPhonemes = Array.isArray(w.phonemes) ? w.phonemes : (Array.isArray(w.Phonemes) ? w.Phonemes : []);
      return {
        word: String(firstDefined(w.word, w.Word, '') || ''),
        errorType: String(firstDefined(w.errorType, w.ErrorType, pa.ErrorType, 'None') || 'None'),
        accuracy: asScore(firstDefined(w.accuracy, w.accuracyScore, w.AccuracyScore, pa.AccuracyScore)),
        phonemes: rawPhonemes.map((piece) => {
          const ph = piece && typeof piece === 'object' ? piece : {};
          const php = (ph.pronunciationAssessment && typeof ph.pronunciationAssessment === 'object')
            ? ph.pronunciationAssessment
            : ((ph.PronunciationAssessment && typeof ph.PronunciationAssessment === 'object') ? ph.PronunciationAssessment : {});
          return {
            phoneme: String(firstDefined(ph.phoneme, ph.Phoneme, '') || ''),
            accuracy: asScore(firstDefined(ph.accuracy, ph.accuracyScore, ph.AccuracyScore, php.AccuracyScore)),
          };
        }).filter((ph) => ph.phoneme),
      };
    });

    return {
      recognizedText: String(firstDefined(src.recognizedText, src.DisplayText, src.displayText, '') || ''),
      assessment,
      words,
    };
  }

  function bytesToBase64(bytes) {
    const chunk = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function encodeWavPcm16(samples, sampleRate) {
    const dataSize = samples.length * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);
    const writeAscii = (offset, text) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataSize, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
    return new Uint8Array(buffer);
  }

  function resampleTo16k(audioBuffer) {
    const targetRate = 16000;
    const channels = Math.max(1, audioBuffer.numberOfChannels);
    const length = audioBuffer.length;
    const mono = new Float32Array(length);
    for (let ch = 0; ch < channels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) mono[i] += data[i] / channels;
    }
    const ratio = audioBuffer.sampleRate / targetRate;
    const outLength = Math.max(1, Math.round(length / ratio));
    const out = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const i1 = Math.min(length - 1, i0 + 1);
      const frac = pos - i0;
      out[i] = (mono[i0] || 0) * (1 - frac) + (mono[i1] || 0) * frac;
    }
    return { samples: out, sampleRate: targetRate, duration: outLength / targetRate };
  }

  async function blobToWav16kBase64(blob) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw { code: 'audio_convert' };
    let arrayBuffer;
    try {
      arrayBuffer = await blob.arrayBuffer();
    } catch (err) {
      throw { code: 'audio_convert' };
    }
    let ctx;
    try {
      ctx = new AudioCtx();
    } catch (err) {
      throw { code: 'audio_convert' };
    }
    let decoded;
    try {
      decoded = await new Promise((resolve, reject) => {
        let settled = false;
        const ok = (value) => { if (!settled) { settled = true; resolve(value); } };
        const bad = (error) => { if (!settled) { settled = true; reject(error); } };
        try {
          const maybe = ctx.decodeAudioData(arrayBuffer, ok, bad);
          if (maybe && typeof maybe.then === 'function') maybe.then(ok, bad);
        } catch (err) {
          bad(err);
        }
      });
    } catch (err) {
      try { ctx.close(); } catch (e) { /* ignore */ }
      throw { code: 'audio_convert' };
    }
    try { ctx.close(); } catch (err) { /* ignore */ }
    if (!decoded || !decoded.length || !decoded.sampleRate) throw { code: 'audio_convert' };
    const resampled = resampleTo16k(decoded);
    const wav = encodeWavPcm16(resampled.samples, 16000);
    return {
      base64: bytesToBase64(wav),
      bytes: wav.length,
      duration: resampled.duration,
    };
  }

  async function fetchWithTimeout(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      if (err && err.name === 'AbortError') throw { code: 'timeout' };
      throw { code: 'network' };
    } finally {
      clearTimeout(timer);
    }
  }

  function azureErrorMessage(code) {
    switch (code) {
      case 'quota_or_busy':
        return 'Azure Speech 무료 한도(월 5시간)를 다 썼거나 지금 요청이 몰렸어요. 무료 단어·녹음 피드백으로 계속할게요.';
      case 'forbidden':
        return '정밀 채점 서버 권한을 확인해야 해요. 무료 단어·녹음 피드백으로 계속할게요.';
      case 'audio_too_long':
        return '녹음이 30초를 넘어 정밀 채점을 건너뛰었어요. 30초 이하로 다시 말해 주세요.';
      case 'audio_convert':
        return '녹음 파일을 정밀 채점 형식으로 바꾸지 못했어요. 무료 단어·녹음 피드백으로 계속할게요.';
      case 'server_not_configured':
        return '정밀 채점 서버 설정이 아직 끝나지 않았어요. 무료 단어·녹음 피드백으로 계속할게요.';
      case 'timeout':
        return '정밀 채점 응답이 늦어 무료 단어·녹음 피드백으로 계속할게요.';
      case 'bad_response':
        return '정밀 채점 결과를 읽지 못했어요. 무료 단어·녹음 피드백으로 계속할게요.';
      case 'no_speech':
        return '정밀 채점이 영어 음성을 찾지 못했어요. 무료 단어·녹음 피드백으로 계속할게요.';
      case 'network':
        return '정밀 채점 서버에 연결하지 못했어요. 무료 단어·녹음 피드백으로 계속할게요.';
      default:
        return '정밀 채점을 마치지 못했어요. 무료 단어·녹음 피드백으로 계속할게요.';
    }
  }

  function renderAzureLoading() {
    const slot = $('#azureResult');
    if (!slot) return;
    slot.innerHTML = `<div class="azure-loading"><span class="spinner" aria-hidden="true"></span><span>Azure 정밀 채점 중…</span></div>`;
  }

  function renderAzureError(p, code) {
    if (practice !== p) return;
    const slot = $('#azureResult');
    if (!slot) return;
    slot.innerHTML = `<div class="azure-fallback-note">${ICONS.info}<span>${esc(azureErrorMessage(code))}</span></div>`;
  }

  function errorTypeLabel(type) {
    const key = String(type || '').toLowerCase();
    if (!key || key === 'none' || key === 'success') return '';
    if (key === 'omission') return '누락';
    if (key === 'mispronunciation') return '발음 오류';
    if (key === 'insertion') return '추가 발음';
    return type;
  }

  const PHONEME_TIPS = {
    'æ': "입을 옆으로 넓게 벌리고 '애'와 '에' 사이 소리로 짧게 내 보세요.",
    'r': '혀끝을 입천장에 닿지 않게 뒤로 살짝 말고 발음해 보세요.',
    'l': '혀끝을 윗니 뒤 잇몸에 붙이고 옆으로 소리를 흘려 보세요.',
    'θ': '혀끝을 윗니 사이에 살짝 내고 바람을 부드럽게 내 보세요.',
    'ð': '혀끝을 윗니 사이에 대고 목에 울림을 넣어 보세요.',
    'ɪ': "'이'와 '에' 사이의 짧고 편안한 소리로 내 보세요.",
    'i': "'이'를 길게, 입꼬리를 옆으로 당겨 내 보세요.",
    'ʊ': "'우'와 '어' 사이의 짧은 소리로 입술을 살짝 둥글게 해 보세요.",
    'u': "'우'를 길게, 입술을 앞으로 내밀고 내 보세요.",
    'ə': "입을 편안히 두고 아주 짧게 '어'에 가깝게 내 보세요.",
    'v': '윗니를 아랫입술에 가볍게 대고 소리를 내 보세요.',
    'f': '윗니를 아랫입술에 대고 바람만 새어 나가게 해 보세요.',
    'w': "입술을 둥글게 모았다가 빠르게 '우'로 풀어 보세요.",
    'z': '혀끝을 윗니 뒤에 두고 목에 울림을 넣어 보세요.',
    'ŋ': "혀 뒤쪽을 입천장에 붙이고 코로 '응' 소리를 내 보세요.",
  };

  function cleanPhoneme(phoneme) {
    return String(phoneme || '').replace(/^\/+|\/+$/g, '');
  }

  function phonemeTipFor(phonemes) {
    const scored = phonemes.filter((ph) => ph.accuracy !== null && ph.accuracy !== undefined);
    if (!scored.length) {
      return '음소별 점수는 없지만, 단어를 다시 들으며 입 모양과 리듬을 따라 해 보세요.';
    }
    const weakest = scored.slice().sort((a, b) => a.accuracy - b.accuracy)[0];
    if (weakest.accuracy >= 75) {
      return '약한 음소가 없어요. 지금 리듬과 강세를 그대로 유지해 보세요.';
    }
    const ipa = cleanPhoneme(weakest.phoneme);
    const tip = PHONEME_TIPS[ipa] || '이 소리만 천천히 떼어 내어 0.8배속 원어민 발음을 따라 해 보세요.';
    return `약한 음소 /${ipa}/ — ${tip}`;
  }

  function renderPhonemePanel(p, index) {
    if (practice !== p || !p.azureResult) return;
    const panel = $('#phonemePanel');
    if (!panel) return;
    const words = Array.isArray(p.azureResult.words) ? p.azureResult.words : [];
    const word = words[index];
    if (!word) {
      panel.hidden = true;
      panel.innerHTML = '';
      return;
    }
    document.querySelectorAll('.word-chip').forEach((btn) => {
      const on = Number(btn.dataset.wordIndex) === index;
      btn.setAttribute('aria-pressed', String(on));
    });

    const score = word.accuracy;
    const tone = scoreTone(score);
    const phonemes = Array.isArray(word.phonemes) ? word.phonemes : [];
    let bodyHtml;
    if (!phonemes.length) {
      bodyHtml = '<p class="phoneme-empty">이 단어는 음소별 점수가 제공되지 않았어요.</p>';
    } else {
      const chips = phonemes.map((ph) => {
        const clean = cleanPhoneme(ph.phoneme);
        const weak = ph.accuracy !== null && ph.accuracy !== undefined && ph.accuracy < 75;
        const phScore = ph.accuracy !== null && ph.accuracy !== undefined ? ph.accuracy : '–';
        return `<span class="phoneme-chip${weak ? ' is-weak' : ''}" title="/${esc(clean)}/ ${phScore}${weak ? ' · 약한 음소' : ''}"><code>/${esc(clean)}/</code><small>${phScore}</small></span>`;
      }).join('');
      bodyHtml = `<div class="phoneme-chips" aria-label="음소별 IPA 점수">${chips}</div>`
        + `<p class="phoneme-tip">${ICONS.info}<span>${esc(phonemeTipFor(phonemes))}</span></p>`;
    }

    panel.hidden = false;
    panel.innerHTML = `
      <div class="phoneme-head">
        <div>
          <span class="phoneme-eyebrow">선택한 단어 · 음소 IPA 점수</span>
          <strong class="phoneme-word" lang="en">${esc(word.word)}</strong>
        </div>
        <span class="phoneme-score tone-${tone}">${score !== null && score !== undefined ? `${score}점` : '–'}</span>
      </div>
      ${bodyHtml}`;
  }

  function renderAzureResult(p) {
    if (practice !== p) return;
    const slot = $('#azureResult');
    if (!slot) return;
    if (!p.azureResult) {
      slot.innerHTML = '';
      return;
    }
    const res = p.azureResult;
    const a = res.assessment || {};
    const overall = a.overall;
    const overallTone = scoreTone(overall);
    const pct = overall !== null && overall !== undefined ? overall : 0;
    const metrics = [
      ['정확도', a.accuracy],
      ['유창성', a.fluency],
      ['완성도', a.completeness],
      ['억양(Prosody)', a.prosody],
    ];
    const metricsHtml = metrics.map(([label, value]) => {
      const tone = scoreTone(value);
      const width = value !== null && value !== undefined ? value : 0;
      const ariaNow = value !== null && value !== undefined ? ` aria-valuenow="${value}"` : '';
      return `<div class="metric-row">
        <span class="metric-label">${esc(label)}</span>
        <div class="metric-track" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100"${ariaNow}>
          <span class="metric-fill tone-${tone}" style="width:${width}%"></span>
        </div>
        <strong class="metric-value">${value !== null && value !== undefined ? value : '–'}</strong>
      </div>`;
    }).join('');

    const words = Array.isArray(res.words) ? res.words : [];
    const wordsHtml = words.length ? words.map((word, index) => {
      const score = word.accuracy;
      const tone = scoreTone(score);
      const errorText = errorTypeLabel(word.errorType);
      const errorClass = errorText ? ' is-error' : '';
      const aria = `${word.word || '단어'} ${score !== null && score !== undefined ? `${score}점` : '점수 없음'}${errorText ? `, ${errorText}` : ''}`;
      return `<button type="button" class="word-chip tone-${tone}${errorClass}" data-word-index="${index}" aria-pressed="false" aria-label="${esc(aria)}" title="${esc(score !== null && score !== undefined ? `${score}점` : '점수 없음')}${errorText ? ` · ${esc(errorText)}` : ''}">
        <span class="word-chip-text" lang="en">${esc(word.word || '')}</span><small>${score !== null && score !== undefined ? score : '–'}</small>
      </button>`;
    }).join('') : '<p class="phoneme-empty">단어별 점수가 제공되지 않았어요.</p>';

    slot.innerHTML = `
      <section class="azure-result" aria-label="2단계 Azure 정밀 발음 채점 결과">
        <div class="azure-head">
          <span class="azure-title">${ICONS.barChart}<span>Azure 정밀 발음 채점</span></span>
          <span class="azure-badge">Azure · en-US</span>
        </div>
        <div class="azure-overview">
          <div class="overall-ring tone-${overallTone}" style="--pct:${pct};--ring-color:${ringColor(overallTone)}" role="img" aria-label="종합 점수 ${overall !== null && overall !== undefined ? `${overall}점` : '없음'}">
            <div class="overall-inner"><strong>${overall !== null && overall !== undefined ? overall : '–'}</strong><span>종합</span></div>
          </div>
          <div class="score-bars">${metricsHtml}</div>
        </div>
        <div class="word-scores-head">
          <h5>단어별 점수</h5>
          <p>단어를 누르면 음소(IPA)별 점수를 볼 수 있어요.</p>
        </div>
        <div class="word-chips" role="group" aria-label="단어별 정확도 점수">${wordsHtml}</div>
        <div id="phonemePanel" class="phoneme-panel" hidden></div>
      </section>`;

    if (p.selectedWordIndex !== null && p.selectedWordIndex !== undefined) {
      renderPhonemePanel(p, p.selectedWordIndex);
    }
  }

  async function runAzureAssessment(p, blob, referenceText) {
    if (!azureConfigured()) return;
    const cfg = getAppConfig();
    const seq = (p.azureSeq || 0) + 1;
    p.azureSeq = seq;
    p.azureLoading = true;
    p.azureError = null;
    p.azureResult = null;
    p.selectedWordIndex = null;
    renderAzureLoading();

    try {
      const wav = await blobToWav16kBase64(blob);
      if (practice !== p || p.azureSeq !== seq) return;
      if (wav.duration > AZURE_MAX_DURATION_SEC) throw { code: 'audio_too_long' };
      if (wav.bytes > 1500000) throw { code: 'audio_too_long' };

      const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      };
      if (cfg.anonKey) {
        headers.apikey = cfg.anonKey;
        headers.Authorization = `Bearer ${cfg.anonKey}`;
      }

      const res = await fetchWithTimeout(cfg.apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          referenceText,
          audioBase64: wav.base64,
          locale: 'en-US',
        }),
      }, 25000);

      let data = null;
      try { data = await res.json(); } catch (err) { data = null; }

      if (!res.ok) {
        const reason = data && data.reason;
        if (res.status === 429 || reason === 'quota_or_busy') throw { code: 'quota_or_busy' };
        if (res.status === 403) throw { code: 'forbidden' };
        throw { code: reason || 'http_error' };
      }
      if (!data || data.ok === false) {
        throw { code: (data && data.reason) || 'bad_response' };
      }
      if (!data.result) throw { code: 'bad_response' };

      if (practice !== p || p.azureSeq !== seq) return;
      p.azureLoading = false;
      p.azureError = null;
      p.azureResult = normalizeAzureResult(data.result);
      p.selectedWordIndex = null;
      renderAzureResult(p);
    } catch (err) {
      if (practice !== p || p.azureSeq !== seq) return;
      p.azureLoading = false;
      const code = err && err.code ? err.code : 'unknown';
      p.azureError = code;
      renderAzureError(p, code);
    }
  }

  /* ---------- 학습 상세 렌더링 ---------- */
  function cleanupPracticeMedia() {
    const p = practice;
    if (!p) return;
    clearTimeout(p.autoStopTimer);
    p.autoStopTimer = null;
    clearSttWaitTimer(p);
    p.discard = true;
    p.finalized = true;
    p.recording = false;
    p.starting = false;
    p.processing = false;

    const recog = p.recognition;
    p.recognition = null;
    if (recog) {
      recog.onresult = null;
      recog.onerror = null;
      recog.onend = null;
      try { if (typeof recog.abort === 'function') recog.abort(); else recog.stop(); } catch (err) { /* ignore */ }
    }
    const rec = p.recorder;
    p.recorder = null;
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      try { if (rec.state !== 'inactive') rec.stop(); } catch (err) { /* ignore */ }
    }
    stopStreamTracks(p.stream);
    p.stream = null;
    if (p.recordingUrl) {
      try { URL.revokeObjectURL(p.recordingUrl); } catch (err) { /* ignore */ }
    }
    p.recordingUrl = null;
    const audio = p.audio || $('#practiceAudio');
    if (audio) {
      try { audio.pause(); } catch (err) { /* ignore */ }
      audio.removeAttribute('src');
    }
  }

  function renderDetail() {
    const card = $('#detailCard');
    if (!card) return;

    stopDialoguePlayback();
    stopSpeaking();
    cleanupPracticeMedia();
    practice = null;

    const lesson = currentLesson();
    if (!lesson) {
      card.innerHTML = '<p class="detail-empty">표시할 학습이 없어요.</p>';
      return;
    }

    const dialogue = Array.isArray(lesson.dialogue) ? lesson.dialogue : [];
    const hasPractice = dialogue.some((turn) => turn && turn.role === 'me');
    if (hasPractice) practice = createPracticeState(lesson);

    card.innerHTML = buildDetailHtml(lesson);

    const audio = $('#practiceAudio');
    if (audio) {
      practice.audio = audio;
      audio.addEventListener('play', () => updateMyAudioButton(true));
      audio.addEventListener('pause', () => updateMyAudioButton(false));
      audio.addEventListener('ended', () => {
        updateMyAudioButton(false);
        try { audio.currentTime = 0; } catch (err) { /* ignore */ }
      });
      audio.addEventListener('error', () => updateMyAudioButton(false));
    }

    updateDialogueRateUI();
    applyPracticeSupportUI();
    if (practice) {
      updatePracticeTargetUI();
      updateRecordingControlsUI(practice);
    }
    syncDialoguePlaybackUI();
  }

  /* ---------- 탭 전환 ---------- */
  function activateDetailTab(tabName, opts = {}) {
    const lesson = currentLesson();
    const dialogue = lesson && Array.isArray(lesson.dialogue) ? lesson.dialogue : [];
    if (tabName === 'dialogue' && !dialogue.length) return;
    if (tabName !== 'expressions' && tabName !== 'dialogue') return;

    const changed = state.activeTab !== tabName;
    state.activeTab = tabName;

    document.querySelectorAll('.detail-tab').forEach((btn) => {
      const on = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
    });
    const expPanel = $('#panelExpressions');
    const dlgPanel = $('#panelDialogue');
    if (expPanel) expPanel.hidden = tabName !== 'expressions';
    if (dlgPanel) dlgPanel.hidden = tabName !== 'dialogue';

    if (tabName !== 'dialogue' && changed) {
      stopDialoguePlayback();
      stopSpeaking();
      if (practice) {
        if (practice.recording) stopPracticeRecording();
        const audio = practice.audio || $('#practiceAudio');
        if (audio) { try { audio.pause(); } catch (err) { /* ignore */ } }
        updateMyAudioButton(false);
      }
    }
    if (opts.focus) {
      const btnId = tabName === 'dialogue' ? '#tabDialogue' : '#tabExpressions';
      const btn = $(btnId);
      if (btn) btn.focus({ preventScroll: true });
    }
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
    const btn = $('#completeBtn');
    if (btn) {
      const isDone = !!state.done[date];
      btn.classList.toggle('is-done', isDone);
      btn.setAttribute('aria-pressed', String(isDone));
      btn.setAttribute('aria-label', `오늘 학습 완료 표시 ${isDone ? '해제' : '하기'}`);
      btn.focus({ preventScroll: true });
    }
  }

  /* ---------- 발음 듣기 (Web Speech API) ---------- */
  function cancelSynthesis() {
    if (ttsSupported()) {
      try { window.speechSynthesis.cancel(); } catch (err) { /* ignore */ }
    }
  }

  function clearSpeakingBtn() {
    if (speakingBtn) {
      speakingBtn.classList.remove('is-speaking');
      speakingBtn = null;
    }
  }

  function stopSpeaking() {
    cancelSynthesis();
    clearSpeakingBtn();
  }

  function stopDialoguePlayback() {
    dialoguePlayToken += 1;
    state.dialoguePlaying = false;
    cancelSynthesis();
    clearSpeakingBtn();
    clearTurnHighlight();
    syncDialoguePlaybackUI();
  }

  function pickEnglishVoice() {
    try {
      const voices = typeof window.speechSynthesis.getVoices === 'function' ? window.speechSynthesis.getVoices() : [];
      return voices.find((v) => /^en[-_]us$/i.test(v.lang || '')) || voices.find((v) => /^en/i.test(v.lang || '')) || null;
    } catch (err) {
      return null;
    }
  }

  function speakOnce(text, rate) {
    return new Promise((resolve) => {
      if (!ttsSupported()) {
        resolve(false);
        return;
      }
      let settled = false;
      let guard = null;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(guard);
        resolve(ok);
      };
      try {
        const utter = new window.SpeechSynthesisUtterance(text);
        utter.lang = 'en-US';
        utter.rate = rate;
        utter.pitch = 1;
        const voice = pickEnglishVoice();
        if (voice) utter.voice = voice;
        utter.onend = () => finish(true);
        utter.onerror = () => finish(false);
        const safeMs = Math.max(5000, (String(text).length * 170) / rate + 2500);
        guard = setTimeout(() => finish(true), safeMs);
        window.speechSynthesis.speak(utter);
      } catch (err) {
        finish(false);
      }
    });
  }

  async function startDialoguePlayback() {
    const lesson = currentLesson();
    const dialogue = lesson && Array.isArray(lesson.dialogue) ? lesson.dialogue : [];
    if (!dialogue.length) return;
    if (!ttsSupported()) {
      showToast('이 브라우저에서는 발음 듣기를 지원하지 않아요.');
      return;
    }
    if (practice) {
      if (practice.recording) stopPracticeRecording();
      const audio = practice.audio || $('#practiceAudio');
      if (audio) { try { audio.pause(); } catch (err) { /* ignore */ } }
      updateMyAudioButton(false);
    }
    stopDialoguePlayback();
    stopSpeaking();
    const token = dialoguePlayToken;
    state.dialoguePlaying = true;
    syncDialoguePlaybackUI();

    for (let i = 0; i < dialogue.length; i++) {
      if (token !== dialoguePlayToken) break;
      clearTurnHighlight();
      const turnEl = document.querySelector(`.turn[data-turn-index="${i}"]`);
      if (turnEl) turnEl.classList.add('is-playing-turn');
      const ok = await speakOnce(dialogue[i].en || '', state.dialogueRate);
      if (token !== dialoguePlayToken) break;
      if (!ok) break;
      await wait(240);
    }

    if (token === dialoguePlayToken) {
      state.dialoguePlaying = false;
      clearTurnHighlight();
      syncDialoguePlaybackUI();
    }
  }

  function speakText(text, btn, rate = 0.92) {
    if (!ttsSupported()) {
      showToast('이 브라우저에서는 발음 듣기를 지원하지 않아요.');
      return;
    }
    try {
      stopDialoguePlayback();
      stopSpeaking();
      const utter = new window.SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      utter.rate = rate;
      utter.pitch = 1;
      const voice = pickEnglishVoice();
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

      const fallbackMs = Math.max(2500, (String(text).length * 110) / rate + 1500);
      setTimeout(clear, fallbackMs);
    } catch (err) {
      showToast('발음 듣기를 시작하지 못했어요.');
    }
  }

  function setDialogueRate(rate) {
    if (rate !== 1 && rate !== 0.8) return;
    if (state.dialogueRate === rate) return;
    stopDialoguePlayback();
    stopSpeaking();
    state.dialogueRate = rate;
    updateDialogueRateUI();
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
      const dialogue = Array.isArray(lesson.dialogue) ? lesson.dialogue : [];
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
      if (dialogue.length) {
        descLines.push('', '실전 회화 연습');
        dialogue.forEach((turn) => {
          descLines.push(`${turn.speaker}: ${turn.en}`);
          descLines.push(`${turn.pron} / ${turn.ko}`);
        });
      }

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
  function handleDetailClick(ev) {
    const tabBtn = ev.target.closest('.detail-tab');
    if (tabBtn) {
      activateDetailTab(tabBtn.dataset.tab);
      return;
    }

    const completeBtn = ev.target.closest('#completeBtn');
    if (completeBtn) {
      toggleDone();
      return;
    }

    const rateBtn = ev.target.closest('.rate-btn');
    if (rateBtn) {
      setDialogueRate(Number(rateBtn.dataset.rate));
      return;
    }

    const playDialogueBtn = ev.target.closest('#dialoguePlayBtn');
    if (playDialogueBtn) {
      startDialoguePlayback();
      return;
    }

    const stopDialogueBtn = ev.target.closest('#dialogueStopBtn');
    if (stopDialogueBtn) {
      stopDialoguePlayback();
      return;
    }

    const turnListenBtn = ev.target.closest('.turn-listen-btn');
    if (turnListenBtn) {
      const lesson = currentLesson();
      const dialogue = lesson && Array.isArray(lesson.dialogue) ? lesson.dialogue : [];
      const turn = dialogue[Number(turnListenBtn.dataset.turnSay)];
      if (turn) speakText(turn.en || '', turnListenBtn, state.dialogueRate);
      return;
    }

    const speakBtn = ev.target.closest('.speak-btn');
    if (speakBtn) {
      speakText(speakBtn.dataset.say || '', speakBtn, 0.92);
      return;
    }

    const practiceBtn = ev.target.closest('.turn-practice-btn');
    if (practiceBtn) {
      selectPracticeTurn(Number(practiceBtn.dataset.practiceTurn));
      return;
    }

    const pickTurnBtn = ev.target.closest('.practice-turn-chip');
    if (pickTurnBtn) {
      selectPracticeTurn(Number(pickTurnBtn.dataset.pickTurn));
      return;
    }

    if (ev.target.closest('#blindToggleBtn')) {
      toggleBlindMode();
      return;
    }

    if (ev.target.closest('#recordBtn')) {
      startPracticeRecording();
      return;
    }

    if (ev.target.closest('#recordStopBtn')) {
      stopPracticeRecording();
      return;
    }

    if (ev.target.closest('#playMineBtn')) {
      toggleMyAudioPlayback();
      return;
    }

    if (ev.target.closest('#playNativeBtn')) {
      const turn = getPracticeTurn(practice);
      if (turn) speakText(turn.en || '', ev.target.closest('#playNativeBtn'), state.dialogueRate);
      return;
    }

    const wordChip = ev.target.closest('.word-chip');
    if (wordChip) {
      if (!practice || !practice.azureResult) return;
      const idx = Number(wordChip.dataset.wordIndex);
      practice.selectedWordIndex = idx;
      renderPhonemePanel(practice, idx);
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
  }

  function handleDetailKeydown(ev) {
    const tab = ev.target.closest('.detail-tab');
    if (!tab) return;
    const tabs = Array.from(document.querySelectorAll('.detail-tab'));
    if (!tabs.length) return;
    const current = tabs.indexOf(tab);
    let nextIndex = null;
    if (ev.key === 'ArrowRight') nextIndex = (current + 1) % tabs.length;
    else if (ev.key === 'ArrowLeft') nextIndex = (current - 1 + tabs.length) % tabs.length;
    else if (ev.key === 'Home') nextIndex = 0;
    else if (ev.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex === null) return;
    ev.preventDefault();
    activateDetailTab(tabs[nextIndex].dataset.tab, { focus: true });
  }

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
      detail.addEventListener('click', handleDetailClick);
      detail.addEventListener('keydown', handleDetailKeydown);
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

    // 페이지를 떠날 때 발음·녹음 정리
    window.addEventListener('pagehide', () => {
      stopDialoguePlayback();
      stopSpeaking();
      if (practice) abortPracticeRecording(practice);
    });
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

  /* ---------- 테스트·디버그 훅 ---------- */
  function exposeDebugApi() {
    window.__morningStudy = {
      computeWordDiff,
      normalizeAzureResult,
      showMockAzureResult(raw) {
        if (!practice) return false;
        const payload = (raw && raw.result && typeof raw.result === 'object') ? raw.result : raw;
        practice.azureResult = normalizeAzureResult(payload);
        practice.azureError = null;
        practice.selectedWordIndex = null;
        renderAzureResult(practice);
        return true;
      },
      showMockStageOne(transcript) {
        if (!practice) return false;
        const turn = getPracticeTurn(practice);
        if (!turn) return false;
        practice.transcript = String(transcript || '');
        practice.interim = '';
        practice.sttError = null;
        practice.sttBlocked = false;
        practice.recordingBlob = new Blob([new Uint8Array(160)], { type: 'audio/webm' });
        renderStageOneFeedback(practice);
        practice.recordingBlob = null;
        return true;
      },
      getState() {
        return {
          selectedDate: state.selectedDate,
          activeTab: state.activeTab,
          dialogueRate: state.dialogueRate,
          dialoguePlaying: state.dialoguePlaying,
          practiceTurn: practice ? practice.turnIndex : null,
          recording: !!(practice && practice.recording),
          hasAzureResult: !!(practice && practice.azureResult),
          configUrl: getAppConfig().apiUrl,
        };
      },
    };
  }

  function init() {
    bindEvents();
    updateInstallUI();
    registerServiceWorker();
    exposeDebugApi();
    loadData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
