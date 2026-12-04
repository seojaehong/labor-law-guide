// 덱 디자인 P2 — 보이는 기본 프리셋 둘: editorial(에디토리얼)·consulting(컨설팅 보고서).
// ① 등록·보임 ② 덱 4종 전 장이 그 프리셋 고유 머리·부품 이름으로(남의 부품 0) ③ 결론 제목은 입력에서 센 수·입력 글로만
// ④ 대책 뒤 점수는 값이 있고 대책 전 점수 이하일 때만 ⑤ 긴 입력도 글 상자·표가 장 밖·바닥줄 아래로 나가지 않는다.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeMeetingPptx, type MeetingSnapshot } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { capacityOf, textUnits } from '../../src/lib/office/pptx/text-units';
import { DESIGN_IDS, DESIGN_VISIBILITY, designErrors, designScale, designsFor, getDeckDesign, visibleDesignIds, type DesignId } from '../../src/lib/office/pptx/design';
import { education, educationBare, meetingFinal, meetingFinalEmpty, meetingPre, meetingPreEmpty, tbm } from './office-pptx-decks.fixture';
import { finalSnapshotForDesign, manyActions } from './office-pptx-design.fixture';

const NEW = ['editorial', 'consulting'] as const;
type NewId = (typeof NEW)[number];

const MARK: Record<NewId, { head: string; fam: string; b1: string; b3: string }> = {
  editorial: { head: 'head:masthead', fam: 'editorial', b1: 'part:numeral-row', b3: 'part:deadline-editorial' },
  consulting: { head: 'head:action', fam: 'consult', b1: 'part:findings-panel', b3: 'part:deadline-consult' },
};
const OLD_FAMS = ['hairline', 'grid', 'rowcard', 'chipcard', 'storycard'];
const OLD_PARTS = ['part:kpi-hero', 'part:kpi-list', 'part:tile-grid', 'part:chip-grid', 'part:summary-table', 'part:key-bar', 'part:before-after', 'part:risk-mark', 'part:hairline-table', 'part:row-cards', 'part:checklist-cards', 'part:report-grid', 'part:deadline-timeline'];
const OLD_HEADS = ['head:left-band', 'head:pill-meta', 'head:ribbon', 'head:double-rule', 'head:capsule'];

type R = { ok: boolean; bytes?: Uint8Array; slides: { no: number; code: string; title?: string }[]; warnings: string[]; errors?: string[] };

