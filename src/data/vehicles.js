// 面包车返程费固定优惠（客户实付 = returnFee - VAN_PROMO_DISCOUNT）
export const VAN_PROMO_DISCOUNT = 10

export const VEHICLES = {
  '面包车':   { label: '面包车 (1人)',   hourlyRate: 60,  minHours: 1, returnFee: 60,  overtimeHalf: 30,   people: 1 },
  '卡车单人': { label: '卡车单人 (1人)', hourlyRate: 80,  minHours: 1, returnFee: 80,  overtimeHalf: 40,   people: 1 },
  '小卡车':   { label: '小卡车 (2人)',   hourlyRate: 110, minHours: 2, returnFee: 110, overtimeHalf: 55,   people: 2 },
  '小卡三人': { label: '小卡车 (3人)',   hourlyRate: 160, minHours: 2, returnFee: 160, overtimeHalf: 80,   people: 3 },
  '大卡车':   { label: '大卡车 (2人)',   hourlyRate: 120, minHours: 2, returnFee: 120, overtimeHalf: 60,   people: 2 },
  '大卡三人': { label: '大卡车 (3人)',   hourlyRate: 165, minHours: 2, returnFee: 165, overtimeHalf: 82.5, people: 3 },
  // ⚠️ 2026-12-06 老板：双卡车实际有【两种组合】，价格不一样。
  //    「大卡车加小卡每小时加 10 刀，小卡加小卡 220」
  //    原来只有一个 '双卡车' $220，分不出组合 —— 用大卡+小卡的单每小时少收 $10。
  //    ⚠️ key '双卡车' 不能改：历史订单的 vehicle 字段存着它，改了对不上。
  //       所以沿用它表示「小卡+小卡」，新增 '大卡小卡' 表示另一种。
  '双卡车':   { label: '双卡车·小卡+小卡 (4人)', hourlyRate: 220, minHours: 2, returnFee: 220, overtimeHalf: 110, people: 4 },
  '大卡小卡': { label: '双卡车·大卡+小卡 (4人)', hourlyRate: 230, minHours: 2, returnFee: 230, overtimeHalf: 115, people: 4 },
}

// 楼梯费：每层每次一次性收费
export const STAIRS_FEE = { 1: 10, 2: 20, 3: 30, 4: 40 }

// 重物费选项
export const HEAVY_ITEMS = [
  { id: 'fridge_lift',   name: '双开门冰箱（有电梯）', fixed: 50 },
  { id: 'fridge_stairs', name: '双开门冰箱（无电梯）', fixed: 100 },
  { id: 'piano',         name: '立式钢琴',             fixed: null, min: 240, max: 300 },
  { id: 'marble',        name: '大理石',               fixed: null, min: 60,  max: 90  },
]
