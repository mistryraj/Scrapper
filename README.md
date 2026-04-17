# Product Scraper + Premium Dashboard (Amazon + Flipkart)

A production-style product analytics dashboard that scrapes live data from Amazon and Flipkart using FastAPI, then visualizes insights in a modern React UI.

## Tech Stack

- Backend: FastAPI + Requests + BeautifulSoup
- Frontend: React + Vite + Tailwind CSS v4 + Recharts
- Storage: None (live scrape on every search)

## Features

- Realtime product search across Amazon and Flipkart
- Premium SaaS-like dashboard UI with responsive layout
- Consistent product cards with clean hierarchy
- Improved image handling (fixed ratio, centered, fallback placeholder)
- Dynamic analytics charts:
  - price comparison
  - rating distribution
  - top products overview
- Better UX states:
  - skeleton loading cards/charts
  - styled empty states
  - clean error and warning states

## Architecture

1. User searches in the React dashboard.
2. Frontend calls `GET /search?q=<keyword>&limit=5` on FastAPI.
3. Backend scrapes Amazon and Flipkart search pages in realtime.
4. Backend normalizes:
   - product name
   - price
   - rating
   - reviews count
   - product URL
   - image URL
5. Backend computes:
   - trending products = top items by `rating * log(1 + reviews)`
   - best-selling products = top items by review count
6. Backend returns JSON, and frontend renders cards + charts dynamically.

## Folder Structure

```text
scrapper/
  backend/
    app/main.py
    requirements.txt
  frontend/
    postcss.config.js
    src/
      App.jsx
      styles.css
      components/
        DashboardCharts.jsx
        ProductCard.jsx
        ProductGrid.jsx
    package.json
    vite.config.js
    index.html
```

## Backend Setup

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python run_server.py
```

API auto-selects first free port from `8000`, `8001`, `8002`, `8003`, `8010`.
You can force a specific port with:

```bash
set BACKEND_PORT=8002
python run_server.py
```

- Health: `GET /health` (returns `status`, `service`, `api_version`)
- Search: `GET /search?q=iphone&limit=5`

## Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Dashboard runs on `http://127.0.0.1:5173`

Frontend auto-detects backend by checking `/health` on common local ports and selecting a compatible `api_version`.  
You can still force backend URL manually by setting `VITE_API_BASE_URL`.

### Frontend Build

```bash
npm run build
npm run preview
```

## Notes for Accuracy and Stability

- E-commerce sites can change HTML structure, so selectors may need updates.
- Amazon/Flipkart may show CAPTCHA or temporary blocks.
- Missing values are returned as `null` and handled safely in UI.

## Anti-Blocking Tips

- Rotate user-agents for requests.
- Add short random delays between requests.
- Keep request rate low.
- Use retries with exponential backoff.
- Add Selenium fallback when pages require JS rendering.
- Respect website terms and applicable legal policies.
