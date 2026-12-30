@echo off
cd /d "%~dp0"
echo CDL Merit - piloto MT5 DEMO, solo lectura.
where py >nul 2>nul
if errorlevel 1 (
  echo Instala Python 3.12 de 64 bits desde python.org, con el lanzador py.
  pause
  exit /b 1
)
if not exist ".venv\Scripts\python.exe" (
  py -3.12 -m venv .venv
  if errorlevel 1 goto failed
  .venv\Scripts\python.exe -m pip install MetaTrader5
  if errorlevel 1 goto failed
)
.venv\Scripts\python.exe pilot.py
pause
exit /b
:failed
echo No se pudo preparar Python o MetaTrader5. Comprueba Python 3.12 de 64 bits y la conexion.
pause
