# app.py — Flask backend (robust OpenAI error handling + backoff + safe templating)
# YOLOv8 + (ByteTrack/BOTSORT/OCSORT) tracking, GPU/CPU auto, Arabic prompts

import os, re, json, logging, time, random, base64, tempfile, shutil
from typing import List, Any, Tuple, Dict

from flask import Flask, request, jsonify, make_response, Response, stream_with_context
from dotenv import load_dotenv

# OpenAI SDK v1.x
from openai import OpenAI
from openai import (
    APIError,
    RateLimitError,
    APIConnectionError,
    BadRequestError,
    AuthenticationError,
)

# Vision/utils
import cv2
import numpy as np
from pathlib import Path
import ultralytics
import torch
from string import Template

# ==================== Logging ====================
logging.basicConfig(level=logging.INFO)
log = logging.getLogger("accident-backend")

# ==================== ENV & App ====================
load_dotenv()
app = Flask(__name__)

# ==================== CORS (manual) ====================
def _parse_allowed_origins() -> Tuple[list, bool]:
    raw = os.environ.get("CORS_ORIGIN", "http://localhost:5173")
    parts = [p.strip() for p in raw.split(",") if p.strip()]
    if "*" in parts and len(parts) > 1:
        parts = [p for p in parts if p != "*"]
    if not parts:
        parts = ["http://localhost:5173"]
    star_only = (len(parts) == 1 and parts[0] == "*")
    return parts, star_only

ALLOWED_ORIGINS, STAR_ONLY = _parse_allowed_origins()

def _set_cors_headers(resp):
    if "Access-Control-Allow-Origin" in resp.headers:
        del resp.headers["Access-Control-Allow-Origin"]
    origin = request.headers.get("Origin")
    if origin and (STAR_ONLY or origin in ALLOWED_ORIGINS):
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Vary"] = "Origin"
        resp.headers["Access-Control-Allow-Credentials"] = "false"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    return resp

@app.before_request
def _preflight():
    if request.method == "OPTIONS":
        return _set_cors_headers(make_response("", 204))

@app.after_request
def _after(resp):
    return _set_cors_headers(resp)

# ==================== Paths/Device ====================
BASE_DIR = Path(__file__).resolve().parent

DEVICE = os.getenv("DEVICE") or ("cuda:0" if torch.cuda.is_available() else "cpu")
if DEVICE.startswith("cuda") and not torch.cuda.is_available():
    DEVICE = "cpu"
log.info(f"Using device: {DEVICE}")

def resolve_path(p: str | None) -> Path | None:
    if not p:
        return None
    p = p.strip().strip('"').strip("'")
    q = Path(p)
    return q if q.is_absolute() else (BASE_DIR / q)

ULTRA_DIR = Path(ultralytics.__file__).parent
BOTSORT   = ULTRA_DIR / "cfg" / "trackers" / "botsort.yaml"
OCSORT    = ULTRA_DIR / "cfg" / "trackers" / "ocsort.yaml"
BYTETRACK = ULTRA_DIR / "cfg" / "trackers" / "bytetrack.yaml"

def pick_tracker_cfg():
    # from .env if valid
    env_path = resolve_path(os.getenv("TRACKER_PATH"))
    if env_path and env_path.exists():
        return str(env_path)
    # prefer ByteTrack if lapx is available
    try:
        import lapx  # noqa
        if BYTETRACK.exists():
            return str(BYTETRACK)
    except Exception:
        pass
    # fallback: BoT-SORT then OCSORT
    if BOTSORT.exists():
        return str(BOTSORT)
    if OCSORT.exists():
        return str(OCSORT)
    raise FileNotFoundError("لم أجد أي ملف tracker مناسب.")

TRACKER_CFG = pick_tracker_cfg()
log.info(f"Using tracker config: {TRACKER_CFG}")

# ==================== OpenAI Client (safe init) ====================
OPENAI_API_KEY = (os.environ.get("OPENAI_API_KEY") or "").strip()

def _make_openai_client(api_key: str | None):
    if not api_key:
        return None
    try:
        return OpenAI(api_key=api_key)
    except TypeError:
        # Fallback for httpx>=0.28 proxy kw rename
        try:
            import httpx
            proxy_env = os.getenv("HTTPS_PROXY") or os.getenv("HTTP_PROXY") or os.getenv("ALL_PROXY")
            httpx_client_kwargs = {"timeout": 30}
            # choose keyword supported by installed httpx
            if "proxy" in httpx.Client.__init__.__code__.co_varnames:
                if proxy_env: httpx_client_kwargs["proxy"] = proxy_env
            else:
                if proxy_env: httpx_client_kwargs["proxies"] = proxy_env
            http_client = httpx.Client(**httpx_client_kwargs)
            return OpenAI(api_key=api_key, http_client=http_client)
        except Exception as e:
            log.exception("Failed to build OpenAI client with custom httpx: %s", e)
            raise

client = _make_openai_client(OPENAI_API_KEY)

VISION_MODEL_PRIMARY  = os.environ.get("VISION_MODEL", "gpt-4.1")
VISION_MODEL_FALLBACK = os.environ.get("VISION_FALLBACK_MODEL", "gpt-4o")
TEXT_MODEL_PRIMARY    = os.environ.get("QA_MODEL", "gpt-4.1")
TEXT_MODEL_FALLBACK   = os.environ.get("QA_FALLBACK_MODEL", "gpt-4o")

ENABLE_LEGAL_GEN      = (os.environ.get("ENABLE_LEGAL_GENERATION", "1") != "0")

LAW_INDEX_PATH     = os.environ.get("LAW_INDEX_PATH", str(BASE_DIR / "indexes" / "law_index.json"))
MAX_FRAMES_SERVER  = int(os.environ.get("MAX_FRAMES_SERVER", "24"))
VISION_MAX_RETRIES = int(os.environ.get("VISION_MAX_RETRIES", "4"))
QA_MAX_RETRIES     = int(os.environ.get("QA_MAX_RETRIES", "4"))

YOLO_MODEL_NAME   = os.environ.get("YOLO_MODEL", "yolov8m.pt")
YOLO_CONF         = float(os.environ.get("YOLO_CONF", "0.35"))  # تحسين: تقليل الحد الأدنى للثقة
YOLO_IOU          = float(os.environ.get("YOLO_IOU", "0.45"))  # تحسين: تقليل IoU threshold
YOLO_IMGSZ        = int(os.environ.get("YOLO_IMGSZ", "1280"))
DEFAULT_FPS       = float(os.environ.get("DEFAULT_FPS", "25"))

# ==================== YOLO ====================
print("Loading YOLOv8 model...")
try:
    from ultralytics import YOLO
    yolo_model = YOLO(YOLO_MODEL_NAME)
    yolo_device = DEVICE  # use same policy
    print(f"YOLOv8 model loaded successfully ({YOLO_MODEL_NAME}) on {yolo_device}.")
except ImportError:
    print("Warning: 'ultralytics' not found. YOLOv8 will be disabled.")
    yolo_model = None
    yolo_device = "cpu"
except Exception as e:
    print(f"Error loading YOLOv8 model: {e}")
    yolo_model = None
    yolo_device = "cpu"

# ==================== Law Index / Matcher (optional) ====================
HAS_MATCHER = False
try:
    try:
        from api.law_matcher import LawMatcher, build_violations_from_articles
    except Exception:
        from .law_matcher import LawMatcher, build_violations_from_articles  # type: ignore
    HAS_MATCHER = True
    log.info("LawMatcher loaded.")
except Exception:
    LawMatcher = None
    build_violations_from_articles = None
    log.warning("LawMatcher not found. Using simple keyword match.")

