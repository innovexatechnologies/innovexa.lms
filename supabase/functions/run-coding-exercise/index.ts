import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const MAX_REQUEST_BYTES = 110_000
const MAX_CODE_BYTES = 100_000
const MAX_STDIN_BYTES = 4_096
const MAX_RUNNER_RESPONSE_BYTES = 32_000
const MAX_OUTPUT_CHARS = 8_000
const ALLOWED_ORIGIN = Deno.env.get('FRONTEND_ORIGIN') ?? 'http://localhost:5173'
const corsHeaders = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  Vary: 'Origin',
}

const runtimes = {
  javascript: { language: 'javascript', file: 'main.js' },
  typescript: { language: 'typescript', file: 'main.ts' },
  python: { language: 'python', file: 'main.py' },
  dart: { language: 'dart', file: 'main.dart' },
  kotlin: { language: 'kotlin', file: 'main.kt' },
  swift: { language: 'swift', file: 'main.swift' },
} as const

type JsonObject = Record<string, unknown>

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSupportedRuntime(value: unknown): value is keyof typeof runtimes {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(runtimes, value)
}

function isRunnableRole(value: unknown): value is 'student' | 'teacher' {
  return value === 'student' || value === 'teacher'
}

function json(body: JsonObject, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function boundedText(value: unknown, maxLength = MAX_OUTPUT_CHARS) {
  return typeof value === 'string' ? value.slice(0, maxLength) : ''
}

function parseStage(value: unknown): JsonObject | null {
  if (!isObject(value)) return null
  return {
    stdout: boundedText(value.stdout),
    stderr: boundedText(value.stderr),
    output: boundedText(value.output),
    code: typeof value.code === 'number' ? value.code : null,
    signal: typeof value.signal === 'string' ? boundedText(value.signal, 80) : null,
    status: typeof value.status === 'string' ? boundedText(value.status, 80) : null,
    message: typeof value.message === 'string' ? boundedText(value.message, 500) : null,
  }
}

function basicAuthorization(username: string, password: string) {
  const bytes = new TextEncoder().encode(`${username}:${password}`)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `Basic ${btoa(binary)}`
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('Origin')
  if (origin && origin !== ALLOWED_ORIGIN) {
    return json({ error: 'This application origin is not allowed.' }, 403)
  }
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return json({ error: 'Sign in before running code.' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!supabaseUrl || !anonKey) {
    return json({ error: 'Code execution authentication is not configured.' }, 503)
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authorization } },
  })
  const { data: authData, error: authError } = await callerClient.auth.getUser(
    authorization.slice('Bearer '.length),
  )
  if (authError || !authData.user) {
    return json({ error: 'Your session is invalid. Sign in again.' }, 401)
  }

  const { data: profile, error: profileError } = await callerClient
    .from('profiles')
    .select('role,approval_status')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (profileError) {
    console.error('Code runner profile lookup failed:', profileError.message)
    return json({ error: 'Could not verify your account.' }, 500)
  }
  const profileRole: unknown = profile?.role
  if (
    !profile
    || profile.approval_status !== 'approved'
    || !isRunnableRole(profileRole)
  ) {
    return json({ error: 'Only approved Students and Teachers can run code.' }, 403)
  }

  const contentLength = Number(request.headers.get('Content-Length') ?? 0)
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return json({ error: 'The code runner request is too large.' }, 413)
  }

  let rawBody: string
  try {
    rawBody = await request.text()
  } catch {
    return json({ error: 'Could not read the code runner request.' }, 400)
  }
  if (new TextEncoder().encode(rawBody).byteLength > MAX_REQUEST_BYTES) {
    return json({ error: 'The code runner request is too large.' }, 413)
  }

  let input: unknown
  try {
    input = JSON.parse(rawBody)
  } catch {
    return json({ error: 'Request body must be valid JSON.' }, 400)
  }
  if (!isObject(input)) {
    return json({ error: 'Provide a coding exercise and source code.' }, 400)
  }
  const exerciseId = input.exerciseId
  const code = input.code
  const stdin = input.stdin ?? ''
  if (
    typeof exerciseId !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(exerciseId)
    || typeof code !== 'string'
    || typeof stdin !== 'string'
  ) {
    return json({ error: 'Provide a valid exercise, source code, and text input.' }, 400)
  }
  if (
    new TextEncoder().encode(code).byteLength > MAX_CODE_BYTES
    || new TextEncoder().encode(stdin).byteLength > MAX_STDIN_BYTES
  ) {
    return json({ error: 'Source code or standard input exceeds its size limit.' }, 413)
  }

  const { data: exercise, error: exerciseError } = await callerClient
    .from('coding_exercises')
    .select('id,course_id,language,status')
    .eq('id', exerciseId)
    .maybeSingle()
  if (exerciseError) {
    console.error('Coding exercise lookup failed:', exerciseError.message)
    return json({ error: 'Could not verify access to this exercise.' }, 500)
  }
  if (!exercise) {
    return json({ error: 'This coding exercise is unavailable to your account.' }, 404)
  }
  const exerciseLanguage: unknown = exercise.language
  if (
    !isSupportedRuntime(exerciseLanguage)
    || (profileRole === 'student' && exercise.status !== 'published')
  ) {
    return json({ error: 'This coding exercise is not available to run.' }, 403)
  }
  const runtime = runtimes[exerciseLanguage]
  const runnerEndpoint = Deno.env.get('CODE_RUNNER_URL')
  const runnerUsername = Deno.env.get('CODE_RUNNER_USER')
  const runnerPassword = Deno.env.get('CODE_RUNNER_PASSWORD')
  if (!runnerEndpoint || !runnerUsername || !runnerPassword) {
    return json({ error: 'The self-hosted code runner is not configured.' }, 503)
  }

  let runnerUrl: URL
  try {
    runnerUrl = new URL(runnerEndpoint)
  } catch {
    return json({ error: 'The self-hosted code runner endpoint is invalid.' }, 503)
  }
  if (
    runnerUrl.protocol !== 'https:'
    || runnerUrl.username !== ''
    || runnerUrl.password !== ''
    || runnerUrl.pathname !== '/api/v2/execute'
    || runnerUrl.search !== ''
  ) {
    return json({ error: 'The code runner must use its HTTPS execute endpoint.' }, 503)
  }

  const { error: reservationError } = await callerClient.rpc('reserve_coding_execution', {
    p_exercise_id: exerciseId,
  })
  if (reservationError) {
    if (reservationError.message.includes('Daily code execution limit reached')) {
      return json({ error: reservationError.message }, 429)
    }
    if (reservationError.code === '42501') {
      return json({ error: 'This coding exercise is unavailable to your account.' }, 403)
    }
    console.error('Code execution reservation failed:', reservationError.message)
    return json({ error: 'Could not reserve a code execution. Try again shortly.' }, 500)
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20_000)
  let runnerResponse: Response
  try {
    runnerResponse = await fetch(runnerUrl, {
      method: 'POST',
      headers: {
        Authorization: basicAuthorization(runnerUsername, runnerPassword),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        language: runtime.language,
        version: '*',
        files: [{ name: runtime.file, content: code }],
        stdin,
        args: [],
        compile_timeout: 10_000,
        run_timeout: 3_000,
        compile_cpu_time: 10_000,
        run_cpu_time: 3_000,
        compile_memory_limit: 536_870_912,
        run_memory_limit: 268_435_456,
      }),
      signal: controller.signal,
    })
  } catch (runnerError) {
    const timedOut = runnerError instanceof DOMException && runnerError.name === 'AbortError'
    console.error(
      timedOut ? 'Code runner request timed out.' : 'Code runner request failed.',
      timedOut || !(runnerError instanceof Error) ? '' : runnerError.message,
    )
    return json({
      error: timedOut
        ? 'The code runner took too long to respond. Your run was still counted.'
        : 'The code runner could not be reached. Your run was still counted.',
    }, timedOut ? 504 : 502)
  } finally {
    clearTimeout(timeout)
  }

  const responseLength = Number(runnerResponse.headers.get('Content-Length') ?? 0)
  if (Number.isFinite(responseLength) && responseLength > MAX_RUNNER_RESPONSE_BYTES) {
    return json({ error: 'The code runner returned an oversized response.' }, 502)
  }
  let runnerBodyText: string
  try {
    runnerBodyText = await runnerResponse.text()
  } catch {
    return json({ error: 'Could not read the code runner response.' }, 502)
  }
  if (new TextEncoder().encode(runnerBodyText).byteLength > MAX_RUNNER_RESPONSE_BYTES) {
    return json({ error: 'The code runner returned an oversized response.' }, 502)
  }
  let runnerBody: unknown
  try {
    runnerBody = JSON.parse(runnerBodyText)
  } catch {
    return json({ error: 'The code runner returned an invalid response.' }, 502)
  }
  if (!runnerResponse.ok) {
    const message = runnerResponse.status === 400
      ? 'The selected runtime is not installed on the self-hosted runner.'
      : 'The self-hosted runner rejected the execution request.'
    console.error('Self-hosted runner returned HTTP status:', runnerResponse.status)
    return json({ error: message }, 502)
  }
  if (
    !isObject(runnerBody)
    || typeof runnerBody.language !== 'string'
    || typeof runnerBody.version !== 'string'
  ) {
    return json({ error: 'The code runner returned an incomplete response.' }, 502)
  }
  const compile = runnerBody.compile === undefined
    ? null
    : parseStage(runnerBody.compile)
  const run = runnerBody.run === undefined
    ? null
    : parseStage(runnerBody.run)
  if (
    (runnerBody.compile !== undefined && !compile)
    || (runnerBody.run !== undefined && !run)
    || (!compile && !run)
  ) {
    return json({ error: 'The code runner returned an incomplete response.' }, 502)
  }

  return json({
    language: runnerBody.language,
    version: runnerBody.version,
    compile,
    run,
  })
})
