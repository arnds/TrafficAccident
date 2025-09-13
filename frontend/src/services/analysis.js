import { extractFrames, selectAccidentFrames } from '../hooks/useVideoFrames.js'
import { analyzeFrames } from './api.js'
import { searchLawDatabase } from './law.js'

const ANALYSIS_STEPS = [
  'استخراج إطارات الفيديو...',
  'تحديد مشاهد الاشتباه بالحادث...',
  'إرسال الإطارات إلى OpenAI Vision...',
  'مطابقة النتائج مع القوانين...',
  'إنتاج التقرير النهائي...'
]

function updateStep(setState, i, status) {
  setState(prev => ({...prev, steps: prev.steps.map((s,idx)=> idx===i?{...s,status}:s)}))
}

export async function performFullAnalysis({ videoFile, lawDb, maxFrames, setAnalysisState }) {
  // init state
  setAnalysisState({
    isAnalyzing: true,
    progress: 0,
    steps: ANALYSIS_STEPS.map(s=>({step:s,status:'pending'})),
    result: null
  })

  // helper to update progress
  const prog = (i, total=ANALYSIS_STEPS.length) => (i/total)*100

  try {
    // step 0
    updateStep(setAnalysisState, 0, 'processing')
    const allFrames = await extractFrames(videoFile, { targetWidth: 640, samples: 60 })
    updateStep(setAnalysisState, 0, 'completed')
    setAnalysisState(prev=>({...prev, progress: prog(1)}))

    // step 1
    updateStep(setAnalysisState, 1, 'processing')
    const picked = selectAccidentFrames(allFrames, { maxFrames, neighborhood: 1, topk: maxFrames })
    if (!picked.length) throw new Error('لم يتم العثور على مشاهد مرشحة لحادث.')
    updateStep(setAnalysisState, 1, 'completed')
    setAnalysisState(prev=>({...prev, progress: prog(2)}))

    // step 2
    updateStep(setAnalysisState, 2, 'processing')
    const prompt = `
تحليل فيديو حادث مروري. قم بتحليل الصور المرفقة واستخرج المعلومات التالية:

1. عدد المركبات المشاركة في الحادث
2. نوع كل مركبة (سيارة، شاحنة، دراجة نارية، الخ)
3. اتجاه حركة كل مركبة
4. السرعة التقديرية لكل مركبة
5. نقطة الاصطدام ولحظة الحدوث
6. حالة الطريق (جاف، مبلل، إشارات مرورية)
7. وجود مخالفات مرورية واضحة
8. تسلسل الأحداث الزمني
9. العوامل المؤثرة (طقس، رؤية، إشارات)
10. تقدير المسؤولية الأولي

أجب بصيغة JSON منظمة باللغة العربية.
`.trim()

    const analysis = await analyzeFrames({
      frames: picked.map(p=>p.dataUrl),
      prompt
    })
    updateStep(setAnalysisState, 2, 'completed')
    setAnalysisState(prev=>({...prev, progress: prog(3)}))

    // step 3
    updateStep(setAnalysisState, 3, 'processing')
    const keywords = []
    if (Array.isArray(analysis['مخالفات_مرورية'])) {
      for (const v of analysis['مخالفات_مرورية']) {
        if (v.includes('سرعة')) keywords.push('سرعة','تجاوز')
        if (v.includes('أولوية')) keywords.push('أولوية','تقاطع')
        if (v.includes('إشارة')) keywords.push('إشارة','ضوئية')
        if (v.includes('مسافة')) keywords.push('مسافة','أمان')
        if (v.includes('مسار')) keywords.push('مسار','حارة')
      }
    }
    const laws = searchLawDatabase(lawDb, keywords).slice(0,5)
    updateStep(setAnalysisState, 3, 'completed')
    setAnalysisState(prev=>({...prev, progress: prog(4)}))

    // step 4
    updateStep(setAnalysisState, 4, 'processing')
    const result = { ...analysis, 'قوانين_مطبقة': laws }
    updateStep(setAnalysisState, 4, 'completed')
    setAnalysisState(prev=>({...prev, progress: 100, isAnalyzing: false, result }))
  } catch (e) {
    setAnalysisState(prev=>({...prev, isAnalyzing:false}))
    throw e
  }
}
