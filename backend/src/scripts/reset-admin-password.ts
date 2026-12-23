import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { getServiceClient } from '../db/supabase.js'

const inputSchema = z.object({
  ADMIN_EMAIL: z.string().trim().email().max(254),
  ADMIN_PASSWORD: z
    .string()
    .min(12)
    .max(72)
    .refine((password) => Buffer.byteLength(password, 'utf8') <= 72, {
      message: 'ADMIN_PASSWORD must be no longer than 72 UTF-8 bytes.',
    }),
})

async function resetAdminPassword() {
  const parsed = inputSchema.safeParse(process.env)
  if (!parsed.success) {
    throw new Error(
      `Set ADMIN_EMAIL and a new 12+ character ADMIN_PASSWORD in backend/.env. ${z.prettifyError(parsed.error)}`,
    )
  }

  const database = getServiceClient()
  const email = parsed.data.ADMIN_EMAIL.toLowerCase()
  const { data: admin, error: lookupError } = await database
    .from('users')
    .select('id, role')
    .eq('email', email)
    .maybeSingle()

  if (lookupError) {
    throw lookupError
  }
  if (!admin || admin.role !== 'admin') {
    throw new Error('No Admin account exists for this email; no changes were made.')
  }

  const passwordHash = await bcrypt.hash(parsed.data.ADMIN_PASSWORD, 12)
  const { error: updateError } = await database
    .from('users')
    .update({
      password_hash: passwordHash,
      updated_at: new Date().toISOString(),
    })
    .eq('id', admin.id)

  if (updateError) {
    throw updateError
  }

  console.log(`Admin password updated for ${email}.`)
}

resetAdminPassword().catch((error: unknown) => {
  console.error('Could not reset Admin password:', error)
  process.exitCode = 1
})
