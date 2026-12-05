import { apiOrigin } from './approval-config.mjs';
const storageKey = 'ship-safety:private-session:v1';
let token = '', activeReceipt = '', adminKey = '', render, last = '', timer;
const pattern = /^[a-f0-9]{64}$/;
const fresh = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), n=>n.toString(16).padStart(2,'0')).join('');
async function send(path, credential, body) {
  const opts = {headers:credential?{Authorization:'Bearer ' + credential}:{},cache:'no-store'};
  if (body !== undefined) {
    opts.method = 'POST';
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const response = await fetch(apiOrigin + path,opts);
  if (!response.ok) {
    const err = Error('Request failed'); err.code = response.status === 403 ? 'permission-denied' : response.status;
    err.conflict = response.status === 409; throw err;
  }
  return response.json();
}
function keep(value) {
  localStorage.setItem(storageKey,value);
  token=value; activeReceipt=''; last='';
}
async function refresh(force=false) {
  const key = token;
  if (!key) { if (last !== 'none' || force) {last='none'; render(null);} return; }
  try {
    const row = await send('/status',key);
    if (token !== key || (!force && last === row.status)) return;
    last=row.status; activeReceipt=row.receipt;
    render({uid:row.receipt},row.status,false);
  } catch (e) {
    if (token !== key) return;
    if (e.code === 404) {token=''; activeReceipt=''; last=''; localStorage.removeItem(storageKey);return refresh(true);}
    if (!last || force) render(null,'error');
  }
}
export async function init(callback) {
  if (!apiOrigin || new URL(apiOrigin).protocol !== 'https:') throw Error('Backend configuration required');
  render=callback;
  const stored=localStorage.getItem(storageKey);
  token = pattern.test(stored || '') ? stored : '';
  await refresh(true);
  clearInterval(timer);
  timer=setInterval(refresh,5000);
}
export async function requestAccess(code) {
  if (!/^\d{6}$/.test(code)) throw Error('생년월일은 6자리 숫자로 입력해 주세요.');
  let row;
  try { row=await send('/birthday/login',null,{code}); }
  catch(e) {
    if (e.code===400) throw Error('유효한 생년월일을 YYYY가 아닌 YYMMDD 형식으로 입력해 주세요.');
    if (e.code===409) throw Error('같은 생년월일의 기존 신청이 여러 건이에요. 관리자에게 문의해 주세요.');
    if (e.code===429) throw Error('신청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
    throw e;
  }
  if (!pattern.test(row.token || '')) throw Error('로그인에 실패했어요. 다시 시도해 주세요.');
  keep(row.token);
  last=row.status; activeReceipt=row.receipt;
  render({uid:row.receipt},row.status,false);
}
export async function connect(key) {
  if (!pattern.test(key)) throw Error('개인 연결 키를 확인해 주세요.');
  let row;
  try { row=await send('/status',key); } catch { throw Error('연결 키를 확인할 수 없어요.'); }
  if (row.status !== 'approved') throw Error('아직 승인되지 않았거나 권한이 회수된 키예요.');
  keep(key);
  await refresh(true);
}
export async function logout() { token=''; last=''; localStorage.removeItem(storageKey); await refresh(true); }
export function connectionKey() {
  if (last !== 'approved') throw Error('승인된 경우에만 연결 키를 확인할 수 있어요.');
  return token;
}
export async function adminLogin(key) {
  if (!pattern.test(key) && !/^[0-9]{8}$/.test(key)) throw Error('관리자 키를 확인해 주세요.');
  try { await send('/admin/requests',key); } catch(e) { throw Error(e.code === 429 ? '관리자 번호 입력 횟수를 초과했어요. 잠시 후 다시 시도하거나 복구 키를 사용하세요.' : '관리자 키로 연결하지 못했어요.'); }
  adminKey=key;
}
export function canUnlock() { return pattern.test(adminKey); }
export function unlockPin() { return send('/admin/unlock',adminKey,{}); }
export function adminLogout() { adminKey=''; return refresh(true); }
export async function requests() {
  return (await send('/admin/requests',adminKey)).map(row=>({...row,id:row.receipt}));
}
export function approveBirthday(code) { return send('/admin/birthday',adminKey,{code}); }
export function decide(receipt,status) { return send('/admin/decision',adminKey,{receipt,status}); }
export async function load(uid) {
  if (uid !== activeReceipt || last !== 'approved') throw Error('Account changed');
  const data = await send('/data',token);
  return [data.bank,{state:data.state,revision:data.revision}];
}
export async function save(uid,state,expected) { if (uid !== activeReceipt || last !== 'approved') throw Error('Account changed'); return (await send('/progress',token,{state,expected})).revision; }
