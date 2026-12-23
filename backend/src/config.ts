import 'dotenv/config'
import { z } from 'zod'

const environmentSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5173'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  SESSION_SECRET: z.string().optional(),
})

const parsedEnvironment = environmentSchema.safeParse(process.env)

if (!parsedEnvironment.success) {
  throw new Error(`Invalid backend environment: ${z.prettifyError(parsedEnvironment.error)}`)
}

export const config = parsedEnvironment.data

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export function requireDatabaseConfig() {
  if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY) {
    throw new HttpError(
      503,
      'Authentication is not configured yet. Add SUPABASE_URL and the server-only SUPABASE_SERVICE_ROLE_KEY to backend/.env.',
    )
  }
}

export function requireSessionSecret() {
  if (!config.SESSION_SECRET || config.SESSION_SECRET.length < 32) {
    throw new HttpError(
      503,
      'Authentication is not configured yet. Set SESSION_SECRET to a random value of at least 32 characters.',
    )
  }

  return config.SESSION_SECRET
}
