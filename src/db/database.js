import { createClient } from '@supabase/supabase-js'
import { invalidateCache, clearCache } from '../hooks/asyncCache'

const SUPABASE_URL = 'https://cszkekdciqgimsvfgons.supabase.co'
const SUPABASE_ANON_KEY = 'sb_publishable_EgAro7H2v76ZHWTbzeN0vA_SToYDLgx'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
})

/**
 * 当前用户 ID 缓存：getSession() 在所有 API 调用里都会被执行一次，
 * 高频操作（种子初始化一次 30+ 次调用）会重复付出异步开销。
 * auth 状态变化时清空，避免切换账号后拿到旧 ID。
 */
let cachedUid = null
let pendingUid = null
let authEpoch = 0

supabase.auth.onAuthStateChange((event) => {
  authEpoch++
  cachedUid = null
  pendingUid = null
  // 账号切换不能复用上一个用户的数据缓存
  if (event === 'SIGNED_OUT') clearCache()
  else if (event === 'SIGNED_IN' || event === 'USER_UPDATED') invalidateCache()
})

/** 获取当前登录用户 ID（数据访问层内部使用） */
async function uid() {
  if (cachedUid) return cachedUid
  if (!pendingUid) {
    const epoch = authEpoch
    pendingUid = supabase.auth.getSession()
      .then(({ data: { session } }) => {
        if (!session?.user) throw new Error('未登录')
        // 登录态在查询期间切换时，不把旧用户 ID 写回缓存
        if (epoch === authEpoch) cachedUid = session.user.id
        return session.user.id
      })
      .finally(() => { pendingUid = null })
  }
  return pendingUid
}

export function todayStr() {
  const d = new Date()
  const tz = d.getTimezoneOffset() * 60000
  return new Date(d - tz).toISOString().slice(0, 10)
}

export function formatDateCN(dateStr) {
  const d = new Date(dateStr)
  const weekdays = ['日', '一', '二', '三', '四', '五', '六']
  return `${d.getMonth() + 1}月${d.getDate()}日 周${weekdays[d.getDay()]}`
}

export function formatDateShort(dateStr) {
  const d = new Date(dateStr)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

export function getWeekDates() {
  const now = new Date()
  const start = new Date(now)
  const day = now.getDay() || 7
  start.setDate(now.getDate() - day + 1)
  const dates = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const tz = d.getTimezoneOffset() * 60000
    dates.push(new Date(d - tz).toISOString().slice(0, 10))
  }
  return dates
}

export async function getStreakDays(records, field) {
  if (!records || records.length === 0) return 0
  const today = todayStr()
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  let streak = 0
  const dates = new Set(records.map(r => r[field]))
  if (!dates.has(today) && !dates.has(yesterday)) return 0
  let checkDate = dates.has(today) ? today : yesterday
  while (dates.has(checkDate)) {
    streak++
    const d = new Date(checkDate)
    d.setDate(d.getDate() - 1)
    checkDate = d.toISOString().slice(0, 10)
  }
  return streak
}

// camelCase → snake_case 字段名转换，避免 PostgREST 报错
function toDbRow(data) {
  if (!data || typeof data !== 'object') return data
  const row = {}
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue
    row[key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)] = value
  }
  return row
}

/** 给数据附加 user_id 后返回（用于 insert） */
async function withUid(data) {
  const userId = await uid()
  return { ...toDbRow(data), user_id: userId }
}

/**
 * 批量写入：N 条数据只走 1 次网络往返。
 * uid 只解析一次，字段统一转 snake_case，Any PostgREST 表都能复用。
 */
export async function insertMany(table, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return []
  const userId = await uid()
  const payload = rows.map(row => ({ ...toDbRow(row), user_id: userId }))
  const { data, error } = await supabase.from(table).insert(payload)
  if (error) throw error
  return data || []
}

/** 批量 upsert：按唯一约束一次写入多行 */
export async function upsertMany(table, rows, onConflict) {
  if (!Array.isArray(rows) || rows.length === 0) return []
  const userId = await uid()
  const payload = rows.map(row => ({ ...toDbRow(row), user_id: userId }))
  const { data, error } = await supabase.from(table).upsert(payload, { onConflict })
  if (error) throw error
  return data || []
}

