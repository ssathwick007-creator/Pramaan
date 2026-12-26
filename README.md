# PRAMAAN — Payment Evidence Intelligence Platform

AI-powered Payment Evidence Intelligence Platform for MSME suppliers.

## Phase 1 Setup & Run Commands

### 1. Backend (FastAPI + SQLAlchemy + SQLite)
```powershell
cd backend
Copy-Item .env.example .env
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```

Health check endpoint: `http://127.0.0.1:8000/api/v1/health`

Run backend tests:
```powershell
cd backend
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

### 2. Frontend (React + TypeScript + Vite + Tailwind CSS)
```powershell
cd frontend
Copy-Item .env.example .env
npm install
npm run dev
```

Frontend app: `http://localhost:5173`
