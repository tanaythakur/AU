import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, useToast } from '@/components/ui'
import { registrationRequests } from '@/services/dataLoader'
import { decideRegistrationPayment, getStudent, useStore } from '@/services/store'
import { formatINR } from '@/utils/format'

/** UPI payments reported on the public /student-register page. Nothing is recorded as paid until the admin approves. */
export default function PendingPayments() {
  useStore()
  const toast = useToast()
  const [busy, setBusy] = useState('')
  const pending = registrationRequests.filter((r) => r.status === 'pending' && getStudent(r.student_id)?.status === 'active')
  if (!pending.length) return null

  const decide = async (r, approve) => {
    const s = getStudent(r.student_id)
    const question = approve
      ? `Is ${formatINR(r.amount)} (UTR ${r.utr}) visible in your bank / UPI app?`
      : `Reject the payment of ${s.full_name} (UTR ${r.utr})?`
    if (!window.confirm(question)) return
    setBusy(r.id)
    try {
      await decideRegistrationPayment(r.id, approve)
      toast.success(approve ? `Payment approved for ${s.full_name}.` : 'Request rejected.')
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <Card className="mb-4">
      <h2 className="mb-2 text-body-lg font-semibold">Payments to verify ({pending.length})</h2>
      <ul className="divide-y divide-border">
        {pending.map((r) => {
          const s = getStudent(r.student_id)
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <Link to={`/students/${s.id}`} className="font-medium hover:text-primary">{s.full_name}</Link>
                <p className="text-caption text-text-secondary">{s.mobile} · {s.age_group} · {r.plan_name} · {formatINR(r.amount)} · UTR {r.utr}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => decide(r, false)}>Reject</Button>
                <Button size="sm" loading={busy === r.id} disabled={!!busy} onClick={() => decide(r, true)}>Approve</Button>
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