// ─── Tasks ───
export const tasksApi = {
  async getByDate(date, category) {
    const userId = await uid()
    let q = supabase.from('tasks').select('*').eq('user_id', userId).eq('date', date)
    if (category && category !== 'all') q = q.eq('category', category)
    const { data, error } = await q.order('done', { ascending: true }).order('time', { ascending: true })
    if (error) throw error
    return data || []
  },
  async getAll({ status, category, priority, sortBy = 'created_at', sortOrder = 'desc' } = {}) {
    const userId = await uid()
    let q = supabase.from('tasks').select('*').eq('user_id', userId)
    if (status && status !== 'all') q = q.eq('status', status)
    if (category && category !== 'all') q = q.eq('category', category)
    if (priority !== undefined && priority !== null && priority !== 'all') q = q.eq('priority', priority)
    const { data, error } = await q.order(sortBy, { ascending: sortOrder === 'asc' }).limit(200)
    if (error) throw error
    return data || []
  },
  async getByDateRange(startDate, endDate) {
    const userId = await uid()
    const { data, error } = await supabase
      .from('tasks').select('*').eq('user_id', userId)
      .gte('date', startDate).lte('date', endDate)
      .order('date', { ascending: false }).order('priority', { ascending: false })
    if (error) throw error
    return data || []
  },
  async addMany(rows) {
    return insertMany('tasks', rows)
  },
  async add(data) {
    const row = await withUid({ ...data, updated_at: Date.now() })
    // status 与旧 done 布尔同步，保证首页/时间轴等旧消费方正常
    if (data.status != null) row.done = data.status === 'done'
    const { data: result, error } = await supabase.from('tasks').insert(row).select().single()
    if (error) throw error
    return result
  },
  async update(id, data) {
    const userId = await uid()
    const payload = { ...data, updated_at: Date.now() }
    if (data.status != null) payload.done = data.status === 'done'
    const { data: row, error } = await supabase.from('tasks')
      .update(payload).eq('id', id).eq('user_id', userId).select().single()
    if (error) throw error
    return row
  },
  async updateStatus(id, status) {
    return tasksApi.update(id, { status, done: status === 'done' })
  },
  async delete(id) {
    const userId = await uid()
    const { error } = await supabase.from('tasks').delete().eq('id', id).eq('user_id', userId)
    if (error) throw error
  }
}

// ─── Work Summaries ───
export const workSummariesApi = {
  async getByDate(date, type) {
    const userId = await uid()
    let q = supabase.from('work_summaries').select('*').eq('user_id', userId).eq('date', date)
    if (type) q = q.eq('type', type)
    const { data, error } = await q.order('created_at', { ascending: false }).limit(1)
    if (error) throw error
    return (data && data[0]) || null
  },
  async getByPeriod(startDate, endDate, type) {
    const userId = await uid()
    let q = supabase.from('work_summaries').select('*').eq('user_id', userId)
    if (type) q = q.eq('type', type)
    q = q.gte('date', startDate).lte('date', endDate)
    const { data, error } = await q.order('date', { ascending: false })
    if (error) throw error
    return data || []
  },
  async getAll({ type, limit = 50 } = {}) {
    const userId = await uid()
    let q = supabase.from('work_summaries').select('*').eq('user_id', userId)
    if (type) q = q.eq('type', type)
    const { data, error } = await q.order('date', { ascending: false }).limit(limit)
    if (error) throw error
    return data || []
  },
  async upsert(data) {
    const userId = await uid()
    const now = Date.now()
    const row = { ...data, user_id: userId, updated_at: now }
    if (!row.created_at) row.created_at = now
    // 按 (user_id, type, date) 唯一约束 upsert
    const { data: result, error } = await supabase
      .from('work_summaries')
      .upsert(row, { onConflict: 'user_id,type,date' })
      .select()
      .single()
    if (error) throw error
    return result
  },
  async delete(id) {
    const userId = await uid()
    const { error } = await supabase.from('work_summaries').delete().eq('id', id).eq('user_id', userId)
    if (error) throw error
  }
}

