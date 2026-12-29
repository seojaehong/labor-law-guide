// 채점기 자체 시험용 가짜 MCP 서버(줄 단위 JSON-RPC). 진짜 계산 도구가 아니다.
import { createInterface } from 'node:readline';

const tools = [
  { name: 'example_add', description: '두 수를 더한다(예시)', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] } },
  { name: 'example_needs', description: '값이 모자라면 needs 로 묻는다(예시)', inputSchema: { type: 'object', properties: { a: { type: 'number' } } } },
];
const out = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
const text = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o) }] });

createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  if (m.method === 'initialize') return out({ id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stub', version: '0' } } });
  if (m.method === 'tools/list') return out({ id: m.id, result: { tools } });
  if (m.method === 'tools/call') {
    const { name, arguments: a } = m.params;
    if (name === 'example_add') {
      if (typeof a.a !== 'number' || typeof a.b !== 'number') return out({ id: m.id, error: { code: -32602, message: 'Invalid arguments' } });
      const sum = a.a + a.b;
      return out({ id: m.id, result: text({ ok: true, headline: [`합계 ${sum.toLocaleString('ko-KR')}원`], result: { sum, parts: [a.a, a.b] } }) });
    }
    if (name === 'example_needs') {
      if (a.a === undefined) return out({ id: m.id, result: text({ ok: true, needs: [{ key: 'a' }], result: { status: 'needs-input', value: null } }) });
      return out({ id: m.id, result: text({ ok: true, needs: [], result: { status: 'ok', value: a.a } }) });
    }
    return out({ id: m.id, error: { code: -32602, message: `Unknown tool ${name}` } });
  }
  out({ id: m.id, error: { code: -32601, message: 'method not found' } });
});
