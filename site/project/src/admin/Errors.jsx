import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { btn } from './kit.jsx'

// کارت ۷.۴ — پایش خطا: فهرست خطاهای ثبت‌شدهٔ سرور (بدون PII) و بستن هر ردیف؛ فقط مدیر کل/پشتیبانی
const faTime = (iso) => { try { return new Date(iso).toLocaleString('fa-IR') } catch { return iso } }

export function Errors({ token, toast }) {
  const [items, setItems] = useState(null)
  const [showResolved, setShowResolved] = useState(false)
  const load = () => api(`/api/admin/errors?limit=200${showResolved ? '&resolved=all' : ''}`, { token, fresh: true }).then(setItems).catch((e) => toast(e.message, true))
  useEffect(() => { load() }, [showResolved]) // eslint-disable-line react-hooks/exhaustive-deps
  const resolve = async (id) => {
    try { await api(`/api/admin/errors/${id}/resolve`, { method: 'POST', token }); load() } catch (e) { toast(e.message, true) }
  }
  return (
    <section aria-labelledby="errors-h" className="space-y-4">
      <h1 id="errors-h" className="text-[20px] font-semibold">پایش خطا</h1>
      <div className="rounded-xl bg-white p-4 shadow-raised">
        <p className="mb-3 text-[13px] text-muted">خطاهای مهم سرور (بدون اطلاعات خصوصی). «بستن» یعنی بررسی شد؛ ردیف حذف نمی‌شود.</p>
        <label className="mb-3 flex cursor-pointer items-center gap-2 text-[13px]">
          <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />نمایش بسته‌شده‌ها
        </label>
        {!items ? <p className="text-[13px] text-muted">در حال بارگذاری…</p> : !items.length ? <p className="text-[13px] text-muted">خطای بازی ثبت نشده است.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead><tr className="border-b border-silver text-start text-muted">
                <th className="p-2 text-start">زمان</th><th className="p-2 text-start">محدوده</th><th className="p-2 text-start">پیام</th>
                <th className="p-2 text-start">درخواست</th><th className="p-2 text-start"></th>
              </tr></thead>
              <tbody>
                {items.map((e) => (
                  <tr key={e.id} className="border-b border-silver/60 align-top">
                    <td className="whitespace-nowrap p-2">{faTime(e.createdAt)}</td>
                    <td className="p-2">{e.scope}</td>
                    <td className="p-2">{e.message}</td>
                    <td className="p-2" dir="ltr">{e.method} {e.path}</td>
                    <td className="p-2">{!e.resolved && <button type="button" className={btn.outline} onClick={() => resolve(e.id)}>بستن</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
