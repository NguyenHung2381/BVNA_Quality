import { useSyncExternalStore } from 'react'
import { DEFAULT_ASSIGN, UNIT_BY_ID, STD_BY_CODE } from './data/catalog'
import { initialState } from './lib/initial'
import { merge } from './lib/records'
import { parseKey, resetInside, respAt, scopeLabel } from './lib/resp'
import { DIRECT_NOTE, canApproveWork, canGrant, canPassTask, canPassWork, canStandInTask, canStandInWork, isUnitHead, ownPerms, taskStep, workStep } from './lib/perm'
import { restoreFile } from './lib/files'
import { applyDossier, dossierActions, dossierBlock, dossierKey, isReturn, returnWork, scopeLocked } from './lib/dossier'
import { applyCrits, applyImport, importSummary, scopeRounds, writeCrit } from './lib/criteria'
import { configBlock } from './lib/config'
import { RESULTS, passBlock, settle, todayISO } from './lib/rules'
import { getSnapshot, importState, mutate, subscribe, sync } from './lib/sync'
import { cancelSupportTask, countedSteps, descendantsOf, finishSupport, rollup, syncAll, syncProgress } from './lib/taskflow'
import { checkKey } from './lib/unitCheck'
import { canAgree, canCoop, canDecide } from './lib/coop'
import { cleanReport, normReport, reportBlock } from './lib/report'

export * from './lib/perm'

export const uid = (p = 'id') => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

export const ROLES = {
  leader: { label: 'Ban Giám đốc / Ban Chỉ đạo', desc: 'Xem và điều hành toàn bộ' },
  admin: { label: 'Phòng QLCL', desc: 'Thường trực: phân công, thẩm định, tổng hợp, cấu hình' },
  sysadmin: { label: 'Quản trị hệ thống', desc: 'Duy trì danh mục đơn vị, nhân sự và tài khoản; không chấm, không thẩm định' },
  manager: { label: 'Trưởng đơn vị', desc: 'Nhận nhiệm vụ cấp trên giao, phân công trong đơn vị, tự đánh giá tiêu chuẩn chủ trì' },
  teamlead: { label: 'Tổ trưởng', desc: 'Nhận việc trưởng đơn vị phân công, chia tiếp cho nhân viên trong tổ và nghiệm thu' },
  member: { label: 'Thành viên', desc: 'Thực hiện việc được giao, theo dõi tiến độ khi được phân công' },
}

// Nhận tệp sao lưu, tính lại tiến độ theo nhiệm vụ cụ thể
const restore = (saved) => syncAll({ ...initialState(), ...saved })

// Nạp thay toàn bộ dữ liệu; luôn giữ người đang đăng nhập để không tự khóa mình
function keepMe(s) {
  const { state } = getSnapshot()
  const me = state.people.find((p) => p.id === state.currentUserId)
  return { ...s, people: [...s.people.filter((p) => p.id !== me.id), me] }
}

// Lưu cả biểu mẫu: gộp phần đã sửa so với base (bản lúc mở biểu mẫu) vào bản hiện tại.
// Trả về lý do nếu không gộp được, để biểu mẫu giữ nguyên nội dung đang nhập.
export function saveBlock(collection, form, base) {
  if (!base?.id) return null
  const current = getSnapshot().state[collection].find((x) => x.id === base.id)
  if (!current) return 'Mục này vừa bị người khác xóa.'
  try {
    merge(current, base, form)
    return null
  } catch {
    return 'Người khác vừa sửa cùng nội dung này nên chưa lưu được. Hãy chép lại phần đang nhập, đóng rồi mở lại để xem bản mới.'
  }
}
const mergeInto = (list, form, base) => {
  const i = list.findIndex((x) => x.id === form.id)
  if (i < 0 && base?.id) throw new Error('mục này đã bị xóa')
  if (i >= 0) list[i] = merge(list[i], base, form)
  return i
}

