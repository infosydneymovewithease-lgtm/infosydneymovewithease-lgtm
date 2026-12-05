import { sydneyToday } from '../utils/date.js'

// NSW 公共假期
//
// ⚠️ 2026-12-05 全表重做。改之前的问题，每一条都会让师傅在该当心的那天收不到提醒：
//
//   ① 只写到 2026 年 —— 2027-01-01 起 getTodayHoliday() 永远返回 null，
//      假期卡【静默消失】，没有任何报错。元旦、澳大利亚日全都不提醒。
//   ② 缺 2026-04-27 和 2026-12-28 两个补假日。
//      Anzac Day 和 Boxing Day 今年都落在周六，NSW 的规矩是
//      【原日和补假日都算】，不是二选一。12-28 那天是真的公共假期。
//   ③ Bank Holiday 当成了普通公共假期 —— 它只适用银行和部分金融机构，
//      council 停车按平日算。那天弹「罚款双倍」是【错误警告】，
//      错误警告比没有警告更糟：师傅会学会不信这个提示。
//
// ⚠️ 数据源：NSW 官方 https://www.nsw.gov.au/about-nsw/public-holidays
//    （2026-12-05 逐条抓下来核对过。date.nager.at 那个源【不能用】——
//      它缺 2026-04-25、2026-08-03、2026-12-26 三条。）
//
// ⚠️ 为什么写死而不是每次去抓：假期一年才变一次，抓 HTML 页面结构一变就碎。
//    代价是要手动更新 —— 所以下面有 COVERS_UNTIL 和 isHolidayTableStale()，
//    过期了会在师傅端显出来，不会再像这次一样【悄无声息地失效】。

/** 表覆盖到哪一年（含）。加新年份记得改这里 */
export const COVERS_UNTIL = 2027

export const NSW_HOLIDAYS = [
  // ── 2026 ──
  { date: '2026-01-01', name: '元旦 New Year\'s Day' },
  { date: '2026-01-26', name: '澳大利亚日 Australia Day' },
  { date: '2026-04-03', name: '耶稣受难日 Good Friday' },
  { date: '2026-04-04', name: '复活节周六 Easter Saturday' },
  { date: '2026-04-05', name: '复活节 Easter Sunday' },
  { date: '2026-04-06', name: '复活节周一 Easter Monday' },
  { date: '2026-04-25', name: '澳新军团日 Anzac Day' },
  { date: '2026-04-27', name: '澳新军团日补假 Anzac Day (Additional)' },
  { date: '2026-06-08', name: '国王诞辰 King\'s Birthday' },
  { date: '2026-08-03', name: '银行假日 Bank Holiday', bankOnly: true },
  { date: '2026-10-05', name: '劳工节 Labour Day' },
  { date: '2026-12-25', name: '圣诞节 Christmas Day' },
  { date: '2026-12-26', name: '节礼日 Boxing Day' },
  { date: '2026-12-28', name: '节礼日补假 Boxing Day (Additional)' },
  // ── 2027 ──
  { date: '2027-01-01', name: '元旦 New Year\'s Day' },
  { date: '2027-01-26', name: '澳大利亚日 Australia Day' },
  { date: '2027-03-26', name: '耶稣受难日 Good Friday' },
  { date: '2027-03-27', name: '复活节周六 Easter Saturday' },
  { date: '2027-03-28', name: '复活节 Easter Sunday' },
  { date: '2027-03-29', name: '复活节周一 Easter Monday' },
  { date: '2027-04-25', name: '澳新军团日 Anzac Day' },
  { date: '2027-04-26', name: '澳新军团日补假 Anzac Day (Additional)' },
  { date: '2027-06-14', name: '国王诞辰 King\'s Birthday' },
  { date: '2027-08-02', name: '银行假日 Bank Holiday', bankOnly: true },
  { date: '2027-10-04', name: '劳工节 Labour Day' },
  { date: '2027-12-25', name: '圣诞节 Christmas Day' },
  { date: '2027-12-26', name: '节礼日 Boxing Day' },
  { date: '2027-12-27', name: '圣诞节补假 Christmas Day (Additional)' },
  { date: '2027-12-28', name: '节礼日补假 Boxing Day (Additional)' },
]

/** 老名字留着，有别处在用 */
export const NSW_HOLIDAYS_2026 = NSW_HOLIDAYS.filter(h => h.date.startsWith('2026'))

export function getTodayHoliday() {
  return NSW_HOLIDAYS.find(h => h.date === sydneyToday()) || null
}

/** 接下来 n 天里的假期（含今天），按日期排 */
export function getUpcomingHolidays(days = 14) {
  const today = sydneyToday()
  const end = new Date(today + 'T00:00')
  end.setDate(end.getDate() + days)
  const endStr = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`
  return NSW_HOLIDAYS.filter(h => h.date >= today && h.date <= endStr)
}

/**
 * 表是不是该更新了。
 * ⚠️ 这个函数存在的唯一理由：上一版只写到 2026，过期之后【悄无声息地】
 *    什么都不提醒，没人会发现。提前半年开始喊。
 */
export function isHolidayTableStale() {
  const t = sydneyToday()
  const 年 = Number(t.slice(0, 4))
  const 月 = Number(t.slice(5, 7))
  if (年 > COVERS_UNTIL) return { stale: true, urgent: true, until: COVERS_UNTIL }
  if (年 === COVERS_UNTIL && 月 >= 7) return { stale: true, urgent: false, until: COVERS_UNTIL }
  return { stale: false, until: COVERS_UNTIL }
}
