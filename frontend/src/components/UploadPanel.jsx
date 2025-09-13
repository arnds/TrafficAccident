import React, { useRef, useState, useEffect } from 'react';
import {
  Camera, Upload, PlayCircle, FileVideo, CheckCircle, AlertCircle,
  Car, Clock, BarChart3, Loader2, Eye, EyeOff, ArrowRight
} from 'lucide-react';

/* =========================
   VideoPlayerWithOverlay (محسّن + letterbox)
   ========================= */
const VideoPlayerWithOverlay = ({
  file,
  detectionData,
  showOverlay = true,
  heightVh = 70, // ⬅️ ارتفاع الحاوية كنسبة من ارتفاع الشاشة
  options = { smooth: 0.25, pathLength: 80, showLabels: true, showPaths: true }
}) => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [videoUrl, setVideoUrl] = useState('');
  const [isLoaded, setIsLoaded] = useState(false);

  const rafRef = useRef(null);
  const resizeObsRef = useRef(null);

  // إطار موحّد
  const framesRef = useRef([]);
  const timesRef = useRef([]);
  const baseSizeRef = useRef({ W: 0, H: 0 });

  // مسارات وتنعيم
  const pathMapRef = useRef(new Map());   // id -> [{nx,ny,t}]
  const lastBuiltIdxRef = useRef(-1);
  const lastTimeRef = useRef(0);
  const prevBoxMapRef = useRef(new Map()); // id -> [x,y,w,h] (على الشاشة)

  const COLORS = [
    '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff',
    '#ffa500', '#800080', '#008000', '#ffc0cb', '#a52a2a', '#808080'
  ];

  // تحميل الفيديو المحلي
  useEffect(() => {
    if (!file) { setVideoUrl(''); setIsLoaded(false); return; }
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // تهيئة الإطارات (يدعم frames أو frames_indexed)
  useEffect(() => {
    const W = Number(detectionData?.width) || 0;
    const H = Number(detectionData?.height) || 0;
    baseSizeRef.current = { W, H };

    let frames = [];
    if (Array.isArray(detectionData?.frames) && detectionData.frames.length) {
      frames = detectionData.frames.map(f => ({
        t: typeof f.t === 'number' ? f.t : 0,
        boxes: (f.boxes || []).map(b => ({
          id: b.id,
          cls: b.cls || b.class || 'vehicle',
          conf: typeof b.conf === 'number' ? b.conf : 0,
          xywh: [
            Number(b.x1 || 0),
            Number(b.y1 || 0),
            Math.max(0, Number(b.x2 || 0) - Number(b.x1 || 0)),
            Math.max(0, Number(b.y2 || 0) - Number(b.y1 || 0)),
          ],
          isNorm: false // بالبكسل
        }))
      }));
    } else if (Array.isArray(detectionData?.frames_indexed) && detectionData.frames_indexed.length) {
      frames = detectionData.frames_indexed.map(f => ({
        t: typeof f.t === 'number' ? f.t : 0,
        boxes: (f.boxes || []).map(b => {
          let x=0,y=0,w=0,h=0,isNorm=false;
          if (Array.isArray(b.bbox)) {
            [x,y,w,h] = b.bbox.map(Number);
            isNorm = (x <= 1.01 && y <= 1.01 && w <= 1.01 && h <= 1.01);
          } else {
            x = Number(b.x || 0); y = Number(b.y || 0);
            w = Number(b.w || 0); h = Number(b.h || 0);
            isNorm = (x <= 1.01 && y <= 1.01 && w <= 1.01 && h <= 1.01);
          }
          return {
            id: b.id,
            cls: b.cls || b.class || 'vehicle',
            conf: typeof b.conf === 'number' ? b.conf : (typeof b.confidence === 'number' ? b.confidence : 0),
            xywh: [x,y,w,h],
            isNorm
          };
        })
      }));
    }

    frames.sort((a,b)=>a.t - b.t);
    framesRef.current = frames;
    timesRef.current  = frames.map(f => f.t);

    // reset
    pathMapRef.current = new Map();
    lastBuiltIdxRef.current = -1;
    lastTimeRef.current = 0;
    prevBoxMapRef.current = new Map();
  }, [detectionData]);

  // أدوات هندسية
  const parseObjectPosition = (op) => {
    if (!op) return { px: 0.5, py: 0.5 };
    const parts = op.trim().split(/\s+/);
    let x = parts[0] || '50%';
    let y = parts[1] || '50%';
    const map = { left:'0%', top:'0%', center:'50%', right:'100%', bottom:'100%' };
    x = map[x] || x; y = map[y] || y;
    const toRatio = v => v.endsWith('%') ? Math.min(1, Math.max(0, parseFloat(v)/100)) : 0.5;
    return { px: toRatio(x), py: toRatio(y) };
  };

  const getDisplayedRect = () => {
    const video = videoRef.current, canvas = canvasRef.current;
    if (!video || !canvas) return { x:0,y:0,w:1,h:1,dpr:1,vw:1,vh:1 };

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const cw = Math.max(1, Math.round(rect.width));
    const ch = Math.max(1, Math.round(rect.height));
    if (canvas.width !== Math.round(cw*dpr) || canvas.height !== Math.round(ch*dpr)) {
      canvas.width = Math.round(cw*dpr);
      canvas.height = Math.round(ch*dpr);
    }

    const vw = video.videoWidth || cw;
    const vh = video.videoHeight || ch;
    const rV = vw / Math.max(1,vh);
    const rC = cw / Math.max(1,ch);

    let dispW, dispH, offX, offY;
    if (rV > rC) { dispW = cw; dispH = Math.round(cw / rV); offX = 0; offY = ch - dispH; }
    else { dispH = ch; dispW = Math.round(ch * rV); offX = cw - dispW; offY = 0; }

    const { px, py } = parseObjectPosition(getComputedStyle(video).objectPosition);
    offX = Math.round(offX * px);
    offY = Math.round(offY * py);

    return { x: offX, y: offY, w: dispW, h: dispH, dpr, vw, vh };
  };

  const toDisplayBox = (box, disp) => {
    const { W: BW0, H: BH0 } = baseSizeRef.current;
    const video = videoRef.current;
    const vw = video?.videoWidth || BW0 || disp.w;
    const vh = video?.videoHeight || BH0 || disp.h;
    const BW = BW0 || vw;
    const BH = BH0 || vh;

    let [x,y,w,h] = box.xywh;
    if (box.isNorm) { x*=BW; y*=BH; w*=BW; h*=BH; }
    const sx = vw/Math.max(1,BW), sy = vh/Math.max(1,BH);
    x*=sx; y*=sy; w*=sx; h*=sy;

    const sdx = disp.w/Math.max(1,vw), sdy = disp.h/Math.max(1,vh);
    return [disp.x + x*sdx, disp.y + y*sdy, w*sdx, h*sdy];
  };

  const findIndexLE = (times, t) => {
    let lo=0, hi=times.length-1, ans=-1;
    while (lo<=hi) {
      const mid=(lo+hi)>>1;
      if (times[mid]<=t) { ans=mid; lo=mid+1; } else { hi=mid-1; }
    }
    return ans;
  };

  const smoothBox = (id, box, factor=0.25) => {
    const prev = prevBoxMapRef.current.get(id);
    if (!prev) { prevBoxMapRef.current.set(id, box); return box; }
    const out = [
      prev[0]*factor + box[0]*(1-factor),
      prev[1]*factor + box[1]*(1-factor),
      prev[2]*factor + box[2]*(1-factor),
      prev[3]*factor + box[3]*(1-factor),
    ];
    prevBoxMapRef.current.set(id, out);
    return out;
  };

  const buildPathsUpTo = (idx) => {
    const frames = framesRef.current;
    if (idx <= lastBuiltIdxRef.current) return;

    const video = videoRef.current;
    const vw = video?.videoWidth || baseSizeRef.current.W || 1;
    const vh = video?.videoHeight || baseSizeRef.current.H || 1;
    const BW = baseSizeRef.current.W || vw;
    const BH = baseSizeRef.current.H || vh;

    for (let k=Math.max(0,lastBuiltIdxRef.current+1); k<=idx; k++) {
      const f = frames[k]; const t = f.t;
      for (const b of f.boxes || []) {
        let [x,y,w,h] = b.xywh;
        if (b.isNorm) { x*=BW; y*=BH; w*=BW; h*=BH; }
        const sx = vw/Math.max(1,BW), sy = vh/Math.max(1,BH);
        x*=sx; y*=sy; w*=sx; h*=sy;
        const cx = (x+w/2)/Math.max(1,vw);
        const cy = (y+h/2)/Math.max(1,vh);
        const arr = pathMapRef.current.get(b.id) || [];
        arr.push({ nx: cx, ny: cy, t });
        while (arr.length > (options.pathLength ?? 80)) arr.shift();
        pathMapRef.current.set(b.id, arr);
      }
    }
    lastBuiltIdxRef.current = idx;
  };

  const draw = () => {
    const video = videoRef.current, canvas = canvasRef.current;
    if (!video || !canvas || !showOverlay || !framesRef.current.length) {
      rafRef.current = requestAnimationFrame(draw);
      return;
    }

    const disp = getDisplayedRect();
    const ctx = canvas.getContext('2d');
    ctx.setTransform(disp.dpr, 0, 0, disp.dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width/disp.dpr, canvas.height/disp.dpr);

    const now = video.currentTime || 0;
    const times = timesRef.current;
    const idx = findIndexLE(times, now);

    if (now + 0.05 < lastTimeRef.current) {
      pathMapRef.current = new Map();
      lastBuiltIdxRef.current = -1;
      prevBoxMapRef.current = new Map();
    }
    lastTimeRef.current = now;

    if (idx >= 0) {
      buildPathsUpTo(idx);
      const frame = framesRef.current[idx];
      if (frame?.boxes?.length) {
        for (const b of frame.boxes) {
          const id = b.id ?? 0;
          const color = COLORS[id % COLORS.length];

          let [x,y,w,h] = toDisplayBox(b, disp);
          if (options.smooth && options.smooth > 0) {
            [x,y,w,h] = smoothBox(id, [x,y,w,h], Math.max(0, Math.min(0.9, options.smooth)));
          }

          // صندوق
          ctx.lineWidth = 3;
          ctx.strokeStyle = color;
          ctx.strokeRect(x, y, w, h);

          // مركز
          const cx = x + w/2, cy = y + h/2;
          ctx.fillStyle = color;
          ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI*2); ctx.fill();

          // لابل
          if (options.showLabels) {
            const label = `${b.cls || 'vehicle'} ${id}`;
            const confStr = typeof b.conf === 'number' ? `${Math.round(b.conf*100)}%` : '';
            ctx.font = 'bold 15px Arial';
            const tw = ctx.measureText(label).width + 14, th = 20;
            ctx.fillStyle = color + 'E6';
            ctx.fillRect(x, Math.max(0, y - th - 4), tw, th);
            ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
            ctx.strokeText(label, x + 7, Math.max(14, y - 6));
            ctx.fillStyle = '#fff';
            ctx.fillText(label, x + 7, Math.max(14, y - 6));
            if (confStr) {
              ctx.font = '12px Arial';
              ctx.strokeText(confStr, x + 7, Math.max(32, y + 10));
              ctx.fillText(confStr, x + 7, Math.max(32, y + 10));
            }
          }
        }
      }

      // مسارات
      if (options.showPaths && pathMapRef.current.size) {
        ctx.lineWidth = 2;
        for (const [id, pts] of pathMapRef.current.entries()) {
          if (!pts || pts.length < 2) continue;
          const color = COLORS[id % COLORS.length];
          ctx.strokeStyle = color + '80';
          ctx.beginPath();
          let started = false;
          for (let i = Math.max(0, pts.length - (options.pathLength ?? 80)); i < pts.length; i++) {
            const p = pts[i];
            if (p.t > now) break;
            const px = disp.x + p.nx * disp.w;
            const py = disp.y + p.ny * disp.h;
            if (!started) { ctx.moveTo(px, py); started = true; }
            else { ctx.lineTo(px, py); }
          }
          if (started) ctx.stroke();
        }
      }
    }

    rafRef.current = requestAnimationFrame(draw);
  };

  useEffect(() => {
    const video = videoRef.current, canvas = canvasRef.current;
    if (!video || !canvas) return;
    const ro = new ResizeObserver(() => { /* الحجم يحسب في draw */ });
    ro.observe(video);
    resizeObsRef.current = ro;

    if (isLoaded && detectionData && showOverlay) {
      if (!rafRef.current) rafRef.current = requestAnimationFrame(draw);
    }
    return () => {
      if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
      if (resizeObsRef.current) { resizeObsRef.current.disconnect(); resizeObsRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, detectionData, showOverlay]);

  // UI
  if (!file || !videoUrl) {
    return (
      <div className="w-full h-64 bg-gray-100 rounded-xl flex items-center justify-center border-2 border-dashed border-gray-300">
        <div className="text-center">
          <FileVideo className="w-16 h-16 mx-auto mb-3 text-gray-400" />
          <p className="text-gray-500 font-medium">
            {!file ? 'لم يتم اختيار فيديو' : 'جاري تحضير الفيديو...'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative w-full bg-black rounded-xl overflow-hidden shadow-lg"
      style={{ height: `86%` }}
    >
      <video
        ref={videoRef}
        src={videoUrl}
        className="w-full h-full object-contain"
        style={{ objectPosition: '50% 50%' }}
        controls
        muted
        playsInline
        onLoadedMetadata={() => {
          setIsLoaded(true);
          if (videoRef.current) videoRef.current.currentTime = 0;
        }}
        onCanPlay={() => setIsLoaded(true)}
        onSeeking={() => {
          pathMapRef.current = new Map();
          lastBuiltIdxRef.current = -1;
          prevBoxMapRef.current = new Map();
          lastTimeRef.current = videoRef.current?.currentTime || 0;
        }}
      />

      {isLoaded && detectionData && (
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
      )}

    </div>
  );
};

/* =========================
   صفحة الرفع والتحليل (تصميم أكبر للفيديو + رأس أصغر)
   ========================= */
export default function UploadPanel({
  onAnalyze = () => {},
  settings = {},
  detTrack = null,
  videoUrl = null,
}) {
  const fileRef = useRef(null);
  const [fileSel, setFileSel] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentStep, setCurrentStep] = useState(0);
  const [detectionData, setDetectionData] = useState(null);
  const [analysisData, setAnalysisData] = useState(null);
  const [error, setError] = useState('');
  const [showOverlay, setShowOverlay] = useState(true);
  const [analysisComplete, setAnalysisComplete] = useState(false);
  const [showReportNotification, setShowReportNotification] = useState(false);

  const onPick = (e) => {
    const f = e.target.files?.[0];
    if (f && f.type?.startsWith('video/')) {
      setFileSel(f);
      setDetectionData(null);
      setAnalysisData(null);
      setProgress(0);
      setCurrentStep(0);
      setError('');
      setAnalysisComplete(false);
      setShowReportNotification(false);
    } else {
      setFileSel(null);
    }
  };

  const extractFrames = (videoFile, maxFrames = settings.maxFrames || 24) =>
    new Promise((resolve) => {
      const video = document.createElement('video');
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const frames = [];
      video.src = URL.createObjectURL(videoFile);
      video.muted = true;

      video.addEventListener('loadedmetadata', () => {
        const duration = video.duration;
        const interval = duration / maxFrames;
        let currentTime = 0;
        let frameCount = 0;

        const captureFrame = () => {
          if (frameCount >= maxFrames) {
            URL.revokeObjectURL(video.src);
            resolve(frames);
            return;
          }
          video.currentTime = currentTime;
          video.addEventListener('seeked', function onSeeked() {
            video.removeEventListener('seeked', onSeeked);
            canvas.width = video.videoWidth; canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0);
            const dataURL = canvas.toDataURL('image/jpeg', 0.9);
            frames.push({ t: parseFloat(currentTime.toFixed(3)), url: dataURL });
            frameCount++; currentTime += interval;
            setProgress((frameCount / maxFrames) * 25);
            setTimeout(captureFrame, 150);
          });
        };
        captureFrame();
      });

      video.onerror = () => resolve([]);
    });

  const callDetectionAPI = async (frames) => {
    const API_BASE = 'http://localhost:5000';
    const r = await fetch(`${API_BASE}/detect-video`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ frames })
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.statusText} - ${await r.text()}`);
    return r.json();
  };

  const callAnalysisAPI = async (payload) => {
    const API_BASE = 'http://localhost:5000';
    const r = await fetch(`${API_BASE}/analyze-video`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.statusText} - ${await r.text()}`);
    return r.json();
  };

  const handleAnalysis = async () => {
    if (!fileSel) return;
    setIsAnalyzing(true); setProgress(0); setCurrentStep(1); setError(''); setAnalysisComplete(false);
    try {
      // الخطوة 1: استخراج الإطارات
      const frames = await extractFrames(fileSel, settings.maxFrames);
      setProgress(settings.enableVehicleDetection ? 25 : 50);

      let detectionResult = null;
      let nextStep = 2;
      
      if (settings.enableVehicleDetection) {
        // الخطوة 2: كشف المركبات
        setCurrentStep(2);
        detectionResult = await callDetectionAPI(frames);
        setDetectionData(detectionResult);
        setProgress(50);
        
        // الخطوة 3: تتبع وربط الكائنات (تلقائي مع الكشف)
        setCurrentStep(3);
        setProgress(75);
        nextStep = 4;
      } else {
        // إذا كان كشف المركبات معطل، أنشئ نتيجة فارغة
        detectionResult = { frames_indexed: [], tracks: [], meta: { fps: 25, frames: 0, unique_tracks: 0 } };
        setDetectionData(detectionResult);
        nextStep = 4;
      }

      // الخطوة الأخيرة: التحليل والاستدلال القانوني
      setCurrentStep(4);
      const analysisPayload = {
        frames: (detectionResult.frames_indexed || []).slice(0, 16).map(f => ({ t: f.t, url: f.url })),
        tracks: detectionResult.tracks || [],
        frames_indexed: detectionResult.frames_indexed || []
      };
      const analysisResult = await callAnalysisAPI(analysisPayload);
      setAnalysisData(analysisResult);
      setProgress(100);

      setTimeout(() => { setAnalysisComplete(true); setShowReportNotification(true); }, 800);

      onAnalyze({ file: fileSel, detection: detectionResult, analysis: analysisResult });
    } catch (err) {
      setError(`فشل التحليل: ${err.message}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleGoToReport = () => {
    setShowReportNotification(false);
    // سيتم التعامل مع الانتقال للتقرير في App.jsx
    onAnalyze({ goToReport: true });
  };

  const steps = [
    { id: 1, name: 'استخراج الإطارات', icon: FileVideo },
    ...(settings.enableVehicleDetection ? [
      { id: 2, name: 'كشف المركبات (YOLOv8)', icon: Car },
      { id: 3, name: 'تتبع وربط الكائنات', icon: BarChart3 }
    ] : []),
    { id: 4, name: 'التحليل والاستدلال القانوني', icon: CheckCircle }
  ];

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-5">
      {/* إشعار جاهزية التقرير */}
      {showReportNotification && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-2xl p-6 md:p-8 max-w-md mx-4 text-center">
            <div className="w-14 h-14 md:w-16 md:h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <CheckCircle className="w-7 h-7 md:w-8 md:h-8 text-green-600" />
            </div>
            <h3 className="text-xl md:text-2xl font-bold text-gray-900 mb-2">تم اكتمال التحليل!</h3>
            <p className="text-gray-600 mb-6">التقرير التفصيلي جاهز للعرض.</p>
            <button
              onClick={handleGoToReport}
              className="w-full bg-gradient-to-r from-emerald-600 to-blue-600 text-white px-6 py-3 rounded-xl font-semibold hover:from-emerald-700 hover:to-blue-700 transition-all flex items-center justify-center gap-2"
            >
              <BarChart3 className="w-5 h-5" />
              عرض التقرير التفصيلي
              <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Header (مضغوط) */}
      <header className="rounded-2xl bg-white border px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-emerald-500 flex items-center justify-center">
            <Camera className="w-6 h-6 text-white" />
          </div>
          <div className="flex-1">
            <h1 className="text-2xl md:text-3xl font-extrabold text-gray-800">
              تحليل حوادث المرور الذكي
            </h1>
            <p className="text-xs md:text-sm text-gray-600 mt-0.5">
              ارفع فيديو واضح وسيتم استخراج الإطارات وتتبع المركبات وتحليل المشهد.
            </p>
          </div>
        </div>
      </header>


      {/* Progress */}
      {(isAnalyzing || progress > 0) && (
        <div className="bg-white rounded-2xl shadow-xl p-4 md:p-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-lg md:text-xl font-semibold">حالة التحليل</h3>
            <div className="text-xl md:text-2xl font-bold text-blue-600">{Math.round(progress)}%</div>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-3 md:h-4 mb-4">
            <div
              className="bg-gradient-to-r from-blue-500 to-emerald-500 h-full rounded-full transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {steps.map(stepInfo => {
              const stepCompleted = currentStep > stepInfo.id || analysisComplete;
              const stepCurrent = currentStep === stepInfo.id && isAnalyzing;
              const Icon = stepInfo.icon;
              return (
                <div key={stepInfo.id}
                  className={`flex items-center gap-3 p-3 rounded-lg border-2 transition-all ${
                    stepCompleted ? 'border-green-500 bg-green-50' :
                    stepCurrent ? 'border-blue-500 bg-blue-50 animate-pulse' :
                    'border-gray-200 bg-gray-50'
                  }`}
                >
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                    stepCompleted ? 'bg-green-500 text-white' :
                    stepCurrent ? 'bg-blue-500 text-white' :
                    'bg-gray-300 text-gray-600'
                  }`}>
                    {stepCompleted ? <CheckCircle className="w-5 h-5" /> : <Icon className="w-5 h-5" />}
                  </div>
                  <div>
                    <div className={`text-sm font-semibold ${
                      stepCompleted ? 'text-green-700' :
                      stepCurrent ? 'text-blue-700' : 'text-gray-600'
                    }`}>
                      {stepInfo.name}
                    </div>
                    <div className="text-xs text-gray-500">
                      {stepCompleted ? 'مكتمل' : stepCurrent ? 'جاري التنفيذ...' : 'في انتظار'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* إحصاءات */}
      {detectionData && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-gradient-to-r from-blue-500 to-blue-600 text-white rounded-xl p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-blue-100 text-xs">الإطارات المحللة</p>
                <p className="text-2xl md:text-3xl font-bold">
                  {detectionData.frames_indexed?.length || detectionData.frames?.length || 0}
                </p>
              </div>
              <Clock className="w-7 h-7 text-blue-200" />
            </div>
          </div>
          <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 text-white rounded-xl p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-emerald-100 text-xs">المركبات المتتبعة</p>
                <p className="text-2xl md:text-3xl font-bold">{detectionData.tracks?.length || 0}</p>
              </div>
              <Car className="w-7 h-7 text-emerald-200" />
            </div>
          </div>
          <div className="bg-gradient-to-r from-purple-500 to-purple-600 text-white rounded-xl p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-purple-100 text-xs">متوسط الكشف/إطار</p>
                <p className="text-2xl md:text-3xl font-bold">
                  {(() => {
                    const arr = detectionData.frames_indexed || [];
                    if (!arr.length) return 0;
                    const avg = arr.reduce((s,f)=>s+(f.boxes?.length||0),0)/arr.length;
                    return avg.toFixed(1);
                  })()}
                </p>
              </div>
              <BarChart3 className="w-7 h-7 text-purple-200" />
            </div>
          </div>
        </div>
      )}

      {/* التخطيط الرئيسي: الفيديو أكبر */}
<div style={{display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "start"}}>
  

  {/* رفع الفيديو — يمين دائمًا */}
  <aside>
    <div className="bg-white rounded-2xl shadow-xl p-6 w-[300px]">
      <h3 className="text-lg md:text-xl font-semibold mb-4">اختيار الفيديو</h3>
      <div
        className="border-3 border-dashed border-blue-300 rounded-2xl p-10 hover:border-blue-500 transition-all cursor-pointer text-center"
        onClick={() => fileRef.current?.click()}
      >
        <Upload className="w-14 h-14 text-blue-400 mx-auto mb-4" />
        <p className="text-base md:text-lg text-gray-700 mb-2">
          {fileSel ? fileSel.name : 'اسحب الفيديو هنا أو انقر للتحديد'}
        </p>
        <p className="text-xs md:text-sm text-gray-500">MP4, AVI, MOV, WebM — الحد الأقصى 100MB</p>
        <input ref={fileRef} type="file" accept="video/*" onChange={onPick} className="hidden" />
      </div>

      {fileSel && (
        <div className="mt-5 p-4 bg-blue-50 rounded-xl">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-blue-900">{fileSel.name}</p>
              <p className="text-sm text-blue-700">الحجم: {(fileSel.size/(1024*1024)).toFixed(1)} MB</p>
            </div>
            <FileVideo className="w-7 h-7 text-blue-600" />
          </div>
        </div>
      )}

      <button
        onClick={handleAnalysis}
        disabled={!fileSel || isAnalyzing}
        className={`w-full mt-6 px-8 py-4 rounded-xl font-semibold text-lg transition-all transform shadow-lg ${
          fileSel && !isAnalyzing
            ? 'bg-gradient-to-r from-emerald-600 to-blue-600 text-white hover:from-emerald-700 hover:to-blue-700 hover:scale-105'
            : 'bg-gray-300 text-gray-500 cursor-not-allowed'
        }`}
      >
        {isAnalyzing ? (
          <>
            <Loader2 className="inline-block w-5 h-5 ml-2 animate-spin" />
            جاري التحليل...
          </>
        ) : (
          <>
            <PlayCircle className="inline-block w-5 h-5 ml-2" />
            بدء التحليل الذكي
          </>
        )}
      </button>

      {error && (
        <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-xl">
          <div className="flex items-center gap-2 text-red-800">
            <AlertCircle className="w-5 h-5" />
            <span className="font-medium">حدث خطأ</span>
          </div>
          <p className="text-red-700 text-sm mt-1">{error}</p>
        </div>
      )}
    </div>
  </aside>
  {/* معاينة الفيديو — يسار دائمًا */}
  <section className="w-[65%]">
    <div className="bg-white rounded-2xl shadow-xl p-4  h-[383px]">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-lg md:text-xl font-semibold">معاينة الفيديو</h3>
        {detectionData && (
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowOverlay(!showOverlay)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                showOverlay ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-700'
              }`}
            >
              {showOverlay ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              {showOverlay ? 'إخفاء التتبع' : 'عرض التتبع'}
            </button>
          </div>
        )}
      </div>

      <VideoPlayerWithOverlay
        file={fileSel}
        detectionData={detectionData}
        showOverlay={showOverlay}
        heightVh={"100%"} // عدّلها لو أردت تكبير الارتفاع
      />
    </div>
  </section>
</div>

    </div>
  );
}
