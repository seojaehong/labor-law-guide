import { pathToFileURL } from 'node:url';
const NEW = 'D:/Users/iceam/dev/_wt/toego-next/tools/k-labor/lib/prose/norms.mjs';
const OLD = 'C:/Users/iceam/dev/k-labor-release/tools/k-labor/lib/prose/norms.mjs';
const n = await import(pathToFileURL(NEW).href);
const o = await import(pathToFileURL(OLD).href);

const cases = [
  // R1 같은 차원 다른 단위
  '| 30분 이상, 1시간 미만 |',
  '| 4시간 이상, 1일 미만 |',
  '| 30초 이상, 1분 미만 |',
  '| 6개월 이상, 3세 미만 |',
  '| 5% 이상, 10퍼센트 미만 |',
  // R2 상한 앞말
  '| 1년 이상, 연 15일 이하 |',
  '| 5인 이상, 최대 10인 이하 |',
  '| 15시간 이상, 주 40시간 미만 |',
  '| 월 10시간 이상, 월 20시간 이하 |',
  '| 주 15시간 이상, 주 40시간 미만 |',
  // R3 앞 파이프 없는 GFM 표
  '가 | 5인 이상, 10인 미만',
  '5인 이상, 10인 미만 | 비고',
  '구분 | 5인 이상, 10인 미만 | 비고',
  // R4 인용
  '| “정규직” 5인 이상, 10인 미만 |',
  '| “가, 나” 5인 이상, 기타 |',
  '| “a|b” 5인 이상, 10인 미만 |',
  '| "참고" 5인 이상, 10인 미만 |',
  // R5 미지원 단위·계열 불일치
  '| 7 이상, 18kg 이하 |',
  '| 17명 이상, 75㎡ 이하 |',
  '| 3개 이상, 5건 이하 |',
  '| 50m² 이상, 100m² 미만 |',
  '| 2 이상, 5명 이하 |',
  // 의도 확인
  '| 상시 5명 이상, 30명 미만 |',
  '| 3년 이상, 5년 미만 |',
  '| 월 10시간 이상, 20시간 이하 |',
  '| 만 18세 이상, 65세 미만 |',
  '| 공사금액 50억 원 이상, 800억 원 미만 |',
  '| 1,000㎡ 이상, 5,000㎡ 미만 |',
  // 조건절이 표 안
  '| 잔여 인원이 0인 이상, 추가 배정하지 않는다 |',
  '| 동의를 한 이상, 3 이하 |',
  '| 결원이 0인 이상, 10인 이하 |',
  '| 잔여 인원이 0인 이상, 10인 이하 |',
  '| 근로자가 5인 이상, 10인 미만 |',
  // 한 칸 범위 둘
  '| 5인 이상, 10인 미만, 10인 이상, 30인 미만 |',
  '| 근로자 5인 이상, 10인 미만 / 근로자 10인 이상, 30인 미만 |',
  '| 5인 이상, 10인 미만<br>10인 이상, 30인 미만 |',
  // 본문
  '근로자 5인 이상, 10인 미만',
  '잔여 인원이 0인 이상, 추가 배정하지 않는다.',
  '5인 이상, 10인 미만인 사업장',
  // 한 칸 앞 파이프만
  '| 5인 이상, 10인 미만',
];

function warns(mod, t) {
  const r = mod.checkNorms(t, { checks: ['comma'] });
  const list = r.comma?.items ?? r.comma?.hits ?? r.comma;
  return list;
}
const fmt = (x) => {
  if (Array.isArray(x)) return x.map((h) => `${h.line}:${h.col}`).join(',') || '없음';
  if (x && typeof x === 'object') {
    const arr = x.items ?? x.list ?? x.hits ?? x.found;
    if (Array.isArray(arr)) return arr.map((h) => `${h.line}:${h.col}`).join(',') || '없음';
    return JSON.stringify(x).slice(0, 200);
  }
  return String(x);
};
if (process.argv[2] === 'shape') {
  console.log(JSON.stringify(n.checkNorms('| 근로자 5인 이상, 10인 미만 |', { checks: ['comma'] }), null, 1));
  process.exit(0);
}
for (const c of cases) {
  const a = fmt(warns(o, c));
  const b = fmt(warns(n, c));
  console.log(`${a === b ? '  같음' : '* 다름'} | 기준 ${a} | 신판 ${b} | ${c}`);
}
