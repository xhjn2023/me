/**
 * 离线优先缓存基准：模拟进入一个需要 4 次 Supabase 读取的页面。
 * 冷启动必须等网络；热启动直接读本地缓存，网络请求在后台完成。
 */
import { performance } from 'node:perf_hooks'

const RTT = Number(process.env.PERF_RTT ?? 250)
const store = new Map()
globalThis.window = {
  addEventListener: () => {},
  localStorage: {
    get length() { return store.size },
    key: i => [...store.keys()][i] ?? null,
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  }
}

const { cachedFetch, invalidateCache } = await import('../src/hooks/asyncCache.js')

const KEYS = ['med:state', 'med:checkins', 'med:logs', 'med:bottles']
let networkCalls = 0
const fetcher = async () => {
  networkCalls++
  await new Promise(r => setTimeout(r, RTT))
  return { ok: true, at: networkCalls }
}

invalidateCache()

const coldStart = performance.now()
await Promise.all(KEYS.map(k => cachedFetch(k, fetcher)))
const coldMs = performance.now() - coldStart

const warmStart = performance.now()
await Promise.all(KEYS.map(k => cachedFetch(k, fetcher)))
const warmMs = performance.now() - warmStart

console.log(`模拟 RTT: ${RTT}ms，页面 4 次并行读取`)
console.log(`冷启动（无缓存）: ${coldMs.toFixed(1)}ms`)
console.log(`热启动（命中缓存）: ${warmMs.toFixed(1)}ms`)
console.log(`首屏加速比: ${(coldMs / Math.max(warmMs, 0.01)).toFixed(0)}x`)
console.log(`后台仍发起 ${networkCalls - 4} 次刷新请求（不阻塞 UI）`)

if (warmMs >= coldMs / 10) {
  console.error('❌ 热启动未达到 10x 以上提升')
  process.exit(1)
}
console.log('✅ 缓存基准通过')
