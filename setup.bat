@echo off
echo ========================================
echo نظام تحليل حوادث المرور الذكي
echo ========================================
echo.

echo [1/4] إنشاء بيئة Conda...
conda env create -f backend/environment.yml
if errorlevel 1 (
    echo خطأ في إنشاء البيئة. جاري المحاولة بالطريقة البديلة...
    conda create -n traffic-analyzer python=3.11 -y
    conda activate traffic-analyzer
    conda install pytorch torchvision cpuonly -c pytorch -y
    pip install -r backend/requirements.txt
)

echo.
echo [2/4] تفعيل البيئة...
call conda activate traffic-analyzer

echo.
echo [3/4] تثبيت مكتبات Frontend...
cd frontend
npm install
if errorlevel 1 (
    echo خطأ في تثبيت مكتبات Frontend
    pause
    exit /b 1
)

echo.
echo [4/4] إنشاء ملف .env...
cd ..\backend
if not exist .env (
    echo OPENAI_API_KEY=your_openai_api_key_here > .env
    echo VISION_MODEL=gpt-4.1 >> .env
    echo QA_MODEL=gpt-4.1 >> .env
    echo YOLO_MODEL=yolov8m.pt >> .env
    echo YOLO_CONF=0.35 >> .env
    echo YOLO_IOU=0.45 >> .env
    echo MAX_FRAMES_SERVER=24 >> .env
    echo ENABLE_LEGAL_GENERATION=1 >> .env
    echo تم إنشاء ملف .env. يرجى تحديث OPENAI_API_KEY
)

echo.
echo ========================================
echo تم الانتهاء من التثبيت بنجاح!
echo ========================================
echo.
echo لتشغيل المشروع:
echo 1. Backend: conda activate traffic-analyzer ^&^& cd backend ^&^& python app.py
echo 2. Frontend: cd frontend ^&^& npm run dev
echo.
echo لا تنسى تحديث OPENAI_API_KEY في ملف backend/.env
echo.
pause