// ─── Courses ───
export const coursesApi = {
  async addMany(rows) {
    return insertMany('courses', rows)
  },
  async getAll(category) {
    const userId = await uid()
    let q = supabase.from('courses').select('*').eq('user_id', userId)
    if (category) q = q.eq('category', category)
    const { data, error } = await q.order('updated_at', { ascending: false })
    if (error) throw error
    return data || []
  },
  async add(data) {
    const row = await withUid(data)
    const { data: result, error } = await supabase.from('courses').insert(row).select().single()
    if (error) throw error
    return result
  },
  async update(id, data) {
    const userId = await uid()
    const { data: row, error } = await supabase.from('courses').update(data).eq('id', id).eq('user_id', userId).select().single()
    if (error) throw error
    return row
  },
  async delete(id) {
    const userId = await uid()
    const { error } = await supabase.from('courses').delete().eq('id', id).eq('user_id', userId)
    if (error) throw error
  }
}

// ─── Reviews ───
export const reviewsApi = {
  async upsertMany(rows) {
    return upsertMany('reviews', rows, 'user_id,date')
  },
  async getByDate(date) {
    const userId = await uid()
    const { data, error } = await supabase.from('reviews').select('*').eq('user_id', userId).eq('date', date)
    if (error) throw error
    return (data && data[0]) || null
  },
  async getAll() {
    const userId = await uid()
    const { data, error } = await supabase.from('reviews').select('*').eq('user_id', userId).order('date', { ascending: false }).limit(30)
    if (error) throw error
    return data || []
  },
  async upsert(data) {
    const userId = await uid()
    const row = { ...toDbRow(data), user_id: userId }
    const { data: result, error } = await supabase.from('reviews').upsert(row, { onConflict: 'user_id,date' }).select().single()
    if (error) throw error
    return result
  }
}

// ─── Study Records ───
export const studyRecordsApi = {
  async addMany(rows) {
    return insertMany('study_records', rows)
  },
  async getByDates(dates) {
    const userId = await uid()
    const { data, error } = await supabase.from('study_records').select('*').eq('user_id', userId).in('date', dates)
    if (error) throw error
    return data || []
  },
  async add(data) {
    const row = await withUid(data)
    const { data: result, error } = await supabase.from('study_records').insert(row).select().single()
    if (error) throw error
    return result
  }
}

// ─── Books ───
export const booksApi = {
  async addMany(rows) {
    return insertMany('books', rows)
  },
  async getAll(category) {
    const userId = await uid()
    let q = supabase.from('books').select('*').eq('user_id', userId)
    if (category) q = q.eq('category', category)
    const { data, error } = await q
    if (error) throw error
    return data || []
  },
  async add(data) {
    const row = await withUid(data)
    const { data: result, error } = await supabase.from('books').insert(row).select().single()
    if (error) throw error
    return result
  }
}

// ─── Life Records（日记·笔记）───
export const lifeRecordsApi = {
  async addMany(rows) {
    return insertMany('life_records', rows)
  },
  // 取当日笔记：置顶优先 → 创建时间倒序；默认不返回归档
  async getByDate(date, { includeArchived = false } = {}) {
    const userId = await uid()
    let q = supabase.from('life_records').select('*').eq('user_id', userId).eq('date', date)
    if (!includeArchived) q = q.eq('archived', false)
    const { data, error } = await q.order('pinned', { ascending: false }).order('created_at', { ascending: false })
    if (error) throw error
    return data || []
  },
  // 全局搜索：支持关键字 / 标签 / 心情 / 仅收藏
  async search({ keyword = '', tag = '', mood = '', favoritedOnly = false } = {}) {
    const userId = await uid()
    let q = supabase.from('life_records').select('*').eq('user_id', userId)
    if (keyword) q = q.ilike('content', `%${keyword}%`)
    if (tag) q = q.contains('tags', [tag])
    if (mood) q = q.eq('mood', mood)
    if (favoritedOnly) q = q.eq('favorited', true)
    const { data, error } = await q.order('date', { ascending: false }).order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return data || []
  },
  async add(data) {
    const row = await withUid(data)
    const { data: result, error } = await supabase.from('life_records').insert(row).select().single()
    if (error) throw error
    return result
  },
  async update(id, data) {
    const userId = await uid()
    const { data: row, error } = await supabase.from('life_records').update(toDbRow(data)).eq('id', id).eq('user_id', userId).select().single()
    if (error) throw error
    return row
  },
  async delete(id) {
    const userId = await uid()
    const { error } = await supabase.from('life_records').delete().eq('id', id).eq('user_id', userId)
    if (error) throw error
  },
  async togglePin(id, pinned) {
    return this.update(id, { pinned })
  },
  async toggleFavorite(id, favorited) {
    return this.update(id, { favorited })
  },
  async toggleArchive(id, archived) {
    return this.update(id, { archived })
  }
}

