// Ô soạn thảo có định dạng, thanh công cụ kiểu Word. Nội dung lưu dạng { html, text }:
// text dùng cho tìm kiếm, phần chấm và tệp Excel; html chỉ để hiện lại định dạng.
import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TextAlign } from '@tiptap/extension-text-align'
import { BackgroundColor, Color, FontSize, TextStyle } from '@tiptap/extension-text-style'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import { Slice } from '@tiptap/pm/model'
import {
  Undo2, Redo2, Bold, Italic, Underline, Strikethrough, Baseline, Highlighter, List, ListOrdered, ListIndentIncrease, ListIndentDecrease,
  TextAlignStart, TextAlignCenter, TextAlignEnd, TextAlignJustify, Link2, Table, RemoveFormatting, Ellipsis,
} from 'lucide-react'
import { safeUrl } from '../lib/report'
import { Options, Select } from './ui'

const extensions = (placeholder) => [
  StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false, codeBlock: false, link: { openOnClick: false, defaultProtocol: 'https' } }),
  TextStyle, Color, BackgroundColor, FontSize,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TableKit,
  Placeholder.configure({ placeholder }),
]

const SIZES = ['10pt', '11pt', '12pt', '13pt', '14pt', '16pt', '18pt', '20pt', '24pt']
const ALIGNS = [
  ['left', 'Căn trái', TextAlignStart],
  ['center', 'Căn giữa', TextAlignCenter],
  ['right', 'Căn phải', TextAlignEnd],
  ['justify', 'Căn đều hai bên', TextAlignJustify],
]
const INK = [['#1b2330', 'Đen'], ['#5b6676', 'Xám'], ['#b42526', 'Đỏ'], ['#a4441a', 'Cam'], ['#8a5a00', 'Nâu'], ['#08751a', 'Xanh lá'], ['#1b64be', 'Xanh dương'], ['#6a4ce2', 'Tím']]
const MARKER = [['#fff1a8', 'Vàng'], ['#c9f2cf', 'Xanh lá'], ['#cfe5ff', 'Xanh dương'], ['#ffd6d6', 'Hồng'], ['#ffe0c2', 'Cam'], ['#e3dbff', 'Tím']]

// Chữ thuần: giữ dấu đầu dòng, số thứ tự và ngăn cột của bảng
function plainText(node, prefix = '') {
  const out = []
  node.forEach((n) => {
    const name = n.type.name
    if (name === 'bulletList' || name === 'orderedList') {
      n.forEach((item, __, j) => {
        const mark = name === 'bulletList' ? '- ' : `${n.attrs.type === 'a' && j < 26 ? String.fromCharCode(97 + j) : (n.attrs.start || 1) + j}. `
        const lines = plainText(item, `${prefix}  `).split('\n')
        out.push(prefix + mark + lines[0].trimStart(), ...lines.slice(1))
      })
    } else if (name === 'table') {
      n.forEach((row) => {
        const cells = []
        row.forEach((c) => cells.push(plainText(c).replace(/\n/g, ' ')))
        out.push(prefix + cells.join(' | '))
      })
    } else if (name === 'blockquote') out.push(plainText(n, prefix))
    else if (name !== 'horizontalRule') out.push(prefix + n.textBetween(0, n.content.size, '\n', (x) => (x.type.name === 'hardBreak' ? '\n' : '')))
  })
  return out.join('\n')
}

