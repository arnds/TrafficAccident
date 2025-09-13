import React from 'react';
import { CheckCircle, BarChart3, ArrowRight } from 'lucide-react';

const ReportReadyNotification = ({ onGoToReport, onClose }) => {
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl shadow-2xl p-8 max-w-md mx-4 text-center">
        <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <CheckCircle className="w-8 h-8 text-green-600" />
        </div>
        
        <h3 className="text-2xl font-bold text-gray-900 mb-2">تم اكتمال التحليل!</h3>
        
        <p className="text-gray-600 mb-6">
          تم تحليل الفيديو وإجراء الاستدلال القانوني بنجاح. التقرير التفصيلي جاهز للعرض.
        </p>
        
        <div className="space-y-3">
          <button
            onClick={onGoToReport}
            className="w-full bg-gradient-to-r from-emerald-600 to-blue-600 text-white px-6 py-3 rounded-xl font-semibold hover:from-emerald-700 hover:to-blue-700 transition-all flex items-center justify-center gap-2"
          >
            <BarChart3 className="w-5 h-5" />
            عرض التقرير التفصيلي
            <ArrowRight className="w-5 h-5" />
          </button>
          
          <button
            onClick={onClose}
            className="w-full bg-gray-200 text-gray-700 px-6 py-3 rounded-xl font-semibold hover:bg-gray-300 transition-all"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};

export default ReportReadyNotification;