// labor-law-guide(일의 무늬) 계산 도구를 사용자처럼 돌려 증거를 남긴다.
// 실행(저장소 루트): node .claude/skills/verify-llg/scripts/verify.mts <doctor|drive|list> [--feature <id>|all] [--base <url>] [--out <dir>]
// 합성 입력만 쓴다. 입력·결과는 서버에 저장되지 않는 브라우저 계산이다.
import type { Page, Route, Request, ConsoleMessage, Dialog } from 'playwright';
import { editorMarkers, hwpReviewJourney } from './hwp-editor-review.mts';
import { interceptAnalytics, isAnalyticsBatch } from './analytics-wire.mts';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { NEW_YEAR_AREA_LABEL, newYearEdition } from '../../../../src/content/laws-newyear.ts';
import { bannedHits } from '../../../../src/lib/tool-kit/banned.ts';

const require = createRequire(import.meta.url);
const { chromium }: typeof import('playwright') = require('playwright');

const args = process.argv.slice(2);
const cmd = args[0] ?? 'list';
const opt = (k: string, d?: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const BASE = (opt('base', 'https://yellowenvelope.kr') as string).replace(/\/$/, '');
const RUN = opt('run', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)) as string;
const OUT = resolve(opt('out', `artifacts/verify-llg/${RUN}`) as string);
const VIEWPORTS = [{ name: 'pc', width: 1280, height: 900 }, { name: 'mobile', width: 390, height: 844 }];

type DriveReport = {
  feature: string; viewport: string; url: string; http?: number; steps: Step[];
  banned: string[]; overflow: boolean; consoleErrors: string[]; thirdPartyConsole: string[]; screenshot: string;
};
type Step = { name: string; expect: string | RegExp; got: string; ok: boolean };
type Journey = (p: Page, step: (name: string, expect: string | RegExp, got: string) => void) => Promise<void>;

const answer = async (p: Page, sel = 'section[aria-live]') => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();

// 사업자번호로 인원 불러오기(BizNoLookup) → 4명 이하·5명 이상 분기. 공단 응답은 합성 사업장으로 바꿔 끼운다.
// #131 이 호출만 master 에 들이고 정의(codex f25d1a6)는 빠져 휴업수당·일할계산 드라이브가 ReferenceError 로 멈췄다(261104)
async function workplaceScaleJourney(p: Page, step: (name: string, expect: string | RegExp, got: string) => void): Promise<void> {
  const open = p.getByRole('button', { name: '사업자등록번호로 불러오기', exact: true });
  const present = (await open.count()) === 1 && (await open.isVisible());
  step('사업자등록번호로 인원 확인 입구', 'true', String(present));
  if (!present) return;
  let count = 4;
  const pattern = '**/api/tools/workplace?bizNo=*';
  await p.route(pattern, async (route: Route) => {
    await route.fulfill({ json: { ok: true, rows: [{ bizNo: '0000000000', name: '합성 사업장', address: '', headcount: count, since: null, industry: null }] } });
  });
  try {
    await open.click();
    await p.getByLabel('사업자등록번호', { exact: true }).fill('0000000000');
    for (const headcount of [4, 5]) {
      count = headcount;
      await p.getByRole('button', { name: '불러오기', exact: true }).click();
      await p.locator('[data-bizno-applied]').filter({ hasText: `상시 ${headcount}명` }).waitFor();
      const label = headcount === 4 ? '4명 이하' : '5명 이상';
      step(`공단 인원 ${headcount}명 → ${label} 분기`, 'true', String(await p.getByLabel(label, { exact: true }).isChecked()));
    }
  } finally {
    await p.unroute(pattern);
  }
}

