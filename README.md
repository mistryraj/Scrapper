# Product Scraper + Dashboard (Amazon + Flipkart)

A beginner-friendly starter project to scrape live product data from Amazon and Flipkart using Python, and show it in a React dashboard.

## Tech Stack

- Backend: FastAPI + Requests + BeautifulSoup
- Frontend: React + Vite
- Storage: None (live scrape on every search)

## Architecture

1. User searches in React dashboard.
2. Frontend calls `GET /search?q=<keyword>&limit=8` on FastAPI.
3. Backend scrapes Amazon and Flipkart search pages in real time.
4. Backend normalizes fields:
   - product name
   - price
   - rating
   - reviews count
   - product URL
   - image URL
5. Backend computes:
   - trending products = top items by `rating * log(1 + reviews)`
   - best-selling products = top items by review count
6. Backend returns JSON; frontend renders cards and sections.

## Folder Structure

```text
scrapper/
  backend/
    app/main.py
    requirements.txt
  frontend/
    src/
      App.jsx
      styles.css
      components/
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
uvicorn app.main:app --reload
```

API runs on `http://127.0.0.1:8000`

- Health: `GET /health`
- Search: `GET /search?q=iphone&limit=8`

## Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Dashboard runs on `http://127.0.0.1:5173`

## Notes for Accuracy and Stability

- E-commerce sites can change HTML structure, so selectors may need updates.
- Sometimes Amazon/Flipkart show CAPTCHA or block requests.
- Missing values are returned as `null` and still shown safely in UI.

## Anti-Blocking Tips

- Rotate user-agents for requests.
- Add short random delays between site requests.
- Keep request rate low.
- Use retries with exponential backoff.
- Add Selenium fallback for pages that require JS rendering.
- Respect terms of use and legal policies for scraping.
