@echo off
echo ========================================
echo تشغيل نظام تحليل حوادث المرور الذكي
echo ========================================
echo.

echo تفعيل البيئة...
call conda activate traffic-analyzer

echo.
echo تشغيل Backend...
start "Backend Server" cmd /k "conda activate traffic-analyzer && cd backend && python app.py"

echo.
echo انتظار 5 ثواني لتشغيل Backend...
timeout /t 5 /nobreak > nul

echo.
echo تشغيل Frontend...
start "Frontend Server" cmd /k "cd frontend && npm run dev"

echo.
echo ========================================
echo تم تشغيل المشروع بنجاح!
echo ========================================
echo.
echo Backend: http://localhost:5000
echo Frontend: http://localhost:5173
echo.
echo اضغط أي مفتاح للإغلاق...
pause > nul
