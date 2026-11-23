/**
 * 좌표 → 사람이 읽는 장소 이름 (Vercel 함수). v1 `server/lib/place.js`를 옮겼다.
 *
 * 브라우저에서 Nominatim을 직접 부르지 않는 이유: 이용 정책이 "신원을 밝히는 User-Agent"를 요구하는데
 * 브라우저는 User-Agent를 바꿀 수 없다. 키가 필요 없는 대신 정책을 지켜야 한다.
 */
// 경로에 .ts를 적는다 — 확장자 없는 경로는 배포된 함수에서 못 찾는다 (CLAUDE.md)
import { crossSiteFetch } from './_lib/origin.ts'
import { placeCell } from '../src/lib/placeCell.ts'

const ENDPOINT = 'https://nominatim.openstreetmap.org/reverse'
/**
 * 이용 정책: 앱을 알아볼 수 있는 User-Agent (라이브러리 기본값은 안 된다). 괄호 안의 저장소 주소는 연락 수단이다 —
 * 요청이 문제가 되면 운영 측이 막기 전에 찾아올 길. 배포 주소는 바뀔 수 있어 저장소 주소를 쓴다.
 */
const USER_AGENT = 'bird-journal/2.0 (birding journal web app; +https://github.com/m-kim77/birding-v2)'

/**
 * Nominatim의 주소 조각을 한국식 큰→작은 순서로 잇는다. 나라마다 채워지는 키가 달라 있는 것만 고른다.
 * 쓸 조각이 하나도 없으면 빈 문자열.
 */
export function formatPlace(address: Record<string, string> | null | undefined): string {
  const a = address ?? {}
  const parts = [a.province || a.state, a.city || a.county, a.borough, a.town || a.village || a.suburb]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
  // 같은 이름이 두 단계에 겹쳐 오는 경우가 있다 (city와 county가 같은 값 등)
  return [...new Set(parts)].join(' ')
}

/** 자연 지형·시설 이름. 탐조지는 도로명보다 저수지·습지·공원 이름이 훨씬 쓸모 있다 */
export function formatFeature(address: Record<string, string> | null | undefined): string {
  const a = address ?? {}
  const feature = a.water || a.natural || a.leisure || a.tourism
  return typeof feature === 'string' ? feature.trim() : ''
}

/**
 * GET /api/place?lat=..&lng=.. → { place: string }.
 * **어떤 실패에도 오류를 내지 않고 빈 이름을 준다** — 장소 이름이 없어도 기록은 저장돼야 하고, 좌표는 이미 있다.
 * Nominatim에는 좌표를 소수 3자리(≈110m) 칸으로 뭉개서 묻는다 (src/lib/placeCell.ts — 브라우저가 이미 뭉갠 주소로 부른다).
 * 같은 칸은 CDN이 하루 동안 모든 사용자와 함께 기억한다 — 이용 정책(모든 사용자 합계 초당 1회) 때문에 둔다.
 * 그 공유 캐시는 주소가 칸의 모양 그대로일 때만 쓴다: 더 촘촘한 좌표(새 판 전에 열린 앱의 소수 4자리 등)로 온 답까지 공유하면
 * 남이 같은 주소를 불러 보고 '최근 하루 안에 누군가 이 11m 자리를 찾았다'를 알 수 있다 (점검 2-4). 그런 답은 그 브라우저만 기억한다.
 * 다른 사이트가 시킨 요청(`<img src>` 등)도 빈 이름 — 남의 방문자 수만큼 Nominatim을 부르게 두면 이용 정책(초당 1회)을 넘겨 막힌다.
 * 단 공유 캐시에 이미 든 칸은 CDN이 이 함수를 부르지 않고 그 이름을 그대로 준다(캐시는 요청이 어디서 왔는지 가리지 않는다, 2026-11-23 배포판에서 확인).
 * 그때도 Nominatim은 불리지 않고, 응답에 CORS 허용이 없어 다른 사이트의 스크립트는 본문을 읽지 못한다 — 막으려던 것은 그대로 막힌다.
 */
export async function GET(request: Request): Promise<Response> {
  const empty = Response.json({ place: '' })
  if (crossSiteFetch(request)) return empty
  const url = new URL(request.url)
  const lat = Number(url.searchParams.get('lat'))
  const lng = Number(url.searchParams.get('lng'))
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return empty
  const cell = placeCell(lat, lng)
  const cache = url.search === `?${cell.query}` ? 'public, s-maxage=86400, max-age=86400' : 'private, max-age=86400'
  try {
    const res = await fetch(`${ENDPOINT}?format=jsonv2&zoom=16&accept-language=ko&lat=${cell.lat}&lon=${cell.lng}`, {
      headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return empty
    const data = (await res.json()) as { address?: Record<string, string> }
    const place = [formatPlace(data.address), formatFeature(data.address)].filter(Boolean).join(' · ')
    return Response.json({ place }, { headers: { 'cache-control': cache } })
  } catch {
    return empty
  }
}
