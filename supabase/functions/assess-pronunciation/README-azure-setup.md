# 2단계 Azure Speech 정밀 발음 채점 설정

모닝스터디의 **2단계 정밀 발음 채점**은 Azure Speech의 짧은 오디오 발음 평가 API를 Supabase Edge Function으로 중계합니다.
Azure 키와 Supabase 서비스 키는 서버(Deno Secret)에만 두고, 프런트에는 공개용 `pronunciationApiUrl`과 `anonKey`만 넣습니다.

## 1. Azure Speech 리소스 만들기

1. Azure Portal → **Speech services** 리소스 만들기
2. 가격 책정 계층은 **F0(무료)** 선택 — 무료 체험 한도는 월 5시간 수준이며 최신 한도는 Azure 가격 페이지에서 확인하세요.
3. 지역은 **`koreacentral`**(한국 중부)을 우선 선택합니다. 해당 구독에서 `koreacentral`에 Speech F0가 보이지 않으면 `eastus` 등 지원 지역을 선택하고, 아래 `AZURE_SPEECH_REGION` 값도 **선택한 지역의 식별자 그대로** 적습니다.
4. 리소스의 **Keys and Endpoint**에서 `KEY 1`을 복사합니다.

## 2. Supabase Secret 등록

프로젝트 루트에서 Supabase CLI로 로그인·연결한 뒤:

```bash
supabase login
supabase link --project-ref <PROJECT_REF>

supabase secrets set \
  AZURE_SPEECH_KEY="<AZURE_KEY_1>" \
  AZURE_SPEECH_REGION="koreacentral" \
  --project-ref <PROJECT_REF>
```

- `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`은 **절대 `config.js`·Git 저장소·프런트 코드에 넣지 않습니다.**

## 3. Edge Function 배포

```bash
supabase functions deploy assess-pronunciation --project-ref <PROJECT_REF>
```

- 기본 배포는 Edge Function의 JWT 검증을 켭니다. 프런트 `config.js`의 `anonKey`에 프로젝트의 **anon public 키**를 넣으면 그대로 호출됩니다.
- 프로젝트가 신형 publishable 키(`sb_publishable_...`)만 제공하거나 `anonKey`를 비울 거라면 아래처럼 JWT 검증을 끄고 배포할 수 있습니다.

```bash
supabase functions deploy assess-pronunciation --project-ref <PROJECT_REF> --no-verify-jwt
```

> `--no-verify-jwt`로 배포하면 주소를 아는 사람이 호출할 수 있습니다. Azure F0 한도를 주기적으로 확인하고, 공개 운영에서는 남용 방지 장치(요청 제한 등)를 추가하는 것이 좋습니다.

## 4. `config.js` 채우기

프로젝트 루트의 `config.js`를 엽니다.

```js
window.MORNING_STUDY_CONFIG = {
  pronunciationApiUrl: 'https://<PROJECT_REF>.supabase.co/functions/v1/assess-pronunciation',
  anonKey: '<SUPABASE_ANON_KEY>'
};
```

- `pronunciationApiUrl`을 비워 두면 앱은 1단계 무료 모드(브라우저 STT 단어 채점 + 녹음 비교 듣기)로 자연스럽게 동작합니다.
- `anonKey`는 공개 anon 키만 넣습니다. `service_role` 키는 절대 넣지 않습니다.

## 5. 요청·응답 계약

프런트가 보내는 `POST` JSON:

```json
{
  "referenceText": "Could I grab an iced latte with oat milk?",
  "audioBase64": "<16kHz 16-bit mono PCM WAV base64>",
  "locale": "en-US"
}
```

서버는 오디오를 디코딩해 **1.5MB 이하 / 30초 이하의 PCM WAV**인지 검증한 뒤 Azure Short Audio REST API(`format=detailed`, `Pronunciation-Assessment` 헤더에 `Granularity: Phoneme`, `EnableProsodyAssessment: true`)를 호출합니다.

성공 응답:

```json
{
  "ok": true,
  "fallback": false,
  "result": {
    "recognizedText": "could i grab an iced latte with oat milk",
    "assessment": {
      "overall": 86,
      "accuracy": 88,
      "fluency": 80,
      "completeness": 100,
      "prosody": 78
    },
    "words": [
      {
        "word": "latte",
        "errorType": "None",
        "accuracy": 84,
        "phonemes": [
          { "phoneme": "l", "accuracy": 94 },
          { "phoneme": "æ", "accuracy": 71 }
        ]
      }
    ]
  }
}
```

폴백 응답:

```json
{ "ok": false, "fallback": true, "reason": "quota_or_busy" }
```

- Azure `429`·`403`·quota/throttle 응답은 `quota_or_busy`로 돌려보내고, 프런트는 자동으로 1단계 무료 피드백을 유지하며 이유를 1줄 안내합니다.
- `server_not_configured`, `no_speech`, `audio_too_long`, `upstream_error` 등도 같은 `fallback: true` 형태로 반환합니다.

## 6. 로컬에서 함수 테스트(선택)

```bash
# supabase/.env.local 파일에 AZURE_SPEECH_KEY, AZURE_SPEECH_REGION 저장
supabase functions serve assess-pronunciation --env-file ./supabase/.env.local --no-verify-jwt
```

로컬 함수 주소를 `config.js`의 `pronunciationApiUrl`에 `http://localhost:54321/functions/v1/assess-pronunciation`처럼 넣고 테스트하면 됩니다. (함수 CORS는 `http://localhost:포트`, `http://127.0.0.1:포트`를 허용합니다.)
