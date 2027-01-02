import { reportText } from '../lib/report'
import { useMemo, useState } from 'react'
import { FileSpreadsheet, Printer, ClipboardList, Table2, AlertOctagon, KanbanSquare, Building2, Activity } from 'lucide-react'
import { useStore, assignmentOf, unitName, personName } from '../store'
import { STANDARDS, META, critKey, STD_BY_CODE, LEVEL_NAMES } from '../data/catalog'
import { add, belowStandard, blank, critOf, critsOf, hospitalStats, passOf, standardStats, RESULTS, RISK, riskOf, QUALITY, pct, fmtDate, isOverdue, TASK_STATUS, isHighRisk, fmtDateTime, todayISO } from '../lib/rules'
import { downloadExcel } from '../lib/export'
import SavedReports from '../components/SavedReports'
import { dossierLabel, dossierStatus, filterStds, officialStats } from '../lib/dossier'
import { Table } from '../components/DataTable'
import { ResultBar, QualityBadge, ScopeFilter, Options, PageHead, Select } from '../components/ui'
import { allWork, leadStats, unitRanking, escalations, funnel, FUNNEL } from '../lib/work'
import { remindersOf } from '../lib/remind'
import { respOf } from '../lib/resp'
import { exportUnit } from '../lib/unitReport'

// Biểu mẫu tự đánh giá theo Phụ lục 2 của Kế hoạch
export function exportSelfAssessment(state, codes) {
  const assess = state.assessments[state.activeRoundId] || {}
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  const rows = []
  for (const code of codes) {
    const s = STD_BY_CODE[code]
    const a = assignmentOf(state, code)
    const st = standardStats(s, assess, state.overrides, state.activeRoundId, passOf(round))
    rows.push([`TIÊU CHUẨN ${code}`, '', s.title, '', `Đơn vị chủ trì: ${unitName(state, a.lead)}`, '', '', ''])
    for (const c of critsOf(s, state.overrides, state.activeRoundId)) {
      const x = assess[critKey(code, c.no)] || {}
      const risk = riskOf(x.freq, x.impact)
      const { lead } = respOf(state, code, c.no)
      const docs = (x.docIds || []).map((id) => state.documents.find((d) => d.id === id)).filter(Boolean)
      rows.push([
        c.no,
        `M${c.level}`,
        c.text,
        x.result ? RESULTS[x.result].label : '',
        [x.evidence, reportText(state.work?.[critKey(code, c.no)]?.report, state.documents), ...docs.map((d) => `${d.title}${d.number ? ` (số ${d.number}, ${fmtDate(d.issuedAt)})` : ''}`), x.sampleTotal ? `Mẫu đạt ${x.sampleOk ?? 0}/${x.sampleTotal}${x.sampleScope ? ` (${x.sampleScope})` : ''}` : '',
          ...(x.samples || []).filter((m) => m.ok === false).map((m) => `  ✗ ${m.ref || 'Mẫu không ghi mã'}${m.note ? `: ${m.note}` : ''}`)].filter(Boolean).join('\n'),
        // chấm lại Đạt rồi thì khoảng trống cũ không còn đúng
        x.result === 'dat' ? '' : [x.gap, risk && `Nguy cơ: ${RISK[risk].label}`].filter(Boolean).join('\n'),
        x.solution || '',
        [lead !== a.lead && unitName(state, lead), x.ownerId && personName(state, x.ownerId), x.due && fmtDate(x.due)].filter(Boolean).join(', '),
      ])
    }
    for (const l of [1, 2, 3]) {
      const c = st.lv[l]
      rows.push(['', `Tổng M${l}`, `Đạt ${c.dat} · Không đạt ${c.khongdat} · Chưa đánh giá ${c.chua}`, `${pct(c.total ? c.dat / c.total : 0, 1)} Đạt`, '', '', '', ''])
    }
    rows.push(['', '', `Xếp mức tiêu chuẩn: ${QUALITY[st.quality].label}`, '', '', '', '', ''])
    rows.push(['', '', '', '', '', '', '', ''])
  }
  downloadExcel(`Tu-danh-gia_${codes.length === 1 ? codes[0] : codes.length + '-tieu-chuan'}_${todayISO()}`, {
    title: 'BIỂU MẪU TỰ ĐÁNH GIÁ TIÊU CHUẨN (Phụ lục 2) – TCCS 01:2026/BYT',
    subtitle: `Kỳ: ${round?.name || ''} · Xuất lúc ${fmtDateTime(new Date())}`,
    header: ['STT tiêu chí', 'Mức', 'Nội dung tiêu chí (nguyên văn)', 'Kết quả (Đạt / Không đạt)', 'Bằng chứng (văn bản đã ban hành, số mẫu đạt/tổng số mẫu)', 'Khoảng trống, mức nguy cơ', 'Giải pháp khắc phục', 'Người phụ trách, thời hạn'],
    rows,
  })
}

