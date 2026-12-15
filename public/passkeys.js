import {browserSupportsWebAuthn, startAuthentication, startRegistration} from '@simplewebauthn/browser';

const section = document.querySelector('#private');
const status = section.querySelector('[role="status"]');
const locked = section.querySelector('#locked');
const unlocked = section.querySelector('#unlocked');
const controls = section.querySelectorAll('button');

async function call(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), {status: response.status});
  return result;
}

function showLocked() {
  locked.hidden = false;
  unlocked.hidden = true;
  section.querySelector('#notes').replaceChildren();
  section.querySelector('#keys').replaceChildren();
}

function displayAccount(account, keys) {
  const cards = section.querySelector('#notes');
  cards.replaceChildren(...account.notes.map((note) => {
    const card = document.createElement('article');
    const heading = document.createElement('h3');
    const copy = document.createElement('p');
    heading.textContent = note.title;
    copy.textContent = note.body;
    card.append(heading, copy);
    return card;
  }));
  const list = section.querySelector('#keys');
  list.replaceChildren(...keys.map((key) => {
    const item = document.createElement('li');
    const label = document.createElement('span');
    const remove = document.createElement('button');
    label.textContent = key.name + ' · ' + new Date(key.created).toLocaleString('ko-KR');
    remove.type = 'button';
    remove.textContent = '삭제';
    remove.setAttribute('aria-label', key.name + ' 삭제');
    remove.disabled = keys.length <= 1;
    remove.addEventListener('click', () => run(async () => {
      await call('/api/passkeys/delete', {id: key.id});
      await refresh();
      status.textContent = '패스키를 삭제했습니다.';
    }));
    item.append(label, remove);
    return item;
  }));
  locked.hidden = true;
  unlocked.hidden = false;
}

async function refresh() {
  try {
    const account = await call('/api/private/me');
    const {keys} = await call('/api/passkeys');
    displayAccount(account, keys);
  } catch (error) {
    showLocked();
    if (error.status !== 401) throw error;
  }
}

let busy = false;
async function run(action, requireAuthn = false) {
  if (busy) return;
  if (requireAuthn && !browserSupportsWebAuthn()) {
    status.textContent = '이 브라우저에서 패스키를 사용할 수 없습니다.';
    return;
  }
  try {
    busy = true;
    controls.forEach((button) => { button.disabled = true; });
    status.textContent = '';
    await action();
  } catch (error) {
    status.textContent = ['NotAllowedError', 'AbortError'].includes(error.name)
      ? '패스키 요청이 취소되었거나 제한 시간이 지났습니다.' : (error.message || '다시 시도하세요.');
  } finally {
    busy = false;
    controls.forEach((button) => { button.disabled = false; });
  }
}

async function register(add) {
  const name = section.querySelector(add ? '#extra-name' : '#first-name').value.trim();
  if (!name) {
    status.textContent = '패스키 이름을 입력하세요.';
    return;
  }
  const optionsJSON = await call('/api/register/options', {name, add});
  const response = await startRegistration({optionsJSON});
  await call(add ? '/api/passkeys/verify' : '/api/register/verify', response);
  if (add) await refresh();
  status.textContent = add ? '패스키를 추가했습니다.' : '실습 계정을 만들었습니다. 등록한 패스키로 로그인하세요.';
}

section.querySelector('#create').addEventListener('click', () => run(() => register(false), true));
section.querySelector('#add').addEventListener('click', () => run(() => register(true), true));
section.querySelector('#login').addEventListener('click', () => run(async () => {
  const optionsJSON = await call('/api/login/options', {});
  const response = await startAuthentication({optionsJSON});
  await call('/api/login/verify', response);
  await refresh();
  status.textContent = '패스키로 로그인했습니다.';
}, true));
section.querySelector('#logout').addEventListener('click', () => run(async () => {
  await call('/api/logout', {});
  showLocked();
  status.textContent = '로그아웃했습니다.';
}));
run(refresh);
