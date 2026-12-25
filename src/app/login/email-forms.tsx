'use client'
import { useActionState, useId, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { bigInputClass, buttonClass, inputClass, linkButtonClass } from '@/components/ui'
import { Turnstile } from '@/components/turnstile'
import { passwordSignIn, requestPasswordReset, signUp, updatePassword, type AuthState } from './actions'

function Notice({ state }: { state: AuthState }) {
  if (state?.error) return <p className="text-sm text-urgent" role="alert">{state.error}</p>
  if (state?.message) return <p className="text-sm text-ok" role="status">{state.message}</p>
  return null
}

function RememberMe() {
  return (
    <label className="flex min-h-11 items-center gap-2 text-base text-ink">
      <input type="checkbox" name="remember" defaultChecked className="size-5 accent-navy-800" />
      Keep me signed in
    </label>
  )
}

type FieldProps = Omit<React.ComponentProps<'input'>, 'id' | 'className'> & { label: string; hint?: string; big?: boolean }

function TextField({ label, hint, big = true, ...props }: FieldProps) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-ink">{label}</label>
      <input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...props} className={big ? bigInputClass : inputClass} />
      {hint && <p id={`${id}-hint`} className="mt-1 text-sm text-ink-muted">{hint}</p>}
    </div>
  )
}

/** Password box with an eye button to show or hide what's typed. */
export function PasswordInput({ label, hint, big = true, ...props }: FieldProps) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-ink">{label}</label>
      <div className="relative">
        <input id={id} name="password" required aria-describedby={hint ? `${id}-hint` : undefined} {...props} type={visible ? 'text' : 'password'} className={`${big ? bigInputClass : inputClass} pr-12`} />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-ink-muted hover:text-ink"
        >
          {visible ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </div>
      {hint && <p id={`${id}-hint`} className="mt-1 text-sm text-ink-muted">{hint}</p>}
    </div>
  )
}

const centerLink = 'mx-auto flex min-h-11 items-center justify-center text-sm font-semibold text-navy-800 underline-offset-2 hover:underline'

/** Email + password, with "Forgot password?" and (for members) "Email me a sign-in link instead". */
function SignInForm({ big, allowLink, onForgot }: { big: boolean; allowLink: boolean; onForgot: () => void }) {
  const [state, action, pending] = useActionState(passwordSignIn, undefined)
  return (
    <form action={action} className="space-y-3">
      <TextField label="Email" name="email" type="email" autoComplete="email" required big={big} />
      <PasswordInput label="Password" autoComplete="current-password" big={big} />
      <div className="flex items-center justify-between gap-3">
        <RememberMe />
        <button type="button" onClick={onForgot} className={linkButtonClass()}>Forgot password?</button>
      </div>
      <Turnstile resetKey={state} />
      <Notice state={state} />
      <button disabled={pending} className={buttonClass('primary', big ? 'lg' : 'md') + ' w-full'}>
        {pending ? 'Please wait…' : 'Sign in'}
      </button>
      {allowLink && (
        <button type="submit" name="intent" value="link" formNoValidate disabled={pending} className={centerLink}>
          No password? Email me a sign-in link instead
        </button>
      )}
    </form>
  )
}

function ForgotPasswordForm({ big, onBack }: { big: boolean; onBack: () => void }) {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined)
  return (
    <form action={action} className="space-y-3">
      <h2 className="text-lg font-semibold">Reset your password</h2>
      <p className="text-base text-ink-muted">Enter your email and we&apos;ll send you a link to choose a new password.</p>
      <TextField label="Email" name="email" type="email" autoComplete="email" required big={big} />
      <Turnstile resetKey={state} />
      <Notice state={state} />
      <button disabled={pending} className={buttonClass('primary', big ? 'lg' : 'md') + ' w-full'}>
        {pending ? 'Sending…' : 'Send reset link'}
      </button>
      <button type="button" onClick={onBack} className={centerLink}>Back to sign in</button>
    </form>
  )
}

function SignUpForm({ onBack }: { onBack: () => void }) {
  const [state, action, pending] = useActionState(signUp, undefined)
  return (
    <form action={action} className="space-y-3">
      <h2 className="text-lg font-semibold">Create a KAM Care account</h2>
      <TextField label="Email" name="email" type="email" autoComplete="email" required />
      <TextField label="Type your email again" name="confirmEmail" type="email" autoComplete="off" required hint="We’ll email a link to this address. Please double-check it." />
      <PasswordInput autoComplete="new-password" minLength={10} label="Password" hint="At least 10 characters" />
      <Turnstile resetKey={state} />
      <Notice state={state} />
      <button disabled={pending} className={buttonClass('primary', 'lg') + ' w-full'}>{pending ? 'Creating…' : 'Create account'}</button>
      <button type="button" onClick={onBack} className={centerLink}>I already have an account</button>
    </form>
  )
}

export function MemberEmailForms() {
  const [mode, setMode] = useState<'signin' | 'forgot' | 'signup'>('signin')
  if (mode === 'forgot') return <ForgotPasswordForm big onBack={() => setMode('signin')} />
  if (mode === 'signup') return <SignUpForm onBack={() => setMode('signin')} />
  return (
    <>
      <SignInForm big allowLink onForgot={() => setMode('forgot')} />
      <button type="button" onClick={() => setMode('signup')} className="mt-6 w-full border-t border-line pt-5 text-center text-lg font-semibold text-navy-800">
        New here? Create a KAM Care account
      </button>
    </>
  )
}

export function AdminPasswordForm() {
  const [forgot, setForgot] = useState(false)
  return (
    <div className="rounded-lg border border-line bg-white p-4">
      {forgot ? (
        <ForgotPasswordForm big={false} onBack={() => setForgot(false)} />
      ) : (
        <SignInForm big={false} allowLink={false} onForgot={() => setForgot(true)} />
      )}
    </div>
  )
}

/** Shown after following a password-reset email link. */
export function NewPasswordForm() {
  const [state, action, pending] = useActionState(updatePassword, undefined)
  return (
    <form action={action} className="space-y-3">
      <PasswordInput autoComplete="new-password" minLength={10} label="New password" hint="At least 10 characters" />
      <Notice state={state} />
      <button disabled={pending} className={buttonClass('primary', 'lg') + ' w-full'}>{pending ? 'Saving…' : 'Save new password'}</button>
    </form>
  )
}
