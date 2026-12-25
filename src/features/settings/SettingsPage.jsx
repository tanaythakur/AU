import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Eye, EyeOff, Pencil, Plus } from 'lucide-react'
import { Button, Card, CardHeader, Checkbox, DataTable, FormField, Input, Modal, PageHeader, Select, StatusBadge, useToast } from '@/components/ui'
import { AGE_GROUPS, DURATIONS, durationLabel, plans } from '@/data/db'
import { earlyBirdUsed, getSettings, savePlan, updateEarlyBird, updateSettings, useStore } from '@/services/store'
import { formatINR } from '@/utils/format'
import { cn } from '@/utils/cn'
import { useAuth } from '@/features/auth/AuthContext'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

const SECTIONS = [
  { key: 'academy', label: 'Academy & payments' },
  { key: 'plans', label: 'Membership plans' },
  { key: 'admin', label: 'Admin account' },
]

export default function SettingsPage() {
  useDocumentTitle('Settings')
  const [section, setSection] = useState('academy')
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
          {SECTIONS.map((s) => (
            <button key={s.key} onClick={() => setSection(s.key)}
              className={cn('whitespace-nowrap rounded-md px-3 py-2 text-left text-body font-medium transition-colors',
                section === s.key ? 'bg-success-bg text-success-text' : 'text-text-secondary hover:bg-border-light hover:text-text-primary')}>
              {s.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0">
          {section === 'academy' && <AcademyForm />}
          {section === 'plans' && <PlansSection />}
          {section === 'admin' && <AdminForm />}
        </div>
      </div>
    </>
  )
}

function AcademyForm() {
  const toast = useToast()
  const s = getSettings()
  const { register, handleSubmit, formState: { errors } } = useForm({ defaultValues: s })
  return (
    <Card>
      <CardHeader title="Academy & payments" description="Used on receipts, WhatsApp messages and the payment QR code." />
      <form className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit(async (d) => { try { await updateSettings(d); toast.success('Settings saved.') } catch (e) { toast.error(e.message) } })}>
        <FormField label="Academy name" required error={errors.name?.message} className="sm:col-span-2">
          <Input error={errors.name} {...register('name', { required: 'Academy name is required' })} />
        </FormField>
        <FormField label="Contact phone" hint="Shown in booking confirmations"><Input inputMode="tel" {...register('phone')} /></FormField>
        <FormField label="UPI ID" hint="Creates the payment QR. Example: academy@upi" error={errors.upi_id?.message}>
          <Input error={errors.upi_id} {...register('upi_id', { pattern: { value: /^[\w.-]+@[\w.-]+$/, message: 'Enter a valid UPI ID' } })} />
        </FormField>
        <FormField label="Address" className="sm:col-span-2"><Input {...register('address')} /></FormField>
        <div className="sm:col-span-2 border-t border-border-light pt-4"><h3 className="text-body font-semibold">Arena slots</h3></div>
        <FormField label="Hourly rate (₹)" hint="Total = hours × rate. The admin can still override it per booking." error={errors.hourly_rate?.message}>
          <Input type="number" min="0" error={errors.hourly_rate} {...register('hourly_rate', { required: 'Enter a rate', min: { value: 0, message: 'Cannot be negative' } })} />
        </FormField>
        <div />
        <FormField label="Opens at (hour, 0–23)" error={errors.open_hour?.message}>
          <Input type="number" min="0" max="23" error={errors.open_hour} {...register('open_hour', { required: 'Required', min: 0, max: 23 })} />
        </FormField>
        <FormField label="Closes at (hour, 1–24)" hint="Last slot ends at this hour. 22 = 10 PM" error={errors.close_hour?.message}>
          <Input type="number" min="1" max="24" error={errors.close_hour} {...register('close_hour', { required: 'Required', validate: (v, f) => Number(v) > Number(f.open_hour) || 'Must be after opening' })} />
        </FormField>
        <div className="sm:col-span-2"><Button type="submit">Save changes</Button></div>
      </form>
    </Card>
  )
}

/*
 * Browsers autofill saved passwords into type="password" fields and ignore autocomplete="off", which would hand the
 * current password to whoever is at the screen. A masked text field is left alone by password managers.
 * Browsers that cannot mask a text field keep a normal password field (never show the characters).
 */
const canMask = typeof CSS !== 'undefined' && CSS.supports('-webkit-text-security', 'disc')
const unfilled = canMask
  ? { type: 'text', autoComplete: 'off', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false, style: { WebkitTextSecurity: 'disc' } }
  : { type: 'password', autoComplete: 'new-password' }

/** Password box with an eye button. `noFill` is for the current password, which must never be autofilled. */
function PasswordInput({ noFill, ...props }) {
  const [show, setShow] = useState(false)
  const kind = noFill
    ? { ...unfilled, ...(canMask ? { style: { WebkitTextSecurity: show ? 'none' : 'disc' } } : show && { type: 'text' }) }
    : { type: show ? 'text' : 'password', autoComplete: 'new-password' }
  return (
    <div className="relative">
      <Input {...props} {...kind} className="pr-11" />
      <button type="button" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow((v) => !v)}
        className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-2 text-text-tertiary hover:text-text-primary">
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  )
}

function AdminForm() {
  const toast = useToast()
  const { user, updateName, changePassword } = useAuth()
  const profile = useForm({ defaultValues: { name: user?.full_name || '' } })
  const saveName = async ({ name }) => {
    try {
      await updateName(name)
      toast.success('Name saved.')
    } catch (e) { toast.error(e.message) }
  }
  const pw = useForm()
  const change = async ({ current, password }) => {
    try {
      await changePassword(current, password)
      toast.success('Password updated.')
      pw.reset()
    } catch (e) { toast.error(e.message) }
  }
  return (
    <Card>
      <CardHeader title="Admin account" description={user?.email} />
      <form className="mb-5 grid gap-4 border-b border-border-light pb-5 sm:grid-cols-2" noValidate onSubmit={profile.handleSubmit(saveName)}>
        <FormField label="Your name" required hint="Shown at the top of the app" error={profile.formState.errors.name?.message}>
          <Input autoComplete="name" maxLength={60} error={profile.formState.errors.name} {...profile.register('name', { validate: (v) => !!v.trim() || 'Enter your name' })} />
        </FormField>
        <div className="sm:col-span-2"><Button type="submit" loading={profile.formState.isSubmitting}>Save name</Button></div>
      </form>
      <form className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={pw.handleSubmit(change)}>
        <input type="text" name="username" autoComplete="username" value={user?.email || ''} readOnly hidden />
        <FormField label="Current password" required error={pw.formState.errors.current?.message} className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
          <PasswordInput noFill data-1p-ignore data-lpignore="true" error={pw.formState.errors.current} {...pw.register('current', { required: 'Enter your current password' })} />
        </FormField>
        <FormField label="New password" required error={pw.formState.errors.password?.message}>
          <PasswordInput error={pw.formState.errors.password} {...pw.register('password', { required: 'Enter a new password', minLength: { value: 8, message: 'Use at least 8 characters' } })} />
        </FormField>
        <FormField label="Confirm password" required error={pw.formState.errors.confirm?.message}>
          <PasswordInput error={pw.formState.errors.confirm} {...pw.register('confirm', { validate: (v) => v === pw.getValues('password') || 'Passwords do not match' })} />
        </FormField>
        <div className="sm:col-span-2"><Button type="submit" variant="secondary" loading={pw.formState.isSubmitting}>Update password</Button></div>
      </form>
    </Card>
  )
}

function EarlyBirdSwitch() {
  useStore()
  const toast = useToast()
  const { early_bird_on: on, early_bird_limit: limit } = getSettings()
  const [seats, setSeats] = useState(String(limit))
  const [saving, setSaving] = useState(false)
  const used = earlyBirdUsed()
  const save = async (nextOn) => {
    const n = Number(seats)
    if (!Number.isInteger(n) || n < 0) return toast.error('Enter the number of seats.')
    setSaving(true)
    try {
      await updateEarlyBird(nextOn, n)
      toast.success(nextOn ? 'Early Bird offer is on.' : 'Early Bird offer is off.')
    } catch (e) { toast.error(e.message) } finally { setSaving(false) }
  }
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-body-lg font-semibold">Early Bird offer: {!on ? 'Off' : used >= limit ? 'Full' : 'On'}</h3>
          <p className="text-body-sm text-text-secondary">{used} of {limit} seats used. Students see Early Bird plans until the seats fill up.</p>
        </div>
        <div className="flex items-end gap-2">
          <FormField label="Seats" className="w-24"><Input type="number" min="0" value={seats} onChange={(e) => setSeats(e.target.value)} /></FormField>
          {Number(seats) !== limit && <Button variant="secondary" loading={saving} onClick={() => save(on)}>Save seats</Button>}
          <button
            type="button" role="switch" aria-checked={on} aria-label="Early Bird offer" disabled={saving} onClick={() => save(!on)}
            className={cn('mb-2 h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors disabled:opacity-50', on ? 'bg-primary' : 'bg-border-heavy')}
          >
            <span className={cn('block size-5 rounded-full bg-surface shadow-sm transition-transform', on && 'translate-x-5')} />
          </button>
        </div>
      </div>
    </Card>
  )
}

