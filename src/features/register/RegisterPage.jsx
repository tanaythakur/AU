import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Check, CircleCheck, Copy } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Button, FormField, InlineAlert, Input, Select } from '@/components/ui'
import Logo from '@/components/common/Logo'
import { AGE_GROUPS, BRAND, durationLabel, normalizeAgeGroup } from '@/data/db'
import { cn } from '@/utils/cn'
import { supabase } from '@/lib/supabaseClient'
import { friendlyError } from '@/services/dataLoader'
import { upiLink } from '@/services/store'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { formatINR, todayISO } from '@/utils/format'

// upi:// opens whichever app the phone treats as default (often WhatsApp), so also offer the common apps by name
const UPI_APPS = [['PhonePe', 'phonepe://pay'], ['Google Pay', 'tez://upi/pay'], ['Paytm', 'paytmmp://pay']]

/** Public page (no login), shared on Instagram: register, pick age group and plan, pay by UPI. See migration 0009. */
export default function RegisterPage() {
  useDocumentTitle('Student registration')
  const [info, setInfo] = useState(null)
  const [done, setDone] = useState(null) // null | { paid }
  const [error, setError] = useState('')
  const [group, setGroup] = useState('')
  const [planId, setPlanId] = useState('')
  const [copied, setCopied] = useState(false)
  const { register, handleSubmit, reset, watch, formState: { errors, isSubmitting } } = useForm()

  useEffect(() => {
    let alive = true
    supabase.rpc('public_registration_info').then(({ data, error: e }) => {
      if (!alive) return
      if (e) setError(friendlyError(e).message)
      else setInfo(data)
    })
    return () => { alive = false }
  }, [])

  const plans = (info?.plans || []).map((p) => ({ ...p, age_group: normalizeAgeGroup(p.age_group) }))
  const groups = [...new Set(plans.map((p) => p.age_group))].sort((a, b) => AGE_GROUPS.indexOf(a) - AGE_GROUPS.indexOf(b))
  const groupPlans = plans.filter((p) => p.age_group === group).sort((a, b) => a.duration_months - b.duration_months || a.price - b.price)
  const plan = groupPlans.find((p) => p.id === planId) || (groupPlans.length === 1 ? groupPlans[0] : null)
  const paying = !!plan && !!info?.upi_id
  const name = watch('full_name') || ''
  const payLink = paying ? upiLink({ vpa: info.upi_id, name: info.name, amount: plan.price, note: `Fees - ${name}` }) : ''

  const copyUpi = async () => {
    try {
      await navigator.clipboard.writeText(info.upi_id)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { setError('Could not copy. Press and hold the UPI ID to copy it.') }
  }

  const onSubmit = async (d) => {
    setError('')
    if (d.website) return setDone({ paid: paying }) // hidden field: only bots fill it
    if (plans.length && !plan) return setError('Select your age group and plan.')
    try {
      const res = await supabase.rpc('public_register_student', {
        p_full_name: d.full_name, p_mobile: d.mobile, p_gender: d.gender || null, p_date_of_birth: d.date_of_birth || null,
        p_plan_id: plan?.id || null, p_utr: paying ? d.utr : null,
      })
      if (res.error) throw res.error
      setDone({ paid: paying })
    } catch (e) {
      setError(friendlyError(e).message)
    }
  }

  const restart = () => { reset(); setGroup(''); setPlanId(''); setDone(null) }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo variant="full" className="mb-3 h-40 w-auto" />
          <p className="text-body-sm text-text-secondary">{BRAND.tagline}</p>
        </div>
        <div className="rounded-lg border border-border bg-surface p-6 shadow-card sm:p-8">
          {done ? (
            <div className="flex flex-col items-center text-center" role="status">
              <CircleCheck size={48} className="mb-3 text-primary" />
              <h1 className="text-h1 text-text-primary">Registration received</h1>
              <p className="mt-2 text-body-sm text-text-secondary">
                {done.paid ? 'Thank you! The academy will check your payment and confirm your membership.' : 'Thank you! The academy will contact you about plans and timings.'}
              </p>
              <Button variant="secondary" className="mt-6" onClick={restart}>Register another student</Button>
            </div>
          ) : (
            <>
              <h1 className="text-h1 text-text-primary">Student registration</h1>
              <p className="mt-1 text-body-sm text-text-secondary">Fill in your details to join the academy.</p>
              {error && <InlineAlert tone="danger" className="mt-4">{error}</InlineAlert>}
              <form noValidate onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
                <FormField label="Student name" required error={errors.full_name?.message}>
                  <Input autoComplete="name" maxLength={80} error={errors.full_name} {...register('full_name', { validate: (v) => v.trim().length >= 2 || 'Enter the student name' })} />
                </FormField>
                <FormField label="Mobile number" required error={errors.mobile?.message}>
                  <Input inputMode="numeric" autoComplete="tel-national" maxLength={10} error={errors.mobile} {...register('mobile', { required: 'Enter a mobile number', pattern: { value: /^[6-9]\d{9}$/, message: 'Enter a 10-digit mobile number' } })} />
                </FormField>
                <FormField label="Date of birth" error={errors.date_of_birth?.message}>
                  <Input type="date" min="1940-01-01" max={todayISO()} error={errors.date_of_birth} {...register('date_of_birth', { validate: (v) => !v || (v >= '1940-01-01' && v <= todayISO()) || 'Enter a valid date of birth' })} />
                </FormField>
                <FormField label="Gender">
                  <Select placeholder="—" {...register('gender')}><option>Male</option><option>Female</option><option>Other</option></Select>
                </FormField>

                {plans.some((p) => p.early_bird) && (
                  <InlineAlert tone="warning">Early Bird offer: only {info.early_bird_left} seat{info.early_bird_left === 1 ? '' : 's'} left.</InlineAlert>
                )}
                {groups.length > 0 && (
                  <FormField label="Age group" required>
                    <Select placeholder="Select age group" value={group} onChange={(e) => { setGroup(e.target.value); setPlanId('') }}>
                      {groups.map((g) => <option key={g}>{g}</option>)}
                    </Select>
                  </FormField>
                )}
                {groupPlans.length > 1 && (
                  <div>
                    <p className="mb-1 text-body-sm font-medium text-text-primary">Plan<span className="ml-0.5 text-danger">*</span></p>
                    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Plan">
                      {groupPlans.map((p) => (
                        <button
                          key={p.id} type="button" role="radio" aria-checked={plan?.id === p.id} onClick={() => setPlanId(p.id)}
                          className={cn('rounded-md border p-3 text-left transition-colors', plan?.id === p.id ? 'border-primary bg-success-bg' : 'border-border-heavy bg-surface hover:bg-background')}
                        >
                          <span className="block text-body-sm font-medium">{durationLabel(p.duration_months)}{p.early_bird && <span className="ml-1 text-caption text-warning-text">Early Bird</span>}</span>
                          <span className="block text-body-lg font-semibold">{formatINR(p.price)}</span>
                          {groupPlans.filter((x) => x.duration_months === p.duration_months).length > 1 && <span className="block text-caption text-text-secondary">{p.name}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {plan && (
                  <div className="rounded-md border border-border bg-background/60 p-4 text-center">
                    <p className="text-body-sm text-text-secondary">{plan.name} · {plan.duration_months} month{plan.duration_months > 1 ? 's' : ''}</p>
                    <p className="text-h1 text-text-primary">{formatINR(plan.price)}</p>
                    {paying && (
                      <div className="mt-3 flex flex-col items-center gap-2">
                        <div className="grid w-full grid-cols-3 gap-2">
                          {UPI_APPS.map(([label, base]) => <Button key={label} as="a" size="sm" href={payLink.replace('upi://pay', base)}>{label}</Button>)}
                        </div>
                        <Button as="a" variant="secondary" size="sm" className="w-full" href={payLink}>Other UPI app</Button>
                        <p className="text-caption text-text-secondary">or scan from another phone</p>
                        <QRCodeSVG value={payLink} size={160} marginSize={2} />
                        <div className="flex items-center gap-2">
                          <p className="select-all break-all text-body-lg font-bold text-text-primary">{info.upi_id}</p>
                          <button type="button" onClick={copyUpi} aria-label="Copy UPI ID" className="shrink-0 rounded-md border border-border-heavy bg-surface p-2 text-text-secondary hover:text-text-primary">
                            {copied ? <Check size={16} className="text-primary" /> : <Copy size={16} />}
                          </button>
                        </div>
                        {copied && <p role="status" className="text-caption text-primary">UPI ID copied</p>}
                      </div>
                    )}
                  </div>
                )}
                {paying && (
                  <FormField label="UTR number (12 digits)" required error={errors.utr?.message} hint="After paying, copy the UTR / UPI reference number from your UPI app.">
                    <Input inputMode="numeric" maxLength={12} error={errors.utr} {...register('utr', { shouldUnregister: true, pattern: { value: /^\d{12}$/, message: 'Enter the 12-digit UTR number' }, required: 'Pay first, then enter the UTR number' })} />
                  </FormField>
                )}

                <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" {...register('website')} />
                <Button type="submit" className="w-full" size="lg" loading={isSubmitting} disabled={!info}>{paying ? 'Submit registration' : 'Register'}</Button>
                <p className="text-caption text-text-secondary">Your details are used only by the academy to contact you.</p>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