async function slideXmls(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const num = (n: string) => Number(n.match(/(\d+)\.xml$/)![1]);
  const files = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
  return Promise.all(files.map((n) => zip.file(n)!.async('string')));
}
async function slideHash(bytes: Uint8Array): Promise<string> {
  const h = createHash('sha256');
  for (const x of await slideXmls(bytes)) h.update(x);
  return h.digest('hex');
}
const names = (xml: string) => [...xml.matchAll(/<p:cNvPr id="\d+" name="([^"]+)"/g)].map((m) => m[1]);
/** 이름 붙은 도형의 글 */
function textOf(xml: string, name: string): string | undefined {
  for (const m of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) {
    if (m[1].includes(`name="${name}"`)) return [...m[1].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((x) => x[1]).join('');
  }
  return undefined;
}

const DECKS: Record<string, (id: string, layout?: '16:9' | 'A4', long?: boolean) => Promise<R>> = {
  pre: (id, layout, long) => makeMeetingPptx(meetingPre(long), { kind: 'pre', design: id as DesignId, layout }) as unknown as Promise<R>,
  preEmpty: (id, layout) => makeMeetingPptx(meetingPreEmpty(), { kind: 'pre', design: id as DesignId, layout }) as unknown as Promise<R>,
  final: (id, layout, long) => makeMeetingPptx(meetingFinal(long), { kind: 'final', design: id as DesignId, layout }) as unknown as Promise<R>,
  finalEmpty: (id, layout) => makeMeetingPptx(meetingFinalEmpty(), { kind: 'final', design: id as DesignId, layout }) as unknown as Promise<R>,
  broadcast: (id, layout, long) => makeBroadcastPptx(meetingFinal(long), { design: id as DesignId, layout }) as unknown as Promise<R>,
  broadcastDesign: (id, layout) => makeBroadcastPptx(finalSnapshotForDesign(), { design: id as DesignId, layout }) as unknown as Promise<R>,
  tbm: (id, layout, long) => makeTbmPptx(tbm(long), { design: id as DesignId, layout }) as unknown as Promise<R>,
  education: (id, layout, long) => makeEducationPptx(education(long), { design: id as DesignId, layout }) as unknown as Promise<R>,
  educationBare: (id, layout) => makeEducationPptx(educationBare(), { design: id as DesignId, layout }) as unknown as Promise<R>,
};

describe('P2 프리셋 등록 — 보이는 기본 둘', () => {
  it('editorial·consulting 이 DESIGN_IDS 끝에 붙고 둘만 보인다(숨김 5종은 이름으로 부르면 그대로)', () => {
    expect([...DESIGN_IDS]).toEqual(['quiet', 'field', 'app', 'report', 'story', 'editorial', 'consulting']);
    expect(visibleDesignIds()).toEqual(['editorial', 'consulting']);
    for (const id of ['quiet', 'field', 'app', 'report', 'story'] as const) expect(DESIGN_VISIBILITY[id]).toBe('legacy');
    for (const id of NEW) {
      expect(DESIGN_VISIBILITY[id]).toBe('default');
      expect(designErrors(getDeckDesign(id))).toEqual([]);
    }
  });

  it('글꼴 기본은 맑은 고딕', async () => {
    for (const id of NEW) {
      const r = await DECKS.broadcastDesign(id);
      expect((await slideXmls(r.bytes!)).join('')).toContain('typeface="맑은 고딕"');
    }
  });

  it('designsFor 기본 목록 = 보이는 프리셋(숨김 이름을 주면 그 이름 그대로)', () => {
    const s = meetingFinal();
    expect(designsFor(s).map((x) => x.id)).toEqual(['editorial', 'consulting']);
    for (const [kind, snap] of [['meeting-pre', meetingPre()], ['meeting-final', meetingFinal()], ['tbm', tbm()], ['education', education()]] as const)
      expect(designsFor(snap as never, kind).map((x) => x.id), kind).toEqual(['editorial', 'consulting']);
    expect(designsFor(s, ['quiet', 'story']).map((x) => x.id)).toEqual(['quiet', 'story']);
    expect(designsFor(s, 'tbm' as never, ['field']).map((x) => x.id)).toEqual(['field']);
  });
});

describe('P2 — 덱 4종 전 장이 고유 머리·부품으로(남의 부품 0)', () => {
  for (const id of NEW)
    for (const deck of Object.keys(DECKS))
      it(`${id} · ${deck}`, async () => {
        const r = await DECKS[deck](id);
        expect(r.ok, (r.errors ?? []).join()).toBe(true);
        const xs = await slideXmls(r.bytes!);
        const m = MARK[id];
        const nm = xs.flatMap(names);
        xs.forEach((x, i) => {
          const n = names(x);
          expect(n, `${deck} ${i + 1}장 머리`).toContain(m.head);
          expect(n, `${deck} ${i + 1}장 바닥줄`).toContain('foot:left');
        });
        for (const f of OLD_FAMS) for (const k of ['list', 'sign', 'empty', 'callout']) expect(nm, `${deck} 에 part:${k}-${f}`).not.toContain(`part:${k}-${f}`);
        for (const p of [...OLD_PARTS, ...OLD_HEADS]) expect(nm, `${deck} 에 ${p}`).not.toContain(p);
        // 프리셋 고유 목록·서명·빈 목록·상자 이름이 어느 장엔가 있다
        expect(nm.some((n) => [`part:list-${m.fam}`, `part:empty-${m.fam}`, `part:sign-${m.fam}`].includes(n)), `${deck} 목록 부품`).toBe(true);
        r.slides.forEach((sl, i) => {
          const n = names(xs[i]);
          if (sl.code === 'B1') expect(n, `${deck} B1`).toContain(m.b1);
          // 대책 장 = 기한별 열(2A) 장 + 위험요인별 조치 계획(4B: 단계 화살표 + 그 프리셋 목록 표) 장
          if (sl.code === 'B3' && !n.includes(`part:empty-${m.fam}`)) expect(n, `${deck} B3`).toContain(n.includes('part:step') ? `part:list-${m.fam}` : m.b3);
          if (sl.code === 'B7' || sl.code === 'E6') expect(n, `${deck} ${sl.code}`).toContain(`part:sign-${m.fam}`);
        });
      });

  it('교안 요약(E2)도 프리셋 고유 요약 부품', async () => {
    for (const id of NEW) {
      const r = await DECKS.education(id);
      const xs = await slideXmls(r.bytes!);
      const e2 = r.slides.find((x) => x.code === 'E2')!;
      expect(names(xs[e2.no - 1])).toContain(MARK[id].b1);
    }
  });
});

describe('P2 — 결론 제목은 입력에서 센 수·입력 글로만', () => {
  it('전파본 B1 — 대책 수로 결론, 원래 제목은 머리 위 작은 줄(kicker)에', async () => {
    for (const id of NEW) {
      const r = await DECKS.broadcastDesign(id);
      const xs = await slideXmls(r.bytes!);
      const b1 = xs[r.slides.find((x) => x.code === 'B1')!.no - 1];
      expect(textOf(b1, 'title'), id).toBe('대책 3건을 정했습니다');
      expect(textOf(b1, 'head:kicker'), id).toBe('이번 회의에서 정한 것');
      const b4 = xs[r.slides.find((x) => x.code === 'B4')!.no - 1];
      expect(textOf(b4, 'title'), id).toBe('의견 2건 중 1건에 결정이 났습니다');
    }
  });

  it('셀 것이 0 이면 결론 없이 원래 제목(평제목)', async () => {
    for (const id of NEW) {
      const r = await makeBroadcastPptx({ ...manyActions(0), deferred: [], opinions: [] }, { design: id });
      const xs = await slideXmls(r.bytes!);
      const b1 = xs[r.slides.find((x) => x.code === 'B1')!.no - 1];
      expect(textOf(b1, 'title'), id).toBe('이번 회의에서 정한 것');
      expect(names(b1), id).not.toContain('head:kicker');
    }
  });

  it('모든 덱 결론 제목 — 숫자는 입력에서 센 수·입력 글의 수뿐, 백분율·평가어 없음', async () => {
    const snaps: [string, unknown][] = [['pre', meetingPre()], ['final', meetingFinal()], ['broadcast', meetingFinal()], ['tbm', tbm()], ['education', education()]];
    for (const id of NEW)
      for (const [deck, snap] of snaps) {
        const allowed = countsOf(snap);
        const r = await DECKS[deck](id);
        const xs = await slideXmls(r.bytes!);
        let seen = 0;
        for (const x of xs) {
          if (!names(x).includes('head:kicker')) continue;
          const t = textOf(x, 'title')!;
          seen++;
          expect(t, `${id} ${deck}`).not.toMatch(/%|퍼센트|공학적|획기적|크게|대폭|안전해|막습니다|낮춥니다/);
          for (const n of t.match(/\d+/g) ?? []) expect(allowed.has(Number(n)) || JSON.stringify(snap).includes(n), `${id} ${deck} 「${t}」 의 ${n}`).toBe(true);
        }
        expect(seen, `${id} ${deck} 결론 제목 장 수`).toBeGreaterThan(0);
      }
  });
});

/** 입력을 세어 나올 수 있는 수 — 배열 길이, 원소의 글 칸 값별 개수, 칸이 있는 원소 수 */
function countsOf(v: unknown, out = new Set<number>([0])): Set<number> {
  if (Array.isArray(v)) {
    out.add(v.length);
    const objs = v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[];
    const keys = new Set(objs.flatMap((o) => Object.keys(o)));
    for (const k of keys) {
      out.add(objs.filter((o) => o[k] !== undefined && o[k] !== '' && o[k] !== null).length);
      const by = new Map<string, number>();
      for (const o of objs) if (typeof o[k] === 'string' || typeof o[k] === 'boolean') by.set(String(o[k]), (by.get(String(o[k])) ?? 0) + 1);
      for (const n of by.values()) out.add(n);
      // 값이 아닌 것(미완료 = 전체 − 완료 등)
      for (const n of by.values()) out.add(objs.length - n);
    }
    for (const x of v) countsOf(x, out);
  } else if (v && typeof v === 'object') for (const x of Object.values(v)) countsOf(x, out);
  return out;
}

describe('P2 — 대책 뒤 점수(residual) 표시 규칙', () => {
  const withRes = (): MeetingSnapshot => {
    const s = finalSnapshotForDesign();
    s.hazards = [
      { id: 'R-01', situation: '그대로인 위험', cause: '', consequence: '', kind: 'unchanged', frequency: 1, severity: 2, residualFrequency: 1, residualSeverity: 1 },
      { id: 'N-01', situation: '야간 통로 어두움', cause: '조명 부족', consequence: '넘어짐', kind: 'new', grade: '중간 (4)', frequency: 2, severity: 2, residualFrequency: 1, residualSeverity: 2 },
      { id: 'R-02', situation: '사다리 작업', cause: '', consequence: '떨어짐', kind: 'changed', grade: '높음 (6)', frequency: 3, severity: 2, residualFrequency: 3, residualSeverity: 3 },
    ];
    return s;
  };

  it('C·D 전파본 B2 — 대책 뒤가 대책 전 이하면 「대책 전 r → 대책 뒤 rr」, 더 크면 빼고 경고', async () => {
    for (const id of NEW) {
      const r = await makeBroadcastPptx(withRes(), { design: id });
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const xs = await slideXmls(r.bytes!);
      const b2 = r.slides.filter((x) => x.code === 'B2').map((x) => xs[x.no - 1]).join('');
      expect(b2, `${id} N-01`).toContain('대책 전 4 → 대책 뒤 2');
      expect(b2, `${id} R-02`).not.toContain('대책 전 6');
      expect(r.warnings.join(' '), id).toMatch(/R-02.*대책 뒤/);
      // 일부가 표시 조건을 못 넘으면 합계는 내지 않는다
      expect(xs.join(''), id).not.toContain('위험도 합계');
    }
  });

  it('C·D — 센 위험요인 전부가 조건을 넘으면 B1 에 위험도 합계 r → rr', async () => {
    for (const id of NEW) {
      const s = withRes();
      s.hazards[2].residualFrequency = 1;
      s.hazards[2].residualSeverity = 2;
      const r = await makeBroadcastPptx(s, { design: id });
      const xs = await slideXmls(r.bytes!);
      const b1 = xs[r.slides.find((x) => x.code === 'B1')!.no - 1];
      // 대책 전 2+4+6 = 12 · 대책 뒤 1+2+2 = 5
      expect(b1, id).toContain('위험도 합계');
      expect(b1, id).toMatch(/12[^<]*<\/a:t>[\s\S]*?5|12 → 5/);
    }
  });

  it('값이 없으면 표시를 뺀다(residual 없는 입력과 같은 장)', async () => {
    for (const id of NEW) {
      const r = await makeBroadcastPptx(finalSnapshotForDesign(), { design: id });
      const all = (await slideXmls(r.bytes!)).join('');
      expect(all, id).not.toContain('대책 뒤');
      expect(all, id).not.toContain('위험도 합계');
    }
  });

  it('C·D 회의 전 P6 — 위험성 칸에 대책 뒤 점수(조건을 넘을 때만)', async () => {
    for (const id of NEW) {
      const s = meetingPre();
      const n01 = s.hazards.find((h) => h.id === 'N-01')!;
      n01.residualFrequency = 1;
      n01.residualSeverity = 2;
      const r = await makeMeetingPptx(s, { kind: 'pre', design: id });
      const xs = await slideXmls(r.bytes!);
      const p6 = r.slides.filter((x) => x.code === 'P6').map((x) => xs[x.no - 1]).join('');
      expect(p6, id).toContain('대책 뒤 2');
    }
  });

  it('숨김 프리셋·미지정은 residual 을 그리지 않는다(넣어도 같은 장)', async () => {
    const s = withRes();
    const plain = finalSnapshotForDesign();
    plain.hazards = withRes().hazards.map((h) => {
      const c = { ...h };
      delete c.residualFrequency;
      delete c.residualSeverity;
      return c;
    });
    for (const id of [undefined, 'quiet', 'story'] as const) {
      const a = await makeBroadcastPptx(s, { design: id });
      const b = await makeBroadcastPptx(plain, { design: id });
      expect(await slideHash(a.bytes!), String(id)).toBe(await slideHash(b.bytes!));
    }
  });
});

// ── 넘침 — 글 상자 높이 추정(낱말 단위 줄바꿈 · 줄높이 1.2)은 office-pptx-design-overflow 와 같은 식 ──
const PT = 12700;
const EMU = 914400;
const num = (s: string, re: RegExp) => Number(s.match(re)?.[1] ?? NaN);
function keepAllLines(t: string, per: number): number {
  let lines = 1;
  let cur = 0;
  for (const w of t.split(' ')) {
    const u = textUnits(w);
    const need = cur ? cur + 0.55 + u : u;
    if (need <= per) cur = need;
    else if (u <= per) [lines, cur] = [lines + 1, u];
    else {
      const chunks = Math.ceil(u / per);
      lines += (cur ? 1 : 0) + chunks - 1;
      cur = u - (chunks - 1) * per;
    }
  }
  return lines;
}
function textHeight(body: string, wIn: number): { text: string; h: number } {
  let h = 0;
  const texts: string[] = [];
  for (const p of body.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? []) {
    const t = [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('');
    const sizes = [...p.matchAll(/ sz="(\d+)"/g)].map((m) => Number(m[1]) / 100);
    const pt = Math.max(...sizes, 0);
    if (!t || !pt) continue;
    const spc = num(p, /<a:spcPct val="(\d+)"/) / 100000 || 1;
    h += keepAllLines(t, capacityOf(wIn, pt, 1)) * 1.2 * pt * spc;
    texts.push(t);
  }
  return { text: texts.join('\n'), h };
}
interface Box { x: number; y: number; w: number; h: number }
function boxes(xml: string): { name: string; b: Box; text: string; ext: number; top: number }[] {
  const out: { name: string; b: Box; text: string; ext: number; top: number }[] = [];
  for (const m of xml.matchAll(/<p:(sp|pic|graphicFrame)>([\s\S]*?)<\/p:\1>/g)) {
    const sp = m[2];
    const name = sp.match(/name="([^"]*)"/)?.[1] ?? '';
    const b: Box = { x: num(sp, /<a:off x="(-?\d+)"/) / PT, y: num(sp, /<a:off x="-?\d+" y="(-?\d+)"/) / PT, w: num(sp, /<a:ext cx="(\d+)"/) / PT, h: num(sp, /<a:ext cx="\d+" cy="(\d+)"/) / PT };
    const body = m[1] === 'sp' ? sp.match(/<p:txBody>([\s\S]*?)<\/p:txBody>/)?.[1] : undefined;
    const th = body ? textHeight(body, b.w / 72) : { text: '', h: 0 };
    const anchor = body?.match(/anchor="(\w+)"/)?.[1] ?? 't';
    const top = anchor === 'ctr' ? b.y + (b.h - th.h) / 2 : anchor === 'b' ? b.y + b.h - th.h : b.y;
    out.push({ name, b, text: th.text, ext: th.h, top });
  }
  return out;
}
function tableBottoms(xml: string): number[] {
  const out: number[] = [];
  for (const g of xml.match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g) ?? []) {
    const y = num(g, /<a:off x="-?\d+" y="(-?\d+)"/) / PT;
    const cols = [...g.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]) / PT);
    let bottom = y;
    for (const tr of g.match(/<a:tr h="\d+">[\s\S]*?<\/a:tr>/g) ?? []) {
      let need = 0;
      let ci = 0;
      for (const tc of tr.match(/<a:tc[ >][\s\S]*?<\/a:tc>/g) ?? []) {
        const span = num(tc, /gridSpan="(\d+)"/) || 1;
        const w = cols.slice(ci, ci + span).reduce((a, b) => a + b, 0);
        ci += span;
        const pr = tc.match(/<a:tcPr[^>]*>/)?.[0] ?? '';
        const [l, r, t, b] = ['marL', 'marR', 'marT', 'marB'].map((k) => num(pr, new RegExp(`${k}="(\\d+)"`)) / PT || 0);
        const body = tc.match(/<a:txBody>([\s\S]*?)<\/a:txBody>/)?.[1] ?? '';
        need = Math.max(need, textHeight(body, (w - l - r) / 72).h + t + b);
      }
      bottom += Math.max(num(tr, /<a:tr h="(\d+)"/) / PT, need);
    }
    out.push(bottom);
  }
  return out;
}

