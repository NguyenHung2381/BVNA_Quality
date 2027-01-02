import { useState } from 'react'
import { Modal, DateInput, Field, PeoplePicker, Options, ModalFoot, Select, need, pastDue } from './ui'
import { useStore, useMe, canSetLead, canManageScope, unitName, personName } from '../store'
import { STD_BY_CODE } from '../data/catalog'
import { leaderOf, leadersOf, networkOf, parseKey, resolveResp, scopeLabel, ACK } from '../lib/resp'
import { critOf } from '../lib/rules'

// Phân công 1 phạm vi: tiêu chuẩn (key = mã), mức (mã@mức) hoặc tiêu chí (mã#số)
export default function RespModal({ respKey, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const p = parseKey(respKey)
  const std = STD_BY_CODE[p.code]
  const level = p.scope === 'crit' ? critOf(state.overrides, p.code, p.no)?.level : p.level
  const cur = resolveResp(state, p.code, level, p.scope === 'crit' ? p.no : undefined)
  const parent = p.scope === 'std' ? null : resolveResp(state, p.code, p.scope === 'crit' ? level : undefined)
  const own = state.resp?.[respKey] || {}
  const leader = leaderOf(state, p.code)

  const [f, setF] = useState(() => ({
    lead: p.scope === 'std' ? cur.lead || '' : own.lead || '',
    leader: leader || '',
    focal: own.focal || '',
    support: p.scope === 'std' ? cur.support : own.support || [],
    note: own.note || '',
    proof: own.proof || '',
    due: (p.scope === 'std' ? state.overrides[p.code]?.due : own.due) || '',
  }))
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))

  const leadNow = f.lead || parent?.lead || null
  const leadChanged = p.scope === 'std' ? (f.lead || null) !== (cur.lead || null) : (f.lead || null) !== (own.lead || null)
  // không chỉ định thì theo cấp trên nếu cùng khoa chủ trì, còn lại là đầu mối trực tiếp của khoa
  const defaultFocal = leadNow === parent?.lead ? parent.focal : networkOf(state, leadNow)[0]?.id
  const people = state.people.filter((x) => x.unitId === leadNow)
  const inheritedSupport = parent ? parent.support : []
  const ownSupport = f.support.filter((u) => u !== leadNow && !inheritedSupport.includes(u))
  const editLead = canSetLead(me)
  const editFocal = canManageScope(me, leadNow)

  const leaderChanged = !!leader && f.leader !== leader
  const noLeader = editLead && !!leadNow && !f.leader // giao khoa thì phải có lãnh đạo chỉ đạo

  const [reason, setReason] = useState('')

  const save = () => {
    const patch = { focal: f.focal || null }
    if (editLead) {
      Object.assign(patch, { note: f.note.trim(), proof: f.proof.trim(), due: f.due })
      patch.lead = f.lead || null
      patch.support = ownSupport
      if (f.leader !== (leader || '')) patch.leader = f.leader
    }
    const changed = [
      leadChanged && `chủ trì ${unitName(state, cur.lead)} → ${unitName(state, leadNow)}`,
      'leader' in patch && `lãnh đạo chỉ đạo ${personName(state, leader)} → ${personName(state, f.leader)}`,
    ].filter(Boolean)
    api.setResp(respKey, patch, `Phân công ${scopeLabel(respKey)}${changed.length ? `: ${changed.join('; ')}` : ''}${reason.trim() ? `. Lý do: ${reason.trim()}` : ''}`)
    onClose()
  }

  return (
    <Modal
      title={`Phân công ${scopeLabel(respKey)}`}
      onClose={onClose}
      footer={
        <ModalFoot onClose={onClose} onClick={save} why={!editLead && !editFocal ? 'Bạn không có quyền sửa phân công này' : need(noLeader && 'lãnh đạo chỉ đạo', (leadChanged || leaderChanged) && !reason.trim() && 'lý do, căn cứ thay đổi')}>
          Lưu
        </ModalFoot>
      }
    >
      {p.scope === 'crit' && <div className="callout small resp-quote">{critOf(state.overrides, p.code, p.no)?.text}</div>}
      {p.scope === 'level' && <div className="callout small resp-quote">{std.levels[p.level]}</div>}
      <div className="form-grid">
        <Field
          label="Khoa chủ trì"
          full
          hint={p.scope === 'std' ? 'Mặc định cho cả 3 mức và mọi tiêu chí.' : 'Để "Kế thừa" nếu giống cấp trên; chỉ chọn khoa khác khi cần tách riêng.'}
        >
          <Select value={f.lead} disabled={!editLead} onChange={(e) => setF((x) => ({ ...x, lead: e.target.value, focal: '' }))}>
            {p.scope === 'std' ? <option value="">— Chưa xác định —</option> : <option value="">— Kế thừa: {unitName(state, parent?.lead)} —</option>}
            <Options items={state.units} />
          </Select>
        </Field>
        <Field
          label={`Lãnh đạo chỉ đạo${editLead ? ' *' : ''}`}
          full
          hint={noLeader ? 'Chưa có lãnh đạo nào phụ trách, chọn ở đây rồi mới giao cho khoa được.' : 'Người trong Ban Giám đốc phụ trách cả tiêu chuẩn.'}
        >
          <Select value={f.leader} disabled={!editLead} onChange={(e) => set('leader', e.target.value)}>
            <option value="">— Chưa phân —</option>
            <Options items={leadersOf(state).map((l) => [l.id, `${l.name} · ${l.title}`])} />
          </Select>
        </Field>
        {(leadChanged || leaderChanged) && (
          <Field label="Lý do, căn cứ thay đổi *" full>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Biên bản họp Ban Chỉ đạo số…" />
          </Field>
        )}
        <Field
          label="Người đầu mối"
          full
          hint={!leadNow ? 'Chọn khoa chủ trì trước.' : !editFocal ? `Do trưởng ${unitName(state, leadNow)} hoặc QLCL chỉ định.` : `Người của ${unitName(state, leadNow)}.`}
        >
          <Select value={f.focal} disabled={!editFocal || !leadNow} onChange={(e) => set('focal', e.target.value)}>
            <option value="">{defaultFocal ? `— Kế thừa: ${personName(state, defaultFocal)} —` : '— Chưa chỉ định —'}</option>
            <Options items={people.map((x) => [x.id, `${x.name} · ${x.title}`])} />
          </Select>
          {leadNow && people.length <= 1 && <span className="field-hint">Khoa này mới có {people.length} người trong hệ thống — thêm nhân viên ở mục Tài khoản.</span>}
        </Field>
        <div className="field full">
          <PeoplePicker
            label="Khoa hỗ trợ"
            noun="khoa, phòng"
            people={state.units}
            exclude={[leadNow, ...inheritedSupport]}
            value={ownSupport}
            onChange={(ids) => set('support', ids)}
            disabled={!editLead}
          />
          {inheritedSupport.some((u) => u !== leadNow) && (
            <div className="chips">
              {inheritedSupport
                .filter((u) => u !== leadNow)
                .map((u) => (
                  <span key={u} className="chip on inherited" title="Kế thừa từ cấp trên">
                    {unitName(state, u)}
                  </span>
                ))}
            </div>
          )}
          {p.scope !== 'std' && <span className="field-hint">Khoa đã hỗ trợ ở cấp trên được giữ nguyên; chọn thêm khoa chỉ hỗ trợ phạm vi này.</span>}
        </div>
        <Field label="Yêu cầu của Phòng QLCL: việc cần làm" full hint={p.scope === 'crit' ? 'Để trống thì theo yêu cầu ghi ở mức hoặc tiêu chuẩn.' : 'Áp dụng cho mọi tiêu chí bên trong; mức, tiêu chí nào khác thì ghi riêng.'}>
          <textarea rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} placeholder={parent?.req.note || 'VD: ban hành quy trình, tập huấn toàn khoa, giám sát hằng tháng'} disabled={!editLead} />
        </Field>
        <Field label="Minh chứng cần có" full>
          <textarea rows={2} value={f.proof} onChange={(e) => set('proof', e.target.value)} placeholder={parent?.req.proof || 'VD: quy trình đã ban hành, biên bản giám sát'} disabled={!editLead} />
        </Field>
        <Field label="Hạn hoàn thành" hint={pastDue(f) || 'Để trống thì theo cấp trên, rồi theo mốc ở Lộ trình.'}>
          <DateInput value={f.due} onChange={(e) => set('due', e.target.value)} disabled={!editLead} />
        </Field>
      </div>
      <div className="muted small resp-foot">
        Trạng thái nhận hiện tại: <span className={`badge ${ACK[cur.ackStatus].cls}`}>{ACK[cur.ackStatus].label}</span>
        {leadChanged && ' · Đổi khoa chủ trì thì phải gửi lại cho khoa mới và xóa đầu mối cũ, kể cả ở mức, tiêu chí bên trong chưa tách riêng.'}
      </div>
    </Modal>
  )
}
