// 덱 디자인 선택지 — 고를 수 있는 프리셋(목록에 보이는 것)과 디자인 기능 축을 기계가 읽는 JSON 스키마(draft-07)로 돌려준다.
// 엔진 안에는 모델이 없다 — 부르는 쪽이 말을 선택지 값으로 바꾸고, 엔진은 deckDesignOptionErrors 로 검사한다.
// 스키마와 검사기는 같은 축 데이터(axes)에서 만든다(둘이 어긋나지 않게). 예외 하나 — design 은 스키마 enum 에 보이는 프리셋만 싣고,
// 검사기는 숨김(legacy) 이름까지 받는다(이름으로 부르면 덱 함수에서 작동하므로).
// 적용 여부는 스키마 밖 applied 목록에 둔다 — 스키마는 표준 키워드만(Ajv 8 기본 strict 로 compile 된다). applied 에 없는 축은 정의와 값 검사만 있고 아직 덱에 적용하지 않는다.
// 두 함수 모두 던지지 않는다. fs·네트워크 없음.
import { isDesignId, visibleDesignIds, type DesignId } from './index';

/** 축 하나의 스키마(이 모듈이 쓰는 JSON 스키마 부분집합, 표준 키워드만) */
export interface DesignAxisSchema {
  title: string;
  description: string;
  type: 'string' | 'integer' | 'boolean' | 'array';
  enum?: string[];
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  items?: { type: 'string'; pattern: string };
}

export interface DeckDesignOptionsSchema {
  $schema: 'http://json-schema.org/draft-07/schema#';
  title: string;
  description: string;
  type: 'object';
  additionalProperties: false;
  properties: Record<string, DesignAxisSchema>;
}

/** 선택지 설명 — JSON 스키마와, 지금 덱 만들기에 적용되는 축 이름 */
export interface DeckDesignOptionsDescription {
  schema: DeckDesignOptionsSchema;
  /** 지금 덱 만들기에 적용되는 축 이름(스키마 properties 의 키). 여기 없는 축은 값 검사만 하고 아직 덱에 적용하지 않는다 */
  applied: string[];
}

/** 선택지 값 */
export interface DeckDesignOptions {
  design?: DesignId;
  variant?: number;
  palette?: string[];
  density?: 'compact' | 'normal' | 'airy';
  icons?: boolean;
  schedule?: 'table' | 'timeline' | 'steps';
}

const HEX_PATTERN = '^[0-9A-Fa-f]{6}$';

/** 축 하나 — 스키마와 지금 덱에 적용되는지 */
interface Axis {
  schema: DesignAxisSchema;
  applied: boolean;
}

function axes(): Record<string, Axis> {
  const out: Record<string, Axis> = {};
  const visible = visibleDesignIds();
  // 빈 enum 은 스키마 검사기가 거절한다 — 보이는 프리셋이 없으면 design 축을 싣지 않는다
  if (visible.length)
    out.design = {
      schema: { title: '디자인 프리셋', description: '덱 전체의 제목 영역·색·글자·부품 배치. 없으면 기본 먹색 판', type: 'string', enum: [...visible] },
      applied: true,
    };
  out.variant = {
    schema: { title: '장 형태 변주', description: '같은 프리셋 안에서 장 배치를 바꾼 판의 번호(1 = 프리셋 기본 배치). 없으면 1', type: 'integer', minimum: 1, maximum: 3 },
    applied: false,
  };
  out.palette = {
    schema: {
      title: '색 바꾸기',
      description: '주색부터 순서대로 # 없는 6자리 hex 1~5개(색값만, 이름 없음). 없으면 프리셋 색',
      type: 'array',
      minItems: 1,
      maxItems: 5,
      items: { type: 'string', pattern: HEX_PATTERN },
    },
    applied: false,
  };
  out.density = {
    schema: { title: '밀도', description: '한 장에 싣는 양과 여백 — compact 촘촘 · normal 보통 · airy 여유. 없으면 프리셋 기본', type: 'string', enum: ['compact', 'normal', 'airy'] },
    applied: false,
  };
  out.icons = {
    schema: { title: '아이콘', description: '장에 아이콘을 넣을지(true 켜기 · false 끄기). 없으면 프리셋 기본', type: 'boolean' },
    applied: false,
  };
  out.schedule = {
    schema: {
      title: '일정 표시 방식',
      description: '대책 기한 같은 일정을 보이는 방식 — table 표 · timeline 타임라인 · steps 징검다리. 없으면 프리셋 기본',
      type: 'string',
      enum: ['table', 'timeline', 'steps'],
    },
    applied: false,
  };
  return out;
}

