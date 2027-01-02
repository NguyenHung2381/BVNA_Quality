// Giai đoạn 3: báo cáo theo khoa (xuất Excel)
import { reportText } from './report'
import { RESULTS, fmtDate, isOverdue, TASK_STATUS, todayISO } from './rules'
import { allWork, WORK, SUPPORT, supportOpen, workDone } from './work'
import { downloadExcel } from './export'
import { unitName, personName } from '../store'

function unitSummary(state, unitId, list = allWork(state)) {
  const led = list.filter((c) => c.lead === unitId && c.applicable)
  const sup = list.filter((c) => c.support.includes(unitId) && c.applicable)
  const by = (f) => led.filter(f).length
  return {
    led,
    sup,
    total: led.length,
    focal: by((c) => c.focal),
    started: by((c) => c.stages.started),
    evidence: by((c) => c.stages.evidence),
    review: by((c) => c.status === 'review'),
    approved: by((c) => workDone(c.status)),
    verified: by((c) => c.stages.verified),
    overdue: by((c) => c.overdue),
    pass: by((c) => c.a.result === 'dat'),
    fail: by((c) => c.a.result === 'khongdat'),
    supIn: (state.support || []).filter((q) => q.toUnit === unitId),
    supOut: (state.support || []).filter((q) => q.fromUnit === unitId),
    tasks: state.tasks.filter((t) => t.unitId === unitId),
  }
}

export function exportUnit(state, unitId) {
  const list = allWork(state)
  const S = unitSummary(state, unitId, list)
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  const name = unitName(state, unitId)
  const W = 13
  const blank = () => Array(W).fill('')
  const section = (t) => [t, ...Array(W - 1).fill('')]
  const rows = []
  rows.push(section(`I. TỔNG HỢP`))
  rows.push([
    '',
    'Mục tiêu chủ trì',
    S.total,
    'Có đầu mối',
    S.focal,
    'Đã triển khai',
    S.started,
    'Có bằng chứng',
    S.evidence,
    'Khoa đã duyệt',
    S.approved,
    'Đã thẩm định',
    S.verified,
  ])
  rows.push([
    '',
    'Quá hạn',
    S.overdue,
    'Đạt (kỳ này)',
    S.pass,
    'Không đạt',
    S.fail,
    'Tiêu chí hỗ trợ theo phân công',
    S.sup.length,
    'Yêu cầu nhận đang mở',
    S.supIn.filter(supportOpen).length,
    'Yêu cầu gửi đang mở',
    S.supOut.filter(supportOpen).length,
  ])
  rows.push(blank())
  rows.push(section('II. MỤC TIÊU KHOA CHỦ TRÌ'))
  S.led.forEach((c, i) =>
    rows.push([
      i + 1,
      c.code,
      `M${c.level}`,
      c.no,
      c.text,
      c.focal ? personName(state, c.focal) : 'Chưa có',
      c.support.map((u) => unitName(state, u)).join(', '),
      WORK[c.status].label + (c.overdue ? ' (quá hạn)' : ''),
      fmtDate(c.due) + (c.dueFromPlan ? ' (kế hoạch)' : ''),
      c.a.result ? RESULTS[c.a.result].label : 'Chưa đánh giá',
      [c.a.evidence || c.w.evidence, reportText(c.w.report, state.documents)].filter(Boolean).join('\n'),
      c.openTasks.map((t) => `${t.title} – ${personName(state, t.assigneeId)}`).join('\n'),
      [c.w.blocker && `Vướng mắc: ${c.w.blocker.text}`, c.status === 'returned' && c.w.note && `Trả lại: ${c.w.note}`].filter(Boolean).join('\n'),
    ]),
  )
  rows.push(blank())
  rows.push(section('III. YÊU CẦU HỖ TRỢ'))
  for (const q of [...S.supIn, ...S.supOut])
    rows.push([
      q.toUnit === unitId ? 'Nhận' : 'Gửi',
      q.code,
      '',
      (q.nos || []).join(', '),
      q.content,
      q.assigneeId ? personName(state, q.assigneeId) : '',
      q.toUnit === unitId ? `Từ ${unitName(state, q.fromUnit)}` : `Đến ${unitName(state, q.toUnit)}`,
      SUPPORT[q.status].label,
      fmtDate(q.due),
      '',
      q.result || q.reason || '',
      '',
      q.arbitration || '',
    ])
  rows.push(blank())
  rows.push(section('IV. CÔNG VIỆC CỦA KHOA'))
  S.tasks.forEach((t, i) =>
    rows.push([
      i + 1,
      t.standardCode || '',
      '',
      (t.criteria || []).join(', '),
      t.title,
      personName(state, t.assigneeId),
      '',
      isOverdue(t) ? 'Quá hạn' : TASK_STATUS[t.status].label,
      fmtDate(t.due),
      '',
      '',
      '',
      t.description || '',
    ]),
  )
  downloadExcel(`Bao-cao-khoa-${unitId}-${todayISO()}`, {
    title: `BÁO CÁO TRIỂN KHAI TCCS 01:2026/BYT – ${name.toUpperCase()}`,
    subtitle: `Xuất ngày ${fmtDate(new Date().toISOString())} · Kỳ đánh giá: ${round?.name || ''}`,
    header: ['STT', 'Tiêu chuẩn', 'Mức', 'Tiêu chí', 'Nội dung', 'Đầu mối / người làm', 'Khoa hỗ trợ', 'Trạng thái', 'Hạn', 'Kết quả', 'Bằng chứng', 'Nhiệm vụ đang mở', 'Ghi chú'],
    rows,
  })
}