describe('P2 — 대책 한 건이 길어도 넘침 경고가 없으면 실제로 장 안(B3 기한별 열·조치 계획 표)', () => {
  const LONG80 = '작업 전 사다리 상단 고정 장치를 설치하고 두 사람이 한 조로 작업하며 관리감독자가 고정 상태를 매번 확인한 뒤 작업을 시작하도록 한다 기록도 남긴다'.slice(0, 80);
  for (const id of NEW)
    for (const layout of ['16:9', 'A4'] as const)
      for (const rep of [4, 6, 8])
        it(`${id} ${layout} 대책 ${rep * 80}자`, async () => {
          const s = finalSnapshotForDesign();
          const huge = LONG80.repeat(rep);
          s.actions = [{ ...s.actions![0], id: 'AC-1', measure: huge }];
          const r = (await makeBroadcastPptx(s, { design: id, layout })) as unknown as R;
          expect(r.ok).toBe(true);
          const over = r.warnings.some((w) => w.startsWith('B3') && w.includes('본문 높이를 넘는다'));
          // consulting 16:9 은 8번 반복(640자)도 줄인 판 한 장에 든다고 판정한다 — 그 판정이 실제 기하와 맞는지 본다
          if (id === 'consulting' && layout === '16:9') expect(over, '판정').toBe(false);
          if (over) return;
          const d = getDeckDesign(id);
          const S = layout === '16:9' ? designScale(13.33, 7.5) : designScale(11.69, 8.27);
          const footTop = (S.H - S.y(1080 - d.foot.y)) * 72;
          const xs = await slideXmls(r.bytes!);
          const b3 = r.slides.filter((x) => x.code === 'B3');
          // 보이는 기본 프리셋은 앞뒤 공백을 걷어 싣는다(LONG80 끝이 공백)
          expect(b3.map((x) => xs[x.no - 1]).join(''), '원문 그대로').toContain(huge.trim());
          for (const x of b3) {
            const xml = xs[x.no - 1];
            for (const tb of tableBottoms(xml)) expect(tb, `${x.no}장 표`).toBeLessThanOrEqual(footTop + 2);
            for (const b of boxes(xml)) if (b.text && b.b.y < footTop - 1) expect(b.top + b.ext, `${x.no}장 「${b.text.slice(0, 12)}」`).toBeLessThanOrEqual(footTop + 2);
          }
        });
});

