export type PortalRole = 'admin' | 'student' | 'teacher'

export interface AuthResponse {
  message: string
  user?: {
    id: string
    fullName: string
    email: string
    role: PortalRole
  }
}

interface ApiErrorBody {
  error?: string
}

const apiBaseUrl = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(
  /\/$/,
  '',
)

async function post<TResponse extends object>(
  path: string,
  body: Record<string, string>,
): Promise<TResponse> {
  let response: Response

  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error(
      'Unable to reach the sign-in service. Check that the backend is running and try again.',
    )
  }

  const result = (await response.json().catch(() => ({}))) as TResponse | ApiErrorBody

  if (!response.ok) {
    throw new Error(
      'error' in result && typeof result.error === 'string'
        ? result.error
        : 'The request could not be completed. Please try again.',
    )
  }

  return result as TResponse
}

export function signIn(input: {
  email: string
  password: string
  role: PortalRole
}) {
  return post<AuthResponse>('/api/auth/login', input)
}

export function signUp(input: {
  fullName: string
  email: string
  password: string
  role: Exclude<PortalRole, 'admin'>
}) {
  return post<AuthResponse>('/api/auth/register', input)
}