// ─── Daily Records（生活 · 每日记录）───
export const dailyRecordsApi = {
  // 取某一天记录（每用户每天唯一，返回单条或 null）
  async getByDate(date) {
    const userId = await uid()
    const { data, error } = await supabase
      .from('daily_records').select('*').eq('user_id', userId).eq('date', date)
      .maybeSingle()
    if (error) throw error
    return data || null
  },
  // 取某日期区间记录（升序，用于历史列表 / 周聚合）
  async getByRange(startDate, endDate) {
    const userId = await uid()
    const { data, error } = await supabase
      .from('daily_records').select('*').eq('user_id', userId)
      .gte('date', startDate).lte('date', endDate)
      .order('date', { ascending: true })
    if (error) throw error
    return data || []
  },
  // upsert：按 (user_id, date) 唯一约束，重复日期覆盖更新
  async upsert(data) {
    const userId = await uid()
    const now = Date.now()
    const row = { ...data, user_id: userId, updated_at: now }
    const { data: result, error } = await supabase
      .from('daily_records')
      .upsert(row, { onConflict: 'user_id,date' })
      .select()
      .single()
    if (error) throw error
    return result
  },
  async delete(id) {
    const userId = await uid()
    const { error } = await supabase.from('daily_records').delete().eq('id', id).eq('user_id', userId)
    if (error) throw error
  }
}

// ─── Weekly Reviews（生活 · 每周复盘）───
export const weeklyReviewsApi = {
  // 取某周复盘（week_start 为周一日期，单条或 null）
  async getByWeek(weekStart) {
    const userId = await uid()
    const { data, error } = await supabase
      .from('weekly_reviews').select('*').eq('user_id', userId).eq('week_start', weekStart)
      .maybeSingle()
    if (error) throw error
    return data || null
  },
  // 取历史周复盘（倒序）
  async getAll(limit = 30) {
    const userId = await uid()
    const { data, error } = await supabase
      .from('weekly_reviews').select('*').eq('user_id', userId)
      .order('week_start', { ascending: false }).limit(limit)
    if (error) throw error
    return data || []
  },
  // upsert：按 (user_id, week_start) 唯一约束
  async upsert(data) {
    const userId = await uid()
    const now = Date.now()
    const row = { ...data, user_id: userId, updated_at: now }
    if (!row.created_at) row.created_at = now
    const { data: result, error } = await supabase
      .from('weekly_reviews')
      .upsert(row, { onConflict: 'user_id,week_start' })
      .select()
      .single()
    if (error) throw error
    return result
  },
  async delete(id) {
    const userId = await uid()
    const { error } = await supabase.from('weekly_reviews').delete().eq('id', id).eq('user_id', userId)
    if (error) throw error
  }
}

// ─── Side Projects ───
export const sideProjectsApi = {
  async addMany(rows) {
    return insertMany('side_projects', rows)
  },
  async getAll() {
    const userId = await uid()
    const { data, error } = await supabase.from('side_projects').select('*').eq('user_id', userId).order('created_at', { ascending: false })
    if (error) throw error
    return data || []
  },
  async add(data) {
    const row = await withUid(data)
    const { data: result, error } = await supabase.from('side_projects').insert(row).select().single()
    if (error) throw error
    return result
  },
  async update(id, data) {
    const userId = await uid()
    const { data: row, error } = await supabase.from('side_projects').update(data).eq('id', id).eq('user_id', userId).select().single()
    if (error) throw error
    return row
  },
  async delete(id) {
    const userId = await uid()
    const { error } = await supabase.from('side_projects').delete().eq('id', id).eq('user_id', userId)
    if (error) throw error
  }
}

// ─── Medicine State ───
export const medicineStateApi = {
  async get() {
    const userId = await uid()
    const { data, error } = await supabase.from('medicine_state').select('*').eq('user_id', userId).maybeSingle()
    if (error) throw error
    return data || null
  },
  async upsert(data) {
    const userId = await uid()
    const row = { ...data, user_id: userId }
    const { data: result, error } = await supabase
      .from('medicine_state')
      .upsert(row, { onConflict: 'user_id' })
      .select()
      .single()
    if (error) throw error
    return result
  }
}

