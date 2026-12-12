/**
 * 用药提醒模块 - 持久化层（Supabase）
 *
 * 数据表：
 *   - medicine_state:    当前药瓶状态（单行，id=1）
 *   - medicine_checkins: 打卡日集合 { date, dose }
 *   - medicine_bottles:  历史瓶次记录
 *   - medicine_logs:     操作日志
 *
 * 所有读操作返回 Promise，所有写入均通过 Supabase API。
 * 业务逻辑（streak/finishDate/lowSupply）保持纯函数，供组件直接调用。
 */

import {
  medicineStateApi,
  medicineCheckinsApi,
  medicineBottlesApi,
  medicineLogsApi
} from './database'

const STANDARD_BOTTLE_SIZE = 30

const DEFAULT_STATE = {
  bottleNumber: 1,
  remainingPills: STANDARD_BOTTLE_SIZE,
  pillsPerBottle: STANDARD_BOTTLE_SIZE,
  dailyDose: 1,
  reminderTime: '09:00',
  lowThreshold: 5,
  createdAt: Date.now()
}

// ─── 日期工具 ───

function todayStr() {
  const d = new Date()
  const tz = d.getTimezoneOffset() * 60000
  return new Date(d - tz).toISOString().slice(0, 10)
}

function dateOffsetStr(daysOffset, fromStr) {
  const base = fromStr ? new Date(fromStr) : new Date()
  if (daysOffset) base.setDate(base.getDate() + daysOffset)
  const tz = base.getTimezoneOffset() * 60000
  return new Date(base - tz).toISOString().slice(0, 10)
}

