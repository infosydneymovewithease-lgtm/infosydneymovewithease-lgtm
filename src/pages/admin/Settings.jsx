import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { UserPlus, Save, ToggleLeft, ToggleRight, Pencil } from 'lucide-react'
import { VEHICLES } from '../../data/vehicles'
import { roleLabel } from '../../utils/roles'
import SettingsOperations from './SettingsOperations'

// 角色名统一走 utils/roles.js ——
// 10/11 加 manager（客服经理）时这里漏了，Annie会显示成「客服」。
const ROLE_COLOR = {
  admin: 'bg-red-100 text-red-700', manager: 'bg-purple-100 text-purple-700',
  cs: 'bg-blue-100 text-blue-700',  worker: 'bg-green-100 text-green-700',
}

export default function Settings() {
  const { staff, addStaffMember, updateStaffMember, appSettings, updateAppSettings } = useApp()
  // 支持 ?tab=ops 直达运营配置 —— 老板 10-13 从日报点过来落在了员工账号页
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'staff'
  const setTab = v => setParams(v === 'staff' ? {} : { tab: v })
  const [showAddStaff, setShowAddStaff] = useState(false)
  const [editingStaff, setEditingStaff] = useState(null)
  const [companyForm, setCompanyForm] = useState(appSettings)
  const [companySaved, setCompanySaved] = useState(false)

  const [newStaff, setNewStaff] = useState({
    name: '', username: '', password: '', role: 'worker', isDriver: false,
  })

  function setNS(k, v) { setNewStaff(f => ({ ...f, [k]: v })) }

  function handleAddStaff() {
    if (!newStaff.name || !newStaff.username || !newStaff.password) return
    if (staff.some(s => s.username === newStaff.username)) {
      alert('用户名已存在')
      return
    }
    addStaffMember({
      ...newStaff,
      // ⚠️ 12-06 改：原来勾「司机」一次性给三种车。
      //    新人多半只能先开面包车（小宇就是这情况），默认给最小的，
      //    能开什么在编辑里逐个勾。给多了比给少了危险。
      canDrive: newStaff.isDriver ? ['面包车'] : [],
    })
    setNewStaff({ name: '', username: '', password: '', role: 'worker', isDriver: false })
    setShowAddStaff(false)
  }

  // ⚠️ 2026-12-06 老板：「小宇上周考完驾驶成功拿到红 P 了，所以我让他开面包车了，
  //    过一段时间历练也可能派给他小卡车」
  //    改之前这里【只带了 name/username/password/role】——
  //    现有员工的司机身份根本改不了，只有新增员工时能勾，而且一勾就是三种车全给。
  function openEdit(s) {
    setEditingStaff({
      id: s.id, name: s.name, username: s.username, password: '', role: s.role,
      canDrive: Array.isArray(s.canDrive) ? [...s.canDrive] : [],
    })
  }

  // 10-14：原来是 fire-and-forget，写失败了也照样关弹窗、照样显示新名字。
  // 现在等结果，失败就把错误显示在弹窗里，不关。
  const [staffErr, setStaffErr] = useState('')

  async function handleSaveEdit() {
    if (!editingStaff) return
    const updates = { name: editingStaff.name, role: editingStaff.role, username: editingStaff.username }
    if (editingStaff.password) updates.password = editingStaff.password
    // 12-06：会开什么车。isDriver 跟着 canDrive 走 —— 和 AppContext 新增员工时
    // 同一条规则（isDriver = canDrive 非空），免得两处判断漂移。
    if (editingStaff.role === 'worker') {
      updates.canDrive = editingStaff.canDrive
      updates.isDriver = editingStaff.canDrive.length > 0
    }
    setStaffErr('')
    try { await updateStaffMember(editingStaff.id, updates); setEditingStaff(null) }
    catch (e) { setStaffErr(e.message) }
  }

  function handleSaveCompany() {
    updateAppSettings(companyForm)
    setCompanySaved(true)
    setTimeout(() => setCompanySaved(false), 2000)
  }

  return (
    <div className="p-5 max-w-3xl mx-auto">
      <h1 className="text-xl font-bold text-gray-900 mb-5">系统设置</h1>

      {/* Tabs */}
      <div className="flex gap-1 bg-white rounded-xl p-1 shadow-sm mb-5 w-fit">
        {[['staff','员工账号'],['ops','运营配置'],['prices','默认价格'],['company','公司信息']].map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              tab === t ? 'text-white shadow-sm' : 'text-gray-500 hover:bg-gray-50'
            }`}
            style={tab === t ? { background: 'linear-gradient(135deg, #6b1414, #c0392b)' } : {}}>
            {label}
          </button>
        ))}
      </div>

      {/* ── 运营配置 tab（10/11 第 3 步）── */}
      {tab === 'ops' && <SettingsOperations />}

      {/* ── Staff tab ── */}
      {tab === 'staff' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm text-gray-500">{staff.filter(s => s.active !== false).length} 名在职员工</p>
            <button onClick={() => setShowAddStaff(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-white text-sm font-semibold"
              style={{ background: 'linear-gradient(135deg, #6b1414, #c0392b)' }}>
              <UserPlus size={14} /> 添加员工
            </button>
          </div>

          {/* Group by role */}
          {/* ⚠️ 10-13：原来漏了 manager —— 一旦把Annie改成客服经理，
                 她会从这个列表里整个消失（分组里没有她的角色），连改回来都找不到人。
                 顺序 = 权限从高到低，和 ROLES 里的 rank 一致。 */}
          {['admin','manager','cs','worker'].map(role => {
            const group = staff.filter(s => s.role === role)
            if (!group.length) return null
            return (
              <div key={role} className="bg-white rounded-xl shadow-sm overflow-hidden">
                <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100">
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{roleLabel(role)}</h3>
                </div>
                <div className="divide-y divide-gray-50">
                  {group.map(s => {
                    const active = s.active !== false
                    return (
                      <div key={s.id} className="px-4 py-3 flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0 ${
                          active ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-400'
                        }`}>
                          {s.name[0]}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`font-semibold text-sm ${active ? 'text-gray-900' : 'text-gray-400'}`}>{s.name}</span>
                            <span className={`text-xs px-1.5 py-0.5 rounded-full ${ROLE_COLOR[s.role]}`}>{roleLabel(s.role)}</span>
                            {s.isDriver && <span className="text-xs px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-600">司机</span>}
                            {!active && <span className="text-xs px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-400">已停用</span>}
                          </div>
                          <p className="text-xs text-gray-400 mt-0.5">账号：{s.username}</p>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <button onClick={() => openEdit(s)}
                            className="p-1.5 rounded-lg text-gray-300 hover:text-gray-600 hover:bg-gray-100 transition-colors">
                            <Pencil size={15} />
                          </button>
                          <button onClick={() => updateStaffMember(s.id, { active: !active }).catch(e => setStaffErr(e.message))}
                            className="text-gray-300 hover:text-gray-500 transition-colors">
                            {active ? <ToggleRight size={24} className="text-green-500" /> : <ToggleLeft size={24} />}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}

          {/* Edit staff modal */}
          {editingStaff && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-4">
              <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl">
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                  <h3 className="font-bold text-gray-900">编辑账号 · {editingStaff.name}</h3>
                  <button onClick={() => setEditingStaff(null)} className="text-gray-400 text-xl">×</button>
                </div>
                <div className="px-5 py-4 space-y-3">
                  <Field label="显示姓名">
                    <input value={editingStaff.name}
                      onChange={e => setEditingStaff(f => ({ ...f, name: e.target.value }))}
                      className={inputCls} />
                  </Field>
                  <Field label="登录账号">
                    <input value={editingStaff.username}
                      onChange={e => setEditingStaff(f => ({ ...f, username: e.target.value }))}
                      className={inputCls} />
                  </Field>
                  <Field label="新密码（留空则不修改）">
                    <input type="password" value={editingStaff.password}
                      onChange={e => setEditingStaff(f => ({ ...f, password: e.target.value }))}
                      placeholder="输入新密码"
                      className={inputCls} />
                  </Field>
                  <Field label="角色权限">
                    <div className="grid grid-cols-4 gap-2">
                      {['worker','cs','manager','admin'].map(r => (
                        <button key={r} type="button"
                          onClick={() => setEditingStaff(f => ({ ...f, role: r }))}
                          className={`py-2 rounded-xl border-2 text-xs font-semibold transition-colors ${
                            editingStaff.role === r
                              ? 'border-red-300 bg-red-50 text-red-700'
                              : 'border-gray-200 text-gray-500'
                          }`}>
                          {roleLabel(r)}
                        </button>
                      ))}
                    </div>
                  </Field>
                  {/* 会开什么车 —— 老板 12-06 为小宇加的。
                      ⚠️ 这只影响【派单时客服看到的标签】，不强制拦截 ——
                         系统不该比人还死板，但客服得看得见谁能开什么。
                      ⚠️ 工资的车型加成在另一张表（staff_rate.driver_rates），
                         勾了这里【不会】自动加工资，那个要单独设（见 SQL 56）。 */}
                  {editingStaff.role === 'worker' && (
                    <Field label="会开什么车">
                      <div className="grid grid-cols-3 gap-2">
                        {['面包车','小卡车','大卡车'].map(v => {
                          const on = editingStaff.canDrive.includes(v)
                          return (
                            <button key={v} type="button"
                              onClick={() => setEditingStaff(f => ({ ...f,
                                canDrive: on ? f.canDrive.filter(x => x !== v) : [...f.canDrive, v] }))}
                              className={`py-2 rounded-xl border-2 text-xs font-semibold transition-colors ${
                                on ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-gray-200 text-gray-500'
                              }`}>
                              {v}
                            </button>
                          )
                        })}
                      </div>
                      <p className="text-xs text-gray-400 mt-1.5">
                        {editingStaff.canDrive.length === 0
                          ? '一个都不勾 = 不是司机，派单时显示「工人」'
                          : `派单时显示：司机 · ${editingStaff.canDrive.slice(0, 2).join('/')}`}
                      </p>
                    </Field>
                  )}

                  <div className="pt-1 text-xs text-gray-400 bg-gray-50 rounded-xl px-3 py-2 space-y-0.5">
                    <p><span className="font-semibold text-red-700">管理员</span> — 可看全部菜单，含工资/客户主档/系统设置</p>
                    <p><span className="font-semibold text-purple-600">客服经理</span> — 客服全部 + 团队今日/每日对账/客户主档/工资结算</p>
                    <p><span className="font-semibold text-blue-600">客服</span> — 订单管理、派单、账单，隐藏敏感功能</p>
                    <p><span className="font-semibold text-green-600">师傅</span> — 仅工人端口</p>
                  </div>
                  {staffErr && (
                    <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 mt-2">
                      <p className="text-sm text-red-700 font-semibold leading-relaxed">{staffErr}</p>
                      <p className="text-xs text-red-600 mt-1">
                        改密码/改角色要在 Supabase SQL Editor 里跑：
                        <code className="bg-white px-1 rounded mx-1">UPDATE staff SET password='新密码' WHERE username='xxx';</code>
                      </p>
                    </div>
                  )}
                  <button onClick={handleSaveEdit}
                    className="w-full py-3 rounded-xl text-white font-semibold mt-2"
                    style={{ background: 'linear-gradient(135deg, #6b1414, #c0392b)' }}>
                    保存修改
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Add staff modal */}
          {showAddStaff && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-4">
              <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl">
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                  <h3 className="font-bold text-gray-900">添加员工</h3>
                  <button onClick={() => setShowAddStaff(false)} className="text-gray-400 text-xl">×</button>
                </div>
                <div className="px-5 py-4 space-y-3">
                  <Field label="姓名">
                    <input value={newStaff.name} onChange={e => setNS('name', e.target.value)} className={inputCls} placeholder="真实姓名" />
                  </Field>
                  <Field label="登录账号">
                    <input value={newStaff.username} onChange={e => setNS('username', e.target.value)} className={inputCls} placeholder="英文/拼音，唯一" />
                  </Field>
                  <Field label="密码">
                    <input value={newStaff.password} onChange={e => setNS('password', e.target.value)} className={inputCls} placeholder="初始密码" />
                  </Field>
                  <Field label="角色">
                    <div className="grid grid-cols-4 gap-2">
                      {['worker','cs','manager','admin'].map(r => (
                        <button key={r} type="button" onClick={() => setNS('role', r)}
                          className={`py-2 rounded-xl border-2 text-xs font-semibold transition-colors ${
                            newStaff.role === r ? 'border-red-300 bg-red-50 text-red-700' : 'border-gray-200 text-gray-500'
                          }`}>
                          {roleLabel(r)}
                        </button>
                      ))}
                    </div>
                  </Field>
                  {newStaff.role === 'worker' && (
                    <div className="flex items-center justify-between py-1">
                      <span className="text-sm text-gray-600">可以开车（司机）</span>
                      <button onClick={() => setNS('isDriver', !newStaff.isDriver)}
                        className="text-gray-300 hover:text-gray-500">
                        {newStaff.isDriver ? <ToggleRight size={24} className="text-green-500" /> : <ToggleLeft size={24} />}
                      </button>
                    </div>
                  )}
                  <button onClick={handleAddStaff}
                    disabled={!newStaff.name || !newStaff.username || !newStaff.password}
                    className="w-full py-3 rounded-xl text-white font-semibold disabled:opacity-40 mt-2"
                    style={{ background: 'linear-gradient(135deg, #6b1414, #c0392b)' }}>
                    确认添加
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Prices tab ── */}
      {tab === 'prices' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100">
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">搬家车辆时薪</h3>
            </div>
            <div className="divide-y divide-gray-50">
              {Object.entries(VEHICLES).map(([name, v]) => (
                <div key={name} className="px-4 py-2.5 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-800">{v.label}</p>
                    <p className="text-xs text-gray-400 mt-0.5">最低计费 {v.minHours} 小时 · 回程 ${v.returnFee}</p>
                  </div>
                  <p className="text-green-600 font-bold">${v.hourlyRate}/h</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100">
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">寄存收费标准</h3>
            </div>
            <div className="divide-y divide-gray-50">
              <div className="px-4 py-2.5 flex items-center justify-between">
                <p className="text-sm text-gray-700">纸箱（≤5周）</p>
                <p className="text-green-600 font-bold">$5/件/周</p>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between">
                <p className="text-sm text-gray-700">纸箱（&gt;5周）</p>
                <p className="text-green-600 font-bold">$4/件/周</p>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between">
                <p className="text-sm text-gray-700">家具（≤5周）</p>
                <p className="text-green-600 font-bold">$10/件/周</p>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between">
                <p className="text-sm text-gray-700">家具（&gt;5周）</p>
                <p className="text-green-600 font-bold">$8/件/周</p>
              </div>
              <div className="px-4 py-2.5 bg-green-50">
                <p className="text-sm text-green-700">🎁 长期客户权益（&gt;5周）</p>
                <p className="text-xs text-green-600 mt-0.5">免费送：纸箱 · 胶带 · 家具保护膜（无数量限制）</p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100">
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">师傅时薪标准</h3>
            </div>
            <div className="divide-y divide-gray-50 text-sm">
              {[
                ['老木', '$33/h（固定）'],
                ['小宇', '$30/h（固定）'],
                ['晨曦 / 老王', '司机：大卡$40 · 小卡$37 · 面包$34 / 工人$33'],
                ['小张', '司机：小卡$37 · 面包$34 / 工人$33'],
              ].map(([name, desc]) => (
                <div key={name} className="px-4 py-2.5 flex items-center justify-between gap-4">
                  <p className="text-gray-700 font-medium flex-shrink-0">{name}</p>
                  <p className="text-gray-500 text-xs text-right">{desc}</p>
                </div>
              ))}
            </div>
          </div>

          <p className="text-xs text-gray-400 text-center px-4">如需修改价格请联系系统管理员</p>
        </div>
      )}

      {/* ── Company tab ── */}
      {tab === 'company' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100">
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">公司信息</h3>
            </div>
            <div className="px-4 py-4 space-y-3">
              {[
                ['companyName', '公司名称', '迁喜搬家 / Move With Ease'],
                ['phone',       '联系电话', ''],
                ['email',       '邮箱',     ''],
                ['abn',         'ABN',      '12 345 678 901'],
                ['address',     '地址',     ''],
                ['website',     '网站',     ''],
              ].map(([key, label, placeholder]) => (
                <div key={key}>
                  <label className="block text-sm font-medium text-gray-600 mb-1">{label}</label>
                  <input value={companyForm[key] || ''} onChange={e => setCompanyForm(f => ({ ...f, [key]: e.target.value }))}
                    placeholder={placeholder} className={inputCls} />
                </div>
              ))}
            </div>
          </div>

          <button onClick={handleSaveCompany}
            className="w-full py-3.5 rounded-xl text-white font-semibold flex items-center justify-center gap-2"
            style={{ background: 'linear-gradient(135deg, #6b1414, #c0392b)' }}>
            <Save size={16} />
            {companySaved ? '已保存 ✓' : '保存公司信息'}
          </button>
        </div>
      )}
    </div>
  )
}

function Field({ label, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-600 mb-1">{label}</label>
      {children}
    </div>
  )
}

const inputCls = 'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-800 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-red-200'
