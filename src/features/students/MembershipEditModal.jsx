import { useState } from 'react'
import { Button, FormField, Input, InlineAlert, Modal, Textarea, useToast } from '@/components/ui'
import { PlanPicker } from '@/components/common/pickers'
import { correctMembership, endDateFor, getPlan, paidForMembership } from '@/services/store'
import { formatDate, formatINR } from '@/utils/format'

/**
 * Correct a membership (plan and/or start date). The end date is recalculated in calendar months.
 * Keeping the same plan keeps the price it was sold at; choosing another plan uses that plan's current price.
 * The price can never drop below what has already been paid. Every change is audited.
 */
export default function MembershipEditModal({ membership, onClose }) {
  const toast = useToast()
  const [planId, setPlanId] = useState(membership.plan_id || '')
  const [start, setStart] = useState(membership.start_date)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  const changedPlan = planId && planId !== membership.plan_id
  const plan = getPlan(planId)
  const months = changedPlan ? plan?.duration_months : membership.duration_months
  const price = changedPlan ? plan?.standard_price : membership.amount
  const paid = paidForMembership(membership.id)
  const belowPaid = price !== undefined && paid > price
  const invalid = !start || !months || !reason.trim() || belowPaid || (!changedPlan && start === membership.start_date)

  const save = async () => {
    setSaving(true)
    try {
      await correctMembership(membership.id, { plan_id: planId || membership.plan_id, start_date: start, reason })
      toast.success('Membership corrected. The change is recorded in the audit log.')
      onClose()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Correct membership" description={`${membership.plan_name} · ${formatDate(membership.start_date)} – ${formatDate(membership.end_date)}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={invalid} onClick={save}>Save correction</Button></>}>
      <div className="space-y-4">
        <FormField label="Plan"><PlanPicker value={planId} onChange={setPlanId} /></FormField>
        <FormField label="Starts on"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></FormField>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Fig label="Ends on" value={start && months ? formatDate(endDateFor(start, months)) : '—'} />
          <Fig label="Price" value={price !== undefined ? formatINR(price) : '—'} />
          <Fig label="Already paid" value={formatINR(paid)} />
        </div>
        {belowPaid && <InlineAlert tone="danger">Already paid {formatINR(paid)} is more than this plan's price. Correct the payment first, or pick a plan that covers it.</InlineAlert>}
        <FormField label="Reason for the correction" required hint="Saved with the change, e.g. “Joined on 20th, not 10th”">
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </div>
    </Modal>
  )
}

function Fig({ label, value }) {
  return <div className="rounded-md bg-background px-2 py-2"><p className="text-caption text-text-secondary">{label}</p><p className="text-body font-semibold">{value}</p></div>
}
