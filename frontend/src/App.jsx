// src/App.jsx
import React, { useEffect, useMemo, useRef, useState } from 'react'
import SetupPanel from './components/SetupPanel'
import SettingsPanel from './components/SettingsPanel'
import UploadPanel from './components/UploadPanel'
import ReportPanel from './components/ReportPanel'
import ChatPanel from './components/ChatPanel'
import VideoPlayerOverlay from './components/VideoPlayerOverlay'

// مستخرج الإطارات الذي كان يعمل لديك (hook/utility)
import { extractFrames, selectAccidentFrames } from './hooks/useVideoFrames'

// خدمات الواجهة الحالية
import { analyzeFrames, detectVideo } from './services/api' // :contentReference[oaicite:2]{index=2}
/** ملاحظة: إذا أردت استخدام endpoint آخر:
 *   import { analyzeVideo as analyzeFrames } from './services/analysis'   // :contentReference[oaicite:3]{index=3}
 */

export default function App() {
  const [tab, setTab] = useState('upload')

  // إعدادات موحدة
  const [settings, setSettings] = useState({
    maxFrames: 12,
    visionModel: 'gpt-4.1',
    qaModel: 'gpt-4.1',
    enableLegalGen: true,
    enableVehicleDetection: true
  })

  // إعدادات النظام
  const [lawDb, setLawDb] = useState([])
  const [backendHealth, setBackendHealth] = useState(null)

  // حالة التشغيل
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  // نتائج
  const [analysis, setAnalysis] = useState(null)
  const [matches, setMatches] = useState(null)
  const [legalGenerated, setLegalGenerated] = useState(null)
  const [fraudResult, setFraudResult] = useState(null)


  // معاينة الفيديو + التتبع
  const [videoUrl, setVideoUrl] = useState(null)         // ObjectURL لعرض الفيديو فورًا
  const [detTrack, setDetTrack] = useState(null)         // ناتج /detect-video (tracks/boxes/fps ...)
  const revokeRef = useRef(null)

  // تنظيف الـ ObjectURL عند تغيير الملف أو الخروج
  useEffect(() => {
    return () => {
      if (revokeRef.current) {
        URL.revokeObjectURL(revokeRef.current)
        revokeRef.current = null
      }
    }
  }, [])

  // بدء التحليل
  const onAnalyze = async ({ file, goToReport }) => {
    if (goToReport) {
      // الانتقال للتقرير
      setTab('report')
      return
    }
    
    if (!file) return
    setErr('')
    setBusy(true)

    // 1) أظهر الفيديو فورًا (قبل أي انتظار) + ابدأ التتبّع موازيًا
    const url = URL.createObjectURL(file)
    setVideoUrl(url)
    revokeRef.current = url
    setTab('upload') // ابقَ في تبويب الرفع كي يرى المستخدم المعاينة فورًا

    // ابدأ التتبّع (YOLO/IDs) بالتوازي — لا توقف التحليل إن فشل
    detectVideo(file)
      .then((d) => setDetTrack(d || null))
      .catch(() => setDetTrack(null))

    try {
      // 2) استخرج إطارات مرشّحة للحادث (الطريقة التي كانت تعمل لديك)
      const all = await extractFrames(file, { targetWidth: 720, samples: 90 })
      const picked = selectAccidentFrames(all, {
        maxFrames: settings.maxFrames,
        neighborhood: 1,
        topk: settings.maxFrames,
      })
      const framesOnly = picked.map(p => p.dataUrl)
      const framesIndexed = picked.map((p, i) => ({ idx: i, t: p.time, url: p.dataUrl }))

      // 3) أرسل إلى الباكند للتحليل القانوني/البصري
      const res = await analyzeFrames({
        frames: framesOnly,
        frames_indexed: framesIndexed,
        model: settings.visionModel,
        max_tokens: 2000,
        enable_legal: settings.enableLegalGen,
      })

      // 4) اعرض التقرير ثم انتقل تلقائيًا لتبويب التقرير
      setAnalysis(res.analysis || null)
      setMatches(res.matches || null)
      setLegalGenerated(res.legal_generated || null)
      setFraudResult(res.fraud_analysis || null)
      setTab('report')
    } catch (e) {
      setErr(String(e?.message || e))
      // اترك المستخدم في تبويب الرفع مع المعاينة ليعيد المحاولة
      setTab('upload')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-green-50">
      {/* Tabs */}
      <div className="max-w-7xl mx-auto px-6 py-4">
        <div className="flex flex-wrap gap-2 bg-gray-100 p-1 rounded-xl">
          {[
            { id: 'setup',    label: 'الإعدادات الأولية' },
            { id: 'settings', label: 'إعدادات التحليل' },
            { id: 'upload',   label: busy ? 'جاري التحليل...' : 'رفع الفيديو' },
            { id: 'report',   label: 'التقرير' },
            { id: 'chat',     label: 'الأسئلة والأجوبة' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 rounded-lg ${tab === t.id ? 'bg-white shadow-md text-blue-600 font-medium' : 'text-gray-600 hover:text-blue-600'}`}
              disabled={busy && t.id !== 'upload'}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-6 pb-10 space-y-6">

        {tab === 'setup' && (
          <SetupPanel 
            lawDb={lawDb}
            setLawDb={setLawDb}
            backendHealth={backendHealth}
            setBackendHealth={setBackendHealth}
            maxFrames={settings.maxFrames}
            setMaxFrames={(val) => setSettings(prev => ({ ...prev, maxFrames: val }))}
          />
        )}

        {tab === 'settings' && (
          <SettingsPanel
            settings={settings}
            setSettings={setSettings}
            lawDb={lawDb}
            setLawDb={setLawDb}
            backendHealth={backendHealth}
            setBackendHealth={setBackendHealth}
          />
        )}

        {tab === 'upload' && (
          <>
            {err && <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-800">{err}</div>}

            {/* فور البدء، نُبقي لوحة الرفع كما هي ونضيف تحتها المعاينة */}
            <UploadPanel
              onAnalyze={onAnalyze}
              settings={settings}
              detTrack={detTrack}
              videoUrl={videoUrl}
            />

           
          </>
        )}

        {tab === 'report' && (
          <ReportPanel
            result={analysis}
            matches={matches}
            legalGenerated={legalGenerated}
            fraudAnalysis={fraudResult} 
          />
        )}

        {tab === 'chat' && (
          <ChatPanel 
            result={{ analysis, matches, legal_generated: legalGenerated }} 
            qaModel={settings.qaModel}
          />
        )}
      </div>
    </div>
  )
}
