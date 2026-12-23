import cookieParser from 'cookie-parser'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import { config, HttpError } from './config.js'
import { errorHandler } from './http/error-handler.js'
import authRouter from './routes/auth.js'

const app = express()

app.disable('x-powered-by')
app.use(helmet())
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || origin === config.FRONTEND_ORIGIN) {
        callback(null, true)
        return
      }

      callback(new HttpError(403, 'This origin is not allowed to access the API.'))
    },
    credentials: true,
  }),
)
app.use(express.json({ limit: '16kb' }))
app.use(cookieParser())

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' })
})

app.use(
  '/api/auth',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_request, response) {
      response.status(429).json({
        error: 'Too many authentication attempts. Please wait and try again.',
      })
    },
  }),
  authRouter,
)

app.use((_request, response) => {
  response.status(404).json({ error: 'The requested API endpoint does not exist.' })
})

app.use(errorHandler)

export default app
