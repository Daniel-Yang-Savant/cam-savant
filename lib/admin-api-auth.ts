import { NextRequest, NextResponse } from 'next/server'
import { ADMIN_COOKIE_NAME, verifyAdminSession } from './admin-auth'

export const ADMIN_API_CACHE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
}

/** Authorize at the data boundary even when the route proxy is not involved. */
export async function requireAdminApiSession(request: NextRequest): Promise<NextResponse | null> {
  const session = request.cookies.get(ADMIN_COOKIE_NAME)?.value
  if (await verifyAdminSession(session, process.env.ADMIN_SECRET)) return null

  return NextResponse.json(
    { error: 'Unauthorized' },
    { status: 401, headers: ADMIN_API_CACHE_HEADERS }
  )
}
