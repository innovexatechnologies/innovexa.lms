import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('FRONTEND_ORIGIN') ?? 'http://localhost:5173',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return json({ error: 'A signed-in administrator is required.' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error('Required Supabase Edge Function secrets are not configured.')
    return json({ error: 'User management is not configured.' }, 503)
  }

  const token = authorization.slice('Bearer '.length)
  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authorization } },
  })
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: authData, error: authError } = await callerClient.auth.getUser(token)
  if (authError || !authData.user) {
    return json({ error: 'Your session is invalid. Sign in again.' }, 401)
  }

  const { data: callerProfile, error: profileError } = await adminClient
    .from('profiles')
    .select('role, approval_status')
    .eq('id', authData.user.id)
    .maybeSingle()

  if (profileError) {
    console.error('Admin permission lookup failed:', profileError.message)
    return json({ error: 'Could not verify administrator access.' }, 500)
  }
  if (
    callerProfile?.role !== 'admin' ||
    callerProfile.approval_status !== 'approved'
  ) {
    return json({ error: 'Only an approved administrator can create accounts.' }, 403)
  }

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return json({ error: 'Request body must be valid JSON.' }, 400)
  }

  if (typeof input !== 'object' || input === null) {
    return json({ error: 'Provide a valid user request.' }, 400)
  }

  const body = input as Record<string, unknown>
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const role = body.role

  if (fullName.length < 2 || fullName.length > 120) {
    return json({ error: 'Full name must contain 2 to 120 characters.' }, 400)
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json({ error: 'Provide a valid email address.' }, 400)
  }
  if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
    return json({ error: 'Password must be at least 12 characters and at most 72 UTF-8 bytes.' }, 400)
  }
  if (role !== 'student' && role !== 'teacher') {
    return json({ error: 'Only Student and Teacher accounts can be created here.' }, 400)
  }

  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      requested_role: role,
    },
  })

  if (createError || !created.user) {
    if (createError?.message.toLowerCase().includes('already')) {
      return json({ error: 'An account with this email already exists.' }, 409)
    }
    console.error('Could not create account:', createError?.message ?? 'No Auth user returned.')
    return json({ error: 'Could not create the account.' }, 500)
  }

  const { data: updatedProfile, error: approvalError } = await adminClient
    .from('profiles')
    .update({
      approval_status: 'approved',
      approved_by: authData.user.id,
      approved_at: new Date().toISOString(),
    })
    .eq('id', created.user.id)
    .eq('role', role)
    .select('id')
    .maybeSingle()

  if (approvalError || !updatedProfile) {
    const { error: rollbackError } = await adminClient.auth.admin.deleteUser(created.user.id)
    if (rollbackError) {
      console.error('Account creation rollback failed:', rollbackError.message)
    }
    console.error('Could not approve newly created account:', approvalError?.message ?? 'Profile mismatch.')
    return json({ error: 'Could not finish account setup. No account was kept.' }, 500)
  }

  return json(
    {
      user: {
        id: created.user.id,
        fullName,
        email,
        role,
        approval_status: 'approved',
      },
    },
    201,
  )
})

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
