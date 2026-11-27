import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { friendlyError, resetData } from '@/services/dataLoader'

/*
 * Real Supabase Auth (email + password). No public registration: accounts are created by the project owner
 * (Supabase Dashboard) and the database only lets the allow-listed admin email exist (see migration 0002).
 * After a session exists we ALSO check the database says this user is the admin; the route guard is a convenience,
 * the real protection is Row Level Security on every table.
 */
const AuthContext = createContext(null)
const NOT_AUTHORIZED = 'This account is not authorized to use this application.'

/**
 * Name shown in the header and sidebar. Each admin sets their own in Settings (kept in their auth user metadata;
 * display only, never used for permissions). Until then: a real profile name, else one made from the email.
 */
function displayName(authUser, profile) {
  const own = String(authUser?.user_metadata?.full_name || '').trim()
  if (own) return own
  if (profile.full_name && profile.full_name !== 'Academy Admin') return profile.full_name
  const words = String(profile.email || '').split('@')[0].replace(/\d+/g, ' ').split(/[._\s-]+/).filter(Boolean)
  return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || 'Academy Admin'
}

async function fetchAdmin(session) {
  const { data, error } = await supabase.from('profiles').select('id, email, full_name, role').eq('id', session.user.id).maybeSingle()
  if (error) throw error
  if (!data || data.role !== 'admin') return null
  return { id: data.id, email: data.email, full_name: displayName(session.user, data), role: data.role }
}

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, notice: '' })
  const userId = useRef(null)
  const manualSignOut = useRef(false)

  useEffect(() => {
    let alive = true
    const set = (next) => { if (alive) setState(next) }

    const apply = async (session, notice = '') => {
      if (!session) {
        userId.current = null
        resetData()
        return set({ loading: false, user: null, notice })
      }
      if (session.user.id === userId.current) return // same user (token refresh / tab refocus): nothing to do
      try {
        const admin = await fetchAdmin(session)
        if (!admin) {
          await supabase.auth.signOut().catch(() => {})
          userId.current = null
          resetData()
          return set({ loading: false, user: null, notice: NOT_AUTHORIZED })
        }
        userId.current = session.user.id
        set({ loading: false, user: admin, notice: '' })
      } catch (e) {
        set({ loading: false, user: null, notice: friendlyError(e).message })
      }
    }

    supabase.auth.getSession().then(({ data }) => apply(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return
      // Never await Supabase calls inside this callback (it can deadlock the client): defer.
      setTimeout(() => {
        const expired = event === 'SIGNED_OUT' && userId.current && !manualSignOut.current
        apply(session, expired ? 'Your session has ended. Please sign in again.' : '')
        manualSignOut.current = false
      }, 0)
    })
    return () => { alive = false; sub.subscription.unsubscribe() }
  }, [])

  const signIn = useCallback(async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) {
      if (error.status === 429 || /rate limit|too many/i.test(error.message)) throw new Error('Too many attempts. Please wait a minute and try again.')
      if (/invalid login credentials/i.test(error.message)) throw new Error('Invalid email or password. Please check and try again.')
      if (/email not confirmed/i.test(error.message)) throw new Error('This email is not confirmed yet. Confirm the user in the Supabase dashboard.')
      throw friendlyError(error)
    }
    const admin = await fetchAdmin(data.session).catch(async (e) => { await supabase.auth.signOut().catch(() => {}); throw friendlyError(e) })
    if (!admin) {
      await supabase.auth.signOut().catch(() => {})
      throw new Error(NOT_AUTHORIZED)
    }
    userId.current = data.session.user.id
    setState({ loading: false, user: admin, notice: '' })
  }, [])

  const signOut = useCallback(async () => {
    manualSignOut.current = true
    await supabase.auth.signOut().catch(() => {})
    userId.current = null
    resetData()
    setState({ loading: false, user: null, notice: '' })
  }, [])

  const updateName = useCallback(async (name) => {
    const full_name = name.trim()
    const { error } = await supabase.auth.updateUser({ data: { full_name } })
    if (error) throw friendlyError(error)
    setState((s) => (s.user ? { ...s, user: { ...s.user, full_name } } : s))
  }, [])

  /** The current password is checked first, so an unattended open session is not enough to take over the account. */
  const email = state.user?.email
  const changePassword = useCallback(async (current, next) => {
    const check = await supabase.auth.signInWithPassword({ email, password: current })
    if (check.error) {
      if (check.error.status === 429 || /rate limit|too many/i.test(check.error.message)) throw new Error('Too many attempts. Please wait a minute and try again.')
      if (/invalid login credentials/i.test(check.error.message)) throw new Error('Current password is not correct.')
      throw friendlyError(check.error)
    }
    const { error } = await supabase.auth.updateUser({ password: next, current_password: current })
    if (error) {
      if (/same|different/i.test(error.message)) throw new Error('Choose a password you have not used before.')
      throw friendlyError(error)
    }
  }, [email])

  const value = useMemo(() => ({ ...state, signIn, signOut, updateName, changePassword }), [state, signIn, signOut, updateName, changePassword])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