// Word dán danh sách thành các đoạn thường kèm dấu "·" hoặc "1."; dựng lại thành danh sách thật
function cleanPaste(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const el of doc.querySelectorAll('[style*="font-size"]')) {
    const m = el.style.fontSize.match(/^([\d.]+)pt$/)
    if (m) el.style.fontSize = `${Math.round(m[1])}pt`
  }
  let stack = []
  for (const p of [...doc.body.querySelectorAll('p')]) {
    const lv = (p.getAttribute('style') || '').match(/mso-list:[^;]*level(\d)/)
    if (!lv) continue
    const marker = [...p.querySelectorAll('span')].find((s) => /mso-list:\s*ignore/i.test(s.getAttribute('style') || ''))
    const mark = marker?.textContent || ''
    const tag = /^\s*(\d+|[a-z]{1,4})[.)]/i.test(mark) ? 'ol' : 'ul'
    marker?.remove()
    const level = Number(lv[1])
    if (!stack.length || p.previousElementSibling !== stack[0].list) stack = []
    while (stack.length && stack[stack.length - 1].level > level) stack.pop()
    let top = stack[stack.length - 1]
    if (!top || top.level < level) {
      const list = doc.createElement(tag)
      if (tag === 'ol' && /^\s*[a-z][.)]/.test(mark)) list.type = 'a'
      if (top) top.list.lastElementChild.append(list)
      else p.before(list)
      stack.push((top = { level, list }))
    }
    const li = doc.createElement('li')
    p.removeAttribute('style')
    li.append(p)
    top.list.append(li)
  }
  return doc.body.innerHTML
}

function Tool({ label, I, on, run, disabled }) {
  return (
    // giữ vùng chữ đang chọn khi bấm nút
    <button type="button" className={`rt-btn ${on ? 'on' : ''}`} title={label} aria-label={label} aria-pressed={on} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      <I size={16} />
    </button>
  )
}

function Pop({ label, I, on, children }) {
  const [open, setOpen] = useState(false)
  const [left, setLeft] = useState(false)
  const ref = useRef()
  useEffect(() => {
    if (!open) return
    const h = (e) => !ref.current?.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  return (
    <span
      className="rt-pop-wrap"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        e.stopPropagation()
        setOpen(false)
      }}
    >
      <button type="button" className={`rt-btn ${on || open ? 'on' : ''}`} title={label} aria-label={label} aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => {
          // nút nằm gần mép trái thì mở sang phải
          setLeft(ref.current.getBoundingClientRect().left - ref.current.closest('.rt').getBoundingClientRect().left < 330)
          setOpen(!open)
        }}
      >
        <I size={16} />
      </button>
      {open && <span className={`rt-pop ${left ? 'left' : ''}`}>{children(() => setOpen(false))}</span>}
    </span>
  )
}

function Swatches({ list, none, pick }) {
  return (
    <span className="rt-swatches">
      {list.map(([c, name]) => (
        <button key={c} type="button" title={name} aria-label={name} style={{ background: c }} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)} />
      ))}
      <button type="button" className="link-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(null)}>
        {none}
      </button>
    </span>
  )
}

function LinkForm({ editor, close }) {
  const [url, setUrl] = useState(editor.getAttributes('link').href || '')
  const ok = safeUrl(url)
  const apply = () => {
    if (!ok) return
    const chain = editor.chain().focus().extendMarkRange('link')
    if (editor.state.selection.empty && !editor.isActive('link')) chain.insertContent({ type: 'text', text: url.trim(), marks: [{ type: 'link', attrs: { href: ok } }] }).run()
    else chain.setLink({ href: ok }).run()
    close()
  }
  return (
    <span className="rt-link">
      <input
        autoFocus
        value={url}
        aria-label="Đường dẫn liên kết"
        placeholder="Dán đường dẫn…"
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          apply()
        }}
      />
      <button type="button" className="btn sm primary" disabled={!ok} onClick={apply}>
        Chèn
      </button>
      {editor.isActive('link') && (
        <button type="button" className="btn sm" onClick={() => (editor.chain().focus().extendMarkRange('link').unsetLink().run(), close())}>
          Bỏ
        </button>
      )}
    </span>
  )
}

const MORE_KEY = 'bvna-rt-more'

