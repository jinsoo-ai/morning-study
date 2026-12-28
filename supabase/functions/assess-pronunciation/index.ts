// ============================================================
// 모닝스터디 — Azure Speech 정밀 발음 채점 중계 Edge Function
// ------------------------------------------------------------
// 프런트엔드에서 받은 16kHz·16-bit·mono PCM WAV(Base64)를
// Azure Speech Short Audio REST API로 전달하고,
// 종합·정확도·유창성·완성도·억양(Prosody)과 단어별 음소(IPA) 점수를
// 프런트 계약에 맞게 정규화해 돌려줍니다.
//
// 필요한 Supabase Secrets:
//   AZURE_SPEECH_KEY
//   AZURE_SPEECH_REGION  (예: koreacentral)
// ============================================================

const MAX_REFERENCE_LENGTH = 200;
const MAX_AUDIO_BYTES = 1_500_000; // 1.5MB
const MAX_AUDIO_SECONDS = 30;
const MIN_AUDIO_SECONDS = 0.12;

type JsonRecord = Record<string, unknown>;

interface WavInfo {
  durationSeconds: number;
  dataSize: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
}

interface ScoreSet {
  overall: number | null;
  accuracy: number | null;
  fluency: number | null;
  completeness: number | null;
  prosody: number | null;
}

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  if (origin === 'https://jinsoo-ai.github.io') return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function corsHeaders(origin: string): Record<string, string> {
  const allowOrigin = isAllowedOrigin(origin) ? origin : 'https://jinsoo-ai.github.io';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function jsonResponse(body: unknown, status: number, origin: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function decodeBase64(input: string): Uint8Array | null {
  const cleaned = input.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!cleaned || cleaned.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    return null;
  }
  try {
    const padded = cleaned + '='.repeat((4 - (cleaned.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch (_err) {
    return null;
  }
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i] || 0);
  return out;
}

function parseWavInfo(bytes: Uint8Array): WavInfo | null {
  if (bytes.length < 44) return null;
  if (asciiAt(bytes, 0, 4) !== 'RIFF' || asciiAt(bytes, 8, 4) !== 'WAVE') return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  let fmt: {
    audioFormat: number;
    channels: number;
    sampleRate: number;
    byteRate: number;
    blockAlign: number;
    bitsPerSample: number;
  } | null = null;
  let dataSize = 0;

  while (pos + 8 <= bytes.length) {
    const id = asciiAt(bytes, pos, 4);
    const size = view.getUint32(pos + 4, true);
    const dataStart = pos + 8;
    if (dataStart + size > bytes.length) return null;

    if (id === 'fmt ') {
      if (size < 16) return null;
      fmt = {
        audioFormat: view.getUint16(dataStart, true),
        channels: view.getUint16(dataStart + 2, true),
        sampleRate: view.getUint32(dataStart + 4, true),
        byteRate: view.getUint32(dataStart + 8, true),
        blockAlign: view.getUint16(dataStart + 12, true),
        bitsPerSample: view.getUint16(dataStart + 14, true),
      };
    } else if (id === 'data') {
      dataSize = size;
    }

    const advance = 8 + size + (size % 2);
    if (advance <= 0) break;
    pos += advance;
  }

  if (!fmt || dataSize <= 0) return null;
  // Azure Short Audio REST API에는 PCM WAV를 보낸다.
  if (fmt.audioFormat !== 1) return null;
  if (fmt.channels < 1 || fmt.sampleRate < 8000 || fmt.bitsPerSample < 8) return null;
  const byteRate = fmt.byteRate || fmt.sampleRate * fmt.channels * (fmt.bitsPerSample / 8);
  if (!byteRate || byteRate <= 0) return null;

  return {
    durationSeconds: dataSize / byteRate,
    dataSize,
    sampleRate: fmt.sampleRate,
    channels: fmt.channels,
    bitsPerSample: fmt.bitsPerSample,
  };
}

function scoreOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function normalizeAzureResponse(data: JsonRecord): {
  ok: boolean;
  reason?: string;
  result?: {
    recognizedText: string;
    assessment: ScoreSet;
    words: Array<{
      word: string;
      errorType: string;
      accuracy: number | null;
      phonemes: Array<{ phoneme: string; accuracy: number | null }>;
    }>;
  };
} {
  const recognitionStatus = stringValue(data.RecognitionStatus);
  if (recognitionStatus && recognitionStatus !== 'Success') {
    return { ok: false, reason: 'no_speech' };
  }

  const nbest = Array.isArray(data.NBest) ? data.NBest : [];
  const best = (nbest[0] && typeof nbest[0] === 'object') ? nbest[0] as JsonRecord : null;
  if (!best) return { ok: false, reason: 'no_speech' };

  const pa = (best.PronunciationAssessment && typeof best.PronunciationAssessment === 'object')
    ? best.PronunciationAssessment as JsonRecord
    : {};
  const assessment: ScoreSet = {
    overall: scoreOrNull(pa.PronScore),
    accuracy: scoreOrNull(pa.AccuracyScore),
    fluency: scoreOrNull(pa.FluencyScore),
    completeness: scoreOrNull(pa.CompletenessScore),
    prosody: scoreOrNull(pa.ProsodyScore),
  };

  const rawWords = Array.isArray(best.Words) ? best.Words : [];
  const words = rawWords.map((item) => {
    const w = (item && typeof item === 'object') ? item as JsonRecord : {};
    const wpa = (w.PronunciationAssessment && typeof w.PronunciationAssessment === 'object')
      ? w.PronunciationAssessment as JsonRecord
      : {};
    const rawPhonemes = Array.isArray(w.Phonemes) ? w.Phonemes : [];
    const phonemes = rawPhonemes.map((piece) => {
      const ph = (piece && typeof piece === 'object') ? piece as JsonRecord : {};
      const pPa = (ph.PronunciationAssessment && typeof ph.PronunciationAssessment === 'object')
        ? ph.PronunciationAssessment as JsonRecord
        : {};
      return {
        phoneme: stringValue(ph.Phoneme),
        accuracy: scoreOrNull(pPa.AccuracyScore ?? ph.AccuracyScore),
      };
    }).filter((ph) => ph.phoneme);

    return {
      word: stringValue(w.Word, stringValue(w.Display)),
      errorType: stringValue(wpa.ErrorType, stringValue(w.ErrorType, 'None')),
      accuracy: scoreOrNull(wpa.AccuracyScore ?? w.AccuracyScore),
      phonemes,
    };
  });

  return {
    ok: true,
    result: {
      recognizedText: stringValue(best.Display, stringValue(data.DisplayText)),
      assessment,
      words,
    },
  };
}

function fallbackResponse(reason: string, status: number, origin: string): Response {
  return jsonResponse({ ok: false, fallback: true, reason }, status, origin);
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get('origin') || '';

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, fallback: true, reason: 'method_not_allowed' }, 405, origin);
  }

  const azureKey = (Deno.env.get('AZURE_SPEECH_KEY') || Deno.env.get('Azure_speech_key') || '').trim();
  const azureRegion = (Deno.env.get('AZURE_SPEECH_REGION') || Deno.env.get('Azure_speech_region') || '').trim().toLowerCase();
  if (!azureKey || !azureRegion) {
    return fallbackResponse('server_not_configured', 500, origin);
  }

  let body: JsonRecord;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fallbackResponse('invalid_request', 400, origin);
    }
    body = parsed as JsonRecord;
  } catch (_err) {
    return fallbackResponse('invalid_json', 400, origin);
  }

  const referenceText = typeof body.referenceText === 'string' ? body.referenceText.trim() : '';
  if (!referenceText) {
    return fallbackResponse('invalid_reference', 400, origin);
  }
  if (referenceText.length > MAX_REFERENCE_LENGTH) {
    return fallbackResponse('reference_too_long', 400, origin);
  }

  const localeInput = typeof body.locale === 'string' ? body.locale.trim() : 'en-US';
  const locale = /^[a-z]{2}-[A-Z]{2}$/.test(localeInput) ? localeInput : 'en-US';

  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
  if (!audioBase64) {
    return fallbackResponse('invalid_audio', 400, origin);
  }
  if (audioBase64.length > 2_200_000) {
    return fallbackResponse('audio_too_large', 413, origin);
  }

  const audioBytes = decodeBase64(audioBase64);
  if (!audioBytes) {
    return fallbackResponse('invalid_audio', 400, origin);
  }
  if (audioBytes.length > MAX_AUDIO_BYTES) {
    return fallbackResponse('audio_too_large', 413, origin);
  }

  const wavInfo = parseWavInfo(audioBytes);
  if (!wavInfo) {
    return fallbackResponse('invalid_audio', 400, origin);
  }
  if (wavInfo.durationSeconds > MAX_AUDIO_SECONDS) {
    return fallbackResponse('audio_too_long', 400, origin);
  }
  if (wavInfo.durationSeconds < MIN_AUDIO_SECONDS) {
    return fallbackResponse('audio_too_short', 400, origin);
  }

  const assessmentConfig = {
    ReferenceText: referenceText,
    GradingSystem: 'HundredMark',
    Granularity: 'Phoneme',
    Dimension: 'Comprehensive',
    EnableMiscue: true,
    EnableProsodyAssessment: true,
  };
  const assessmentHeader = bytesToBase64(new TextEncoder().encode(JSON.stringify(assessmentConfig)));

  const azureUrl = `https://${encodeURIComponent(azureRegion)}.stt.speech.microsoft.com`
    + `/speech/recognition/conversation/cognitiveservices/v1`
    + `?language=${encodeURIComponent(locale)}&format=detailed`;

  const audioBuffer = audioBytes.buffer.slice(
    audioBytes.byteOffset,
    audioBytes.byteOffset + audioBytes.byteLength,
  ) as ArrayBuffer;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 22000);
  let azureRes: Response;
  try {
    azureRes = await fetch(azureUrl, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': azureKey,
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        'Accept': 'application/json',
        'Pronunciation-Assessment': assessmentHeader,
      },
      body: audioBuffer,
      signal: controller.signal,
    });
  } catch (err) {
    console.error('Azure Speech request failed:', err instanceof Error ? err.message : err);
    clearTimeout(timeout);
    return fallbackResponse('upstream_error', 200, origin);
  }
  clearTimeout(timeout);

  if (!azureRes.ok) {
    let detail = '';
    try {
      detail = await azureRes.text();
    } catch (_err) {
      detail = '';
    }
    console.error('Azure Speech HTTP error:', azureRes.status, detail.slice(0, 600));
    const quotaLike = azureRes.status === 429
      || azureRes.status === 403
      || /quota|throttl|rate limit|too many requests/i.test(detail);
    if (quotaLike) {
      // F0 월 5시간 소진·동시 요청 제한·키 권한 문제: 프런트가 1단계로 자연스럽게 폴백하도록 200 + ok:false
      return fallbackResponse('quota_or_busy', 200, origin);
    }
    return fallbackResponse('upstream_error', 502, origin);
  }

  let azureData: JsonRecord;
  try {
    const parsed = await azureRes.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fallbackResponse('upstream_error', 502, origin);
    }
    azureData = parsed as JsonRecord;
  } catch (_err) {
    return fallbackResponse('upstream_error', 502, origin);
  }

  const normalized = normalizeAzureResponse(azureData);
  if (!normalized.ok || !normalized.result) {
    return fallbackResponse(normalized.reason || 'no_speech', 200, origin);
  }

  return jsonResponse({
    ok: true,
    fallback: false,
    result: normalized.result,
  }, 200, origin);
});
