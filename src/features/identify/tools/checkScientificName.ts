// node --test가 판정 루프를 거쳐 이 파일을 읽는다 — 확장자를 적는다
import { gbifGet } from './gbif.ts'

/** GBIF species/match 응답에서 쓰는 칸만 */
interface GbifMatch {
  matchType?: string
  canonicalName?: string
  /** 동의어일 때 현재 인정되는 종의 학명이 여기 온다 (canonicalName은 옛 이름 그대로) */
  species?: string
  rank?: string
  status?: string
  family?: string
  order?: string
}

/** 종 이하로 맞은 계급. 이 밖이면(속·과 등) 종 학명이 아니다 */
const SPECIES_RANKS = new Set(['SPECIES', 'SUBSPECIES', 'VARIETY', 'FORM'])

/** 모델에게 줄 주의 한 줄. 문제가 없으면 undefined */
function noteFor(m: GbifMatch, accepted: string | undefined): string | undefined {
  if (m.matchType === 'HIGHERRANK' || (m.rank && !SPECIES_RANKS.has(m.rank))) return `종이 아니라 ${m.rank ?? '상위 분류'}까지만 맞았습니다. 종 학명을 다시 확인하세요.`
  if (m.status === 'SYNONYM') return `옛 이름(동의어)입니다.${accepted ? ` 현재 학명은 ${accepted}입니다.` : ''}`
  if (m.status && m.status !== 'ACCEPTED') return `GBIF에서 이 이름의 상태는 ${m.status}입니다. 확실하지 않으니 다른 자료로 한 번 더 확인하세요.`
  if (m.matchType === 'FUZZY') return `철자가 비슷한 이름(${m.canonicalName})으로 찾았습니다. 모델이 쓴 철자가 맞는지 확인하세요.`
  return undefined
}

/**
 * check_scientific_name — 학명이 GBIF에 있는 새의 학명인지, 옛 이름이면 현재 학명이 무엇인지 확인한다.
 * 모델이 읽는 설명·인자(scientific_name)는 definitions.ts에 있다 — 인자 이름을 바꾸면 거기도 바꾼다.
 *
 * 새(조류)로 한정해 묻는다. 새가 아닌 이름이나 지어낸 이름은 `found: false`로 답하고 지어내지 말라고 이른다.
 * 비었거나 GBIF에 닿지 못하면 `{ error }`를 돌려준다 (던지지 않는다 — 모델이 다른 방법을 고르게).
 * 한국어 이름은 주지 않는다: 그건 `lookup_korean_name`이 한다.
 */
export async function checkScientificName(args: Record<string, unknown>): Promise<unknown> {
  const name = String(args.scientific_name ?? '').trim()
  if (!name) return { error: '학명이 비어 있습니다.' }
  const data = await gbifGet('species/match', { name, kingdom: 'Animalia', class: 'Aves' })
  if (!data) return { error: 'GBIF에 닿지 못했습니다.' }
  const m = data as GbifMatch
  if (!m.matchType || m.matchType === 'NONE') {
    return { scientific_name: name, found: false, note: 'GBIF에서 이 학명의 새를 찾지 못했습니다. 이름을 지어내지 말고 다른 후보나 검색으로 확인하세요.' }
  }
  const accepted = m.status === 'ACCEPTED' ? m.canonicalName : m.species ?? m.canonicalName
  const note = noteFor(m, accepted)
  return {
    scientific_name: name, found: true, accepted_name: accepted, status: m.status, match: m.matchType,
    family: m.family, order: m.order, source: 'GBIF', ...(note ? { note } : {}),
  }
}
