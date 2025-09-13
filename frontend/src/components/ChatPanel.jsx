import React, { useState } from 'react'
import { MessageSquare, FileJson, ChevronDown, Loader2 } from 'lucide-react'
import { askQA } from '../services/api';


export default function ChatPanel({ result, qaModel = 'gpt-4.1' }) {
  const [chat, setChat] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)

  const send = async (q) => {
    if (!q?.trim() || !result) return
    const question = q.trim()
    setChat(prev => [...prev, { role: 'user', text: question }])
    setInput('')
    setLoading(true)
    try {
      const { answer } = await askQA({ question, analysis: result, max_tokens: 500, model: qaModel })
      setChat(prev => [...prev, { role: 'bot', text: answer }])
    } catch (e) {
      setChat(prev => [...prev, { role: 'bot', text: `تعذّر الحصول على إجابة: ${e.message}` }])
    } finally {
      setLoading(false)
    }
  }

  const quick = [
    'من المتسبب بالحادث؟',
    'ما المواد القانونية المرجعية؟',
    'اعرض التسلسل الزمني للأحداث.',
    'هل توجد مخالفات واضحة وما نسب المسؤولية؟',
  ]

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(result || {}, null, 2))
      alert('تم نسخ JSON إلى الحافظة')
    } catch {
      alert('تعذر النسخ — جرّب يدويًا')
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-xl">
      <div className="bg-gradient-to-r from-blue-600 to-purple-600 text-white p-6 rounded-t-2xl">
        <h2 className="text-2xl font-bold mb-2">الأسئلة والأجوبة الذكية</h2>
        <p className="opacity-90">اطرح أسئلتك حول التحليل والأساس القانوني</p>
      </div>

      {/* JSON Expand/Hide */}
      {result && (
        <div className="px-6 pt-6">
          <details className="group border rounded-xl">
            <summary className="px-4 py-3 flex items-center justify-between cursor-pointer list-none">
              <span className="flex items-center gap-2 font-bold text-gray-800">
                <FileJson className="w-5 h-5 text-gray-700" />
                نتيجة التحليل (JSON)
              </span>
              <ChevronDown className="w-5 h-5 text-gray-600 transition-transform group-open:rotate-180" />
            </summary>
            <div className="px-4 pb-4">
              <div className="bg-black rounded-lg p-4 max-h-80 overflow-auto text-left">
                <pre className="text-green-200 text-xs whitespace-pre overflow-auto" dir="ltr">
{JSON.stringify(result, null, 2)}
                </pre>
              </div>
              <div className="flex gap-2 mt-3">
                <button onClick={copyJson} className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700">نسخ JSON</button>
                <button
                  onClick={() => {
                    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = 'تقرير_الحادث_المروري.json'
                    a.click()
                    URL.revokeObjectURL(url)
                  }}
                  className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
                >
                  تحميل JSON
                </button>
              </div>
            </div>
          </details>
        </div>
      )}

      {/* Quick questions */}
      {result && (
        <div className="px-6 pt-4 flex flex-wrap gap-2">
          {quick.map((q, i) => (
            <button key={i} onClick={() => send(q)} className="bg-blue-600 text-white px-3 py-2 rounded-lg hover:bg-blue-700">
              {q}
            </button>
          ))}
        </div>
      )}

      <div className="h-96 overflow-y-auto p-6 space-y-3">
        {chat.length === 0 && (
          <div className="text-center py-8">
            <MessageSquare className="w-16 h-16 text-gray-300 mx-auto mb-4" />
            <p className="text-gray-600">ابدأ المحادثة</p>
          </div>
        )}
        {chat.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-xs lg:max-w-md px-4 py-3 rounded-lg ${m.role === 'user' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-800 border'}`}>
              <p className="whitespace-pre-wrap">{m.text}</p>
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="max-w-xs lg:max-w-md px-4 py-3 rounded-lg bg-gray-100 text-gray-800 border flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> جاري توليد الإجابة...
            </div>
          </div>
        )}
      </div>

      <div className="p-6 border-t">
        <div className="flex gap-2">
          <button
            onClick={() => send(input)}
            disabled={!result || !input.trim() || loading}
            className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 disabled:bg-gray-400 order-2"
          >
            {loading ? '...' : 'إرسال'}
          </button>
          <input
            className="flex-1 px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 text-right disabled:bg-gray-100 order-1"
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !loading && input.trim() && send(input)}
            disabled={!result || loading}
            placeholder="اكتب سؤالك..."
          />
        </div>
        {!result && <p className="text-sm text-gray-500 mt-2 text-center">يجب إجراء التحليل أولًا</p>}
      </div>
    </div>
  )
}
