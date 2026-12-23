import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { Router, type Response } from 'express'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { config, HttpError, requireSessionSecret } from '../config.js'
import { asyncHandler } from '../http/async-handler.js'
import { getServiceClient } from '../db/supabase.js'

const authRouter = Router()
const sessionCookieName = 'innovexa_session'
const sessionDurationSeconds = 60 * 60 * 8

const emailSchema = z.string().trim().email().max(254)
const passwordBytesSchema = z
  .string()
  .max(72)
  .refine((password) => Buffer.byteLength(password, 'utf8') <= 72, {
    message: 'Password must be no longer than 72 UTF-8 bytes.',
  })
const loginSchema = z.object({
  email: emailSchema,
  password: passwordBytesSchema.min(1),
  role: z.enum(['admin', 'student', 'teacher']),
})
const registrationSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: passwordBytesSchema.min(8),
  role: z.enum(['student', 'teacher']),
})

function setSessionCookie(response: Response, userId: string) {
  const token = jwt.sign({ sessionId: randomUUID() }, requireSessionSecret(), {
    subject: userId,
    expiresIn: sessionDurationSeconds,
  })

  response.cookie(sessionCookieName, token, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: sessionDurationSeconds * 1000,
  })
}

authRouter.post(
  '/register',
  asyncHandler(async (request, response) => {
    const parsed = registrationSchema.safeParse(request.body)
    if (!parsed.success) {
      throw new HttpError(400, z.prettifyError(parsed.error))
    }

    const fullName = parsed.data.fullName
    const email = parsed.data.email.toLowerCase()
    const passwordHash = await bcrypt.hash(parsed.data.password, 12)
    const database = getServiceClient()

    const { data: createdUser, error } = await database
      .from('users')
      .insert({
        full_name: fullName,
        email,
        password_hash: passwordHash,
        role: parsed.data.role,
        status: 'pending',
      })
      .select('id')
      .single()

    if (error?.code === '23505') {
      throw new HttpError(409, 'An account with this email address already exists.')
    }
    if (error) {
      throw error
    }

    response.status(201).json({
      message:
        'Your account request has been submitted. You can sign in once an administrator approves it.',
      userId: createdUser.id,
    })
  }),
)

authRouter.post(
  '/login',
  asyncHandler(async (request, response) => {
    const parsed = loginSchema.safeParse(request.body)
    if (!parsed.success) {
      throw new HttpError(400, z.prettifyError(parsed.error))
    }

    const email = parsed.data.email.toLowerCase()
    const database = getServiceClient()
    const { data: user, error } = await database
      .from('users')
      .select('id, full_name, email, password_hash, role, status')
      .eq('email', email)
      .maybeSingle()

    if (error) {
      throw error
    }

    const passwordMatches = user
      ? await bcrypt.compare(parsed.data.password, user.password_hash)
      : false

    if (!user || !passwordMatches || user.role !== parsed.data.role) {
      throw new HttpError(401, 'Email, password, or portal is incorrect.')
    }

    if (user.status === 'pending') {
      throw new HttpError(
        403,
        'Your account is awaiting administrator approval. Please try again later.',
      )
    }
    if (user.status !== 'active') {
      throw new HttpError(403, 'This account is not currently active.')
    }

    setSessionCookie(response, user.id)
    response.json({
      message: `Signed in to the ${user.role} portal.`,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
      },
    })
  }),
)

authRouter.get(
  '/me',
  asyncHandler(async (request, response) => {
    const token = request.cookies?.[sessionCookieName]
    if (typeof token !== 'string') {
      throw new HttpError(401, 'You are not signed in.')
    }

    let userId: string
    try {
      const decoded = jwt.verify(token, requireSessionSecret())
      if (typeof decoded === 'string' || typeof decoded.sub !== 'string') {
        throw new Error('Invalid session claims.')
      }
      userId = decoded.sub
    } catch {
      response.clearCookie(sessionCookieName, { path: '/api/auth' })
      throw new HttpError(401, 'Your session has expired. Please sign in again.')
    }

    const { data: user, error } = await getServiceClient()
      .from('users')
      .select('id, full_name, email, role, status')
      .eq('id', userId)
      .maybeSingle()

    if (error) {
      throw error
    }
    if (!user || user.status !== 'active') {
      response.clearCookie(sessionCookieName, { path: '/api/auth' })
      throw new HttpError(401, 'Your account is not currently active.')
    }

    response.json({
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
      },
    })
  }),
)

authRouter.post('/logout', (_request, response) => {
  response.clearCookie(sessionCookieName, { path: '/api/auth' })
  response.status(204).end()
})

export default authRouter