function clampInt(val, min, max, fallback) {
  const n = Math.floor(Number(val))
  if (Number.isNaN(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

// ─── State 读写 ───

export async function getState() {
  const saved = await medicineStateApi.get()
  if (!saved) return { ...DEFAULT_STATE }
  const merged = {
    bottleNumber: saved.bottle_number ?? DEFAULT_STATE.bottleNumber,
    remainingPills: saved.remaining_pills ?? DEFAULT_STATE.remainingPills,
    pillsPerBottle: saved.pills_per_bottle ?? DEFAULT_STATE.pillsPerBottle,
    dailyDose: saved.daily_dose ?? DEFAULT_STATE.dailyDose,
    reminderTime: saved.reminder_time ?? DEFAULT_STATE.reminderTime,
    lowThreshold: saved.low_threshold ?? DEFAULT_STATE.lowThreshold,
    createdAt: saved.created_at ?? DEFAULT_STATE.createdAt
  }
  merged.bottleNumber = clampInt(merged.bottleNumber, 1, 9999, 1)
  merged.remainingPills = clampInt(merged.remainingPills, 0, 9999, 0)
  merged.pillsPerBottle = clampInt(merged.pillsPerBottle, 1, 9999, STANDARD_BOTTLE_SIZE)
  merged.dailyDose = clampInt(merged.dailyDose, 1, 99, 1)
  merged.lowThreshold = clampInt(merged.lowThreshold, 0, 9999, 5)
  if (!merged.reminderTime) merged.reminderTime = '09:00'
  return merged
}

// 传入 base 时跳过一次 getState() 往返（调用方通常已经加载过 state）
async function saveState(patch, base = null) {
  const current = base || await getState()
  const next = { ...current, ...patch }
  await medicineStateApi.upsert({
    bottle_number: next.bottleNumber,
    remaining_pills: next.remainingPills,
    pills_per_bottle: next.pillsPerBottle,
    daily_dose: next.dailyDose,
    reminder_time: next.reminderTime,
    low_threshold: next.lowThreshold,
    created_at: next.createdAt
  })
  return next
}

// ─── Checkins 打卡记录 ───

export async function getCheckins() {
  return medicineCheckinsApi.getAll()
}

export async function isCheckedToday() {
  const checkins = await getCheckins()
  return Boolean(checkins[todayStr()])
}

/**
 * 计算连续打卡天数（纯函数，供组件从已加载的 checkins 计算）
 */
export function computeStreak(checkins) {
  if (!checkins) return 0
  const today = todayStr()
  const yesterday = dateOffsetStr(-1)
  let cursor = checkins[today] ? today : checkins[yesterday] ? yesterday : null
  if (!cursor) return 0
  let streak = 0
  while (checkins[cursor]) {
    streak++
    cursor = dateOffsetStr(-1, cursor)
  }
  return streak
}

export async function getStreak() {
  const checkins = await getCheckins()
  return computeStreak(checkins)
}

export async function getTotalCheckinDays() {
  const checkins = await getCheckins()
  return Object.keys(checkins).length
}

// ─── Logs 操作日志 ───

export async function getLogs() {
  return medicineLogsApi.getAll()
}

async function pushLog(action, note = '') {
  await medicineLogsApi.add(action, note)
}

// ─── Bottles 瓶次历史 ───

export async function getBottles() {
  return medicineBottlesApi.getAll()
}

async function startBottleRecord(bottleNumber, totalPills, knownBottles = null) {
  const bottles = knownBottles || await getBottles()
  if (!bottles.find(b => b.bottleNumber === bottleNumber)) {
    await medicineBottlesApi.add({
      bottleNumber,
      startedAt: todayStr(),
      finishedAt: null,
      totalPills
    })
  }
}

async function finishBottleRecord(bottleNumber) {
  await medicineBottlesApi.finish(bottleNumber)
}

// ─── 业务操作 ───

/**
 * 通用打卡：今日打卡、补打卡、指定瓶打卡共用同一套逻辑。
 * - 不允许对未来日期打卡
 * - 同一日期不可重复打卡（medicine_checkins 以 user_id+date 唯一约束）
 * - 从目标瓶（默认当前打卡瓶）扣减当日剂量，并同步瓶记录余量
 */
async function performCheckin(date, { makeup = false, bottleNumber } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, reason: '日期格式不正确' }
  }
  const today = todayStr()
  if (date > today) {
    return { ok: false, reason: makeup ? '不能对未来日期补打卡' : '不能对未来日期打卡' }
  }
  // 三项读取互不依赖：3 次串行 RTT → 1 次并行往返
  const [checkins, state, bottles] = await Promise.all([
    getCheckins(), getState(), getBottles()
  ])
  if (checkins[date]) {
    return { ok: false, reason: makeup ? '该日期已打卡' : '今日已打卡' }
  }
  const targetNo = bottleNumber ?? state.bottleNumber
  const target = bottles.find(b => b.bottleNumber === targetNo)
  if (!target) return { ok: false, reason: '找不到该药瓶' }
  if (target.finishedAt) return { ok: false, reason: '该药瓶已吃完，无法打卡' }

  const newRemaining = Math.max(0, target.remainingPills - state.dailyDose)
  const note = `第${targetNo}瓶打卡，剩余${newRemaining}颗`
  // 四个独立写并行（checkin + 瓶余量 + 状态 + 日志），状态无需再次读取
  const writes = [
    medicineCheckinsApi.add(date, state.dailyDose, makeup, targetNo),
    medicineBottlesApi.updateRemaining(targetNo, newRemaining),
    pushLog(makeup ? 'makeup_checkin' : 'checkin', makeup ? `补打卡 ${date}，${note}` : note)
  ]
  if (targetNo === state.bottleNumber) {
    writes.push(saveState({ remainingPills: newRemaining }, state))
  }
  await Promise.all(writes)
  const next = targetNo === state.bottleNumber
    ? { ...state, remainingPills: newRemaining }
    : state
  return { ok: true, state: next, date }
}

/** 今日打卡（对当前打卡瓶打卡） */
export async function checkinToday() {
  return performCheckin(todayStr())
}

/** 补打卡：为过去某天补记一次打卡，默认扣当前打卡瓶余量 */
export async function makeupCheckin(date) {
  return performCheckin(date, { makeup: true })
}

/** 取消今日打卡：恢复剂量到该打卡记录所属药瓶 */
export async function uncheckinToday() {
  const today = todayStr()
  const [checkins, state, bottles] = await Promise.all([
    getCheckins(), getState(), getBottles()
  ])
  const rec = checkins[today]
  if (!rec) return { ok: false, reason: '今日未打卡' }
  const dose = rec.dose || state.dailyDose
  const targetNo = rec.bottleNumber ?? state.bottleNumber
  const target = bottles.find(b => b.bottleNumber === targetNo)
  const restored = Math.min(9999, (target?.remainingPills ?? state.remainingPills) + dose)
  const writes = [
    medicineCheckinsApi.remove(today),
    medicineBottlesApi.updateRemaining(targetNo, restored),
    pushLog('uncheckin', `取消今日打卡（第${targetNo}瓶）`)
  ]
  if (targetNo === state.bottleNumber) {
    writes.push(saveState({ remainingPills: restored }, state))
  }
  await Promise.all(writes)
  return {
    ok: true,
    state: targetNo === state.bottleNumber ? { ...state, remainingPills: restored } : state
  }
}

/** 修改药瓶余量（非负校验），同步当前打卡瓶记录 */
export async function setRemainingPills(count) {
  const n = clampInt(count, 0, 9999, 0)
  const state = await getState()
  await Promise.all([
    saveState({ remainingPills: n }, state),
    medicineBottlesApi.updateRemaining(state.bottleNumber, n),
    pushLog('quantity_update', `第${state.bottleNumber}瓶余量修改为${n}颗`)
  ])
  return { ...state, remainingPills: n }
}

/** 手动修改瓶号（≥1 校验） */
export async function setBottleNumber(num) {
  const n = clampInt(num, 1, 9999, 1)
  const state = await getState()
  await Promise.all([
    saveState({ bottleNumber: n }, state),
    pushLog('bottle_change', `切换至第${n}瓶`)
  ])
  return { ...state, bottleNumber: n }
}

/**
 * 开新瓶：不强制吃完旧瓶即可开设新瓶，新瓶设为当前打卡瓶。
 * - 旧瓶若余量为 0（已吃完）将其标记完成
 * - 旧瓶若仍有余量则保留为进行中，可在打卡时切换回来
 * - 新瓶余量 = 单瓶标准颗数
 */
export async function openNewBottle() {
  const [state, bottles] = await Promise.all([getState(), getBottles()])
  const oldBottle = bottles.find(b => b.bottleNumber === state.bottleNumber)
  const oldFinished = (oldBottle?.remainingPills ?? state.remainingPills) <= 0
  const newNo = Math.max(0, ...bottles.map(b => b.bottleNumber)) + 1
  // 旧瓶回写/完结、新瓶建行、状态切换、日志之间互不依赖，一次并行发出
  const writes = [
    medicineBottlesApi.updateRemaining(state.bottleNumber, state.remainingPills),
    medicineBottlesApi.add({
      bottleNumber: newNo,
      startedAt: todayStr(),
      finishedAt: null,
      totalPills: state.pillsPerBottle,
      remainingPills: state.pillsPerBottle
    }),
    saveState({ bottleNumber: newNo, remainingPills: state.pillsPerBottle }, state),
    pushLog('bottle_open', oldFinished
      ? `第${state.bottleNumber}瓶吃完，开启第${newNo}瓶`
      : `第${state.bottleNumber}瓶剩余${oldBottle?.remainingPills ?? state.remainingPills}颗，开启第${newNo}瓶`)
  ]
  if (oldFinished && oldBottle && !oldBottle.finishedAt) {
    writes.push(finishBottleRecord(state.bottleNumber))
  }
  await Promise.all(writes)
  return { ...state, bottleNumber: newNo, remainingPills: state.pillsPerBottle }
}

/** 切换当前打卡瓶：把当前瓶余量写回记录，再切到目标瓶（仅允许进行中的瓶） */
export async function switchActiveBottle(bottleNumber) {
  const n = clampInt(bottleNumber, 1, 9999, 1)
  const [state, bottles] = await Promise.all([getState(), getBottles()])
  const target = bottles.find(b => b.bottleNumber === n)
  if (!target) return { ok: false, reason: '找不到该药瓶' }
  if (target.finishedAt) return { ok: false, reason: '该药瓶已吃完，不可切换打卡' }
  await Promise.all([
    saveState({ bottleNumber: n, remainingPills: target.remainingPills }, state),
    medicineBottlesApi.updateRemaining(state.bottleNumber, state.remainingPills),
    pushLog('bottle_switch', `切换打卡至第${n}瓶（剩余${target.remainingPills}颗）`)
  ])
  return {
    ok: true,
    state: { ...state, bottleNumber: n, remainingPills: target.remainingPills }
  }
}

/** 更新设置（含字段校验） */
export async function updateSettings(patch) {
  const clean = { ...patch }
  if (clean.pillsPerBottle !== undefined) clean.pillsPerBottle = clampInt(clean.pillsPerBottle, 1, 9999, STANDARD_BOTTLE_SIZE)
  if (clean.dailyDose !== undefined) clean.dailyDose = clampInt(clean.dailyDose, 1, 99, 1)
  if (clean.lowThreshold !== undefined) clean.lowThreshold = clampInt(clean.lowThreshold, 0, 9999, 5)
  if (clean.bottleNumber !== undefined) clean.bottleNumber = clampInt(clean.bottleNumber, 1, 9999, 1)
  if (clean.remainingPills !== undefined) clean.remainingPills = clampInt(clean.remainingPills, 0, 9999, 0)
  const state = await getState()
  await Promise.all([
    saveState(clean, state),
    pushLog('settings_update', '更新用药设置')
  ])
  return { ...state, ...clean }
}

/** 预估吃完日期（纯函数，需传入 checkedToday 状态）
 *  已打卡今日：剩余药片从明天起算，偏移 = days
 *  未打卡今日：今日含在消耗周期内，偏移 = days - 1
 */
export function estimateFinishDate(state, checkedToday) {
  const dose = state?.dailyDose || 1
  if (!state || state.remainingPills <= 0) return null
  const days = Math.ceil(state.remainingPills / dose)
  const offset = checkedToday ? days : days - 1
  return dateOffsetStr(offset)
}

/** 是否低量（余量 ≤ 阈值） */
export function isLowSupply(state) {
  const s = state || {}
  return s.remainingPills <= (s.lowThreshold ?? 0)
}

/** 初始化：首次进入补一条当前瓶记录 + 初始化状态行 */
export async function initMedicine() {
  // getState 内部已查询 medicine_state，原本又查一次，这里并行复用结果
  const [state, exists, bottles] = await Promise.all([
    getState(), medicineStateApi.get(), getBottles()
  ])
  const writes = []
  // 如果 state 表为空，插入默认行
  if (!exists) {
    writes.push(medicineStateApi.upsert({
      bottle_number: state.bottleNumber,
      remaining_pills: state.remainingPills,
      pills_per_bottle: state.pillsPerBottle,
      daily_dose: state.dailyDose,
      reminder_time: state.reminderTime,
      low_threshold: state.lowThreshold,
      created_at: state.createdAt
    }))
  }
  // 首次进入补一条当前瓶记录
  if (bottles.length === 0) {
    writes.push(startBottleRecord(state.bottleNumber, state.pillsPerBottle, bottles))
  }
  await Promise.all(writes)
  return state
}

/**
 * 导出全部用药数据为可序列化对象
 * 包含：state（当前状态）/ checkins（打卡记录）/ bottles（瓶次历史）/ logs（操作日志）
 * 同时附带元信息（导出时间、版本号），便于后续做导入或迁移
 */
export async function exportData() {
  const [state, checkins, bottles, logs] = await Promise.all([
    getState(),
    getCheckins(),
    getBottles(),
    getLogs()
  ])
  return {
    meta: {
      module: 'medicine',
      version: 1,
      exportedAt: new Date().toISOString()
    },
    state,
    checkins,
    bottles,
    logs
  }
}

export { STANDARD_BOTTLE_SIZE }