// ─── Medicine Checkins ───
export const medicineCheckinsApi = {
  async getAll() {
    const userId = await uid()
    const { data, error } = await supabase.from('medicine_checkins').select('*').eq('user_id', userId)
    if (error) throw error
    const map = {}
    for (const row of data || []) map[row.date] = { dose: row.dose, is_makeup: row.is_makeup || false, bottleNumber: row.bottle_number ?? null }
    return map
  },
  async add(date, dose, isMakeup = false, bottleNumber = null) {
    const userId = await uid()
    const { error } = await supabase.from('medicine_checkins').upsert(
      { date, dose, user_id: userId, is_makeup: isMakeup, bottle_number: bottleNumber },
      { onConflict: 'user_id,date' }
    )
    if (error) throw error
  },
  async remove(date) {
    const userId = await uid()
    const { error } = await supabase.from('medicine_checkins').delete().eq('date', date).eq('user_id', userId)
    if (error) throw error
  }
}

// ─── Medicine Bottles ───
export const medicineBottlesApi = {
  async getAll() {
    const userId = await uid()
    const { data, error } = await supabase.from('medicine_bottles').select('*').eq('user_id', userId).order('bottle_number', { ascending: true })
    if (error) throw error
    return (data || []).map(b => ({
      bottleNumber: b.bottle_number,
      startedAt: b.started_at,
      finishedAt: b.finished_at,
      totalPills: b.total_pills,
      remainingPills: b.remaining_pills ?? b.total_pills
    }))
  },
  async add(bottle) {
    const userId = await uid()
    const { error } = await supabase.from('medicine_bottles').insert({
      bottle_number: bottle.bottleNumber,
      started_at: bottle.startedAt,
      finished_at: bottle.finishedAt,
      total_pills: bottle.totalPills,
      remaining_pills: bottle.remainingPills ?? bottle.totalPills,
      user_id: userId
    })
    if (error) throw error
  },
  async updateRemaining(bottleNumber, remaining) {
    const userId = await uid()
    const { error } = await supabase
      .from('medicine_bottles')
      .update({ remaining_pills: remaining })
      .eq('bottle_number', bottleNumber)
      .eq('user_id', userId)
    if (error) throw error
  },
  async finish(bottleNumber) {
    const userId = await uid()
    const { error } = await supabase
      .from('medicine_bottles')
      .update({ finished_at: todayStr() })
      .eq('bottle_number', bottleNumber)
      .eq('user_id', userId)
      .is('finished_at', null)
    if (error) throw error
  }
}

// ─── Medicine Logs ───
export const medicineLogsApi = {
  async getAll() {
    const userId = await uid()
    const { data, error } = await supabase.from('medicine_logs').select('*').eq('user_id', userId).order('timestamp', { ascending: false }).limit(200)
    if (error) throw error
    return (data || []).map(l => ({
      id: String(l.id),
      date: l.date,
      action: l.action,
      note: l.note || '',
      timestamp: l.timestamp
    }))
  },
  async add(action, note = '') {
    const userId = await uid()
    const { error } = await supabase.from('medicine_logs').insert({
      date: todayStr(),
      action,
      note,
      timestamp: Date.now(),
      user_id: userId
    })
    if (error) throw error
  }
}

// ─── English Cards（英语单词卡 · FSRS 间隔重复）───
export const englishCardsApi = {
  async getByBook(book) {
    const userId = await uid()
    let q = supabase.from('english_cards').select('*').eq('user_id', userId)
    if (book) q = q.eq('book', book)
    const { data, error } = await q.order('created_at', { ascending: true })
    if (error) throw error
    return data || []
  },
  async getDue(book, now = Date.now()) {
    const userId = await uid()
    let q = supabase.from('english_cards').select('*').eq('user_id', userId).lte('due', now)
    if (book) q = q.eq('book', book)
    const { data, error } = await q.order('due', { ascending: true }).limit(100)
    if (error) throw error
    return data || []
  },
  async add(data) {
    const row = await withUid(data)
    const { data: result, error } = await supabase.from('english_cards').insert(row).select().single()
    if (error) throw error
    return result
  },
  async update(id, data) {
    const userId = await uid()
    const { data: row, error } = await supabase.from('english_cards').update(data).eq('id', id).eq('user_id', userId).select().single()
    if (error) throw error
    return row
  },
  async delete(id) {
    const userId = await uid()
    const { error } = await supabase.from('english_cards').delete().eq('id', id).eq('user_id', userId)
    if (error) throw error
  }
}

