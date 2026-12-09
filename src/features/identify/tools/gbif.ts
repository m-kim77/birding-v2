/** GBIF(세계 생물다양성 정보기구) API 공통 부분. 키 없이 브라우저에서 바로 부를 수 있다 (CORS 허용 — 2026-12-09 실측) */
// node --test가 이 파일을 읽으므로(checkScientificName.test) 확장자 .ts를 적는다
import { timeoutSignal } from '../../../lib/timeoutSignal.ts'

/**
 * GBIF v1 API를 부른다. 실패(연결 실패·429·JSON이 아닌 응답)하면 null — 도구는 던지지 않고 실패를 결과로 돌려줘야 한다.
 * 호출 한도는 따로 두지 않는다: 판정 하나가 부르는 횟수는 도구 호출 상한(loop.ts MAX_TOOL_CALLS)이 막는다.
 */
export async function gbifGet(path: string, params: Record<string, string>): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`https://api.gbif.org/v1/${path}?${new URLSearchParams(params)}`, { signal: timeoutSignal(10_000) })
    return res.ok ? ((await res.json()) as Record<string, unknown>) : null
  } catch {
    return null
  }
}
