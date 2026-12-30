// 에이전트 앱별 연결 안내 — 자료는 tools/k-labor/lib/agent-apps.mjs(`k-labor setup <앱>` 과 같은 자료).
// 근거·확인 정도는 docs/office/agent-apps-preview-261212.md(261212·261213 조사).
// 보여 주는 방식의 서버 쪽 판정은 tools/k-labor/lib/agent-display.mjs(CLIENT_RULES) — preview 값과 맞춘다.
import { SITE_URL } from '@/lib/constants';
import { agentApps, PREVIEW_LABEL as LABEL, type AgentApp as App, type PreviewIn as Preview } from '../../tools/k-labor/lib/agent-apps.mjs';

export const FILES_MCP_URL = `${SITE_URL}/api/mcp/files`;

/** viewer = 대화 안 뷰어(쪽 넘기기·편집기 버튼) · link = 일의 무늬 편집기 링크로 넘어감 */
export type PreviewIn = Preview;
export type AgentApp = App;

export const AGENT_APPS: AgentApp[] = agentApps(SITE_URL);

export const PREVIEW_LABEL: Record<PreviewIn, string> = LABEL;