// Ghi phân công 1 phạm vi (tiêu chuẩn / mức / tiêu chí). patch: { lead, focal, support, note, leader }; leader luôn ghi cho cả tiêu chuẩn
// lead = null → bỏ tách riêng, quay về kế thừa. Đổi khoa chủ trì thì xóa xác nhận và đầu mối của phạm vi đó.
const applyResp = (d, key, patch) => {
  const p = parseKey(key)
  d.resp ||= {}
  const r = { ...(d.resp[key] || {}) }
  if ('leader' in patch) (d.overrides[p.code] ||= {}).leader = patch.leader || null
  if (p.scope === 'std') {
    const o = (d.overrides[key] ||= {})
    const before = { ...DEFAULT_ASSIGN[key], ...o }
    if ('lead' in patch && (patch.lead || null) !== (before.lead || null)) {
      resetInside(d, key)
      o.lead = patch.lead || null
      delete r.ack
      delete r.sent
      if (!('focal' in patch)) delete r.focal
    }
    if ('support' in patch) o.coop = patch.support
    if ('due' in patch) o.due = patch.due || ''
  } else {
    if ('lead' in patch && (patch.lead || null) !== (r.lead || null)) {
      resetInside(d, key)
      if (patch.lead) r.lead = patch.lead
      else delete r.lead
      delete r.ack
      delete r.sent
      if (!('focal' in patch)) delete r.focal
    }
    if ('support' in patch) {
      if (patch.support?.length) r.support = patch.support
      else delete r.support
    }
    if ('due' in patch) {
      if (patch.due) r.due = patch.due
      else delete r.due
    }
  }
  if ('focal' in patch) {
    if (patch.focal) r.focal = patch.focal
    else delete r.focal
  }
  for (const f of ['note', 'proof', 'ack', 'sent', 'supportAck'])
    if (f in patch) {
      if (patch[f]) r[f] = patch[f]
      else delete r[f]
    }
  // khoa thôi hỗ trợ thì bỏ xác nhận của khoa đó, thêm lại thì phải nhận lại
  if ('support' in patch && r.supportAck) {
    r.supportAck = Object.fromEntries(Object.entries(r.supportAck).filter(([u]) => patch.support?.includes(u)))
    if (!Object.keys(r.supportAck).length) delete r.supportAck
  }
  if (Object.keys(r).length) d.resp[key] = r
  else delete d.resp[key]
}
const pushTasks = (d, tasks) => {
  const now = new Date().toISOString()
  for (const t of tasks) d.tasks.unshift({ ...t, id: uid('t'), createdAt: now, updatedAt: now, createdBy: d.currentUserId })
}
// Kỳ mới luôn là dự thảo, Phòng QLCL hoặc Ban Giám đốc mở. copyFrom: kỳ cần sao chép kết quả
const pushRound = (d, { id = uid('r'), copyFrom, ...round }) => {
  d.rounds.push({ ...round, id, status: 'draft', history: [{ at: new Date().toISOString(), by: d.currentUserId, status: 'draft' }] })
  d.activeRoundId ||= id
  d.assessments[id] = {}
  for (const [k, { verifiedBy: _b, verifiedAt: _a, decided: _d, ...a }] of Object.entries(d.assessments[copyFrom] || {}))
    d.assessments[id][k] = settle(a, d.documents)
}
// Ghi tiến độ mục tiêu; mỗi lần đổi trạng thái ghi lịch sử. patch: { status, due, evidence, report, note, blocker }
const applyWork = (d, keys, patch) => {
  const at = new Date().toISOString()
  const me = d.people.find((p) => p.id === d.currentUserId)
  d.work ||= {}
  for (const k of keys) {
    const w = { ...(d.work[k] || {}) }
    // trưởng đơn vị tự làm: nộp là chuyển thẳng QLCL
    const direct = isUnitHead(me, respAt(d, k)) && (patch.status === 'review' || (patch.status === 'approved' && w.submittedBy === me.id))
    for (const [f, v] of Object.entries(patch)) {
      if (v == null || v === '') delete w[f]
      else w[f] = v
    }
    if (patch.status) {
      if (direct) Object.assign(w, { status: 'approved', direct: true })
      else delete w.direct
      w.history = [...(w.history || []), { at, by: d.currentUserId, status: w.status, note: direct ? DIRECT_NOTE : patch.note || '' }]
      if (patch.status === 'review') delete w.passed // nộp lại thì qua lại các bước trong khoa
      if (patch.status === 'review') Object.assign(w, { submittedBy: d.currentUserId, submittedAt: at })
      if (w.status === 'approved') Object.assign(w, { approvedBy: d.currentUserId, approvedAt: at })
      if (patch.status !== 'returned' && !('note' in patch)) delete w.note
    }
    w.updatedAt = at
    w.updatedBy = d.currentUserId
    d.work[k] = w
  }
}
// x: kết quả hoặc công việc đang chờ; r: phân công của tiêu chí, chỉ có với kết quả
const passStep = (d, x, can, canStandIn, stepOf, r) => {
  const me = d.people.find((p) => p.id === d.currentUserId)
  const args = r ? [r, x] : [x]
  const instead = canStandIn(d, me, ...args)
  if (!instead && !can(d, me, ...args)) throw new Error('bước này đã có người duyệt hoặc bị trả lại')
  const step = stepOf(d, ...args)
  const at = new Date().toISOString()
  x.passed = [...(x.passed || []), step.id]
  x.history = [...(x.history || []), { at, by: me.id, status: 'review', name: step.name, ...(instead && { instead }) }]
  x.updatedAt = at
  if (r) x.updatedBy = me.id
}
const linkOf = (key) => `#/standards/${parseKey(key).code}`
// Phần khoa hỗ trợ đã làm của một tiêu chuẩn trong kỳ đang chọn, chưa có thì tạo
const coopItems = (d, unit, code) => ((d.coop ||= {})[checkKey(d.activeRoundId, unit, code)] ||= { items: {} }).items

