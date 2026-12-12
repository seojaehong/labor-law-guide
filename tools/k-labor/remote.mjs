// 원격(HTTP)판 도구 등록 — 각 묶음의 *RemoteSafe 이름만 통과시킨다. stdio 판(server.mjs)은 이 파일을 쓰지 않는다.
// ★ nhis(주민번호 명단)·popbill(발송)·work-rules(법제처, icn1 실측 전)는 불러오지도 않는다 — 홈 폴더 .env 를 읽는 모듈이 섞이지 않게.
// ★ law 묶음(법제처 조회 21개)은 국내 고정 IP 중계(LAW_PROXY_URL·LAW_PROXY_TOKEN)가 둘 다 설정된 배포에서만 싣는다(261212).
//   중계 방식에서는 OC 가 중계 서버에만 있고, lib/law-drf.mjs 는 홈 폴더 .env 를 읽지 않는다.
// ★ HTTP 라우트는 요청마다 McpServer 를 새로 만든다. 등록 함수에 파일·네트워크 I/O 를 넣지 않는다.
import { registerContract, contractRemoteSafe } from './groups/contract.mjs';
import { registerCalc, calcRemoteSafe } from './groups/calc.mjs';
import { registerLeave, leaveRemoteSafe } from './groups/leave.mjs';
import { registerTax, taxRemoteSafe } from './groups/tax.mjs';
import { registerDuties, dutiesRemoteSafe } from './groups/duties.mjs';
import { registerNosa, nosaRemoteSafe } from './groups/nosa.mjs';
import { registerForms, formsRemoteSafe } from './groups/forms.mjs';
import { registerOffice, officeRemoteSafe } from './groups/office.mjs';
import { registerLaw, lawTools } from './groups/law.mjs';
import { toolFailure } from './lib/common.mjs';

const GROUPS = [
  [registerContract, contractRemoteSafe],
  [registerCalc, calcRemoteSafe],
  [registerLeave, leaveRemoteSafe],
  [registerTax, taxRemoteSafe],
  [registerDuties, dutiesRemoteSafe],
  [registerNosa, nosaRemoteSafe],
  [registerForms, formsRemoteSafe],
  [registerOffice, officeRemoteSafe],
];

/** 법제처 중계가 켜졌는가 — 두 값이 다 있어야 한다(하나만 있으면 끈 것으로 본다). K_LABOR_REMOTE_LAW=false 로 긴급 차단 */
/** @param {Record<string, string | undefined>} [env] */
export function remoteLawEnabled(env = process.env) {
  if (String(env.K_LABOR_REMOTE_LAW || '').trim() === 'false') return false;
  return Boolean(String(env.LAW_PROXY_URL || '').trim() && String(env.LAW_PROXY_TOKEN || '').trim());
}

/** 이 배포에서 원격판이 싣는 묶음
 * @param {Record<string, string | undefined>} [env] */
export function remoteGroups(env = process.env) {
  return remoteLawEnabled(env) ? [...GROUPS, [registerLaw, lawTools]] : GROUPS;
}

/** 원격판 도구 이름 — 시작할 때의 env 로 정한다(배포마다 고정)
 * @param {Record<string, string | undefined>} [env] */
export function remoteTools(env = process.env) {
  return remoteGroups(env).flatMap(([, names]) => names);
}

export const REMOTE_TOOLS = remoteTools();

// Observe only the outcome. Neither the arguments nor the returned content
// enter the usage callback. SDK validation failures do not invoke a handler.
export function observeRemoteResults(server, onResult) {
  return {
    registerTool(name, config, handler) {
      return server.registerTool(name, config, async (...args) => {
        try {
          const value = await handler(...args);
          onResult(value?.[toolFailure] ?? (value?.isError === true ? 'internal_error' : null));
          return value;
        } catch (error) {
          onResult('internal_error');
          throw error;
        }
      });
    },
  };
}

// 허용 이름만 넘기는 얇은 대리 서버. 옛 server.tool() 은 title·annotations 가 없어 디렉터리 요건을 못 넘으므로 막는다.
function only(server, allowed) {
  return {
    registerTool(name, ...rest) {
      if (allowed.includes(name)) return server.registerTool(name, ...rest);
    },
    tool(name) {
      throw new Error(`원격판은 server.tool() 을 받지 않습니다(title·annotations 없음): ${name}`);
    },
  };
}

/** @param {any} server @param {Record<string, string | undefined>} [env] */
export function registerRemote(server, env = process.env) {
  for (const [register, names] of remoteGroups(env)) register(only(server, names));
}
