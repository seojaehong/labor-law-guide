import { withToolUsage, type UsageContext } from '@/lib/usage/server';
import { NextRequest, NextResponse } from 'next/server';
import {
  checkMinWage,
  calcOrdinaryWage,
  calcOvertime,
  calcSeverance,
  lookupLawArticle,
} from '@/lib/labor-calc';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  return withToolUsage('calc-dispatch', 'web-api', usage => handle(req, usage), { signal: req.signal });
}

async function handle(req: NextRequest, usage: UsageContext) {
  try {
    const body = await req.json();
    const tool = body?.tool;
    const args = body?.args || {};
    let result;
    switch (tool) {
      case 'check_min_wage':
        usage.setTool('check_min_wage');
        result = checkMinWage(args);
        break;
      case 'calc_ordinary_wage':
        usage.setTool('calc_ordinary_wage');
        result = calcOrdinaryWage(args);
        break;
      case 'calc_overtime':
        usage.setTool('calc_overtime');
        result = calcOvertime(args);
        break;
      case 'calc_severance':
        usage.setTool('calc_severance');
        result = calcSeverance(args);
        break;
      case 'lookup_law_article':
        usage.setTool('lookup_law_article');
        result = await lookupLawArticle(args, () => usage.setOutcome('error', 'upstream_failed'));
        break;
      default:
        return NextResponse.json({ error: 'unknown_tool', supported: ['check_min_wage', 'calc_ordinary_wage', 'calc_overtime', 'calc_severance', 'lookup_law_article'] }, { status: 400 });
    }
    if (result && 'error' in result) usage.setOutcome('error', 'invalid_request');
    return NextResponse.json({ tool, result });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'unknown' }, { status: 400 });
  }
}
