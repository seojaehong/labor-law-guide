// 261231 — 연차 엑셀 열기: 파일은 브라우저 안에서만 읽고, 명부는 「명부에 담기」를 눌러야만 바뀐다. 이름은 모두 합성.
import { test, expect, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';

const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
type Sheet = { name: string; hidden?: boolean; rows: unknown[][] };

async function book(sheets: Sheet[]) {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name, s.hidden ? { state: 'hidden' } : undefined);
    ws.addRows(s.rows as never[]);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const open = async (page: Page, sheets: Sheet[], name = '합성비밀명단.xlsx') =>
  page.locator('input[type=file]').setInputFiles({ name, mimeType: TYPE, buffer: await book(sheets) });
const area = (page: Page) => page.getByLabel('이름과 입사일 붙여넣기');
const roster = (page: Page, id: string) =>
  page.evaluate((key) => [localStorage.getItem(key), sessionStorage.getItem(key)].join('|'), 'work-patterns.leave.members.v1:' + id);

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('nl_modal_v1', 'subscribed')));

/** 「기억하기」가 켜진 사업장과 직원 한 명이 이미 있는 브라우저 */
async function remembered(page: Page) {
  await page.addInitScript(() => {
    if (localStorage.getItem('work-patterns.leave.workspaces.v1')) return;
    localStorage.setItem('work-patterns.leave.workspaces.v1', JSON.stringify([
      { id: 'w1', name: '합성상사', kind: 'own', remember: true }, { id: 'w2', name: '합성공업', kind: 'own', remember: true }]));
    localStorage.setItem('work-patterns.leave.members.v1:w1', JSON.stringify([{ name: '기존직원', hireDate: '2020-01-02' }]));
  });
  await page.goto('/tools/leave');
  await expect(area(page)).toHaveValue('기존직원\t2020-01-02');
}

test('파일을 열어도 이름·입사일·파일명이 밖으로 나가지 않는다', async ({ page }) => {
  const sent: string[] = [];
  await page.route('**/*', (route) => {
    const q = route.request();
    sent.push(decodeURIComponent(q.url().replace(/%(?![0-9A-Fa-f]{2})/g, '%25')) + ' ' + (q.postData() ?? ''));
    return new URL(q.url()).hostname === 'localhost' ? route.continue() : route.abort();
  });
  await page.goto('/tools/leave');
  await open(page, [{ name: '명부', rows: [['이름', '입사일'], ['합성가', '2019-03-02'], ['합성나', '2024-01-08']] }]);
  await expect(page.getByText('2명 계산')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(sent.filter((x) => /합성|2019-03-02|2024-01-08/.test(x))).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('합성가');
});

test('기억하기가 켜진 사업장도 「명부에 담기」를 눌러야만 바뀐다', async ({ page }) => {
  await remembered(page);
  await open(page, [{ name: '명부', rows: [['이름', '입사일'], ['합성가', '2019-03-02']] }]);
  await expect(area(page)).toHaveValue('합성가\t2019-03-02');
  expect(await roster(page, 'w1')).toContain('기존직원');
  expect(await roster(page, 'w1')).not.toContain('합성가');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: '1명을 「합성상사」 명부에 담기' }).click();
  await expect.poll(() => roster(page, 'w1')).toContain('합성가');
  // 담은 뒤 고치거나 지워도 다시 누르기 전에는 그대로다
  await area(page).fill('합성다\t2022-02-02');
  await expect(page.getByRole('button', { name: '1명을 「합성상사」 명부에 담기' })).toBeVisible();
  await page.getByRole('button', { name: '지우기', exact: true }).click();
  await page.waitForTimeout(300);
  expect(await roster(page, 'w1')).toContain('합성가');
  expect(await roster(page, 'w1')).not.toContain('합성다');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: '명부도 비우기' }).click();
  await expect.poll(() => roster(page, 'w1')).not.toContain('합성가');
});

test('다른 탭에서 기억하기를 끄면 옛 설정으로 이름을 남기지 않는다', async ({ page }) => {
  await remembered(page);
  await open(page, [{ name: '명부', rows: [['이름', '입사일'], ['합성가', '2019-03-02']] }]);
  await expect(area(page)).toHaveValue('합성가\t2019-03-02');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: '1명을 「합성상사」 명부에 담기' }).click();
  await expect(page.getByText('명부에 있습니다')).toBeVisible();
  const other = await page.context().newPage();
  await other.goto('/robots.txt');
  await other.evaluate(() => {
    const key = 'work-patterns.leave.workspaces.v1';
    localStorage.setItem(key, localStorage.getItem(key)!.replace('"remember":true', '"remember":false'));
    localStorage.removeItem('work-patterns.leave.members.v1:w1');
  });
  await expect(page.getByText('다른 탭에서 이 사업장의 명부나 기억하기를 바꿨습니다')).toBeVisible();
  await expect(area(page)).toHaveValue('합성가\t2019-03-02');
  await page.getByRole('button', { name: '1명을 「합성상사」 명부에 담기' }).click();
  await expect.poll(() => roster(page, 'w1')).toContain('합성가');
  expect(await page.evaluate(() => localStorage.getItem('work-patterns.leave.members.v1:w1'))).toBeNull();
});

