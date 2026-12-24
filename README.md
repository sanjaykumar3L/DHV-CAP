# India Road Safety Analytics System

**Subject:** Data Handling and Visualization (DHV) Capstone  
**Scope:** India, historical data only (no live tracking, no login, no cloud database).

## Current Status
- **Phase 0 (Setup):** Complete — FastAPI backend health check and React + TypeScript + Vite + Tailwind CSS frontend shell run together.
- **Phase 1 (Data Audit):** Complete — `pipeline/audit.py` audits `data/raw/` against Section 7 of the project spec and generates `reports/phase1_audit.md` and `reports/phase1_audit.json`.

> **Note:** Raw datasets are not committed to the repository (ignored by `.gitignore`). Copy the files listed in Section 7 into `data/raw/` and re-run the audit script.

## Folder Structure
```text
DHV-CAP/
  data/
    raw/            # Place raw Section 7 files here
    processed/      # Generated in Phase 2+
  pipeline/         # audit.py (clean, integrate, analyse in later phases)
  backend/          # main.py, routers/, services/, schemas/
  frontend/src/     # pages/, components/, charts/, maps/, api/, theme/
  tests/            # pytest tests
  reports/          # Audit & quality reports
  requirements.txt  # Pinned Python dependencies for Phase 0 & 1
```

## Setup & Run (Local)

### 1. Backend (FastAPI)
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn backend.main:app --reload --port 8000
```
Health check: `http://127.0.0.1:8000/api/health`

### 2. Frontend (React + Vite + Tailwind CSS)
In a second terminal:
```bash
cd frontend
npm install
npm run dev
```
Open: `http://localhost:5173` (Vite proxies `/api` requests to `http://127.0.0.1:8000`).

### 3. Run Phase 1 Data Audit
```bash
source .venv/bin/activate
python -m pipeline.audit
```
Outputs:
- `reports/phase1_audit.md`
- `reports/phase1_audit.json`

### 4. Run Tests
```bash
source .venv/bin/activate
pytest
```
Frontend typecheck & build:
```bash
cd frontend
npm run build
```

## Rules Followed
1. Work one phase at a time; stop after each for review.
2. Never invent data, column names, or coordinates.
3. Missing parameters are reported as **not available**.
4. Never merge rows from different datasets into a single trend.
5. Describe associations, never causes.
6. Keep code simple and student-explainable.