const api = {
  // files: từ readBackup (lib/backup.js). Gửi hết minh chứng rồi mới thay dữ liệu: đứt giữa chừng thì dữ liệu cũ vẫn nguyên, làm lại được
  replaceAll: async (s, files) => {
    let data
    try {
      data = keepMe(restore(s))
    } catch {
      throw new Error('Tệp không đúng định dạng sao lưu của hệ thống')
    }
    for await (const f of files) await restoreFile(f)
    return importState(data)
  },
  // Bắt đầu chạy thật: bỏ kết quả chạy thử, giữ người, tài khoản, đơn vị, phân công, kỳ (kèm quy trình của kỳ), lộ trình, cấu hình chung
  clearTrial: async () => {
    await sync() // lấy bản mới nhất để không ghi đè phân công người khác vừa lưu
    const { people, units, overrides, resp, rounds, milestones, settings } = getSnapshot().state
    return importState({ ...initialState(), people, units, overrides, resp, rounds, milestones, settings, log: 'Xóa dữ liệu chạy thử, bắt đầu chạy thật' })
  },

  // ----- đánh giá -----
  setAssessment: (code, no, patch, logText) =>
    mutate((d) => {
      const r = (d.assessments[d.activeRoundId] ||= {})
      const k = `${code}#${no}`
      const at = new Date().toISOString()
      const a = { ...(r[k] || {}), ...patch, updatedAt: at, updatedBy: d.currentUserId }
      const w = d.work?.[k]
      const was = r[k]?.result
      if (patch.result) a.evidence ||= w?.evidence || '' // minh chứng nộp từ trước khi mở kỳ
      r[k] = settle(a, d.documents)
      // trưởng khoa chấm xong là duyệt luôn minh chứng đầu mối đã nộp
      const me = d.people.find((p) => p.id === d.currentUserId)
      if (patch.result && r[k].result === patch.result && w?.status === 'review' && canApproveWork(d, me, respAt(d, k), w)) applyWork(d, [k], { status: 'approved' })
      // bỏ chấm thì minh chứng đầu mối nộp trở lại chờ khoa duyệt
      const resp = respAt(d, k)
      if (was && !r[k].result && ['approved', 'verified'].includes(w?.status) && !w.direct && resp.ackStatus === 'accepted' && canApproveWork(d, me, resp, w))
        d.work[k] = { ...w, status: 'review', updatedAt: at, updatedBy: me.id, history: [...(w.history || []), { at, by: me.id, status: 'review', note: 'Bỏ kết quả đã chấm' }] }
    }, logText || `Cập nhật tiêu chí ${code}.${no}`, `#/standards/${code}`),
  // fn: danh sách tệp cũ => mới. Không đổi updatedAt: tệp tải xong lúc người dùng đang gõ, đổi sẽ xóa phần đang nhập ở tiêu chí.
  setSampleFiles: (round, code, no, sampleId, fn) =>
    mutate((d) => {
      const s = d.assessments[round]?.[`${code}#${no}`]?.samples?.find((x) => x.id === sampleId)
      if (!s) throw new Error('mẫu kiểm tra đã bị xóa')
      s.files = fn(s.files || [])
    }, `Cập nhật tệp của mẫu kiểm tra, tiêu chí ${code}.${no}`, `#/standards/${code}`),
  // ----- hồ sơ tự đánh giá -----
  dossierAct: (code, action, payload = {}, label = '') => {
    const now = getSnapshot().state
    const seen = now.dossiers[dossierKey(now.activeRoundId, code)]?.step
    return mutate((d) => {
      const u = d.people.find((p) => p.id === d.currentUserId)
      // người khác vừa làm hồ sơ sang bước mới: không ghi ý kiến nhầm vào bước chưa xem
      if (d.dossiers[dossierKey(d.activeRoundId, code)]?.step !== seen) throw new Error('hồ sơ vừa chuyển sang bước khác')
      if (!dossierActions(d, u, code).includes(action)) throw new Error('hồ sơ đã chuyển bước hoặc bạn không có quyền')
      const block = dossierBlock(d, code, action, { ...payload, by: u.id })
      if (block) throw new Error(block)
      d.dossiers[dossierKey(d.activeRoundId, code)] = applyDossier(d, u, code, action, payload)
      if (isReturn(d, action)) Object.assign(d.work, returnWork(d, u, code, payload.issues))
      if (action === 'fix') pushTasks(d, payload.tasks)
    }, `${label} hồ sơ tiêu chuẩn ${code}${payload.note ? `: ${payload.note}` : ''}`, `#/standards/${code}`)
  },
  // picks: { mã tiêu chuẩn: id thẩm định viên }; hồ sơ vừa chuyển bước thì bỏ qua
  assignReviews: (picks, reviewDue) =>
    mutate((d) => {
      const u = d.people.find((p) => p.id === d.currentUserId)
      for (const [code, reviewerId] of Object.entries(picks))
        if (dossierActions(d, u, code).includes('assign') && !dossierBlock(d, code, 'assign', { reviewerId }))
          d.dossiers[dossierKey(d.activeRoundId, code)] = applyDossier(d, u, code, 'assign', { reviewerId, reviewDue })
    }, `Phân công thẩm định chéo ${Object.keys(picks).length} hồ sơ`, '#/review'),
  setActiveRound: (id) => mutate((d) => { d.activeRoundId = id }),
  addRound: (round) => mutate((d) => pushRound(d, round), `Lập dự thảo kỳ đánh giá "${round.name}"`),
  // note: lý do, quyết định khi đổi trạng thái
  updateRound: (id, patch, note = '') =>
    mutate((d) => {
      const r = d.rounds.find((x) => x.id === id)
      const reopen = r.status === 'closed'
      Object.assign(r, patch)
      if (patch.status) r.history = [...(r.history || []), { at: new Date().toISOString(), by: d.currentUserId, status: patch.status, note, ...(reopen && { reopen }) }]
    }, (prev) => {
      const r = prev.rounds.find((x) => x.id === id)
      const verb = !patch.status ? 'Cập nhật' : patch.status === 'closed' ? 'Chốt' : r.status === 'closed' ? 'Mở lại' : 'Mở'
      return `${verb} kỳ đánh giá "${r.name}"${note ? `: ${note}` : ''}`
    }),
  // flow trống: về các bước mặc định. done: gọi khi máy chủ đã nhận
  setFlow: (id, flow, done) =>
    mutate((d) => {
      const r = d.rounds.find((x) => x.id === id)
      if (flow) r.flow = flow
      else delete r.flow
    }, (prev) => `${flow ? 'Lưu' : 'Bỏ'} quy trình xét duyệt của kỳ "${prev.rounds.find((x) => x.id === id).name}"`, `#/flow?r=${id}`, done),
  deleteRound: (id) =>
    mutate((d) => {
      d.rounds = d.rounds.filter((x) => x.id !== id)
      delete d.assessments[id]
      for (const map of [d.dossiers, d.unitChecks, d.coop || {}]) for (const k of Object.keys(map)) if (k.startsWith(`${id}/`)) delete map[k]
      if (d.activeRoundId === id) d.activeRoundId = d.rounds[d.rounds.length - 1]?.id
    }, 'Xóa kỳ đánh giá'),

  // ----- quy tắc làm chung của kỳ (lib/coop.js) -----
  // rules trống: về cách làm mặc định
  setRules: (roundId, rules) =>
    mutate((d) => {
      const r = d.rounds.find((x) => x.id === roundId)
      if (rules) r.rules = rules
      else delete r.rules
    }, (prev) => `${rules ? 'Lưu' : 'Bỏ'} quy tắc làm chung của kỳ "${prev.rounds.find((x) => x.id === roundId).name}"`, '#/rounds'),
  // Khoa hỗ trợ nộp phần của mình; nos dùng chung một báo cáo
  submitCoop: (unit, code, nos, report) =>
    mutate((d) => {
      const u = d.people.find((p) => p.id === d.currentUserId)
      const at = new Date().toISOString()
      const clean = cleanReport(normReport(report))
      if (reportBlock(clean)) throw new Error(reportBlock(clean))
      if (!nos.every((no) => canCoop(d, u, unit, code, no))) throw new Error('hồ sơ đã gửi, kỳ đã đóng hoặc khoa không còn hỗ trợ tiêu chí này')
      const items = coopItems(d, unit, code)
      for (const no of nos) items[no] = { ...items[no], report: clean, by: u.id, at, doneAt: at }
    }, (prev) => `${unitName(prev, unit)} nộp phần hỗ trợ tiêu chí ${nos.map((no) => `${code}.${no}`).join(', ')}`, `#/standards/${code}`),
  // Trưởng khoa hỗ trợ xác nhận kết quả đang thấy trên màn hình
  // seen: kết quả từng tiêu chí lúc người dùng xem
  agreeCoop: (unit, code, nos, { ok, note = '', seen }) => {
    return mutate((d) => {
      const u = d.people.find((p) => p.id === d.currentUserId)
      const at = new Date().toISOString()
      const graded = d.assessments[d.activeRoundId] || {}
      if (!ok && !note.trim()) throw new Error('cần ghi lý do không đồng ý')
      if (nos.some((no, i) => graded[`${code}#${no}`]?.result !== seen[i])) throw new Error('khoa chủ trì vừa đổi kết quả, hãy xem lại')
      if (!nos.every((no) => canAgree(d, u, unit, code, no))) throw new Error('hồ sơ đã gửi, kỳ đã đóng hoặc khoa chủ trì chưa chấm')
      const items = coopItems(d, unit, code)
      nos.forEach((no, i) => {
        items[no] = { ...items[no], agree: { ok, result: seen[i], ...(note.trim() && { note: note.trim() }), by: u.id, at } }
      })
    }, (prev) => `${unitName(prev, unit)} ${ok ? 'đồng ý' : 'không đồng ý'} kết quả tiêu chí ${nos.map((no) => `${code}.${no}`).join(', ')}${note.trim() ? `: ${note.trim()}` : ''}`, `#/standards/${code}`)
  },
  // Phòng QLCL quyết định khi hai khoa lệch nhau. Giữ nguyên kết quả thì không tính là người chấm, vẫn thẩm định được hồ sơ
  decideCrit: (code, no, result, note) =>
    mutate((d) => {
      const u = d.people.find((p) => p.id === d.currentUserId)
      if (!note?.trim()) throw new Error('cần ghi lý do quyết định')
      if (!canDecide(d, u, code, no)) throw new Error('hai khoa không còn lệch nhau hoặc hồ sơ đã gửi')
      const at = new Date().toISOString()
      const graded = d.assessments[d.activeRoundId]
      const k = `${code}#${no}`
      const a = { ...graded[k], decided: { result, note: note.trim(), by: u.id, at } }
      if (a.result !== result) Object.assign(a, { result, updatedAt: at, updatedBy: u.id, ...(result === 'khongdat' && !a.gap?.trim() && { gap: note.trim() }) })
      const block = result === 'dat' && passBlock(a, d.documents)
      if (block) throw new Error(block.text)
      graded[k] = a
    }, `Phòng QLCL quyết định kết quả tiêu chí ${code}.${no}: ${RESULTS[result]?.label}. ${note}`, `#/standards/${code}`),

  // ----- khoa tự đánh giá -----
  // picks: { mã tiêu chuẩn: [số tiêu chí] }; on = false là bỏ phân, xóa luôn kết quả khoa đã chấm
  assignChecks: (round, units, picks, on) =>
    mutate((d) => {
      for (const unit of units)
        for (const [code, nos] of Object.entries(picks)) {
          const k = checkKey(round, unit, code)
          const items = { ...d.unitChecks[k]?.items }
          for (const no of nos) {
            if (on) items[no] ||= {}
            else delete items[no]
          }
          if (Object.keys(items).length) d.unitChecks[k] = { items }
          else delete d.unitChecks[k]
        }
    }, `${on ? 'Phân' : 'Bỏ phân'} ${Object.values(picks).flat().length} tiêu chí tự đánh giá ${on ? 'cho' : 'của'} ${units.length} khoa, phòng`, '#/unit-check'),
  // patch: { result } hoặc { note }
  fillCheck: (round, unit, code, no, patch) =>
    mutate((d) => {
      const items = d.unitChecks[checkKey(round, unit, code)]?.items
      if (!items?.[no]) throw new Error('tiêu chí này vừa được bỏ khỏi khoa')
      items[no] = { ...items[no], ...patch, by: d.currentUserId, at: new Date().toISOString() }
    }, (prev) => `${unitName(prev, unit)} tự đánh giá tiêu chí ${code}.${no}`, '#/unit-check?tab=fill'),

  // ----- phân công tiêu chuẩn -----
  setOverride: (code, patch, logText) =>
    mutate((d) => {
      const before = { ...DEFAULT_ASSIGN[code], ...(d.overrides[code] || {}) }
      if ('lead' in patch && (patch.lead || null) !== (before.lead || null)) resetInside(d, code)
      d.overrides[code] = { ...(d.overrides[code] || {}), ...patch }
      if ('lead' in patch && (patch.lead || null) !== (before.lead || null) && d.resp?.[code]) {
        delete d.resp[code].ack
        delete d.resp[code].sent
        delete d.resp[code].focal
      }
    }, logText || `Cập nhật phân công tiêu chuẩn ${code}`, `#/standards/${code}`),

  // Áp dụng / không áp dụng cả tiêu chuẩn
  setScope: (code, s) =>
    mutate((d) => {
      const o = (d.overrides[code] ||= {})
      const decision = { ...s, by: d.currentUserId, at: new Date().toISOString() }
      o.scopes = { ...o.scopes, ...Object.fromEntries(scopeRounds(d).filter((id) => !scopeLocked(d, code, id)).map((id) => [id, decision])) }
    }, `Xác định tiêu chuẩn ${code} ${s.applicable ? 'áp dụng' : 'không áp dụng'}: ${s.basis}`, `#/standards/${code}`),

  // Bật, tắt từng tiêu chí ở Bộ tiêu chí. picks: { mã tiêu chuẩn: [số tiêu chí] }
  setCrits: (picks, on, basis) =>
    mutate((d) => applyCrits(d, picks, on, basis), `${on ? 'Áp dụng' : 'Không áp dụng'} ${Object.values(picks).flat().length} tiêu chí: ${basis}`, '#/criteria'),
  // no trống: bổ sung tiêu chí. f: { text, basis }, bổ sung thì thêm level, sửa thì thêm was
  saveCrit: (code, no, f) => mutate((d) => writeCrit(d, code, no, f), `${no ? `Sửa nội dung tiêu chí ${code}.${no}` : `Bổ sung tiêu chí cho tiêu chuẩn ${code}`}: ${f.basis}`, '#/criteria'),
  // list: từ planImport; basis: căn cứ chung cho dòng không ghi riêng
  importCrits: (list, basis) => mutate((d) => applyImport(d, list, basis), `Nhập Excel bộ tiêu chí: ${importSummary(list)}`, '#/criteria'),

  // ----- phân công 3 cấp -----
  setResp: (key, patch, logText) => mutate((d) => applyResp(d, key, patch), logText || `Cập nhật phân công ${scopeLabel(key)}`, linkOf(key)),
  bulkResp: (keys, patch, logText) =>
    mutate((d) => {
      for (const k of keys) applyResp(d, k, typeof patch === 'function' ? patch(k, d) : patch)
    }, logText || `Cập nhật phân công ${keys.length} mục`, '#/assign'),
  ackResp: (keys, status, extra = {}) =>
    mutate(
      (d) => {
        const at = new Date().toISOString()
        for (const k of [].concat(keys)) {
          const { lead, ack } = respAt(d, k)
          // QLCL đã giữ nguyên thì khoa nhận, không trả lại lần nữa
          applyResp(d, k, { ack: { status, ...extra, ...(ack?.kept && { kept: true, note: ack.note }), lead, by: d.currentUserId, at } })
        }
      },
      `${status === 'accepted' ? 'Nhận' : 'Trả lại'} ${[].concat(keys).length === 1 ? scopeLabel([].concat(keys)[0]) : `${[].concat(keys).length} phạm vi chủ trì`}`,
      '#/unit',
    ),
  // Khoa hỗ trợ (đơn vị của người đang dùng) nhận hoặc từ chối; không đụng xác nhận của khoa chủ trì
  ackSupport: (keys, status, note) =>
    mutate(
      (d) => {
        const by = d.currentUserId
        const { unitId } = d.people.find((p) => p.id === by)
        for (const k of keys) applyResp(d, k, { supportAck: { ...d.resp?.[k]?.supportAck, [unitId]: { status, ...(note && { note }), by, at: new Date().toISOString() } } })
      },
      `${status === 'accepted' ? 'Nhận' : 'Từ chối'} hỗ trợ ${keys.length === 1 ? scopeLabel(keys[0]) : `${keys.length} phạm vi`}${note ? `: ${note}` : ''}`,
      '#/unit',
    ),
  // Khoa trả lại một số tiêu chí của phạm vi key và nhận phần còn lại. items: [{ no, note }]
  returnCrits: (key, items, to) =>
    mutate(
      (d) => {
        const { code } = parseKey(key)
        const stamp = { by: d.currentUserId, at: new Date().toISOString(), lead: respAt(d, key).lead }
        for (const { no, note } of items) applyResp(d, `${code}#${no}`, { ack: { ...stamp, status: 'transfer', note, ...(to && { to }) } })
        if (respAt(d, key).ackStatus === 'none') applyResp(d, key, { ack: { ...stamp, status: 'accepted' } })
      },
      `Trả lại ${items.length} tiêu chí của ${scopeLabel(key)}: ${items.map((x) => `${x.no} (${x.note})`).join('; ')}`,
      '#/unit',
    ),
  sendResp: (keys) =>
    mutate((d) => {
      const sent = { by: d.currentUserId, at: new Date().toISOString() }
      for (const k of keys) applyResp(d, k, { sent })
    }, `Gửi phân công ${keys.length === 1 ? scopeLabel(keys[0]) : `${keys.length} phạm vi`} cho khoa`, '#/assign'),
  // QLCL xử lý phần khoa trả lại: to là khoa nhận thay (gửi luôn), không có to là giữ nguyên kèm lý do
  resolveTransfer: (key, { to, note }) =>
    mutate(
      (d) => {
        const { lead, ack } = respAt(d, key)
        if (ack?.status !== 'transfer') throw new Error('phần này đã được xử lý')
        const stamp = { by: d.currentUserId, at: new Date().toISOString() }
        if (to) {
          applyResp(d, key, { lead: to })
          applyResp(d, key, { sent: stamp })
        } else applyResp(d, key, { ack: { ...stamp, status: 'kept', kept: true, note, lead } })
      },
      (prev) => `${to ? `Chuyển sang ${unitName(prev, to)}` : 'Giữ nguyên'} chủ trì ${scopeLabel(key)}${note ? `: ${note}` : ''}`,
      '#/assign',
    ),

  // ----- tiến độ mục tiêu (Giai đoạn 2) -----
  setWork: (keys, patch, logText) =>
    mutate(
      (d) => applyWork(d, [].concat(keys), patch),
      logText,
      [].concat(keys).length === 1 ? `#/standards/${[].concat(keys)[0].split('#')[0]}?c=${[].concat(keys)[0].split('#')[1]}` : '#/unit',
    ),

  // Người duyệt một bước trong khoa, hoặc trưởng khoa duyệt thay, cho kết quả qua bước đang chờ
  passWork: (k, lbl) =>
    mutate(
      (d) => passStep(d, d.work[k], canPassWork, canStandInWork, workStep, respAt(d, k)),
      (prev) => `${canStandInWork(prev, prev.people.find((p) => p.id === prev.currentUserId), respAt(prev, k), prev.work[k]) ? 'Duyệt thay' : 'Duyệt'} minh chứng ${lbl}, bước "${workStep(prev, respAt(prev, k), prev.work[k])?.name}"`,
      `#/standards/${k.split('#')[0]}?c=${k.split('#')[1]}`,
    ),
  passTask: (id) =>
    mutate(
      (d) => passStep(d, d.tasks.find((t) => t.id === id), canPassTask, canStandInTask, taskStep),
      (prev) => {
        const t = prev.tasks.find((x) => x.id === id)
        return `${canStandInTask(prev, prev.people.find((p) => p.id === prev.currentUserId), t) ? 'Duyệt thay' : 'Duyệt'} công việc "${t.title}", bước "${taskStep(prev, t)?.name}"`
      },
      '#/tasks',
    ),

  // ----- yêu cầu hỗ trợ -----
  // q: { code, nos, fromUnit, toUnit, content, due }
  sendSupport: (q) =>
    mutate(
      (d) => {
        const at = new Date().toISOString()
        d.support ||= []
        d.support.unshift({ ...q, id: uid('s'), status: 'sent', createdBy: d.currentUserId, createdAt: at, history: [{ at, by: d.currentUserId, status: 'sent' }] })
      },
      (prev) => `Gửi yêu cầu hỗ trợ ${q.code} đến ${unitName(prev, q.toUnit)}`,
      '#/unit?tab=support',
    ),
  // action: accept {assigneeId, createTask, checklist} | reject {reason} | done {result} | cancel | resend {note} (QLCL phân xử) | close (QLCL đồng ý từ chối)
  supportAction: (id, action, extra = {}) =>
    mutate(
      (d) => {
        const q = d.support.find((x) => x.id === id)
        if (!q) return
        const at = new Date().toISOString()
        const st = { accept: 'accepted', reject: 'rejected', done: 'done', cancel: 'cancelled', resend: 'sent', close: 'cancelled' }[action]
        q.status = st
        q.history = [...(q.history || []), { at, by: d.currentUserId, status: st, note: extra.reason || extra.result || extra.note || '' }]
        if (action === 'accept') {
          q.assigneeId = extra.assigneeId
          q.acceptedAt = at
          if (extra.createTask) {
            const tid = uid('t')
            d.tasks.unshift({
              id: tid,
              title: `Hỗ trợ ${q.code}: ${q.content}`.slice(0, 160),
              description: `Yêu cầu hỗ trợ từ ${unitName(d, q.fromUnit)}.\n${q.content}`,
              standardCode: q.code,
              criteria: [...(q.nos || [])],
              unitId: q.toUnit,
              assigneeId: extra.assigneeId,
              collaborators: [],
              priority: 'normal',
              status: 'todo',
              start: q.due && q.due < todayISO() ? q.due : todayISO(), // hạn đã qua thì không để ngày bắt đầu sau hạn
              due: q.due || '',
              progress: 0,
              checklist: extra.checklist || [],
              comments: [],
              supportId: q.id,
              createdBy: d.currentUserId,
              createdAt: at,
              updatedAt: at,
            })
            q.taskId = tid
          }
        }
        if (action === 'reject') Object.assign(q, { reason: extra.reason, arbitrated: false })
        if (action === 'done') {
          q.result = extra.result || ''
          q.doneAt = at
          for (const t of d.tasks) if (t.supportId === q.id && t.status !== 'done') Object.assign(t, { status: 'done', progress: 100, doneAt: at, updatedAt: at })
        }
        if (action === 'cancel') cancelSupportTask(d, q.id, at)
        if (action === 'resend' || action === 'close') q.arbitrated = true
        if (action === 'resend') q.arbitration = extra.note || ''
      },
      (prev) => {
        const q = prev.support.find((x) => x.id === id)
        const verb = { accept: 'Nhận', reject: 'Từ chối', done: 'Hoàn thành', cancel: 'Hủy', resend: 'QLCL yêu cầu thực hiện', close: 'QLCL đóng' }[action]
        return `${verb} yêu cầu hỗ trợ ${q?.code || ''}`
      },
      '#/unit?tab=support',
    ),

  // ----- công việc -----
  // base: công việc lúc mở biểu mẫu
  saveTask: (task, base) =>
    mutate((d) => {
      const now = new Date().toISOString()
      const status = d.tasks.find((t) => t.id === task.id)?.status
      const i = mergeInto(d.tasks, task, base)
      if (i >= 0) {
        const t = (d.tasks[i] = { ...d.tasks[i], updatedAt: now })
        if (t.assigneeId === d.currentUserId) delete t.remind
        if (['review', 'done'].includes(t.status)) delete t.returned
        if (t.status !== status && t.status === 'review') delete t.passed
        if (t.status !== status) t.history = [...(t.history || []), { at: now, by: d.currentUserId, status: t.status }]
        syncProgress(d.tasks, t)
        rollup(d.tasks, task.id)
        rollup(d.tasks, task.parentId)
        finishSupport(d, t, now)
      } else {
        d.tasks.unshift({ ...task, id: task.id || uid('t'), createdAt: now, updatedAt: now, createdBy: task.createdBy || d.currentUserId })
        syncProgress(d.tasks, d.tasks[0])
      }
    }, (prev) => `${prev.tasks.some((t) => t.id === task.id) ? 'Cập nhật' : 'Giao'} công việc "${task.title}"`, '#/tasks'),
  addTasks: (tasks) =>
    mutate((d) => pushTasks(d, tasks), `Tạo ${tasks.length} công việc khắc phục từ tiêu chí Không đạt`, '#/tasks'),
  setTaskStatus: (id, status) =>
    mutate((d) => {
      const t = d.tasks.find((x) => x.id === id)
      if (status === 'review' && t.status !== status) delete t.passed // nộp lại thì qua lại các bước trong khoa
      t.status = status
      t.updatedAt = new Date().toISOString()
      if (status === 'done') t.doneAt = t.updatedAt
      t.history = [...(t.history || []), { at: t.updatedAt, by: d.currentUserId, status }]
      if (t.assigneeId === d.currentUserId) delete t.remind
      if (status === 'review' || status === 'done') delete t.returned
      syncProgress(d.tasks, t)
      rollup(d.tasks, t.parentId)
      finishSupport(d, t, t.updatedAt)
    }, `Chuyển trạng thái công việc`, '#/tasks'),

  // Trưởng khoa phân công cho tổ trưởng, nhân viên; tổ trưởng chia tiếp cho nhân viên trong tổ; items: [{ title, assigneeId, due, description, criteria }]
  delegateTask: (parentId, { trackerId, items }) =>
    mutate(
      (d) => {
        const p = d.tasks.find((t) => t.id === parentId)
        if (!p) return
        const now = new Date().toISOString()
        p.trackerId = trackerId
        p.updatedAt = now
        for (const c of descendantsOf(d.tasks, parentId)) c.trackerId = trackerId
        d.tasks.unshift(
          ...items.map((x) => ({
            collaborators: [],
            priority: p.priority,
            status: 'todo',
            start: x.due && x.due < todayISO() ? x.due : todayISO(), // phân công muộn: hạn cấp trên giao đã qua
            progress: 0,
            checklist: [],
            comments: [],
            ...x,
            id: uid('t'),
            parentId,
            trackerId,
            standardCode: p.standardCode,
            unitId: p.unitId,
            ownerId: p.assigneeId,
            createdBy: d.currentUserId,
            createdAt: now,
            updatedAt: now,
          })),
        )
        rollup(d.tasks, parentId)
      },
      (prev) => `Phân công ${items.length} việc của nhiệm vụ "${prev.tasks.find((t) => t.id === parentId)?.title}"${trackerId ? `, ${personName(prev, trackerId)} theo dõi tiến độ` : ''}`,
      '#/unit?tab=assigned',
    ),
  setTracker: (parentId, trackerId) =>
    mutate(
      (d) => {
        for (const t of [d.tasks.find((x) => x.id === parentId), ...descendantsOf(d.tasks, parentId)]) t.trackerId = trackerId
      },
      (prev) => `Giao ${personName(prev, trackerId)} theo dõi tiến độ "${prev.tasks.find((t) => t.id === parentId)?.title}"`,
      '#/unit?tab=assigned',
    ),
  // patch: { done, status, note }; done: id các nhiệm vụ cụ thể đã xong; ghi chú lưu vào phần trao đổi của công việc
  updateProgress: (id, { done, status, note }) =>
    mutate(
      (d) => {
        const t = d.tasks.find((x) => x.id === id)
        const at = new Date().toISOString()
        if (done) for (const c of countedSteps(t)) c.done = done.includes(c.id)
        // trả lại từ bước chờ nghiệm thu: giữ lý do đến khi nộp lại
        if (t.status === 'review' && status === 'doing' && note) t.returned = { at, by: d.currentUserId, text: note }
        else if (status === 'review') delete t.returned
        if (status && status !== t.status) {
          if (status === 'review') delete t.passed
          t.status = status
          t.history = [...(t.history || []), { at, by: d.currentUserId, status }]
        }
        if (note) t.comments = [...(t.comments || []), { id: uid('c'), at, by: d.currentUserId, text: note }]
        t.updatedAt = at
        delete t.remind
        syncProgress(d.tasks, t)
        rollup(d.tasks, t.parentId)
      },
      (prev) => `Cập nhật tiến độ "${prev.tasks.find((t) => t.id === id)?.title}"${done?.length ? `: xong ${done.length} nhiệm vụ cụ thể` : ''}`,
      '#/tasks',
    ),
  remindTask: (id, text) =>
    mutate(
      (d) => {
        const t = d.tasks.find((x) => x.id === id)
        const at = new Date().toISOString()
        t.remind = { at, by: d.currentUserId, text }
        t.comments = [...(t.comments || []), { id: uid('c'), at, by: d.currentUserId, text: `Nhắc tiến độ${text ? `: ${text}` : ''}` }]
      },
      (prev) => {
        const t = prev.tasks.find((x) => x.id === id)
        return `Nhắc ${personName(prev, t?.assigneeId)} về tiến độ "${t?.title}"`
      },
      '#/tasks',
    ),
  commentTask: (id, text) =>
    mutate((d) => {
      const t = d.tasks.find((x) => x.id === id)
      t.comments = [...(t.comments || []), { id: uid('c'), at: new Date().toISOString(), by: d.currentUserId, text }]
    }, 'Bình luận công việc', '#/tasks'),
  deleteTask: (id) =>
    mutate((d) => {
      const parentId = d.tasks.find((t) => t.id === id)?.parentId
      const gone = new Set([id, ...descendantsOf(d.tasks, id).map((t) => t.id)])
      d.tasks = d.tasks.filter((t) => !gone.has(t.id))
      rollup(d.tasks, parentId)
    }, 'Xóa công việc', '#/tasks'),

  // Xác nhận hiệu quả sau khi hoàn thành; chưa hiệu quả thì mở lại việc với hạn mới
  confirmEffect: (id, { ok, value, note, due, residual }) =>
    mutate((d) => {
      const t = d.tasks.find((x) => x.id === id)
      const at = new Date().toISOString()
      t.capa.effects = [...(t.capa.effects || []), { id: uid('e'), ok, value, note, ...(residual && { residual }), by: d.currentUserId, at }]
      t.updatedAt = at
      if (ok) return
      Object.assign(t, { status: 'doing', due, returned: { at, by: d.currentUserId, text: `Chưa hiệu quả (${value}). ${note}` } })
      delete t.doneAt
      t.history = [...(t.history || []), { at, by: d.currentUserId, status: 'doing' }]
      syncProgress(d.tasks, t)
      rollup(d.tasks, t.parentId)
    }, (prev) => `${ok ? 'Xác nhận hiệu quả' : 'Mở lại vì chưa hiệu quả'} "${prev.tasks.find((t) => t.id === id)?.title}": ${value}`, '#/capa'),

  // ----- văn bản -----
  saveDocument: (doc, base) =>
    mutate((d) => {
      const at = new Date().toISOString()
      const old = d.documents.find((x) => x.id === doc.id)
      const i = mergeInto(d.documents, doc, base)
      if (i < 0) return void d.documents.unshift({ ...doc, id: doc.id || uid('d'), createdAt: at, createdBy: d.currentUserId })
      // giữ dấu vết bản bị thay thế
      const { rev, number, issuedAt, status, link, file } = old
      if (['rev', 'number', 'issuedAt', 'status', 'link'].some((k) => (old[k] || '') !== (d.documents[i][k] || '')) || old.file?.fileId !== d.documents[i].file?.fileId)
        d.documents[i] = { ...d.documents[i], versions: [...(old.versions || []), { id: uid('v'), rev, number, issuedAt, status, link, ...(file && { file }), at, by: d.currentUserId }] }
    }, `Lưu văn bản "${doc.title}"`, '#/documents'),
  deleteDocument: (id) => mutate((d) => { d.documents = d.documents.filter((x) => x.id !== id) }, 'Xóa văn bản', '#/documents'),

  // ----- nhắc việc -----
  // note trống: bỏ đánh dấu đã xử lý
  handleReminder: (r, note) =>
    mutate((d) => {
      d.reminders ||= {}
      if (note) d.reminders[r.key] = { by: d.currentUserId, at: new Date().toISOString(), note }
      else delete d.reminders[r.key]
    }, note ? `Đã xử lý nhắc việc "${r.title}": ${note}` : `Nhắc lại "${r.title}"`, '#/reminders'),

  // ----- số liệu, báo cáo kỳ -----
  // sửa số liệu thì phải xác nhận lại
  saveMetric: (m, base) =>
    mutate((d) => {
      const i = mergeInto(d.metrics, m, base)
      if (i < 0) d.metrics.unshift({ ...m, id: uid('m'), createdAt: new Date().toISOString(), createdBy: d.currentUserId })
      else delete (d.metrics[i] = { ...d.metrics[i] }).confirmed
    }, `Lưu số liệu "${m.name}"`, '#/metrics'),
  confirmMetric: (id) =>
    mutate((d) => { d.metrics.find((m) => m.id === id).confirmed = { by: d.currentUserId, at: new Date().toISOString() } }, (prev) => `Xác nhận số liệu "${prev.metrics.find((m) => m.id === id)?.name}"`, '#/metrics'),
  deleteMetric: (id) => mutate((d) => { d.metrics = d.metrics.filter((m) => m.id !== id) }, 'Xóa số liệu', '#/metrics'),
  saveReport: (r) =>
    mutate((d) => { d.reports.unshift({ ...r, id: uid('b'), at: new Date().toISOString(), by: d.currentUserId, opinions: [] }) }, `Chốt báo cáo "${r.name}"`, '#/reports'),
  addOpinion: (id, o) =>
    mutate((d) => {
      const r = d.reports.find((x) => x.id === id)
      r.opinions = [...(r.opinions || []), { ...o, id: uid('o'), at: new Date().toISOString(), by: d.currentUserId }]
    }, `Ghi ý kiến chỉ đạo: ${o.text}`, '#/reports'),
  deleteReport: (id) => mutate((d) => { d.reports = d.reports.filter((r) => r.id !== id) }, 'Xóa báo cáo đã chốt', '#/reports'),

  // ----- nhân sự -----
  savePerson: (p, base) =>
    mutate((d) => {
      const me = d.people.find((x) => x.id === d.currentUserId)
      // người không được bật, tắt quyền riêng thì giữ nguyên phần đó
      const form = canGrant(me) && p.id !== me.id ? { ...p, perms: ownPerms(p.role, p.perms) } : p
      const i = mergeInto(d.people, form, base)
      if (i < 0) d.people.push({ ...form, id: uid('u') })
      else if (p.name !== base.name) d.people[i] = { ...d.people[i], placeholder: false }
      // tổ chỉ còn hiệu lực khi tổ trưởng còn giữ vai trò và cùng khoa
      for (const x of d.people) if (x.leadId && !(x.role === 'member' && d.people.some((l) => l.id === x.leadId && l.role === 'teamlead' && l.unitId === x.unitId))) delete x.leadId
    }, `Lưu nhân sự ${p.name}`, '#/people'),
  deletePerson: (id) =>
    mutate((d) => {
      d.people = d.people.filter((x) => x.id !== id)
      for (const x of d.people) if (x.leadId === id) delete x.leadId
    }, (prev) => `Xóa nhân sự ${personName(prev, id)}`, '#/people'),
  saveUnit: (u, base, logText) =>
    mutate((d) => {
      if (mergeInto(d.units, u, base) < 0) d.units.push(u)
    }, logText || `Lưu đơn vị ${u.name}`, logText ? '#/network' : '#/units'),

  // ----- cấu hình chung -----
  saveConfig: (config) =>
    mutate((d) => {
      const block = configBlock(d, config)
      if (block) throw new Error(block)
      d.settings.config = config
    }, 'Lưu cấu hình chung', '#/config'),

  // ----- lộ trình -----
  // round: đợt lập cùng lúc cho mốc này, có thể bỏ trống
  saveMilestone: (m, base, round) =>
    mutate((d) => {
      const id = m.id || uid('m')
      if (mergeInto(d.milestones, m, base) < 0) d.milestones.push({ ...m, id })
      d.milestones.sort((a, b) => a.due.localeCompare(b.due))
      if (round) pushRound(d, { ...round, milestone: id })
    }, `Cập nhật mốc "${m.title}"${round ? `, lập dự thảo đợt "${round.name}"` : ''}`, '#/roadmap'),
  // đợt đánh giá đã lập cho mốc vẫn giữ
  deleteMilestone: (m) => mutate((d) => { d.milestones = d.milestones.filter((x) => x.id !== m.id) }, `Xóa mốc "${m.title}"`, '#/roadmap'),
}

export function useStore() {
  const { state } = useSyncExternalStore(subscribe, getSnapshot)
  return { state, api }
}

// ---------- selectors ----------
export function useMe() {
  const { state } = useStore()
  return state.people.find((p) => p.id === state.currentUserId) || state.people[0]
}

export const unitName = (state, id) => state.units.find((u) => u.id === id)?.name || UNIT_BY_ID[id]?.name || id || '—'
export const personName = (state, id) => state.people.find((p) => p.id === id)?.name || '—'
// Người làm ghi trong nhật ký, kể cả người đã bị xóa
export const actorName = (state, a) => state.people.find((p) => p.id === a.userId)?.name || a.userName || '—'
export const stdTitle = (code) => STD_BY_CODE[code]?.title || ''
