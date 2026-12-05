import type { Instrumentation } from 'next';

// Next supplies the request pathname here, before it is reconstructed from params.
// 오류 메시지·경로 원문은 남기지 않는다(판례 ID 가 들어갈 수 있다) — 오류 종류·digest·단계·길이만.
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const pathname = request.path.split('?', 1)[0];
  if (pathname.startsWith('/cases/')) {
    const e = error as { name?: unknown; digest?: unknown };
    console.error('Case request failed', {
      name: typeof e?.name === 'string' ? e.name.slice(0, 40) : 'unknown',
      digest: typeof e?.digest === 'string' ? e.digest.slice(0, 40) : undefined,
      stage: context.renderSource ?? context.routeType,
      pathBytes: new TextEncoder().encode(pathname).byteLength,
    });
  }
};
