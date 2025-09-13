import React, { useMemo, useState } from 'react'
import {
  FileText,
  AlertTriangle,
  Download,
  FileJson,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Printer,
  CheckCircle2
} from 'lucide-react'
import { askQA } from '../services/api' // اتركه إن كنت ستستخدمه لاحقًا

/* ----------------------- Utilities ----------------------- */
function asText(val) {
  if (val == null) return ''
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val)
  try { return JSON.stringify(val, null, 2) } catch { return String(val) }
}

function toArray(value) {
  if (Array.isArray(value)) return value.map(asText).filter(Boolean)
  if (typeof value === 'string') {
    // نقسم سطور/فواصل عربية شائعة
    const parts = value.split(/\n+|[•\-–]+|\u060C\s*/).map(s => s.trim()).filter(Boolean)
    return parts.length ? parts : [value]
  }
  return [asText(value)].filter(Boolean)
}

function percentFromAny(x) {
  if (x == null) return 0
  const s = String(x).replace(/[^\d.]/g, '')
  const n = parseFloat(s)
  if (isNaN(n)) return 0
  return n <= 1 ? Math.round(n * 100) : Math.min(100, Math.round(n))
}

/* ----------------------- Small UI atoms ----------------------- */
const Pill = ({ children, tone = 'blue' }) => (
  <span className={`inline-block text-sm px-3 py-1 rounded-full border 
    bg-${tone}-50 border-${tone}-200 text-${tone}-700`}>
    {children}
  </span>
)

function Section({ title, icon, tone = 'slate', children, id }) {
  const Icon = icon
  return (
    <section id={id} className="bg-white/90 rounded-xl border border-gray-200 shadow-sm">
      <div className={`px-5 py-4 border-b rounded-t-xl bg-gradient-to-l from-${tone}-50 to-white`}>
        <h3 className="text-xl font-bold text-gray-800 flex items-center gap-2">
          {Icon ? <Icon className={`w-6 h-6 text-${tone}-600`} /> : null}
          {title}
        </h3>
      </div>
      <div className="p-5">{children}</div>
    </section>
  )
}

function ListOrText({ value, pill = false, tone = 'blue' }) {
  const arr = toArray(value)
  if (arr.length > 1) {
    return (
      <div className="flex flex-wrap gap-2">
        {arr.map((v, i) =>
          pill ? <Pill key={i} tone={tone}>{v}</Pill>
               : <span key={i} className="block text-gray-800">{v}</span>
        )}
      </div>
    )
  }
  return pill
    ? <Pill tone={tone}>{arr[0] ?? ''}</Pill>
    : <p className="text-gray-800 whitespace-pre-wrap">{arr[0] ?? ''}</p>
}

function ArticlesList({ articles = [] }) {
  if (!Array.isArray(articles) || articles.length === 0) return null
  return (
    <div className="space-y-4">
      {articles.map((art, i) => {
        if (typeof art === 'string') {
          return (
            <div key={i} className="bg-blue-50 p-4 rounded-lg border border-blue-200">
              <p className="text-blue-800 whitespace-pre-wrap">{art}</p>
            </div>
          )
        }
        const ref = asText(art?.ref ?? art?.Ref ?? art?.article ?? '')
        const quote = asText(art?.quote ?? art?.text ?? art?.content ?? '')
        return (
          <div key={i} className="bg-blue-50 p-4 rounded-lg border border-blue-200">
            {ref && <h4 className="font-bold text-blue-900 mb-1">{ref}</h4>}
            {quote && <p className="text-blue-800 whitespace-pre-wrap leading-relaxed">{quote}</p>}
            {!ref && !quote && <p className="text-blue-800 whitespace-pre-wrap">{asText(art)}</p>}
          </div>
        )
      })}
    </div>
  )
}

function Timeline({ items = [] }) {
  if (!items.length) return null
  return (
    <ol className="relative pr-6">
      {items.map((t, i) => (
        <li key={i} className="relative mb-5">
          <span className="absolute right-0 top-1 w-2.5 h-2.5 rounded-full bg-blue-600 shadow ring-4 ring-blue-100" />
          <div className="mr-6">
            <div className="text-gray-900 font-medium">{t}</div>
          </div>
          {i < items.length - 1 && (
            <span className="absolute right-[5px] top-3 bottom-[-18px] w-px bg-gradient-to-b from-blue-200 to-transparent" />
          )}
        </li>
      ))}
    </ol>
  )
}

