#!/bin/bash

echo "========================================"
echo "نظام تحليل حوادث المرور الذكي"
echo "========================================"
echo

echo "[1/4] إنشاء بيئة Conda..."
conda env create -f backend/environment.yml
if [ $? -ne 0 ]; then
    echo "خطأ في إنشاء البيئة. جاري المحاولة بالطريقة البديلة..."
    conda create -n traffic-analyzer python=3.11 -y
    source $(conda info --base)/etc/profile.d/conda.sh
    conda activate traffic-analyzer
    conda install pytorch torchvision cpuonly -c pytorch -y
    pip install -r backend/requirements.txt
fi

echo
echo "[2/4] تفعيل البيئة..."
source $(conda info --base)/etc/profile.d/conda.sh
conda activate traffic-analyzer

echo
echo "[3/4] تثبيت مكتبات Frontend..."
cd frontend
npm install
if [ $? -ne 0 ]; then
    echo "خطأ في تثبيت مكتبات Frontend"
    exit 1
fi

echo
echo "[4/4] إنشاء ملف .env..."
cd ../backend
if [ ! -f .env ]; then
    cat > .env << EOF
OPENAI_API_KEY=your_openai_api_key_here
VISION_MODEL=gpt-4.1
QA_MODEL=gpt-4.1
YOLO_MODEL=yolov8m.pt
YOLO_CONF=0.35
YOLO_IOU=0.45
MAX_FRAMES_SERVER=24
ENABLE_LEGAL_GENERATION=1
EOF
    echo "تم إنشاء ملف .env. يرجى تحديث OPENAI_API_KEY"
fi

echo
echo "========================================"
echo "تم الانتهاء من التثبيت بنجاح!"
echo "========================================"
echo
echo "لتشغيل المشروع:"
echo "1. Backend: conda activate traffic-analyzer && cd backend && python app.py"
echo "2. Frontend: cd frontend && npm run dev"
echo
echo "لا تنسى تحديث OPENAI_API_KEY في ملف backend/.env"
echo
