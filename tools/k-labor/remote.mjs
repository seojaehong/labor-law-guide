// 원격(HTTP)판 도구 등록 — 각 묶음의 *RemoteSafe 이름만 통과시킨다. stdio 판(server.mjs)은 이 파일을 쓰지 않는다.
// ★ nhis(주민번호 명단)·popbill(발송)·work-rules(법제처, icn1 실측 전)는 불러오지도 않는다 — 홈 폴더 .env 를 읽는 모듈이 섞이지 않게.
// ★ HTTP 라우트는 요청마다 McpServer 를 새로 만든다. 등록 함수에 파일·네트워크 I/O 를 넣지 않는다.
import { registerContract, contractRemoteSafe } from './groups/contract.mjs';
import { registerCalc, calcRemoteSafe } from './groups/calc.mjs';
import { registerLeave, leaveRemoteSafe } from './groups/leave.mjs';
import { registerTax, taxRemoteSafe } from './groups/tax.mjs';
import { registerDuties, dutiesRemoteSafe } from './groups/duties.mjs';
import { registerNosa, nosaRemoteSafe } from './groups/nosa.mjs';
import { registerForms, formsRemoteSafe } from './groups/forms.mjs';
import { registerOffice, officeRemoteSafe } from './groups/office.mjs';
// 급여관리 묶음은 고객 급여파일을 다뤄 원격 목록이 비어 있다(payrollRemoteHeld). 싣기로 정하면 이 목록만 바뀐다
import { registerPayroll, payrollRemoteSafe } from './groups/payroll.mjs';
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
  [registerPayroll, payrollRemoteSafe],
];

export const REMOTE_TOOLS = GROUPS.flatMap(([, names]) => names);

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

export function registerRemote(server) {
  for (const [register, names] of GROUPS) register(only(server, names));
}
