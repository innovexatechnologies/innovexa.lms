import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { config, requireDatabaseConfig } from '../config.js'
import type { Database } from './database.types.js'

let serviceClient: SupabaseClient<Database> | undefined

export function getServiceClient(): SupabaseClient<Database> {
  requireDatabaseConfig()

  if (!serviceClient) {
    serviceClient = createClient<Database>(
      config.SUPABASE_URL!,
      config.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      },
    )
  }

  return serviceClient
}
