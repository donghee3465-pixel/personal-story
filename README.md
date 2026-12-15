# T08 · 자기소개와 패스키

기존 자기소개를 공개하고 새 비공개 영역의 가상 자료 세 건을 계정별로 보호합니다. 방문자는 공개 소개를 바로 볼 수 있습니다. 실습 계정에 실제 개인정보를 입력할 필요가 없습니다.

## 코드 위치

| 흐름 | 브라우저 | 서버 |
|---|---|---|
| 등록과 추가 | public/passkeys.js의 register | worker.mjs의 registrationOptions, verifyRegistration |
| 로그인 | public/passkeys.js의 login 버튼 | worker.mjs의 verifyLogin |
| 로그아웃 | public/passkeys.js의 logout 버튼 | worker.mjs의 POST /api/logout |
| 자료 조회·소유권 검사 | public/passkeys.js의 refresh | worker.mjs의 privateRoute |
| 스키마 | | drizzle/0000_passkeys.sql |

SimpleWebAuthn으로 챌린지, 출처, 서비스 식별자 및 서명을 검증합니다. Cloudflare D1에 공개키와 자격 증명 메타데이터를 저장합니다. 개인키는 서버에 전송하지 않습니다. 브라우저의 세션 쿠키 원본은 제출 자료에 공유하지 않습니다. 마지막 패스키 삭제는 서버에서 막습니다. 등록한 인증기를 전부 잃은 경우의 별도 계정 복구는 제공하지 않습니다.

## 빌드

Node.js 22 이상에서 `npm ci` 후 `node build.mjs`를 실행합니다. 배포는 Worker, D1 바인딩 `DB`, `drizzle` 마이그레이션, HTTPS 주소가 필요합니다.

표준 참고: https://www.w3.org/TR/webauthn-2/

