@echo off
cd /d "%~dp0"

if not exist .venv\ready (
  python -m venv .venv || goto :fail
  .venv\Scripts\python -m pip install -r requirements.txt || goto :fail
  echo ok> .venv\ready
)

if not exist data\processed\evaluation_pairs.json (
  for %%F in ("News Crashes.xlsx" "Data Dictionary.xlsx" "RA2019_A2.csv" "Road_Accidents_India.xls" "only_road_accidents_data3.csv" "only_road_accidents_data_month2.csv") do (
    if not exist "data\raw\%%~F" (
      echo Missing file in data\raw: %%~F
      goto :fail
    )
  )
  for %%M in (audit clean integrate analyse eval_pairs) do (
    .venv\Scripts\python -m pipeline.%%M || goto :fail
  )
)

start "Backend" cmd /k .venv\Scripts\python -m uvicorn backend.main:app --port 8000

cd frontend
if not exist node_modules (
  call npm install || goto :fail
)
call npm run dev -- --open
if errorlevel 1 goto :fail
exit /b 0

:fail
echo.
echo Something failed. Read the message above.
pause
exit /b 1
