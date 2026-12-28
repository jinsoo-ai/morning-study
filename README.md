# 모닝스터디

매일 아침 7시, **품격 있는 한국어 어휘 3개**와 **실전 미국 생활 영어 회화**를 복습하는 설치형 PWA(Progressive Web App) 웹앱입니다.
로그인 없이 링크 하나만 열면 누구나 홈 화면에 설치해 매일 학습할 수 있습니다.

- 배포 주소: <https://jinsoo-ai.github.io/morning-study/>
- 저장소: <https://github.com/jinsoo-ai/morning-study>

## 주요 기능

- **달력**: 학습이 있는 날은 민트색(`학습` / `예시` 배지)으로 표시되고, 날짜를 누르면 오른쪽(모바일은 아래)에 해당 학습이 열립니다. 주소 해시(`#2026-12-28`)로 바로가기 가능합니다.
- **학습 상세 — 오늘의 표현**
  - 고급 어휘 3가지: 어휘(한자), 한자 훈음, 뜻, 예문
  - 미국 영어 회화 3문장: 영어 문장, 한글 발음, 한국어 뜻, `발음 듣기` 버튼(Web Speech API `en-US`)
  - `오늘 학습 완료` 토글 — `localStorage` 키 `morning_study_done_v1`에 저장되어 새로고침·재방문 후에도 유지됩니다.
- **실전 회화 연습**
  - 실제 미국인 말투의 6턴 대화(상대 말풍선·내 말풍선), `1.0x` / `0.8x 느리게` 듣기, 전체 대화 연속 듣기·중지
  - `교과서 vs 미국 현지` 비교와 연음·강세 팁(접어서 펼치기)
  - **1단계 무료 발음 연습**: 마이크 녹음 + Web Speech STT(`en-US`) 단어별 Diff와 정확도 %, 내 목소리 다시 듣기·원어민 발음 듣기, 원문 가리고 연습
  - **2단계 Azure Speech 정밀 채점**: 16kHz·16-bit·mono PCM WAV로 변환해 Edge Function으로 전송, 종합·정확도·유창성·완성도·억양(Prosody) 점수와 단어별 음소(IPA) 점수·약한 음소 팁 표시. 서버 미연결·한도 초과·네트워크 오류 시 자동으로 1단계로 폴백합니다.
- **PWA 설치**
  - Android Chrome: `beforeinstallprompt`를 잡아 `지금 바로 설치` 원터치 버튼을 제공
  - 카카오톡·네이버·인스타그램 등 인앱 브라우저 감지 시 "다른 브라우저로 열기" 안내 표시
  - Android / iPhone(iOS Safari) 수동 설치 단계 안내, 링크 복사, 공유하기(`navigator.share`)
  - 서비스워커(`sw.js`)가 앱 셸을 캐시하며, 외부 POST(정밀 채점 API)는 캐시하지 않고 바로 네트워크로 보냅니다.
- **캘린더 파일(.ics)**: `달력 파일 저장 (.ics)` 버튼으로 `data/lessons.json`을 바탕으로 RFC 5545 호환 `아침학습_캘린더.ics`를 내려받습니다. 실전 회화 요약도 함께 들어갑니다.

## 2단계 정밀 채점 켜기

기본 상태는 **1단계 무료 모드**입니다. Azure 키는 절대 프런트 파일에 넣지 마세요.

1. `data/lessons.json`의 각 날짜에 `dialogue`(6턴)를 두었고, 프런트는 `config.js`의 `window.MORNING_STUDY_CONFIG.pronunciationApiUrl`을 읽습니다.
2. [Azure Speech 리소스 만들기·Supabase Secret 등록·Edge Function 배포 안내](supabase/functions/assess-pronunciation/README-azure-setup.md)를 따라 `assess-pronunciation` 함수를 배포합니다.
3. `config.js`에 아래처럼 주소와 공개 `anonKey`만 채우면 2단계가 즉시 켜집니다.

```js
window.MORNING_STUDY_CONFIG = {
  pronunciationApiUrl: 'https://<PROJECT_REF>.supabase.co/functions/v1/assess-pronunciation',
  anonKey: '<SUPABASE_ANON_KEY>'
};
```

비워 두면 "정밀 채점 서버 연결 전 — 지금은 무료 단어·녹음 피드백 모드로 동작 중" 배지와 함께 1단계만 사용합니다.

## 파일 구조

