// VideoPlayerOverlay.jsx
import React, { useRef, useState, useEffect } from 'react';
import { FileVideo, CheckCircle } from 'lucide-react';

export default function VideoPlayerWithOverlay({
  file,
  detectionData,
  showOverlay = true,
  options = {
    smooth: 0.25,     // تنعيم الصندوق (0..1)
    pathLength: 80,   // عدد نقاط المسار لكل Track
    showLabels: true,
    showPaths: true,
  },
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [videoUrl, setVideoUrl] = useState('');
  const [isLoaded, setIsLoaded] = useState(false);

  const rafRef = useRef(null);
  const resizeObsRef = useRef(null);

  // تخزين الإطارات بأي شكل، ونفس التوقيتات
  const framesRef = useRef([]);
  const timesRef = useRef([]);
  const baseSizeRef = useRef({ W: 0, H: 0 });

  // للمسارات والتنعيم
  const pathMapRef = useRef(new Map());     // id -> [{nx,ny,t}]
  const lastBuiltIdxRef = useRef(-1);
  const lastTimeRef   = useRef(0);
  const prevBoxMapRef = useRef(new Map());  // id -> [x,y,w,h] على الشاشة

  const COLORS = [
    '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff',
    '#ffa500', '#800080', '#008000', '#ffc0cb', '#a52a2a', '#808080'
  ];

  // ---- تحضير الفيديو من الملف ----
  useEffect(() => {
    if (!file) {
      setVideoUrl('');
      setIsLoaded(false);
      return;
    }
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // ---- قراءة النتائج ودعم الشكلين ----
  useEffect(() => {
    const W = Number(detectionData?.width) || 0;
    const H = Number(detectionData?.height) || 0;
    baseSizeRef.current = { W, H };

    let frames = [];
    if (Array.isArray(detectionData?.frames) && detectionData.frames.length) {
      // شكل: frames[{t, boxes[{id, x1,y1,x2,y2, cls, conf}]}]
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
          isNorm: false, // بالبكسل
        })),
      }));
    } else if (Array.isArray(detectionData?.frames_indexed) && detectionData.frames_indexed.length) {
      // شكل: frames_indexed[{t, boxes[{id, bbox:[x,y,w,h] (0..1 أو px), class, conf}]}]
      frames = detectionData.frames_indexed.map(f => ({
        t: typeof f.t === 'number' ? f.t : 0,
        boxes: (f.boxes || []).map(b => {
          let x = 0, y = 0, w = 0, h = 0, isNorm = false;
          if (Array.isArray(b.bbox)) {
            [x, y, w, h] = b.bbox.map(Number);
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
            xywh: [x, y, w, h],
            isNorm,
          };
        }),
      }));
    } else {
      frames = [];
    }

    frames.sort((a, b) => a.t - b.t);
    framesRef.current = frames;
    timesRef.current  = frames.map(f => f.t);

    // إعادة الضبط
    pathMapRef.current = new Map();
    lastBuiltIdxRef.current = -1;
    lastTimeRef.current = 0;
    prevBoxMapRef.current = new Map();
  }, [detectionData]);

  // ---- أدوات هندسية ----
  function parseObjectPosition(op) {
    if (!op) return { px: 0.5, py: 0.5 };
    const parts = op.trim().split(/\s+/);
    let x = parts[0] || '50%';
    let y = parts[1] || '50%';
    const map = { left: '0%', top: '0%', center: '50%', right: '100%', bottom: '100%' };
    x = map[x] || x; y = map[y] || y;
    const toRatio = v => v.endsWith('%') ? Math.min(1, Math.max(0, parseFloat(v)/100)) : 0.5;
    return { px: toRatio(x), py: toRatio(y) };
  }

  // يعيد مستطيل الصورة المعروضة داخل الفيديو (بدون تحريك الكانفس)
  function getDisplayedRect() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return { x: 0, y: 0, w: 1, h: 1, dpr: 1, vw: 1, vh: 1 };

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect(); // الكانفس يغطي العنصر كله
    const cw = Math.max(1, Math.round(rect.width));
    const ch = Math.max(1, Math.round(rect.height));

    // ضبط أبعاد الكانفس الفيزيائية
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width  = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }

    const vw = video.videoWidth  || cw;
    const vh = video.videoHeight || ch;
    const rV = vw / Math.max(1, vh);
    const rC = cw / Math.max(1, ch);

    let dispW, dispH, offX, offY;
    if (rV > rC) {
      dispW = cw;
      dispH = Math.round(cw / rV);
      offX = 0;
      offY = ch - dispH;
    } else {
      dispH = ch;
      dispW = Math.round(ch * rV);
      offX = cw - dispW;
      offY = 0;
    }

    // object-position الحقيقي
    const { px, py } = parseObjectPosition(getComputedStyle(video).objectPosition);
    offX = Math.round(offX * px);
    offY = Math.round(offY * py);

    return { x: offX, y: offY, w: dispW, h: dispH, dpr, vw, vh };
  }

  // يحوّل صندوق (px أو 0..1 على أبعاد الكشف) إلى إحداثيات داخل مستطيل العرض
  function toDisplayBox(box, disp) {
    const { W: baseW0, H: baseH0 } = baseSizeRef.current;
    const video = videoRef.current;
    const vw = video?.videoWidth  || baseW0 || disp.w;
    const vh = video?.videoHeight || baseH0 || disp.h;
    const BW = baseW0 || vw;
    const BH = baseH0 || vh;

    let [x, y, w, h] = box.xywh;
    // 1) إلى px على أبعاد الكشف
    if (box.isNorm) { x *= BW; y *= BH; w *= BW; h *= BH; }

    // 2) إن كانت أبعاد الكشف != أبعاد الفيديو، حوّل
    const sx = vw / Math.max(1, BW);
    const sy = vh / Math.max(1, BH);
    x *= sx; y *= sy; w *= sx; h *= sy;

    // 3) من نظام الفيديو إلى مستطيل العرض
    const sdx = disp.w / Math.max(1, vw);
    const sdy = disp.h / Math.max(1, vh);
    return [disp.x + x * sdx, disp.y + y * sdy, w * sdx, h * sdy];
  }

  function findIndexLE(times, t) {
    let lo = 0, hi = times.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return ans;
  }

  function smoothBox(id, box, factor = 0.25) {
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
  }

  // يبني نقاط مسار (مطبّعة على أبعاد الفيديو) تدريجيًا
  function buildPathsUpTo(idx) {
    const frames = framesRef.current;
    if (idx <= lastBuiltIdxRef.current) return;

    const video = videoRef.current;
    const vw = video?.videoWidth  || baseSizeRef.current.W || 1;
    const vh = video?.videoHeight || baseSizeRef.current.H || 1;
    const BW = baseSizeRef.current.W || vw;
    const BH = baseSizeRef.current.H || vh;

    for (let k = Math.max(0, lastBuiltIdxRef.current + 1); k <= idx; k++) {
      const f = frames[k];
      const t = f.t;
      for (const b of f.boxes || []) {
        let [x, y, w, h] = b.xywh;
        if (b.isNorm) { x *= BW; y *= BH; w *= BW; h *= BH; }
        const sx = vw / Math.max(1, BW);
        const sy = vh / Math.max(1, BH);
        x *= sx; y *= sy; w *= sx; h *= sy;

        const cx = (x + w / 2) / Math.max(1, vw);
        const cy = (y + h / 2) / Math.max(1, vh);

        const arr = pathMapRef.current.get(b.id) || [];
        arr.push({ nx: cx, ny: cy, t });
        while (arr.length > (options.pathLength ?? 80)) arr.shift();
        pathMapRef.current.set(b.id, arr);
      }
    }
    lastBuiltIdxRef.current = idx;
  }

  // ---- حلقة الرسم ----
  const draw = () => {
    const video  = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !showOverlay || !framesRef.current.length) {
      rafRef.current = requestAnimationFrame(draw);
      return;
    }

    const disp = getDisplayedRect(); // rect الصورة المعروضة داخل الكانفس
    const ctx = canvas.getContext('2d');
    ctx.setTransform(disp.dpr, 0, 0, disp.dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width / disp.dpr, canvas.height / disp.dpr);

    const now   = video.currentTime || 0;
    const times = timesRef.current;
    const idx   = findIndexLE(times, now);

    // لو رجعنا بالزمن — صفّر تراكم المسارات والتنعيم
    if (now + 0.05 < lastTimeRef.current) {
      pathMapRef.current   = new Map();
      lastBuiltIdxRef.current = -1;
      prevBoxMapRef.current   = new Map();
    }
    lastTimeRef.current = now;

    if (idx < 0) {
      rafRef.current = requestAnimationFrame(draw);
      return;
    }

    buildPathsUpTo(idx);

    const frame = framesRef.current[idx];
    if (frame?.boxes?.length) {
      for (const b of frame.boxes) {
        const id = b.id ?? 0;
        const color = COLORS[id % COLORS.length];

        let [x, y, w, h] = toDisplayBox(b, disp);
        if (options.smooth && options.smooth > 0) {
          [x, y, w, h] = smoothBox(id, [x, y, w, h], Math.max(0, Math.min(0.9, options.smooth)));
        }

        // صندوق
        ctx.lineWidth = 3;
        ctx.strokeStyle = color;
        ctx.strokeRect(x, y, w, h);

        // مركز
        const cx = x + w / 2, cy = y + h / 2;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI*2); ctx.fill();

        // لابل
        if (options.showLabels) {
          const label   = `${b.cls || 'vehicle'} ${id}`;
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

    rafRef.current = requestAnimationFrame(draw);
  };

  // ---- setup / teardown ----
  useEffect(() => {
    const video  = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    // نراقب تغيّر حجم عنصر الفيديو ليُعاد حساب مستطيل العرض
    const ro = new ResizeObserver(() => { /* يتم التعامل في draw */ });
    ro.observe(video);
    resizeObsRef.current = ro;

    if (isLoaded && detectionData && showOverlay) {
      if (!rafRef.current) rafRef.current = requestAnimationFrame(draw);
    }

    return () => {
      if (rafRef.current)   { cancelAnimationFrame(rafRef.current); rafRefRef=null; }
      if (resizeObsRef.current) { resizeObsRef.current.disconnect(); resizeObsRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, detectionData, showOverlay]);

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
    <div className="relative w-full bg-black rounded-xl overflow-hidden shadow-lg">
      <div className="relative">
        <video
          ref={videoRef}
          src={videoUrl}
          className="w-full h-auto max-h-[480px] object-contain"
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
            // عند الرجوع بالزمن: إعادة الضبط
            pathMapRef.current = new Map();
            lastBuiltIdxRef.current = -1;
            prevBoxMapRef.current = new Map();
            lastTimeRef.current = videoRef.current?.currentTime || 0;
          }}
        />

        {/* ملاحظة: لا تضع object-contain على الكانفس */}
        {isLoaded && detectionData && (
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />
        )}
      </div>

    </div>
  );
}
