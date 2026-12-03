// 덱 디자인 선택지 — 고를 수 있는 프리셋(목록에 보이는 것)과 디자인 기능 축을 기계가 읽는 JSON 스키마(draft-07)로 돌려준다.
// 엔진 안에는 모델이 없다 — 부르는 쪽이 말을 선택지 값으로 바꾸고, 엔진은 deckDesignOptionErrors 로 검사한다.
// 스키마와 검사기는 같은 축 데이터(axes)에서 만든다(둘이 어긋나지 않게). 'x-applied': false 인 축은 정의와 값 검사만 있고 아직 덱에 적용하지 않는다.
// 두 함수 모두 던지지 않는다. fs·네트워크 없음.
import { visibleDesignIds, type DesignId } from './index';

/** 축 하나의 스키마(이 모듈이 쓰는 JSON 스키마 부분집합) */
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
  /** 지금 덱 만들기에 적용되는 축인가(false = 값 검사만) */
  'x-applied': boolean;
}

export interface DeckDesignOptionsSchema {
  $schema: 'http://json-schema.org/draft-07/schema#';
  title: string;
  description: string;
  type: 'object';
  additionalProperties: false;
  properties: Record<string, DesignAxisSchema>;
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

function axes(): Record<string, DesignAxisSchema> {
  const out: Record<string, DesignAxisSchema> = {};
  const visible = visibleDesignIds();
  // 빈 enum 은 스키마 검사기가 거절한다 — 보이는 프리셋이 없으면 design 축을 싣지 않는다(그때 design 은 모르는 선택지)
  if (visible.length)
    out.design = {
      title: '디자인 프리셋',
      description: '덱 전체의 제목 영역·색·글자·부품 배치. 없으면 기본 먹색 판',
      type: 'string',
      enum: [...visible],
      'x-applied': true,
    };
  out.variant = {
    title: '장 형태 변주',
    description: '같은 프리셋 안에서 장 배치를 바꾼 판의 번호(1 = 프리셋 기본 배치). 없으면 1',
    type: 'integer',
    minimum: 1,
    maximum: 3,
    'x-applied': false,
  };
  out.palette = {
    title: '색 바꾸기',
    description: '주색부터 순서대로 # 없는 6자리 hex 1~5개(색값만, 이름 없음). 없으면 프리셋 색',
    type: 'array',
    minItems: 1,
    maxItems: 5,
    items: { type: 'string', pattern: HEX_PATTERN },
    'x-applied': false,
  };
  out.density = {
    title: '밀도',
    description: '한 장에 싣는 양과 여백 — compact 촘촘 · normal 보통 · airy 여유. 없으면 프리셋 기본',
    type: 'string',
    enum: ['compact', 'normal', 'airy'],
    'x-applied': false,
  };
  out.icons = {
    title: '아이콘',
    description: '장에 아이콘을 넣을지(true 켜기 · false 끄기). 없으면 프리셋 기본',
    type: 'boolean',
    'x-applied': false,
  };
  out.schedule = {
    title: '일정 표시 방식',
    description: '대책 기한 같은 일정을 보이는 방식 — table 표 · timeline 타임라인 · steps 징검다리. 없으면 프리셋 기본',
    type: 'string',
    enum: ['table', 'timeline', 'steps'],
    'x-applied': false,
  };
  return out;
}

/**
 * 고를 수 있는 덱 디자인 선택지 — JSON 스키마(draft-07) 객체. 부를 때마다 새 사본이다.
 * 숨김(legacy) 프리셋은 싣지 않는다(이름으로 부르면 덱 함수에서는 작동). 던지지 않는다.
 */
export function describeDeckDesignOptions(): DeckDesignOptionsSchema {
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: '덱 디자인 선택지',
    description: "덱 디자인을 고르는 값. 'x-applied' 가 false 인 축은 값 검사만 하고 아직 덱에 적용하지 않는다.",
    type: 'object',
    additionalProperties: false,
    properties: axes(),
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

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
      const ok = Array.isArray(v) && v.length >= (p.minItems ?? 0) && v.length <= (p.maxItems ?? Infinity) && v.every((x) => typeof x === 'string' && re.test(x));
      return ok ? null : `# 없는 6자리 hex 글자 ${p.minItems}~${p.maxItems}개 배열이어야 한다`;
    }
  }
}

/**
 * 선택지 값 검사 — describeDeckDesignOptions 와 같은 축 데이터로 본다. 빈 배열이면 통과. 던지지 않는다.
 * 자기 속성만 읽는다(상속 속성 무시). undefined 값은 없는 칸으로 본다(JSON 에는 없는 값).
 */
export function deckDesignOptionErrors(v: unknown): string[] {
  try {
    if (!isObj(v)) return ['선택지는 객체여야 한다'];
    const props = axes();
    const e: string[] = [];
    for (const k of Object.keys(v)) {
      const val = v[k];
      if (!Object.hasOwn(props, k)) {
        e.push(`${k}: 모르는 선택지 — ${Object.keys(props).join('·')} 중 하나`);
        continue;
      }
      if (val === undefined) continue;
      const why = axisError(props[k], val);
      if (why) e.push(`${k}: ${props[k].title} — ${why}`);
    }
    return e;
  } catch {
    // 읽기만 해도 던지는 객체(접근자·프록시)
    return ['선택지를 읽을 수 없다'];
  }
}
