import React from 'react';
import { Clock, Car, BarChart3 } from 'lucide-react';

const AnalysisStats = ({ detectionData }) => {
  if (!detectionData) return null;

  const stats = {
    totalFrames: detectionData.frames_indexed?.length || 0,
    totalVehicles: detectionData.tracks?.length || 0,
    avgDetections: detectionData.frames_indexed?.length > 0 
      ? (detectionData.frames_indexed.reduce((sum, f) => sum + (f.boxes?.length || 0), 0) / detectionData.frames_indexed.length).toFixed(1)
      : 0
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
      <div className="bg-gradient-to-r from-blue-500 to-blue-600 text-white rounded-xl p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-blue-100 text-sm">الإطارات المحللة</p>
            <p className="text-3xl font-bold">{stats.totalFrames}</p>
          </div>
          <Clock className="w-8 h-8 text-blue-200" />
        </div>
      </div>
      
      <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 text-white rounded-xl p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-emerald-100 text-sm">المركبات المتتبعة</p>
            <p className="text-3xl font-bold">{stats.totalVehicles}</p>
          </div>
          <Car className="w-8 h-8 text-emerald-200" />
        </div>
      </div>
      
      <div className="bg-gradient-to-r from-purple-500 to-purple-600 text-white rounded-xl p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-purple-100 text-sm">متوسط الكشف/إطار</p>
            <p className="text-3xl font-bold">{stats.avgDetections}</p>
          </div>
          <BarChart3 className="w-8 h-8 text-purple-200" />
        </div>
      </div>
    </div>
  );
};

export default AnalysisStats;