// Cloudflare Turnstile(사진 업로드 봇 확인) iframe. 자기 CSP·개발자도구 감지 로그를 console.error 로 낸다 — 우리 페이지의 오류가 아니다
const THIRD_PARTY_FRAMES = [/^https:\/\/challenges\.cloudflare\.com\//];

// 기능마다 경로와 사용자 동작. 기대값은 손으로 센 값이다(features/<id>.md 와 같다).
// waitUntil 'load' = 헤드리스에서 networkidle 에 닿지 않는 화면(Turnstile 이 챌린지를 계속 돌린다). 그런 화면은 여정이 하이드레이션을 기다린다
const FEATURES: Record<string, { path: string; journey: Journey; waitUntil?: 'load' | 'networkidle' }> = {
  'laws-newyear': {
    path: '/laws/2027',
    journey: async (p, step) => {
      const edition = newYearEdition(2027);
      if (!edition || !edition.items.length) throw new Error('2027년 판과 핵심 항목이 필요합니다.');
      await p.addLocatorHandler(p.getByRole('dialog', { name: '오늘의 일 뉴스레터 안내' }), async dialog => {
        await dialog.getByRole('button', { name: '안내 창 닫기' }).click();
      });
      const cards = p.locator('article.ny-card');
      await cards.first().locator('.ny-when strong').waitFor();
      step('제목에 연도 표시', '2027년', await p.getByRole('heading', { level: 1 }).innerText());
      step('시간급', '10,700원', await p.locator('.ny-rates').innerText());
      step('전체 핵심 항목 수', new RegExp(`^${edition.items.length}$`), String(await cards.count()));
      const area = edition.items[0].area;
      const expected = edition.items.filter(i => i.area === area).map(i => i.id).sort();
      const group = p.getByRole('group', { name: '분야', exact: true });
      const chip = group.getByRole('button', { name: NEW_YEAR_AREA_LABEL[area], exact: true });
      await chip.click();
      step('공유 주소에 분야 표시', /^true$/, String(new URL(p.url()).searchParams.get('area') === area));
      await p.reload({ waitUntil: 'networkidle' });
      await cards.first().locator('.ny-when strong').waitFor();
      const actual = await cards.evaluateAll(nodes => nodes.map(n => n.id).sort());
      step('새로고침 후에도 선택한 분야의 항목만 표시', /^true$/, String(JSON.stringify(actual) === JSON.stringify(expected)));
      step('분야 선택 후 가로 넘침', /^false$/, String(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
      const [ppt] = await Promise.all([
        p.waitForEvent('download', { timeout: 60_000 }),
        p.getByRole('button', { name: 'PPT로 받기', exact: true }).click(),
      ]);
      step('PPT 다운로드 파일명', /^2027_새해_달라지는_노동관계법령\.pptx$/, ppt.suggestedFilename());
      const file = resolve(OUT, `laws-newyear-${p.viewportSize()?.width}.pptx`);
      await ppt.saveAs(file);
      step('PPT 파일 크기(바이트)', /^[1-9]\d*$/, String(statSync(file).size));
      const PptxGenJS = require('pptxgenjs') as typeof import('pptxgenjs').default;
      const template = new PptxGenJS();
      template.layout = 'LAYOUT_WIDE';
      for (let i = 0; i < 3; i++) {
        const slide = template.addSlide();
        slide.addShape('line', { x: 1, y: 0.6, w: 11, h: 0, line: { color: '966E26' } });
        slide.addText('합성 양식', { x: 1, y: 1, w: 3, h: 1 });
      }
      const buffer = Buffer.from(await template.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
      const [picker] = await Promise.all([
        p.waitForEvent('filechooser'),
        p.getByRole('button', { name: '우리 회사 양식으로 받기', exact: true }).click(),
      ]);
      const [company] = await Promise.all([
        p.waitForEvent('download', { timeout: 60_000 }),
        picker.setFiles({ name: 'sample.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer }),
      ]);
      step('회사 양식 다운로드 파일명', /^2027_새해_달라지는_노동관계법령_회사양식\.pptx$/, company.suggestedFilename());
      const companyFile = resolve(OUT, `laws-newyear-company-${p.viewportSize()?.width}.pptx`);
      await company.saveAs(companyFile);
      step('회사 양식 파일 크기(바이트)', /^[1-9]\d*$/, String(statSync(companyFile).size));
      await group.getByRole('button', { name: '전체', exact: true }).click();
      step('전체로 복귀', new RegExp(`^${edition.items.length}$`), String(await cards.count()));
    },
  },
  'hwp-editor-toego': {
    path: '/hwp-editor',
    journey: (p, step) => hwpReviewJourney(p, step, OUT),
  },
  // 퇴고 체험 — 점검은 브라우저 안에서 돈다. 기대값은 엔진 걸림을 손으로 센 값(features/toego.md)
  toego: {
    path: '/tools/toego',
    journey: async (p, step) => {
      const MARK = '합성표지글';
      const sent: string[] = [];
      p.on('request', (r: { url(): string; postData(): string | null }) => {
        if (!isAnalyticsBatch(r.url())) sent.push(`${r.url()} ${r.postData() ?? ''}`);
      });
      const summary = p.locator('[data-toego-summary]');
      await p.getByRole('button', { name: '예시: 보고서', exact: true }).click();
      await summary.waitFor();
      step('예시 보고서 요약', '반드시 교정 3곳 · 문맥 확인 6곳', await summary.innerText());
      step('예시 보고서 → 문서 종류 컨설팅', 'true', String(await p.getByRole('button', { name: /^컨설팅/ }).getAttribute('aria-pressed')));
      const mark = p.locator('[data-toego-original] mark').filter({ hasText: /^할수$/ }).first();
      step('원문 표시 — 「할수」 반드시 교정', 'A', String(await mark.getAttribute('data-grade')));
      step('걸린 곳 — 띄어쓰기 근거 조항', /제42항/, await p.locator('[data-toego-check="spacing"]').innerText());
      step('걸린 곳 — 문체 출처', /im-not-ai/, await p.locator('[data-toego-check="prose"]').innerText());
      // 직접 입력 — 점검하는 동안 요청 0, 어떤 요청에도 글이 실리지 않는다
      await p.getByLabel('점검할 글', { exact: true }).fill(`${MARK} 문서를 검토할수 있다 .`);
      const before = sent.length;
      await p.getByRole('button', { name: '점검하기', exact: true }).click();
      await summary.filter({ hasText: '반드시 교정 2곳' }).waitFor();
      step('직접 입력 요약', '반드시 교정 2곳 · 문맥 확인 0곳', await summary.innerText());
      step('점검하는 동안 네트워크 요청 수', /^0$/, String(sent.length - before));
      // 주민등록번호 모양 — 점검하지 않고 엔진 문구로 멈춘다
      await p.getByLabel('점검할 글', { exact: true }).fill(`첫 줄\n${MARK} 900101-1234567`);
      await p.getByRole('button', { name: '점검하기', exact: true }).click();
      const stop = p.locator('[data-toego-stop]');
      await stop.waitFor();
      step('주민등록번호 모양 멈춤', /주민등록번호 모양의 숫자가 있어 멈췄습니다[\s\S]*해당 줄: 2줄/, await stop.innerText());
      // 40만 자 초과 — 엔진 사유 그대로 멈춘다
      await p.getByLabel('점검할 글', { exact: true }).fill('가'.repeat(400_001));
      await p.getByRole('button', { name: '점검하기', exact: true }).click();
      await stop.filter({ hasText: '40만 자 초과' }).waitFor();
      step('40만 자 초과 멈춤', '40만 자 초과 — 글을 나눠서 다시 점검해 주세요.', await stop.innerText());
      step('글이 실린 요청 수', /^0$/, String(sent.filter((s) => s.includes(MARK) || s.includes(encodeURIComponent(MARK))).length));
    },
  },
  'council-graph': {
    path: '/tools/council-graph',
    journey: async (p, step) => {
      await p.getByRole('button', { name: '가상 예시 보기' }).click();
      const summary = p.getByText(/^가상 예시 · 회의/);
      await summary.waitFor();
      step('가상 예시 요약', /회의 3건 · 안건 7건 · 이월 2번 · 이행 3건 · 고충 2건 · 기한 경과 3건/, await summary.innerText());
      await p.locator('[data-testid="council-graph"] canvas').first().waitFor();
      step('그래프 캔버스(sigma)', 'true', String((await p.locator('[data-testid="council-graph"] canvas').count()) > 0));
      const shown = async () => Number((await p.getByTestId('shown-count').innerText()).replace(/\D/g, ''));
      const all = await shown();
      await p.getByLabel('기한 지난 이행·고충만').check();
      const open = await shown();
      step('기한 지난 것만 — 노드가 줄어든다', 'true', String(open > 0 && open < all));
      await p.getByLabel('기한 지난 이행·고충만').uncheck();
      await p.getByLabel('기간 시작').fill('2026-06-01');
      await p.getByLabel('기간 끝').fill('2026-06-30');
      step('기간 2026-06 — 노드가 줄어든다', 'true', String((await shown()) < all));
    },
  },
  headcount: {
    path: '/tools/headcount',
    journey: async (p, step) => {
      step('첫 화면 답', /5인 이상|5인 이상 사업장이 되는 날이 없습니다/, await answer(p));
    },
  },
  'branch-directory': {
    path: '/tools/branch-directory',
    journey: async (p, step) => {
      const box = p.getByLabel('사업장 주소');
      const go = async (addr: string) => {
        await box.fill(addr);
        await p.getByRole('button', { name: '찾기' }).click();
        await p.locator('[data-notice]').waitFor({ timeout: 30000 });
      };
      await go('충청북도 청주시 상당구 상당로81번길 63 (서문동)');
      step('안내문(관리지사 우선)', '관리지사를 먼저 확인', await answer(p, '[data-notice]'));
      step('근복 청주지사 확정', /주소로 찾은 지사.*청주지사/, await answer(p, '[data-agency=comwel]'));
      step('서문동 담당 행 강조', '043-229-5128', await answer(p, '[data-agency=comwel] tr[data-hit="1"]'));
      step('건보 청주동부지사', '청주동부지사', await answer(p, '[data-agency=nhis]'));
      step('연금 동청주지사', '동청주지사', await answer(p, '[data-agency=nps]'));
      await go('서울특별시 영등포구 여의공원로 101');
      step('건보 동 모름 → 후보 2곳', /후보 2곳.*영등포남부지사.*영등포북부지사/, await answer(p, '[data-agency=nhis]'));
    },
  },
  'mandate-forms': {
    path: '/tools/mandate-forms',
    journey: async (p, step) => {
      await p.addLocatorHandler(p.getByRole('dialog', { name: '오늘의 일 뉴스레터 안내' }), async dialog => {
        await dialog.getByRole('button', { name: '안내 창 닫기' }).click();
      });
      const root = p.locator('[data-mandate-forms]');
      const agency = root.getByRole('region', { name: '맡는 곳(대행기관)' });
      const client = root.getByRole('region', { name: '맡기는 사업장' });
      const make = root.getByRole('button', { name: 'PDF 만들기' });
      const birth = '주민등록번호 앞부분(뒤 첫 1자리까지)';
      const results = root.locator('[data-result]');
      const remember = root.getByLabel('이 브라우저에 맡는 곳 정보 기억하기');
      const stored = () => p.evaluate(() => localStorage.getItem('mandate-forms.agency'));
      const width = p.viewportSize()?.width;
      const nonStatic: string[] = [];
      p.on('request', r => {
        const url = new URL(r.url());
        if (url.protocol === 'blob:' || url.protocol === 'data:' || isAnalyticsBatch(url.href)) return;
        if (url.origin !== new URL(BASE).origin || url.pathname.startsWith('/api/') || r.method() !== 'GET') {
          // 방문 통계가 이따금 덧붙이는 신호. 입력한 값이 하나라도 실리면 그대로 걸린다
          const signal = /^https:\/\/(stats\.g\.doubleclick\.net\/g\/collect|www\.google\.[a-z.]+\/ads\/ga-audiences)$/.test(url.origin + url.pathname);
          let sent = url.href + (r.postData() ?? '');
          try { sent = decodeURIComponent(sent); } catch { /* 원문으로 본다 */ }
          if (signal && !/달빛|별빛|가나솔|다라봄|00000000|0000000111122|0008142673|0009234581|920814|031126|data:image/.test(sent)) return;
          nonStatic.push(`${r.method()}:${url.origin}${url.pathname}`);
        }
      });
      const names = ['보험사무대행기관 사무위탁서', '건강보험 EDI 업무대행 위임장', '국민연금 웹 EDI 업무대행 신청서'];
      for (const name of names) step(name, 'true', String(await root.getByLabel(name, { exact: true }).isChecked()));
      step('승낙 기본 꺼짐', 'false', String(await root.getByLabel('사무위탁서 아래 수탁 승낙란도 채우기').isChecked()));
      step('기억하기 기본 꺼짐', 'false', String(await remember.isChecked()));
      step('기본 직접 날인 두 곳', /^2$/, String(await root.getByRole('button', { name: '직접 날인', pressed: true }).count()));
      await root.getByLabel('사무위탁서 아래 수탁 승낙란도 채우기').check();
      await agency.getByLabel('대행기관명').fill('가상달빛센터');
      await client.getByLabel('사업장명', { exact: true }).fill('모의별빛상점');
      for (const [section, owner, address, number] of [
        [agency, '가나솔', '가상시 달빛로 17', '0008142673'],
        [client, '다라봄', '모의시 별빛길 38', '0009234581'],
      ] as const) {
        await section.getByLabel('대표자 성명').fill(owner);
        await section.getByLabel('주소').fill(address);
        await section.getByLabel('사업장관리번호', { exact: true }).fill(number + '0');
        await section.getByLabel('사업자등록번호').fill(number);
      }
      await agency.getByLabel(birth).fill('920814-5');
      step('필수 칸 표시', /^true$/, String(await client.getByLabel(birth).getAttribute('aria-required')));
      await client.getByLabel('주소').fill('합성 920814 5000000');
      await client.getByLabel(birth).fill('031126-4000000');
      await client.getByLabel('법인등록번호').fill('920814-5000000');
      // Scroll before submitting so the newsletter handler can dismiss the scroll-triggered dialog.
      await make.hover();
      await make.click();
      step('전체 번호 거절', '뒤 첫 1자리까지만', await results.innerText());
      step('법인번호 칸의 주민번호 거절', '주민등록번호로 보이는 번호', await results.innerText());
      step('오류 목록 초점', 'true', String(await results.locator('[role=alert]').evaluate(el => document.activeElement === el)));
      await client.getByLabel('법인등록번호').clear();
      await client.getByLabel(birth).fill('0311264');
      step('주소 오류만 유지', /^1$/, String(await results.getByRole('listitem').count()));
      step('오입력 값 비공개', 'true', String(!/920814|031126/.test(await results.innerText())));
      await client.getByLabel('주소').fill('모의시 별빛길 38');
      step('전체 수정 후 오류 없음', /^0$/, String(await results.getByRole('listitem').count()));
      for (const section of [agency, client]) {
        await section.getByText('공단마다 관리번호가 다릅니다').click();
        const number = section.getByLabel('건강보험 사업장관리번호');
        await number.fill('00000000102');
        await number.clear();
        step('번호를 지워도 펼침 유지', 'true', String(await number.isVisible()));
      }
      await client.getByLabel('국민연금 사업장관리번호').fill('00000000203');
      await agency.getByLabel('건강보험 사업장관리번호').fill('00000000102');
      await agency.getByLabel('법인등록번호').fill('0000000111122');
      await remember.check();
      const saved = await stored();
      step('대행기관만 기억', 'true', String(saved?.includes('00000000102') && !/birth7|920814|031126|별빛|다라봄/.test(saved)));
      await remember.uncheck();
      step('해제하면 삭제', 'true', String((await stored()) === null));
      await remember.check();
      const [peer] = await Promise.all([
        p.waitForEvent('popup'), p.evaluate(() => { window.open(location.href, '_blank'); }),
      ]);
      try {
        await peer.waitForLoadState('networkidle');
        const peerRemember = peer.getByLabel('이 브라우저에 맡는 곳 정보 기억하기');
        step('다른 탭에서 기억 불러오기', 'true', String(await peerRemember.isChecked()));
        await peerRemember.uncheck();
        await agency.locator('input[type=checkbox]:not(:checked)').waitFor();
        step('다른 탭에서 해제', 'false', String(await remember.isChecked()));
        await peer.evaluate(() => localStorage.setItem('mandate-forms.agency', '{"name":123}'));
        await peer.reload({ waitUntil: 'networkidle' });
        step('잘못된 저장값 삭제', 'true', String(!await peerRemember.isChecked() && await stored() === null));
      } finally {
        await peer.close();
      }
      await remember.check();
      await p.evaluate(() => localStorage.removeItem('mandate-forms.agency'));
      await agency.getByLabel('전화번호').fill('02-0000-0123');
      step('저장 직전 삭제도 유지', 'true', String(!await remember.isChecked() && await stored() === null));
      await client.getByLabel('법인등록번호').fill('0000000333344');
      await agency.getByLabel('법인등록번호').fill('0000000111122');
      await root.getByLabel('건강보험 지사').fill('가온빛지사장');
      await root.getByLabel('국민연금 지사').fill('마루별지사');
      await root.getByLabel('상시사용근로자수').fill('37');
      await root.getByLabel('사업의 종류').fill('모의제조업');
      await root.getByLabel('사무처리 시작 예정일').fill('2028-02-29');
      await root.getByLabel('작성일', { exact: true }).fill('2027-03-04');
      mkdirSync(OUT, { recursive: true });
      for (const role of ['사업장', '대행기관']) {
        const seal = root.getByRole('group', { name: role + ' 도장', exact: true });
        await seal.getByRole('button', { name: '여기서 만들기' }).click();
        if (role === '대행기관') {
          await seal.getByRole('button', { name: '회사 도장' }).click();
          step('상호 자동 입력', '가상달빛센터', await seal.getByLabel('상호', { exact: true }).inputValue());
        } else {
          step('이름 자동 입력', '다라봄', await seal.getByLabel('이름', { exact: true }).inputValue());
          await seal.getByRole('button', { name: '사각' }).click();
        }
        await seal.getByRole('button', { name: '도장 만들기', exact: true }).click();
        const [png] = await Promise.all([p.waitForEvent('download'), seal.getByRole('button', { name: 'PNG 내려받기' }).click()]);
        const path = resolve(OUT, `seal-${role}-${width}.png`);
        await png.saveAs(path);
        step(role + ' 도장 PNG', 'true', String(statSync(path).size > 100));
        if (role === '사업장') {
          await seal.getByRole('button', { name: '그림 올리기' }).click();
          const upload = seal.getByLabel('도장 그림(PNG)');
          const header = readFileSync(path).subarray(0, 24);
          header.writeUInt32BE(6001, 16);
          await upload.setInputFiles({ name: 'large.png', mimeType: 'image/png', buffer: header });
          await seal.getByText(/크기를 줄여/).waitFor();
          step('디코딩 전 큰 그림 거절', /^0$/, String(await seal.getByRole('img').count()));
          await upload.setInputFiles(path);
          await seal.getByRole('img').waitFor();
        }
      }
      await client.getByLabel('사업장관리번호', { exact: true }).fill('00092345811');
      step('번호 수정 후 도장 두 개 유지', /^2$/, String(await root.getByRole('img', { name: '도장 미리보기' }).count()));
      await make.click();
      await results.getByText('서류가 준비됐어요').waitFor({ timeout: 60000 });
      step('개별 PDF 세 개', /^3$/, String(await results.getByRole('button').count()));
      const viewport = p.viewportSize();
      if (viewport && viewport.width < 500) {
        await p.setViewportSize({ width: 360, height: viewport.height });
        const bannerClose = p.getByRole('button', { name: '뉴스레터 안내 닫기' });
        if (await bannerClose.isVisible()) await bannerClose.click();
        await p.evaluate(() => document.fonts.ready.then(() => window.scrollTo({ top: 0, behavior: 'instant' })));
        step('360px 공단별 번호 두 곳 펼침', /^2$/, String(await root.locator('details[open]').count()));
        step('360px 도장 두 개', /^2$/, String(await root.locator('[role=img]:visible').count()));
        step('360px 결과 세 개', /^3$/, String(await results.locator('button:visible').count()));
        step('360px 완성 화면 가로 넘침', /^0$/, String(await root.evaluate(el => Math.max(
          document.documentElement.scrollWidth - innerWidth, el.scrollWidth - el.clientWidth,
        ))));
        await p.screenshot({ path: resolve(OUT, 'mandate-forms-360.png'), fullPage: true, style: 'nextjs-portal { display: none }' });
        await p.setViewportSize(viewport);
      }
      for (const name of names) {
        const [file] = await Promise.all([
          p.waitForEvent('download'), results.getByRole('button', { name: name + ' 내려받기' }).click(),
        ]);
        step(name + ' 파일명', name + '_모의별빛상점.pdf', file.suggestedFilename());
        const pdf = readFileSync(await file.path());
        step(name + ' PDF', '%PDF', pdf.subarray(0, 4).toString());
        step(name + ' 1MB 미만', 'true', String(pdf.length < 1_000_000));
        writeFileSync(resolve(OUT, `mandate-forms-${width}-${names.indexOf(name) + 1}.pdf`), pdf);
      }
      step('정적 자산과 사용 기록 외 요청', /^0$/, nonStatic.length ? `${nonStatic.length} ${nonStatic.slice(0, 3).join(' ')}` : '0');
      await root.getByLabel(names[1], { exact: true }).uncheck();
      step('선택 변경 후 이전 결과 없음', /^0$/, String(await results.getByRole('button').count()));
      await root.getByLabel(names[2], { exact: true }).uncheck();
      await root.getByLabel('사무위탁서 아래 수탁 승낙란도 채우기').uncheck();
      step('근복만 선택하면 주민번호 입력 없음', /^0$/, String(await root.getByLabel(birth).count()));
      await make.click();
      await results.getByText('서류가 준비됐어요').waitFor();
      step('근복 한 개', /^1$/, String(await results.getByRole('button').count()));
      const agencySeal = root.getByRole('group', { name: '대행기관 도장', exact: true });
      await agencySeal.getByRole('button', { name: '직접 날인' }).click();
      step('쓰지 않는 도장 변경 후 결과 유지', /^1$/, String(await results.getByRole('button').count()));
      await agencySeal.getByRole('button', { name: '그림 올리기' }).click();
      await agencySeal.getByLabel('도장 그림(PNG)').setInputFiles(resolve(OUT, `seal-대행기관-${width}.png`));
      await agencySeal.getByRole('img').waitFor();
      await root.getByLabel('사무위탁서 아래 수탁 승낙란도 채우기').check();
      await make.click();
      await results.getByText('서류가 준비됐어요').waitFor();
      await client.getByRole('button', { name: '사업장 새로 쓰기' }).click();
      step('새 사업장 수탁 승낙 초기화', 'false', String(await root.getByLabel('사무위탁서 아래 수탁 승낙란도 채우기').isChecked()));
      step('사업장 초기화 후 이전 결과 없음', /^0$/, String(await results.getByRole('button').count()));
      step('대행기관 도장만 남음', 'true', String(await agencySeal.getByRole('img').isVisible() && await root.getByRole('img').count() === 1));
      for (const name of names.slice(1)) await root.getByLabel(name, { exact: true }).check();
      step('사업장과 공단별 번호 초기화', 'true', String(await client.locator('input').evaluateAll(inputs =>
        inputs.every(input => !(input as HTMLInputElement).value))));
      step('지사 두 곳 초기화', 'true', String(!await root.getByLabel('건강보험 지사').inputValue() && !await root.getByLabel('국민연금 지사').inputValue()));
      step('보험 선택 유지', 'true', String(await root.getByLabel('고용보험', { exact: true }).isChecked() &&
        await root.getByLabel('산재보험', { exact: true }).isChecked()));
      const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      step('대행기관 유지와 날짜 초기화', 'true', String(await agency.getByLabel('건강보험 사업장관리번호').inputValue() === '00000000102' &&
        await root.getByLabel('작성일', { exact: true }).inputValue() === today &&
        await root.getByLabel('사무처리 시작 예정일').inputValue() === today));
      await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    },
  },
  'nhis-report-form': {
    path: '/tools/nhis-report-form',
    journey: async (p, step) => {
      // 합성 값만. 주민번호가 어떤 요청에도 실리지 않는지 본다(브라우저 안에서만 PDF 를 만든다)
      const RRN = '900101-1000000';
      const sent: string[] = [];
      p.on('request', (r: Request) => sent.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`));
      // 사업자번호 → 공개 사업장 목록(여럿) → 고르면 주소·명칭이 채워진다.
      // 사업자번호 → 주소 한 단계만 공공데이터(근복)를 거친다. 그 단계는 합성 응답으로 바꿔 끼운다 — 인원 확인 여정과 같은 방식.
      // 261127~28 근복 API 504(SERVICETIMEOUT)로 이 기능 전체가 멈췄다. 고른 뒤의 주소 → 지사 찾기는 실제 서버로 간다
      await p.getByLabel('사업자등록번호').fill('123');
      await p.getByRole('button', { name: '사업자번호로 찾기' }).click();
      await p.getByText('사업자등록번호 10자리를 확인해 주세요.').waitFor({ timeout: 15000 });
      step('사업자번호 자릿수 틀림 안내', /10자리를 확인/, await answer(p, '[data-step=branch]'));
      const bizPattern = '**/api/tools/branch-directory?bizNo=*';
      let bizReply: object = { ok: false, reason: 'upstream' };
      await p.route(bizPattern, async (route: Route) => { await route.fulfill({ json: bizReply }); });
      try {
        // 공단 조회 실패 → 직접 적으라는 안내(화면이 멈추지 않는다)
        await p.getByLabel('사업자등록번호').fill('124-81-00998');
        await p.getByRole('button', { name: '사업자번호로 찾기' }).click();
        await p.getByText(/오류가 났습니다/).waitFor({ timeout: 15000 });
        step('공단 조회 실패 → 직접 적기 안내', /직접 적어 주세요/, await answer(p, '[data-step=branch]'));
        bizReply = { ok: true, pick: [
          { name: '합성상사 본점', address: '충청북도 청주시 상당구 상당로81번길 63 (서문동)' },
          { name: '합성상사 지점', address: '서울특별시 영등포구 여의공원로 101' },
        ] };
        await p.getByRole('button', { name: '사업자번호로 찾기' }).click();
        await p.locator('[data-biz-pick] button').first().waitFor({ timeout: 15000 });
        step('사업장 여럿 → 고를 목록', '2', String(await p.locator('[data-biz-pick] button').count()));
        await p.locator('[data-biz-pick] button').first().click();
        await p.waitForFunction(() => (document.querySelector('[data-branch-name]') as HTMLInputElement | null)?.value, null, { timeout: 30000 });
      } finally {
        await p.unroute(bizPattern);
      }
      step('사업자번호 → 주소 채움', /^충청북도 청주시 상당구 /, await p.getByLabel('사업장 주소').inputValue());
      step('사업자번호 → 명칭 채움', '합성상사 본점', await p.getByLabel('사업장 명칭').inputValue());
      step('고른 주소 → 건보 지사(실제 서버)', '청주동부지사', await p.locator('[data-branch-name]').inputValue());
      await p.getByLabel('사업장 명칭').fill('');
      await p.getByLabel('사업장 주소').fill('충청북도 청주시 상당구 상당로81번길 63 (서문동)');
      await p.locator('[data-branch-name]').fill('');
      await p.getByRole('button', { name: '지사 찾기' }).click();
      await p.waitForFunction(() => (document.querySelector('[data-branch-name]') as HTMLInputElement | null)?.value, null, { timeout: 30000 });
      step('건보 받을 지사 자동 입력', '청주동부지사', await p.locator('[data-branch-name]').inputValue());
      await p.getByLabel('사업장관리번호').fill('12345678900');
      await p.getByLabel('사업장 명칭').fill('가상상사');
      await p.getByLabel('대표자 성명').fill('홍대표');
      await p.getByLabel('성명 1').fill('김가상');
      await p.getByLabel('주민등록번호 1').fill(RRN);
      await p.getByLabel('마지막 근무일(사망이면 사망일) 1').fill('2026-05-31');
      step('상실일 = 다음 날', '상실일 2026.06.01', await answer(p, '[data-loss-date]'));
      await p.getByLabel('해당 연도(퇴직한 해) 보수 총액(원) 1').fill('12000000');
      await p.getByLabel('해당 연도 근무개월수 1').fill('5');
      await p.getByLabel('늦어진 이유').fill('퇴사 처리 과정에서 신고를 빠뜨렸습니다.');
      // 도장 — 512px 그림을 고르면 화면이 300px 로 줄여 싣는다(createImageBitmap → canvas)
      await p.getByLabel('도장 그림(PNG, 투명 배경)').setInputFiles(resolve(process.cwd(), 'public/icon-512.png'));
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.getByRole('button', { name: 'PDF 만들기' }).click()]);
      const path = await dl.path();
      const buf = require('node:fs').readFileSync(path);
      // 증거로 남긴다 — 글자가 실제로 그려졌는지는 렌더 그림으로 사람이 본다(pdf-lib 서브셋 사고는 글자 추출로 안 잡힌다)
      mkdirSync(OUT, { recursive: true });
      writeFileSync(resolve(OUT, `nhis-report-form-${p.viewportSize()?.width}.pdf`), buf);
      step('PDF 내려받음', '%PDF', buf.subarray(0, 4).toString());
      step('PDF 1MB 이하', 'true', String(buf.length < 1_000_000));
      step('결과 안내(크기·한도 안)', /PDF \d+KB.*한도\(\d+KB\) 안입니다/, await answer(p, '[data-result]'));
      // 취득 분기 — 대표자 여부를 고르지 않으면 막고, 고르면 만든다
      await p.getByRole('button', { name: '자격취득(입사)' }).click();
      await p.getByLabel('성명 1').fill('이가상');
      await p.getByLabel('주민등록번호 1').fill('950505-2000000');
      await p.getByLabel('자격취득일(입사일) 1').fill('2026-03-02');
      await p.getByLabel('월 보수액(원) 1').fill('2,500,000');
      await p.getByRole('button', { name: 'PDF 만들기' }).click();
      step('취득 — 대표자 여부 미선택은 막음', /대표자 여부를 골라/, await answer(p, '[data-result]'));
      await p.getByLabel('대표자 여부 1').selectOption('no');
      // 취득부호는 미리 고르지 않는다(261125) — 고르지 않으면 「부호를 골라 주세요」로 막힌다
      await p.getByLabel('건강보험 취득부호 1').selectOption('00');
      const [dl2] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.getByRole('button', { name: 'PDF 만들기' }).click()]);
      const buf2 = require('node:fs').readFileSync(await dl2.path());
      writeFileSync(resolve(OUT, `nhis-report-form-acq-${p.viewportSize()?.width}.pdf`), buf2);
      step('취득 PDF 내려받음', '%PDF', buf2.subarray(0, 4).toString());
      const rrnForms = ['9001011000000', '9505052000000'].flatMap(r => [r, `${r.slice(0, 6)}-${r.slice(6)}`, `${r.slice(0, 6)}%2D${r.slice(6)}`]);
      const leaked = sent.filter(s => rrnForms.some(r => s.includes(r)));
      step('주민번호가 실린 요청 0건', '0', String(leaked.length));
      // 같은 출처 + 사이트 공통 분석 스크립트만 허용
      const origin = new URL(p.url()).origin;
      const allowed = [/^https:\/\/www\.googletagmanager\.com\//, /^https:\/\/[a-z0-9.-]*google-analytics\.com\//];
      const others = sent.map(s => s.split(' ')[1]).filter(u => new URL(u).origin !== origin && !u.startsWith('data:') && !u.startsWith('blob:') && !allowed.some(a => a.test(u)));
      step('다른 출처 요청 0건', '0', String(others.length) + (others.length ? ` ${others.slice(0, 3).join(' ')}` : ''));
      // nf-prefill — 퇴사 체크리스트의 건강보험 상실 항목에서 새 탭으로 넘어오면 마지막 근무일이 채워진다.
      // 날짜는 해시(#)로만 넘어간다: 새 탭의 어떤 요청 주소·Referer 에도 실리지 않아야 한다
      await p.goto(`${BASE}/exit-employer?exit=2026-05-31`);
      await p.locator('#hi-loss summary').click();
      const link = p.locator('[data-step-tool="hi-loss"]');
      step('체크리스트 → 신고서 주소(해시)', '/tools/nhis-report-form#kind=loss&last=2026-05-31', (await link.getAttribute('href')) ?? '');
      await p.locator('#hi-loss input[type=checkbox]').check();
      const popSent: string[] = [];
      const [pop] = await Promise.all([p.context().waitForEvent('page'), link.click()]);
      pop.on('request', (r: Request) => popSent.push(`${r.url()} ${r.headers().referer ?? ''}`));
      await pop.waitForLoadState('load');
      await pop.locator('[data-loss-date]').waitFor({ timeout: 15000 });
      step('새 탭 — 마지막 근무일 채움', '2026-05-31', await pop.getByLabel('마지막 근무일(사망이면 사망일) 1').inputValue());
      step('새 탭 — 상실일 = 다음 날', '상실일 2026.06.01', (await pop.locator('[data-loss-date]').innerText()).trim());
      step('새 탭 — 읽은 해시를 주소에서 지움', '/tools/nhis-report-form', new URL(pop.url()).pathname + new URL(pop.url()).search + new URL(pop.url()).hash);
      step('새 탭 — 날짜가 실린 요청·Referer 0건', '0', String(popSent.filter(s => s.includes('2026-05-31')).length));
      await pop.close();
      step('체크리스트 — 체크 표시가 남아 있다', 'true', String(await p.locator('#hi-loss input[type=checkbox]').isChecked()));
    },
  },
  'weekly-holiday-pay': {
    path: '/tools/weekly-holiday-pay',
    journey: async (p, step) => {
      const inputs = p.locator('input[inputmode]');
      step('기본 주 40시간', '82,560원', await answer(p));
      step('기준일 = 최저임금 고시 확인일(rates.ts)', '2026년 최저임금(시간당 10,320원) 기준 · 확인 2026.10.28.', await answer(p));
      await inputs.nth(0).fill('10320');
      await inputs.nth(1).fill('22.5');
      step('주 22.5시간', '46,440원', await answer(p));
      await inputs.nth(1).fill('14');
      step('주 14시간(15시간 미만)', '주휴수당이 없습니다', await answer(p));
      step('15시간 미만에도 다음 할 일', /계약서에 적힌 시간과 실제로 일하는 시간.*근로계약서 점검/, await answer(p));
      await inputs.nth(1).fill('100');
      step('주 100시간 — 경고, 계산은 그대로', /82,560원.*소정근로시간 한도 주 40시간/, await answer(p));
      await inputs.nth(1).fill('40');
      await p.getByLabel('빠진 날이 있다').check();
      step('결근한 주', '이번 주는 주휴수당이 없습니다', await answer(p));
    },
  },
  'min-wage': {
    path: '/tools/min-wage',
    journey: async (p, step) => {
      const amt = p.locator('input[inputmode=numeric]').first();
      step('월 2,156,880 / 2026 이상 · 2027 부족', /2026년 최저임금\(시간당 10,320원\) 이상.*79,420원 적습니다/, await answer(p));
      step('기준일 — 2026 고시', '2026년 최저임금(시간당 10,320원) 기준 · 확인 2026.10.28.', await answer(p));
      step('기준일 — 2027 고시', '2027년 최저임금(시간당 10,700원) 기준 · 확인 2026.10.28.', await answer(p));
      await amt.fill('2156879');
      step('1원 모자람', '한 달 1원 적습니다', await answer(p));
      // 261124 — 단시간 월 환산을 104로 내리지 않는다 · 주휴 분모 = 통상근로자 근무일 수 · 40시간 초과 경고
      const weekly = p.getByLabel(/1주 소정근로시간/);
      await amt.fill('1075000');
      await weekly.fill('20');
      step('주 20시간 월 1,075,000 — 104.29시간', '한 달 1,229원 적습니다', await answer(p));
      await amt.fill('2600000');
      await weekly.fill('52');
      step('주 52시간 — 40시간 초과 경고', '소정근로시간이 될 수 없습니다', await answer(p));
      await p.getByLabel('주급', { exact: true }).check();
      await p.locator('input[inputmode=numeric]').first().fill('300000');
      await weekly.fill('24');
      await p.getByLabel(/통상근로자의 1주 근무일 수/).fill('4');
      step('통상근로자 주 4일 — 주휴 6시간', '1주 9,600원 적습니다', await answer(p));
      await p.getByLabel(/통상근로자의 1주 근무일 수/).fill('5');
      step('통상근로자 주 5일 — 주휴 4.8시간', '2026년 최저임금(시간당 10,320원) 이상', await answer(p));
      await p.getByLabel('시급', { exact: true }).check();
      step('시급으로 바꾸면 월급 숫자를 가져오지 않는다(L-07)', '시급 금액을 넣어 주세요', await answer(p));
      await p.locator('input[inputmode=numeric]').first().fill('9288');
      await p.locator('summary', { hasText: '수습' }).click();
      await p.getByLabel('수습 기간이다').check();
      await p.getByLabel(/1년 이상/).check();
      await p.getByLabel(/3개월이 지나지 않았다/).check();
      step('수습 90%', '수습 기준(최저임금 10,320원의 90%, 시간당 9,288원) 이상', await answer(p));
      await p.getByLabel(/단순노무 종사자/).check();
      step('단순노무는 감액 없음', '2026년 최저임금(시간당 10,320원)보다 1시간 1,032원 적습니다', await answer(p));
    },
  },
  'notice-pay': {
    path: '/tools/notice-pay',
    journey: async (p, step) => {
      const d = p.locator('input[type=date]');
      step('입사일 없음', '입사일을 넣어 주세요', await answer(p));
      await d.nth(0).fill('2025-01-02');
      await d.nth(1).fill('2026-11-30');
      // 261126 G4 I6 — 단시간 질문은 미리 고르지 않는다
      step('단시간 질문 미선택', '단시간 근로자인지 골라 주세요', await answer(p));
      await p.getByLabel('아니다', { exact: true }).check();
      step('예고 없음', '2,476,800원', await answer(p));
      await p.getByLabel('알렸다', { exact: true }).check();
      await p.locator('input[type=date]').nth(2).fill('2026-11-01');
      step('29일 전 예고 = 30일분 전액', /2,476,800원.*30일분 전액/, await answer(p));
      await p.locator('input[type=date]').nth(2).fill('2026-10-31');
      step('30일 전 예고', '해고예고수당이 없습니다', await answer(p));
      await p.getByLabel('알리지 않았다').check();
      await d.nth(0).fill('2026-09-02');
      step('3개월 미만', '3개월이 되지 않았습니다', await answer(p));
      step('3개월 미만에도 다음 할 일', /제27조.*퇴사 점검표/, await answer(p));
      await d.nth(0).fill('2025-11-30');
      await d.nth(1).fill('2026-02-28');
      step('11.30 입사 → 2.28 해고(그 달 말일에 3개월)', '2,476,800원', await answer(p));
    },
  },
  severance: {
    path: '/tools/severance.html',
    journey: async (p, step) => {
      // 입력 칸 = 마지막 근무일(261112 통일 — /exit·/tools/retirement-tax 와 같다). 퇴직일은 화면이 하루 더해 보인다
      await p.fill('#startDate', '2023-01-01');
      await p.fill('#endDate', '2025-12-31');
      await p.dispatchEvent('#endDate', 'change');
      step('퇴직일(산정사유발생일) = 마지막 근무일 다음 날', '2026-01-01', await p.inputValue('#retireDate'));
      await p.fill('#wage1', '9000000');
      await p.dispatchEvent('#wage1', 'input');
      // 261127 needs — 1주 소정근로시간을 비우면 금액 없이 묻는다(1년 이상 재직). 넣으면 종전 금액
      await p.click('button.btn-primary:has-text("계산하기")');
      step('주 시간 비움 → 금액 없이 질문(엔진 needs)', /1주 근로시간이 몇 시간인가요.*금액을 내지 않습니다/, (await p.textContent('#calcStatus')) ?? '');
      await p.fill('#weeklyHours', '40');
      await p.click('button.btn-primary:has-text("계산하기")');
      await p.waitForSelector('#resultArea:visible');
      step('퇴직금 계산기(고용노동부 계산기 값)', '97,826.09 × 30 × 1,096일 ÷ 365 = 8,812,389원', await answer(p, '#resultArea'));
      await p.goto(`${BASE}/tools/severance.html`, { waitUntil: 'networkidle' });
      await p.fill('#startDate', '2021-06-01');
      await p.fill('#endDate', '2026-05-30');
      await p.dispatchEvent('#endDate', 'change');
      const periods = await p.evaluate(() => [1, 2, 3].map((i) => document.getElementById('periodText' + i)?.textContent).join(' '));
      step('5.30 마지막 근무(5.31 퇴직) → 3.1부터', '3.1~3.31 4.1~4.30 5.1~5.30', periods);
      // /exit 와 같은 사람 — 입사 2023-03-01 · 마지막 근무일 2026-10-31 · 월 300만 → 1,341일 · 10,782,311원(/exit 운영 실측값)
      await p.goto(`${BASE}/tools/severance.html?start=2023-03-01&last=2026-10-31&w1=3000000&w2=3000000&w3=3000000&weeklyHours=40&run=1`, { waitUntil: 'networkidle' });
      await p.waitForSelector('#resultArea:visible');
      step('?last= 마지막 근무일 = /exit 와 같은 퇴직금', /× 30 × 1,341일 ÷ 365 = 10,782,311원/, await answer(p, '#resultArea'));
      // 챗봇 답 끝 링크(src/lib/chat/severance-link.ts)와 같은 모양 — end = 퇴직일(마지막 근무일 다음 날), 계산기가 하루 뺀다. ?run=1 자동 계산
      // 챗봇이 주 시간을 받지 않았으면 링크에 weeklyHours 가 없다 — 계산기도 금액 없이 묻는다(261127 needs, 챗봇 답도 severance_pay null)
      await p.goto(`${BASE}/tools/severance.html?start=2023-01-01&end=2026-01-01&w1=3000000&w2=3000000&w3=3000000&run=1`, { waitUntil: 'networkidle' });
      step('옛 ?end= 링크 → 마지막 근무일 칸 2025-12-31', '2025-12-31', await p.inputValue('#endDate'));
      step('주 시간 없는 챗봇 링크 → 금액 없이 질문', /1주 근로시간이 몇 시간인가요/, (await p.textContent('#calcStatus')) ?? '');
      await p.goto(`${BASE}/tools/severance.html?start=2023-01-01&end=2026-01-01&w1=3000000&w2=3000000&w3=3000000&weeklyHours=40&run=1`, { waitUntil: 'networkidle' });
      await p.waitForSelector('#resultArea:visible');
      step('챗봇 링크로 연 계산기 = 챗봇 답', /8,812,389원/, await answer(p, '#resultArea'));
    },
  },
  exit: {
    path: '/exit',
    journey: async (p, step) => {
      const form = p.locator('section[aria-label="입력"]');
      await form.locator('input[type=date]').nth(0).fill('2025-12-31');
      await form.locator('input[type=date]').nth(1).fill('2023-01-01');
      await form.locator('input[inputmode=numeric]').fill('3000000');
      await form.locator('input[inputmode=decimal]').first().fill('40');
      step('퇴직금 추정(정본 엔진)', '8,812,389원', await answer(p, 'section[aria-label="확인용 추정"]'));
      step('기준일 = 법령 원문 확인일(CHECKED)', '법제처 현행 법령 원문 기준 · 확인 2026.10.21.', await answer(p, 'section[aria-label="확인용 추정"]'));
      // 261126 결정 E3 — 「시간이 바뀐 적」을 켜면 퇴직금은 엔진 문장으로 멈추고, 계산기 링크에 hoursChanged=1 을 싣는다
      const changed = form.getByLabel(/15시간 이상과 미만 사이에서 바뀐 적이 있다/);
      await changed.check();
      step('시간이 바뀐 적 — 퇴직금 계산하지 않음', /4주 단위로 나눠.*퇴직연금복지과-5254.*퇴직금 추정 계산하지 않음/, await answer(p, 'section[aria-label="확인용 추정"]'));
      const calcLink = p.locator('section[aria-label="확인용 추정"] a', { hasText: '퇴직금 계산기 열기' }).first();
      step('계산기 링크에 hoursChanged=1', '/tools/severance.html?weeklyHours=40&hoursChanged=1', String(await calcLink.getAttribute('href')));
      await changed.uncheck();
      step('끄면 다시 추정', '8,812,389원', await answer(p, 'section[aria-label="확인용 추정"]'));
    },
  },
  'take-home-pay': {
    path: '/tools/take-home-pay',
    journey: async (p, step) => {
      const pay = p.getByLabel(/^월 급여/);
      const meal = p.getByLabel(/^식대/);
      step('기본 300만·식대 20만·1인', '예상 실수령액은 2,665,440원', await answer(p));
      await meal.fill('250000');
      step('식대 25만 — 20만까지만 비과세', '예상 실수령액은 2,665,440원', await answer(p));
      await meal.fill('');
      step('식대 없음', '예상 실수령액은 2,626,700원', await answer(p));
      await p.getByLabel(/국민연금 공제 대상이 아님/).check();
      step('국민연금 공제 대상 아님', '예상 실수령액은 2,769,200원', await answer(p));
      await p.getByLabel(/국민연금 공제 대상이 아님/).uncheck();
      await p.getByLabel('만 65세 이후 새로 고용됨').check();
      step('65세 이후 새로 고용', '예상 실수령액은 2,653,700원', await answer(p));
      await p.getByLabel('만 65세 이후 새로 고용됨').uncheck();
      await pay.fill('2650000');
      await p.getByLabel('120%', { exact: true }).check();
      step('265만 · 120%', '예상 실수령액은 2,334,480원', await answer(p));
      await p.getByLabel('80%', { exact: true }).check();
      step('265만 · 80%', '예상 실수령액은 2,353,830원', await answer(p));
      await p.getByLabel('100%', { exact: true }).check();
      await pay.fill('4000000');
      await meal.fill('200000');
      await p.getByLabel(/^공제대상가족 수/).fill('4');
      await p.getByLabel(/8세 이상 20세 이하 자녀 수/).fill('2');
      step('400만·식대 20만·4인·자녀 2', '예상 실수령액은 3,599,140원', await answer(p));
      await p.getByLabel(/8세 이상 20세 이하 자녀 수/).fill('4');
      step('자녀가 가족 − 1 보다 많음', '자녀 수는 공제대상가족 수에서 본인을 뺀 수보다 많을 수 없습니다', await answer(p));
      await p.getByLabel(/8세 이상 20세 이하 자녀 수/).fill('0');
      await p.getByLabel(/^공제대상가족 수/).fill('1');
      await meal.fill('');
      await pay.fill('10000001');
      step('과세 급여 1,000만원 초과 — 표 밖', '소득세를 계산하지 않습니다', await answer(p));
    },
  },
  'retirement-tax': {
    path: '/tools/retirement-tax',
    journey: async (p, step) => {
      const pay = p.getByLabel('퇴직급여(원)');
      const hire = p.getByLabel('입사일');
      const last = p.getByLabel('퇴사일(마지막 근무일)');
      step('퇴직급여 없음', '퇴직급여를 넣어 주세요', await answer(p));
      await pay.fill('60000000');
      await hire.fill('2014-01-02');
      await last.fill('2026-07-15');
      step('13년(151개월) · 10원 절사', /691,990원.*69,190원/, await answer(p));
      await pay.fill('20000000');
      await hire.fill('2021-08-01');
      await last.fill('2026-07-31');
      step('정확히 5년(기념일 전날 퇴사)', /280,000원.*28,000원.*5년\(60개월\)/, await answer(p));
      step('기준일 = 세율표 확인일(BASIC_TAX_RATES)', '소득세법 제55조 기본세율(2023년 이후 과세기간) 기준 · 확인 2026.10.29.', await answer(p));
      step('퇴직소득세 고지(F1 261127)', /참고용 계산이며, 퇴직금을 현금으로 받으면 회사가 원천징수합니다\. IRP로 옮기면 나중에 연금계좌에서 찾을 때 금융회사가 뗍니다\..*모의계산/, await answer(p));
      await last.fill('2026-08-01');
      step('기념일 퇴사 = 6년', /216,000원.*21,600원.*6년\(61개월\)/, await answer(p));
      await pay.fill('2500000');
      await hire.fill('2023-07-03');
      await last.fill('2026-07-02');
      step('퇴직급여 < 근속연수공제 = 0원', /0원입니다.*근속연수공제/, await answer(p));
      step('0원에도 다음 할 일', /퇴직금 계산기로 금액을 다시 확인.*퇴직금 계산기.*퇴사 점검표/, await answer(p));
      await pay.fill('20000000');
      await hire.fill('2018-01-02');
      await last.fill('2022-12-31');
      step('2022. 12. 31. 퇴사 = 계산하지 않음', '2023년 1월 1일 이후 퇴사만', await answer(p));
      await last.fill('2023-01-01');
      step('2023. 1. 1. 퇴사 = 계산', '280,000원', await answer(p));
    },
  },
  'midyear-settlement': {
    path: '/tools/midyear-settlement',
    journey: async (p, step) => {
      const fill = async (v: Record<string, string>) => {
        for (const [label, x] of Object.entries(v)) await p.getByLabel(label).fill(x);
      };
      step('범위 먼저', '먼저 위 경우에 해당하는 것이 있는지', await answer(p));
      await p.getByLabel('하나라도 있다', { exact: true }).check();
      step('범위 밖 조건 = 멈춤', '이 도구가 계산하지 않습니다', await answer(p));
      await p.getByLabel('하나도 없다', { exact: true }).check();
      await p.getByLabel('퇴사한 해').selectOption('2026');
      step('급여 칸 비어 있음', '받은 급여 합계를 넣어 주세요', await answer(p));
      // S2 — 결정세액이 달라 A·B 를 나란히(고르지 않음, 261029 결정). A +21,840 추징 / B −74,896 → −74,890 환급(0 쪽 버림)
      await fill({ '받은 급여 합계': '26000000', '비과세 급여 합계': '1200000', 국민연금: '1178000', 건강보험료: '891560', 장기요양보험료: '117240', 고용보험료: '223200', '이미 낸 소득세': '300000', '이미 낸 지방소득세': '29980', '퇴직월 간이세액': '31000' });
      step('S2 A·B 나란히', /신청했다면\(A\) 퇴직월에 소득세 21,840원을 더 내는.*지방소득세는 2,200원을 더 내는.*신청하지 않았다면\(B\) 퇴직월에 소득세 74,890원을 돌려받는.*지방소득세는 7,470원을 돌려받는.*어느 쪽인지는 근로자가 건강·장기요양·고용보험료 소득공제를 신청했는지로 정해집니다.*보험료 소득공제\(A\)로 계산하면 소득세 \+21,840원/, await answer(p));
      step('S2 하나를 고르는 문구 없음', /^(?![\s\S]*(?:유리한|작은 쪽|가정))/, await answer(p));
      // S3 — A·B 둘 다 추징 · A 근로소득세액공제 한도 68.4만 · 간이세액 먼저 뗀 경우 A −99,540 / B +68,500
      await fill({ '받은 급여 합계': '41000000', '비과세 급여 합계': '1000000', 국민연금: '1900000', 건강보험료: '1438000', 장기요양보험료: '188960', 고용보험료: '360000', '이미 낸 소득세': '1500000', '이미 낸 지방소득세': '150000', '퇴직월 간이세액': '160000' });
      step('S3 A·B 나란히', /신청했다면\(A\) 퇴직월에 소득세 60,450원을 더 내는.*지방소득세는 6,040원을 더 내는.*신청하지 않았다면\(B\) 퇴직월에 소득세 228,500원을 더 내는.*지방소득세는 22,850원을 더 내는.*어느 쪽인지는.*영수증의 차감징수세액은 A −99,540원, B \+68,500원/, await answer(p));
      await fill({ '받은 급여 합계': '121200000', '비과세 급여 합계': '1200000' });
      step('총급여 1.2억 = 멈춤', '1억 2천만원 이상이라', await answer(p));
    },
  },
  'ordinary-wage-check': {
    path: '/tools/ordinary-wage-check',
    journey: async (p, step) => {
      // 첫 화면 = 기본급 2,500,000(매달) + 정기상여금 2,500,000(격월, 지급일 재직자에게만)
      const date = p.getByLabel(/연장근로 등을 제공한 날/);
      await date.fill('2025-03-01');
      step('새 기준 — 재직조건부 상여도 들어가는 쪽(45,000,000 ÷ 12 ÷ 209)', /항목은 2개입니다.*17,942\.58원/, await answer(p));
      await date.fill('2024-12-18');
      step('2024-12-18 제공분 — 종전 기준(고정성)으로 상여 빠짐', /항목은 1개입니다.*11,961\.72원.*병행사건/, await answer(p));
      await p.locator('section[aria-label="항목 2"]').getByLabel(/퇴직해도 그때까지 근무일수에 비례해 지급한다/).check();
      step('종전 기준이라도 근무일수 비례 지급이면 상여 들어감', /항목은 2개입니다.*17,942\.58원/, await answer(p));
      await date.fill('2025-03-01');
      await p.getByLabel('더할 항목').selectOption('family');
      await p.getByRole('button', { name: '항목 더하기' }).click();
      const fam = p.locator('section[aria-label="항목 3"]');
      await fam.getByLabel(/1회 지급액/).fill('60000');
      step('답이 빈 항목은 보류로 합계에서 뺌', /1개는 입력만으로 가리기 어려워 합계에서 뺐습니다/, await answer(p));
      await fam.getByRole('group', { name: /^지급 대상/ }).getByLabel('아니오', { exact: true }).check();
      step('부양가족 차등 가족수당 — 빠지는 쪽, 합계 그대로', /항목은 2개입니다.*17,942\.58원/, await answer(p));
      step('가족수당 항목 문장', '새 기준으로도 통상임금에서 빠지는 쪽으로 볼 요소가 있습니다', (await fam.innerText()).replace(/\s+/g, ' '));
      await fam.getByLabel(/모두에게 주는 1회 기본금액/).fill('20000');
      step('기본금액을 넣으면 정해진 주기만 남아 보류(지급 대상·대가 답과 상관없음)', /답이 비어 있는 질문: 정해진 주기 /, (await fam.innerText()).replace(/\s+/g, ' '));
      await fam.getByRole('group', { name: /^정해진 주기/ }).getByLabel('예', { exact: true }).check();
      step('모두에게 주는 기본금액 2만원만 들어감(45,240,000 ÷ 12 ÷ 209)', /항목은 3개입니다.*18,038\.28원/, await answer(p));
    },
  },
  'wage-delay-interest': {
    path: '/tools/wage-delay-interest',
    journey: async (p, step) => {
      const item = (n: number) => p.locator(`section[aria-label="항목 ${n}"]`);
      const fillItem = async (n: number, v: { amount?: string; due?: string; paid?: string }) => {
        if (v.amount !== undefined) await item(n).getByLabel('금액(원)').fill(v.amount);
        if (v.due !== undefined) await item(n).getByLabel(/^정기지급일\(/).fill(v.due);
        if (v.paid !== undefined) await item(n).getByLabel(/^지급한 날/).fill(v.paid);
      };
      const retire = p.getByLabel('마지막 근무일(사망이면 사망일)');
      step('마지막 근무일 없음', '마지막 근무일(또는 사망일)을 넣어 주세요', await answer(p));
      // C — 재직 중 2호: 정기지급일 1.25 → 30일
      await p.getByLabel('재직 중이다').check();
      await fillItem(1, { amount: '3000000', due: '2026-01-25', paid: '2026-02-24' });
      step('C 재직 중 정기지급일 다음 날부터 30일', '지연이자는 모두 49,315원', await answer(p));
      // E1 — 부칙 §2: 2025.10.23 전 정기지급일은 재직 중 0
      await fillItem(1, { due: '2025-09-25', paid: '2025-11-25' });
      step('E1 시행 전 정기지급일 · 재직 중', /지연이자가 붙지 않습니다.*부칙 제2조/, await answer(p));
      // E2 — 같은 임금을 못 받고 퇴직 → 1호
      await p.getByLabel('퇴직했다(또는 사망)').check();
      await retire.fill('2025-12-31');
      await item(1).getByLabel(/정기지급일이 정해진 임금/).check();
      await fillItem(1, { paid: '2026-02-27' });
      step('E2 퇴직하면 마지막 근무일 + 14 기준', /72,328원.*제37조 제1항 제1호/, await answer(p));
      // D — 2호 이자가 붙은 뒤 퇴직(§37②): 마지막 근무일 + 14(60,821원)로 다시 잡지 않는다
      await retire.fill('2026-06-10');
      await fillItem(1, { due: '2026-05-25', paid: '2026-07-31' });
      step('D 정기지급일 기준 유지', /^(?!.*60,821원).*110,136원.*제37조 제2항/, await answer(p));
      // A·B — 1호 퇴직금
      await item(1).getByLabel(/퇴직금\(일시금\)/).check();
      await retire.fill('2026-03-31');
      await fillItem(1, { amount: '10000000', paid: '2026-06-30' });
      step('A 마지막 근무일 + 14 → 77일', '지연이자는 모두 421,917원', await answer(p));
      await fillItem(1, { paid: '2026-04-14' });
      step('B1 14일째 지급 = 0원', '지연이자가 붙지 않습니다', await answer(p));
      await fillItem(1, { paid: '2026-04-15' });
      step('B2 15일째 지급 = 1일분', '지연이자는 모두 5,479원', await answer(p));
      // 퇴사 정리(/exit)와 같은 기한 — 마지막 근무일 3.30이면 기한 4.13, 4.14 지급은 1일분
      await retire.fill('2026-03-30');
      await fillItem(1, { paid: '2026-04-14' });
      step('퇴사 정리와 같은 기한(3.30 → 4.13)', '지연이자는 모두 5,479원', await answer(p));
      // F — 적용 제외 기간: 뺀 값과 빼지 않은 값을 같이, 단정하지 않는다
      await retire.fill('2026-01-31');
      await fillItem(1, { amount: '20000000', paid: '2026-12-31' });
      step('F 제외 없음 · 기준일 토요일 미루지 않음', '지연이자는 모두 3,506,849원', await answer(p));
      await p.getByLabel('적용 제외 사유가 있었던 기간을 뺀다').check();
      await p.getByLabel('적용 제외 시작일').fill('2026-02-15');
      await p.getByLabel('적용 제외 끝나는 날').fill('2026-09-30');
      step('F 제외 228일', /빼면 1,008,219원, 빼지 않으면 3,506,849원.*이 기간은 적용하지 않을 수 있습니다/, await answer(p));
      await p.getByLabel('적용 제외 시작일').fill('2026-01-01');
      await p.getByLabel('적용 제외 끝나는 날').fill('2026-02-14');
      step('F 제외 기간이 지연 기간 밖', /3,506,849원.*겹치지 않아.*이 기간은 적용하지 않을 수 있습니다/, await answer(p));
      await p.getByLabel('적용 제외 사유가 있었던 기간을 뺀다').uncheck();
      // G — 여러 건: 항목마다 원 미만 버림 후 합계(합계 후 버리면 305,807원)
      await retire.fill('2026-02-20');
      await fillItem(1, { amount: '2345678', paid: '2026-04-10' });
      await p.getByRole('button', { name: '항목 더하기' }).click();
      await fillItem(2, { amount: '4000000', paid: '2026-03-20' });
      await p.getByRole('button', { name: '항목 더하기' }).click();
      await fillItem(3, { amount: '6000000', paid: '2026-05-15' });
      step('G 세 건 합계', /지연이자는 모두 305,805원.*44,985원.*30,684원.*230,136원/, await answer(p));
    },
  },
  'leave-pay': {
    path: '/tools/leave-pay',
    journey: async (p, step) => {
      // 첫 화면 = 5명 이상 · 재직 중 · 통상 근로자 주 40h·1일 8h · 월급 2,600,000 · 남은 5일
      const weekly = p.getByLabel('1주 소정근로시간', { exact: true });
      const paid = p.getByLabel(/^회사가 지급했거나/);
      step('월 2,600,000 ÷ 209 × 8 × 5 = 497,607.66 → 497,608(원 미만 마지막에 올림)', '미사용 연차수당은 497,608원입니다', await answer(p));
      await paid.fill('400000');
      step('회사 지급액과 대조', '회사 지급액 400,000원보다 97,608원 많습니다', await answer(p));
      await paid.fill('');
      await p.getByLabel('4명 이하', { exact: true }).check();
      step('상시 4명 이하 = 계산하지 않음(별표1)', /법정 연차수당을 계산하지 않습니다.*4명 이하/, await answer(p));
      step('4명 이하 — 다음 할 일', '상시 근로자 수 계산기', await answer(p));
      await p.getByLabel('5명 이상', { exact: true }).check();
      await weekly.fill('14');
      step('주 14시간 = 계산하지 않음(§18③)', '15시간 미만', await answer(p));
      await weekly.fill('40');
      await p.getByLabel('했다', { exact: true }).check();
      step('촉진했다 — 금액 그대로 + 「했다면」 안내', /497,608원.*지급 의무가 없을 수 있습니다.*빼지 않은 값/, await answer(p));
      await p.getByLabel('퇴직하면서', { exact: true }).check();
      step('퇴직 시 — 14일 이내(§36)', /퇴직 시 미사용 연차수당은 497,608원.*14일 이내/, await answer(p));
      await p.getByLabel('입사일로 발생 누계를 센다').check();
      await p.getByLabel(/^월급\(/).fill('3135000');
      await p.getByLabel('입사일', { exact: true }).fill('2025-11-01');
      await p.getByLabel('마지막 재직일').fill('2026-10-31');
      step('1년 근로 직후 종료 = 11일(2021다227100)', '1,320,000원', await answer(p));
      await p.getByLabel('마지막 재직일').fill('2026-11-01');
      step('366일째 재직 = 26일(2022다245419)', '3,120,000원', await answer(p));
      await p.getByLabel('입사일', { exact: true }).fill('2016-01-01');
      await p.getByLabel('마지막 재직일').fill('2017-01-01');
      step('1년차가 2018. 5. 29. 전 = 월 연차가 15일에 포함(구 §60③, 법제처 18-0067)', '1,800,000원', await answer(p));
      await p.getByLabel('단시간 근로자').check();
      await p.getByLabel('시급', { exact: true }).check();
      await p.getByLabel(/^시급\(/).fill('11000');
      await weekly.fill('23');
      await p.getByLabel('통상 근로자라면 생겼을 연차일수').fill('16');
      step('단시간 16 × 23/40 × 8 = 73.6 → 74시간 × 11,000(별표2)', /814,000원.*남은 연차 74시간/, await answer(p));
    },
  },
  'daily-worker-tax': {
    path: '/tools/daily-worker-tax',
    journey: async (p, step) => {
      // 기대값 = tests/unit/calc-daily-worker-tax.test.ts 사례(리서치 독립 스크립트 값). 지급 건마다 section[aria-label="지급 N"], 줄마다 group 「줄 N」
      const pay = (n: number) => p.locator(`section[aria-label="지급 ${n}"]`);
      const line = (n: number, j: number) => pay(n).getByRole('group', { name: `줄 ${j}`, exact: true });
      const fill = async (n: number, j: number, wage: string, days: string) => {
        await line(n, j).getByLabel('일급(원)').fill(wage);
        await line(n, j).getByLabel('일수').fill(days);
      };
      step('일용근로자 여부를 먼저 묻는다', '먼저 일용근로자인지 골라 주세요', await answer(p));
      await p.getByLabel('일용근로자가 아니다(위 셋에 해당하지 않는다)', { exact: true }).check();
      step('일용근로자 아님(시행령 제20조 제1항 세 갈래 밖) = 계산하지 않음 · 간이세액표', /계산하지 않습니다.*간이세액표/, await answer(p));
      await p.getByLabel('일용근로자다', { exact: true }).check();
      step('일급 없음', '지급 1의 일급을 넣어 주세요', await answer(p));
      await fill(1, 1, '200000', '1');
      step('A 200,000 × 1일 = 1,350 / 130', '예상 원천징수 소득세는 1,350원, 지방소득세는 130원입니다', await answer(p));
      await fill(1, 1, '200000', '7');
      step('B 서식 예시 7일 = 9,450 / 945 → 940', '9,450원, 지방소득세는 940원', await answer(p));
      await fill(1, 1, '180000', '1');
      step('D 180,000 × 1일 = 810원 → 소액부징수 0', /소득세는 0원입니다.*810원이 1,000원 미만이라 징수하지 않습니다/, await answer(p));
      await fill(1, 1, '180000', '5');
      step('E 같은 5일을 한 번에 지급 = 4,050 / 400', '4,050원, 지방소득세는 400원', await answer(p));
      await fill(1, 1, '187037', '1');
      step('I1 187,037 = 999.999원 → 0', /999\.999원이 1,000원 미만/, await answer(p));
      await fill(1, 1, '187038', '1');
      step('I2 187,038 = 1,000 / 100', '1,000원, 지방소득세는 100원', await answer(p));
      await fill(1, 1, '150000', '3');
      step('G 15만원 이하 = 과세표준 0(소액부징수가 아님)', /0원입니다.*과세표준이 0원/, await answer(p));
      await fill(1, 1, '187170', '3');
      step('K 끝수 순서로 갈리면 두 값', /3,010원, 지방소득세는 300원.*먼저 버리고 더하면 소득세 3,000원.*확인하지 못해/, await answer(p));
      await fill(1, 1, '162350', '3');
      step('K2 1,000원 경계에서 갈리면 1,000 / 100 대 0 / 0 과 그 까닭', /1,000원, 지방소득세는 100원.*먼저 버리고 더하면 소득세 0원, 지방소득세 0원.*999원으로 1,000원 미만이라 떼지 않습니다/, await answer(p));
      // J — 날별 일급이 다르면 날마다 계산(평균 175,000 × 2 로 넣으면 1,350)
      await fill(1, 1, '100000', '1');
      await pay(1).getByRole('button', { name: '일급이 다른 날 더하기' }).click();
      await fill(1, 2, '250000', '1');
      step('J 100,000 + 250,000 = 2,700 / 270', '2,700원, 지방소득세는 270원', await answer(p));
      await line(1, 2).getByRole('button', { name: '줄 빼기' }).click();
      // L — 지급 2건: 2일분 1,620 / 160 + 1일분 810 → 0
      await fill(1, 1, '180000', '2');
      await p.getByRole('button', { name: '지급 더하기' }).click();
      await fill(2, 1, '180000', '1');
      step('L 지급 2건 = 1,620 / 160, 1일분은 0', /지급 2건의 예상 원천징수 소득세는 모두 1,620원, 지방소득세는 160원.*지급 2 — 1일분 180,000원: 세액 810원 → 1,000원 미만이라 0원/, await answer(p));
      // F — 같은 5일을 매일 지급(5건) = 모두 0
      await fill(1, 1, '180000', '1');
      for (const n of [3, 4, 5]) {
        await p.getByRole('button', { name: '지급 더하기' }).click();
        await fill(n, 1, '180000', '1');
      }
      step('F 매일 지급 5건 = 모두 0', '지급 5건의 예상 원천징수 소득세는 모두 0원, 지방소득세는 0원입니다', await answer(p));
    },
  },
  'shutdown-allowance': {
    path: '/tools/shutdown-allowance',
    journey: async (p, step) => {
      await workplaceScaleJourney(p, step);
      // 첫 화면 = 5명 이상 · 회사 사정 · 3개월 임금 9,000,000 · 월급 3,000,000 / 주 40h / 1일 8h, 날짜·휴업일수는 비어 있다
      step('휴업 시작일 없음', '휴업을 시작한 날을 넣어 주세요', await answer(p));
      await p.getByLabel('휴업 시작일', { exact: true }).fill('2026-11-01');
      await p.getByLabel(/^휴업 마지막 날/).fill('2026-11-30');
      await p.getByLabel('입사일', { exact: true }).fill('2024-03-01');
      await p.getByLabel('휴업일수', { exact: true }).fill('26');
      step('C4 §2② — 평균 97,826.09 < 통상 114,832.54 → 통상 × 26 × 0.7, 원 미만 올림', /2,089,953원 이상.*제2조제2항/, await answer(p));
      step('달력 나누기 30일 = 월~금 21 · 토 4 · 일 5', '달력으로 30일 — 월~금 21일, 토요일 4일, 일요일 5일', (await p.locator('section[aria-label="휴업기간"]').innerText()).replace(/\s+/g, ' '));
      await p.getByLabel('휴업 시작일', { exact: true }).fill('2026-11-02');
      await p.getByLabel(/^휴업 전 3개월 동안 받은 임금 총액/).fill('13800000');
      await p.getByLabel('일급', { exact: true }).check();
      await p.getByLabel(/^일급\(/).fill('100000');
      await p.getByLabel('휴업일수', { exact: true }).fill('10');
      step('C2 단서 — 평균 150,000 · 통상 100,000 → 두 값 나란히, 회사가 고름', /평균임금 기준 1,050,000원 이상, 또는 통상임금 기준 1,000,000원.*회사가 고릅니다/, await answer(p));
      await p.getByLabel(/^일급\(/).fill('110000');
      step('C1 꼴 — 0.7 × 150,000 = 105,000 ≤ 110,000 → 한 값', '휴업수당은 1,050,000원 이상입니다', await answer(p));
      await p.getByLabel(/^일급\(/).fill('100000');
      await p.getByLabel('휴업일수', { exact: true }).fill('5');
      await p.getByLabel(/^휴업 중 받은 임금/).fill('250000');
      step('C5 시행령 §26 — (750,000 − 250,000) × 0.7 = 350,000 · 단서 250,000', /평균임금 기준 350,000원 이상, 또는 통상임금 기준 250,000원/, await answer(p));
      await p.getByLabel(/^휴업 중 받은 임금/).fill('');
      await p.getByLabel(/^휴업 전 3개월 동안 받은 임금 총액/).fill('12000000');
      await p.getByLabel(/^뺄 기간 일수/).fill('10');
      await p.getByLabel(/^뺄 기간에 받은 임금/).fill('700000');
      await p.getByLabel(/^일급\(/).fill('130000');
      step('C10 앞선 휴업 10일·700,000 빼기 → 137,804.88 × 5 × 0.7 = 482,317.08 → 올림', '482,318원', await answer(p));
      await p.getByLabel(/^뺄 기간 일수/).fill('');
      await p.getByLabel(/^뺄 기간에 받은 임금/).fill('');
      await p.getByLabel(/^12개월 동안 받은 상여금 합계/).fill('4800000');
      await p.getByLabel(/^일급\(/).fill('100000');
      await p.getByLabel('휴업일수', { exact: true }).fill('10');
      step('상여금 3/12 — (12,000,000 + 1,200,000) ÷ 92 = 143,478.27 → 단서가 생긴다', /평균임금 기준 1,004,348원 이상, 또는 통상임금 기준 1,000,000원/, await answer(p));
      await p.getByLabel('1일 소정근로시간', { exact: true }).fill('12');
      step('1일 소정근로시간 8시간 범위(근기68207-865) — 12시간은 받지 않는다', /8시간 범위/, await answer(p));
      await p.getByLabel('1일 소정근로시간', { exact: true }).fill('8');
      await p.getByLabel('4명 이하', { exact: true }).check();
      step('C12 상시 4명 이하 = 계산하지 않음(별표1)', /계산하지 않습니다.*4명 이하.*별표1/, await answer(p));
      await p.getByLabel('5명 이상', { exact: true }).check();
      await p.getByLabel('천재지변 등 회사가 막을 수 없는 사유', { exact: true }).check();
      step('C13 불가항력 = 귀책사유 아님', /계산하지 않습니다.*귀책사유가 아니/, await answer(p));
      await p.getByLabel('노동위원회 승인을 받았다(부득이한 사유)', { exact: true }).check();
      step('C13 노동위 승인 = 승인 지급률, 별지 제4호서식', /승인된 지급률.*별지 제4호서식/, await answer(p));
      step('멈춤 상태 줄', '계산하지 않음 · 이 계산기가 다루는 범위 밖입니다', await answer(p));
    },
  },
  'attendance-rate': {
    path: '/tools/attendance-rate',
    journey: async (p, step) => {
      // 첫 화면 = 입사 2024-03-04 · 연차가 생기는 날 2026-03-04(근속 2년, 15일) · 소정근로일수 250 · 결근 5
      const field = (name: string) => p.getByLabel(name, { exact: true });
      const S = field('1년 소정근로일수');
      const absent = field('무단결근, 개인 사정으로 쉬고 휴가로 돌리지 않은 날');
      const strike = field('정당한 쟁의행위 기간');
      const union = field('노동조합 전임 기간');
      const month = () => p.locator('section[aria-label="한 달 개근 확인"]').innerText();
      step('C1 245/250 = 98% → 15일(§60①)', /출근율은 98\.00%로 80% 이상입니다.*15일이 생깁니다/, await answer(p));
      await S.fill('248');
      await absent.fill('49');
      step('C2a 199/248 = 80.24% → 15일(임금근로시간과-636)', /80\.24%로 80% 이상.*15일/, await answer(p));
      await absent.fill('50');
      step('C2b 198/248 = 79.83%, 빼는 날 없음 → §60②', /79\.83%로 80%에 못 미칩니다.*1개월 개근할 때마다 1일/, await answer(p));
      await field('그 달 소정근로일수').fill('20');
      await field('그 달 빼는 날').fill('10');
      await field('그 달 결근한 날').fill('0');
      step('M1 월20 · 쟁의10 · 나머지 개근 → 1일(근로기준정책과-8676)', /그 달은 개근입니다 — 1일/, await month());
      await field('그 달 결근한 날').fill('1');
      step('M2 결근1 → 0일', /결근한 날이 있어/, await month());
      await field('그 달 빼는 날').fill('20');
      await field('그 달 결근한 날').fill('0');
      step('M3 월 전부 빼는 날 → 0일(근로기준과-2373)', /전부가 빼는 날이라/, await month());
      await S.fill('250');
      step('C12 200/250 = 정확히 80% → 15일', /80\.00%로 80% 이상/, await answer(p));
      await S.fill('248');
      await strike.fill('48');
      await absent.fill('1');
      step('C3 빼는 날이 있어도 80% 이상이면 줄이지 않음(임금근로시간과-906)', /80\.24%.*15일.*줄이지 않습니다/, await answer(p));
      await absent.fill('10');
      step('C4 76.61% · 실질 95% → 15 × 200/248(2015다66052)', /76\.61%.*95\.00%.*12\.0967…일/, await answer(p));
      await field('입사일').fill('2021-03-04');
      await S.fill('250');
      await strike.fill('');
      await union.fill('100');
      step('C5 근속 5년 17일 × 150/250 = 10.2일(근로개선정책과-3370)', /10\.2일/, await answer(p));
      await union.fill('250');
      await absent.fill('');
      step('C11 노조 전임 1년 전부 → 생기지 않음', /생기지 않습니다/, await answer(p));
      step('생기지 않음 — 다음 할 일', '연차휴가 계산기', await answer(p));
      await field('입사일').fill('2024-03-04');
      await union.fill('');
      await field('부당하다고 확정된 정직 등 징계 기간').fill('20');
      await absent.fill('35');
      step('C18 두 값 — 근로기준과-3296 13.8일 / 2011다95519 유추 15일', /갈립니다.*13\.8일.*15일/, await answer(p));
      await field('부당하다고 확정된 정직 등 징계 기간').fill('');
      await absent.fill('');
      await field('부당해고 기간').fill('200');
      step('C10a 부당해고 200일 = 출근 간주 → 100%(2011다95519)', /100\.00%.*15일/, await answer(p));
      await field('부당해고 기간').fill('');
      await field('연차가 생기는 날').fill('2024-11-04');
      step('입사 8개월 → §60② 월 개근만', /1년이 되지 않았습니다.*1개월 개근/, await answer(p));
    },
  },
  'contractor-check': {
    path: '/tools/contractor-check',
    journey: async (p, step) => {
      // 첫 화면 = 질문 답 없음 · 월 보수 3,000,000 · 식대 없음 · 가족 1명. 점검 카드와 금액 카드가 따로다(data-part)
      const check = () => answer(p, '[data-part="check"] section[aria-live]');
      const money = () => answer(p, '[data-part="money"] section[aria-live]');
      // 보기 글자가 입력 뒤에 와서 getByLabel 정규식(/^예/)은 앞 공백 때문에 못 찾는다 — radio 이름으로 고른다
      const pick = async (q: RegExp, option: RegExp) => p.getByRole('group', { name: q }).getByRole('radio', { name: option }).check();
      const Q = [/^회사가 업무 내용을/, /^회사가 근무시간과/, /^일에 쓰는 비품/, /^다른 사람을 고용해/, /^보수가 일한 시간/, /^기본급이나 고정급/, /^보수에서 근로소득세를/, /^회사 취업규칙/];
      step('답 없음 = 확인이 필요합니다', '확인이 필요합니다', await check());
      step('M1 300만 — 나란히', /3\.3%로 떼면 2,901,000원, 근로소득으로 떼면 2,626,700원/, await money());
      // P3 — 2004다29736 사실관계형: Q1·Q2 예, Q3·Q4 아니요, Q5 시간·일수, Q6~Q8 아니요(고정급 없음·3.3%·취업규칙 미적용)
      for (const [i, o] of [[0, /^예/], [1, /^예/], [2, /^아니요/], [3, /^아니요/], [4, /^예/], [5, /^아니요/], [6, /^아니요/], [7, /^아니요/]] as const) await pick(Q[i], o);
      step('P3 — Q1~Q5 있음, Q6·Q7 판결 단서 문장, Q8 두 근거 문장, 「적습니다」 없음', /^(?![\s\S]*적습니다)(?=[\s\S]*근로자로 볼 요소가 있습니다)(?=[\s\S]*뒤집기에는 부족하다고 보았습니다)[\s\S]*쉽게 볼 수 없다는 것이 판례입니다/, await check());
      // P2 — 독립 쪽 전부
      for (const [i, o] of [[0, /^아니요/], [1, /^아니요/], [2, /^예/], [3, /^예/], [4, /^아니요/]] as const) await pick(Q[i], o);
      step('P2 — Q1~Q4 적음, Q5 는 2947 회시를 함께 쓴 문장, Q6·Q7 판결 단서 문장', /^(?![\s\S]*요소가 있습니다)[\s\S]*요소가 적습니다[\s\S]*근로기준정책과-2947[\s\S]*쉽게 볼 수 없다는 것이 판례입니다/, await check());
      const pay = p.getByLabel(/^월 보수/);
      const meal = p.getByLabel(/^그중 식대/);
      await pay.fill('2345678');
      step('M2 끝수 버림', /3\.3%로 떼면 2,268,278원, 근로소득으로 떼면 2,084,308원/, await money());
      await pay.fill('3000000');
      await meal.fill('200000');
      step('M3 식대 20만 — 3.3%는 전액, 근로소득만 비과세', /3\.3%로 떼면 2,901,000원, 근로소득으로 떼면 2,665,440원/, await money());
      await meal.fill('');
      await pay.fill('12000000');
      step('M7 표 밖 — 근로소득 소득세 계산하지 않음', /11,604,000원.*소득세를 계산하지 않고.*909,100원/, await money());
      await pay.fill('30000');
      step('3만원 — 근로소득 쪽은 계산하지 않고 3.3%만', /29,010원.*근로소득 쪽은 계산하지 않았습니다/, await money());
      await pay.fill('33000');
      step('S1 990원도 뗀다', '3.3%로 떼면 31,920원', await money());
      step('S1 — 근로소득 쪽은 국민연금 기준소득월액 하한으로 셈했다고 밝힌다', /기준소득월액 하한 410,000원[\s\S]*60시간 미만/, await money());
      // 근로소득 쪽에만 쓰는 칸이 틀려도 3.3% 쪽은 남는다(PR #126 검토 1·16)
      await pay.fill('3000000');
      await p.getByLabel(/^공제대상가족 수/).fill('');
      step('가족 칸 비움 — 3.3% 쪽은 그대로, 근로소득 쪽만 계산하지 않음', /3\.3%로 떼면 2,901,000원[\s\S]*공제대상가족 수를 확인해 주세요/, await money());
    },
  },
  'contract-check': {
    path: '/tools/contract-check',
    waitUntil: 'load',
    journey: async (p, step) => {
      // 4단계 입력(기본 → 근로시간 → 임금·지급 → 문제조항) → 결과. section[aria-live] 가 없어 결과는 #cc-print-area 의 항목(li)을
      // 규칙 이름으로 잡는다. 선택지는 radio 가 아니라 button 이다. 「다시 입력하기」는 입력값을 지우지 않아 시나리오마다 새로 연다.
      // 기대값 = tests/unit/contract-check-part-time-law.test.ts(A·B·C)·contract-check-review3.test.ts 「2 폼·사진 경로」
      const minwage = () => answer(p, '#cc-print-area li:has-text("최저임금 충족")');
      const next = () => p.getByRole('button', { name: '다음', exact: true }).click();
      const screen = async (tag: string) => {
        const hits = bannedHits(await p.locator('main').innerText());
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        step(`${tag} — 금지어·넘침`, 'banned 0 overflow false', `banned ${hits.join(',') || 0} overflow ${overflow}`);
      };
      const run = async (tag: string, s: { pay: '시급제' | '월급제'; wage: string; included?: boolean; days?: string; start?: string; end?: string; rest?: string }, first = false) => {
        if (!first) await p.goto(`${BASE}/tools/contract-check`, { waitUntil: 'load' });
        // load 직후 채우면 하이드레이션이 값을 되돌릴 수 있다 — React 가 입력칸에 이벤트를 붙인 뒤에 시작한다
        await p.waitForFunction(() => Object.keys(document.querySelector('input[aria-label="계약 시작일"]') ?? {}).some((k) => k.startsWith('__reactProps')));
        // 입력 단계 화면(1~4)의 금지어·넘침은 첫 시나리오에서만 본다. 계약 시작일이 없으면 최저임금 연도를 못 정해 「자료 필요」 — 2026년(10,320원)으로 고정
        await p.getByLabel('계약 시작일', { exact: true }).fill('2026-03-02');
        await p.getByRole('button', { name: s.pay, exact: true }).click();
        // 「시급」 칸과 「주휴 포함」 선택은 시급제를 누른 뒤에만 나온다
        await p.getByLabel(s.pay === '시급제' ? '시급' : '기본급', { exact: true }).fill(s.wage);
        if (s.included) await p.getByRole('button', { name: '포함', exact: true }).click();
        if (first) await screen(`${tag} 1단계(기본)`);
        await next();
        await p.getByLabel('주 근무일수', { exact: true }).fill(s.days ?? '5');
        await p.getByLabel('출근 시각', { exact: true }).fill(s.start ?? '09:00');
        await p.getByLabel('퇴근 시각', { exact: true }).fill(s.end ?? '18:00');
        await p.getByLabel('하루 휴게시간', { exact: true }).fill(s.rest ?? '60');
        if (first) await screen(`${tag} 2단계(근로시간)`);
        await next();
        if (first) await screen(`${tag} 3단계(임금·지급)`);
        await next();
        if (first) await screen(`${tag} 4단계(문제조항)`);
        await p.getByRole('button', { name: '결과 보기', exact: true }).click();
        await p.locator('#cc-print-area').waitFor();
        await screen(`${tag} 결과`);
      };
      // ① 월급제 — 2,156,880 ÷ 209H = 10,320(법리 C, 「주 40H → 209H」)
      await run('①', { pay: '월급제', wage: '2156880' }, true);
      step('① 월급제 2,156,880 ÷ 209H = 10,320 — 위반 아님(적정)', /^적정 최저임금 충족 .*월 산입 임금 2,156,880\(기본급\) ÷ 최저임금 적용기준 월 209H = 시간당 10,320 ≥ 2026년 최저시급 10,320/, await minwage());
      // ①-2 월급제 2,156,879 — 월 환산 2,156,880 에 1원 미달. 시간급을 반올림해 비교하지 않는다(261122 원격 점검 P1)
      await run('①-2', { pay: '월급제', wage: '2156879' });
      step('①-2 월급제 2,156,879 ÷ 209H = 10,319.99 — 위반', /^위반 최저임금 충족 .*월 산입 임금 2,156,879\(기본급\) ÷ 최저임금 적용기준 월 209H = 시간당 10,319\.99 < 2026년 최저시급 10,320 \(시간당 0\.01원 미달, 최저임금법 시행령 §5①3호\)/, await minwage());
      // ①-3 단시간 주 20H(09:00~14:00 휴게 60분) 월급 1,073,282 — 월 시간은 104.2857H(정수 반올림 104H 로 줄이지 않는다, 261122 PR #250 검토)
      await run('①-3', { pay: '월급제', wage: '1073282', end: '14:00' });
      step('①-3 주 20H 1,073,282 ÷ 104.2857H = 10,292 — 위반', /^위반 최저임금 충족 .*월 산입 임금 1,073,282\(기본급\) ÷ 최저임금 적용기준 월 104\.2857H = 시간당 10,292 < 2026년 최저시급 10,320 \(시간당 28원 미달, 최저임금법 시행령 §5①3호\)/, await minwage());
      // ② 시급제 9,000 — 계약 시급으로만 비교(법리 A). 산출시간을 비우면 시급 뒤에 판독 근거 한 구절이 붙는다
      await run('②', { pay: '시급제', wage: '9000' });
      step('② 시급 9,000 < 10,320 — 위반', /^위반 최저임금 충족 .*계약 시급 9,000 \(시급제·산출근거 시간 없음 — 기본급을 시급으로 봄\) < 2026년 최저시급 10,320 \(시간당 1,320원 미달\)/, await minwage());
      // ③ 시급제 10,320 · 주휴 포함 — 10,320 × (40+8)/40 = 12,384 미달(법리 B)
      await run('③', { pay: '시급제', wage: '10320', included: true });
      step('③ 주휴 포함 시급 10,320 < 기준액 12,384 — 위반', /^위반 최저임금 충족 .*주휴 포함 시급 10,320 \(시급제·산출근거 시간 없음 — 기본급을 시급으로 봄\) < 기준액 = 최저시급 10,320 × \(소정 40H\+주휴 8H\)\/40H = 12,384 \(최저임금법 시행령 §5①2호\)/, await minwage());
      step('③ 수정 방향 — 12,384원 이상', /수정 방향: 주휴 포함 시급을 2026년 최저시급 × \(소정\+주휴\)\/소정 = 12,384원 이상/, await minwage());
      // ④ 주4일 10:00~22:00 휴게 155분(하루 9.42H) — 소정은 하루 8H 까지(§50②, #137) → 32H+주휴 6.4H, 196H 로 나누지 않는다
      await run('④', { pay: '월급제', wage: '1870364', days: '4', start: '10:00', end: '22:00', rest: '155' });
      step('④ 주4일·하루 9.42H 기본급 1,870,364 — 소정 하루 8H 상한으로 적정', /^적정 최저임금 충족 .*1,870,364.*시간당 11,2\d\d ≥ 2026년 최저시급 10,320/, await minwage());
    },
  },
  'contract-write': {
    path: '/tools/contract-write',
    journey: async (p, step) => {
      // 의정부 주4 회귀 표본(261103 교정) — 기대값 = tests/unit/contract-write-design.test.ts·contract-write-document.test.ts
      const sent: string[] = [];
      p.on('request', (r: Request) => sent.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`));
      // 드라이브가 운영의 처음·다시·용도 답 숫자에 섞이지 않게 기록 주소만 막고, 보낸 본문을 본다
      const finishes: string[] = [];
      await p.route('**/api/tools/contract-write/usage', async (route: Route) => {
        finishes.push(route.request().postData() ?? '');
        await route.fulfill({ status: 204 });
      });
      await p.waitForFunction(() => Object.keys(document.querySelector('input[aria-label="사업체명"]') ?? {}).some((k) => k.startsWith('__reactProps')));
      step('빈 입력 — 필요한 칸 안내', /입력이 필요합니다: 사업체명, 근로자 성명, 계약 시작일, 근무장소, 업무, 월 임금 총액/, await answer(p, '#cw-result'));
      await p.getByLabel('사업체명', { exact: true }).fill('합성테스트 사업장');
      await p.getByLabel('대표자', { exact: true }).fill('합성대표');
      await p.getByLabel('근로자 성명', { exact: true }).fill('합성근로자');
      await p.getByLabel('계약 시작일', { exact: true }).fill('2026-03-01');
      await p.getByLabel('작성일', { exact: true }).fill('2026-02-26');
      await p.getByLabel('근무장소', { exact: true }).fill('합성테스트 본점');
      await p.getByLabel('업무', { exact: true }).fill('홀 서비스');
      await p.getByRole('button', { name: '금', exact: true }).click();
      await p.getByLabel('출근 시각', { exact: true }).fill('10:00');
      await p.getByLabel('퇴근 시각', { exact: true }).fill('22:00');
      await p.getByLabel('하루 휴게시간', { exact: true }).fill('155');
      await p.getByLabel('연간 공휴일 근무 예정 일수', { exact: true }).fill('22');
      await p.getByLabel('월 임금 총액', { exact: true }).fill('2600000');
      const result = await answer(p, '#cw-result');
      // #151 — 공휴일 8시간 넘는 시간을 연장 1.5 + 휴일 0.5(법정 2.0)로 고쳐 교정 표본(1,870,364 · 휴일 21.76시간)에서 휴일 시간만 바뀌었다
      step('기본급이 잔액 — 1,895,839원', /기본급\(주휴 포함\)\(잔액\) 166\.85시간 1,895,839원/, result);
      step('연장 419,652 · 휴일 211,788 · 연차 72,721', /연장근로수당 36\.93시간 419,652원 휴일근로수당 18\.64시간 211,788원 연차수당 6\.4시간 72,721원/, result);
      step('통상시급 11,362.67원 · 최저시급 이상', /통상시급 11,362\.67원 \(2026년 최저시급 10,320원 이상\)/, result);
      step('점검 규칙 되먹임 — 손볼 항목 없음', /손볼 항목이 없습니다/, result);
      // 단위·흡수 선택(261103)
      await p.getByRole('button', { name: '100원 단위 올림', exact: true }).click();
      step('100원 단위 올림 — 기본급 1,895,700원·되먹임 손볼 항목 없음', /1,895,700원.*419,700원.*211,800원.*72,800원.*손볼 항목이 없습니다/, await answer(p, '#cw-result'));
      await p.getByRole('button', { name: '원 단위(반올림)', exact: true }).click();
      await p.getByRole('button', { name: '휴일근로수당', exact: true }).click();
      step('잔액을 휴일근로수당으로', /휴일근로수당\(잔액\) 18\.64시간 211,788원/, await answer(p, '#cw-result'));
      await p.getByRole('button', { name: '기본급(주휴 포함)', exact: true }).click();
      mkdirSync(OUT, { recursive: true });
      const width = p.viewportSize()?.width;
      for (const [label, ext, magic] of [['엑셀로 받기', 'xlsx', 'PK'], ['한글로 받기', 'hwpx', 'PK'], ['PDF로 받기', 'pdf', '%PDF']] as const) {
        const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.getByRole('button', { name: label, exact: true }).click()]);
        const buf = require('node:fs').readFileSync(await dl.path());
        writeFileSync(resolve(OUT, `contract-write-${width}.${ext}`), buf);
        step(`${ext} 내려받음`, magic, buf.subarray(0, magic.length).toString());
      }
      // 끝낸 기록 — 세 파일을 받아도 처음 1건, 질문은 한 번
      await p.getByRole('button', { name: '시험 삼아', exact: true }).click();
      step('끝낸 뒤 질문 — 답하면 닫힌다', /답을 받았습니다\./, await answer(p, '#cw-result'));
      step('끝낸 기록은 이름만', '{"event":"first"} {"event":"trial"}', finishes.join(' '));
      // 야간(261103 전수 개선) — 22:30 퇴근이면 22:00~22:30 야간 가산 항목이 생긴다
      await p.getByLabel('퇴근 시각', { exact: true }).fill('22:30');
      step('22:30 퇴근 — 야간근로수당 항목', /야간근로수당 \d/, await answer(p, '#cw-result'));
      // 주 20H 경계(261122 PR #250 검토) — 통상시급 10,320.50 이어도 기본급 ÷ 104.2857H 가 미달이면 「이상」 이라고 하지 않는다.
      // 기대값 = tests/unit/contract-minwage-boundary-261122.test.ts 「사이트 폼 기본값 · 월~금 09:00~13:00」
      await p.getByRole('button', { name: '금', exact: true }).click();
      await p.getByLabel('출근 시각', { exact: true }).fill('09:00');
      await p.getByLabel('퇴근 시각', { exact: true }).fill('13:00');
      await p.getByLabel('하루 휴게시간', { exact: true }).fill('0');
      await p.getByLabel('연간 공휴일 근무 예정 일수', { exact: true }).fill('0');
      await p.getByLabel('월 임금 총액', { exact: true }).fill('1117504');
      step(
        '주 20H 1,117,504 — 비교 시급 10,319.93 미달 · 통상시급 10,320.50 옆에 「이상」 없음',
        /최저임금 비교: 월 산입 임금 1,076,222\(기본급\(주휴 포함\)\) ÷ 최저임금 적용기준 월 104\.2857H = 시간당 10,319\.93 < 2026년 최저시급 10,320 \(시간당 0\.07원 미달, 최저임금법 시행령 §5①3호\) — 통상시급 10,320\.50원은 월 총액을 표의 시간\(108\.28시간\)으로 나눈 값이라 비교 시급과 다릅니다/,
        await answer(p, '#cw-result'),
      );
      // 파트 단계가 「금」을 눌러 주5로 맞추므로 여기서 다시 끈다
      await p.getByRole('button', { name: '금', exact: true }).click();
      // 시급·일급 파트 — 수원 파트 양식 a(평일 11:00~17:00 · 휴게 30분 · 시간당 13,000원 · 공휴일 16일). 기대값 = tests/unit/contract-write-part.test.ts
      await p.getByRole('button', { name: '시급·일급 파트', exact: true }).click();
      await p.getByRole('button', { name: '금', exact: true }).click();
      await p.getByLabel('출근 시각', { exact: true }).fill('11:00');
      await p.getByLabel('퇴근 시각', { exact: true }).fill('17:00');
      await p.getByLabel('하루 휴게시간', { exact: true }).fill('30');
      await p.getByLabel('연간 공휴일 근무 예정 일수', { exact: true }).fill('16');
      await p.getByLabel('시간당 지급액', { exact: true }).fill('13000');
      const part = await answer(p, '#cw-result');
      step('파트 — 일 지급액 78,000원 구성', /기본급\(잔액\) 5\.5시간 58,293원 주휴수당 1\.1시간 11,658원 연차수당 0\.25시간 2,683원 휴일근로수당 0\.51시간 5,366원 합계 7\.36시간 78,000원/, part);
      step('파트 — 통상시급 10,598.60원 · 되먹임 손볼 항목 없음', /통상시급 10,598\.60원 .*손볼 항목이 없습니다/, part);
      const [partDl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.getByRole('button', { name: '한글로 받기', exact: true }).click()]);
      const partBuf = require('node:fs').readFileSync(await partDl.path());
      writeFileSync(resolve(OUT, `contract-write-part-${width}.hwpx`), partBuf);
      step('파트 hwpx 내려받음', 'PK', partBuf.subarray(0, 2).toString());
      // 입력값이 실린 요청 0건 — 계산·파일 생성은 브라우저 안에서만(글꼴 파일 GET 만 허용)
      const leaked = sent.filter((s) => s.includes('2600000') || s.includes('%ED%95%A9%EC%84%B1%EA%B7%BC%EB%A1%9C%EC%9E%90') || s.includes('합성근로자'));
      step('입력값이 실린 요청 0건', '0', String(leaked.length));
    },
  },
  'pay-proration': {
    path: '/tools/pay-proration',
    journey: async (p, step) => {
      await workplaceScaleJourney(p, step);
      // 첫 화면 = 입사·퇴사한 달 일할 · 월급 2,508,000(= 209 × 12,000) · 5명 이상 · 회사 기준 모름
      const month = p.getByLabel('급여 달');
      const hol = p.getByLabel(/^그달 평일 중 쉬는 공휴일/);
      const start = p.getByLabel(/^입사일/);
      const end = p.getByLabel(/^퇴사일/);
      const rounding = p.getByLabel('원 미만 끝수 처리(회사 기준)');
      step('입사일·퇴사일 없음', '그달 중간에 입사했으면 입사일을', await answer(p));
      // C1 — 2026-03, 3/16(월) 입사, 3/2 대체공휴일 입력
      await month.fill('2026-03');
      await hol.fill('2');
      await start.fill('2026-03-16');
      step('C1 회사 기준 모름 = 방식별 폭', /1,254,000원에서 1,433,142\.86원까지 갈립니다.*회사에 물어볼 문장/, await answer(p));
      await p.getByLabel('적혀 있다', { exact: true }).check();
      await p.getByLabel(/30일 기준\(지급식\) —/).check();
      step('C1 30일 기준(지급식) 16/30', '1,337,600원입니다', await answer(p));
      await p.getByLabel(/시간 기준 —/).check();
      step('C1 시간 기준 112시간', '1,344,000원입니다', await answer(p));
      await p.getByLabel(/그달 달력 일수 기준 —/).check();
      step('C1 달력 일수 16/31 — 끝수 기준 없음', /1,294,451\.61원입니다.*원 미만이 남는 값/, await answer(p));
      await rounding.selectOption('FLOOR');
      step('C1 달력 일수 — 버림·1원', '1,294,451원입니다', await answer(p));
      await rounding.selectOption('none');
      // C6 — 주 중간(3/18 수) 입사: 첫 주 주휴 두 값
      await start.fill('2026-03-18');
      await p.getByLabel(/시간 기준 —/).check();
      step('C6 첫 주 주휴 두 값', /첫 주 주휴를 넣지 않으면 1,056,000원, 첫 주 주휴를 넣으면 1,152,000원/, await answer(p));
      // E — 3/31 하루 재직: 30일 기준(공제식) 0원 · 유급시간 8 × 최저시급 82,560원보다 적은 방식 알림(회사 기준 모름)
      await start.fill('2026-03-31');
      await p.getByLabel('적혀 있지 않거나 모른다', { exact: true }).check();
      step('E 31일 달 하루 재직 — 공제식 0원 · 최저임금 참고 알림', /0원에서 119,428\.57원까지 갈립니다.*82,560원보다 적습니다/, await answer(p));
      await p.getByLabel('적혀 있다', { exact: true }).check();
      // C3 — 2026-02 퇴사: 금요일 퇴사(주휴 없음) / 일요일까지 재직(주휴 생김)
      await start.fill('');
      await month.fill('2026-02');
      await hol.fill('');
      await end.fill('2026-02-13');
      step('C3a 2/13(금) 퇴사 96시간', /1,152,000원입니다.*임금근로시간과-1736/, await answer(p));
      await end.fill('2026-02-15');
      step('C3b 2/15(일)까지 재직 104시간', '1,248,000원입니다', await answer(p));
      // C5 — 4명 이하 · 설 연휴 입력: 공휴일 유급/무급 두 값
      await end.fill('');
      await start.fill('2026-02-02');
      await hol.fill('16, 17, 18');
      await p.getByLabel('4명 이하', { exact: true }).check();
      step('C5 4명 이하 공휴일 두 값', /공휴일을 유급으로 했으면 2,208,000원, 공휴일을 무급으로 했으면 1,920,000원.*제55조 제2항/, await answer(p));
      // A — 결근·지각 공제(2026-11)
      await p.getByLabel('결근·지각 공제(그달 내내 재직)').check();
      await p.getByLabel('5명 이상', { exact: true }).check();
      await month.fill('2026-11');
      await hol.fill('');
      const abs = p.getByLabel(/^무급 결근일/);
      await abs.fill('18');
      step('A1·A2 1일 단가 폭 · 결근일분만 / 그 주 주휴까지', /결근일분만이면 83,600원에서 96,000원 사이, 그 주 주휴 1일분까지 빼면 167,200원에서 192,000원 사이.*회사 규정·관행/, await answer(p));
      await abs.fill('18, 19');
      step('A5 같은 주 2일 = 주휴 1일만', /결근일분만이면 167,200원에서 192,000원 사이, 그 주 주휴 1일분까지 빼면 250,800원에서 288,000원 사이/, await answer(p));
      await abs.fill('');
      await p.getByLabel('지각·조퇴 합계 시간').fill('8');
      await p.getByLabel(/^회사가 공제한 금액/).fill('192000');
      await p.getByLabel(/^평균임금 1일분/).fill('81782.6');
      step('A6·B 지각 8시간 — 정했으면 96,000 / 없으면 0 · 192,000 공제 = 초과 96,000 · 1회 한도(한 번이라면)', /정했으면 그 시간분 96,000원, 정한 것이 없으면 0원.*96,000원 많습니다.*한 번의 감급이라면 1회 한도 40,891\.3원보다 큽니다.*법무811-21010 처럼/, await answer(p));
    },
  },
  // 육아기 근로시간 단축 — 기대값 출처 = tests/unit/calc-childcare-reduction.test.ts(상한 걸림 865,000 · 고시 금액 30만+10만)
  'childcare-reduction': {
    path: '/tools/childcare-reduction',
    journey: async (p, step) => {
      const yes = (legend: RegExp, choice: string) => p.getByRole('group', { name: legend }).getByLabel(choice, { exact: true }).check();
      step('빈 화면 — 금액 대신 더 알려 줄 사실', /더 알려 주면 계산하는 것.*월 통상임금/, await answer(p));
      await p.getByLabel(/^월 통상임금/).fill('3000000');
      await p.getByLabel('단축 전 1주 소정근로시간', { exact: true }).fill('40');
      await p.getByLabel('단축 후 1주 소정근로시간', { exact: true }).fill('24');
      await p.getByLabel('단축 시작일', { exact: true }).fill('2027-02-01');
      step('상한 걸림 300만·40→24 = 625,000 + 240,000(§104의2②)', '한 달 865,000원', await answer(p));
      await p.getByLabel(/^단축 종료일/).fill('2027-07-31');
      step('6개월 합계 5,190,000 · 신청 기간', /5,190,000원.*2027\.03\.01\.부터 2028\.07\.31\.까지/, await answer(p));
      await yes(/우선지원대상기업입니까/, '예');
      await yes(/첫~세 번째 사례입니까/, '예');
      step('사업주 장려금 30만 + 10만 = 40만 × 6 = 240만(고시 별표 5 제2호)', /사업주 장려금 월액 400,000원.*2,400,000원/, await answer(p));
      await yes(/180일 이상입니까/, '아니오');
      step('180일 아니오 → 미충족', '미충족', await answer(p));
      await p.getByLabel('단축 후 1주 소정근로시간', { exact: true }).fill('10');
      step('단축 후 10시간 → 범위 오류(남녀고용평등법 §19의2③)', '15시간 이상 35시간 이하', await answer(p));
    },
  },
};

async function api(step: (n: string, e: string | RegExp, g: string) => void) {
  const r = await fetch(`${BASE}/api/tools/calc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tool: 'calc_severance', args: { hire_date: '2023-01-01', last_work_date: '2025-12-31', wages_3months: [3000000, 3000000, 3000000], weekly_hours: 40 } }),
  }).then((x) => x.json());
  step('챗봇 계산 API 퇴직금', '8812389', String(r?.result?.severance_pay));
  // 261127 needs — 주 시간 없이 부르면 금액 null·needs 에 물을 질문
  const n = await fetch(`${BASE}/api/tools/calc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tool: 'calc_severance', args: { hire_date: '2023-01-01', last_work_date: '2025-12-31', wages_3months: [3000000, 3000000, 3000000] } }),
  }).then((x) => x.json());
  step('챗봇 계산 API 주 시간 없음 → 금액 null·needs', 'null weekly_hours', `${n?.result?.severance_pay} ${n?.result?.needs?.[0]?.key}`);
}

