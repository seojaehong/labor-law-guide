-- 2026-12-17 · subscribers 에 utm_content 한 칸
--
-- 왜. 같은 캠페인 안에서 **어느 소재로** 들어왔는지(t01·t02 등)를 가를 수가 없었다.
-- 수집 쪽(src/lib/first-touch.ts)이 utm_source·utm_medium·utm_campaign 셋만 읽었고,
-- 저장 쪽에도 칸이 없었다. Vercel Web Analytics 의 UTM 차원은 Enterprise·
-- Web Analytics Plus 전용이라(듀엣 실측, 402) 밖에서 빌려 올 수도 없다.
--
-- 🔴 순서가 중요하다. **이 칸이 먼저 있어야 코드를 올릴 수 있다.**
--    칸 없이 route.ts 가 utm_content 를 보내면 insert 가 통째로 실패해
--    구독 가입 자체가 깨진다. 칸 → 코드 순서를 지킨다.
--
-- 되돌리기: alter table public.subscribers drop column utm_content;

alter table public.subscribers add column if not exists utm_content text;

comment on column public.subscribers.utm_content is
  '첫 유입의 utm_content (소재 구분, 80자로 자름). 2026-12-17 신설.';
