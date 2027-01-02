// Tệp sao lưu là một JSON: dòng đầu là dữ liệu, sau đó mỗi tệp minh chứng một dòng.
// Ghi, đọc từng dòng nên không vướng giới hạn độ dài chuỗi của trình duyệt (khoảng 500 MB) và ít tốn bộ nhớ.
const END = '\n]}'

// files: các Blob, mỗi Blob là JSON { id, name, type, data } của một tệp
export const backupBlob = (state, files) =>
  new Blob([JSON.stringify({ ...state, files: [] }).slice(0, -2), ...files.flatMap((f, i) => [i ? ',\n' : '\n', f]), END], { type: 'application/json' })

async function* linesOf(file) {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader()
  let line = ''
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    const parts = r.value.split('\n')
    for (const p of parts.slice(0, -1)) {
      yield line + p
      line = ''
    }
    line += parts.at(-1)
  }
  yield line
}

const parse = async (text, error) => {
  try {
    return JSON.parse(await text)
  } catch {
    throw new Error(error)
  }
}

async function* filesIn(lines) {
  for await (const line of lines) {
    if (line === END.trim()) return
    yield await parse(line.endsWith(',') ? line.slice(0, -1) : line, 'Tệp sao lưu bị hỏng hoặc chưa tải về hết')
  }
  throw new Error('Tệp sao lưu bị thiếu phần cuối, có thể chưa tải về hết')
}

// Trả về { data, files }; files đọc dần bằng for await. Tệp của bản trước không chia dòng như vậy thì đọc cả tệp.
export async function readBackup(file) {
  const lines = linesOf(file)
  const { value: head } = await lines.next()
  const split = head.endsWith('"files":[')
  const { files = [], ...data } = (await parse(split ? head + END : file.text(), 'Tệp bị hỏng hoặc không phải tệp sao lưu')) || {}
  if (!data.version || !data.assessments || !Array.isArray(data.people) || !Array.isArray(files)) throw new Error('Tệp không đúng định dạng sao lưu của hệ thống')
  return { data, files: split ? filesIn(lines) : files }
}