/* ----------------------- Main ----------------------- */
export default function ReportPanel({ result, matches, legalGenerated, fraudAnalysis }) {
  const [showRaw, setShowRaw] = useState(false)
  const [showMatchesRaw, setShowMatchesRaw] = useState(false)
  const [showLegalRaw, setShowLegalRaw] = useState(false)
  const [copied, setCopied] = useState('')

  const analysis = result || {}
  const lawMatch = matches || {}
  const legalGen = legalGenerated || null
  const fraudData = fraudAnalysis || null  // إضافة هذا السطر
  const confidence = percentFromAny(lawMatch?.confidence)

  const events = useMemo(() => {
    const v = analysis['تسلسل_الأحداث']
    if (!v) return []
    if (Array.isArray(v)) return v.map(asText).filter(Boolean)
    if (typeof v === 'string') {
      const arr = v.split(/\n+|[•\-–]+/).map(s => s.trim()).filter(Boolean)
      return arr.length ? arr : [v]
    }
    return [asText(v)]
  }, [analysis])

  const copyJSON = (obj, name) => {
    try {
      navigator.clipboard?.writeText(JSON.stringify(obj, null, 2))
      setCopied(name)
      setTimeout(() => setCopied(''), 1200)
    } catch {}
  }

  const downloadJSON = () => {
    const payload = { analysis, matches: lawMatch, legal_generated: legalGen }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'accident_report.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  const printReport = () => {
    const el = document.getElementById('report-root')
    if (!el) return window.print()
    const w = window.open('', '_blank', 'width=1024,height=800')
    if (!w) return
    w.document.write(`
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>تقرير الحادث</title>
        <style>
          body{font-family: system-ui, -apple-system, Segoe UI, Roboto, Cairo, Tahoma; padding:20px; background:#fff;}
          .card{border:1px solid #e5e7eb; border-radius:14px; margin-bottom:16px; padding:16px;}
          pre{white-space:pre-wrap; word-break:break-word; background:#111827; color:#d1fae5; padding:12px; border-radius:10px;}
        </style>
      </head>
      <body>${el.innerHTML}</body></html>
    `)
    w.document.close()
    w.focus()
    w.print()
    w.close()
  }

  return (
    <div dir="rtl" className="bg-white rounded-2xl shadow-xl overflow-hidden border border-gray-200">
      {/* Header */}
      <div className="bg-gradient-to-l from-blue-700 via-blue-600 to-green-600 text-white p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold mb-1">تقرير تحليل الحادث المروري</h2>
            <p className="opacity-90">تحليل بصري + مطابقة قانونية (قابلة للتوضيح)</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={printReport}
              className="bg-white/15 hover:bg-white/25 border border-white/20 text-white px-4 py-2 rounded-lg inline-flex items-center gap-2"
              title="طباعة التقرير"
            >
              <Printer className="w-5 h-5" />
              طباعة
            </button>
            <button
              onClick={downloadJSON}
              className="bg-white text-blue-900 hover:bg-blue-50 px-4 py-2 rounded-lg inline-flex items-center gap-2"
              title="تحميل JSON"
            >
              <Download className="w-5 h-5" />
              تحميل JSON
            </button>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-8" id="report-root">
        {/* Visual Summary */}
        <Section title="الملخّص البصري" icon={AlertTriangle} tone="orange" id="summary">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {'نوع_الحادث' in analysis && (
              <div className="bg-orange-50/70 p-4 rounded-lg border border-orange-200">
                <div className="text-sm text-gray-600 mb-1">نوع الحادث</div>
                <ListOrText value={analysis['نوع_الحادث']} pill tone="orange" />
              </div>
            )}
            {'عدد_المركبات' in analysis && (
              <div className="bg-blue-50/70 p-4 rounded-lg border border-blue-200">
                <div className="text-sm text-gray-600 mb-1">عدد المركبات</div>
                <ListOrText value={analysis['عدد_المركبات']} pill tone="blue" />
              </div>
            )}
            {'أنواع_المركبات' in analysis && (
              <div className="bg-blue-50/70 p-4 rounded-lg border border-blue-200 md:col-span-2">
                <div className="text-sm text-gray-600 mb-1">أنواع المركبات</div>
                <ListOrText value={analysis['أنواع_المركبات']} pill tone="blue" />
              </div>
            )}
            {'اتجاهات_الحركة' in analysis && (
              <div className="bg-blue-50/70 p-4 rounded-lg border border-blue-200 md:col-span-2">
                <div className="text-sm text-gray-600 mb-1">اتجاهات الحركة</div>
                <ListOrText value={analysis['اتجاهات_الحركة']} pill tone="blue" />
              </div>
            )}
            {'سرعات_تقديرية' in analysis && (
              <div className="bg-blue-50/70 p-4 rounded-lg border border-blue-200 md:col-span-2">
                <div className="text-sm text-gray-600 mb-1">سرعات تقديرية</div>
                <ListOrText value={analysis['سرعات_تقديرية']} pill tone="blue" />
              </div>
            )}
            {'نقطة_الاصطدام' in analysis && (
              <div className="bg-blue-50/70 p-4 rounded-lg border border-blue-200">
                <div className="text-sm text-gray-600 mb-1">نقطة الاصطدام</div>
                <ListOrText value={analysis['نقطة_الاصطدام']} />
              </div>
            )}
            {'لحظة_الحدوث' in analysis && (
              <div className="bg-blue-50/70 p-4 rounded-lg border border-blue-200">
                <div className="text-sm text-gray-600 mb-1">لحظة الحدوث</div>
                <ListOrText value={analysis['لحظة_الحدوث']} pill tone="indigo" />
              </div>
            )}
            {'حالة_الطريق' in analysis && (
              <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 md:col-span-2">
                <div className="text-sm text-gray-600 mb-1">حالة الطريق</div>
                <ListOrText value={analysis['حالة_الطريق']} />
              </div>
            )}
            {'مخالفات_مرورية' in analysis && Array.isArray(analysis['مخالفات_مرورية']) && (
              <div className="bg-red-50 p-4 rounded-lg md:col-span-2 border border-red-200">
                <div className="text-sm text-gray-600 mb-2">المخالفات المرصودة</div>
                <ListOrText value={analysis['مخالفات_مرورية']} pill tone="red" />
              </div>
            )}
            {'تسلسل_الأحداث' in analysis && (
              <div className="bg-gray-50 p-4 rounded-lg md:col-span-2 border border-gray-200">
                <div className="text-sm text-gray-600 mb-2 flex items-center gap-2">
                  <Clock className="w-4 h-4" /> تسلسل الأحداث
                </div>
                <Timeline items={events} />
              </div>
            )}
            {'العوامل_المؤثرة' in analysis && (
              <div className="bg-gray-50 p-4 rounded-lg md:col-span-2 border border-gray-200">
                <div className="text-sm text-gray-600 mb-1">العوامل المؤثرة</div>
                <ListOrText value={analysis['العوامل_المؤثرة']} />
              </div>
            )}
            {'ملاحظات' in analysis && (
              <div className="bg-gray-50 p-4 rounded-lg md:col-span-2 border border-gray-200">
                <div className="text-sm text-gray-600 mb-1">ملاحظات</div>
                <ListOrText value={analysis['ملاحظات']} />
              </div>
            )}
          </div>

          {/* Raw JSON toggle */}
          <div className="mt-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setShowRaw(!showRaw)}
                className="inline-flex items-center gap-2 text-blue-700 hover:text-blue-900"
              >
                {showRaw ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                {showRaw ? 'إخفاء JSON الخام' : 'عرض JSON الخام'}
              </button>
              <button
                onClick={() => copyJSON(analysis, 'analysis')}
                className="inline-flex items-center gap-2 text-slate-600 hover:text-slate-900"
                title="نسخ JSON"
              >
                <Copy className="w-4 h-4" />
                {copied === 'analysis' ? 'تم النسخ' : 'نسخ'}
              </button>
            </div>
            {showRaw && (
              <pre className="mt-3 bg-gray-900 text-green-200 p-3 rounded-lg overflow-auto text-sm max-h-80">
                {asText(analysis)}
              </pre>
            )}
          </div>
        </Section>
          {/* قسم تحليل الاحتيال - جديد */}
  {fraudData && (
    <Section title="تحليل الاحتيال" icon={AlertTriangle} tone="red" id="fraud-analysis">
      <div className="space-y-4">
        <div className={`p-4 rounded-lg border ${
          fraudData.fraud_level === 'عالي' ? 'bg-red-50 border-red-200' :
          fraudData.fraud_level === 'متوسط' ? 'bg-yellow-50 border-yellow-200' :
          'bg-green-50 border-green-200'
        }`}>
          <div className="text-sm text-gray-600 mb-1">مستوى الاحتيال المحتمل</div>
          <div className="font-bold text-lg">
            {fraudData.fraud_level} ({fraudData.fraud_score}/100)
          </div>
        </div>
        
        {fraudData.fraud_indicators && fraudData.fraud_indicators.length > 0 && (
          <div className="bg-white p-4 rounded-lg border border-red-200">
            <div className="text-sm text-gray-600 mb-2 font-medium">مؤشرات الاحتيال المرصودة</div>
            <ul className="list-disc list-inside space-y-1">
              {fraudData.fraud_indicators.map((indicator, i) => (
                <li key={i} className="text-red-700 text-sm leading-relaxed">{indicator}</li>
              ))}
            </ul>
          </div>
        )}
        
        <div className="bg-blue-50 p-4 rounded-lg border border-blue-200">
          <div className="text-sm text-gray-600 mb-1 font-medium">التوصية</div>
          <p className="text-blue-900 leading-relaxed">{fraudData.recommendation}</p>
        </div>

        {/* عرض تقييم الاحتيال من الاستدلال القانوني إن وجد */}
        {legalGen && legalGen.تقييم_الاحتيال && (
          <div className="bg-purple-50 p-4 rounded-lg border border-purple-200">
            <div className="text-sm text-gray-600 mb-2 font-medium">التقييم القانوني للاحتيال</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="text-xs text-gray-500 mb-1">احتمالية الاحتيال</div>
                <div className="font-semibold text-purple-800">
                  {legalGen.تقييم_الاحتيال.احتمالية_الاحتيال}
                </div>
              </div>
              <div>
                <div className="text-xs text-gray-500 mb-1">درجة الثقة</div>
                <div className="font-semibold text-purple-800">
                  {legalGen.تقييم_الاحتيال.درجة_الثقة}%
                </div>
              </div>
            </div>
            
            {legalGen.تقييم_الاحتيال.نقاط_مشبوهة && legalGen.تقييم_الاحتيال.نقاط_مشبوهة.length > 0 && (
              <div className="mt-3">
                <div className="text-xs text-gray-500 mb-1">النقاط المشبوهة</div>
                <ul className="list-disc list-inside text-sm text-purple-800 space-y-1">
                  {legalGen.تقييم_الاحتيال.نقاط_مشبوهة.map((point, i) => (
                    <li key={i}>{point}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </Section>
  )}



        {/* Generative Legal Reasoning */}
        {legalGen && (
          <Section title="الاستدلال القانوني (توليدي)" icon={FileJson} tone="purple" id="legal-gen">
            <div className="space-y-4">
              {'تقدير_المسؤولية' in legalGen && (
                <div className="bg-white p-4 rounded-lg border">
                  <div className="text-sm text-gray-600 mb-1">تقدير المسؤولية</div>
                  <ListOrText value={legalGen['تقدير_المسؤولية']} />
                </div>
              )}
              {'تفسير_قانوني' in legalGen && (
                <div className="bg-white p-4 rounded-lg border">
                  <div className="text-sm text-gray-600 mb-1">تفسير قانوني</div>
                  <p className="text-gray-800 whitespace-pre-wrap leading-relaxed">{asText(legalGen['تفسير_قانوني'])}</p>
                </div>
              )}
              {'مواد_مستند_إليها' in legalGen && (
                <div className="bg-white p-4 rounded-lg border">
                  <div className="text-sm text-gray-600 mb-1">مواد مستند إليها</div>
                  <ListOrText value={legalGen['مواد_مستند_إليها']} pill tone="purple" />
                </div>
              )}
            </div>

            {/* Raw JSON toggle */}
            <div className="mt-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setShowLegalRaw(!showLegalRaw)}
                  className="inline-flex items-center gap-2 text-blue-700 hover:text-blue-900"
                >
                  {showLegalRaw ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  {showLegalRaw ? 'إخفاء JSON الاستدلال' : 'عرض JSON الاستدلال'}
                </button>
                <button
                  onClick={() => copyJSON(legalGen, 'legal')}
                  className="inline-flex items-center gap-2 text-slate-600 hover:text-slate-900"
                  title="نسخ JSON"
                >
                  <Copy className="w-4 h-4" />
                  {copied === 'legal' ? 'تم النسخ' : 'نسخ'}
                </button>
              </div>
              {showLegalRaw && (
                <pre className="mt-3 bg-gray-900 text-green-200 p-3 rounded-lg overflow-auto text-sm max-h-80">
                  {asText(legalGen)}
                </pre>
              )}
            </div>
          </Section>
        )}
      </div>
    </div>
  )
}