function Toolbar({ editor }) {
  // nhớ lựa chọn mở rộng của người dùng
  const [more, setMore] = useState(() => localStorage.getItem(MORE_KEY) === '1')
  const toggle = () => {
    localStorage.setItem(MORE_KEY, more ? '0' : '1')
    setMore(!more)
  }
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: [1, 2, 3].find((l) => e.isActive('heading', { level: l })) || 0,
      size: e.getAttributes('textStyle').fontSize || '',
      color: e.getAttributes('textStyle').color,
      mark: e.getAttributes('textStyle').backgroundColor,
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      ul: e.isActive('bulletList'),
      ol: e.isActive('orderedList'),
      link: e.isActive('link'),
      table: e.isActive('table'),
      align: ALIGNS.find(([a]) => e.isActive({ textAlign: a }))?.[0] || 'left',
      undo: e.can().undo(),
      redo: e.can().redo(),
      sink: e.can().sinkListItem('listItem'),
      lift: e.can().liftListItem('listItem'),
    }),
  })
  const c = () => editor.chain().focus()
  const tableOps = s.table
    ? [
        ['Thêm hàng bên dưới', () => c().addRowAfter().run()],
        ['Thêm cột bên phải', () => c().addColumnAfter().run()],
        ['Xóa hàng', () => c().deleteRow().run()],
        ['Xóa cột', () => c().deleteColumn().run()],
        ['Gộp hoặc tách ô', () => c().mergeOrSplit().run()],
        ['Xóa bảng', () => c().deleteTable().run()],
      ]
    : [2, 3, 4].map((n) => [`Chèn bảng ${n} cột`, () => c().insertTable({ rows: 3, cols: n, withHeaderRow: true }).run()])
  return (
    <div className="rt-bar" role="toolbar" aria-label="Định dạng văn bản">
      <span className="rt-group">
        <Tool label="Đậm (Ctrl+B)" I={Bold} on={s.bold} run={() => c().toggleBold().run()} />
        <Tool label="Nghiêng (Ctrl+I)" I={Italic} on={s.italic} run={() => c().toggleItalic().run()} />
        <Tool label="Gạch chân (Ctrl+U)" I={Underline} on={s.underline} run={() => c().toggleUnderline().run()} />
      </span>
      <span className="rt-group">
        <Tool label="Danh sách dấu đầu dòng" I={List} on={s.ul} run={() => c().toggleBulletList().run()} />
        <Tool label="Danh sách đánh số" I={ListOrdered} on={s.ol} run={() => c().toggleOrderedList().run()} />
      </span>
      <span className="rt-group">
        <Pop label="Chèn liên kết" I={Link2} on={s.link}>
          {(close) => <LinkForm editor={editor} close={close} />}
        </Pop>
        <Pop label="Bảng" I={Table} on={s.table}>
          {(close) =>
            tableOps.map(([label, fn]) => (
              <button key={label} type="button" className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => (fn(), close())}>
                {label}
              </button>
            ))
          }
        </Pop>
      </span>
      <button type="button" className={`rt-btn rt-more ${more ? 'on' : ''}`} title={more ? 'Thu gọn công cụ' : 'Thêm công cụ'} aria-label="Thêm công cụ" aria-expanded={more} onMouseDown={(e) => e.preventDefault()} onClick={toggle}>
        <Ellipsis size={16} />
      </button>
      {more && (
        <div className="rt-extra">
          <span className="rt-group">
            <Select value={s.block} aria-label="Kiểu đoạn" onChange={(e) => (Number(e.target.value) ? c().setHeading({ level: Number(e.target.value) }).run() : c().setParagraph().run())}>
              <option value={0}>Đoạn văn</option>
              <option value={1}>Tiêu đề 1</option>
              <option value={2}>Tiêu đề 2</option>
              <option value={3}>Tiêu đề 3</option>
            </Select>
            <Select value={s.size} aria-label="Cỡ chữ" onChange={(e) => (e.target.value ? c().setFontSize(e.target.value).run() : c().unsetFontSize().run())}>
              <option value="">Cỡ chữ</option>
              <Options items={[...new Set([...SIZES, s.size].filter(Boolean))].map((x) => [x, x.replace('pt', '')])} />
            </Select>
          </span>
          <span className="rt-group">
            <Tool label="Gạch ngang chữ" I={Strikethrough} on={s.strike} run={() => c().toggleStrike().run()} />
            <Pop label="Màu chữ" I={Baseline} on={!!s.color}>
              {(close) => <Swatches list={INK} none="Màu mặc định" pick={(x) => ((x ? c().setColor(x) : c().unsetColor()).run(), close())} />}
            </Pop>
            <Pop label="Tô nền chữ" I={Highlighter} on={!!s.mark}>
              {(close) => <Swatches list={MARKER} none="Bỏ tô nền" pick={(x) => ((x ? c().setBackgroundColor(x) : c().unsetBackgroundColor()).run(), close())} />}
            </Pop>
          </span>
          <span className="rt-group">
            {ALIGNS.map(([a, label, I]) => (
              <Tool key={a} label={label} I={I} on={s.align === a} run={() => c().setTextAlign(a).run()} />
            ))}
          </span>
          <span className="rt-group">
            <Tool label="Lùi vào một cấp (Tab)" I={ListIndentIncrease} disabled={!s.sink} run={() => c().sinkListItem('listItem').run()} />
            <Tool label="Lùi ra một cấp (Shift+Tab)" I={ListIndentDecrease} disabled={!s.lift} run={() => c().liftListItem('listItem').run()} />
          </span>
          <span className="rt-group">
            <Tool label="Hoàn tác (Ctrl+Z)" I={Undo2} disabled={!s.undo} run={() => c().undo().run()} />
            <Tool label="Làm lại (Ctrl+Y)" I={Redo2} disabled={!s.redo} run={() => c().redo().run()} />
          </span>
          <span className="rt-group">
            <Tool label="Xóa định dạng" I={RemoveFormatting} run={() => c().unsetAllMarks().clearNodes().unsetTextAlign().run()} />
          </span>
        </div>
      )}
    </div>
  )
}

