import { tasksApi, coursesApi, booksApi, reviewsApi, studyRecordsApi, lifeRecordsApi, sideProjectsApi, todayStr, supabase } from './database'
import { PHOTOGRAPHY_COURSES } from '../pages/study/courses'

// 摄影课程种子数据（剥离章节大纲，只存基础信息进数据库）
const PHOTO_SEED = PHOTOGRAPHY_COURSES.map(c => ({
  title: c.title,
  instructor: c.instructor,
  totalLessons: c.totalLessons,
  currentLessons: 0,
  category: c.category,
  progress: 0,
  updatedAt: Date.now()
}))

const SEED_DATA = {
  tasks: [
    { title: '晨会 · 同步今日目标', done: true, priority: 1, category: '工作', time: '08:30', createdAt: Date.now() - 3600000 },
    { title: '巡店检查 · 货架陈列', done: true, priority: 1, category: '工作', time: '09:00', createdAt: Date.now() - 7200000 },
    { title: '面试2名收银员', done: false, priority: 1, category: '工作', time: '14:00', createdAt: Date.now() - 10800000 },
    { title: '核对月度供应商账单', done: false, priority: 1, category: '工作', time: '16:00', createdAt: Date.now() - 14400000 },
    { title: '学习《零售管理》第2章', done: false, priority: 0, category: '学习', time: '20:00', createdAt: Date.now() - 18000000 },
    { title: '发布小红书新品内容', done: false, priority: 0, category: '副业', time: '21:00', createdAt: Date.now() - 21600000 },
    { title: '跑步30分钟', done: true, priority: 0, category: '生活', time: '07:00', createdAt: Date.now() - 25200000 }
  ],
  courses: [
    { title: '人力资源六级考证冲刺', instructor: '王教授', totalLessons: 60, currentLessons: 39, category: '人事专业', progress: 65, updatedAt: Date.now() },
    { title: '劳动法实务精讲', instructor: '李律师', totalLessons: 30, currentLessons: 12, category: '人事专业', progress: 40, updatedAt: Date.now() },
    { title: '超市经营管理实战', instructor: '张经理', totalLessons: 45, currentLessons: 20, category: '超市经营', progress: 44, updatedAt: Date.now() },
    { title: '内心能量修炼', instructor: '陈导师', totalLessons: 20, currentLessons: 8, category: '内心能量', progress: 40, updatedAt: Date.now() }
  ],
  books: [
    { title: '《人力资源管理》第15版', author: '加里·德斯勒', category: '人事专业', recommended: true },
    { title: '《零售管理精要》', author: '迈克尔·利维', category: '超市经营', recommended: true },
    { title: '《心流：最优体验心理学》', author: '米哈里·契克森米哈赖', category: '内心能量', recommended: true }
  ],
  studyRecords: [
    { date: todayStr(), duration: 90, category: '人事专业', createdAt: Date.now() },
    { date: todayStr(), duration: 60, category: '超市经营', createdAt: Date.now() - 3600000 },
    { date: new Date(Date.now() - 86400000).toISOString().slice(0, 10), duration: 120, category: '人事专业', createdAt: Date.now() - 86400000 }
  ],
  lifeRecords: [
    { date: todayStr(), type: '运动', content: '跑步30分钟', createdAt: Date.now() },
    { date: todayStr(), type: '饮食', content: '三餐规律，多喝水', createdAt: Date.now() - 7200000 }
  ],
  sideProjects: [
    { title: '小红书运营', category: '自媒体', progress: 60, createdAt: Date.now() },
    { title: '副业项目规划', category: '副业', progress: 30, createdAt: Date.now() - 86400000 }
  ]
}

const defaultApis = {
  tasksApi, coursesApi, booksApi, reviewsApi,
  studyRecordsApi, lifeRecordsApi, sideProjectsApi
}

// 24 小时内认为种子数据已就绪，跳过 6 次存在性检查（本地标记，按用户隔离）
const SEED_FLAG_PREFIX = 'mwa:seed:'
const SEED_TTL = 24 * 60 * 60 * 1000

