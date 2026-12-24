import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('FRONTEND_ORIGIN') ?? 'http://localhost:5173',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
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

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authorization } },
  })
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: authData, error: authError } = await callerClient.auth.getUser(
    authorization.slice('Bearer '.length),
  )
  if (authError || !authData.user) {
    return json({ error: 'Your session is invalid. Sign in again.' }, 401)
  }

  const { data: callerProfile, error: callerProfileError } = await adminClient
    .from('profiles')
    .select('role, approval_status')
    .eq('id', authData.user.id)
    .maybeSingle()

  if (callerProfileError) {
    console.error('Admin permission lookup failed:', callerProfileError.message)
    return json({ error: 'Could not verify administrator access.' }, 500)
  }
  if (callerProfile?.role !== 'admin' || callerProfile.approval_status !== 'approved') {
    return json({ error: 'Only an approved administrator can delete users.' }, 403)
  }

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return json({ error: 'Request body must be valid JSON.' }, 400)
  }
  if (typeof input !== 'object' || input === null) {
    return json({ error: 'Provide a valid user ID.' }, 400)
  }

  const userId = (input as Record<string, unknown>).userId
  if (
    typeof userId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)
  ) {
    return json({ error: 'Provide a valid user ID.' }, 400)
  }
  if (userId === authData.user.id) {
    return json({ error: 'You cannot delete your own administrator account.' }, 400)
  }

  const { data: targetProfile, error: targetProfileError } = await adminClient
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle()
  if (targetProfileError) {
    console.error('Target user lookup failed:', targetProfileError.message)
    return json({ error: 'Could not verify the selected user.' }, 500)
  }
  if (!targetProfile) {
    return json({ error: 'This user account no longer exists.' }, 404)
  }
  if (targetProfile.role !== 'student' && targetProfile.role !== 'teacher') {
    return json({ error: 'Only Student and Teacher accounts can be deleted here.' }, 403)
  }

  const { data: filePaths, error: cleanupError } = await adminClient.rpc(
    'admin_prepare_user_deletion',
    { p_user_id: userId, p_admin_id: authData.user.id },
  )
  if (cleanupError) {
    console.error('User data cleanup failed:', cleanupError.message)
    return json({ error: 'Could not prepare this account for deletion.' }, 500)
  }
  if (!Array.isArray(filePaths) || filePaths.some((path) => typeof path !== 'string')) {
    console.error('User cleanup returned an invalid submitted-file list.')
    return json({ error: 'Could not safely complete account cleanup.' }, 500)
  }

  for (let index = 0; index < filePaths.length; index += 100) {
    const { error: storageError } = await adminClient.storage
      .from('submissions')
      .remove(filePaths.slice(index, index + 100))
    if (storageError) {
      console.error('Submitted-file cleanup failed:', storageError.message)
      return json({
        error: 'Related records were prepared, but submitted files could not be removed. The account remains; retry or contact support.',
      }, 500)
    }
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(userId)
  if (deleteError) {
    console.error('Supabase Auth user deletion failed:', deleteError.message)
    return json({
      error: 'Related records were prepared, but the Auth account could not be deleted. Retry or contact support.',
    }, 500)
  }

  return json({ userId, deleted: true })
})

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
