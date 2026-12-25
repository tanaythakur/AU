import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { CircleCheck } from 'lucide-react'
import { Button, FormField, InlineAlert, Input, Select } from '@/components/ui'
import Logo from '@/components/common/Logo'
import { BRAND } from '@/data/db'
import { supabase } from '@/lib/supabaseClient'
import { friendlyError } from '@/services/dataLoader'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { todayISO } from '@/utils/format'

/** Public page (no login): the link shared on Instagram. Adds a student record only; see migration 0009. */
export default function RegisterPage() {
  useDocumentTitle('Student registration')
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm()

  const onSubmit = async (d) => {
    setError('')
    if (d.website) return setDone(true) // hidden field: only bots fill it
    try {
      const res = await supabase.rpc('public_register_student', {
        p_full_name: d.full_name, p_mobile: d.mobile, p_gender: d.gender || null, p_date_of_birth: d.date_of_birth || null,
      })
      if (res.error) throw res.error
      setDone(true)
    } catch (e) {
      setError(friendlyError(e).message)
    }
  }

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
              <p className="mt-2 text-body-sm text-text-secondary">Thank you! The academy will contact you about plans and timings.</p>
              <Button variant="secondary" className="mt-6" onClick={() => { reset(); setDone(false) }}>Register another student</Button>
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
                <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" {...register('website')} />
                <Button type="submit" className="w-full" size="lg" loading={isSubmitting}>Register</Button>
                <p className="text-caption text-text-secondary">Your details are used only by the academy to contact you.</p>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
