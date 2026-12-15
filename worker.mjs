import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';

const encoder = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);
const random = () => crypto.randomUUID();
const flow = '__Host-t08-flow';
const auth = '__Host-t08-session';
const challengeLifetime = 120;
const hour = 3600;
const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const bytes = (value) => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (item) => item.charCodeAt(0));
const hash = async (value) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
const cookie = (name, value, age) => `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const readCookie = (request, name) => request.headers.get('Cookie')?.split(';').map((item) => item.trim())
  .find((item) => item.startsWith(name + '='))?.slice(name.length + 1);
const json = (body, status = 200, setCookie) => Response.json(body, {
  status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(setCookie && {'Set-Cookie': setCookie})},
});
const fail = (status, error) => json({error}, status);

async function getSession(request, db) {
  const token = readCookie(request, auth);
  if (!token) return null;
  return db.prepare('SELECT id, owner FROM sessions WHERE id = ? AND expires > ?').bind(await hash(token), now()).first();
}

async function saveChallenge(db, purpose, options, owner = null, name = null) {
  const id = random();
  await db.batch([
    db.prepare('DELETE FROM challenges WHERE expires <= ?').bind(now()),
    db.prepare('INSERT INTO challenges VALUES (?, ?, ?, ?, ?, ?)').bind(id, purpose, options.challenge, owner, name, now() + challengeLifetime),
  ]);
  return json(options, 200, cookie(flow, id, challengeLifetime));
}

// Delete and return the challenge in one operation to prevent duplicate use.
function takeChallenge(request, db, purpose) {
  const id = readCookie(request, flow);
  if (!id) return null;
  return db.prepare('DELETE FROM challenges WHERE id = ? AND purpose = ? AND expires > ? RETURNING challenge, owner, name')
    .bind(id, purpose, now()).first();
}

async function registrationOptions(request, db, url) {
  const session = await getSession(request, db);
  const body = await request.json();
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 48) return fail(400, '패스키 이름을 1~48자로 입력하세요.');
  const adding = body.add === true;
  if (adding && !session) return fail(401, '먼저 패스키로 로그인하세요.');
  if (!adding && session) return fail(409, '새 실습 계정을 만들려면 로그아웃하세요.');
  const owner = adding ? session.owner : random();
  const existing = adding ? (await db.prepare('SELECT id FROM credentials WHERE owner = ?').bind(owner).all()).results : [];
  const options = await generateRegistrationOptions({
    rpName: '동희의 소개 노트', rpID: url.hostname, userName: '실습-' + owner.slice(0, 8),
    userID: encoder.encode(owner), attestationType: 'none', excludeCredentials: existing,
    authenticatorSelection: {residentKey: 'required', userVerification: 'required'},
  });
  return saveChallenge(db, adding ? 'add' : 'register', options, owner, name);
}

async function verifyRegistration(request, db, url, adding) {
  const session = await getSession(request, db);
  const state = await takeChallenge(request, db, adding ? 'add' : 'register');
  if (!state) return fail(400, '등록 요청이 만료되었거나 이미 사용되었습니다.');
  if (adding && session?.owner !== state.owner) return fail(403, '이 계정의 등록 요청이 아닙니다.');
  const response = await request.json();
  let result;
  try {
    result = await verifyRegistrationResponse({
      response, expectedChallenge: state.challenge, expectedOrigin: url.origin,
      expectedRPID: url.hostname, requireUserVerification: true,
    });
  } catch {
    return fail(400, '패스키 등록 응답을 확인할 수 없습니다.');
  }
  if (!result.verified || !result.registrationInfo) return fail(400, '패스키 등록을 확인할 수 없습니다.');
  const {credential} = result.registrationInfo;
  const insert = db.prepare('INSERT INTO credentials VALUES (?, ?, ?, ?, ?, ?)')
    .bind(credential.id, state.owner, b64(credential.publicKey), credential.counter, state.name, new Date().toISOString());
  if (adding) {
    await insert.run();
  } else {
    const example = state.owner.slice(0, 8);
    const notes = [
      ['가상 프로젝트 메모', '달빛 항로 ' + example + '의 튜토리얼 이탈 구간을 검토한다.'],
      ['가상 지원 후보', '모래별 스튜디오 ' + example + '의 게임 데이터 직무를 살펴본다.'],
      ['가상 회고', '오늘 실습 ' + example + '에서 지표 정의와 검증 조건을 먼저 맞췄다.'],
    ];
    await db.batch([
      db.prepare('INSERT INTO accounts VALUES (?)').bind(state.owner),
      insert,
      ...notes.map(([title, body], index) => db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?)').bind(state.owner, index, title, body)),
    ]);
  }
  return json({registered: true}, 201);
}

async function verifyLogin(request, db, url) {
  const state = await takeChallenge(request, db, 'login');
  if (!state) return fail(400, '로그인 요청이 만료되었거나 이미 사용되었습니다.');
  const response = await request.json();
  if (typeof response?.id !== 'string') return fail(401, '패스키를 확인할 수 없습니다.');
  const key = await db.prepare('SELECT id, owner, public_key, counter FROM credentials WHERE id = ?').bind(response.id).first();
  if (!key || response.response?.userHandle !== b64(encoder.encode(key.owner))) return fail(401, '패스키를 확인할 수 없습니다.');
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response, expectedChallenge: state.challenge, expectedOrigin: url.origin, expectedRPID: url.hostname,
      requireUserVerification: true, credential: {id: key.id, publicKey: bytes(key.public_key), counter: key.counter},
    });
  } catch {
    return fail(401, '패스키 서명을 확인할 수 없습니다.');
  }
  if (!result.verified) return fail(401, '패스키 서명을 확인할 수 없습니다.');
  const updated = await db.prepare('UPDATE credentials SET counter = ? WHERE id = ? AND counter = ? RETURNING id')
    .bind(result.authenticationInfo.newCounter, key.id, key.counter).first();
  if (!updated) return fail(401, '패스키 상태가 바뀌었습니다. 다시 로그인하세요.');
  const old = await getSession(request, db);
  const token = random() + random();
  const [created] = await db.batch([
    db.prepare('INSERT INTO sessions SELECT ?, owner, ? FROM credentials WHERE id = ?').bind(await hash(token), now() + hour, key.id),
    db.prepare('DELETE FROM sessions WHERE expires <= ? OR id = ?').bind(now(), old?.id ?? ''),
  ]);
  if (created.meta.changes !== 1) return fail(401, '패스키를 확인할 수 없습니다.');
  return json({authenticated: true}, 200, cookie(auth, token, hour));
}

async function privateRoute(request, db, path) {
  const session = await getSession(request, db);
  if (!session) return fail(401, '패스키 로그인이 필요합니다.');
  const accountPath = '/api/private/account/';
  if (request.method === 'GET' && (path === '/api/private/me' || path.startsWith(accountPath))) {
    if (path.startsWith(accountPath) && path.slice(accountPath.length) !== session.owner) return fail(403, '이 계정의 자료에 접근할 수 없습니다.');
    // Use the authenticated account for queries, including when clients send an account parameter.
    const notes = await db.prepare('SELECT title, body FROM notes WHERE owner = ? ORDER BY position').bind(session.owner).all();
    return json({owner: session.owner, notes: notes.results});
  }
  if (request.method === 'GET' && path === '/api/passkeys') {
    const keys = await db.prepare('SELECT id, name, created FROM credentials WHERE owner = ? ORDER BY created, id').bind(session.owner).all();
    return json({keys: keys.results});
  }
  if (request.method === 'POST' && path === '/api/passkeys/delete') {
    const body = await request.json();
    if (typeof body?.id !== 'string') return fail(400, '삭제할 패스키가 필요합니다.');
    const deleted = await db.prepare(`DELETE FROM credentials WHERE id = ? AND owner = ?
      AND (SELECT count(*) FROM credentials WHERE owner = ?) > 1 RETURNING id`).bind(body.id, session.owner, session.owner).first();
    if (deleted) return json({deleted: true});
    const own = await db.prepare('SELECT id FROM credentials WHERE id = ? AND owner = ?').bind(body.id, session.owner).first();
    return own ? fail(409, '마지막 패스키는 삭제할 수 없습니다.') : fail(404, '삭제할 패스키를 찾을 수 없습니다.');
  }
  return fail(404, '요청한 경로가 없습니다.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith('/api/')) {
      const asset = PUBLIC_ASSETS[path === '/index.html' ? '/' : path];
      if (!asset || !['GET', 'HEAD'].includes(request.method)) return new Response('Not found', {status: 404});
      return new Response(request.method === 'HEAD' ? null : asset.body, {
        headers: {'Content-Type': asset.type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"},
      });
    }
    if (request.method === 'POST' && request.headers.get('Origin') !== url.origin) return fail(403, '같은 사이트에서만 보낼 수 있는 요청입니다.');
    const db = env.DB;
    try {
      if (request.method === 'POST') {
        if (path === '/api/register/options') return await registrationOptions(request, db, url);
        if (path === '/api/register/verify') return await verifyRegistration(request, db, url, false);
        if (path === '/api/passkeys/verify') return await verifyRegistration(request, db, url, true);
        if (path === '/api/login/options') {
          return await saveChallenge(db, 'login', await generateAuthenticationOptions({rpID: url.hostname, userVerification: 'required'}));
        }
        if (path === '/api/login/verify') return await verifyLogin(request, db, url);
        if (path === '/api/logout') {
          const session = await getSession(request, db);
          if (session) await db.prepare('DELETE FROM sessions WHERE id = ?').bind(session.id).run();
          return json({authenticated: false}, 200, cookie(auth, '', 0));
        }
      }
      if (path.startsWith('/api/private/') || path.startsWith('/api/passkeys')) return await privateRoute(request, db, path);
      return fail(404, '요청한 경로가 없습니다.');
    } catch (error) {
      if (error instanceof SyntaxError) return fail(400, '요청 형식을 확인하세요.');
      return fail(503, '잠시 후 다시 시도하세요.');
    }
  },
};
