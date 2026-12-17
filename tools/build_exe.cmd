@echo off
rem Rebuild JapaneseTutor.exe (PyInstaller onefile, windowed). Usage: tools\build_exe.cmd
setlocal
cd /d "%~dp0.."

if not exist build\venv311\Scripts\python.exe (
  echo Creating build venv with Python 3.11...
  py -3.11 -m venv build\venv311 || goto :err
  build\venv311\Scripts\python -m pip install --quiet --upgrade pip
  build\venv311\Scripts\python -m pip install --quiet pyinstaller qrcode cryptography || goto :err
)

set ROOT=%CD%
build\venv311\Scripts\pyinstaller --noconfirm --clean --onefile --windowed --name JapaneseTutor ^
  --icon "%ROOT%\app.ico" ^
  --add-data "%ROOT%\index.html;." --add-data "%ROOT%\app.js;." --add-data "%ROOT%\engine.js;." ^
  --add-data "%ROOT%\data.js;." --add-data "%ROOT%\styles.css;." --add-data "%ROOT%\manifest.json;." ^
  --add-data "%ROOT%\icon-192.png;." --add-data "%ROOT%\icon-512.png;." ^
  --hidden-import tkinter --hidden-import qrcode.image.svg ^
  --distpath "%ROOT%\build\dist" --workpath "%ROOT%\build\work" --specpath "%ROOT%\build" ^
  tutor_app.py || goto :err
if exist "%ROOT%\build\dist\JapaneseTutor.exe" copy /y "%ROOT%\build\dist\JapaneseTutor.exe" "%ROOT%\JapaneseTutor.exe" >nul
echo Done: %ROOT%\JapaneseTutor.exe
exit /b 0

:err
echo Build failed.
exit /b 1
