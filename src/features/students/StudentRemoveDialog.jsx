import { useState } from 'react'
import { addDays, parseISO } from 'date-fns'
import { ConfirmDialog, useToast } from '@/components/ui'
import { TODAY } from '@/data/db'
import { deleteStudent, restoreStudent, studentRow, trashDaysLeft } from '@/services/store'
import { formatDate, formatINR } from '@/utils/format'

/**
 * Delete = move to the "Deleted" list for 30 days. Restore = bring back. Always asks first.
 * `student` = the student (null = closed). onDone(kind) after success: 'deleted' | 'restored'.
 */
export default function StudentRemoveDialog({ student, onClose, onDone }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (!student) return null
  const restoring = student.status === 'deleted'

  const row = studentRow(student)
  const until = formatDate(addDays(TODAY, 30))
  const money = row.total_paid > 0 || row.outstanding > 0
    ? ` Their payment records (${formatINR(row.total_paid)} received${row.outstanding > 0 ? `, ${formatINR(row.outstanding)} still due` : ''}) stay in your accounts, marked as a deleted student, so your totals do not change.`
    : ''
  const message = restoring
    ? `${student.full_name} will appear in your active student list again. They have ${trashDaysLeft(student)} day(s) left before permanent deletion.`
    : `${student.full_name} will move to "Deleted" students. You can restore them any time until ${until}. After that their name, mobile number and other personal details are erased permanently.${money}`

  const run = async () => {
    setBusy(true)
    try {
      if (restoring) await restoreStudent(student.id)
      else await deleteStudent(student.id)
      toast.success(restoring ? 'Student restored.' : `Student moved to Deleted. You can restore until ${until}.`)
      onClose()
      onDone?.(restoring ? 'restored' : 'deleted')
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog open onClose={onClose} onConfirm={run} loading={busy}
      title={restoring ? 'Restore this student?' : 'Delete this student?'} message={message}
      confirmLabel={restoring ? 'Restore student' : 'Yes, delete'} tone={restoring ? 'primary' : 'danger'} />
  )
}
