import { expect, test, type Page } from '@playwright/test';

// 끝낸 기록 — 기록 주소가 막히거나 브라우저 저장이 막혀도 파일은 그대로 받는다.
async function open(page: Page) {
  const sent: unknown[] = [];
  // 소식지 안내 창이 버튼을 가리지 않게 닫은 것으로 둔다
  await page.addInitScript(() => { try { localStorage.setItem('nl_modal_v1', 'subscribed'); } catch { /* 저장이 막힌 시험 */ } });
  await page.route('**/api/tools/contract-write/usage', route => {
    sent.push(route.request().postDataJSON());
    return route.abort();
  });
  await fill(page);
  return sent;
}

async function fill(page: Page) {
  await page.goto('/tools/contract-write');
  await page.waitForFunction(() => Object.keys(document.querySelector('input[aria-label="사업체명"]') ?? {}).some(k => k.startsWith('__reactProps')));
  for (const [label, value] of [
    ['사업체명', '합성테스트 사업장'], ['대표자', '합성대표'], ['근로자 성명', '합성근로자'], ['계약 시작일', '2026-03-01'],
    ['근무장소', '합성테스트 본점'], ['업무', '홀 서비스'], ['월 임금 총액', '2600000'],
  ]) await page.getByLabel(label, { exact: true }).fill(value);
}

const save = (page: Page) => Promise.all([
  page.waitForEvent('download', { timeout: 20000 }),
  page.getByRole('button', { name: '엑셀로 받기', exact: true }).click(),
]);
const question = (page: Page) => page.getByRole('group', { name: '이 계약서를 어디에 쓰시나요?' });

test('처음 끝낸 뒤 한 번만 묻고, 다른 날 다시 끝내면 다시로 센다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00+09:00'));
  const sent = await open(page);
  await expect(page.getByText('여럿이 쓰는 PC에서는 「기억하기」를 꺼 두세요.', { exact: true })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
  await save(page);
  await expect(question(page).locator('input, textarea')).toHaveCount(0);
  await question(page).getByRole('button', { name: '실제 업무', exact: true }).click();
  await expect(question(page)).toHaveCount(0);
  // 입력을 비웠다 다시 채워 결과가 다시 그려져도, 또 받아도 묻지 않는다
  await page.getByLabel('업무', { exact: true }).fill('');
  await page.getByLabel('업무', { exact: true }).fill('주방');
  await save(page);
  await expect(question(page)).toHaveCount(0);
  await expect.poll(() => sent).toEqual([{ event: 'first' }, { event: 'work' }]);

  await page.clock.setFixedTime(new Date('2026-12-28T12:00:00+09:00'));
  await fill(page);
  await save(page);
  await expect.poll(() => sent).toEqual([{ event: 'first' }, { event: 'work' }, { event: 'again' }]);
  await expect(question(page)).toHaveCount(0);
});

test('건너뛰면 답을 보내지 않는다', async ({ page }) => {
  const sent = await open(page);
  await save(page);
  await question(page).getByRole('button', { name: '건너뛰기', exact: true }).click();
  await expect(question(page)).toHaveCount(0);
  await expect.poll(() => sent).toEqual([{ event: 'first' }]);
});

test('브라우저 저장이 막혀도 오류 없이 파일을 받는다', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, { get() { throw new DOMException('synthetic block', 'SecurityError'); } });
    }
  });
  const sent = await open(page);
  const [file] = await save(page);
  expect(file.suggestedFilename()).toBe('근로계약서_합성근로자.xlsx');
  await expect(page.getByText(/파일을 만들지 못했습니다/)).toHaveCount(0);
  await expect(question(page)).toHaveCount(0);
  expect(sent).toEqual([]);
});
