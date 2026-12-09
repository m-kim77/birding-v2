import test from 'node:test'
import assert from 'node:assert/strict'
import { TOOL_DEFINITIONS } from '../src/features/identify/tools/definitions.ts'
import { runTool } from '../src/features/identify/tools/index.ts'
import { checkScientificName } from '../src/features/identify/tools/checkScientificName.ts'

const realFetch = globalThis.fetch
test.afterEach(() => { globalThis.fetch = realFetch })

/** GBIF species/match의 실제 응답 모양 (2026-12-09 실측)에서 필요한 칸만 남긴 것 */
const ACCEPTED = { usageKey: 2475532, canonicalName: 'Alcedo atthis', rank: 'SPECIES', status: 'ACCEPTED', matchType: 'EXACT', order: 'Coraciiformes', family: 'Alcedinidae', species: 'Alcedo atthis' }
const SYNONYM = { usageKey: 2480946, acceptedUsageKey: 9752617, canonicalName: 'Egretta alba', rank: 'SPECIES', status: 'SYNONYM', matchType: 'EXACT', family: 'Ardeidae', species: 'Ardea alba' }

/** 가짜 GBIF. 부른 주소를 `urls`에 적는다 */
function fakeGbif(body: unknown, status = 200) {
  const urls: URL[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(new URL(String(input)))
    return status === 200 ? Response.json(body) : new Response('x', { status })
  }) as typeof fetch
  return urls
}

test('현재 학명이면 그대로 확인해 준다 — 과와 목, 출처도 함께', async () => {
  fakeGbif(ACCEPTED)
  const r = await checkScientificName({ scientific_name: 'Alcedo atthis' }) as Record<string, unknown>
  assert.deepEqual(r, { scientific_name: 'Alcedo atthis', found: true, accepted_name: 'Alcedo atthis', status: 'ACCEPTED', match: 'EXACT', family: 'Alcedinidae', order: 'Coraciiformes', source: 'GBIF' })
})

test('옛 이름(동의어)이면 현재 학명을 알려 준다 (Egretta alba → Ardea alba)', async () => {
  fakeGbif(SYNONYM)
  const r = await checkScientificName({ scientific_name: 'Egretta alba' }) as Record<string, unknown>
  assert.equal(r.accepted_name, 'Ardea alba')
  assert.equal(r.status, 'SYNONYM')
  assert.match(String(r.note), /옛 이름.*Ardea alba/)
})

test('철자가 비슷해서 찾은 것이면 그 사실을 알린다 (모델이 틀린 철자를 낸 경우)', async () => {
  fakeGbif({ ...ACCEPTED, matchType: 'FUZZY' })
  const r = await checkScientificName({ scientific_name: 'Alcedo athis' }) as Record<string, unknown>
  assert.equal(r.match, 'FUZZY')
  assert.match(String(r.note), /철자가 비슷/)
})

test('속·과까지만 맞으면 종 학명이 아니라고 알린다', async () => {
  fakeGbif({ usageKey: 1, canonicalName: 'Alcedo', rank: 'GENUS', status: 'ACCEPTED', matchType: 'HIGHERRANK', family: 'Alcedinidae' })
  const r = await checkScientificName({ scientific_name: 'Alcedo zzz' }) as Record<string, unknown>
  assert.equal(r.found, true)
  assert.match(String(r.note), /종이 아니/)
})

test('GBIF에 없는 이름은 없다고 답하고 지어내지 말라고 이른다', async () => {
  fakeGbif({ matchType: 'NONE', confidence: 100 })
  const r = await checkScientificName({ scientific_name: 'Aaa bbb' }) as Record<string, unknown>
  assert.equal(r.found, false)
  assert.match(String(r.note), /지어내지/)
})

test('새(조류)로 한정해 묻고, 앞뒤 공백은 뗀다', async () => {
  const urls = fakeGbif(ACCEPTED)
  await checkScientificName({ scientific_name: '  Alcedo atthis ' })
  assert.equal(urls.length, 1)
  assert.equal(urls[0].host, 'api.gbif.org')
  assert.equal(urls[0].searchParams.get('name'), 'Alcedo atthis')
  assert.equal(urls[0].searchParams.get('class'), 'Aves')
})

test('학명이 비었으면 요청 없이 오류를 돌려준다', async () => {
  const urls = fakeGbif(ACCEPTED)
  assert.deepEqual(await checkScientificName({}), { error: '학명이 비어 있습니다.' })
  assert.deepEqual(await checkScientificName({ scientific_name: '   ' }), { error: '학명이 비어 있습니다.' })
  assert.equal(urls.length, 0)
})

test('GBIF에 닿지 못하면(연결 실패·429·깨진 응답) 던지지 않고 오류를 결과로 돌려준다', async () => {
  const unreachable = { error: 'GBIF에 닿지 못했습니다.' }
  globalThis.fetch = (async () => { throw new TypeError('Failed to fetch') }) as typeof fetch
  assert.deepEqual(await checkScientificName({ scientific_name: 'Aaa bbb' }), unreachable)
  fakeGbif({}, 429)
  assert.deepEqual(await checkScientificName({ scientific_name: 'Aaa bbb' }), unreachable)
  globalThis.fetch = (async () => new Response('<html>', { status: 200 })) as typeof fetch
  assert.deepEqual(await checkScientificName({ scientific_name: 'Aaa bbb' }), unreachable)
})

test('이름으로 도구를 실행할 수 있다 (정의와 실행부의 짝)', async () => {
  fakeGbif(ACCEPTED)
  const r = await runTool('check_scientific_name', { scientific_name: 'Alcedo atthis' }) as Record<string, unknown>
  assert.equal(r.accepted_name, 'Alcedo atthis')
})

test('도구 정의의 순서는 그대로이고 새 도구는 맨 끝이다 (KV 캐시 — definitions.ts)', () => {
  assert.deepEqual(TOOL_DEFINITIONS.map((t) => t.name), ['search_wikipedia', 'read_wikipedia', 'lookup_korean_name', 'check_scientific_name'])
})
