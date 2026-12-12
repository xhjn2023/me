import { useState, useEffect, useCallback, useRef } from 'react'
import { readCache, writeCache, invalidateCache } from './asyncCache'

/** 用 fetcher 源码 + deps 生成稳定的缓存键（生产构建下同样稳定） */
function makeCacheKey(fetcher, deps) {
  const src = typeof fetcher === 'function' ? fetcher.toString() : String(fetcher)
  let depStr
  try { depStr = JSON.stringify(deps) } catch { depStr = String(deps) }
  const input = `${src}|${depStr}`
  let hash = 5381
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0
  }
  return `a${(hash >>> 0).toString(36)}`
}

/**
 * 通用数据获取 Hook（stale-while-revalidate）
 *
 * 首次渲染先读本地缓存，命中则立即展示、不等网络；同时后台发真实请求刷新。
 * 未命中时才显示 loading。写入操作派发 app-data-changed 会让缓存失效。
 *
 * @param fetcher 返回 Promise 的取数函数
 * @param deps 依赖数组
 * @param options.cacheKey 自定义缓存键（默认按 fetcher + deps 自动生成）
 * @param options.cache 设为 false 可关闭缓存
 */
export function useAsyncData(fetcher, deps = [], options = {}) {
  const { cacheKey, cache = true } = options
  const key = cache ? (cacheKey || makeCacheKey(fetcher, deps)) : null

  const cached = cache ? readCache(key) : undefined
  const [data, setData] = useState(cached)
  const [loading, setLoading] = useState(cached === undefined)
  const [error, setError] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const mountedRef = useRef(true)

  const refresh = useCallback(() => setRefreshKey(k => k + 1), [])

  useEffect(() => {
    mountedRef.current = true
    const snapshot = cache ? readCache(key) : undefined
    if (snapshot !== undefined) {
      // 命中缓存：立即渲染旧数据，网络请求放到后台
      if (mountedRef.current) {
        setData(snapshot)
        setLoading(false)
      }
    } else if (mountedRef.current) {
      setLoading(true)
    }

    fetcher()
      .then(result => {
        if (!mountedRef.current) return
        setData(result)
        setError(null)
        setLoading(false)
        if (cache) writeCache(key, result)
      })
      .catch(err => {
        if (!mountedRef.current) return
        setError(err)
        console.error('数据获取失败:', err)
        setLoading(false)
      })
    return () => { mountedRef.current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, refreshKey])

  return { data, loading, error, refresh }
}

// 全局刷新事件 - 任何 CRUD 操作后可以触发
const listeners = new Set()
export function triggerGlobalRefresh() {
  invalidateCache()
  listeners.forEach(fn => fn())
}
export function useGlobalRefresh(callback) {
  useEffect(() => {
    listeners.add(callback)
    return () => listeners.delete(callback)
  }, [callback])
}
