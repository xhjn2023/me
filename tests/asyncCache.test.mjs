import { test } from 'node:test'
import assert from 'node:assert/strict'

// 模拟浏览器 localStorage，模块导入前就位
const store = new Map()
const listeners = {}
globalThis.window = {
  addEventListener: (name, fn) => { listeners[name] = fn },
  localStorage: {
    get length() { return store.size },
    key: i => [...store.keys()][i] ?? null,
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  }
}

const { readCache, writeCache, invalidateCache, clearCache, cachedFetch } =
  await import('../src/hooks/asyncCache.js')

test('缓存命中 / 未命中 / null 值', () => {
  assert.equal(readCache('missing'), undefined)
  writeCache('k', { a: 1 })
  assert.deepEqual(readCache('k'), { a: 1 })
  writeCache('nil', null)
  assert.equal(readCache('nil'), null)
})

test('invalidateCache 让旧条目失效，writeCache 后可重新命中', () => {
  writeCache('k2', { v: 1 })
  invalidateCache()
  assert.equal(readCache('k2'), undefined)
  writeCache('k2', { v: 2 })
  assert.deepEqual(readCache('k2'), { v: 2 })
})

test('clearCache 清空全部缓存', () => {
  writeCache('a', 1)
  writeCache('b', 2)
  clearCache()
  assert.equal(readCache('a'), undefined)
  assert.equal(readCache('b'), undefined)
})

test('超大对象不写入缓存', () => {
  writeCache('big', 'x'.repeat(1024 * 1024 + 10))
  assert.equal(readCache('big'), undefined)
})

test('cachedFetch：首次等待网络，二次立即返回缓存并后台刷新', async () => {
  invalidateCache()
  let calls = 0
  const fetcher = async () => { calls++; return { n: calls } }

  const first = await cachedFetch('fetch', fetcher)
  assert.deepEqual(first, { n: 1 })

  const second = await cachedFetch('fetch', fetcher)
  assert.deepEqual(second, { n: 1 }, '应先用旧值立即返回')

  await new Promise(r => setTimeout(r, 0))
  assert.equal(calls, 2, '后台应发起一次刷新')
  assert.deepEqual(readCache('fetch'), { n: 2 }, '缓存应被后台结果更新')
})

test('app-data-changed 事件自动失效缓存', () => {
  writeCache('evt', 1)
  listeners['app-data-changed']()
  assert.equal(readCache('evt'), undefined)
})