/**
 * 고를 수 있는 덱 디자인 선택지 — JSON 스키마(draft-07, 표준 키워드만)와 지금 적용되는 축 이름(applied). 부를 때마다 새 사본이다.
 * 숨김(legacy) 프리셋은 스키마에 싣지 않는다(이름으로 부르면 덱 함수에서는 작동하고 deckDesignOptionErrors 도 받는다). 던지지 않는다.
 */
export function describeDeckDesignOptions(): DeckDesignOptionsDescription {
  const ax = axes();
  const properties: Record<string, DesignAxisSchema> = {};
  for (const [k, a] of Object.entries(ax)) properties[k] = a.schema;
  return {
    schema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      title: '덱 디자인 선택지',
      description: '덱 디자인을 고르는 값. 적용 여부는 이 스키마 밖 applied 목록에 있다 — 거기 없는 축은 값 검사만 하고 아직 덱에 적용하지 않는다.',
      type: 'object',
      additionalProperties: false,
      properties,
    },
    applied: Object.keys(ax).filter((k) => ax[k].applied),
  };
}

/** 평범한 객체(JSON 객체)만 — 배열·Map·Date·다른 프로토타입을 단 객체는 아니다(Map 안 값·상속 속성을 빈 선택지로 통과시키지 않는다) */
const isObj = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/** 값 하나를 축 스키마로 — 틀리면 이유 글, 맞으면 null */
function axisError(p: DesignAxisSchema, v: unknown): string | null {
  switch (p.type) {
    case 'boolean':
      return typeof v === 'boolean' ? null : '참·거짓이어야 한다';
    case 'integer':
      return typeof v === 'number' && Number.isInteger(v) && v >= (p.minimum ?? -Infinity) && v <= (p.maximum ?? Infinity) ? null : `${p.minimum}~${p.maximum} 정수여야 한다`;
    case 'string':
      return typeof v === 'string' && (!p.enum || p.enum.includes(v)) ? null : `${(p.enum ?? []).join('·')} 중 하나여야 한다`;
    case 'array': {
      const re = new RegExp(p.items?.pattern ?? '');
      let ok = Array.isArray(v) && v.length >= (p.minItems ?? 0) && v.length <= (p.maxItems ?? Infinity);
      // 칸마다 하나씩 — every 는 구멍 난 배열의 빈 칸을 건너뛴다(스키마 검사기는 빈 칸을 거절한다)
      for (let i = 0; ok && i < (v as unknown[]).length; i++) {
        const x = (v as unknown[])[i];
        ok = typeof x === 'string' && re.test(x);
      }
      return ok ? null : `# 없는 6자리 hex 글자 ${p.minItems}~${p.maxItems}개 배열이어야 한다`;
    }
  }
}

/**
 * 선택지 값 검사 — describeDeckDesignOptions 와 같은 축 데이터로 본다. 빈 배열이면 통과. 던지지 않는다.
 * design 은 숨김(legacy) 이름까지 모든 프리셋 이름을 받는다(스키마 enum 은 보이는 것만 — 이름 호출 호환).
 * 평범한 객체의 자기 속성만 읽는다. undefined 값은 없는 칸으로 본다(JSON 에는 없는 값).
 */
export function deckDesignOptionErrors(v: unknown): string[] {
  try {
    if (!isObj(v)) return ['선택지는 객체여야 한다'];
    const props = axes();
    const names = Object.hasOwn(props, 'design') ? Object.keys(props) : ['design', ...Object.keys(props)];
    const e: string[] = [];
    for (const k of Object.keys(v)) {
      const val = v[k];
      if (k === 'design') {
        if (val !== undefined && !isDesignId(val)) e.push('design: 디자인 프리셋 — 알 수 없는 프리셋 이름');
        continue;
      }
      if (!Object.hasOwn(props, k)) {
        e.push(`${k}: 모르는 선택지 — ${names.join('·')} 중 하나`);
        continue;
      }
      if (val === undefined) continue;
      const why = axisError(props[k].schema, val);
      if (why) e.push(`${k}: ${props[k].schema.title} — ${why}`);
    }
    return e;
  } catch {
    // 읽기만 해도 던지는 객체(접근자·프록시)
    return ['선택지를 읽을 수 없다'];
  }
}
