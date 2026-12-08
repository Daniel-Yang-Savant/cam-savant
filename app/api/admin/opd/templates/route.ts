import { NextRequest, NextResponse } from 'next/server'
import { requireAdminApiSession } from '@/lib/admin-api-auth'
import { postopPrescriptions } from '@/lib/opd-prescriptions'
import { opdTemplates } from '@/lib/opd-templates'
import { hemophiliaTemplates } from '@/lib/opd-hemophilia'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const denied = await requireAdminApiSession(request)
  if (denied) return denied

  return NextResponse.json(
    {
      templates: opdTemplates,
      hemophiliaTemplates,
      prescriptions: postopPrescriptions.map(
        ({ id, title, category, hint, phases, safety, safetyZh }) => ({
          id, title, category, hint, phases, safety, safetyZh,
        })
      ),
    },
    {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
      },
    }
  )
}
