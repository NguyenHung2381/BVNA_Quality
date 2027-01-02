// Xuất dữ liệu: Excel (bảng HTML mà Excel mở được, hoặc .xlsx khi cần nhập lại), JSON sao lưu
import { writeXlsx } from './xlsx.js'

export function download(name, blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    URL.revokeObjectURL(a.href)
    a.remove()
  }, 500)
}

const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br style="mso-data-placement:same-cell"/>')

// In từ Excel: khổ A4, bảng vừa bề ngang trang
const PAGE =
  '<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Sheet1</x:Name><x:WorksheetOptions><x:FitToPage/><x:Print><x:FitHeight>0</x:FitHeight><x:ValidPrinterInfo/><x:PaperSizeIndex>9</x:PaperSizeIndex></x:Print></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->'

// rows: mảng mảng; header: mảng tiêu đề cột; title: dòng tiêu đề
export function downloadExcel(filename, { title, subtitle, header, rows }) {
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="utf-8"><style>
td,th{border:0.5pt solid #999;font-family:'Times New Roman';font-size:12pt;vertical-align:top;mso-number-format:"\\@"}
th{background:#dde7f3;font-weight:bold}
.n{mso-number-format:General}
.t{font-size:14pt;font-weight:bold;border:none}.s{border:none;font-style:italic}
@page{margin:.5in .4in;mso-page-orientation:landscape}
</style>${PAGE}</head><body><table>
${title ? `<tr><td class="t" colspan="${header.length}">${esc(title)}</td></tr>` : ''}
${subtitle ? `<tr><td class="s" colspan="${header.length}">${esc(subtitle)}</td></tr>` : ''}
<tr>${header.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>
${rows.map((r) => `<tr>${r.map((c) => `<td${typeof c === 'number' ? ` class="n" x:num="${c}"` : ''}>${esc(c)}</td>`).join('')}</tr>`).join('\n')}
</table></body></html>`
  download(filename.endsWith('.xls') ? filename : filename + '.xls', new Blob(['﻿' + html], { type: 'application/vnd.ms-excel' }))
}

export const downloadXlsx = async (filename, table) => download(filename, await writeXlsx(table))

export function downloadJSON(filename, data) {
  download(filename, new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }))
}
