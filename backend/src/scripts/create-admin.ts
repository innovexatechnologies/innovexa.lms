import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { getServiceClient } from '../db/supabase.js'

const inputSchema = z.object({
  ADMIN_FULL_NAME: z.string().trim().min(2).max(120),
  ADMIN_EMAIL: z.string().trim().email().max(254),
  ADMIN_PASSWORD: z
    .string()
    .min(12)
    .max(72)
    .refine((password) => Buffer.byteLength(password, 'utf8') <= 72, {
      message: 'ADMIN_PASSWORD must be no longer than 72 UTF-8 bytes.',
    }),
})

async function createAdmin() {
  const parsed = inputSchema.safeParse(process.env)
  if (!parsed.success) {
    throw new Error(
      `Set ADMIN_FULL_NAME, ADMIN_EMAIL, and a 12+ character ADMIN_PASSWORD in backend/.env before running this command. ${z.prettifyError(parsed.error)}`,
    )
  }

  const database = getServiceClient()
  const email = parsed.data.ADMIN_EMAIL.toLowerCase()
  const { data: existingUser, error: lookupError } = await database
    .from('users')
    .select('id')
    .eq('email', email)
    .maybeSingle()

  if (lookupError) {
    throw lookupError
  }
  if (existingUser) {
    throw new Error('An account with this email already exists; no changes were made.')
  }

  const passwordHash = await bcrypt.hash(parsed.data.ADMIN_PASSWORD, 12)
  const { error } = await database.from('users').insert({
    full_name: parsed.data.ADMIN_FULL_NAME,
    email,
    password_hash: passwordHash,
    role: 'admin',
    status: 'active',
  })

  if (error) {
    throw error
  }

  console.log(`Admin account created for ${email}.`)
}

createAdmin().catch((error: unknown) => {
  console.error('Could not create admin account:', error)
  process.exitCode = 1
})
