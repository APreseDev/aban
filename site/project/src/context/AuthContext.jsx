import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api } from '../api/client.js'

// توکن ورود (مشتری و مدیر یکسان) در localStorage؛ همه‌ی دسترسی‌ها با try/catch چون ممکن است در دسترس نباشد.
const KEY = 'aban-token'
const read = () => { try { return localStorage.getItem(KEY) } catch { return null } }
const write = (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY) } catch { /* */ } }

const Ctx = createContext(null)

export function AuthProvider({ children }) {
  const [token, setToken] = useState(read)
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(!!read())
  const [partner, setPartner] = useState(null)
  // وضعیت همکاری و درصد تخفیف (برای نمایش قیمت ویژه؛ قیمت نهایی را همیشه سرور حساب می‌کند)
  const loadPartner = useCallback(() => (token ? api('/api/partner/me', { token }).then(setPartner).catch(() => setPartner(null)) : setPartner(null)), [token])
  useEffect(() => { if (user) loadPartner(); else setPartner(null) }, [user, loadPartner])

  useEffect(() => {
    if (!token) { setUser(null); setChecking(false); return }
    let off = false
    setChecking(true)
    api('/api/auth/me', { token })
      .then((u) => !off && setUser(u))
      .catch((e) => { if (off) return; if (e.status === 401 || e.status === 403) { write(null); setToken(null); setUser(null) } })
      .finally(() => !off && setChecking(false))
    return () => { off = true }
  }, [token])

  const accept = useCallback((r) => { write(r.token); setToken(r.token); setUser(r.user); return r.user }, [])
  const login = useCallback(async (phone, password) => accept(await api('/api/auth/login', { method: 'POST', body: { phone, password } })), [accept])
  const register = useCallback(async (name, phone, password, referral) => accept(await api('/api/auth/register', { method: 'POST', body: { name, phone, password, referral } })), [accept])
  const logout = useCallback(() => { write(null); setToken(null); setUser(null) }, [])

  const value = useMemo(() => ({ token, user, checking, login, register, logout, accept, setUser, partner, loadPartner }), [token, user, checking, login, register, logout, accept, partner, loadPartner])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
export const useAuth = () => useContext(Ctx)
