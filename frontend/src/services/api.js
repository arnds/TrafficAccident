// frontend/src/services/api.js

const BASE = import.meta.env.VITE_BACKEND_URL || "http://127.0.0.1:5000";

async function getJson(url, init = {}) {
  const res = await fetch(url, { method: "GET", ...(init || {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    const err = data?.error?.message || res.statusText || "Unknown error";
    throw new Error(`${data?.error?.code || res.status}: ${err}`);
  }
  return data;
}

async function postJson(url, body = {}, init = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
    body: JSON.stringify(body),
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    const err = data?.error?.message || res.statusText || "Unknown error";
    throw new Error(`${data?.error?.code || res.status}: ${err}`);
  }
  return data;
}

// ----- API -----

// يستخدم مسار GET /health في الباكند
export async function healthCheck() {
  return getJson(`${BASE}/health`);
}

// يرسل الإطارات المختارة + البرومبت لمسار POST /analyze-video
export async function analyzeFrames({ frames, prompt, model, max_tokens } = {}) {
  return postJson(`${BASE}/analyze-video`, { frames, prompt, model, max_tokens });
}

// يسأل الموديل عن التقرير الناتج (JSON) عبر POST /qa
export async function askQA({ question, analysis, model, max_tokens } = {}) {
  return postJson(`${BASE}/qa`, { question, analysis, model, max_tokens });
}

// نوفّر أيضًا تصديرًا افتراضيًا (اختياري)
const api = { healthCheck, analyzeFrames, askQA };
export default api;
// frontend/src/services/api.js  — استبدال detectVideo فقط

// ... (اترك التعاريف والباقي كما هي)

async function sampleVideoFrames(file, maxFrames = 12) {
  // نستخرج إطارات بشكل متساوٍ عبر الزمن
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    v.src = url
    v.preload = 'auto'
    v.muted = true
    v.playsInline = true
    v.onloadedmetadata = async () => {
      try {
        const duration = Math.max(0.1, v.duration || 0)
        const vw = v.videoWidth || 1280
        const vh = v.videoHeight || 720
        const canvas = document.createElement('canvas')
        canvas.width = vw
        canvas.height = vh
        const ctx = canvas.getContext('2d')

        const frames = []
        const N = Math.max(1, Math.min(maxFrames, 24))
        for (let i = 0; i < N; i++) {
          const t = ((i + 1) / (N + 1)) * duration
          await new Promise((res) => {
            const onSeek = () => { res(); v.removeEventListener('seeked', onSeek) }
            v.addEventListener('seeked', onSeek)
            v.currentTime = t
          })
          ctx.drawImage(v, 0, 0, vw, vh)
          const url = canvas.toDataURL('image/jpeg', 0.85)
          frames.push({ t, url })
        }
        URL.revokeObjectURL(url)
        resolve(frames)
      } catch (e) {
        URL.revokeObjectURL(url)
        reject(e)
      }
    }
    v.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('تعذر قراءة الفيديو'))
    }
  })
}

export async function detectVideo(file, maxFrames = 12) {
  // 1) نأخذ لقطات في الواجهة
  const frames = await sampleVideoFrames(file, maxFrames)

  // 2) نرسلها للسيرفر لاستخراج المربعات والتتبّع
  const res = await fetch(`${getApiBase()}/detect-video`, {
    method: "POST",
    mode: "cors",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ frames }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new Error(`HTTP ${res.status} — ${text || "detect-video failed"}`)
  }
  return res.json()
}
