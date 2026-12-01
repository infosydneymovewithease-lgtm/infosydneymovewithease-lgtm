// 寄存结算 —— 唯一口径
//
// 2026-11-17。规则是老板和我当天下午聊定的，
// 完整版见桌面「迁喜系统升级-设计方案-v2-20261010/寄存计费规则-20261117.md」。
//
// 在这之前系统只算「入库日 → 出库日」这一段：
//   逾期一分钱不涨，提前取也不退。规则只写在注释里，代码不认识。
//
// ⚠️ 核心约定：【周】只是报价时对客户的说法，系统里一律按天记。
//    日价 = 周价 ÷ 7。这样提前取、超时取、逾期，一条公式走完，没有例外。

import { STORAGE_RATES, getStorageRates } from '../data/storageRates.js'

const DAY = 86400000
const d2 = n => Math.round(n * 100) / 100
const toDate = s => (s instanceof Date ? s : new Date(String(s) + 'T00:00:00'))
const days = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY)
// ⚠️ 不能用 toISOString() —— 它转 UTC，悉尼 +10/+11 小时会把日期退回前一天。
//    本地测试时「逾期 30 天」算出来只有 29 天的钱，就是这个。
//    这和之前计时、日报踩的时区坑是同一个形态。
const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (s, n) => {
  const t = toDate(s); t.setDate(t.getDate() + n)
  return fmt(t)
}

/** 宽限期：逾期头 30 天按原档价，不涨 */
export const GRACE_DAYS = 30

/** 某个档位下，这一单每天多少钱 */
function dailyRate(order, shortTerm) {
  const r = shortTerm ? STORAGE_RATES.short : STORAGE_RATES.long
  const weekly = (Number(order.boxes) || 0) * r.boxRate
              + (Number(order.furniture) || 0) * r.furRate
  return weekly / 7
}

// ── 中途取走几件（老板 2026-12-01 定）──────────────────────
//
// 规矩：「取走的件按当周算 —— 周一取也是一周的钱，周三、周六也一样。
//        这个周结束、下一周开始，减去取走的件。」
//        周 = 从【入库日】起每 7 天一周，不是自然周。
//
// ⚠️ 为什么要存成一条条的变更，不能直接改 boxes：
//    直接改的话，过去那几周的钱会跟着整单重算 ——
//    客人前三周放了 9 箱，取走 2 箱之后前三周变成按 7 箱算，账就被改写了。
//    这和 totalFee 那个脏字段是同一类错误：把「当时是多少」和「现在是多少」混成一个值。
//
// 数据形状（storage_orders.quantityChanges，jsonb 数组）：
//   [{ at: '2026-12-02', boxes: 7, furniture: 5, note: '客人取走2箱', by: 'phill' }]
//   at = 操作那天；boxes/furniture = 改【之后】的件数（不是差值）
//   生效周 = floor((at − 入库日) / 7) + 1   ← +1 就是「下一周才生效」

/** 第 n 周（从 0 开始）生效的件数 */
function 该周件数(order, n) {
  const 原始 = { boxes: Number(order?.boxes) || 0, furniture: Number(order?.furniture) || 0 }
  const 变更 = Array.isArray(order?.quantityChanges) ? order.quantityChanges : []
  if (!变更.length || !order?.moveInDate) return 原始
  let 当前 = 原始
  for (const c of [...变更].sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    const 过了几天 = days(order.moveInDate, c.at)
    const 生效周 = Math.floor(过了几天 / 7) + 1      // 下一周才生效
    if (生效周 <= n) 当前 = { boxes: Number(c.boxes) || 0, furniture: Number(c.furniture) || 0 }
  }
  return 当前
}

/**
 * 从入库日起，第 从天 到 到天 之间要收多少钱。按【周】分段，每周用那一周生效的件数。
 * @param 档位短期 这一单最终落在哪个档（档位只看总时长，不受件数变化影响）
 */
function 分段算钱(order, 从天, 到天, 档位短期) {
  if (到天 <= 从天) return 0
  const r = 档位短期 ? STORAGE_RATES.short : STORAGE_RATES.long
  let 合计 = 0
  for (let d = 从天; d < 到天; d++) {
    const q = 该周件数(order, Math.floor(d / 7))
    合计 += (q.boxes * r.boxRate + q.furniture * r.furRate) / 7
  }
  return Math.round(合计 * 100) / 100
}

/**
 * 结算一张寄存单。
 *
 * @param order        storage_orders 一行
 * @param settleDate   结算日 'YYYY-MM-DD'。⚠️ 可以改 ——
 *                     客户说周末付，就填周末那天，金额和新到期日跟着变
 * @param renewWeeks   这次要续几周（0 = 不续，只结算）
 *
 * @returns 明细。只算、只显示，【不写回数据库】——
 *          实际收多少还是老板谈，系统给的是「按规矩该是多少」。
 */