```
morning-study/
├── index.html              # 앱 화면 (인라인 SVG 아이콘, 메타/OG 태그)
├── styles.css              # 디자인 (딥그린 #163d35 · 민트 #e1f3e9 · 배경 #f2f7f5)
├── app.js                  # 달력·상세·회화·녹음/STT Diff·Azure 채점·.ics·설치 안내
├── config.js               # 2단계 정밀 채점 API 주소·anonKey (기본 비움)
├── sw.js                   # 서비스워커 (CACHE_NAME = morning-study-v3)
├── manifest.webmanifest    # PWA 매니페스트 (standalone, 테마 #163d35)
├── data/lessons.json       # 학습 데이터 (vocab · english · dialogue)
├── supabase/functions/assess-pronunciation/
│   ├── index.ts            # Azure Speech 중계 Edge Function
│   └── README-azure-setup.md
├── icons/
│   ├── icon-192.png
│   ├── icon-512.png
│   ├── icon-maskable-512.png
│   ├── apple-touch-icon.png
│   └── favicon-32.png
├── og-image.png            # 1200×630 공유 미리보기
├── .nojekyll               # GitHub Pages 정적 서빙
└── README.md
```

## 새 학습 추가하는 방법

`data/lessons.json`의 `lessons` 배열에 하루치 객체를 추가하고, `meta.updatedAt`을 갱신하면 끝입니다.
`data/lessons.json`은 서비스워커가 **network-first**로 처리하므로, 새 파일을 올리면 앱을 다시 열기만 해도 바로 최신 학습이 표시됩니다.

```json
{
  "date": "2026-12-29",
  "isPreview": false,
  "tag": "초급",
  "topic": "길 묻기",
  "vocab": [
    {
      "word": "예시",
      "hanja": "例示",
      "hanjaBreak": "例 법식 례 · 示 보일 시",
      "meaning": "뜻풀이",
      "example": "예문 문장."
    }
  ],
  "english": [
    { "en": "Where is the station?", "pron": "웨어 이즈 더 스테이션?", "ko": "역이 어디예요?" }
  ],
  "dialogue": [
    {
      "role": "other",
      "speaker": "낯선 사람",
      "en": "Hey, do you need directions?",
      "pron": "헤이, 두 유 니드 디렉션즈?",
      "ko": "혹시 길 찾고 있어요?",
      "tip": "do you는 '두유'로 붙여 발음해요."
    },
    {
      "role": "me",
      "speaker": "나",
      "en": "Yes, I'm looking for the station.",
      "pron": "예스, 아임 루킹 퍼 더 스테이션.",
      "ko": "네, 역을 찾고 있어요.",
      "tip": "looking for는 '루킹 퍼'로 이어요.",
      "textbook": "Yes, I am looking for the station.",
      "realUsNote": "I'm looking for...가 길을 물을 때 가장 자연스러워요."
    }
  ]
}
```

- `role`: `other`(상대 말풍선) 또는 `me`(내 말풍선·발음 연습 대상)
- `dialogue`: 4~6턴 권장. `textbook`·`realUsNote`는 선택이며 있으면 `교과서 vs 미국 현지` 비교가 펼쳐집니다.
- `isPreview`: `true`면 달력에 `예시`, 상세에 `미리보기` 배지로 표시되고, 하단 요약(`정기 학습 N일…`)에는 포함되지 않습니다.

## 아이콘·배포 정보

- 앱 아이콘 원본: 딥그린 `#163d35` 배경 위 해돋이·펼친 책·민트 책갈피 (`downloads/morning-study-icon-v1.png`)
- 배포: GitHub Pages (정적) — `main` 브랜치 루트를 그대로 서빙합니다. 저장소 Settings → Pages에서 Source를 `Deploy from a branch` → `main` / `/ (root)`로 설정하면 <https://jinsoo-ai.github.io/morning-study/> 에서 열립니다.
- 서비스워커 캐시 이름: `morning-study-v3` (정적 파일을 크게 바꿀 때 버전과 `index.html`의 `?v=` 쿼리를 함께 올립니다)

## 로컬에서 실행하기

```bash
cd projects/morning-study
python3 -m http.server 8765
# 브라우저에서 http://localhost:8765/ 열기 (localhost는 서비스워커·마이크 테스트가 가능한 보안 컨텍스트)
```

마이크 권한과 `SpeechRecognition`은 Chrome에서 가장 잘 동작합니다. iOS Safari·인앱 브라우저에서는 음성 인식이 제한되며, 녹음 비교 듣기와 원문 가리고 연습 모드로 동작합니다.
