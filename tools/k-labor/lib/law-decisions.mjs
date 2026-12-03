import { asList, getJson } from './law-drf.mjs';
import { clean, isoDay } from './law-open.mjs';

// 기관 결정례 source 표(261202 조각 4) — 검색 행의 칸 이름을 본문 머리에도 쓰고, 본문 칸 이름이 다르면 detail* 로 따로 적는다.
export const DECISION = {
  nlrc: {
    label: '노동위원회', target: 'nlrc', root: 'Nlrc', item: 'nlrc', detail: 'NlrcService',
    id: '결정문일련번호', caseNo: '사건번호', title: '제목', date: '등록일',
    sections: ['판정사항', '판정요지', '판정결과', '내용'],
  },
  detc: {
    label: '헌법재판소', target: 'detc', root: 'DetcSearch', item: 'Detc', detail: 'DetcService',
    id: '헌재결정례일련번호', caseNo: '사건번호', title: '사건명', date: '종국일자',
    sections: ['판시사항', '결정요지', '심판대상조문', '참조조문', '참조판례', '전문'],
  },
  decc: {
    label: '행정심판', target: 'decc', root: 'Decc', item: 'decc', detail: 'PrecService',
    id: '행정심판재결례일련번호', detailId: '행정심판례일련번호', caseNo: '사건번호', title: '사건명', date: '의결일자',
    agency: '재결청', kind: '재결구분명', sections: ['재결요지', '주문', '청구취지', '이유'],
  },
  ftc: {
    label: '공정거래위원회', target: 'ftc', root: 'Ftc', item: 'ftc', detail: 'FtcService',
    id: '결정문일련번호', caseNo: '사건번호', title: '사건명', date: '결정일자', kind: '문서유형',
    sections: ['결정요지', '주문', '신청취지', '이유', '의결문', '원심결', '후속심결', '재산정심결', '별지', '각주목록'],
  },
  ppc: {
    label: '개인정보보호위원회', target: 'ppc', root: 'Ppc', item: 'ppc', detail: 'PpcService',
    id: '결정문일련번호', caseNo: '의안번호', detailCaseNo: '안건번호', title: '안건명', date: '의결일', detailDate: '의결일자',
    kind: '결정구분', document: '의결서', sections: ['결정요지', '배경', '주요내용', '주문', '이유', '이의제기방법및기간', '별지'],
  },
  acr: {
    label: '국민권익위원회', target: 'acr', root: 'Acr', item: 'acr', detail: 'AcrService',
    id: '결정문일련번호', caseNo: '의안번호', title: '제목', date: '의결일',
    kind: '결정구분', document: '의결서', sections: ['결정요지', '주문', '이유', '의결문', '별지'],
  },
  tax: {
    label: '조세심판원', target: 'ttSpecialDecc', root: 'Decc', item: 'decc', detail: 'SpecialDeccService',
    id: '특별행정심판재결례일련번호', caseNo: '청구번호', title: '사건명', date: '의결일자',
    agency: '재결청', kind: '재결구분명', sections: ['재결요지', '주문', '청구취지', '이유', '관련법령', '참조결정', '따른결정'],
  },
};

function decisionDay(value) {
  const dotted = /^(\d{4})\.(\d{1,2})\.(\d{1,2})\.?$/.exec(value);
  return dotted ? `${dotted[1]}-${dotted[2].padStart(2, '0')}-${dotted[3].padStart(2, '0')}` : isoDay(value);
}

function header(row, spec, detail, agency) {
  return {
    id: row[(detail && spec.detailId) || spec.id] ?? null,
    caseNo: clean(row[(detail && spec.detailCaseNo) || spec.caseNo]),
    title: clean(row[spec.title]),
    date: decisionDay(row[(detail && spec.detailDate) || spec.date]),
    agency: clean(row[spec.agency ?? '기관명'] || agency) || null,
  };
}

export function parseDecisionSearch(json, source) {
  const spec = DECISION[source];
  const root = json?.[spec.root] ?? {};
  return {
    total: Number(root.totalCnt || 0),
    rows: asList(root[spec.item]).map((row) => ({
      ...header(row, spec, false, root.기관명), kind: clean(row[spec.kind]) || null,
    })),
  };
}

// 본문 칸 글자는 법제처 응답 그대로 싣는다(공백·태그·문자 참조 포함). 배열은 응답 순서대로 잇는다.
// 공정위 각주목록은 각주번호·각주내용이 같은 자리끼리 짝이다.
function sectionText(value, label) {
  if (label === '각주목록' && value?.각주내용) {
    const numbers = asList(value.각주번호);
    return asList(value.각주내용).map((note, i) => [numbers[i], note].filter(Boolean).join(' ')).join('\n');
  }
  return asList(value).flat(Infinity).filter((part) => typeof part === 'string' && part.trim()).join('\n');
}

export function parseDecision(json, source) {
  const spec = DECISION[source];
  const root = json?.[spec.detail];
  if (!root) return null;
  const docs = asList(spec.document ? root[spec.document] : root);
  // 개인정보위·권익위는 머리와 본문이 모두 의결서 안에 있다. 머리는 첫 의결서에서 읽고,
  // 본문은 표에 적은 칸 순서대로, 의결서가 여럿이면 응답 순서대로 줄바꿈 하나로 잇는다.
  const fields = docs.flatMap((doc) => spec.sections.map((label) => ({ label, text: sectionText(doc?.[label], label) })))
    .filter((field) => field.text);
  if (!fields.length) return null;
  const sections = spec.document ? [{ label: spec.document, text: fields.map((field) => field.text).join('\n') }] : fields;
  return { ...header(docs[0], spec, true), sections };
}

export async function searchDecisions(source, { query, display = 20, page = 1, sort }) {
  const params = { target: DECISION[source].target, query, display, page, sort: { date_desc: 'ddes', date_asc: 'dasc' }[sort] };
  return parseDecisionSearch(await getJson('lawSearch.do', params, { tries: 2 }), source);
}

export async function fetchDecision(source, id) {
  return parseDecision(await getJson('lawService.do', { target: DECISION[source].target, ID: id }, { tries: 2 }), source);
}