describe('P2 — 확정본 참석(F2)이 많으면 장을 나눈다(숨김 프리셋은 그대로 한 장)', () => {
  const crowd = (n: number) => {
    const s = meetingFinal();
    s.attendees = { planned: s.attendees!.planned, actual: Array.from({ length: n }, (_, i) => ({ role: i === 0 ? '근로자대표' : `참석 역할 ${i + 1}`, name: `참석자 ${i + 1}(역할)` })) };
    return s;
  };
  for (const id of NEW)
    for (const layout of ['16:9', 'A4'] as const)
      it(`${id} ${layout} — 실제 참석 14명: 넘침 경고 없음 · 표는 바닥줄 위 · 참여 상자는 끝 장 하나`, async () => {
        const r = (await makeMeetingPptx(crowd(14), { kind: 'final', design: id, layout })) as unknown as R;
        expect(r.ok).toBe(true);
        expect(r.warnings.filter((w) => w.startsWith('F2')), id).toEqual([]);
        const f2 = r.slides.filter((x) => x.code === 'F2');
        expect(f2.length, id).toBeGreaterThan(1);
        expect(f2.map((x) => x.title)).toEqual(f2.map((_, i) => `F2 참석 (${i + 1}/${f2.length})`));
        const d = getDeckDesign(id);
        const S = layout === '16:9' ? designScale(13.33, 7.5) : designScale(11.69, 8.27);
        const footTop = (S.H - S.y(1080 - d.foot.y)) * 72;
        const xs = await slideXmls(r.bytes!);
        const text = f2.map((x) => xs[x.no - 1]).join('');
        for (let i = 1; i <= 14; i++) expect(text, `참석자 ${i}`).toContain(`참석자 ${i}(역할)`);
        expect(text.split('근로자대표 참여').length - 1, '참여 상자 한 번').toBe(1);
        for (const x of f2) {
          for (const tb of tableBottoms(xs[x.no - 1])) expect(tb, `${x.no}장 표`).toBeLessThanOrEqual(footTop + 2);
          for (const b of boxes(xs[x.no - 1])) if (b.text && b.b.y < footTop - 1) expect(b.top + b.ext, `${x.no}장 「${b.text.slice(0, 12)}」`).toBeLessThanOrEqual(footTop + 2);
        }
      });
  it('숨김 프리셋은 그대로 한 장(참석 장 나누기 없음)', async () => {
    const r = (await makeMeetingPptx(crowd(14), { kind: 'final', design: 'quiet' })) as unknown as R;
    expect(r.slides.filter((x) => x.code === 'F2').map((x) => x.title)).toEqual(['F2 참석']);
  });
});