export function settleStorage(order, settleDate, renewWeeks = 0) {
  const inDate  = order?.moveInDate
  const dueDate = order?.moveOutDate
  if (!inDate || !dueDate) return null

  // 东西什么时候离开仓库：已取件就用实际日期，还在库里就算到结算日
  const endDate = order.actualMoveOutDate || settleDate

  // 续费后的最终到期日 —— 结算日既是欠款段的终点，也是续费段的起点
  const newDueDate = renewWeeks > 0 ? addDays(settleDate, renewWeeks * 7) : null

  // ⚠️ 2026-11-19 修：【逾期天数不参与档位判断】。
  //    老板：「预期 30 天内是宽限期没有什么费用变动，超过 1 个月就是按短期寄存费用算的」
  //
  //    原来这里写的是 days(inDate, newDueDate || endDate) —— 把逾期那段也算进了总时长，
  //    后果是客户一逾期就自动升进长期档、单价从 $5 降到 $4，
  //    连前面正常那段都跟着降价。实测 4 箱订 4 周逾期 45 天：
  //    应该补 $128.57，算出来只有 $95.43 —— 逾期的人反而少付 $33。
  //
  //    「两头都重算」说的是【主动续费】和【提前取件】，不是逾期：
  //      订 4 周续到 7 周   → 升长期价（客户多付了钱，该享受长期价）
  //      订 6 周第 4 周取走 → 掉回短期价（实际没住够，不该享受长期价）
  //      订 4 周拖了 76 天  → 还是短期客，拖再久也不升档
  const 预订天数 = Math.max(1, days(inDate, dueDate))
  const 实际天数 = Math.max(1, days(inDate, endDate))
  const 计档天数 = renewWeeks > 0
    ? 预订天数 + renewWeeks * 7              // 续费：预订 + 续的，中间逾期那段不算
    : Math.min(实际天数, 预订天数)            // 不续费：提前取按实际、逾期按预订（封顶）
  const { shortTerm } = getStorageRates(Math.max(1, Math.ceil(计档天数 / 7)))
  const rate      = dailyRate(order, shortTerm)
  const shortRate = dailyRate(order, true)   // 逾期第 2 个月起用这个

  // ── 分段 ────────────────────────────────────────────
  // 段A：入库 → min(结算/取件, 到期+30天)   按档位日价（含宽限期，价格一样所以合并）
  // 段B：到期+30天 → 结算/取件              按短期档日价（逾期罚价，一直滚）
  const graceEnd = addDays(dueDate, GRACE_DAYS)
  const aEnd = days(endDate, graceEnd) > 0 ? endDate : graceEnd
  const segA = Math.max(0, days(inDate, aEnd))
  const segB = Math.max(0, days(graceEnd, endDate))

  // ⚠️ 2026-12-01 改成【按周分段】算，因为件数中途可能变（客人取走几件）。
  //    没有变更记录时，分段算钱 和原来的 天数 × 日价 结果完全一样 ——
  //    所以这个改动对现有单子不会改变任何数字。
  const 第 = d => days(inDate, d)                    // 某天是入库后第几天
  const 正常与宽限 = 分段算钱(order, 0, 第(aEnd), shortTerm)
  const 逾期加价   = 分段算钱(order, 第(graceEnd), 第(endDate), true)   // 逾期段按短期档

  // 续费段
  const renewDays = newDueDate ? days(settleDate, newDueDate) : 0
  const 续费 = 分段算钱(order, 第(settleDate), 第(newDueDate || settleDate), shortTerm)

  // ⚠️ 2026-11-17 晚，老板定：【跨档不补物资差价】。
  //    「物资费用就不要补了，怎样算成本够的」
  //    客户订 6 周拿了免费纸箱、第 4 周就取走 —— 钱按短期重算，
  //    但物资不往回追。几十块的事，换客户少一次争执。
  //
  //    这一条省掉的不只是一段代码：本来要补的三个窟窿
  //    （后台建单加物资栏、加床垫套字段、师傅交单确认实际发放数量）
  //    现在都不再是阻塞项。胶带 $3 / 床垫套 $10 照常按使用收，
  //    那是单独卖的东西，和档位无关。

  // ── 已付：原报价（预订周数 × 当时档位周价）─────────
  // 预订天数在上面算档位时已经声明过，这里直接用
  const 预订周数 = Math.max(1, Math.ceil(预订天数 / 7))
  const r0 = getStorageRates(预订周数)
  const 已付 = d2(预订周数 * ((Number(order.boxes) || 0) * r0.boxRate
                           + (Number(order.furniture) || 0) * r0.furRate))

  // 掉档：订的是长期、实际只住到短期 —— 整单按短期价重算（页面要提示）
  const 原档 = getStorageRates(Math.max(1, Math.ceil(days(inDate, dueDate) / 7)))
  const 掉档 = !原档.shortTerm && shortTerm

  const 应收 = d2(正常与宽限 + 逾期加价 + 续费)
  const 差额 = d2(应收 - 已付)   // 正数 = 客户补，负数 = 退给客户

  return {
    档位: shortTerm ? '短期' : '长期',
    掉档,
    日价: d2(rate), 短期日价: d2(shortRate),
    逾期天数: Math.max(0, days(dueDate, endDate)),
    段: [
      segA > 0 && { 标签: segB > 0 ? '正常 + 宽限期' : '寄存', 从: inDate, 到: aEnd, 天: segA, 日价: d2(rate), 金额: 正常与宽限 },
      segB > 0 && { 标签: '逾期加价', 从: graceEnd, 到: endDate, 天: segB, 日价: d2(shortRate), 金额: 逾期加价 },
      renewDays > 0 && { 标签: `续 ${renewWeeks} 周`, 从: settleDate, 到: newDueDate, 天: renewDays, 日价: d2(rate), 金额: 续费 },
    ].filter(Boolean),
    已付, 应收, 差额,
    要补: 差额 > 0 ? 差额 : 0,
    要退: 差额 < 0 ? d2(-差额) : 0,
    新到期日: newDueDate,
    // 催客户用：晚一天多多少钱
    每天多收: d2(segB > 0 || days(dueDate, endDate) >= GRACE_DAYS ? shortRate : rate),
  }
}
