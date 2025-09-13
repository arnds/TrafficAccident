import React from 'react';
import { FileVideo, Car, BarChart3, CheckCircle } from 'lucide-react';

const ProgressStep = ({ step, currentStep, isAnalyzing, isCompleted }) => {
  const steps = [
    { id: 1, name: 'استخراج الإطارات', icon: FileVideo },
    { id: 2, name: 'كشف المركبات (YOLOv8)', icon: Car },
    { id: 3, name: 'تتبع وربط الكائنات', icon: BarChart3 },
    { id: 4, name: 'التحليل والاستدلال القانوني', icon: CheckCircle }
  ];

  const stepInfo = steps.find(s => s.id === step) || steps[0];
  const Icon = stepInfo.icon;
  
  const stepCompleted = currentStep > step || isCompleted;
  const stepCurrent = currentStep === step && isAnalyzing;

  return (
    <div className={`flex items-center gap-3 p-4 rounded-lg border-2 transition-all ${
      stepCompleted ? 'border-green-500 bg-green-50' :
      stepCurrent ? 'border-blue-500 bg-blue-50 animate-pulse' :
      'border-gray-200 bg-gray-50'
    }`}>
      <div className={`w-12 h-12 rounded-full flex items-center justify-center ${
        stepCompleted ? 'bg-green-500 text-white' :
        stepCurrent ? 'bg-blue-500 text-white' :
        'bg-gray-300 text-gray-500'
      }`}>
        {stepCompleted ? <CheckCircle className="w-6 h-6" /> : <Icon className="w-6 h-6" />}
      </div>
      <div>
        <div className={`font-semibold ${
          stepCompleted ? 'text-green-700' :
          stepCurrent ? 'text-blue-700' :
          'text-gray-500'
        }`}>
          {stepInfo.name}
        </div>
        <div className="text-sm text-gray-500">
          {stepCompleted ? 'مكتمل' : stepCurrent ? 'جاري التنفيذ...' : 'في انتظار'}
        </div>
      </div>
    </div>
  );
};

const AnalysisProgress = ({ isAnalyzing, progress, currentStep, analysisComplete }) => {
  return (
    <div className="bg-white rounded-2xl shadow-xl p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-xl font-semibold">حالة التحليل</h3>
        <div className="text-2xl font-bold text-blue-600">{Math.round(progress)}%</div>
      </div>
      
      <div className="w-full bg-gray-200 rounded-full h-4 mb-6">
        <div 
          className="bg-gradient-to-r from-blue-500 to-emerald-500 h-4 rounded-full transition-all duration-500"
          style={{ width: `${progress}%` }}
        />
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(step => (
          <ProgressStep 
            key={step} 
            step={step} 
            currentStep={currentStep} 
            isAnalyzing={isAnalyzing}
            isCompleted={analysisComplete}
          />
        ))}
      </div>
    </div>
  );
};

export default AnalysisProgress;