const wireChecks: Record<string, {
  counts: Record<string, number>; mobileCounts?: Record<string, number>; markers: readonly string[];
}> = {
  'hwp-editor-toego': {
    counts: { 'hwp-editor.ok': 13, 'hwp-editor-review.ok': 10, 'hwp-editor-review.error': 2 },
    // Reopening the panel at 861px reruns the review on the document opened at 860px.
    mobileCounts: { 'hwp-editor.ok': 17, 'hwp-editor-review.ok': 15, 'hwp-editor-review.error': 2 },
    markers: editorMarkers,
  },
  toego: { counts: { 'toego.ok': 2, 'toego.error': 2 }, markers: ['합성표지글'] },
  'mandate-forms': {
    counts: { 'mandate-forms.ok': 3, 'mandate-forms.error': 1 },
    markers: ['가상달빛센터', '모의별빛상점', '가나솔', '다라봄', '0008142673', '0009234581', '920814', '031126', 'data:image/png;base64,'],
  },
  'min-wage': { counts: { 'min-wage.ok': 1 }, markers: ['2156879', '1075000'] },
};

async function drive(id: string) {
  const f = FEATURES[id];
  if (!f) throw new Error(`없는 기능: ${id} (list 로 확인)`);
  const browser = await chromium.launch();
  const report: DriveReport[] = [];
  try {
    for (const vp of VIEWPORTS) {
      const check = wireChecks[id];
      const p = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, serviceWorkers: check ? 'block' : undefined });
      const errors: string[] = [];
      const thirdParty: string[] = [];
      // 제3자 프레임(THIRD_PARTY_FRAMES) 안의 콘솔 오류는 report 에 따로 남기고 판정에서 뺀다. 출처를 모르면 우리 것으로 센다
      p.on('console', (m: ConsoleMessage) => {
        if (m.type() !== 'error') return;
        const from = m.location()?.url ?? '';
        (THIRD_PARTY_FRAMES.some((r) => r.test(from)) ? thirdParty : errors).push(m.text());
      });
      p.on('pageerror', (e: Error) => errors.push(String(e)));
      p.on('dialog', (d: Dialog) => d.dismiss());
      const steps: Step[] = [];
      const step = (name: string, expect: string | RegExp, got: string) =>
        steps.push({ name, expect: String(expect), got, ok: typeof expect === 'string' ? got.includes(expect) : expect.test(got) });
      const wire = check ? await interceptAnalytics(p, BASE, check.markers) : undefined;
      const local = ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(BASE).hostname);
      const res = await p.goto(`${BASE}${f.path}`, { waitUntil: f.waitUntil ?? 'networkidle',
        referer: wire && local ? `${BASE}/fixture-referrer-filename.hwpx` : undefined });
      await f.journey(p, step);
      if (wire) {
        const { events, markerRequests } = await wire();
        const counts: Record<string, number> = {};
        for (const event of events) {
          const key = `${event.get('ep.tool_id')}.${event.get('ep.result')}`;
          counts[key] = (counts[key] ?? 0) + 1;
        }
        const summary = (map: Record<string, number>) => Object.entries(map).sort().map(([k, n]) => `${k}=${n}`).join(', ');
        step('수집 요청의 도구별 결과·건수', /^true /, `${summary(counts) === summary(vp.name === 'mobile' ? check.mobileCounts ?? check.counts : check.counts)} ${summary(counts)}`);
        step('수집 요청의 고정 dl·dr 위반', /^0$/, String(events.filter(e =>
          e.get('dl') !== `https://yellowenvelope.kr${f.path}` || e.get('dr') !== 'https://yellowenvelope.kr/').length));
        step('수집 요청의 사용자 정의 필드 위반', /^0$/, String(events.filter(e =>
          [...e.keys()].filter(k => /^epn?\./.test(k)).sort().join(',') !== 'ep.result,ep.tool_id').length));
        step('최종 수집 배치까지 원문·파일명 표지가 담긴 요청', /^0$/, String(markerRequests));
      }
      if (id === 'severance' && vp.name === 'pc') await api(step);
      // [data-official] = 공단 홈페이지 원문 인용(부서·담당업무). 우리 문장이 아니므로 금지어 검사에서 뺀다
      const text = await p.evaluate(() => {
        const root = (document.querySelector('main') ?? document.body).cloneNode(true) as HTMLElement;
        root.querySelectorAll('[data-official]').forEach((e) => e.remove());
        document.body.appendChild(root);
        root.style.position = 'absolute'; root.style.left = '-99999px';
        const t = root.innerText;
        root.remove();
        return t;
      });
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      mkdirSync(OUT, { recursive: true });
      const shot = resolve(OUT, `${id}-${vp.name}.png`);
      await p.screenshot({ path: shot, fullPage: true });
      const banned = bannedHits(text);
      report.push({ feature: id, viewport: vp.name, url: `${BASE}${f.path}`, http: res?.status(), steps, banned, overflow, consoleErrors: errors, thirdPartyConsole: thirdParty, screenshot: shot });
      await p.close();
    }
  } finally {
    await browser.close();
  }
  return report;
}