// Chữ thuần (dữ liệu cũ) → tài liệu, mỗi dòng một đoạn
const fromText = (text) => ({ type: 'doc', content: (text || '').split('\n').map((x) => ({ type: 'paragraph', content: x ? [{ type: 'text', text: x }] : [] })) })
const contentOf = (html, text) => html || fromText(text)

// onChange({ html, text }); nội dung ban đầu chỉ đọc một lần
export function RichEditor({ html, text, onChange, label, placeholder = '', autoFocus = false }) {
  const touched = useRef(false)
  const cb = useRef(onChange)
  useEffect(() => {
    cb.current = onChange
  })
  const touch = () => {
    touched.current = true
  }
  const editor = useEditor({
    extensions: extensions(placeholder),
    content: contentOf(html, text),
    autofocus: autoFocus && 'end',
    editorProps: {
      attributes: { class: 'rt-doc', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label },
      transformPastedHTML: cleanPaste,
      // dán vào dòng trống: giữ cả kiểu đoạn (căn lề, tiêu đề) của dòng đầu
      transformPasted: (slice, view) => {
        const { $from, empty } = view.state.selection
        const first = slice.content.firstChild
        const styled = first?.type.name === 'heading' || (first?.attrs.textAlign && first.attrs.textAlign !== 'left')
        return empty && !$from.parent.content.size && slice.openStart === 1 && styled ? new Slice(slice.content, 0, slice.openEnd) : slice
      },
    },
    onUpdate: ({ editor: e }) => {
      // bỏ qua chỉnh sửa tự động lúc mở, chưa phải người dùng nhập
      if (!touched.current) return
      const t = plainText(e.state.doc).trim()
      cb.current(t ? { html: e.getHTML(), text: t } : { html: '', text: '' })
    },
  })
  if (!editor) return null
  return (
    <div className="rt" onPointerDownCapture={touch} onClickCapture={touch} onKeyDownCapture={touch} onBeforeInputCapture={touch} onPasteCapture={touch} onDropCapture={touch}>
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  )
}

// Hiện nội dung đã định dạng; đi qua cùng bộ quy tắc nên mã lạ trong html bị loại
export function RichView({ html }) {
  const editor = useEditor({ extensions: extensions(''), content: html, editable: false, editorProps: { attributes: { class: 'rt-doc rt-read' } } }, [html])
  return <EditorContent editor={editor} />
}