function PlansSection() {
  useStore()
  const toast = useToast()
  const [editing, setEditing] = useState(null) // plan | 'new'
  const { register, handleSubmit, reset, formState: { errors } } = useForm()
  const open = (p) => {
    reset(p === 'new' ? { name: '', duration_months: '', standard_price: '', description: '', is_active: true, age_group: '', is_early_bird: false } : { ...p, name: p.plain_name })
    setEditing(p)
  }
  const save = async (d) => {
    try {
      await savePlan(d, editing === 'new' ? undefined : editing.id)
      toast.success('Plan saved. New price applies to future memberships only.')
      setEditing(null)
    } catch (e) { toast.error(e.message) }
  }
  const cols = [
    { key: 'name', header: 'Plan', render: (p) => <span className="font-medium">{p.name}{p.is_early_bird && <span className="ml-2 text-caption text-warning-text">Early Bird</span>}</span> },
    { key: 'age_group', header: 'Age group', render: (p) => p.age_group || '—' },
    { key: 'duration_months', header: 'Duration', render: (p) => `${p.duration_months} month${p.duration_months > 1 ? 's' : ''}` },
    { key: 'standard_price', header: 'Price', align: 'right', render: (p) => formatINR(p.standard_price) },
    { key: 'is_active', header: 'Status', render: (p) => <StatusBadge status={p.is_active ? 'active' : 'inactive'} /> },
    { key: 'a', header: '', align: 'right', render: (p) => <Button size="sm" variant="secondary" icon={Pencil} onClick={() => open(p)}>Edit</Button> },
  ]
  return (
    <div>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div><h2 className="text-h3">Membership plans</h2><p className="text-body-sm text-text-secondary">Price changes apply to future memberships only. Past memberships keep their price.</p></div>
        <Button icon={Plus} onClick={() => open('new')}>Add Plan</Button>
      </div>
      <EarlyBirdSwitch />
      <DataTable columns={cols} rows={plans} paginate={false} minWidth={560} />
      <Modal open={!!editing} onClose={() => setEditing(null)} size="sm" title={editing === 'new' ? 'Add plan' : 'Edit plan'}
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={handleSubmit(save)}>Save plan</Button></>}>
        <form className="grid gap-4" noValidate onSubmit={handleSubmit(save)}>
          <FormField label="Plan name" hint="Optional. Leave empty to use the duration, for example 3 Months."><Input {...register('name')} /></FormField>
          <FormField label="Age group" hint="Only plans with an age group show on the student page.">
            <Select placeholder="No age group" {...register('age_group')}>{AGE_GROUPS.map((a) => <option key={a}>{a}</option>)}</Select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Duration" required error={errors.duration_months?.message}>
              <Select placeholder="Select" error={errors.duration_months} {...register('duration_months', { required: 'Required' })}>
                {/* keeps an older plan with another length editable */}
                {[...new Set([...DURATIONS, ...(editing?.duration_months ? [editing.duration_months] : [])])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{durationLabel(m)}</option>)}
              </Select>
            </FormField>
            <FormField label="Price (₹)" required error={errors.standard_price?.message}><Input type="number" min="0" error={errors.standard_price} {...register('standard_price', { required: 'Required' })} /></FormField>
          </div>
          <Checkbox label="Early Bird plan" hint="Shown only while the Early Bird offer is on and seats are left." {...register('is_early_bird')} />
          <Checkbox label="Plan is active" {...register('is_active')} />
          <button type="submit" className="hidden" />
        </form>
      </Modal>
    </div>
  )
}
