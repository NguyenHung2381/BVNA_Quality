import { app, seed } from './app.js'
import { migrate } from './db.js'

await migrate()
await seed(process.env.ADMIN_PASSWORD)
const port = process.env.PORT || 3000
app.listen(port, (e) => {
  if (e) throw e
  console.log(`Máy chủ đang chạy ở cổng ${port}`)
})
