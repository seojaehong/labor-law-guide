// 원격 파일 도구 설정 — 환경변수가 다 있을 때만 켠다. 하나라도 없으면 /api/mcp/files 와 OAuth 경로는 404 이고
// 지금의 공개 끝점(/api/mcp/mcp)은 아무것도 바뀌지 않는다.
//
//   MCP_OAUTH_SECRET          토큰 서명 비밀값(32자 이상). 바꾸면 모든 로그인이 끝난다.
//   DOC_FILES_ALLOWED_EMAILS  로그인할 수 있는 이메일(쉼표, '@회사.kr' 은 도메인 전체, '*' 는 누구나). 비우면 아무도 못 한다.
//   DOC_FILES_BUCKET          S3 버킷(서울 ap-northeast-2)
//   DOC_FILES_REGION          기본 ap-northeast-2
//   DOC_FILES_ROLE_ARN        (권장) Vercel OIDC 로 맡을 IAM 역할. 없으면 아래 고정 키
//   DOC_FILES_ACCESS_KEY_ID · DOC_FILES_SECRET_ACCESS_KEY  (대안) 이 버킷만 쓰는 IAM 사용자 키
//   DOC_WORKER_URL · DOC_WORKER_TOKEN  서울 Lambda 작업자(convert-worker) 주소와 토큰
//   RESEND_API_KEY            로그인 코드 메일(뉴스레터와 같은 키)
// 인프라 만들기는 infra/doc-files/README.md.
import { Resend } from 'resend';
import { s3Storage, staticCredentials, webIdentityCredentials } from '../../../tools/k-labor/lib/s3-storage.mjs';
import { workerClient } from '../../../tools/k-labor/lib/remote-files.mjs';
import { SITE_URL } from '@/lib/constants';
import { oauthConfig, type OAuthConfig } from './oauth';

export type DocFilesConfig = {
  oauth: OAuthConfig;
  storage: ReturnType<typeof s3Storage>;
  runJob: ReturnType<typeof workerClient>;
  siteUrl: string;
};

let cached: { key: string; cfg: DocFilesConfig | null } | null = null;

// Vercel 은 함수 요청마다 OIDC 토큰을 x-vercel-oidc-token 머리줄로 준다(로컬은 VERCEL_OIDC_TOKEN).
// 역할 자격 증명은 1시간 캐시되므로 가장 최근 요청의 토큰을 쓴다.
let latestOidc: string | undefined;
export function noteOidcToken(request: Request) {
  const t = request.headers.get('x-vercel-oidc-token');
  if (t) latestOidc = t;
}

export function docFilesConfig(env: Record<string, string | undefined> = process.env): DocFilesConfig | null {
  const key = [env.MCP_OAUTH_SECRET, env.DOC_FILES_BUCKET, env.DOC_FILES_ROLE_ARN, env.DOC_FILES_ACCESS_KEY_ID, env.DOC_WORKER_URL, env.DOC_FILES_ALLOWED_EMAILS].join('|');
  if (cached?.key === key) return cached.cfg;
  cached = { key, cfg: build(env) };
  return cached.cfg;
}

function build(env: Record<string, string | undefined>): DocFilesConfig | null {
  const oauth = oauthConfig(env, SITE_URL);
  const bucket = env.DOC_FILES_BUCKET;
  const region = env.DOC_FILES_REGION || 'ap-northeast-2';
  if (!oauth || !bucket || !env.DOC_WORKER_URL || !env.DOC_WORKER_TOKEN) return null;
  let credentials;
  if (env.DOC_FILES_ROLE_ARN) {
    credentials = webIdentityCredentials({ roleArn: env.DOC_FILES_ROLE_ARN, region, getToken: async () => latestOidc ?? env.VERCEL_OIDC_TOKEN });
  } else if (env.DOC_FILES_ACCESS_KEY_ID && env.DOC_FILES_SECRET_ACCESS_KEY) {
    credentials = staticCredentials(env.DOC_FILES_ACCESS_KEY_ID, env.DOC_FILES_SECRET_ACCESS_KEY);
  } else {
    return null;
  }
  try {
    return {
      oauth,
      storage: s3Storage({ bucket, region, credentials }),
      runJob: workerClient({ url: env.DOC_WORKER_URL, token: env.DOC_WORKER_TOKEN }),
      siteUrl: SITE_URL,
    };
  } catch {
    return null;
  }
}

/** 로그인 코드 메일. 코드 말고는 아무것도 싣지 않는다 */
export async function sendLoginCode(email: string, code: string, clientName?: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY 가 없습니다');
  const who = clientName ? `「${clientName.replace(/[<>&"]/g, '')}」에서 ` : '';
  const r = await new Resend(key).emails.send({
    from: '일의 무늬 <news@yellowenvelope.kr>',
    to: email,
    subject: `일의 무늬 문서 도구 로그인 코드 ${code}`,
    text: `${who}일의 무늬 문서 도구에 로그인하려고 합니다.\n\n로그인 코드: ${code}\n\n10분 안에 입력하세요. 직접 요청하지 않았다면 이 메일은 무시하세요.`,
  });
  if (r.error) throw new Error(`메일을 보내지 못했습니다: ${r.error.name ?? 'error'}`);
}
