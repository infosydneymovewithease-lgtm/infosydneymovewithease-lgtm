// NSW 假期表 —— 对着官方页面逐条核。
// ⚠️ 这个测试存在的理由：上一版表里缺 2026-04-27 / 2026-12-28 两个补假日，
//    还把只适用银行的 Bank Holiday 当成了全民假期弹「罚款双倍」。
//    数据源 https://www.nsw.gov.au/about-nsw/public-holidays（2026-12-05 抓取核对）
import { NSW_HOLIDAYS, COVERS_UNTIL, isHolidayTableStale, getUpcomingHolidays } from './holidays.js'

let 过=0, 挂=0
const 断言=(名,实,期)=>{const a=JSON.stringify(实),b=JSON.stringify(期)
  if(a===b){过++;console.log('  ✅',名)}else{挂++;console.log('  ❌',名,'\n     得到',a,'\n     应为',b)}}

// 官方原文，一个字没改
const 官方 = `2026-01-01 2026-01-26 2026-04-03 2026-04-04 2026-04-05 2026-04-06
2026-04-25 2026-04-27 2026-06-08 2026-08-03 2026-10-05 2026-12-25 2026-12-26 2026-12-28
2027-01-01 2027-01-26 2027-03-26 2027-03-27 2027-03-28 2027-03-29 2027-04-25 2027-04-26
2027-06-14 2027-08-02 2027-10-04 2027-12-25 2027-12-26 2027-12-27 2027-12-28`.split(/\s+/)

console.log('── 和 NSW 官方逐条对')
断言('日期一条不差', NSW_HOLIDAYS.map(h=>h.date), 官方)

console.log('\n── 上一版漏掉的那几条')
const 有 = d => NSW_HOLIDAYS.some(h=>h.date===d)
断言('2026-04-27 Anzac 补假（上一版没有）', 有('2026-04-27'), true)
断言('2026-12-28 Boxing 补假（上一版没有）', 有('2026-12-28'), true)
断言('2026-04-25 原日也算（nager.at 那个源漏了）', 有('2026-04-25'), true)
断言('2026-12-26 原日也算（nager.at 漏了）', 有('2026-12-26'), true)
断言('2027 整年都在（上一版过了元旦就空了）', NSW_HOLIDAYS.filter(h=>h.date.startsWith('2027')).length, 15)

console.log('\n── Bank Holiday 不能弹「罚款双倍」')
断言('2026-08-03 标了 bankOnly', NSW_HOLIDAYS.find(h=>h.date==='2026-08-03')?.bankOnly, true)
断言('2027-08-02 标了 bankOnly', NSW_HOLIDAYS.find(h=>h.date==='2027-08-02')?.bankOnly, true)
断言('只有这两条是 bankOnly', NSW_HOLIDAYS.filter(h=>h.bankOnly).map(h=>h.date), ['2026-08-03','2027-08-02'])
断言('圣诞节不是 bankOnly', !!NSW_HOLIDAYS.find(h=>h.date==='2026-12-25')?.bankOnly, false)

console.log('\n── 过期提醒')
断言('COVERS_UNTIL 和表里最后一年一致',
  COVERS_UNTIL, Number(NSW_HOLIDAYS[NSW_HOLIDAYS.length-1].date.slice(0,4)))
const s = isHolidayTableStale()
断言('今天还没过期', s.stale, false)

console.log('\n── 每条都有中文名')
断言('名字都带中文', NSW_HOLIDAYS.every(h=>/[一-龥]/.test(h.name)), true)
断言('getUpcomingHolidays 返回的都在今天之后', getUpcomingHolidays(400).every(h=>h.date>='2026-12-05'), true)

console.log(`\n${挂===0?'✅ 全过':'❌ 有挂'}  ${过} 过 / ${挂} 挂`)
process.exit(挂?1:0)
