
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// پایهٔ استقرار: پیش‌فرض /aban/ (زیرپوشه روی میزبان واقعی)؛ با VITE_BASE=/ روی ریشه هم کار می‌کند.
// router.jsx و all ماژول‌ها از import.meta.env.BASE_URL پیروی می‌کنند.
const base = process.env.VITE_BASE || '/aban/'

export default defineConfig({
  base,
  // دادهٔ نمایشی (mock) جلوی chunk اصلی را کمی بالای 500kB برده؛ هشدار تا 600kB بسته می‌شود
  build: { chunkSizeWarningLimit: 600 },
  plugins: [
    react(),
    tailwindcss(),
    {
      // ارجاع‌های public در index.html باید با پایه پیشوند بگیرند (Vite این فایل‌ها را بازنویسی نمی‌کند)
      name: 'aban-base-index-html',
      transformIndexHtml(html) {
        return html
          .replaceAll('href="/favicon.png"', `href="${base}favicon.png"`)
          .replaceAll('href="/apple-touch-icon.png"', `href="${base}apple-touch-icon.png"`)
          .replaceAll('href="/manifest.webmanifest"', `href="${base}manifest.webmanifest"`)
          .replaceAll('url(/logo.png)', `url(${base}logo.png)`)
      },
    },
  ],
  server: {
    proxy: {
      // مقصد پروکسی با BACKEND_ORIGIN قابل تغییر است (پیش‌فرض 3000)؛ برای شبیه‌سازی «سرور در دسترس نیست» هم به‌کار می‌آید
      '/api': process.env.BACKEND_ORIGIN || 'http://localhost:3000',
      '/uploads': process.env.BACKEND_ORIGIN || 'http://localhost:3000'
    }
  }
})
