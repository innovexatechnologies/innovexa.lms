import app from './app.js'
import { config } from './config.js'

app.listen(config.PORT, () => {
  console.log(`INNOVEXA.LMS API listening on port ${config.PORT}`)
})
