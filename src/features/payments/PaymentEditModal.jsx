import { useState } from 'react'
import { Button, FormField, Input, InlineAlert, Modal, Select, Textarea, useToast } from '@/components/ui'
import { PAYMENT_METHODS, payments } from '@/data/db'
import { correctPayment, getBooking, getMembership, payerName } from '@/services/store'
import { formatINR, todayISO } from '@/utils/format'

/**
 * Correct a payment that was entered wrongly (amount, method, reference, date).
 * The original is not erased: the database keeps the before/after values, who changed it, when and your reason
 * in the audit log. A refunded payment cannot be corrected.
 */
export default function PaymentEditModal({ payment, onClose }) {
  const toast = useToast()
  const [amount, setAmount] = useState(String(payment.amount))
  const [method, setMethod] = useState(payment.payment_method)
  const [reference, setReference] = useState(payment.reference_number || '')
  const [date, setDate] = useState(payment.payment_date.slice(0, 10))
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  // the most this payment can be changed to: the total minus what the OTHER payments already cover
  const total = payment.membership_id ? getMembership(payment.membership_id)?.amount : getBooking(payment.arena_booking_id)?.total_amount
  const others = payments
    .filter((p) => p.id !== payment.id && p.status === 'completed' && (payment.membership_id ? p.membership_id === payment.membership_id : p.arena_booking_id === payment.arena_booking_id))
    .reduce((t, p) => t + p.amount, 0)
  const max = Math.max(0, (total || 0) - others)
  const n = Number(amount)
  const tooMuch = n > max
  const invalid = !(n > 0) || tooMuch || !reason.trim() || !date || date > todayISO()
  const unchanged = n === payment.amount && method === payment.payment_method && reference === (payment.reference_number || '') && date === payment.payment_date.slice(0, 10)

  const save = async () => {
    setSaving(true)
    try {
      await correctPayment(payment.id, { amount: n, payment_method: method, reference_number: reference, date, reason })
      toast.success('Payment corrected. The change is recorded in the audit log.')
      onClose()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Correct payment ${payment.receipt_number}`} description={`${payerName(payment)} · was ${formatINR(payment.amount)}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={invalid || unchanged} onClick={save}>Save correction</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Amount received (₹)" required error={tooMuch ? `Cannot be more than ${formatINR(max)}` : undefined} hint={`Total ${formatINR(total || 0)}, other payments ${formatINR(others)}`}>
          <Input type="number" min="1" step="0.01" error={tooMuch} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </FormField>
        <FormField label="Payment date" hint="When the money actually came in" error={date > todayISO() ? 'Cannot be in the future' : undefined}>
          <Input type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
        <FormField label="Payment method">
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>
        </FormField>
        <FormField label="Reference / UTR"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></FormField>
        <FormField label="Reason for the correction" required className="sm:col-span-2" hint="Saved with the change, e.g. “Typed 500 instead of 700”">
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </div>
      <InlineAlert tone="info" className="mt-4">The receipt number stays <b>{payment.receipt_number}</b>. Reports, the ledger and the Excel sheet update straight away and the old values stay in the audit log.</InlineAlert>
    </Modal>
  )
}
