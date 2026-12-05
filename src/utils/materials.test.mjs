import { 出车带货, materialsText, sumMaterials, hasMaterials } from './materials.js'
const 加 = (d,n) => { const x=new Date(d+'T00:00'); x.setDate(x.getDate()+n)
  return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}` }
const 今='2026-12-05', 明='2026-12-06'
let 过=0, 挂=0
const 断言=(名,实,期)=>{const a=JSON.stringify(实),b=JSON.stringify(期)
  if(a===b){过++;console.log('  ✅',名)}else{挂++;console.log('  ❌',名,'\n     得到',a,'\n     应为',b)}}

const 单 = (o={}) => ({ id:'x', date:今, status:'已派单', orderNo:'QX1', customerName:'张', ...o })
const M = m => ({ boxes:0, wrapItems:0, mattressCovers:0, packingItems:0, ...m })

console.log('── 基本分组')
let r = 出车带货([
  单({orderNo:'A', requestedMaterials:M({boxes:10})}),
  单({orderNo:'B', date:明, requestedMaterials:M({boxes:2,mattressCovers:1})}),
], [], 今, 加)
断言('分成今天和明天两组', r.map(d=>[d.label,d.orders.length]), [['今天',1],['明天',1]])
断言('今天汇总 10 箱', r[0].total.boxes, 10)
断言('明天汇总 2箱1床垫套', [r[1].total.boxes, r[1].total.mattressCovers], [2,1])

console.log('\n── 该排除的')
r = 出车带货([
  单({orderNo:'C', status:'已完成', requestedMaterials:M({boxes:5})}),
  单({orderNo:'D', status:'已取消', requestedMaterials:M({boxes:5})}),
  单({orderNo:'E', requestedMaterials:M({})}),
  单({orderNo:'F', requestedMaterials:null}),
  单({orderNo:'G', date:'2026-12-09', requestedMaterials:M({boxes:9})}),
], [], 今, 加)
断言('已完成/已取消/没物资/后天 全排除', r.length, 0)

console.log('\n── 寄存单（关键：不看 status 看 workerStatus）')
r = 出车带货([], [
  { id:'s1', date:今, status:'寄存中', workerStatus:'done',   requestedMaterials:M({boxes:3}) },
  { id:'s2', date:今, status:'已收定金', workerStatus:'arrived', requestedMaterials:M({boxes:4}) },
  { id:'s3', date:今, status:'已取消', workerStatus:'pending', requestedMaterials:M({boxes:9}) },
], 今, 加)
断言('送完的(done)不显示，在途的(arrived)显示，取消的不显示', r[0]?.orders.map(o=>o.id), ['s2'])
断言('⚠️ 若错用 status 判断，s1 会被当成未完成混进来', r[0]?.total.boxes, 4)

console.log('\n── 搬家 + 寄存混在同一天')
r = 出车带货(
  [单({orderNo:'H', requestedMaterials:M({boxes:6})})],
  [{ id:'s9', date:今, status:'寄存中', workerStatus:'pending', requestedMaterials:M({boxes:4,wrapItems:2}) }],
  今, 加)
断言('两种单合并汇总', [r[0].total.boxes, r[0].total.wrapItems], [10,2])
断言('标记了哪个是寄存', r[0].orders.map(o=>o.是寄存), [false,true])

console.log('\n── 文字输出')
断言('materialsText', materialsText(M({boxes:10,mattressCovers:1})), '纸箱×10　床垫套×1')
断言('hasMaterials 空的', hasMaterials(M({})), false)
断言('hasMaterials null', hasMaterials(null), false)
断言('sumMaterials', sumMaterials([M({boxes:1}),M({boxes:2}),null]).boxes, 3)

console.log(`\n${挂===0?'✅ 全过':'❌ 有挂'}  ${过} 过 / ${挂} 挂`)
process.exit(挂?1:0)
