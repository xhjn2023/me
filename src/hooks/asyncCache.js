/**
 * 本地缓存层（stale-while-revalidate）
 *
 * - 读取：命中缓存立即返回，UI 不等网络
 * - 刷新：每次挂载仍在后台发真实请求，成功后覆盖缓存
 * - 失效：任何写操作派发 app-data-changed、登录态切换时自动失效
 * - 容量：单条超过 1MB 不缓存，写入失败时清理旧缓存
 */

const PREFIX = 'mwa:v1:'
const VERSION_KEY = `${PREFIX}__version`
const MAX_ENTRY_BYTES = 1024 * 1024

function storage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function readVersion() {
  const ls = storage()
  if (!ls) return '0'
  try {
    let v = ls.getItem(VERSION_KEY)
    if (!v) {
      v = String(Date.now())
      ls.setItem(VERSION_KEY, v)
    }
    return v
  } catch {
    return '0'
  }
}

/** 让所有缓存条目失效（不改变已有 DOM，只影响下一次读取） */
export function invalidateCache() {
  const ls = storage()
  if (!ls) return
  try {
    ls.setItem(VERSION_KEY, String(Date.now()))
  } catch { /* 存储不可用时静默降级 */ }
}

/** 清空全部缓存数据（退出登录时用） */
export function clearCache() {
  const ls = storage()
  if (!ls) return
  try {
    const keys = []
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i)
      if (k && k.startsWith(PREFIX)) keys.push(k)
    }
    keys.forEach(k => ls.removeItem(k))
  } catch { /* 存储不可用时静默降级 */ }
}

/** 读取缓存；返回 undefined 表示未命中（注意：null 是合法的缓存值） */
export function readCache(key) {
  const ls = storage()
  if (!ls || !key) return undefined
  try {
    const raw = ls.getItem(PREFIX + key)
    if (!raw) return undefined
    const entry = JSON.parse(raw)
    if (entry.v !== readVersion()) return undefined
    return entry.d
  } catch {
    return undefined
  }
}

/** 写入缓存；超大对象与存储异常直接降级为不缓存 */
export function writeCache(key, data) {
  const ls = storage()
  if (!ls || !key) return
  try {
    const payload = JSON.stringify({ v: readVersion(), t: Date.now(), d: data })
    if (payload.length > MAX_ENTRY_BYTES) return
    ls.setItem(PREFIX + key, payload)
  } catch {
    // 配额不足：清掉旧缓存后重试一次，仍失败则放弃缓存
    try {
      clearCache()
      ls.setItem(PREFIX + key, JSON.stringify({ v: readVersion(), t: Date.now(), d: data }))
    } catch { /* 忽略 */ }
  }
}

/**
 * 非 Hook 场景的缓存优先读取（stale-while-revalidate）。
 * 命中缓存时立即返回旧值，同时后台刷新；未命中时等待网络。
 */
export async function cachedFetch(key, fetcher) {
  const cached = readCache(key)
  if (cached !== undefined) {
    Promise.resolve()
      .then(fetcher)
      .then(fresh => writeCache(key, fresh))
      .catch(() => { /* 后台刷新失败时继续使用旧数据 */ })
    return cached
  }
  const fresh = await fetcher()
  writeCache(key, fresh)
  return fresh
}

// 写操作统一派发这个事件，收到即让缓存过期
if (typeof window !== 'undefined') {
  window.addEventListener('app-data-changed', invalidateCache)
}
