# backend/tracking.py
from ultralytics import YOLO
import cv2
import torch
from pathlib import Path

CLASSES = [
    "person","bicycle","car","motorbike","aeroplane","bus","train","truck","boat","traffic light",
    "fire hydrant","stop sign","parking meter","bench","bird","cat","dog","horse","sheep","cow",
    "elephant","bear","zebra","giraffe","backpack","umbrella","handbag","tie","suitcase","frisbee",
    "skis","snowboard","sports ball","kite","baseball bat","baseball glove","skateboard","surfboard",
    "tennis racket","bottle","wine glass","cup","fork","knife","spoon","bowl","banana","apple",
    "sandwich","orange","broccoli","carrot","hot dog","pizza","donut","cake","chair","sofa",
    "pottedplant","bed","diningtable","toilet","tvmonitor","laptop","mouse","remote","keyboard",
    "cell phone","microwave","oven","toaster","sink","refrigerator","book","clock","vase",
    "scissors","teddy bear","hair drier","toothbrush"
]

def _xyxy_to_norm_xywh(x1, y1, x2, y2, W, H):
    w = max(0.0, x2 - x1)
    h = max(0.0, y2 - y1)
    return [
        float(x1 / W),
        float(y1 / H),
        float(w / W),
        float(h / H),
    ]

def detect_and_track(video_path, model_name="yolov8m.pt", conf=0.4, iou=0.5, imgsz=1280, tracker="bytetrack.yaml"):
    """
    Returns:
    {
      "frames": [{"t": float_seconds, "tracks":[{"id":int,"cls":"car","conf":0.85,"bbox":[x,y,w,h],"normalized":True}]}],
      "stats": {"fps": float, "unique_tracks": int, "frames": int}
    }
    """
    device = 0 if torch.cuda.is_available() else "cpu"
    model = YOLO(model_name)

    cap = cv2.VideoCapture(str(video_path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    cap.release()

    frames_out = []
    unique_ids = set()

    # stream=True يعطينا نتائج لكل إطار بالتسلسل
    results = model.track(
        source=video_path,
        conf=conf, iou=iou, imgsz=imgsz,
        tracker=tracker, stream=True, persist=True, device=device, verbose=True,device="cpu",
    )

    i = 0
    for r in results:
        # r.boxes: xyxy, id, cls, conf
        if r.boxes is None or len(r.boxes) == 0:
            frames_out.append({"t": i / fps, "tracks": []})
            i += 1
            continue

        xyxy = r.boxes.xyxy.cpu().numpy()
        ids = r.boxes.id
        ids = ids.cpu().numpy().astype(int) if ids is not None else []
        cls = r.boxes.cls.cpu().numpy().astype(int)
        confs = r.boxes.conf.cpu().numpy()

        tracks = []
        for k in range(len(xyxy)):
            if len(ids) == 0:
                # بعض الإطارات الأولى قد لا تحتوي id بعد
                continue
            t_id = int(ids[k])
            unique_ids.add(t_id)
            x1, y1, x2, y2 = xyxy[k]
            bx = _xyxy_to_norm_xywh(x1, y1, x2, y2, r.orig_shape[1], r.orig_shape[0])
            tracks.append({
                "id": t_id,
                "cls": CLASSES[cls[k]] if 0 <= cls[k] < len(CLASSES) else str(int(cls[k])),
                "conf": float(confs[k]),
                "bbox": bx,
                "normalized": True
            })

        frames_out.append({"t": i / fps, "tracks": tracks})
        i += 1

    return {
        "frames": frames_out,
        "stats": {"fps": float(fps), "unique_tracks": len(unique_ids), "frames": len(frames_out)}
    }