export default function Reports() {
  const { state } = useStore()
  const assess = state.assessments[state.activeRoundId] || {}
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  const H = useMemo(() => hospitalStats(assess, state.overrides, state.activeRoundId, undefined, passOf(round)), [assess, state.overrides, state.activeRoundId, round])
  const [scope, setScope] = useState({ unit: '', prio: '' })
  const scoped = !!(scope.unit || scope.prio)
  const [level, setLevel] = useState('') // mức tiêu chí đưa vào báo cáo; trống: các mức kỳ phải đánh giá
  const target = round?.target || 3
  const levels = [1, 2, 3].filter((l) => (level ? l === Number(level) : l <= target))
  const stds = useMemo(() => filterStds(state, scope), [state, scope])
  // R: theo phạm vi đang lọc, dùng cho báo cáo in; H: toàn viện, dùng cho các tệp Excel
  const R = useMemo(() => hospitalStats(assess, state.overrides, state.activeRoundId, stds, passOf(round)), [assess, state.overrides, state.activeRoundId, stds, round])
  const O = officialStats(state, stds)
  const [unit, setUnit] = useState('')
  const [repUnit, setRepUnit] = useState('')
  const W = useMemo(() => allWork(state), [state])
  const rank = useMemo(() => unitRanking(state, W), [state, W])

  const unitCodes = (u) => STANDARDS.filter((s) => assignmentOf(state, s.code).applicable && (!u || assignmentOf(state, s.code).lead === u)).map((s) => s.code)

  const exportSummary = () =>
    downloadExcel(`Tong-hop-112-tieu-chuan_${todayISO()}`, {
      title: 'TỔNG HỢP KẾT QUẢ TỰ ĐÁNH GIÁ 112 TIÊU CHUẨN – TCCS 01:2026/BYT',
      subtitle: `Kỳ: ${round?.name} · Xếp mức dự kiến: ${QUALITY[H.hospital].label} · Xuất lúc ${fmtDateTime(new Date())}`,
      header: ['Mã', 'Tiêu chuẩn', 'Đơn vị chủ trì', 'Lãnh đạo', 'Ưu tiên', 'Áp dụng', 'M1 Đạt/Áp dụng', 'M1 %Đạt', 'M2 Đạt/Áp dụng', 'M2 %Đạt', 'M3 Đạt/Áp dụng', 'M3 %Đạt', 'Không đạt', 'Chưa đánh giá', 'Xếp mức', 'Hồ sơ'],
      rows: STANDARDS.map((s) => {
        const a = assignmentOf(state, s.code)
        const st = H.per[s.code]
        const lv = (l) => {
          const c = st.lv[l]
          return [`${c.dat}/${c.total}`, pct(c.total ? c.dat / c.total : 0, 1)]
        }
        return [s.code, s.title, unitName(state, a.lead), personName(state, a.leader), a.priority, a.applicable ? 'Có' : 'Không', ...lv(1), ...lv(2), ...lv(3), st.all.khongdat, st.all.chua, QUALITY[st.quality].label, dossierLabel(state, s.code)]
      }),
    })

  const gapRows = useMemo(() => {
    const out = W.filter((c) => c.applicable && c.a.result === 'khongdat').map((c) => ({ s: c.std, c, x: c.a, risk: riskOf(c.a.freq, c.a.impact) }))
    const rank = { ratcao: 0, cao: 1, tb: 2, thap: 3 }
    return out.sort((a, b) => (rank[a.risk] ?? 4) - (rank[b.risk] ?? 4))
  }, [W])

  const exportGaps = () =>
    downloadExcel(`Danh-sach-khong-dat_${todayISO()}`, {
      title: 'DANH SÁCH TIÊU CHÍ KHÔNG ĐẠT VÀ KẾ HOẠCH KHẮC PHỤC',
      subtitle: `Kỳ: ${round?.name} · ${gapRows.length} tiêu chí · Xuất lúc ${fmtDateTime(new Date())}`,
      header: ['Mã tiêu chí', 'Mức', 'Nội dung tiêu chí', 'Đơn vị chủ trì', 'Nguy cơ', 'Khoảng trống', 'Giải pháp', 'Người phụ trách', 'Hạn', 'Công việc khắc phục'],
      rows: gapRows.map(({ s, c, x, risk }) => [
        `${s.code}.${c.no}`,
        `M${c.level}`,
        c.text,
        unitName(state, c.lead),
        risk ? RISK[risk].label : '',
        x.gap || '',
        x.solution || '',
        x.ownerId ? personName(state, x.ownerId) : '',
        fmtDate(x.due),
        state.tasks
          .filter((t) => t.standardCode === s.code && t.criteria?.includes(c.no))
          .map((t) => `${t.title} (${isOverdue(t) ? 'Quá hạn' : TASK_STATUS[t.status].label})`)
          .join('\n'),
      ]),
    })

  const exportUnits = () => {
    const stats = leadStats(W)
    const rows = state.units
      .map((u) => {
        const codes = unitCodes(u.id)
        const sum = stats[u.id] || blank()
        if (!codes.length && !sum.total) return null
        const low = codes.filter((c) => belowStandard(H.per[c].quality)).length
        const tasks = state.tasks.filter((t) => t.unitId === u.id)
        return [u.name, codes.join(', '), sum.total, pct((sum.total - sum.chua) / (sum.total || 1)), sum.dat, sum.khongdat, pct(sum.dat / (sum.total || 1)), low, codes.length - low, tasks.length, tasks.filter((t) => t.status === 'done').length, tasks.filter(isOverdue).length]
      })
      .filter(Boolean)
    downloadExcel(`Ket-qua-theo-don-vi_${todayISO()}`, {
      title: 'KẾT QUẢ TRIỂN KHAI THEO ĐƠN VỊ CHỦ TRÌ',
      subtitle: `Kỳ: ${round?.name} · Xuất lúc ${fmtDateTime(new Date())}`,
      header: ['Đơn vị', 'Tiêu chuẩn chủ trì', 'Số tiêu chí chủ trì', 'Đã chấm', 'Đạt', 'Không đạt', '% Đạt', 'TC chưa đạt mức', 'TC đạt ≥ Mức Tiêu chuẩn', 'Công việc', 'Hoàn thành', 'Quá hạn'],
      rows,
    })
  }

  const exportTasks = () => {
    const open = state.tasks.filter((t) => t.status !== 'done')
    downloadExcel(`Cong-viec-dang-mo_${todayISO()}`, {
      title: 'CÔNG VIỆC QUÁ HẠN / ĐANG MỞ',
      header: ['Công việc', 'Tiêu chuẩn', 'Đơn vị', 'Người thực hiện', 'Hạn', 'Trạng thái', 'Tiến độ'],
      rows: open
        .sort((a, b) => (a.due || '').localeCompare(b.due || ''))
        .map((t) => [t.title, t.standardCode, unitName(state, t.unitId), personName(state, t.assigneeId), fmtDate(t.due), isOverdue(t) ? 'Quá hạn' : TASK_STATUS[t.status].label, `${t.progress || 0}%`]),
    })
  }

  // Mọi số của báo cáo in và bản chốt theo cùng phạm vi: đơn vị, ưu tiên, mức. Xếp mức và hồ sơ xét cả tiêu chuẩn nên không lọc theo mức được
  const sumLevels = (lv) => levels.map((l) => lv[l]).reduce(add)
  const t = sumLevels(R.byLevel)
  const inScope = (code) => stds.some((s) => s.code === code)
  // công việc, tiến độ không lưu theo kỳ: kỳ đã chốt mà lấy số hiện tại thì báo cáo sai thời điểm
  const closed = round?.status === 'closed'
  const openTasks = closed ? [] : state.tasks.filter((x) => x.status !== 'done')
  // việc không gắn tiêu chí nào thì chỉ tính khi không chọn riêng một mức
  const inLevels = (x) => (x.criteria?.length ? x.criteria.some((no) => levels.includes(critOf(state.overrides, x.standardCode, no)?.level)) : !level)
  const scopeTasks = openTasks.filter((x) => (!scoped || inScope(x.standardCode)) && inLevels(x))
  const work = W.filter((c) => levels.includes(c.level) && inScope(c.code))
  const F = funnel(work)
  const shown = { ...state, tasks: scopeTasks }
  const escN = escalations(shown, work)
  const slow = unitRanking(shown, work).sort((a, b) => a.score - b.score || b.overdue - a.overdue).slice(0, 10)
  const highRisk = gapRows.filter((g) => isHighRisk(g.risk) && inScope(g.s.code) && levels.includes(g.c.level))
  const lateDossiers = remindersOf(state)
    .filter((r) => r.kind === 'dossier' && r.days < 0 && r.round === state.activeRoundId)
    .map((r) => ({ ...r, codes: r.codes.filter(inScope) }))
    .filter((r) => r.codes.length)
  const lateCount = lateDossiers.reduce((n, r) => n + r.codes.length, 0)
  // tiêu chuẩn làm toàn viện chưa công bố được mức, kèm lý do
  const blockers = stds
    .filter((s) => assignmentOf(state, s.code).applicable)
    .flatMap((s) => {
      const st = R.per[s.code]
      const d = dossierStatus(state, s.code)
      const why = []
      if (st.quality === 'thieu') why.push(`chưa đủ dữ liệu Mức 1 (${st.lv[1].chua} chưa đánh giá)`)
      else if (st.quality === 'none') why.push(`chưa đạt Mức Tiêu chuẩn (Mức 1 Đạt ${pct(st.lv[1].dat / (st.lv[1].total || 1), 1)}, Không đạt ${pct(st.lv[1].khongdat / (st.lv[1].total || 1), 1)})`)
      if (!['approved', 'closed'].includes(d)) why.push(`hồ sơ ${dossierLabel(state, s.code).toLowerCase()}`)
      return why.length ? [{ s, low: belowStandard(st.quality), prio: assignmentOf(state, s.code).priority, text: why.join('; ') }] : []
    })
    .sort((a, b) => b.low - a.low || a.prio - b.prio)
  const chapters = Object.entries(META.chapters)
    .map(([ch, { title }]) => {
      const codes = stds.filter((s) => s.chapter === ch && assignmentOf(state, s.code).applicable).map((s) => s.code)
      return { ch, title, codes, sum: codes.map((x) => sumLevels(R.per[x].lv)).reduce(add, blank()) }
    })
    .filter((c) => c.codes.length)
  const levelText = levels.length < 3 && `tiêu chí Mức ${levels.join(' và ')}`
  const scopeText = [scope.unit ? unitName(state, scope.unit) : 'toàn viện', scope.prio && `ưu tiên ${scope.prio}`, levelText].filter(Boolean).join(', ')
  const snapshot = () => ({
    roundId: round.id,
    roundName: round.name,
    scope: levelText ? `${scopeText} (xếp mức và hồ sơ tính cả tiêu chuẩn)` : scopeText,
    summary: { hospital: R.hospital, dist: R.dist, totals: t, applicable: O.total, approved: O.approved, highRisk: highRisk.length, ...(!closed && { overdue: scopeTasks.filter(isOverdue).length }) },
    blockers: blockers.map((b) => ({ code: b.s.code, text: b.text })),
  })

  return (
    <div className="page">
      <PageHead title="Báo cáo" sub={<>Xuất biểu mẫu theo Kế hoạch (Excel) và báo cáo tiến độ in cho Ban Chỉ đạo. Kỳ: {round?.name}</>} />

      <div className="report-grid no-print">
        <section className="card report">
          <ClipboardList size={22} />
          <h3>Biểu mẫu tự đánh giá (Phụ lục 2)</h3>
          <p className="muted small">Nguyên văn tiêu chí, kết quả, bằng chứng, khoảng trống – nguy cơ, giải pháp, người phụ trách và tổng hợp theo mức.</p>
          <Select aria-label="Phạm vi báo cáo" value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="">Tất cả {unitCodes('').length} tiêu chuẩn áp dụng</option>
            <Options items={state.units.filter((u) => unitCodes(u.id).length).map((u) => [u.id, `${u.name} (${unitCodes(u.id).length})`])} />
          </Select>
          <button className="btn" onClick={() => exportSelfAssessment(state, unitCodes(unit))}>
            <FileSpreadsheet size={16} /> Xuất Excel
          </button>
        </section>
        <section className="card report">
          <Table2 size={22} />
          <h3>Tổng hợp 112 tiêu chuẩn</h3>
          <p className="muted small">Tỷ lệ Đạt theo Mức 1/2/3 và xếp mức của từng tiêu chuẩn, đơn vị chủ trì, lãnh đạo chỉ đạo.</p>
          <button className="btn" onClick={exportSummary}>
            <FileSpreadsheet size={16} /> Xuất Excel
          </button>
        </section>
        <section className="card report">
          <AlertOctagon size={22} />
          <h3>Danh sách Không đạt & khắc phục</h3>
          <p className="muted small">{gapRows.length} tiêu chí Không đạt, sắp theo mức nguy cơ, kèm công việc khắc phục.</p>
          <button className="btn" onClick={exportGaps}>
            <FileSpreadsheet size={16} /> Xuất Excel
          </button>
        </section>
        <section className="card report">
          <Building2 size={22} />
          <h3>Kết quả theo đơn vị</h3>
          <p className="muted small">Phục vụ đánh giá, xếp loại tập thể và thi đua khen thưởng hằng năm.</p>
          <button className="btn" onClick={exportUnits}>
            <FileSpreadsheet size={16} /> Xuất Excel
          </button>
        </section>
        <section className="card report">
          <Activity size={22} />
          <h3>Báo cáo triển khai theo khoa</h3>
          <p className="muted small">Mục tiêu khoa chủ trì: đầu mối, trạng thái thực hiện, hạn, bằng chứng, kết quả; yêu cầu hỗ trợ nhận / gửi; công việc của khoa.</p>
          <Select aria-label="Khoa cần báo cáo" value={repUnit} onChange={(e) => setRepUnit(e.target.value)}>
            <option value="">— Chọn khoa —</option>
            <Options items={rank.map((u) => [u.id, `${unitName(state, u.id)} (${u.total} mục tiêu)`])} />
          </Select>
          <button className="btn" disabled={!repUnit} onClick={() => exportUnit(state, repUnit)}>
            <FileSpreadsheet size={16} /> Xuất Excel
          </button>
        </section>
        <section className="card report">
          <Activity size={22} />
          <h3>Tiến độ thực hiện toàn viện</h3>
          <p className="muted small">Xếp hạng {rank.length} khoa chủ trì theo phễu: có đầu mối, đã triển khai, có bằng chứng, đã thẩm định, quá hạn.</p>
          <button
            className="btn"
            onClick={() =>
              downloadExcel(`Tien-do-theo-khoa_${todayISO()}`, {
                title: 'TIẾN ĐỘ THỰC HIỆN TCCS 01:2026/BYT THEO KHOA CHỦ TRÌ',
                subtitle: `Xuất ngày ${fmtDate(todayISO())}`,
                header: ['Hạng', 'Khoa chủ trì', 'Mục tiêu', 'Mức 1 có đầu mối', 'Có đầu mối', 'Đã triển khai', 'Có bằng chứng', 'Đã thẩm định', 'Chờ duyệt', 'Quá hạn', 'Tiến độ chung'],
                rows: rank.map((u, i) => [i + 1, unitName(state, u.id), u.total, u.m1 ? pct(u.m1focal / u.m1) : '', pct(u.focal / u.total), pct(u.started / u.total), pct(u.evidence / u.total), pct(u.verified / u.total), u.review, u.overdue, pct(u.score)]),
              })
            }
          >
            <FileSpreadsheet size={16} /> Xuất Excel
          </button>
        </section>
        <section className="card report">
          <KanbanSquare size={22} />
          <h3>Công việc đang mở</h3>
          <p className="muted small">{openTasks.length} việc đang mở, {openTasks.filter(isOverdue).length} quá hạn.</p>
          <button className="btn" onClick={exportTasks}>
            <FileSpreadsheet size={16} /> Xuất Excel
          </button>
        </section>
      </div>

      <div className="row-between no-print">
        <h2>Báo cáo tiến độ gửi Ban Chỉ đạo</h2>
        <div className="row-gap wrap">
          <ScopeFilter units={state.units.filter((u) => unitCodes(u.id).length)} value={scope} onChange={setScope} />
          <Select aria-label="Mức tiêu chí" value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">Mọi mức</option>
            <Options items={[1, 2, 3].map((l) => [l, `Mức ${l}`])} />
          </Select>
          <button className="btn primary" onClick={() => window.print()}>
            <Printer size={16} /> In / Lưu PDF
          </button>
        </div>
      </div>

      <SavedReports snapshot={snapshot} round={round} />

      <section className="card print-report">
        <div className="print-title">
          <div>BỆNH VIỆN HỮU NGHỊ ĐA KHOA NGHỆ AN · PHÒNG QUẢN LÝ CHẤT LƯỢNG</div>
          <h2>BÁO CÁO TIẾN ĐỘ TRIỂN KHAI TCCS 01:2026/BYT</h2>
          <div className="muted">
            Kỳ đánh giá: {round?.name} · Phạm vi: {scopeText} ({round?.status === 'closed' ? 'đã chốt' : 'chưa chốt'}) · Thời điểm xuất: {fmtDateTime(new Date())}
          </div>
        </div>
        <h3>1. Kết quả chung</h3>
        <ul>
          <li>
            Đã tự đánh giá {(t.total - t.chua).toLocaleString('vi-VN')}/{t.total.toLocaleString('vi-VN')} tiêu chí ({pct((t.total - t.chua) / (t.total || 1), 1)}); Đạt {t.dat} ({pct(t.dat / (t.total || 1), 1)} số tiêu chí áp dụng), Không đạt {t.khongdat}.
          </li>
          <li>
            {scoped ? 'Mức thấp nhất trong phạm vi báo cáo' : O.ready ? 'Mức chất lượng của bệnh viện' : 'Xếp mức dự kiến của bệnh viện'}: <b>{QUALITY[R.hospital].label}</b>. Số tiêu chuẩn theo mức: Chưa đủ dữ liệu {R.dist.thieu}, Chưa đạt {R.dist.none}, Tiêu chuẩn {R.dist.tc}, Nâng cao {R.dist.nc}, Xuất sắc {R.dist.xs} (trên {R.applicableStd} tiêu chuẩn áp dụng).
          </li>
          <li>
            Đã phê duyệt {O.approved}/{O.total} hồ sơ tiêu chuẩn.{!O.ready && ' Chưa đủ điều kiện công bố mức chất lượng toàn viện.'}
          </li>
          <li>
            Có {highRisk.length} tiêu chí Không đạt với nguy cơ Cao/Rất cao{closed ? '. Kỳ đã chốt nên không tính công việc, tiến độ hiện tại.' : `; ${scopeTasks.length} công việc đang mở, trong đó ${scopeTasks.filter(isOverdue).length} quá hạn.`}
          </li>
          {levelText && (
            <li>
              Số tiêu chí, nguy cơ, công việc và tiến độ chỉ tính {levelText}. Xếp mức, số tiêu chuẩn chưa đạt mức, hồ sơ, tiêu chuẩn cản trở tính cả tiêu chuẩn, không tách theo mức tiêu chí được.
            </li>
          )}
        </ul>
        <h3>2. Kết quả theo mức tiêu chí</h3>
        <Table
          className="compact"
          rows={levels.map((l) => ({ l, ...R.byLevel[l] }))}
          rowKey={(c) => c.l}
          cols={[
            { head: 'Mức', cell: (c) => LEVEL_NAMES[c.l] },
            { head: 'Tổng', className: 'num', cell: (c) => c.total },
            { head: 'Đạt', className: 'num', cell: (c) => c.dat },
            { head: 'Không đạt', className: 'num', cell: (c) => c.khongdat },
            { head: 'Chưa', className: 'num', cell: (c) => c.chua },
            { head: '% Đạt', className: 'num', cell: (c) => pct(c.dat / (c.total || 1), 1) },
          ]}
        />
        <h3>3. Kết quả theo chương</h3>
        <Table
          className="compact stack"
          rows={chapters}
          rowKey={(c) => c.ch}
          cols={[
            { head: 'Chương', cell: (c) => `${c.ch}. ${c.title}` },
            { head: 'Kết quả', width: '30%', cell: (c) => <ResultBar c={c.sum} height={8} /> },
            { head: '% Đạt', className: 'num', cell: (c) => pct(c.sum.dat / (c.sum.total || 1), 1) },
            { head: 'TC chưa đạt mức', className: 'num', cell: (c) => c.codes.filter((x) => belowStandard(R.per[x].quality)).length },
          ]}
        />
        <h3>4. Tiêu chí Không đạt nguy cơ Cao / Rất cao</h3>
        {highRisk.length === 0 ? (
          <p className="muted">Không có.</p>
        ) : (
          <Table
            className="compact stack"
            rows={highRisk}
            rowKey={({ s, c }) => s.code + c.no}
            cols={[
              { head: 'Mã', className: 'nowrap', cell: ({ s, c }) => `${s.code}.${c.no}` },
              { head: 'Tiêu chí', cell: ({ c }) => c.text.split('\n')[0] },
              { head: 'Nguy cơ', className: 'nowrap', cell: ({ risk }) => RISK[risk].label },
              { head: 'Chủ trì', cell: ({ c }) => unitName(state, c.lead) },
              { head: 'Giải pháp', className: 'small', cell: ({ x }) => x.solution },
            ]}
          />
        )}
        <h3>5. Công việc quá hạn</h3>
        {scopeTasks.filter(isOverdue).length === 0 ? (
          <p className="muted">{closed ? 'Kỳ đã chốt nên không lấy công việc hiện tại.' : 'Không có.'}</p>
        ) : (
          <Table
            className="compact stack"
            rows={scopeTasks.filter(isOverdue)}
            cols={[
              { head: 'Công việc', cell: (x) => x.title },
              { head: 'Tiêu chuẩn', cell: (x) => x.standardCode },
              { head: 'Người thực hiện', cell: (x) => personName(state, x.assigneeId) },
              { head: 'Hạn', className: 'nowrap', cell: (x) => fmtDate(x.due) },
            ]}
          />
        )}
        <h3>6. Tiêu chuẩn cản trở xếp mức, công bố ({blockers.length})</h3>
        <Table
          className="compact stack"
          rows={blockers}
          rowKey={(b) => b.s.code}
          cols={[
            {
              head: 'Tiêu chuẩn',
              className: 'nowrap',
              cell: (b) => (
                <>
                  <a href={`#/standards/${b.s.code}?tab=dossier`}>{b.s.code}</a> <small>ƯT{b.prio}</small>
                </>
              ),
            },
            { head: 'Chủ trì', cell: (b) => unitName(state, assignmentOf(state, b.s.code).lead) },
            { head: 'Lý do', className: 'small', cell: (b) => b.text },
          ]}
        />
        <h3>7. Hồ sơ chậm ({lateCount})</h3>
        {lateDossiers.length === 0 ? (
          <p className="muted">Không có.</p>
        ) : (
          <Table
            className="compact"
            rows={lateDossiers}
            rowKey={(r) => r.key}
            cols={[
              { cell: (r) => (r.unsent ? `Còn ${r.codes.length} hồ sơ chưa gửi: ${r.codes.join(', ')}` : r.title) },
              { cell: (r) => (r.people?.length ? r.people.map((id) => personName(state, id)).join(', ') : r.person ? personName(state, r.person) : unitName(state, r.unit)) },
              { className: 'nowrap', cell: (r) => `hạn ${fmtDate(r.due)}` },
            ]}
          />
        )}
        {!closed && <>
        <h3>8. Tiến độ thực hiện mục tiêu</h3>
        <Table
          rows={FUNNEL}
          rowKey={([k]) => k}
          cols={[
            { cell: ([, label]) => label },
            { className: 'num', cell: ([k]) => F.reached[k].toLocaleString('vi-VN') },
            { className: 'num', cell: ([k]) => pct(F.total ? F.reached[k] / F.total : 0) },
          ]}
        />
        {!scoped && !level && <p className="small">
          {escN.length} việc quá hạn hoặc vướng mắc; {escN.filter((e) => e.level >= 2).length} đã báo lên Phòng QLCL, {escN.filter((e) => e.level >= 3).length} lên lãnh đạo chỉ đạo.
        </p>}
        {!scoped && !level && <>
        <h3>9. Khoa chậm tiến độ</h3>
        <Table
          rows={slow}
          cols={[
            { head: 'Khoa', cell: (u) => unitName(state, u.id) },
            { head: 'Mục tiêu', className: 'num', cell: (u) => u.total },
            { head: 'Có đầu mối', className: 'num', cell: (u) => pct(u.focal / u.total) },
            { head: 'Đã thẩm định', className: 'num', cell: (u) => pct(u.verified / u.total) },
            { head: 'Quá hạn', className: 'num', cell: (u) => u.overdue },
          ]}
        />
        </>}
        </>}
        <p className="muted small" style={{ marginTop: 12 }}>
          <QualityBadge q={R.hospital} /> Xếp mức bệnh viện theo tiêu chuẩn có mức thấp nhất; còn tiêu chí chưa đánh giá thì tiêu chuẩn ghi Chưa đủ dữ liệu.
        </p>
      </section>
    </div>
  )
}
