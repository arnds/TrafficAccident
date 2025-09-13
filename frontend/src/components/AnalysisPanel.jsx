
import React from 'react'

export default function AnalysisPanel({ isAnalyzing, progress, steps }) {
  return (
    <div className="bg-white rounded-2xl shadow-xl p-8">
      <div className="text-center mb-8">
        <h2 className="text-2xl font-bold text-gray-800 mb-4">
          {isAnalyzing ? 'جاري التحليل باستخدام الذكاء الاصطناعي...' : 'حالة التحليل'}
        </h2>
        <div className="w-full bg-gray-200 rounded-full h-4 mb-4">
          <div className="bg-gradient-to-r from-blue-500 to-green-500 h-4 rounded-full transition-all duration-500" style={{width:`${Math.round(progress)}%`}} />
        </div>
        <p className="text-lg text-gray-600">{Math.round(progress)}% مكتمل</p>
      </div>
      <div className="space-y-3">
        {steps.map((s, i) => (
          <div key={i} className="flex items-center p-3 rounded-lg border">
            <div className={`w-6 h-6 rounded-full ml-4 flex items-center justify-center ${
              s.status === 'completed' ? 'bg-green-500' : s.status === 'processing' ? 'bg-blue-500 animate-pulse' : 'bg-gray-300'
            }`}>
              {s.status === 'completed' && <span className="text-white text-sm">✓</span>}
            </div>
            <span className={`font-medium ${s.status === 'completed' ? 'text-green-700' : s.status === 'processing' ? 'text-blue-700' : 'text-gray-500'}`}>{s.step}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