// ─── Cognition Entries（认知重塑 · 思考/感想条目）───
export const cognitionEntriesApi = {
  // 取历史条目（倒序，带分页）
  async getAll({ limit = 50, category } = {}) {
    const userId = await uid()
    let q = supabase.from('cognition_entries').select('*').eq('user_id', userId)
    if (category) q = q.eq('category', category)
    const { data, error } = await q.order('created_at', { ascending: false }).limit(limit)
    if (error) throw error
    return data || []
  },
  /**
   * 历史列表 + 反馈一次查询完成（原本需要 1 + N 次串行请求）。
   * 依赖 cognition_feedbacks.entry_id → cognition_entries.id 外键。
   */
  async getAllWithFeedback({ limit = 30 } = {}) {
    const userId = await uid()
    const { data, error } = await supabase
      .from('cognition_entries')
      .select('*, cognition_feedbacks!left(*)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) throw error
    return (data || []).map(entry => ({
      ...entry,
      feedback: Array.isArray(entry.cognition_feedbacks)
        ? entry.cognition_feedbacks[0] || null
        : entry.cognition_feedbacks || null
    }))
  },
  // 取单条（用于详情页）
  async getById(id) {
    const userId = await uid()
    const { data, error } = await supabase
      .from('cognition_entries').select('*').eq('user_id', userId).eq('id', id)
      .maybeSingle()
    if (error) throw error
    return data || null
  },
  // 新增
  async add(data) {
    const userId = await uid()
    const now = Date.now()
    const row = {
      ...toDbRow(data),
      user_id: userId,
      created_at: now,
      updated_at: now,
    }
    const { data: result, error } = await supabase
      .from('cognition_entries').insert(row).select().single()
    if (error) throw error
    return result
  },
  async update(id, data) {
    const userId = await uid()
    const { data: row, error } = await supabase
      .from('cognition_entries')
      .update({ ...toDbRow(data), updated_at: Date.now() })
      .eq('id', id).eq('user_id', userId).select().single()
    if (error) throw error
    return row
  },
  async delete(id) {
    const userId = await uid()
    const { error } = await supabase.from('cognition_entries').delete().eq('id', id).eq('user_id', userId)
    if (error) throw error
  }
}

// ─── Cognition Feedbacks（认知重塑 · AI/规则引擎反馈）───
export const cognitionFeedbacksApi = {
  // 根据 entry_id 取反馈（单条或 null）
  async getByEntryId(entryId) {
    const userId = await uid()
    const { data, error } = await supabase
      .from('cognition_feedbacks').select('*').eq('user_id', userId).eq('entry_id', entryId)
      .maybeSingle()
    if (error) throw error
    return data || null
  },
  // upsert：同一 entry_id 重新生成时覆盖
  async upsert(entryId, feedback) {
    const userId = await uid()
    const now = Date.now()
    const row = {
      entry_id: entryId,
      user_id: userId,
      biases: feedback.biases || [],
      evidence: feedback.evidence || { support: [], against: [] },
      perspectives: feedback.perspectives || [],
      reframe: feedback.reframe || '',
      challenges: feedback.challenges || [],
      summary: feedback.summary || '',
      score: feedback.score ?? 0,
      raw_analysis: feedback.rawAnalysis || '',
      created_at: now,
    }
    const { data: result, error } = await supabase
      .from('cognition_feedbacks')
      .upsert(row, { onConflict: 'entry_id' })
      .select()
      .single()
    if (error) throw error
    return result
  },
  // 取所有历史反馈（用于统计：最常见偏差、分数趋势）
  async getAll(limit = 100) {
    const userId = await uid()
    const { data, error } = await supabase
      .from('cognition_feedbacks').select('*, cognition_entries!inner(date, category)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) throw error
    return data || []
  }
}