/** 표 행마다 선언한 높이(a:tr h)가 칸 글에 필요한 높이보다 모자라는 만큼(pt) 중 가장 큰 값 — 0 이하면 모든 칸이 선언 높이 안 */
function rowShortfall(xml: string): number {
  let worst = -Infinity;
  for (const g of xml.match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g) ?? []) {
    const cols = [...g.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]) / PT);
    for (const tr of g.match(/<a:tr h="\d+">[\s\S]*?<\/a:tr>/g) ?? []) {
      let ci = 0;
      for (const tc of tr.match(/<a:tc[ >][\s\S]*?<\/a:tc>/g) ?? []) {
        const span = num(tc, /gridSpan="(\d+)"/) || 1;
        const w = cols.slice(ci, ci + span).reduce((a, b) => a + b, 0);
        ci += span;
        const pr = tc.match(/<a:tcPr[^>]*>/)?.[0] ?? '';
        const [l, r, t, b] = ['marL', 'marR', 'marT', 'marB'].map((k) => num(pr, new RegExp(`${k}="(\\d+)"`)) / PT || 0);
        const body = tc.match(/<a:txBody>([\s\S]*?)<\/a:txBody>/)?.[1] ?? '';
        worst = Math.max(worst, textHeight(body, (w - l - r) / 72).h + t + b - num(tr, /<a:tr h="(\d+)"/) / PT);
      }
    }
  }
  return worst;
}

