// Only registered paths can become GA page context, including on pages with shared results.
const toolPaths = {
  'attendance-rate': '/tools/attendance-rate',
  'childcare-reduction': '/tools/childcare-reduction',
  'checklist': '/checklist',
  'contract-check': '/tools/contract-check',
  'contract-write': '/tools/contract-write',
  'contractor-check': '/tools/contractor-check',
  'council-graph': '/tools/council-graph',
  'daily-worker-tax': '/tools/daily-worker-tax',
  'duties': '/duties',
  'exit': '/exit',
  'exit-employer': '/exit-employer',
  'headcount': '/tools/headcount',
  'holiday-pay': '/tools/holiday-pay',
  'hr-forms': '/tools/hr-forms',
  'hwp': '/tools/hwp',
  'hwp-editor': '/hwp-editor',
  'hwp-editor-review': '/hwp-editor',
  'leave': '/tools/leave',
  'leave-pay': '/tools/leave-pay',
  'leave-promotion': '/tools/leave/advanced',
  'leave-settlement': '/tools/leave/settlement',
  'leave-usage': '/tools/leave/advanced',
  'mandate-forms': '/tools/mandate-forms',
  'midyear-settlement': '/tools/midyear-settlement',
  'min-wage': '/tools/min-wage',
  'nhis-report-form': '/tools/nhis-report-form',
  'notice-pay': '/tools/notice-pay',
  'ordinary-wage-check': '/tools/ordinary-wage-check',
  'pay-check': '/tools/pay-check',
  'pay-proration': '/tools/pay-proration',
  'retirement-plan': '/tools/retirement-plan',
  'retirement-tax': '/tools/retirement-tax',
  'shutdown-allowance': '/tools/shutdown-allowance',
  'take-home-pay': '/tools/take-home-pay',
  'toego': '/tools/toego',
  'rules-review': '/tools/rules-review',
  'work-rules': '/tools/work-rules',
  'wage-delay-interest': '/tools/wage-delay-interest',
  'weekly-holiday-pay': '/tools/weekly-holiday-pay',
} as const;

export type BrowserTool = keyof typeof toolPaths;
type Outcome = 'ok' | 'error';
type ToolEvent = (command: 'event', name: 'tool_usage', fields: {
  tool_id: BrowserTool;
  result: Outcome;
  page_location: string;
  page_referrer: string;
}) => void;

const analyticsOrigin = 'https://yellowenvelope.kr';

export function recordBrowserToolUsage(tool: BrowserTool, result: Outcome): boolean {
  if (typeof window === 'undefined' || !Object.prototype.hasOwnProperty.call(toolPaths, tool) || (result !== 'ok' && result !== 'error')) return false;
  const ga = (window as Window & { gtag?: ToolEvent }).gtag;
  if (typeof ga !== 'function') return false;
  try {
    ga('event', 'tool_usage', {
      tool_id: tool,
      result,
      page_location: analyticsOrigin + toolPaths[tool],
      page_referrer: analyticsOrigin + '/',
    });
    return true;
  } catch {
    console.warn('Tool usage measurement unavailable');
    return false;
  }
}
