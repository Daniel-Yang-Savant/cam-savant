import { NextRequest, NextResponse } from 'next/server'
import { requireAdminApiSession } from '@/lib/admin-api-auth'

export async function GET(request: NextRequest) {
  const denied = await requireAdminApiSession(request)
  if (denied) return denied

  return NextResponse.json(
    { authenticated: true },
    {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
      },
    }
  )
}
