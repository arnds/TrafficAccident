import React, { useState, useEffect } from 'react';
import { Settings, Monitor, MessageSquare, Car, CheckCircle, AlertCircle, Database, Server } from 'lucide-react';
import { healthCheck } from '../services/api.js';
import { loadLawFile } from '../services/law.js';

export default function SettingsPanel({ 
  settings, 
  setSettings, 
  lawDb, 
  setLawDb, 
  backendHealth, 
  setBackendHealth 
}) {
  const lawFileRef = React.useRef(null);

  const [enableVehicleDetection, setEnableVehicleDetection] = useState(true);

  // تحديث الإعدادات عند تغيير أي قيمة
  useEffect(() => {
    setSettings(prev => ({
      ...prev,
      enableVehicleDetection
    }));
  }, [enableVehicleDetection, setSettings]);

  const onPickLawFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = await loadLawFile(file);
      setLawDb(data);
      alert(`تم تحميل ${data.length} مادة قانونية`);
    } catch (err) {
      alert('تعذر تحميل القوانين: ' + err.message);
    }
  };

  const testBackend = async () => {
    try {
      const h = await healthCheck();
      setBackendHealth(h);
      alert('الخادم متصل ✅');
    } catch (err) {
      setBackendHealth(null);
      alert('تعذر الاتصال بالخادم: ' + err.message);
    }
  };

  return (
    <div className="max-w-7xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl shadow-xl p-8">
        <div className="flex items-center mb-6">
          <Settings className="w-8 h-8 text-blue-600 ml-3" />
          <h1 className="text-3xl font-bold text-gray-800">إعدادات النظام</h1>
        </div>
        <p className="text-gray-700 text-lg">
          قم بتخصيص إعدادات التحليل والنماذج المستخدمة في النظام
        </p>
      </div>

      {/* إعدادات التحليل */}
      <div className="bg-white rounded-2xl shadow-xl p-8">
        <div className="flex items-center mb-6">
          <Monitor className="w-8 h-8 text-green-600 ml-3" />
          <h2 className="text-2xl font-bold text-gray-800">إعدادات التحليل</h2>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* الحد الأقصى للإطارات */}
          <div className="border rounded-xl p-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              الحد الأقصى للإطارات
            </label>
            <input
              type="number" 
              min="8" 
              max="30" 
              value={settings.maxFrames}
              onChange={(e) => setSettings(prev => ({ ...prev, maxFrames: Number(e.target.value || 12) }))}
              className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
            />
            <p className="text-xs text-gray-500 mt-1">عدد الإطارات المرسلة للتحليل</p>
          </div>

          {/* موديل الرؤية */}
          <div className="border rounded-xl p-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              موديل الرؤية
            </label>
            <select
              value={settings.visionModel}
              onChange={(e) => setSettings(prev => ({ ...prev, visionModel: e.target.value }))}
              className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
            >
              <option value="gpt-4.1">GPT-4.1</option>
              <option value="gpt-4o">GPT-4o</option>
              <option value="gpt-4o-mini">GPT-4o Mini</option>
            </select>
            <p className="text-xs text-gray-500 mt-1">النموذج المستخدم في تحليل الصور</p>
          </div>

          {/* موديل الإجابة */}
          <div className="border rounded-xl p-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              موديل الإجابة
            </label>
            <select
              value={settings.qaModel}
              onChange={(e) => setSettings(prev => ({ ...prev, qaModel: e.target.value }))}
              className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
            >
              <option value="gpt-4.1">GPT-4.1</option>
              <option value="gpt-4o">GPT-4o</option>
              <option value="gpt-4o-mini">GPT-4o Mini</option>
            </select>
            <p className="text-xs text-gray-500 mt-1">النموذج المستخدم في الأسئلة والأجوبة</p>
          </div>
        </div>

        {/* خيارات إضافية */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* الاستدلال القانوني */}
          <div className="border rounded-xl p-4">
            <label className="inline-flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox" 
                checked={settings.enableLegalGen}
                onChange={(e) => setSettings(prev => ({ ...prev, enableLegalGen: e.target.checked }))}
                className="w-5 h-5 text-blue-600"
              />
              <MessageSquare className="w-5 h-5 text-blue-600" />
              <span className="text-sm font-medium text-gray-800">الاستدلال القانوني</span>
            </label>
            <p className="text-xs text-gray-500 mt-1">تفعيل التحليل القانوني للحوادث</p>
          </div>

          {/* كشف المركبات */}
          <div className="border rounded-xl p-4">
            <label className="inline-flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox" 
                checked={enableVehicleDetection}
                onChange={(e) => setEnableVehicleDetection(e.target.checked)}
                className="w-5 h-5 text-green-600"
              />
              <Car className="w-5 h-5 text-green-600" />
              <span className="text-sm font-medium text-gray-800">كشف المركبات (YOLOv8)</span>
            </label>
            <p className="text-xs text-gray-500 mt-1">تفعيل كشف وتتبع المركبات في الفيديو</p>
          </div>
        </div>
      </div>

      {/* إعدادات الخادم */}
      <div className="bg-white rounded-2xl shadow-xl p-8">
        <div className="flex items-center mb-6">
          <Server className="w-8 h-8 text-blue-600 ml-3" />
          <h2 className="text-2xl font-bold text-gray-800">خادم التحليل</h2>
        </div>
        <p className="text-gray-700 mb-4">الخادم يحتفظ بمفتاح OpenAI ويؤمن الطلبات.</p>
        <div className="flex items-center gap-3">
          <button 
            onClick={testBackend} 
            className="bg-blue-600 text-white px-5 py-2 rounded-lg hover:bg-blue-700"
          >
            اختبار الاتصال
          </button>
          {backendHealth && (
            <div className="text-sm text-gray-700">
              <div>الموديل: <b>{backendHealth.model_default}</b></div>
              <div>الحد الأعلى للإطارات على الخادم: <b>{backendHealth.max_frames_server}</b></div>
              <div>مفتاح OpenAI على الخادم: <b>{backendHealth.has_api_key ? 'متوفر' : 'غير متوفر'}</b></div>
            </div>
          )}
        </div>
      </div>

      {/* قاعدة البيانات القانونية */}
      <div className="bg-white rounded-2xl shadow-xl p-8">
        <div className="flex items-center mb-6">
          <Database className="w-8 h-8 text-green-600 ml-3" />
          <h2 className="text-2xl font-bold text-gray-800">قاعدة البيانات القانونية</h2>
        </div>
        <label className="block text-sm font-medium text-gray-700 mb-2">ملف القوانين (JSON)</label>
        <div 
          className="border-2 border-dashed border-green-300 rounded-lg p-8 text-center hover:border-green-500 transition cursor-pointer"
          onClick={() => lawFileRef.current?.click()}
        >
          <Database className="w-12 h-12 text-green-400 mx-auto mb-4" />
          <p className="text-gray-700 mb-2">
            {lawDb.length ? `تم تحميل ${lawDb.length} مادة` : 'انقر لاختيار الملف'}
          </p>
          <p className="text-sm text-gray-500">تنسيق JSON مطلوب (items: [{ref,quote}])</p>
        </div>
        <input 
          ref={lawFileRef} 
          type="file" 
          accept=".json" 
          className="hidden" 
          onChange={onPickLawFile} 
        />
      </div>

      {/* حالة النظام */}
      <div className="bg-white rounded-2xl shadow-xl p-8">
        <h3 className="text-xl font-bold text-gray-800 mb-4">حالة النظام</h3>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-gray-700">اتصال الخادم</span>
            <span className={`px-3 py-1 rounded-full text-sm flex items-center gap-2 ${
              backendHealth ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
            }`}>
              {backendHealth ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {backendHealth ? 'متصل' : 'غير متصل'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-gray-700">قاعدة القوانين</span>
            <span className={`px-3 py-1 rounded-full text-sm flex items-center gap-2 ${
              lawDb.length ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
            }`}>
              {lawDb.length ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {lawDb.length ? `${lawDb.length} مادة` : 'غير محملة'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-gray-700">كشف المركبات</span>
            <span className={`px-3 py-1 rounded-full text-sm flex items-center gap-2 ${
              enableVehicleDetection ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'
            }`}>
              {enableVehicleDetection ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {enableVehicleDetection ? 'مفعل' : 'معطل'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