describe('전파 B3 — 기한 글도 높이·장 나눔에 넣는다(기한별 열·조치 계획 표)', () => {
  const dues = {
    '긴 글 기한': '2026-12-05 1차 점검 후 2026-12-19 2차 점검 및 2027-01-09 최종 확인',
    '여섯 줄 기한': Array.from({ length: 6 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')} 점검`).join('\n'),
    '서른두 줄 기한': Array.from({ length: 32 }, (_, i) => `합성 일정 ${i + 1}`).join('\n'),
  };
  for (const id of NEW)
    for (const layout of ['16:9', 'A4'] as const)
      for (const [label, due] of Object.entries(dues))
        it(`${id} ${layout} ${label}`, async () => {
          const s = finalSnapshotForDesign();
          s.actions = s.actions!.map((a, i) => (i === 1 ? { ...a, due } : a));
          const r = (await makeBroadcastPptx(s, { design: id, layout })) as unknown as R;
          expect(r.ok).toBe(true);
          const xs = await slideXmls(r.bytes!);
          const b3 = r.slides.filter((x) => x.code === 'B3');
          const over = r.warnings.some((w) => w.startsWith('B3') && w.includes('본문 높이를 넘는다'));
          for (const x of b3) {
            // 행 높이가 기한 글 줄 수만큼 잡혀 있다(글이 선언 높이 밖으로 늘어나지 않는다)
            expect(rowShortfall(xs[x.no - 1]), `${x.no}장 행 높이`).toBeLessThanOrEqual(2);
            // 한 장에 들지 않는 분량이면 경고가 있어야 하고, 경고가 없으면 장 안이다
            if (!over) insideFoot(id, layout, xs[x.no - 1], `${x.no}장`);
          }
        });
});

/** 장 안 — 표 아래 끝·글 상자 아래 끝이 바닥줄 위 */
function insideFoot(id: NewId, layout: '16:9' | 'A4', xml: string, label: string) {
  const d = getDeckDesign(id);
  const S = layout === '16:9' ? designScale(13.33, 7.5) : designScale(11.69, 8.27);
  const footTop = (S.H - S.y(1080 - d.foot.y)) * 72;
  for (const tb of tableBottoms(xml)) expect(tb, `${label} 표`).toBeLessThanOrEqual(footTop + 2);
  for (const b of boxes(xml)) if (b.text && b.b.y < footTop - 1) expect(b.top + b.ext, `${label} 「${b.text.slice(0, 12)}」`).toBeLessThanOrEqual(footTop + 2);
}
const tally = (hay: string, needle: string) => hay.split(needle).length - 1;

describe('회의 전 P2 — 참석 예정이 많으면 의제와 나란히 장을 나누고 안전 사례는 끝 참석 장 뒤', () => {
  const crowd = (n: number) => {
    const s = meetingPre();
    s.attendees = { planned: Array.from({ length: n }, (_, i) => ({ role: i === 0 ? '근로자대표' : `예정 역할 ${i + 1}`, name: `예정${String(i + 1).padStart(2, '0')}호` })) };
    return s;
  };
  for (const id of NEW)
    for (const layout of ['16:9', 'A4'] as const)
      for (const n of [8, 12, 20])
        it(`${id} ${layout} 참석 예정 ${n}명`, async () => {
          const s = crowd(n);
          const r = (await makeMeetingPptx(s, { kind: 'pre', design: id, layout })) as unknown as R;
          expect(r.ok).toBe(true);
          expect(r.warnings.filter((w) => w.startsWith('P2')), id).toEqual([]);
          const xs = await slideXmls(r.bytes!);
          const p2 = r.slides.filter((x) => x.code === 'P2');
          const text = p2.map((x) => xs[x.no - 1]).join('');
          for (let i = 1; i <= n; i++) expect(tally(text, `>예정${String(i).padStart(2, '0')}호<`), `예정자 ${i}`).toBe(1);
          for (const a of s.agenda!) expect(tally(text, `>${a}<`), a).toBe(1);
          expect(tally(text, s.safetyCase!), '안전 사례 한 번').toBe(1);
          // 안전 사례는 마지막 참석 예정자가 실린 장이나 그 뒤
          const at = (t: string) => p2.findIndex((x) => xs[x.no - 1].includes(t));
          expect(at(s.safetyCase!)).toBeGreaterThanOrEqual(at(`>예정${String(n).padStart(2, '0')}호<`));
          for (const x of p2) insideFoot(id, layout, xs[x.no - 1], `${x.no}장`);
        });
  for (const id of NEW)
    it(`${id} 16:9 의제 20개 · 참석 예정 4명 — 안전 사례는 끝 장 오른쪽 칸(의제와 겹치지 않음)`, async () => {
      const s = crowd(4);
      s.agenda = Array.from({ length: 20 }, (_, i) => `합성 의제 ${i + 1}번`);
      const r = (await makeMeetingPptx(s, { kind: 'pre', design: id, layout: '16:9' })) as unknown as R;
      expect(r.warnings.filter((w) => w.startsWith('P2')), id).toEqual([]);
      const xs = await slideXmls(r.bytes!);
      const p2 = r.slides.filter((x) => x.code === 'P2');
      expect(p2.length).toBeGreaterThan(1);
      const text = p2.map((x) => xs[x.no - 1]).join('');
      for (const a of s.agenda) expect(tally(text, `>${a}<`), a).toBe(1);
      expect(tally(text, s.safetyCase!)).toBe(1);
      expect(xs[p2[p2.length - 1].no - 1].includes(s.safetyCase!), '끝 장').toBe(true);
      for (const x of p2) insideFoot(id, '16:9', xs[x.no - 1], `${x.no}장`);
    });
  it('숨김 프리셋은 그대로(참석표는 첫 장 하나 · 넘침 경고 · 안전 사례는 다음 장)', async () => {
    const r = (await makeMeetingPptx(crowd(20), { kind: 'pre', design: 'quiet', layout: '16:9' })) as unknown as R;
    expect(r.slides.filter((x) => x.code === 'P2').map((x) => x.title)).toEqual(['P2 회의 개요', 'P2 회의 개요 — 안전 사례']);
    expect(r.warnings.some((w) => w.startsWith('P2(quiet)') && w.includes('넘는다'))).toBe(true);
  });
});

describe('확정 F2 — 한 행이 장보다 길어도 이어 싣고, 참여 상자는 끝 장에서 다시 잰다 · 빈 목록 글은 첫 장만', () => {
  const longRole = () => {
    const s = meetingFinal();
    const role = Array.from({ length: 200 }, (_, i) => `R${String(i).padStart(3, '0')}x`).join(' ');
    s.attendees = { planned: s.attendees!.planned, actual: [{ role: '근로자대표', name: '대표자(역할)' }, { role, name: '긴역할자(역할)' }] };
    return s;
  };
  for (const id of NEW)
    for (const layout of ['16:9', 'A4'] as const) {
      it(`${id} ${layout} 역할 글 200낱말`, async () => {
        const r = (await makeMeetingPptx(longRole(), { kind: 'final', design: id, layout })) as unknown as R;
        expect(r.ok).toBe(true);
        const xs = await slideXmls(r.bytes!);
        const f2 = r.slides.filter((x) => x.code === 'F2');
        const text = f2.map((x) => xs[x.no - 1]).join('');
        for (let i = 0; i < 200; i++) expect(tally(text, `R${String(i).padStart(3, '0')}x`), `낱말 ${i}`).toBe(1);
        expect(tally(text, '근로자대표 참여'), '참여 상자 한 번').toBe(1);
        for (const x of f2) insideFoot(id, layout, xs[x.no - 1], `${x.no}장`);
      });

      it(`${id} ${layout} 참석 예정 0 · 실제 30 — 「참석 예정 미입력」은 첫 장에만`, async () => {
        const s = meetingFinal();
        s.attendees = { planned: [], actual: Array.from({ length: 30 }, (_, i) => ({ role: i === 0 ? '근로자대표' : `역할 ${i + 1}`, name: `실제${String(i + 1).padStart(2, '0')}호` })) };
        const r = (await makeMeetingPptx(s, { kind: 'final', design: id, layout })) as unknown as R;
        const xs = await slideXmls(r.bytes!);
        const f2 = r.slides.filter((x) => x.code === 'F2');
        expect(f2.length).toBeGreaterThan(1);
        expect(f2.map((x) => tally(xs[x.no - 1], '참석 예정 미입력'))).toEqual(f2.map((_, i) => (i === 0 ? 1 : 0)));
        const text = f2.map((x) => xs[x.no - 1]).join('');
        for (let i = 1; i <= 30; i++) expect(tally(text, `>실제${String(i).padStart(2, '0')}호<`), `실제 ${i}`).toBe(1);
        for (const x of f2) insideFoot(id, layout, xs[x.no - 1], `${x.no}장`);
      });
    }

  // 참여 상자 자리를 모든 장에서 빼지 않는다 — 목록이 한 장에 다 들고 상자만 안 드는 인원이 있으면, 상자는 혼자 다음 장
  for (const id of NEW)
    it(`${id} 16:9 — 목록은 한 장에 다 들고 상자만 다음 장인 인원이 있다`, async () => {
      let found = 0;
      for (let n = 4; n <= 24 && !found; n++) {
        const s = meetingFinal();
        s.attendees = { planned: [], actual: Array.from({ length: n }, (_, i) => ({ role: `역할 ${i + 1}`, name: `실제${String(i + 1).padStart(2, '0')}호` })) };
        const r = (await makeMeetingPptx(s, { kind: 'final', design: id, layout: '16:9' })) as unknown as R;
        const xs = await slideXmls(r.bytes!);
        const f2 = r.slides.filter((x) => x.code === 'F2').map((x) => xs[x.no - 1]);
        if (f2.length === 2 && tally(f2[0], `>실제${String(n).padStart(2, '0')}호<`) === 1 && tally(f2[1], '근로자대표 참여') === 1 && !/>실제\d\d호</.test(f2[1])) found = n;
      }
      expect(found, '그런 인원').toBeGreaterThan(0);
    });
});

describe('P2 — 긴 입력도 장 안·바닥줄 위(C·D × 덱 4종 × 16:9·A4)', () => {
  const TOL = 2;
  for (const id of NEW)
    for (const layout of ['16:9', 'A4'] as const)
      for (const deck of ['pre', 'final', 'broadcast', 'tbm', 'education'])
        it(`${id} ${layout} ${deck}(긴 글)`, async () => {
          const r = await DECKS[deck](id, layout, true);
          expect(r.ok, (r.errors ?? []).join()).toBe(true);
          const d = getDeckDesign(id);
          const S = layout === '16:9' ? designScale(13.33, 7.5) : designScale(11.69, 8.27);
          const slideW = (layout === '16:9' ? 12192000 : 10689336) / EMU * 72;
          const slideH = (layout === '16:9' ? 6858000 : 7562088) / EMU * 72;
          const footTop = (S.H - S.y(1080 - d.foot.y)) * 72;
          const xs = await slideXmls(r.bytes!);
          xs.forEach((xml, i) => {
            const at = `${id} ${layout} ${deck} ${i + 1}장`;
            for (const x of boxes(xml)) {
              // 모든 도형·그림·표 상자는 장 안
              expect(x.b.x, `${at} ${x.name} 왼쪽`).toBeGreaterThanOrEqual(-TOL);
              expect(x.b.y, `${at} ${x.name} 위`).toBeGreaterThanOrEqual(-TOL);
              expect(x.b.x + x.b.w, `${at} ${x.name} 오른쪽`).toBeLessThanOrEqual(slideW + TOL);
              expect(x.b.y + x.b.h, `${at} ${x.name} 아래`).toBeLessThanOrEqual(slideH + TOL);
              // 본문 글은 그려질 높이까지 바닥줄 위
              if (x.text && x.b.y < footTop - 1) expect(x.top + x.ext, `${at} 「${x.text.slice(0, 16)}」 바닥줄 넘음`).toBeLessThanOrEqual(footTop + TOL);
              if (x.text) expect(x.top + x.ext, `${at} 「${x.text.slice(0, 16)}」 장 밖`).toBeLessThanOrEqual(slideH + TOL);
            }
            for (const tb of tableBottoms(xml)) expect(tb, `${at} 표가 바닥줄을 덮음`).toBeLessThanOrEqual(footTop + TOL);
          });
        });
});
