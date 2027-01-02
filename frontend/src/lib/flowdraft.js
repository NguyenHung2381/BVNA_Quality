// Bản vẽ quy trình chưa lưu của từng kỳ, giữ trong bộ nhớ khi chuyển trang: { flow, base, past, next, group, sent }; base là bản đã lưu lúc bắt đầu sửa,
// past là các bản trước để hoàn tác, next là các bản đã hoàn tác để làm lại. sent: bản đã bấm Lưu, chờ máy chủ nhận mới bỏ bản vẽ
import { same } from './records'
import { getSnapshot } from './sync'

export const drafts = {}
export const isSending = (round) => !!drafts[round.id]?.sent && same(round.flow, drafts[round.id].sent)
// hoàn tác hết về bản đã lưu thì không còn gì để lưu; máy chủ không nhận bản đã gửi thì lại là chưa lưu
export const isUnsaved = (round) => !!drafts[round.id] && drafts[round.id].flow !== drafts[round.id].base && !isSending(round)
window.addEventListener('beforeunload', (e) => getSnapshot().state?.rounds.some(isUnsaved) && e.preventDefault())
