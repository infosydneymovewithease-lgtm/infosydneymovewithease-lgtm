// 客户要的物资 —— 搬家和寄存共用这一个
//
// 老板 2026-12-05：「客服建立订单的时候还是没有物资选项吗」
//                   「寄存客户我们是免费物资，但是也是客户说带多少就多少的，不说不带」
//
// ⚠️ 为什么要统一：改之前有两套
//    · NewOrder 的 MaterialRow —— 搬家和寄存共用，但【都显示价格】
//    · NewStorage —— 压根没有物资区块
//    结果：11/01 以来 143 单只有 4 单填了物资（2%），寄存 18 单一条都没有（0%）。
//
// ⚠️ 寄存为什么必须不显示价格：
//    寄存单的 totalFee 只算寄存费，物资费【没进去】—— 代码上本来就不多收。
//    但客服看到的是「纸箱 $5」。要给长期客户填 10 个纸箱，
//    她得先确信这不会多收客人 $50。不确定的时候最安全的做法就是不填。
//    这大概就是 0% 的另一半原因。所以寄存这边如实写「免费」。
import { FREE_SUPPLIES_LABEL, SUPPLIES_NOTICE } from '../data/storageRates'

import { EMPTY_MATERIALS, MATERIAL_PRICES, MATERIAL_ITEMS, materialsCostOf } from '../utils/materials'

const n = v => Math.max(0, Number(v) || 0)

/**
 * @param value    { boxes, wrapItems, mattressCovers, packingItems }
 * @param onChange 整个对象回传
 * @param mode     'paid'（搬家，显示单价和小计）｜ 'storage'（寄存，不显示价格）
 * @param weeks    寄存周数，用来判断够不够免费档。只在 storage 模式下看
 * @param disabled 只读
 */
export default function MaterialsPicker({ value, onChange, mode = 'paid', weeks = 0, disabled = false }) {
  const v = { ...EMPTY_MATERIALS, ...(value || {}) }
  const set = (k, x) => onChange({ ...v, [k]: Math.max(0, Number(x) || 0) })
  const 寄存 = mode === 'storage'
  const 够免费 = 寄存 && Number(weeks) >= 5
  const cost = materialsCostOf(v)

  return (
    <div>
      {寄存 && (
        <p className={`text-xs rounded-xl px-3 py-2 mb-2.5 leading-relaxed ${
          够免费 ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
          {够免费
            ? <>🎁 长期客户（≥5 周）<b>{FREE_SUPPLIES_LABEL} 免费</b> —— {SUPPLIES_NOTICE}</>
            : <>这单 {Number(weeks) || 0} 周，不到 5 周，<b>物资不免费</b> —— 师傅当天现场收，在交单表上填。</>}
          <br />
          <span className="opacity-80">客人说要多少就填多少，<b>没说就别填</b> —— 填了师傅就会带过去。</span>
        </p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {MATERIAL_ITEMS.map(i => (
          <div key={i.key} className="bg-gray-50 rounded-xl p-3 text-center">
            <p className="text-xs text-gray-500 mb-1 leading-tight">{i.label}</p>
            <p className="text-xs text-gray-400 mb-2">
              {寄存 ? (够免费 ? '免费' : `$${MATERIAL_PRICES[i.key]}/${i.unit}`)
                    : `$${MATERIAL_PRICES[i.key]}/${i.unit}`}
            </p>
            <div className="flex items-center justify-center gap-2">
              <button type="button" disabled={disabled} onClick={() => set(i.key, n(v[i.key]) - 1)}
                className="w-7 h-7 rounded-full bg-gray-200 text-gray-600 font-bold text-sm hover:bg-gray-300 disabled:opacity-40">−</button>
              <span className="w-6 text-center font-semibold text-gray-800 text-sm">{n(v[i.key])}</span>
              <button type="button" disabled={disabled} onClick={() => set(i.key, n(v[i.key]) + 1)}
                className="w-7 h-7 rounded-full bg-red-100 text-red-600 font-bold text-sm hover:bg-red-200 disabled:opacity-40">+</button>
            </div>
            {n(v[i.key]) > 0 && !寄存 && (
              <p className="text-xs text-green-600 font-semibold mt-1">${n(v[i.key]) * MATERIAL_PRICES[i.key]}</p>
            )}
            {n(v[i.key]) > 0 && 寄存 && 够免费 && (
              <p className="text-xs text-green-600 font-semibold mt-1">免费</p>
            )}
          </div>
        ))}
      </div>

      {!寄存 && cost > 0 && (
        <div className="flex justify-between mt-2.5 px-1 text-sm">
          <span className="text-gray-500">物资小计</span>
          <span className="font-semibold text-gray-800">${cost}</span>
        </div>
      )}
    </div>
  )
}
