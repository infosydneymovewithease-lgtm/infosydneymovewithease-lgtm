// 客户要的物资 —— 常量和算法。界面在 components/MaterialsPicker.jsx
//
// 老板 2026-12-05：「客服建立订单的时候还是没有物资选项吗」
//                   「寄存客户我们是免费物资，但是也是客户说带多少就多少的，不说不带」
//
// ⚠️ 改之前的状况：NewOrder 有一套（搬家寄存共用，都显示价格），NewStorage 压根没有。
//    结果 11/01 以来 143 单只有 4 单填了物资（2%），寄存 18 单一条都没有（0%）。
export const EMPTY_MATERIALS = { boxes: 0, wrapItems: 0, mattressCovers: 0, packingItems: 0 }

export const MATERIAL_PRICES = { boxes: 5, wrapItems: 3, mattressCovers: 10, packingItems: 5 }

export const MATERIAL_ITEMS = [
  { key: 'boxes',          label: '纸箱',         unit: '个' },
  { key: 'wrapItems',      label: '胶带 / 打包膜', unit: '卷' },
  { key: 'mattressCovers', label: '床垫套',       unit: '个' },
  { key: 'packingItems',   label: '打包物品',     unit: '件' },
]

const n = v => Math.max(0, Number(v) || 0)

/** 有没有填东西 —— 别处判断「要不要显示」都用这个，省得四个字段到处抄 */
export function hasMaterials(m) {
  if (!m || typeof m !== 'object') return false
  return MATERIAL_ITEMS.some(i => n(m[i.key]) > 0)
}

/** 算钱。⚠️ 只有搬家单用 —— 寄存单的 totalFee 不含物资费 */
export function materialsCostOf(m) {
  return MATERIAL_ITEMS.reduce((s, i) => s + n(m?.[i.key]) * MATERIAL_PRICES[i.key], 0)
}

/** 「纸箱×10 胶带×2」这样一行 —— 师傅端、列表、汇总都用它 */
export function materialsText(m, sep = '　') {
  return MATERIAL_ITEMS.filter(i => n(m?.[i.key]) > 0)
    .map(i => `${i.label}×${n(m[i.key])}`).join(sep)
}

/** 把多单的物资加起来 —— 师傅端「明天要带的物资」用 */
export function sumMaterials(list) {
  const out = { ...EMPTY_MATERIALS }
  for (const m of list || []) for (const i of MATERIAL_ITEMS) out[i.key] += n(m?.[i.key])
  return out
}

/**
 * 师傅出车要带的物资 —— 按天分组（今天、明天）
 *
 * ⚠️ 抽成纯函数不是为了好看，是为了【能测】。
 *    放在组件里只能靠"碰巧没出现"判断对错，那不叫验证。
 *
 * ⚠️ 寄存单的「做完了」不看 status —— 它是 寄存中/已收定金 那一套，
 *    看 workerStatus === 'done'。拿 status 判断会把已经送完的单还挂在首页上。
 *
 * @param orders   搬家单
 * @param storages 寄存单
 * @param todayStr 悉尼今天 YYYY-MM-DD
 * @param addDay   (dateStr, n) => dateStr，由调用方给（组件用 dayjs，测试用自己的）
 */
export function 出车带货(orders, storages, todayStr, addDay) {
  const 没做完 = o => o.是寄存
    ? o.workerStatus !== 'done' && o.status !== '已取消'
    : !['已完成', '已取消'].includes(o.status)

  const 全部 = [
    ...(orders   || []).map(o => ({ ...o, 是寄存: false })),
    ...(storages || []).map(o => ({ ...o, 是寄存: true  })),
  ]

  return [0, 1].map(k => {
    const date = addDay(todayStr, k)
    const list = 全部.filter(o =>
      o.date === date && 没做完(o) && hasMaterials(o.requestedMaterials))
    return {
      date,
      label: k === 0 ? '今天' : '明天',
      orders: list,
      total: sumMaterials(list.map(o => o.requestedMaterials)),
    }
  }).filter(d => d.orders.length > 0)
}