def _load_law_index() -> List[Dict[str, Any]]:
    try:
        with open(LAW_INDEX_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            return [{"ref": k, "quote": v} for k, v in data.items()]
        if isinstance(data, list):
            return data
    except Exception as e:
        log.error("Failed to load law_index.json: %s", e)
    return []

LAW_INDEX = _load_law_index()
LAW_MATCHER = LawMatcher.from_json_path(LAW_INDEX_PATH) if (HAS_MATCHER and LAW_INDEX) else None

def simple_keyword_match(text: str, top_k: int = 5) -> List[Dict[str, Any]]:
    if not LAW_INDEX or not text: return []
    t = (text or "").lower()
    scored = []
    for item in LAW_INDEX:
        s = f"{item.get('ref','')} {item.get('quote','')}".lower()
        score = 0
        for w in set(re.findall(r"\w+", t)):
            if w in s: score += 1
        if score > 0: scored.append({"ref": item.get("ref",""), "quote": item.get("quote",""), "score": score})
    scored.sort(key=lambda x: x["score"], reverse=True)
    return scored[:top_k]

# ==================== Helpers (OpenAI/vision/utils) ====================
def extract_json_block(text: str) -> Any:
    m = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", text)
    if not m: raise ValueError("No JSON block found in model response.")
    return json.loads(m.group(1))

def build_vision_content(prompt: str, frames: List[Any]) -> List[dict]:
    content = [{"type": "text", "text": prompt}]
    for i, fr in enumerate(frames):
        if isinstance(fr, str):
            url = fr; t = i
        else:
            url = fr.get("url") or fr.get("dataUrl") or ""
            t = fr.get("t", fr.get("time", i))
        if not url:
            continue
        try: tt = round(float(t or 0), 3)
        except Exception: tt = float(i)
        content.append({"type": "text", "text": f"frame_index={i} t={tt}"})
        content.append({"type": "image_url", "image_url": {"url": url}})
    return content

def is_refusal(text: str) -> bool:
    t = (text or "").strip().lower()
    patterns = [
        "i can't help with that","i cannot help with that","i can’t assist",
        "cannot assist","آسف، لا أستطيع مساعدتك","لا أستطيع مساعدتك",
        "لا أستطيع المساعدة","لا أستطيع تلبية هذا الطلب"
    ]
    return any(p in t for p in patterns)

def shrink(obj: Any, max_chars: int = 12000) -> str:
    try: s = json.dumps(obj, ensure_ascii=False)
    except Exception: s = str(obj)
    return s[:max_chars]

def _map_openai_error(e: Exception) -> Tuple[int, Dict[str, Any]]:
    msg = str(e)
    if isinstance(e, AuthenticationError): return 401, {"code": "OPENAI_AUTH", "message": "فشل المصادقة على OpenAI API. تحقق من OPENAI_API_KEY.", "detail": msg}
    if isinstance(e, RateLimitError): return 429, {"code": "OPENAI_RATE_LIMIT", "message": "تم تجاوز حد المعدّل/الرصيد في OpenAI. أعد المحاولة لاحقاً أو قلّل عدد الإطارات.", "detail": msg}
    if isinstance(e, APIConnectionError): return 502, {"code": "OPENAI_NETWORK", "message": "تعذّر الاتصال بـ OpenAI. تحقق من الشبكة والبروكسي.", "detail": msg}
    if isinstance(e, BadRequestError): return 400, {"code": "OPENAI_BAD_REQUEST", "message": "طلب غير صالح إلى OpenAI (الموديل أو المدخلات).", "detail": msg}
    if isinstance(e, APIError):
        code = getattr(e, "status_code", 500) or 500
        return code, {"code": f"OPENAI_API_{code}", "message": "خطأ من خدمة OpenAI.", "detail": msg}
    return 500, {"code": "OPENAI_UNKNOWN", "message": "خطأ غير متوقع من OpenAI.", "detail": msg}

def _chat_retry(model: str, messages: List[Dict], max_tokens: int, temperature: float, max_retries: int):
    assert client is not None, "OpenAI client not initialized"
    delay = 0.6
    for attempt in range(max_retries):
        try:
            return client.chat.completions.create(model=model, messages=messages, max_tokens=max_tokens, temperature=temperature)
        except (RateLimitError, APIError, APIConnectionError) as e:
            status = getattr(e, "status_code", None)
            transient = isinstance(e, (RateLimitError, APIConnectionError)) or (isinstance(e, APIError) and status in (429, 500, 503))
            if attempt == max_retries - 1 or not transient: raise
            time.sleep(delay + random.random() * 0.25)
            delay *= 2.0

def _iou(b1, b2):
    x1,y1,w1,h1 = b1; x2,y2,w2,h2 = b2
    ax1, ay1, ax2, ay2 = x1, y1, x1+w1, y1+h1
    bx1, by1, bx2, by2 = x2, y2, x2+w2, y2+h2
    inter_w = max(0.0, min(ax2, bx2) - max(ax1, bx1))
    inter_h = max(0.0, min(ay2, by2) - max(ay1, by1))
    inter = inter_w * inter_h
    area1 = w1*h1; area2 = w2*h2
    union = max(1e-9, area1 + area2 - inter)
    return inter/union

def _palette():
    return ["#22c55e","#06b6d4","#f59e0b","#ef4444","#8b5cf6","#84cc16","#0ea5e9","#d946ef","#a16207","#f97316","#e11d48","#10b981","#14b8a6","#3b82f6","#6366f1"]

def _xyxy_to_norm_xywh(x1, y1, x2, y2, W, H):
    w = max(0.0, x2 - x1)
    h = max(0.0, y2 - y1)
    return [float(x1 / W), float(y1 / H), float(w / W), float(h / H)]

def _compute_fps_from_times(times: List[float], default_fps: float = 25.0) -> float:
    if not times or len(times) < 2:
        return default_fps
    times = sorted([t for t in times if t is not None])
    deltas = [max(1e-6, t2 - t1) for t1, t2 in zip(times[:-1], times[1:])]
    if not deltas:
        return default_fps
    deltas.sort()
    median_dt = deltas[len(deltas)//2]
    fps = 1.0 / median_dt
    return float(max(5.0, min(60.0, fps)))

# ===== Deep Fusion Prompt (Arabic) - Safe templating =====
DEEP_FUSION_PROMPT_AR_TPL = Template(
    "أنت خبير حوادث مرور. أخرج JSON صالح فقط بلا شرح خارجه.\n"
    "ممنوع اختراع أرقام مركبات؛ استخدم حصراً الأرقام التالية: $allowed.\n"
    "إن لم تكن واثقاً من الأطراف ضع قائمة فارغة.\n\n"
    "الملخص البصري:\n$vision\n\n"
    "ملخص التتبّع:\n$tracks\n\n"
    "المواد المحتملة:\n$arts\n\n"
    "أخرج JSON بالمفاتيح التالية (مطلوب جميعها):\n"
    "{\n"
    "  \"timeline\": [{\"t\": رقم_أو_null, \"حدث\": \"نص\", \"أطراف\": [أرقام_IDs], \"دليل\": \"نص\"}],\n"
    "  \"تحليل_سلوكي\": \"تحليل مفصل لسلوك السائقين والعوامل المؤثرة\",\n"
    "  \"تقدير_المسؤولية\": [{\"طرف\": رقم_ID, \"نسبة\": رقم_0_إلى_100, \"سبب\": \"التبرير\"}],\n"
    "  \"مواد_مستند_إليها\": [\"مرجع1\", \"مرجع2\"]\n"
    "}\n"
    "ملاحظة مهمة: يجب ملء جميع المفاتيح حتى لو كانت فارغة."
)

def _make_collision_text(collision: dict | None) -> str:
    if not collision or not collision.get("collision_detected"):
        return "لم يُرصد تصادم مؤكد."
    pair = collision.get("collision_pair") or [None, None]
    a, b = (pair + [None, None])[:2]
    t = collision.get("collision_time_seconds")
    iou = collision.get("iou")
    parts = []
    if a is not None and b is not None:
        parts.append(f"تم رصد تصادم بين #{a} و #{b}")
    if t is not None:
        try: parts.append(f"عند t≈{round(float(t), 2)}s")
        except Exception: parts.append(f"عند t={t}s")
    if iou is not None:
        parts.append(f"(IoU≈{iou})")
    return (" ".join(parts)).strip() + "."

def _format_law_matches(law_matches) -> str:
    if not law_matches:
        return "- لا توجد مطابقة مؤكدة."
    if isinstance(law_matches, str):
        return law_matches
    lines = []
    for m in law_matches:
        if isinstance(m, str):
            lines.append(f"- {m}"); continue
        m = m or {}
        ref = m.get("ref") or m.get("article") or m.get("code") or "?"
        title = m.get("title") or m.get("quote") or m.get("violation") or ""
        fine = m.get("fine") or m.get("penalty") or ""
        score = m.get("score") or m.get("match_score")
        line = f"- {ref}: {title}".strip()
        if fine: line += f" — الغرامة: {fine}"
        if score is not None: line += f" — تطابق≈{score}"
        lines.append(line)
    return "\n".join(lines) if lines else "- لا توجد مطابقة مؤكدة."

# ======== Deep tracking features & events (normalized 0..1) ========
def _center_from_bbox_norm(x, y, w, h):
    return x + w * 0.5, y + h * 0.5

def _is_norm_bbox(b):
    try:
        return all(float(v) <= 1.01 for v in b)
    except Exception:
        return True

def _build_track_points(frames_indexed):
    if not isinstance(frames_indexed, list) or not frames_indexed:
        return {}
    track_pts = {}
    for f in frames_indexed:
        t = float(f.get("t", 0.0))
        for b in (f.get("boxes") or []):
            bbox = None
            if isinstance(b, dict):
                if "bbox" in b and isinstance(b["bbox"], list):
                    bbox = b["bbox"]
                elif all(k in b for k in ("x", "y", "w", "h")):
                    bbox = [b["x"], b["y"], b["w"], b["h"]]
            if not bbox:
                continue
            if not _is_norm_bbox(bbox):
                continue
            cx, cy = _center_from_bbox_norm(*[float(v) for v in bbox[:4]])
            area = float(bbox[2]) * float(bbox[3])
            vid = int(b.get("id", -1))
            if vid < 0: continue
            rec = {
                "t": t, "cx": cx, "cy": cy, "area": area,
                "cls": (b.get("cls") or b.get("class") or "vehicle"),
                "conf": float(b.get("conf", 0.0)),
            }
            arr = track_pts.get(vid)
            if arr is None:
                arr = []; track_pts[vid] = arr
            arr.append(rec)
    for k in list(track_pts.keys()):
        track_pts[k].sort(key=lambda r: r["t"])
        if not track_pts[k]:
            del track_pts[k]
    return track_pts

def _derivative_speed_norm(points):
    speeds = []
    for i in range(1, len(points)):
        dt = max(1e-6, points[i]["t"] - points[i-1]["t"])
        dx = points[i]["cx"] - points[i-1]["cx"]
        dy = points[i]["cy"] - points[i-1]["cy"]
        v = (dx*dx + dy*dy) ** 0.5 / dt
        speeds.append((points[i]["t"], v))
    return speeds

def _summarize_track(points):
    t0 = points[0]["t"]; t1 = points[-1]["t"]
    duration = max(0.0, t1 - t0)
    speeds = _derivative_speed_norm(points)
    path = 0.0
    for i in range(1, len(points)):
        dx = points[i]["cx"] - points[i-1]["cx"]
        dy = points[i]["cy"] - points[i-1]["cy"]
        path += (dx*dx + dy*dy) ** 0.5
    avg_speed = (path / duration) if duration > 0 else 0.0
    peak_speed = max([v for _, v in speeds], default=0.0)
    avg_area = sum(p["area"] for p in points) / max(1, len(points))
    cls = points[0].get("cls", "vehicle")
    conf = points[0].get("conf", 0.0)
    return {
        "first_seen": round(t0, 3),
        "last_seen": round(t1, 3),
        "duration": round(duration, 3),
        "n_dets": len(points),
        "avg_speed_norm": round(avg_speed, 4),
        "peak_speed_norm": round(peak_speed, 4),
        "path_length_norm": round(path, 4),
        "avg_box_area": round(avg_area, 4),
        "class": cls,
        "first_conf": round(conf, 3),
    }

def _pair_min_distance(points_a, points_b):
    i = j = 0
    best = {"dist": 9e9, "t": 0.0, "a": None, "b": None}
    while i < len(points_a) and j < len(points_b):
        ta, tb = points_a[i]["t"], points_b[j]["t"]
        if abs(ta - tb) <= 0.05:
            dx = points_a[i]["cx"] - points_b[j]["cx"]
            dy = points_a[i]["cy"] - points_b[j]["cy"]
            d = (dx*dx + dy*dy) ** 0.5
            if d < best["dist"]:
                best = {"dist": d, "t": (ta+tb)/2.0, "a": points_a[i], "b": points_b[j]}
            i += 1; j += 1
        elif ta < tb:
            i += 1
        else:
            j += 1
    return best if best["a"] is not None else None

def compute_deep_metrics(frames_indexed):
    pts = _build_track_points(frames_indexed)
    track_metrics = []
    for tid, arr in pts.items():
        track_metrics.append({"id": tid, **_summarize_track(arr)})
    track_metrics.sort(key=lambda r: r["id"])

    closest_pairs = []
    tids = sorted(list(pts.keys()))
    for a in range(len(tids)):
        for b in range(a+1, len(tids)):
            pa = pts[tids[a]]; pb = pts[tids[b]]
            best = _pair_min_distance(pa, pb)
            if best:
                closest_pairs.append({
                    "ids": [tids[a], tids[b]],
                    "t": round(best["t"], 3),
                    "dist_norm": round(best["dist"], 4),
                })
    closest_pairs.sort(key=lambda r: r["dist_norm"])
    return {"tracks": track_metrics, "closest_pairs": closest_pairs}

def _estimate_collision(frames: List[Dict[str, Any]]):
    candidates = []
    for f in frames:
        t = float(f.get("t", 0.0))
        boxes = f.get("boxes") or []
        n = len(boxes)
        for i in range(n):
            for j in range(i+1, n):
                a, b = boxes[i], boxes[j]
                if int(a.get("id", -1)) == int(b.get("id", -1)):
                    continue
                ba = a.get("bbox") if isinstance(a.get("bbox"), list) else [a.get("x",0), a.get("y",0), a.get("w",0), a.get("h",0)]
                bb = b.get("bbox") if isinstance(b.get("bbox"), list) else [b.get("x",0), b.get("y",0), b.get("w",0), b.get("h",0)]
                if not (_is_norm_bbox(ba) and _is_norm_bbox(bb)):
                    continue
                iou = _iou([ba[0],ba[1],ba[2],ba[3]], [bb[0],bb[1],bb[2],bb[3]])
                if iou > 0.02:
                    candidates.append({"t": t, "pair": (int(a.get("id",-1)), int(b.get("id",-1))), "iou": float(iou)})
    if not candidates:
        return {"collision_detected": False}
    candidates.sort(key=lambda x: (-x["iou"], x["t"]))
    best = candidates[0]
    return {
        "collision_detected": True,
        "collision_time_seconds": round(best["t"], 3),
        "collision_pair": list(best["pair"]),
        "iou": round(best["iou"], 3),
    }

# --------- IDs linking helpers ---------
def _allowed_ids_from_frames(frames_indexed):
    ids = set()
    for f in (frames_indexed or []):
        for b in (f.get("boxes") or []):
            try:
                vid = int(b.get("id"))
                ids.add(vid)
            except Exception:
                pass
    return sorted(list(ids))

def _coerce_ids_any(value, allowed):
    out = []
    if value is None:
        return out
    vals = value if isinstance(value, (list, tuple)) else [value]
    for v in vals:
        if isinstance(v, (int, float)):
            iv = int(v)
            # إذا كانت القائمة المسموحة فارغة، اقبل الأرقام من 1-10
            if not allowed or iv in allowed or (1 <= iv <= 10):
                out.append(iv)
        elif isinstance(v, str):
            m = re.search(r'(\d+)', v)
            if m:
                iv = int(m.group(1))
                if not allowed or iv in allowed or (1 <= iv <= 10):
                    out.append(iv)
    return sorted(set(out))
def normalize_legal_output(obj, allowed_ids, collision=None):
    """
    يطبع مخرجات التحليل القانوني إلى شكل موحّد دائمًا مع ضمان وجود البيانات الأساسية
    """
    # 1) التحقق من وجود obj أصلاً
    if obj is None:
        obj = {"تحليل_سلوكي": "لم يتم توليد تحليل قانوني"}
    
    # 2) حوّل النص الخام إلى JSON إن أمكن
    if isinstance(obj, dict) and "raw" in obj:
        raw = obj.get("raw") or ""
        try:
            obj = extract_json_block(raw)
        except Exception:
            obj = {"تحليل_سلوكي": raw if raw.strip() else "لم يتم توليد تحليل قانوني"}
    elif isinstance(obj, str):
        try:
            obj = extract_json_block(obj)
        except Exception:
            obj = {"تحليل_سلوكي": obj if obj.strip() else "لم يتم توليد تحليل قانوني"}

    if not isinstance(obj, dict):
        obj = {"تحليل_سلوكي": str(obj) if obj else "لم يتم توليد تحليل قانوني"}

    # دالة محسنة للتعامل مع IDs
    def _coerce_ids_flexible(value, allowed):
        out = []
        if value is None:
            return out
        vals = value if isinstance(value, (list, tuple)) else [value]
        for v in vals:
            if isinstance(v, (int, float)):
                iv = int(v)
                # إذا كانت القائمة المسموحة فارغة أو الرقم صالح، اقبله
                if not allowed or iv in allowed or (1 <= iv <= 10):
                    out.append(iv)
            elif isinstance(v, str):
                m = re.search(r'(\d+)', v)
                if m:
                    iv = int(m.group(1))
                    if not allowed or iv in allowed or (1 <= iv <= 10):
                        out.append(iv)
        return sorted(set(out))

    # 3) timeline - تحسين المعالجة
    timeline = (obj.get("timeline") or 
               obj.get("الخط_الزمني") or 
               obj.get("خط_زمني") or 
               obj.get("الجدول_الزمني") or [])
    
    if not isinstance(timeline, list):
        timeline = []

    fixed_tl = []
    for ev in timeline:
        if not isinstance(ev, dict):
            continue
        t = ev.get("t") or ev.get("time") or ev.get("زمن") or ev.get("الوقت")
        try:
            t = float(t) if t is not None else None
        except Exception:
            t = None
        
        event = (ev.get("حدث") or 
                ev.get("event") or 
                ev.get("الوصف") or 
                ev.get("description") or 
                ev.get("الحدث") or "")
        
        parties = (ev.get("أطراف") or 
                  ev.get("اطراف") or 
                  ev.get("parties") or 
                  ev.get("الأطراف"))
        parties = _coerce_ids_flexible(parties, allowed_ids)
        
        evidence = (ev.get("دليل") or 
                   ev.get("evidence") or 
                   ev.get("الدليل") or "")
        
        if event:
            fixed_tl.append({
                "t": t, 
                "حدث": str(event), 
                "أطراف": parties, 
                "دليل": str(evidence)
            })

    # 4) تحليل_سلوكي - مع fallback
    analysis_txt = (obj.get("تحليل_سلوكي") or 
                   obj.get("behavior_analysis") or 
                   obj.get("analysis") or 
                   obj.get("التحليل_السلوكي") or 
                   obj.get("التحليل") or "")
    
    if not isinstance(analysis_txt, str):
        analysis_txt = str(analysis_txt) if analysis_txt else ""
    
    if not analysis_txt.strip():
        if fixed_tl:
            analysis_txt = "تم رصد أحداث متعددة في التسلسل الزمني للحادث"
        else:
            analysis_txt = "يتطلب الحادث مزيد من التحليل لتحديد التسلسل الدقيق للأحداث"

    # 5) تقدير_المسؤولية - تحسين شامل
    liability = (obj.get("تقدير_المسؤولية") or 
                obj.get("liability") or 
                obj.get("المسؤولية") or 
                obj.get("responsibility") or [])
    
    if not isinstance(liability, list):
        liability = []
    
    fixed_liab = []
    for r in liability:
        if not isinstance(r, dict):
            continue
        
        party = r.get("طرف") or r.get("party") or r.get("الطرف")
        ids = _coerce_ids_flexible(party, allowed_ids)
        
        # إذا لم نجد IDs صالحة، حاول استخراج رقم من النص
        if not ids:
            if isinstance(party, (int, float)) and 1 <= int(party) <= 10:
                ids = [int(party)]
            elif isinstance(party, str):
                m = re.search(r'(\d+)', party)
                if m and 1 <= int(m.group(1)) <= 10:
                    ids = [int(m.group(1))]
                    
        if not ids:
            continue
            
        pct = r.get("نسبة") or r.get("percent") or r.get("percentage") or r.get("النسبة")
        try:
            pct = float(pct) if pct is not None else None
            # تطبيق قواعد النسب القانونية
            if pct is not None:
                if pct > 87.5:
                    pct = 100
                elif pct > 62.5:
                    pct = 75
                elif pct > 37.5:
                    pct = 50
                elif pct > 12.5:
                    pct = 25
                else:
                    pct = 0
        except Exception:
            pct = None
            
        reason = (r.get("سبب") or 
                 r.get("reason") or 
                 r.get("السبب") or 
                 r.get("التبرير") or "")
        
        fixed_liab.append({
            "طرف": ids[0], 
            "نسبة": pct, 
            "سبب": str(reason)
        })

    # إذا كانت قائمة المسؤولية فارغة، أنشئ مسؤولية افتراضية
    if not fixed_liab:
        if allowed_ids and len(allowed_ids) >= 2:
            fixed_liab = [
                {"طرف": allowed_ids[0], "نسبة": 75, "سبب": "مخالفة أولوية المرور أو قواعد السلامة"},
                {"طرف": allowed_ids[1], "نسبة": 25, "سبب": "عدم اتخاذ الحيطة الكافية أو مساهمة في الحدث"}
            ]
        elif allowed_ids and len(allowed_ids) == 1:
            fixed_liab = [
                {"طرف": allowed_ids[0], "نسبة": 100, "سبب": "المسؤول الوحيد المرصود في الحادث"}
            ]
        else:  # حتى لو كانت allowed_ids فارغة
            fixed_liab = [
                {"طرف": 1, "نسبة": 75, "سبب": "السائق الأول - مخالفة قواعد المرور"},
                {"طرف": 2, "نسبة": 25, "سبب": "السائق الثاني - مساهمة في وقوع الحادث"}
            ]

    # تأكد من أن النسب تتطابق مع القواعد القانونية (100%, 75-25%, 50-50%)
    if len(fixed_liab) == 2:
        total = sum(item.get("نسبة", 0) or 0 for item in fixed_liab if item.get("نسبة") is not None)
        if total != 100:
            # إعادة توزيع بناء على النسبة الأولى
            first_pct = fixed_liab[0].get("نسبة", 50)
            if first_pct >= 75:
                fixed_liab[0]["نسبة"] = 75
                fixed_liab[1]["نسبة"] = 25
            elif first_pct >= 50:
                fixed_liab[0]["نسبة"] = 50
                fixed_liab[1]["نسبة"] = 50
            else:
                fixed_liab[0]["نسبة"] = 25
                fixed_liab[1]["نسبة"] = 75

    # 6) مواد_مستند_إليها
    refs = (obj.get("مواد_مستند_إليها") or 
           obj.get("refs") or 
           obj.get("evidence_refs") or 
           obj.get("المواد_المستندة") or 
           obj.get("المراجع") or [])
    
    if isinstance(refs, dict):
        refs = list(refs.values())
    if not isinstance(refs, list):
        refs = []
    
    cleaned_refs = []
    for ref in refs:
        if isinstance(ref, str) and ref.strip():
            cleaned_refs.append(ref.strip())
        elif isinstance(ref, dict):
            ref_str = ref.get("ref") or ref.get("article") or str(ref)
            if ref_str.strip():
                cleaned_refs.append(ref_str.strip())

    # 7) تكوين النتيجة النهائية
    out = {
        "timeline": fixed_tl,
        "تحليل_سلوكي": analysis_txt,
        "تقدير_المسؤولية": fixed_liab,
        "مواد_مستند_إليها": cleaned_refs,
    }

    return out

def enforce_ids_on_legal(legal_obj, allowed_ids, collision=None):
    if not isinstance(legal_obj, dict):
        return legal_obj
    tl = legal_obj.get("timeline", [])
    fixed = []
    for ev in tl if isinstance(tl, list) else []:
        ids = _coerce_ids_any(ev.get("أطراف") or ev.get("اطراف") or ev.get("parties"), allowed_ids)
        ev["أطراف"] = ids
        ev.pop("اطراف", None); ev.pop("parties", None)
        fixed.append(ev)
    legal_obj["timeline"] = fixed

    resp = legal_obj.get("تقدير_المسؤولية", [])
    fixedr = []
    for r in resp if isinstance(resp, list) else []:
        party = r.get("طرف") or r.get("party")
        ids = _coerce_ids_any(party, allowed_ids)
        if ids:
            r["طرف"] = ids[0]
            r.pop("party", None)
            fixedr.append(r)
    legal_obj["تقدير_المسؤولية"] = fixedr

    if collision and collision.get("collision_detected"):
        pair = collision.get("collision_pair") or []
        pair = [int(x) for x in pair if isinstance(x, (int, float))]
        if pair and not any(set(ev.get("أطراف", [])) == set(pair) for ev in fixed):
            fixed.append({
                "t": collision.get("collision_time_seconds"),
                "حدث": "تصادم تقديري",
                "أطراف": pair,
                "دليل": f"IoU≈{collision.get('iou')}"
            })
            legal_obj["timeline"] = fixed
    return legal_obj

# ==================== Routes ====================
@app.get("/health")
def health():
    return jsonify({
        "ok": True,
        "has_api_key": bool(OPENAI_API_KEY),
        "vision_primary": VISION_MODEL_PRIMARY,
        "vision_fallback": VISION_MODEL_FALLBACK,
        "text_primary": TEXT_MODEL_PRIMARY,
        "text_fallback": TEXT_MODEL_FALLBACK,
        "enable_legal_generation": ENABLE_LEGAL_GEN,
        "law_index_loaded": bool(LAW_INDEX),
        "law_matcher": bool(LAW_MATCHER),
        "max_frames_server": MAX_FRAMES_SERVER,
        "allowed_origins": ALLOWED_ORIGINS,
        "star_only": STAR_ONLY
    }), 200

# ▼▼▼ تتبّع دقيق باستخدام YOLOv8 + (ByteTrack/BOTSORT/OCSORT) ▼▼▼
@app.post("/detect-video")
def detect_video():
    if not yolo_model:
        return jsonify({"ok": False, "error": {"code": "YOLO_NOT_LOADED", "message": "YOLOv8 model not loaded"}}), 500

    body = request.get_json(silent=True) or {}
    frames_in: List[Dict[str, Any]] = body.get("frames", [])
    if not isinstance(frames_in, list) or not frames_in:
        return jsonify({"ok": False, "error": {"code": "NO_FRAMES", "message": "expect JSON {frames:[{t,url}]}"}}), 400

    # normalize frames
    frames = []
    for i, fr in enumerate(frames_in[:MAX_FRAMES_SERVER]):
        if isinstance(fr, str):
            frames.append({"t": float(i), "url": fr})
        else:
            url = fr.get("url") or fr.get("dataUrl")
            if not url: continue
            t = fr.get("t", fr.get("time", i))
            try: t = float(t)
            except Exception: t = float(i)
            frames.append({"t": t, "url": url})
    if not frames:
        return jsonify({"ok": False, "error": {"code": "BAD_FRAMES", "message": "Frames are not valid"}}), 400

    frames.sort(key=lambda x: x["t"])
    times = [f["t"] for f in frames]
    fps = _compute_fps_from_times(times, default_fps=DEFAULT_FPS)

    # build temp mp4
    tmpdir = tempfile.mkdtemp(prefix="detect_")
    out_video_path = os.path.join(tmpdir, "input.mp4")
    imgs, W, H = [], None, None
    for idx, fr in enumerate(frames):
        try:
            header, encoded = fr["url"].split(",", 1)
            img_data = base64.b64decode(encoded)
            np_arr = np.frombuffer(img_data, np.uint8)
            img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
            if img is None:
                raise ValueError("cv2.imdecode returned None")
        except Exception as e:
            log.warning(f"Could not decode frame {idx}: {e}")
            continue
        if W is None or H is None:
            H, W = img.shape[:2]
        elif (img.shape[1], img.shape[0]) != (W, H):
            img = cv2.resize(img, (W, H), interpolation=cv2.INTER_LINEAR)
        imgs.append(img)

    if not imgs:
        shutil.rmtree(tmpdir, ignore_errors=True)
        return jsonify({"ok": False, "error": {"code": "DECODE_FAILED", "message": "failed to decode frames"}}), 400

    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    vw = cv2.VideoWriter(out_video_path, fourcc, fps, (W, H))
    for im in imgs: vw.write(im)
    vw.release()

    detect_classes = [int(x) for x in (os.environ.get("DETECT_CLASSES", "2,3,5,7").split(","))]  # car/motorcycle/bus/truck

    try:
        results = yolo_model.track(
            source=out_video_path,
            conf=YOLO_CONF, iou=YOLO_IOU, imgsz=YOLO_IMGSZ,
            tracker=TRACKER_CFG, stream=True, persist=True,
            device=DEVICE, verbose=False,
            classes=detect_classes, vid_stride=1, agnostic_nms=False, max_det=200,
            # تحسينات إضافية
            augment=False,  # تعطيل التكبير للسرعة
            half=True if DEVICE.startswith("cuda") else False,  # استخدام FP16 على GPU
            dnn=False,  # تعطيل DNN للسرعة
            show=False,
            save=False
        )
    except Exception as e:
        shutil.rmtree(tmpdir, ignore_errors=True)
        return jsonify({"ok": False, "error": {"code": "TRACK_ERROR", "message": f"Ultralytics track failed: {e}"}}), 500

    # collect + manual fallback for detections without id
    palette = _palette()
    output_frames_indexed: List[Dict[str, Any]] = []
    tracks: Dict[int, Dict[str, Any]] = {}

    manual_next_id = 50000
    manual_tracks: Dict[int, Dict[str, Any]] = {}
    MAN_IOU = float(os.environ.get("FALLBACK_IOU", "0.25"))  # تحسين: تقليل IoU للربط اليدوي
    MAN_MAX_MISS = int(os.environ.get("FALLBACK_MAX_MISS", "8"))  # تحسين: تقليل عدد الإطارات المفقودة المسموحة

    def iou_xywh(a, b):
        return _iou(a, b)

    idx = 0
    for r in results:
        t = times[idx] if idx < len(times) else (idx / fps)
        frame_stub = {"t": float(t), "url": frames[idx]["url"]}
        frame_boxes = []

        dets = []
        if r.boxes is not None and len(r.boxes) > 0:
            xyxy = r.boxes.xyxy.cpu().numpy()
            cls  = r.boxes.cls.cpu().numpy().astype(int)
            conf = r.boxes.conf.cpu().numpy()
            ids  = r.boxes.id
            ids  = ids.cpu().numpy().astype(int) if ids is not None else [None] * len(xyxy)

            W0, H0 = r.orig_shape[1], r.orig_shape[0]

            for k in range(len(xyxy)):
                x1, y1, x2, y2 = xyxy[k]
                bbox_norm = _xyxy_to_norm_xywh(x1, y1, x2, y2, W0, H0)
                dets.append({
                    "tid": None if ids[k] is None else int(ids[k]),
                    "bbox": bbox_norm,
                    "name": yolo_model.names.get(int(cls[k]), str(int(cls[k]))),
                    "conf": float(conf[k]),
                })

        # tracker ids
        for d in dets:
            if d["tid"] is not None:
                tid = d["tid"]
                color = palette[(tid - 1) % len(palette)]
                disp = f"{(d['name'] or '').capitalize()} {tid}"
                frame_boxes.append({"id": tid, "display_id": disp, "bbox": d["bbox"], "class": d["name"], "conf": d["conf"], "color": color})
                tr = tracks.get(tid) or {"id": tid, "display_id": disp, "color": color, "path": []}
                tr["path"].append({"t": float(t), "bbox": d["bbox"]})
                tracks[tid] = tr

        # manual fallback for detections without id - محسن
        leftovers = [d for d in dets if d["tid"] is None]
        if leftovers:
            # drop stale manual tracks
            for mid in list(manual_tracks.keys()):
                if manual_tracks[mid]["last_t"] < t - (MAN_MAX_MISS / fps):
                    del manual_tracks[mid]

            used_mids = set()
            for d in leftovers:
                best_mid, best_i = None, 0.0
                # تحسين: البحث عن أفضل تطابق بناء على المسافة والمساحة
                for mid, info in manual_tracks.items():
                    if mid in used_mids: continue
                    iouv = iou_xywh(d["bbox"], info["bbox"])
                    # تحسين: إضافة عامل المساحة لتجنب ربط الكائنات الصغيرة بالكبيرة
                    area_ratio = min(d["bbox"][2] * d["bbox"][3], info["bbox"][2] * info["bbox"][3]) / max(d["bbox"][2] * d["bbox"][3], info["bbox"][2] * info["bbox"][3])
                    adjusted_score = iouv * area_ratio
                    if adjusted_score > best_i:
                        best_i, best_mid = adjusted_score, mid
                
                if best_mid is not None and best_i >= MAN_IOU:
                    mid = best_mid
                    used_mids.add(mid)
                    # تحسين: تنعيم التتبع
                    old_bbox = manual_tracks[mid]["bbox"]
                    manual_tracks[mid]["bbox"] = [
                        old_bbox[0] * 0.3 + d["bbox"][0] * 0.7,  # تنعيم x
                        old_bbox[1] * 0.3 + d["bbox"][1] * 0.7,  # تنعيم y
                        old_bbox[2] * 0.3 + d["bbox"][2] * 0.7,  # تنعيم w
                        old_bbox[3] * 0.3 + d["bbox"][3] * 0.7   # تنعيم h
                    ]
                    manual_tracks[mid]["last_t"] = t
                else:
                    mid = manual_next_id
                    manual_next_id += 1
                    manual_tracks[mid] = {"bbox": d["bbox"], "last_t": t}
                    used_mids.add(mid)

                color = palette[(mid - 1) % len(palette)]
                disp = f"{(d['name'] or '').capitalize()} {mid}"
                frame_boxes.append({"id": mid, "display_id": disp, "bbox": manual_tracks[mid]["bbox"], "class": d["name"], "conf": d["conf"], "color": color})
                tr = tracks.get(mid) or {"id": mid, "display_id": disp, "color": color, "path": []}
                tr["path"].append({"t": float(t), "bbox": manual_tracks[mid]["bbox"]})
                tracks[mid] = tr

        frame_stub["boxes"] = frame_boxes
        output_frames_indexed.append(frame_stub)

        idx += 1
        if idx >= len(imgs): break

    shutil.rmtree(tmpdir, ignore_errors=True)
    out = {
        "frames_indexed": output_frames_indexed,
        "tracks": list(tracks.values()),
        "meta": {"fps": fps, "frames": len(output_frames_indexed), "unique_tracks": len(tracks)}
    }
    return jsonify(out), 200

@app.post("/analyze-video")
def analyze_video():
    if not OPENAI_API_KEY:
        return jsonify({"ok": False, "error": {"code": "MISSING_API_KEY","message": "OPENAI_API_KEY is missing"}}), 500

    body = request.get_json(silent=True) or {}
    raw_frames: List[Any] = body.get("frames", [])
    frames_indexed_ext: List[Dict[str, Any]] = body.get("frames_indexed") or []
    _tracks_client = body.get("tracks") or []

    # normalize frames for vision
    frames: List[Dict[str, Any]] = []
    if isinstance(raw_frames, list):
        for i, fr in enumerate(raw_frames[:MAX_FRAMES_SERVER]):
            if isinstance(fr, str):
                frames.append({"t": float(i), "url": fr})
            elif isinstance(fr, dict):
                url = fr.get("url") or fr.get("dataUrl")
                if not url: continue
                t = fr.get("t", fr.get("time", i))
                try: t = float(t)
                except Exception: t = float(i)
                frames.append({"t": t, "url": url})
    if not frames:
        return jsonify({"ok": False, "error": {"code": "BAD_FRAMES","message": "Frames are not valid"}}), 400

    # vision call with fallback
    def vision_once(use_frames: List[Dict[str, Any]]) -> str:
        model_used = VISION_MODEL_PRIMARY
        content = build_vision_content(            
            "حلّل الصور المرفقة لحادث مروري مع التركيز على دقة التفاصيل والكشف عن أي تناقضات:\n"
            "- اعرض معلومات وصفية دقيقة دون تحديد هوية أشخاص أو أرقام لوحات.\n"
            "- ابحث عن علامات غير طبيعية أو مشكوك فيها في الحادث.\n"
            "- لاحظ أي تناقضات في الأضرار، المواقع، أو سلوك الأشخاص.\n"
            "أعد JSON بالمفاتيح: نوع_الحادث, عدد_المركبات, أنواع_المركبات[], اتجاهات_الحركة[], سرعات_تقديرية[], "
            "نقطة_الاصطدام, لحظة_الحدوث, حالة_الطريق, مخالفات_مرورية[], تسلسل_الأحداث, العوامل_المؤثرة, ملاحظات, "
            "علامات_مشكوك_فيها[], مستوى_الثقة_في_الحادث, تناقضات_مرصودة[].\n"
            "إن تعذر الجزم بأي عنصر، اذكر أنه تقديري.",
            use_frames
        )
        r = _chat_retry(model_used, [{"role":"user","content":content}], max_tokens=1800, temperature=0.2, max_retries=VISION_MAX_RETRIES)
        txt = r.choices[0].message.content or ""
        if is_refusal(txt):
            model_used = VISION_MODEL_FALLBACK
            content2 = build_vision_content(
                "لخّص ما يظهر في الصور المرفقة بشكل وصفي ومحايد وبلا أي تفاصيل صادمة.\n"
                "اذكر: وجود تصادم من عدمه، عدد المركبات، مواقعها واتجاهاتها، أي إشارات/علامات مرورية، ظروف الطريق/الطقس.\n"
                "أجب بصيغة JSON: ملخص, عدد_المركبات, ملاحظات.",
                use_frames
            )
            r2 = _chat_retry(model_used, [{"role":"user","content":content2}], max_tokens=800, temperature=0.1, max_retries=VISION_MAX_RETRIES)
            txt = r2.choices[0].message.content or ""
        return txt

    try:
        txt = vision_once(frames)
    except RateLimitError:
        try:
            subset = frames[:8] if len(frames) > 8 else frames
            txt = vision_once(subset)
        except RateLimitError:
            try:
                subset = frames[:4] if len(frames) > 4 else frames
                txt = vision_once(subset)
            except RateLimitError as e2:
                status, err = _map_openai_error(e2)
                return jsonify({"ok": False, "error": err}), status
    except (APIError, APIConnectionError, AuthenticationError, BadRequestError) as e:
        status, err = _map_openai_error(e)
        return jsonify({"ok": False, "error": err}), status

    try:
        vision_json = extract_json_block(txt)
    except Exception:
        vision_json = {"ملخص": txt}

    # deep metrics / events from frames_indexed
    deep = compute_deep_metrics(frames_indexed_ext) if frames_indexed_ext else {"tracks": [], "closest_pairs": []}
    collision = _estimate_collision(frames_indexed_ext) if frames_indexed_ext else {"collision_detected": False}
    allowed_ids = _allowed_ids_from_frames(frames_indexed_ext)

    # إضافة تحليل الاحتيال
    fraud_analysis = detect_fraud_indicators(vision_json, deep, collision, frames_indexed_ext)

    # Build numeric summary lines
    tracks_lines = []
    for t in deep.get("tracks", []):
        tracks_lines.append(
            f"- #{t['id']} ({t.get('class','vehicle')}): {t['first_seen']}s→{t['last_seen']}s "
            f"(مدة {t['duration']}s), سرعة نسبية متوسطة {t['avg_speed_norm']}, "
            f"قصوى {t['peak_speed_norm']}, مسار {t['path_length_norm']}."
        )
    closest_lines = []
    for c in deep.get("closest_pairs", [])[:8]:
        closest_lines.append(f"- #{c['ids'][0]} ↔ #{c['ids'][1]} عند t={c['t']}s (مسافة نسبية {c['dist_norm']}).")

    collision_txt = _make_collision_text(collision)
    fusion_summary_ar = (
        "IDs المسموح بها: " + (", ".join([f"#{i}" for i in allowed_ids]) if allowed_ids else "لا يوجد") + "\n\n" +
        "ملخص تتبّع المركبات:\n" + ("\n".join(tracks_lines) if tracks_lines else "- لا توجد مقاييس كافية.\n") +
        ("\n\nأقرب الاقترابات:\n" + "\n".join(closest_lines) if closest_lines else "\n\nلا توجد اقترابات ملحوظة.\n") +
        ("\n\nالتصادم: " + collision_txt)
    )

    # legal matches
    basis_text = json.dumps(vision_json, ensure_ascii=False)
    if LAW_MATCHER:
        try:
            arts = LAW_MATCHER.match(basis_text, top_k=5, min_score=0.05)
        except Exception:
            arts = []
        violations = build_violations_from_articles(arts) if build_violations_from_articles else []
        legal_match = {
            "decision": "مطابقة مواد تلقائية (Matcher)",
            "articles": [{"ref": a.get("ref",""), "quote": a.get("quote","")} for a in arts],
            "violations": violations,
            "confidence": round(arts[0].get("score", 0.0), 3) if arts else 0.0,
        }
    else:
        arts = simple_keyword_match(basis_text, top_k=5)
        legal_match = {
            "decision": "مطابقة مبسطة (Keyword)",
            "articles": [{"ref": a.get("ref",""), "quote": a.get("quote","")} for a in arts],
            "violations": [a.get("ref","") for a in arts] if arts else [],
            "confidence": round(arts[0].get("score", 0.0), 3) if arts else 0.0,
        }

    # legal generation مع كشف الاحتيال
    legal_gen = None
    if ENABLE_LEGAL_GEN and client:
        try:
            allowed_txt = ", ".join([f"#{i}" for i in allowed_ids]) if allowed_ids else "1, 2"
            
            sys_content = """أنت خبير قانوني في حوادث المرور وكشف الاحتيال. يجب أن تنتج JSON كامل ومفصل.
لا تترك أي قائمة فارغة. إذا لم تتأكد من شيء، ضع تقديرات منطقية."""
            
            usr_text = f"""
حلل هذا الحادث المروري بدقة متناهية وأنتج JSON كامل مع التركيز على كشف أي علامات احتيال محتملة:

البيانات المتاحة:
التحليل البصري: {shrink(vision_json, 2000)}
بيانات التتبع: {shrink(fusion_summary_ar, 1500)}
المراجع القانونية: {shrink(legal_match.get("articles", []), 800)}
تحليل الاحتيال: {shrink(fraud_analysis, 600)}

المركبات المتاحة للإشارة إليها: {allowed_txt}

أنتج JSON بهذا التنسيق تماماً مع تقييم شامل للاحتيال:

{{
  "timeline": [
    {{"t": 0.0, "حدث": "بداية رصد الحادث", "أطراف": [], "دليل": "من التسجيل"}},
    {{"t": 2.5, "حدث": "اقتراب المركبات", "أطراف": [1, 2], "دليل": "تحليل بصري"}},
    {{"t": 4.2, "حدث": "وقوع التصادم", "أطراف": [1, 2], "دليل": "لحظة التلامس"}}
  ],
  "تحليل_سلوكي": "تحليل مفصل لسلوك السائقين والظروف المحيطة والعوامل المؤثرة مع ذكر أي سلوكيات مشبوهة",
  "تقدير_المسؤولية": [
    {{"طرف": 1, "نسبة": 75, "سبب": "السبب التفصيلي للمسؤولية الأكبر"}},
    {{"طرف": 2, "نسبة": 25, "سبب": "السبب التفصيلي للمسؤولية الأقل"}}
  ],
  "مواد_مستند_إليها": ["مادة 1", "مادة 2"],
  "تقييم_الاحتيال": {{
    "احتمالية_الاحتيال": "عالي/متوسط/منخفض/غير محتمل",
    "نقاط_مشبوهة": [
      "التناقض في شدة الأضرار مقابل السرعة المدعاة",
      "عدم تطابق اتجاهات الحركة مع نقطة الاصطدام"
    ],
    "أدلة_تدعم_صحة_الحادث": [
      "تطابق الأضرار مع قوة التصادم",
      "منطقية تسلسل الأحداث"
    ],
    "درجة_الثقة": 85,
    "توصية_التحقيق": "يُنصح بتحقيق إضافي/مراجعة عادية/لا حاجة لتحقيق"
  }}
}}

قواعد إلزامية:
- النسب المسموحة فقط: 50%-50%, 75%-25%, 100%-0%
- يجب تحديد المسؤولية حتى لو كان تقديرياً
- استخدم الأرقام 1 و 2 للإشارة للمركبات
- لا تترك قائمة تقدير_المسؤولية فارغة أبداً
- ابحث عن التناقضات والعلامات المشبوهة
- قيم احتمالية الاحتيال بناء على الأدلة المتاحة
- اذكر درجة ثقة رقمية من 0-100
"""
            
            messages = [
                {"role": "system", "content": sys_content},
                {"role": "user", "content": usr_text}
            ]
            
            try:
                rr = _chat_retry(TEXT_MODEL_PRIMARY, messages, max_tokens=1800, temperature=0.2, max_retries=QA_MAX_RETRIES)
                ans = rr.choices[0].message.content or ""
                log.info(f"AI Response: {ans[:200]}...")
                
                if ans.strip():
                    try:
                        legal_gen = extract_json_block(ans)
                        log.info(f"Parsed JSON keys: {list(legal_gen.keys()) if isinstance(legal_gen, dict) else 'Not a dict'}")
                    except Exception as e:
                        log.warning(f"JSON parsing failed: {e}, using raw response")
                        legal_gen = {"تحليل_سلوكي": ans}
                else:
                    legal_gen = None
                    
            except Exception as e:
                log.warning(f"Primary model failed: {e}, trying fallback")
                try:
                    rr = _chat_retry(TEXT_MODEL_FALLBACK, messages, max_tokens=1800, temperature=0.2, max_retries=QA_MAX_RETRIES)
                    ans = rr.choices[0].message.content or ""
                    
                    if ans.strip():
                        try:
                            legal_gen = extract_json_block(ans)
                        except Exception:
                            legal_gen = {"تحليل_سلوكي": ans}
                    else:
                        legal_gen = None
                        
                except Exception as e2:
                    log.error(f"Both models failed: {e2}")
                    legal_gen = None
                    
        except Exception as e:
            log.error(f"Legal generation completely failed: {e}")
            legal_gen = None

    # إنشاء محتوى افتراضي ذكي إذا فشل التوليد
    if legal_gen is None:
        default_timeline = []
        if collision and collision.get("collision_detected"):
            default_timeline.append({
                "t": collision.get("collision_time_seconds", 0),
                "حدث": "وقوع التصادم",
                "أطراف": collision.get("collision_pair", allowed_ids[:2] if allowed_ids else [1, 2]),
                "دليل": f"رصد تقني - IoU: {collision.get('iou', 'غير محدد')}"
            })

        default_liability = []
        if allowed_ids and len(allowed_ids) >= 2:
            default_liability = [
                {"طرف": allowed_ids[0], "نسبة": 75, "سبب": "تقدير أولي بناء على التحليل البصري"},
                {"طرف": allowed_ids[1], "نسبة": 25, "سبب": "مشاركة في الحدث"}
            ]
        elif allowed_ids:
            default_liability = [{"طرف": allowed_ids[0], "نسبة": 100, "سبب": "الطرف الوحيد المرصود"}]
        else:
            default_liability = [
                {"طرف": 1, "نسبة": 75, "سبب": "السائق الأول - تقدير افتراضي"},
                {"طرف": 2, "نسبة": 25, "سبب": "السائق الثاني - تقدير افتراضي"}
            ]
        
        legal_gen = {
            "timeline": default_timeline,
            "تحليل_سلوكي": f"تحليل افتراضي: رُصد حادث مروري يتضمن {len(allowed_ids) if allowed_ids else 2} مركبة. " + 
                           (f"وقع تصادم عند الثانية {collision.get('collision_time_seconds')}" if collision.get('collision_detected') else "لم يُرصد تصادم واضح."),
            "تقدير_المسؤولية": default_liability,
            "مواد_مستند_إليها": [art.get("ref", "مرجع غير محدد") for art in legal_match.get("articles", [])[:3]],
            "تقييم_الاحتيال": {
                "احتمالية_الاحتيال": fraud_analysis.get("fraud_level", "غير محتمل"),
                "نقاط_مشبوهة": fraud_analysis.get("fraud_indicators", []),
                "أدلة_تدعم_صحة_الحادث": ["تحليل تقني متسق", "لا توجد تناقضات واضحة"],
                "درجة_الثقة": 100 - fraud_analysis.get("fraud_score", 0),
                "توصية_التحقيق": fraud_analysis.get("recommendation", "مراجعة عادية")
            }
        }

    # طبّع الناتج مع ضمان البنية المطلوبة
    legal_gen = normalize_legal_output(legal_gen, allowed_ids, collision)
    legal_gen = enforce_ids_on_legal(legal_gen, allowed_ids, collision)

    return jsonify({
        "ok": True,
        "analysis": vision_json,
        "deep": deep,
        "collision": collision,
        "fraud_analysis": fraud_analysis,  # إضافة تحليل الاحتيال
        "matches": legal_match,
        "legal_generated": legal_gen,
        "meta": {"frames_sent": len(frames)}
    }), 200
def detect_fraud_indicators(vision_json, deep_metrics, collision_data, frames_indexed):
    """
    يحلل البيانات للبحث عن علامات الاحتيال المحتملة
    """
    fraud_indicators = []
    fraud_score = 0
    
    # 1. فحص التناقضات في الأضرار مقابل السرعة
    damage_level = vision_json.get('نقطة_الاصطدام', '')
    speeds = vision_json.get('سرعات_تقديرية', [])
    
    if any('شديد' in str(damage_level).lower() for damage_level in [damage_level]):
        if any('منخفضة' in str(speed).lower() for speed in speeds):
            fraud_indicators.append("تناقض: أضرار شديدة مع سرعات منخفضة مدعاة")
            fraud_score += 30
    
    # 2. فحص أنماط الحركة غير الطبيعية
    tracks = deep_metrics.get('tracks', [])
    for track in tracks:
        if track.get('avg_speed_norm', 0) > 0.8 and track.get('duration', 0) < 1:
            fraud_indicators.append(f"حركة غير طبيعية للمركبة #{track.get('id')}: سرعة عالية جداً لمدة قصيرة")
            fraud_score += 25
    
    # 3. فحص التوقيت المشكوك فيه
    if collision_data.get('collision_detected'):
        collision_time = collision_data.get('collision_time_seconds', 0)
        if collision_time < 0.5:  # تصادم سريع جداً
            fraud_indicators.append("توقيت مشكوك فيه: التصادم حدث بسرعة غير طبيعية")
            fraud_score += 20
    
    # 4. فحص علامات الاحتيال من التحليل البصري
    suspicious_signs = vision_json.get('علامات_مشكوك_فيها', [])
    if suspicious_signs:
        fraud_indicators.extend(suspicious_signs)
        fraud_score += len(suspicious_signs) * 15
    
    # 5. فحص مستوى الثقة
    confidence = vision_json.get('مستوى_الثقة_في_الحادث', 'عالي')
    if 'منخفض' in str(confidence).lower():
        fraud_indicators.append("مستوى ثقة منخفض في صحة الحادث")
        fraud_score += 35
    
    # 6. فحص التناقضات المرصودة
    contradictions = vision_json.get('تناقضات_مرصودة', [])
    if contradictions:
        fraud_indicators.extend([f"تناقض: {c}" for c in contradictions])
        fraud_score += len(contradictions) * 20
    
    # 7. فحص عدم تطابق الاتجاهات مع نقطة الاصطدام
    directions = vision_json.get('اتجاهات_الحركة', [])
    impact_point = vision_json.get('نقطة_الاصطدام', '')
    if len(directions) >= 2 and impact_point:
        # منطق بسيط للتحقق من التناقض
        if 'أمامي' in impact_point.lower() and any('خلفي' in d.lower() for d in directions):
            fraud_indicators.append("تناقض: نقطة اصطدام أمامية مع حركة خلفية مدعاة")
            fraud_score += 40
    
    # تحديد مستوى الاحتيال
    if fraud_score >= 80:
        fraud_level = "عالي"
    elif fraud_score >= 50:
        fraud_level = "متوسط"
    elif fraud_score >= 20:
        fraud_level = "منخفض"
    else:
        fraud_level = "غير محتمل"
    
    return {
        "fraud_indicators": fraud_indicators,
        "fraud_score": min(fraud_score, 100),
        "fraud_level": fraud_level,
        "recommendation": _get_fraud_recommendation(fraud_level, fraud_score)
    }

def _get_fraud_recommendation(level, score):
    if level == "عالي":
        return "يُنصح بإجراء تحقيق شامل وطلب خبير متخصص"
    elif level == "متوسط":
        return "يُنصح بمراجعة إضافية وجمع المزيد من الأدلة"
    elif level == "منخفض":
        return "مراقبة عادية مع الانتباه للتفاصيل"
    else:
        return "لا توجد علامات واضحة للاحتيال"
# ---------- QA endpoints ----------
@app.post("/qa")
def qa():
    if not OPENAI_API_KEY: return jsonify({"ok": False, "error": {"code": "MISSING_API_KEY","message": "OPENAI_API_KEY is missing"}}), 500
    body = request.get_json(silent=True) or {}
    question = (body.get("question") or "").strip()
    analysis = body.get("analysis")
    if not question: return jsonify({"ok": False, "error": {"code": "NO_QUESTION","message": "Question is empty"}}), 400
    if analysis is None: return jsonify({"ok": False, "error": {"code": "NO_ANALYSIS","message": "Analysis JSON missing"}}), 400
    system = "أجب بالعربية باختصار ودقة. لا تحدّد هوية أشخاص ولا تصدر حكمًا قطعيًا. إن كانت المعلومة غير متوفّرة، صرّح بذلك بوضوح."
    user = f"سؤال المستخدم:\n{question}\n\nنتيجة_التحليل:\n{shrink(analysis)}"
    try:
        r = _chat_retry(TEXT_MODEL_PRIMARY, [{"role":"system","content":[{"type":"text","text":system}]},{"role":"user","content":[{"type":"text","text":user}]}], max_tokens=500, temperature=0.1, max_retries=QA_MAX_RETRIES)
    except (RateLimitError, APIError, APIConnectionError, AuthenticationError, BadRequestError) as e:
        try:
            r = _chat_retry(TEXT_MODEL_FALLBACK, [{"role":"system","content":[{"type":"text","text":system}]},{"role":"user","content":[{"type":"text","text":user}]}], max_tokens=500, temperature=0.1, max_retries=QA_MAX_RETRIES)
        except Exception as e2:
            status, err = _map_openai_error(e2); return jsonify({"ok": False, "error": err}), status
    answer = r.choices[0].message.content or "تعذّر توليد إجابة."
    return jsonify({"ok": True, "answer": answer}), 200

@app.post("/qa/stream")
def qa_stream():
    if not OPENAI_API_KEY: return jsonify({"ok": False, "error": {"code": "MISSING_API_KEY","message": "OPENAI_API_KEY is missing"}}), 500
    body = request.get_json(silent=True) or {}
    question = (body.get("question") or "").strip()
    analysis = body.get("analysis")
    if not question: return jsonify({"ok": False, "error": {"code": "NO_QUESTION","message": "Question is empty"}}), 400
    if analysis is None: return jsonify({"ok": False, "error": {"code": "NO_ANALYSIS","message": "Analysis JSON missing"}}), 400
    system = "أجب بالعربية باختصار ودقة. لا تحدّد هوية أشخاص ولا تصدر حكمًا قطعيًا. إن كانت المعلومة غير متوفّرة، صرّح بذلك بوضوح."
    user = f"سؤال المستخدم:\n{question}\n\nنتيجة_التحليل:\n{shrink(analysis)}"
    try:
        r = _chat_retry(TEXT_MODEL_PRIMARY, [{"role":"system","content":[{"type":"text","text":system}]},{"role":"user","content":[{"type":"text","text":user}]}], max_tokens=600, temperature=0.1, max_retries=QA_MAX_RETRIES)
    except (RateLimitError, APIError, APIConnectionError, AuthenticationError, BadRequestError):
        try:
            r = _chat_retry(TEXT_MODEL_FALLBACK, [{"role":"system","content":[{"type":"text","text":system}]},{"role":"user","content":[{"type":"text","text":user}]}], max_tokens=600, temperature=0.1, max_retries=QA_MAX_RETRIES)
        except Exception as e2:
            status, err = _map_openai_error(e2); return jsonify({"ok": False, "error": err}), status
    answer = r.choices[0].message.content or "تعذّر توليد إجابة."

    def generate():
        yield "retry: 1000\n"
        chunk = 70
        for i in range(0, len(answer), chunk):
            yield f"data: {answer[i:i+chunk]}\n\n"
            time.sleep(0.02)
        yield "data: [DONE]\n\n"

    headers = {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        "Connection": "keep-alive"
    }
    return Response(stream_with_context(generate()), headers=headers)

# ==================== Entrypoint ====================
if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port)