async function getSeedFlagKey() {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    return session?.user?.id ? `${SEED_FLAG_PREFIX}${session.user.id}` : null
  } catch {
    return null
  }
}

function seedRecentlyDone(key) {
  if (!key || typeof window === 'undefined') return false
  try {
    const raw = window.localStorage.getItem(key)
    return Boolean(raw) && Date.now() - Number(raw) < SEED_TTL
  } catch {
    return false
  }
}

function markSeedDone(key) {
  if (!key || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, String(Date.now()))
  } catch { /* 存储不可用时静默降级 */ }
}

/**
 * 初始化种子数据。
 * 优化前：6 次存在性检查 + 28 次逐条写入，共 34 次串行网络往返（美东 RTT 约 8.5s）。
 * 优化后：检查全部并行（1 RTT），写入按表批量并行（1 RTT），共 2 次往返。
 * apis 参数仅用于性能基准测试注入 mock，线上使用默认 Supabase API。
 */
export async function initializeData(apis = defaultApis) {
  const {
    tasksApi: T, coursesApi: C, booksApi: B, reviewsApi: R,
    studyRecordsApi: S, lifeRecordsApi: L, sideProjectsApi: P
  } = apis
  try {
    const flagKey = await getSeedFlagKey()
    if (seedRecentlyDone(flagKey)) {
      console.log('✅ 种子数据已就绪（本地标记，跳过网络检查）')
      return
    }

    const today = todayStr()
    // 所有存在性检查互不依赖，一次并行发出
    const [
      existingCourses, existingTasks, existingReviews,
      existingStudyRecords, existingLifeRecords, existingSideProjects
    ] = await Promise.all([
      C.getAll(), T.getByDate(today), R.getAll(),
      S.getByDates([today]), L.getByDate(today), P.getAll()
    ])

    const isFirstInit = existingCourses.length === 0
    const writes = []

    if (isFirstInit) {
      console.log('🌱 开始初始化种子数据...')
      if (existingTasks.length === 0) {
        writes.push(T.addMany(SEED_DATA.tasks.map(task => ({ ...task, date: today }))))
      }
      writes.push(C.addMany([...SEED_DATA.courses, ...PHOTO_SEED]))
      writes.push(B.addMany(SEED_DATA.books))
      if (existingReviews.length === 0) {
        writes.push(R.upsertMany([
          { date: today, mood: 'happy', physical: 7.5, mental: 8.0, intellectual: 7.0, emotional: 8.5, completion: 43 },
          { date: new Date(Date.now() - 86400000).toISOString().slice(0, 10), mood: 'good', physical: 7.0, mental: 7.5, intellectual: 6.5, emotional: 8.0, completion: 90 }
        ]))
      }
      if (existingStudyRecords.length === 0) writes.push(S.addMany(SEED_DATA.studyRecords))
      if (existingLifeRecords.length === 0) writes.push(L.addMany(SEED_DATA.lifeRecords))
      if (existingSideProjects.length === 0) writes.push(P.addMany(SEED_DATA.sideProjects))
    } else {
      // 老用户增量补充：检查摄影课程是否已存在，缺失则一次性批量插入
      const existingTitles = new Set(existingCourses.map(c => c.title))
      const missingPhoto = PHOTO_SEED.filter(c => !existingTitles.has(c.title))
      if (missingPhoto.length > 0) {
        console.log(`📷 增量补充 ${missingPhoto.length} 门摄影课程`)
        writes.push(C.addMany(missingPhoto))
      }
    }

    await Promise.all(writes)
    markSeedDone(flagKey)
    if (writes.length) console.log(`✅ 种子数据就绪（${writes.length} 个批量请求）`)
    else console.log('✅ 数据库已有数据，跳过初始化')
  } catch (err) {
    console.error('❌ 种子数据初始化失败:', err.message)
  }
}
