import { useEffect } from 'react'
import { assetUrl } from '../api/client.js'

function meta(attr, key, content) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`)
  if (!content) { el?.remove(); return }
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el) }
  el.setAttribute('content', content)
}
function link(rel, href) {
  let el = document.head.querySelector(`link[rel="${rel}"]`)
  if (!href) { el?.remove(); return }
  if (!el) { el = document.createElement('link'); el.setAttribute('rel', rel); document.head.appendChild(el) }
  el.setAttribute('href', href)
}
const abs = (u) => { try { return new URL(assetUrl(u), window.location.origin).href } catch { return '' } }

// عنوان، توضیحات، Open Graph، canonical، robots و داده ساختاریافته (JSON-LD) صفحه را تنظیم می‌کند.
export function applySeo({ title, description, image, type = 'website', noindex = false, jsonLd = null, siteName = '' }) {
  const url = window.location.origin + window.location.pathname
  document.title = title
  meta('name', 'description', description)
  meta('property', 'og:title', title); meta('property', 'og:description', description)
  meta('property', 'og:type', type); meta('property', 'og:url', url); meta('property', 'og:locale', 'fa_IR')
  meta('property', 'og:site_name', siteName)
  meta('property', 'og:image', image ? abs(image) : '')
  meta('name', 'twitter:card', image ? 'summary_large_image' : 'summary')
  meta('name', 'twitter:title', title); meta('name', 'twitter:description', description)
  meta('name', 'robots', noindex ? 'noindex, follow' : '')
  link('canonical', noindex ? '' : url)
  let ld = document.getElementById('ld-json')
  if (!jsonLd) { ld?.remove(); return }
  if (!ld) { ld = document.createElement('script'); ld.id = 'ld-json'; ld.type = 'application/ld+json'; document.head.appendChild(ld) }
  ld.textContent = JSON.stringify(jsonLd)
}

export function useSeo(opts) {
  const key = JSON.stringify(opts)
  useEffect(() => { applySeo(opts) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
}
