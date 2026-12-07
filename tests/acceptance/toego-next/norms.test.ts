import { expect, it } from "vitest"
import { mcp } from "./public-mcp"

it.each([
  ["T1a", "| 5인 이상, 10인 미만 |"],
  ["T1b", "| 기준 | 10인 이상, 20인 이하 |"],
  ["T1c", "| 근로자 5인 이상, 10인 미만 |"],
  ["T1d", "| 100제곱미터 이상, 200제곱미터 미만 |"],
  ["T1e", "| 1년 6개월 이상, 2년 6개월 미만 |"],
  ["T1f", "| 2 이상, 1명 이상, |"],
])("%s 공개 텍스트의 표 열거", async (_id, input) => {
  expect((await mcp().check("check_norms", input)).comma).toEqual([])
})

it.each([
  ["T2a", "잔여 인원이 0인 이상, 회의를 열 수 없다"],
  ["T2b", "잔여 인원이 0인 이상, 3인 이상을 선발할 수 없다"],
  ["T2c", "잔여 인원이 0인 이상, 3인 이상, 5인 미만인 팀을 꾸릴 수 없다"],
])("%s 본문에 남아야 하는 조건절 경고", async (_id, input) => {
  const diagnostics = (await mcp().check("check_norms", input)).comma
  expect(diagnostics).toContainEqual({ line: 1, column: 11 })
})

it("T3 셀 문맥 없는 공개 호출의 기준본 동작", async () => {
  const diagnostics = (await mcp().check("check_norms", "근로자 5인 이상, 10인 미만")).comma
  expect(diagnostics).toContainEqual({ line: 1, column: 8 })
})
