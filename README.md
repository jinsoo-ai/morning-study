# 🌅 모닝스터디

매일 아침 7시, **품격 있는 한국어 어휘 3개**와 **실생활 미국 영어 3문장**을 복습하는 설치형 PWA(Progressive Web App) 웹앱입니다.
로그인 없이 링크 하나만 열면 누구나 홈 화면에 설치해 매일 학습할 수 있습니다.

- 배포 주소(예정): <https://jinsoo-ai.github.io/morning-study/>
- 저장소: <https://github.com/jinsoo-ai/morning-study>

## 주요 기능

- **달력**: 학습이 있는 날은 민트색(`학습` / `예시` 배지)으로 표시되고, 날짜를 누르면 오른쪽(모바일은 아래)에 해당 학습이 열립니다. 주소 해시(`#2026-12-28`)로 바로가기 가능합니다.
- **학습 상세**
  - 고급 어휘 3가지: 어휘(한자), 한자 훈음, 뜻, 예문
  - 미국 영어 회화 3문장: 영어 문장, 한글 발음, 한국어 뜻, `발음 듣기` 버튼(Web Speech API `en-US`, 0.92배속)
  - `오늘 학습 완료` 토글 — `localStorage` 키 `morning_study_done_v1`에 저장되어 새로고침·재방문 후에도 유지됩니다.
  - 이전/다음 학습 날짜 이동 버튼
- **PWA 설치**
  - Android Chrome: `beforeinstallprompt`를 잡아 `지금 바로 설치` 원터치 버튼을 제공
  - 카카오톡·네이버·인스타그램 등 인앱 브라우저 감지 시 "다른 브라우저로 열기" 안내 표시
  - Android / iPhone(iOS Safari) 수동 설치 단계 안내, 링크 복사, 공유하기(`navigator.share`)
  - 오프라인에서도 마지막으로 불러온 학습을 볼 수 있도록 서비스워커(`sw.js`)가 앱 셸을 캐시합니다.
- **캘린더 파일(.ics)**: `달력 파일 저장 (.ics)` 버튼으로 `data/lessons.json`을 바탕으로 RFC 5545 호환 `아침학습_캘린더.ics`를 내려받아 Google 캘린더·Apple 캘린더에 넣을 수 있습니다.

## 파일 구조

```
morning-study/
├── index.html              # 앱 화면 (인라인 SVG 아이콘, 메타/OG 태그)
├── styles.css              # 디자인 (딥그린 #163d35 · 민트 #e1f3e9 · 배경 #f2f7f5)
├── app.js                  # 달력·상세 렌더링, 완료 저장, 발음 듣기, .ics 생성, 설치 안내
├── sw.js                   # 서비스워커 (앱 셸 프리캐시 · network-first / SWR)
├── manifest.webmanifest    # PWA 매니페스트 (standalone, 테마 #163d35)
├── data/lessons.json       # 학습 데이터 (매일 새 학습 추가 지점)
├── icons/
│   ├── icon-192.png
│   ├── icon-512.png
│   ├── icon-maskable-512.png   # 안드로이드 적응형 아이콘 (안전 영역 80% · #163d35 패딩)
│   ├── apple-touch-icon.png    # 180×180 (불투명 #163d35)
│   └── favicon-32.png
├── og-image.png            # 1200×630 카카오톡·SNS 공유 미리보기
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
  ]
}
```

- `date`: `YYYY-MM-DD` (달력 표시 기준)
- `isPreview`: `true`면 달력에 `예시`, 상세에 `미리보기` 배지로 표시되고, 하단 요약(`정기 학습 N일…`)에는 포함되지 않습니다.
- `tag` · `topic`: 학습 상세 상단에 `tag · topic` 형태로 표시됩니다 (예: `초급 · 카페 주문하기`).
- `vocab`: 어휘 3개, `english`: 영어 문장 3문장을 권장합니다.

## 아이콘·배포 정보

- 앱 아이콘 원본: 딥그린 `#163d35` 배경 위 해돋이·펼친 책·민트 책갈피 (`downloads/morning-study-icon-v1.png`)
- 배포: GitHub Pages (정적) — `main` 브랜치 루트를 그대로 서빙합니다. 저장소 Settings → Pages에서 Source를 `Deploy from a branch` → `main` / `/ (root)`로 설정하면 <https://jinsoo-ai.github.io/morning-study/> 에서 열립니다.
- 서비스워커 캐시 이름: `morning-study-v1` (정적 파일을 크게 바꿀 때 버전을 올리면 이전 캐시가 자동 삭제됩니다)

## 로컬에서 실행하기

```bash
cd projects/morning-study
python3 -m http.server 8765
# 브라우저에서 http://localhost:8765/ 열기 (localhost는 서비스워커·설치 테스트가 가능한 보안 컨텍스트)
```
