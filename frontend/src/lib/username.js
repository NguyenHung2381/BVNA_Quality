// Tên đăng nhập, dùng chung cho giao diện và máy chủ
import { fold } from '../data/catalog.js'

// Tên + chữ cái đầu của họ, đệm: Nguyễn Văn An → annv; trùng thì annv2, annv3…
export function usernameFor(name, taken) {
  const words = fold(name).split(/[^a-z0-9]+/).filter(Boolean)
  const base = ((words.pop() || '') + words.map((w) => w[0]).join('')).slice(0, 40).padEnd(3, '0') // tên đăng nhập từ 3 ký tự
  return firstFree(base, taken)
}
export function firstFree(base, taken) {
  let username = base
  for (let n = 2; taken.includes(username); n++) username = `${base}${n}`
  return username
}
