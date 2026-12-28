/* ============================================================
   모닝스터디 2단계 Azure Speech 정밀 발음 채점 설정
   ------------------------------------------------------------
   - 비워 두면 1단계 무료 모드(브라우저 STT 단어 채점 + 녹음 비교)로 동작합니다.
   - 2단계를 켤 때는 Supabase Edge Function 주소와 공개 anonKey만 넣으세요.
   - Azure Speech 키·Supabase service_role 키는 절대 이 파일에 넣지 마세요.
     (서버 함수의 Supabase Secret에만 저장합니다.)

   예시:
   window.MORNING_STUDY_CONFIG = {
     pronunciationApiUrl: 'https://<PROJECT_REF>.supabase.co/functions/v1/assess-pronunciation',
     anonKey: '<SUPABASE_ANON_KEY>'
   };
   ============================================================ */
window.MORNING_STUDY_CONFIG = {
  pronunciationApiUrl: 'https://rettmzrijjietdugtjmf.supabase.co/functions/v1/assess-pronunciation',
  anonKey: 'sb_publishable_n5ut68CDrErDFgV-VaWGEA_3JWt_81V'
};
