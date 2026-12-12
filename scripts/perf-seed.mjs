/**
 * 种子初始化性能基准
 *
 * 模拟 Supabase 美东节点 RTT（默认 250ms），统计「串行逐条写」与
 * 「并行批量写」的总往返次数和耗时。RTT 可用环境变量 PERF_RTT 调整，
 * 基准测试里使用小 RTT 以免拖慢 CI，换算结果按 250ms 展示。
 */
import { PHOTOGRAPHY_COURSES } from '../src/pages/study/courses.js'

const RTT = Number(process.env.PERF_RTT ?? 0)
const todayStr = () => new Date().toISOString().slice(0, 10)
const PHOTO_SEED = PHOTOGRAPHY_COURSES.map(c => ({
  title: c.title, instructor: c.instructor, totalLessons: c.totalLessons,
  currentLessons: 0, category: c.category, progress: 0, updatedAt: Date.now()
}))

const SEED_DATA = {
  tasks: Array.from({ length: 7 }, (_, i) => ({ title: `任务${i}`, date: todayStr() })),
  courses: Array.from({ length: 4 }, (_, i) => ({ title: `课程${i}` })),
  books: Array.from({ length: 3 }, (_, i) => ({ title: `书${i}` })),
  studyRecords: Array.from({ length: 3 }, (_, i) => ({ date: todayStr(), duration: 30 })),
  lifeRecords: Array.from({ length: 2 }, (_, i) => ({ date: todayStr(), content: 'x' })),
  sideProjects: Array.from({ length: 2 }, (_, i) => ({ title: `副业${i}` })),
  reviews: Array.from({ length: 2 }, (_, i) => ({ date: todayStr(), mood: 'ok' }))
}

function makeApi() {
  let calls = 0
  let recorded = 0
  let inFlight = 0
  let rounds = 0
  // 一次「往返轮」= 一批同时发出的请求；串行调用每请求一轮，并行调用共用一轮
  const wait = async () => {
    if (inFlight++ === 0) rounds++
    await new Promise(r => setTimeout(r, RTT))
    inFlight--
  }
  const read = async value => { calls++; await wait(); return value }
  const write = async rows => {
    calls++
    const n = Array.isArray(rows) ? rows.length : 1
    recorded += n
    await wait()
    return rows
  }
  const api = {
    coursesApi: { getAll: () => read([]), add: r => write(r), addMany: rs => write(rs) },
    tasksApi: { getByDate: () => read([]), add: r => write(r), addMany: rs => write(rs) },
    reviewsApi: { getAll: () => read([]), upsert: r => write(r), upsertMany: rs => write(rs) },
    studyRecordsApi: { getByDates: () => read([]), add: r => write(r), addMany: rs => write(rs) },
    lifeRecordsApi: { getByDate: () => read([]), add: r => write(r), addMany: rs => write(rs) },
    sideProjectsApi: { getAll: () => read([]), add: r => write(r), addMany: rs => write(rs) },
    booksApi: { add: r => write(r), addMany: rs => write(rs) },
    stats: () => ({ requests: calls, rows: recorded, rounds })
  }
  return api
}

/** 优化前：逐条串行写（seed.js 原始实现） */
async function legacySeed(api) {
  const existingCourses = await api.coursesApi.getAll()
  if (existingCourses.length === 0) {
    const today = todayStr()
    const existingTasks = await api.tasksApi.getByDate(today)
    if (existingTasks.length === 0) {
      for (const task of SEED_DATA.tasks) await api.tasksApi.add(task)
    }
    for (const course of [...SEED_DATA.courses, ...PHOTO_SEED]) await api.coursesApi.add(course)
    for (const book of SEED_DATA.books) await api.booksApi.add(book)
    const existingReviews = await api.reviewsApi.getAll()
    if (existingReviews.length === 0) {
      for (const review of SEED_DATA.reviews) await api.reviewsApi.upsert(review)
    }
    const existingStudy = await api.studyRecordsApi.getByDates([today])
    if (existingStudy.length === 0) {
      for (const record of SEED_DATA.studyRecords) await api.studyRecordsApi.add(record)
    }
    const existingLife = await api.lifeRecordsApi.getByDate(today)
    if (existingLife.length === 0) {
      for (const record of SEED_DATA.lifeRecords) await api.lifeRecordsApi.add(record)
    }
    const existingSide = await api.sideProjectsApi.getAll()
    if (existingSide.length === 0) {
      for (const project of SEED_DATA.sideProjects) await api.sideProjectsApi.add(project)
    }
  }
}

async function timed(name, fn, api) {
  const start = performance.now()
  await fn(api)
  const ms = performance.now() - start
  const { requests, rows, rounds } = api.stats()
  console.log(`${name.padEnd(24)} 请求 ${String(requests).padStart(3)} 次 | 往返 ${String(rounds).padStart(3)} 轮 | 写入 ${String(rows).padStart(3)} 行 | ${ms.toFixed(1)}ms (模拟 RTT=${RTT}ms)`)
  return { requests, rows, rounds, ms }
}

const legacyApi = makeApi()
const legacy = await timed('串行逐条写（优化前）', legacySeed, legacyApi)

if (process.argv.includes('--legacy-only')) {
  console.log(`按 250ms RTT 估算首次初始化耗时: ${(legacy.rounds * 250 / 1000).toFixed(1)}s`)
  process.exit(0)
}

const { initializeData } = await import('../src/db/seed.js')
const optimizedApi = makeApi()
const optimized = await timed('并行批量写（优化后）', initializeData, optimizedApi)
const speedup = legacy.rounds / optimized.rounds
console.log(`\n往返轮数加速比: ${speedup.toFixed(1)}x`)
console.log(`按 250ms RTT 估算: ${(legacy.rounds * 250 / 1000).toFixed(1)}s → ${(optimized.rounds * 250 / 1000).toFixed(2)}s`)

// 回归保护：写入行数必须一致（不能靠少写数据换速度），且至少压缩一个数量级
if (legacy.rows !== optimized.rows) {
  console.error(`❌ 写入行数不一致: ${legacy.rows} → ${optimized.rows}`)
  process.exit(1)
}
if (speedup < 10) {
  console.error(`❌ 加速比不足 10x（当前 ${speedup.toFixed(1)}x）`)
  process.exit(1)
}
console.log('✅ 性能回归检查通过')
