// 채점기 자체 시험 — node --test tools/golden-eval/test/ (의존성 없음)
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkOne, connectStdio, evaluate, getPath, insideRepo, loadCases, moneyAppears, judge } from '../lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const example = resolve(here, '../example/format-example.json');
const stub = resolve(here, 'stub-server.mjs');

test('경로로 값 꺼내기', () => {
  const o = { result: { blocks: [{ insurance: 2200000 }, { insurance: null }] } };
  assert.equal(getPath(o, 'result.blocks[0].insurance'), 2200000);
  assert.equal(getPath(o, 'result.blocks[1].insurance'), null);
  assert.equal(getPath(o, 'result.nope.x'), undefined);
});

test('금액 찾기 — 쉼표·음수·자릿수 경계', () => {
  assert.ok(moneyAppears('회사 차액 732,258원', 732258));
  assert.ok(moneyAppears('total 732258', 732258));
  assert.ok(!moneyAppears('1,732,258원', 732258));
  assert.ok(!moneyAppears('732,2580원', 732258));
  assert.ok(moneyAppears('환급 −5,320원', -5320));
  assert.ok(!moneyAppears('5,320원', -5320));
  assert.ok(!moneyAppears('-5,320원', 5320));
});

test('equals 는 숫자 허용오차, 나머지는 그대로 비교', () => {
  const res = { data: { a: 100, b: [1, 2] }, text: '' };
  assert.equal(checkOne({ path: 'a', equals: 101, tolerance: 1 }, res).ok, true);
  assert.equal(checkOne({ path: 'a', equals: 102, tolerance: 1 }, res).ok, false);
  assert.equal(checkOne({ path: 'b', equals: [1, 2] }, res).ok, true);
  assert.equal(checkOne({ path: 'b', contains: 2 }, res).ok, true);
});

test('사례 형식 검사 — 빠진 칸·중복 id 를 모두 알린다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'golden-'));
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ cases: [
    { id: 'A', tool: 't', input: {}, expect: [] },
    { id: 'A', tool: 't', input: {}, expect: [{ path: 'x' }] },
  ] }));
  assert.throws(() => loadCases(dir), /expect 가 비었습니다[\s\S]*종류를 모릅니다[\s\S]*id 중복: A/);
});

test('지문은 내용이 바뀌면 달라진다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'golden-'));
  const c = { id: 'A', tool: 't', input: {}, expect: [{ path: 'x', equals: 1 }] };
  writeFileSync(join(dir, 'a.json'), JSON.stringify([c]));
  const h1 = loadCases(dir).sha256;
  writeFileSync(join(dir, 'a.json'), JSON.stringify([{ ...c, expect: [{ path: 'x', equals: 2 }] }]));
  assert.notEqual(loadCases(dir).sha256, h1);
});

test('저장소 안 경로를 알아본다', () => {
  assert.equal(insideRepo('/r/repo/x/cases', '/r/repo'), true);
  assert.equal(insideRepo('/r/repo-golden/cases', '/r/repo'), false);
});

test('가짜 서버로 끝까지 — 판정·사람 개입·도구 없음·기대값 숨김', async () => {
  const set = loadCases(example);
  const client = await connectStdio(stub, { cwd: here, timeoutMs: 10_000 });
  try {
    const card = await evaluate({ set, client });
    const s = Object.fromEntries(card.cases.map((r) => [r.id, r.status]));
    assert.deepEqual(s, { 'EX-001': 'pass', 'EX-002': 'fail', 'EX-003': 'pass', 'EX-004': 'needs-human', 'EX-005': 'tool-missing' });
    assert.equal(card.totals.pass, 2);
    assert.equal(card.totals.completionRate, 0.4);
    assert.equal(card.totals.completionRateExcludingMissing, 0.5);
    assert.equal(card.totals.humanInterventions, 1);
    assert.equal(card.approvedOnly.cases, 2);
    assert.equal(card.approvedOnly.pass, 2);
    assert.equal(card.byTool.example_add.cases, 3);
    assert.ok(card.byTool.example_add.specChars > 0);
    assert.equal(card.caseSet.sha256.length, 64);
    // 숨김: 틀린 사례에 나온 값은 있어도 기대값(3)은 성적표 어디에도 없다
    const ex2 = card.cases.find((r) => r.id === 'EX-002');
    assert.deepEqual(ex2.failed, [{ check: 'result.sum', actual: 2 }]);
    assert.ok(!JSON.stringify(card).includes('"equals"'));
    const shown = await evaluate({ set, client, reveal: true, onlyApproved: true });
    assert.equal(shown.cases.length, 2);
  } finally {
    client.close();
  }
});

// 오류와 값 일치를 별개로 확인한다. 아래는 전부 가상 응답이다.
test('오류·미확정은 일치한 값이 있어도 통과하지 않는다', () => {
  const cases = [
  [
    "number on failed result",
    {
      "expect": [
        {
          "path": "result.sum",
          "equals": 2
        }
      ]
    },
    {
      "data": {
        "result": {
          "sum": 2
        },
        "ok": false
      },
      "text": "",
      "isError": true
    },
    "error"
  ],
  [
    "internal error",
    {
      "expect": [
        {
          "invalid": true
        }
      ]
    },
    {
      "data": {},
      "rpcError": {
        "code": -32603
      },
      "isError": true,
      "text": ""
    },
    "error"
  ],
  [
    "needs",
    {
      "expect": [
        {
          "path": "result.sum",
          "equals": 2
        }
      ]
    },
    {
      "data": {
        "needs": [
          "x"
        ],
        "result": {
          "sum": 2
        }
      },
      "text": ""
    },
    "needs-human"
  ],
  [
    "valid",
    {
      "expect": [
        {
          "path": "result.sum",
          "equals": 2
        }
      ]
    },
    {
      "data": {
        "result": {
          "sum": 2
        },
        "ok": true
      },
      "text": ""
    },
    "pass"
  ],
  [
    "invalid params",
    {
      "expect": [
        {
          "invalid": true
        }
      ]
    },
    {
      "data": {},
      "rpcError": {
        "code": -32602
      },
      "isError": true,
      "text": ""
    },
    "pass"
  ],
  [
    "ambiguous business error",
    {
      "expect": [
        {
          "invalid": true
        }
      ]
    },
    {
      "data": {
        "ok": false
      },
      "text": ""
    },
    "error"
  ],
  [
    "unexpected reject",
    {
      "expect": [
        {
          "invalid": false
        }
      ]
    },
    {
      "data": {},
      "rpcError": {
        "code": -32602
      },
      "isError": true,
      "text": ""
    },
    "error"
  ]
];
  for (const [name, c, res, want] of cases) assert.equal(judge(c, res).status, want, name);
});
