# نظام تحليل حوادث المرور الذكي

## نظرة عامة
نظام متكامل لتحليل حوادث المرور باستخدام الذكاء الاصطناعي، يتضمن كشف المركبات، تتبعها، وتحليل قانوني شامل.

## المتطلبات الأساسية
- Python 3.11
- Node.js (أحدث إصدار)
- Conda أو Miniconda

## التثبيت

### 1. إعداد البيئة (Backend)

#### الطريقة الأولى: استخدام Conda Environment
```bash
# إنشاء البيئة من ملف environment.yml
conda env create -f backend/environment.yml

# تفعيل البيئة
conda activate traffic-analyzer
```

#### الطريقة الثانية: التثبيت اليدوي
```bash
# إنشاء بيئة جديدة
conda create -n traffic-analyzer python=3.11 -y
conda activate traffic-analyzer

# تثبيت PyTorch (CPU)
conda install pytorch torchvision cpuonly -c pytorch -y

# تثبيت باقي المتطلبات
pip install -r backend/requirements.txt
```

### 2. إعداد Frontend
```bash
# الانتقال إلى مجلد Frontend
cd frontend

# تثبيت المكتبات
npm install
```

## التشغيل

### 1. تشغيل Backend
```bash
# تفعيل البيئة
conda activate traffic-analyzer

# الانتقال إلى مجلد Backend
cd backend

# تشغيل الخادم
python app.py
```

### 2. تشغيل Frontend
```bash
# في terminal منفصل
cd frontend
npm run dev
```

## الملفات المهمة

### Backend
- `app.py` - الخادم الرئيسي
- `requirements.txt` - متطلبات Python
- `environment.yml` - بيئة Conda
- `tracking.py` - معالجة التتبع
- `indexes/law_index.json` - قاعدة البيانات القانونية

### Frontend
- `package.json` - متطلبات Node.js
- `src/App.jsx` - التطبيق الرئيسي
- `src/components/` - مكونات الواجهة
- `src/services/` - خدمات API

## الميزات الجديدة

### 1. صفحة إعدادات منفصلة
- فصل إعدادات التحليل من صفحة رفع الفيديو
- تحكم شامل في جميع المعاملات

### 2. التحكم في كشف المركبات
- إمكانية تفعيل/إلغاء كشف المركبات (YOLOv8)
- تأثير مباشر على خطوات التحليل

### 3. تحسينات الكشف والتتبع
- تحسين إعدادات YOLO للدقة الأفضل
- تنعيم التتبع اليدوي
- تحسين خوارزمية الربط بين الكائنات

### 4. تحسينات واجهة المستخدم
- حذف المعلومات غير الضرورية من معاينة الفيديو
- توجيه مباشر للتقرير عند اكتمال التحليل
- واجهة أكثر نظافة وتنظيماً

## المتغيرات البيئية

إنشاء ملف `.env` في مجلد `backend`:
```env
OPENAI_API_KEY=your_openai_api_key_here
VISION_MODEL=gpt-4.1
QA_MODEL=gpt-4.1
YOLO_MODEL=yolov8m.pt
YOLO_CONF=0.35
YOLO_IOU=0.45
MAX_FRAMES_SERVER=24
ENABLE_LEGAL_GENERATION=1
```

## استكشاف الأخطاء

### مشاكل Python
```bash
# التحقق من البيئة
conda list

# إعادة تثبيت المكتبات
pip install --upgrade -r backend/requirements.txt
```

### مشاكل Node.js
```bash
# مسح cache
npm cache clean --force

# إعادة تثبيت
rm -rf node_modules package-lock.json
npm install
```

## المكتبات المثبتة

### Backend (Python)
- **Flask**: 3.0.3 - إطار العمل
- **OpenAI**: 1.43.0 - الذكاء الاصطناعي
- **Ultralytics**: 8.3.199 - YOLOv8
- **PyTorch**: 2.5.1 - التعلم العميق
- **OpenCV**: 4.12.0.88 - معالجة الصور
- **SciPy**: 1.16.2 - الحسابات العلمية
- **NumPy**: 2.2.6 - المصفوفات

### Frontend (Node.js)
- **React**: 18.3.1 - مكتبة الواجهة
- **Vite**: 5.4.19 - أداة البناء
- **Tailwind CSS**: 3.4.17 - التنسيق
- **Lucide React**: 0.460.0 - الأيقونات
- **HTML2Canvas**: 1.4.1 - تصدير الصور
- **jsPDF**: 3.0.2 - إنشاء PDF

## الدعم
للمساعدة أو الإبلاغ عن مشاكل، يرجى فتح issue في المستودع.

## الترخيص
هذا المشروع مرخص تحت رخصة MIT.