function verdict(rows: DriveReport[]) {
  return rows.every((r) => r.http === 200 && r.steps.every((s: Step) => s.ok) && r.banned.length === 0 && !r.overflow && r.consoleErrors.length === 0);
}

if (cmd === 'list') {
  console.log(Object.entries(FEATURES).map(([k, v]) => `${k}\t${v.path}`).join('\n'));
} else if (cmd === 'doctor') {
  const rows: string[] = [];
  let ok = true;
  for (const [id, f] of Object.entries(FEATURES)) {
    const r = await fetch(`${BASE}${f.path}`, { redirect: 'manual' });
    ok &&= r.status === 200;
    rows.push(`${r.status}\t${id}\t${BASE}${f.path}`);
  }
  if (BASE.includes('yellowenvelope.kr')) {
    try {
      const sha = execFileSync('git', ['rev-parse', 'origin/master'], { encoding: 'utf8' }).trim();
      const st = execFileSync('gh', ['api', `repos/seojaehong/labor-law-guide/commits/${sha}/status`, '--jq', '.state'], { encoding: 'utf8' }).trim();
      rows.push(`deploy\torigin/master ${sha.slice(0, 7)} = ${st}`);
      ok &&= st === 'success';
    } catch (e) {
      rows.push(`deploy\t확인 못 함: ${(e as Error).message.split('\n')[0]}`);
      ok = false;
    }
  }
  console.log(rows.join('\n'));
  console.log(ok ? 'doctor: OK' : 'doctor: NOT OK');
  process.exit(ok ? 0 : 1);
} else if (cmd === 'drive') {
  const which = opt('feature', 'all') as string;
  const ids = which === 'all' ? Object.keys(FEATURES) : which.split(',');
  const all: DriveReport[] = [];
  for (const id of ids) all.push(...(await drive(id)));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, 'report.json'), JSON.stringify({ base: BASE, run: RUN, rows: all }, null, 1));
  for (const r of all) {
    const bad = r.steps.filter((s: Step) => !s.ok);
    console.log(`${bad.length || r.banned.length || r.overflow || r.consoleErrors.length || r.http !== 200 ? 'FAIL' : 'PASS'}\t${r.feature}\t${r.viewport}\tsteps ${r.steps.length - bad.length}/${r.steps.length}\tbanned ${r.banned.length}\toverflow ${r.overflow}\tconsole ${r.consoleErrors.length}`);
    for (const s of bad) console.log(`  ✗ ${s.name}: 기대 ${s.expect} / 실제 ${s.got.slice(0, 200)}`);
    if (r.banned.length) console.log(`  ✗ 금지어 ${r.banned.join(',')}`);
    for (const e of r.consoleErrors) console.log(`  ✗ console ${e.slice(0, 200)}`);
    if (r.thirdPartyConsole.length) console.log(`  · 제3자 프레임 콘솔 ${r.thirdPartyConsole.length}건 — 판정 제외(report.json thirdPartyConsole)`);
  }
  const ok = verdict(all);
  console.log(`evidence: ${OUT}`);
  console.log(ok ? 'drive: PASS' : 'drive: FAIL');
  process.exit(ok ? 0 : 1);
} else {
  console.error('사용법: verify.mts <list|doctor|drive> [--feature <id>|all] [--base <url>] [--out <dir>]');
  process.exit(2);
}