test('다른 탭에서 사업장이나 명부를 바꿔도 적던 내용이 남고, 안내가 보인다', async ({ page }) => {
  await remembered(page);
  await open(page, [{ name: '명부', rows: [['이름', '입사일'], ['합성가', '2019-03-02']] }]);
  await area(page).fill('합성가\t2019-03-02\t17');
  await page.evaluate(() => localStorage.setItem('work-patterns.leave.workspace.active.v1', JSON.stringify('w2')));
  const other = await page.context().newPage();
  await other.addInitScript(() => localStorage.setItem('nl_modal_v1', 'subscribed'));
  await other.goto('/tools/leave');
  // 기준일은 화면이 준비된 뒤에 채워진다
  await expect(other.getByLabel('기준일', { exact: true })).not.toHaveValue('');
  await area(other).fill('합성마\t2022-05-02\t16');
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: '1명을 「합성상사」 명부에 담기' }).click();
  await expect.poll(() => roster(page, 'w1')).toContain('합성가');
  await expect(area(page)).toHaveValue('합성가\t2019-03-02\t17');
  expect(await roster(page, 'w2')).not.toContain('합성가');
  await other.getByRole('button', { name: '1명을 「합성공업」 명부에 담기' }).click();
  await expect.poll(() => roster(page, 'w2')).toContain('합성마');
  await expect(area(other)).toHaveValue('합성마\t2022-05-02\t16');
  expect(await roster(page, 'w1')).not.toContain('합성마');
  await area(page).fill('');
  await other.evaluate(() => localStorage.setItem('work-patterns.leave.members.v1:w1', JSON.stringify([{ name: '합성라', hireDate: '2021-01-04' }])));
  await expect(page.getByText('다른 탭에서 이 사업장의 명부나 기억하기를 바꿨습니다')).toBeVisible();
  expect(await roster(page, 'w1')).toContain('합성라');
});

test('제목만 있는 파일을 열거나 지워도 기존 명부가 남는다', async ({ page }) => {
  await remembered(page);
  await open(page, [{ name: '명부', rows: [['이름', '입사일', '연차일수']] }]);
  await expect(page.locator('.lv-input__filenote')).toContainText('합성비밀명단');
  await page.waitForTimeout(300);
  expect(await roster(page, 'w1')).toContain('기존직원');
  await open(page, [{ name: '명부', rows: [['이름', '입사일'], ['합성가', '2019-03-02']] }]);
  await expect(area(page)).toHaveValue('합성가\t2019-03-02');
  await page.getByRole('button', { name: '지우기', exact: true }).click();
  await expect(area(page)).toHaveValue('');
  await expect(page.locator('.lv-map')).toHaveCount(0);
  await expect(page.locator('.lv-input__filenote')).toHaveCount(0);
  expect(await roster(page, 'w1')).toContain('기존직원');
});

test('열 이름을 보고 입사일을 고르고, 숨긴 시트는 읽지 않는다', async ({ page }) => {
  await page.goto('/tools/leave');
  await open(page, [
    { name: '작년', hidden: true, rows: [['이름', '입사일'], ['옛직원', '2001-01-01']] },
    { name: '올해', rows: [['성명', '생년월일', '연차', '입사일'], ['합성가', '1985-04-01', 15, '2024-03-02']] },
  ]);
  await expect(area(page)).toHaveValue('합성가\t2024-03-02\t15');
  await expect(page.getByLabel('시트')).toHaveCount(0);
  expect(await page.locator('.lv-map').textContent()).not.toContain('작년');
});

test('읽는 사이에 사업장을 바꾸면 늦게 온 파일을 버린다', async ({ page }) => {
  await remembered(page);
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () { await new Promise((ok) => window.addEventListener('go', ok, { once: true })); return read.call(this); };
  });
  await open(page, [{ name: '명부', rows: [['이름', '입사일'], ['합성가', '2019-03-02']] }]);
  await expect(page.getByText('읽는 중…')).toBeVisible();
  await page.evaluate(() => {
    for (const store of [localStorage, sessionStorage]) store.setItem('work-patterns.leave.workspace.active.v1', JSON.stringify('w2'));
    for (const key of ['work-patterns:leave-workspaces-changed', 'safeclaw:leave-workspaces-changed']) window.dispatchEvent(new Event(key));
  });
  await expect(area(page)).toHaveValue('');
  await page.evaluate(() => window.dispatchEvent(new Event('go')));
  await page.waitForTimeout(1500);
  await expect(area(page)).toHaveValue('');
  expect(await roster(page, 'w2')).not.toContain('합성가');
});
