import React, { useRef } from 'react'
import { Database, Server } from 'lucide-react'
import { healthCheck } from '../services/api.js'
import { loadLawFile } from '../services/law.js'

export default function SetupPanel({ lawDb, setLawDb, backendHealth, setBackendHealth, maxFrames, setMaxFrames }) {
  const lawFileRef = useRef(null)

  const onPickLawFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const data = await loadLawFile(file)
      setLawDb(data)
      alert(`تم تحميل ${data.length} مادة قانونية`)
    } catch (err) {
      alert('تعذر تحميل القوانين: ' + err.message)
    }
  }

  const testBackend = async () => {
    try {
      const h = await healthCheck()
      setBackendHealth(h)
      alert('الخادم متصل ✅')
    } catch (err) {
      setBackendHealth(null)
      alert('تعذر الاتصال بالخادم: ' + err.message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl shadow-xl p-8">
        <div className="flex items-center mb-6">
          <Server className="w-8 h-8 text-blue-600 ml-3" />
          <h2 className="text-2xl font-bold text-gray-800">خادم التحليل (Proxy)</h2>
        </div>
        <p className="text-gray-700 mb-4">الخادم يحتفظ بمفتاح OpenAI ويؤمن الطلبات.</p>
        <div className="flex items-center gap-3">
          <button onClick={testBackend} className="bg-blue-600 text-white px-5 py-2 rounded-lg hover:bg-blue-700">اختبار الاتصال</button>
          {backendHealth && (
            <div className="text-sm text-gray-700">
              <div>الموديل: <b>{backendHealth.model_default}</b></div>
              <div>الحد الأعلى للإطارات على الخادم: <b>{backendHealth.max_frames_server}</b></div>
              <div>مفتاح OpenAI على الخادم: <b>{backendHealth.has_api_key ? 'متوفر' : 'غير متوفر'}</b></div>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xl p-8">
        <div className="flex items-center mb-6">
          <Database className="w-8 h-8 text-green-600 ml-3" />
          <h2 className="text-2xl font-bold text-gray-800">قاعدة البيانات القانونية</h2>
        </div>
        <label className="block text-sm font-medium text-gray-700 mb-2">ملف القوانين (JSON)</label>
        <div className="border-2 border-dashed border-green-300 rounded-lg p-8 text-center hover:border-green-500 transition cursor-pointer"
             onClick={() => lawFileRef.current?.click()}>
          <Database className="w-12 h-12 text-green-400 mx-auto mb-4" />
          <p className="text-gray-700 mb-2">{lawDb.length ? `تم تحميل ${lawDb.length} مادة` : 'انقر لاختيار الملف'}</p>
          <p className="text-sm text-gray-500">{'تنسيق JSON مطلوب (items: [{ref,quote}])'}</p>
        </div>
        <input ref={lawFileRef} type="file" accept=".json" className="hidden" onChange={onPickLawFile} />
      </div>

      <div className="bg-white rounded-2xl shadow-xl p-8">
        <h3 className="text-xl font-bold text-gray-800 mb-4">حد أقصى لعدد الإطارات المرسلة</h3>
        <div className="flex items-center gap-4">
          <input type="range" min="4" max="24" value={maxFrames} onChange={e=>setMaxFrames(parseInt(e.target.value))} />
          <span className="text-gray-800 font-semibold">{maxFrames}</span>
        </div>
        <p className="text-sm text-gray-500 mt-2">لن نرسل إلى OpenAI إلا الإطارات المُحتمل وقوع حادث فيها وحتى هذا الحد الأقصى.</p>
      </div>

      <div className="bg-white rounded-2xl shadow-xl p-8">
        <h3 className="text-xl font-bold text-gray-800 mb-4">حالة النظام</h3>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span>اتصال الخادم</span>
            <span className={`px-3 py-1 rounded-full text-sm ${backendHealth ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
              {backendHealth ? 'متصل' : 'غير متصل'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>قاعدة القوانين</span>
            <span className={`px-3 py-1 rounded-full text-sm ${lawDb.length ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
              {lawDb.length ? `${lawDb.length} مادة` : 'غير محملة'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
