import math
import random
import re
import time
import json
from concurrent.futures import ThreadPoolExecutor, wait
from dataclasses import dataclass, asdict
from typing import Any, Dict, List, Optional
from urllib.parse import quote_plus, unquote, urljoin, urlparse

import requests
from bs4 import BeautifulSoup
from fake_useragent import UserAgent
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
import undetected_chromedriver as uc
from selenium import webdriver
from selenium.common.exceptions import TimeoutException, WebDriverException
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait


API_VERSION = "0.2.0"
SEARCH_CACHE_TTL_SECONDS = 15 * 60
SEARCH_CACHE: Dict[str, Dict[str, Any]] = {}

app = FastAPI(title="Product Scraper API", version=API_VERSION)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _search_cache_key(query: str, limit: int) -> str:
    return f"{query.strip().lower()}::{limit}"


def _get_cached_payload(query: str, limit: int) -> Optional[dict]:
    key = _search_cache_key(query, limit)
    entry = SEARCH_CACHE.get(key)
    if not entry:
        return None
    if time.time() - entry["ts"] > SEARCH_CACHE_TTL_SECONDS:
        SEARCH_CACHE.pop(key, None)
        return None
    return dict(entry["payload"])


def _set_cached_payload(query: str, limit: int, payload: dict) -> None:
    key = _search_cache_key(query, limit)
    SEARCH_CACHE[key] = {"ts": time.time(), "payload": dict(payload)}


@dataclass
class Product:
    source: str
    name: str
    price: Optional[float]
    rating: Optional[float]
    reviews_count: Optional[int]
    product_url: str
    image_url: Optional[str]
    trend_score: Optional[float] = None


class ScraperError(Exception):
    def __init__(self, message: str, status_code: Optional[int] = None, source: Optional[str] = None):
        super().__init__(message)
        self.status_code = status_code
        self.source = source


class BaseScraper:
    timeout_seconds = 12

    def __init__(self) -> None:
        self.ua = UserAgent()
        self.session = requests.Session()

    def _create_driver(self) -> webdriver.Chrome:
        options = Options()
        options.add_argument("--headless=new")
        options.add_argument("--disable-gpu")
        options.add_argument("--no-sandbox")
        options.add_argument("--disable-dev-shm-usage")
        options.add_argument("--window-size=1920,1080")
        options.add_argument(f"--user-agent={self.ua.random}")
        options.add_argument("--disable-blink-features=AutomationControlled")
        options.page_load_strategy = "eager"

        try:
            driver = uc.Chrome(options=options, use_subprocess=True)
        except Exception:
            driver = webdriver.Chrome(options=options)

        driver.set_page_load_timeout(self.timeout_seconds)
        driver.set_script_timeout(self.timeout_seconds)
        driver.execute_script("Object.defineProperty(navigator, 'webdriver', {get: () => undefined})")
        return driver

    @staticmethod
    def _looks_blocked(html: str) -> bool:
        lowered = html.lower()
        markers = [
            "captcha",
            "enter the characters",
            "automated access",
            "robot check",
            "request blocked",
            "temporarily unavailable",
        ]
        return any(marker in lowered for marker in markers)

    def _close_popups(self, driver: webdriver.Chrome) -> None:
        xpaths = [
            "//button[contains(text(),'✕')]",
            "//button[@aria-label='Close']",
            "//button[contains(@class, '_2KpZ6l _2doB4z')]",
        ]
        for xpath in xpaths:
            try:
                WebDriverWait(driver, 2).until(EC.element_to_be_clickable((By.XPATH, xpath))).click()
                time.sleep(0.4)
                break
            except Exception:
                continue

    @staticmethod
    def _wait_for_any(driver: webdriver.Chrome, selectors: List[str], timeout: int = 6) -> bool:
        end_at = time.time() + timeout
        while time.time() < end_at:
            for selector in selectors:
                elements = driver.find_elements(By.CSS_SELECTOR, selector)
                if elements:
                    return True
            time.sleep(0.25)
        return False

    @staticmethod
    def _scroll_to_load(driver: webdriver.Chrome, steps: int = 1) -> None:
        for i in range(1, steps + 1):
            driver.execute_script(f"window.scrollTo(0, document.body.scrollHeight * {i / steps});")
            time.sleep(random.uniform(0.35, 0.75))

    def _open_page(self, url: str, wait_selectors: List[str]) -> webdriver.Chrome:
        driver = self._create_driver()
        try:
            driver.get(url)
        except TimeoutException:
            pass
        except WebDriverException as exc:
            driver.quit()
            raise ScraperError(f"Browser failed to open {url}: {exc}") from exc

        self._close_popups(driver)
        self._wait_for_any(driver, wait_selectors, timeout=6)
        self._scroll_to_load(driver, steps=1)
        self._close_popups(driver)
        return driver

    def _request_headers(self, referer: Optional[str] = None) -> dict:
        headers = {
            "User-Agent": self.ua.random,
            "Accept-Language": "en-IN,en;q=0.9",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Connection": "keep-alive",
        }
        if referer:
            headers["Referer"] = referer
        return headers

    def _fetch_html(self, url: str, referer: Optional[str] = None, retries: int = 1) -> str:
        last_error = None
        for attempt in range(1, retries + 1):
            try:
                response = self.session.get(url, headers=self._request_headers(referer=referer), timeout=8)
                if response.status_code >= 400:
                    raise ScraperError(f"status={response.status_code} for {url}")
                return response.text
            except Exception as exc:
                last_error = exc
                if attempt < retries:
                    time.sleep(0.8 * attempt)
        raise ScraperError(f"Failed to fetch {url}: {last_error}")

    @staticmethod
    def _extract_from_srcset(srcset: Optional[str]) -> Optional[str]:
        if not srcset:
            return None
        parts = [p.strip() for p in srcset.split(",") if p.strip()]
        if not parts:
            return None
        # Prefer the last entry because it is typically the highest resolution image.
        return parts[-1].split(" ")[0].strip()

    @staticmethod
    def _is_placeholder_image(url: Optional[str]) -> bool:
        if not url:
            return True
        lowered = url.lower()
        markers = [
            "grey-pixel",
            "data:image",
            "1x1",
            "transparent",
            "placeholder",
            "01rrzvokd5l.svg",
            ".svg",
        ]
        return any(marker in lowered for marker in markers)

    def _best_image_url(self, image_el) -> Optional[str]:
        if not image_el:
            return None
        candidates = [
            image_el.get("src"),
            image_el.get("data-src"),
            image_el.get("data-old-hires"),
            self._extract_from_srcset(image_el.get("srcset")),
            self._extract_from_srcset(image_el.get("data-srcset")),
        ]
        for candidate in candidates:
            if candidate and not self._is_placeholder_image(candidate):
                return candidate
        return None

    @staticmethod
    def _clean_product_name(name: Optional[str], url: Optional[str] = None) -> Optional[str]:
        value = (name or "").strip()
        if value and value.lower() != "unknown product" and len(value) >= 6:
            return re.sub(r"\s+", " ", value).strip()

        if url:
            try:
                path = unquote(urlparse(url).path or "")
                parts = [p for p in path.split("/") if p]
                slug = ""
                if "dp" in parts:
                    dp_idx = parts.index("dp")
                    if dp_idx > 0:
                        slug = parts[dp_idx - 1]
                elif "p" in parts:
                    p_idx = parts.index("p")
                    if p_idx > 0:
                        slug = parts[p_idx - 1]
                elif parts:
                    slug = parts[-1]

                cleaned = re.sub(r"[-_]+", " ", slug).strip()
                cleaned = re.sub(r"\s+", " ", cleaned)
                if len(cleaned) >= 6 and "itm" not in cleaned.lower():
                    return cleaned
            except Exception:
                pass
        return None

    @staticmethod
    def _clean_price(text: Optional[str]) -> Optional[float]:
        if not text:
            return None
        match = re.search(r"(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)", text, flags=re.IGNORECASE)
        if not match:
            return None
        try:
            return float(match.group(1).replace(",", ""))
        except ValueError:
            return None

    @staticmethod
    def _clean_rating(text: Optional[str]) -> Optional[float]:
        if not text:
            return None
        match = re.search(r"\b([0-5](?:\.\d)?)\b", text)
        if not match:
            return None
        try:
            value = float(match.group(1))
            if value > 5:
                return None
            return value
        except ValueError:
            return None

    @staticmethod
    def _clean_reviews(text: Optional[str]) -> Optional[int]:
        if not text:
            return None
        patterns = [
            r"([\d,]+)\s*(?:ratings?|reviews?)",
            r"\(([\d,]+)\)",
        ]
        for pattern in patterns:
            match = re.search(pattern, text, flags=re.IGNORECASE)
            if not match:
                continue
            try:
                value = int(match.group(1).replace(",", ""))
                if value > 10_000_000:
                    return None
                return value
            except ValueError:
                continue
        return None


class AmazonScraper(BaseScraper):
    base_url = "https://www.amazon.in"

    def _enrich_missing_images(self, products: List[Product], max_items: int = 3) -> None:
        updated = 0
        for product in products:
            if updated >= max_items:
                break
            if product.image_url and not self._is_placeholder_image(product.image_url):
                continue
            try:
                html = self._fetch_html(product.product_url, referer=self.base_url, retries=1)
                soup = BeautifulSoup(html, "lxml")
                og = soup.select_one("meta[property='og:image']")
                if og:
                    candidate = og.get("content")
                    if candidate and not self._is_placeholder_image(candidate):
                        product.image_url = candidate
                        updated += 1
            except Exception:
                continue

    def _parse_from_html(self, html: str, limit: int) -> List[Product]:
        soup = BeautifulSoup(html, "lxml")
        cards = soup.select("div[data-component-type='s-search-result'], div.s-result-item[data-asin]")
        products: List[Product] = []
        seen = set()

        for card in cards:
            name_el = card.select_one("h2 a span")
            price_el = card.select_one("span.a-price > span.a-offscreen") or card.select_one("span.a-price-whole")
            rating_el = card.select_one("span.a-icon-alt")
            reviews_el = card.select_one("span.a-size-base.s-underline-text")
            url_el = card.select_one("h2 a")
            image_el = card.select_one("img.s-image")

            if not name_el or not url_el:
                continue

            url = urljoin(self.base_url, url_el.get("href", "").strip())
            if not url or url in seen:
                continue
            seen.add(url)

            products.append(
                Product(
                    source="amazon",
                    name=name_el.get_text(strip=True),
                    price=self._clean_price(
                        price_el.get_text(strip=True) if price_el and "₹" in price_el.get_text(" ", strip=True) else card.get_text(" ", strip=True)
                    ),
                    rating=self._clean_rating(rating_el.get_text(strip=True) if rating_el else None),
                    reviews_count=self._clean_reviews(reviews_el.get_text(strip=True) if reviews_el else None),
                    product_url=url,
                    image_url=self._best_image_url(image_el),
                )
            )
            if len(products) >= limit:
                break

        return products

    def _parse_from_anchors(self, driver: webdriver.Chrome, limit: int) -> List[Product]:
        products: List[Product] = []
        seen = set()
        anchors = driver.find_elements(By.CSS_SELECTOR, "a[href*='/dp/'], a[href*='/gp/product/']")
        for anchor in anchors:
            href = anchor.get_attribute("href") or ""
            name = (anchor.get_attribute("title") or anchor.text or "").strip()
            if not href or not name or href in seen or len(name) < 10:
                continue
            seen.add(href)

            card_text = ""
            image_url = None
            try:
                card = anchor.find_element(By.XPATH, "./ancestor::*[@data-component-type='s-search-result'][1]")
                card_text = card.text or ""
                imgs = card.find_elements(By.CSS_SELECTOR, "img")
                if imgs:
                    image_url = (
                        imgs[0].get_attribute("src")
                        or imgs[0].get_attribute("data-src")
                        or self._extract_from_srcset(imgs[0].get_attribute("srcset"))
                    )
            except Exception:
                pass

            price = self._clean_price(card_text)
            if price is None:
                continue

            products.append(
                Product(
                    source="amazon",
                    name=name,
                    price=price,
                    rating=self._clean_rating(card_text),
                    reviews_count=self._clean_reviews(card_text),
                    product_url=href,
                    image_url=image_url,
                )
            )
            if len(products) >= limit:
                break
        return products

    def search(self, query: str, limit: int = 10) -> List[Product]:
        search_url = f"{self.base_url}/s?k={quote_plus(query)}"
        products: List[Product] = []
        skip_selenium = False

        # Fast path: plain HTTP parse is much faster than browser automation.
        try:
            html = self._fetch_html(search_url, referer=self.base_url, retries=1)
            if not self._looks_blocked(html):
                products = self._parse_from_html(html, limit=limit)
            else:
                skip_selenium = True
        except ScraperError as exc:
            # If the source is explicitly blocking us, Selenium retry is usually wasted time.
            if "status=403" in str(exc):
                skip_selenium = True
        except Exception:
            products = []

        if products:
            return products[:limit]
        if skip_selenium:
            raise ScraperError(f"Amazon blocked query '{query}'")

        # Fallback path: only use Selenium when HTTP parsing is insufficient.
        driver = self._open_page(
            search_url,
            wait_selectors=["div[data-component-type='s-search-result']", "div.s-result-item[data-asin]"],
        )
        try:
            html = driver.page_source
            if self._looks_blocked(html):
                raise ScraperError(f"Amazon blocked query '{query}'")

            fallback = self._parse_from_html(html, limit=limit)
            if fallback and len(fallback) > len(products):
                products = fallback
            if len(products) < min(limit, 3):
                anchors = self._parse_from_anchors(driver, limit=limit)
                if anchors and len(anchors) > len(products):
                    products = anchors
        finally:
            driver.quit()

        if not products:
            raise ScraperError(f"No Amazon products parsed for query '{query}'")
        return products[:limit]


class FlipkartScraper(BaseScraper):
    base_url = "https://www.flipkart.com"

    def _parse_from_html(self, html: str, limit: int) -> List[Product]:
        soup = BeautifulSoup(html, "lxml")
        cards = soup.select("div[data-id], div._1AtVbE, div.tUxRFH, div.slAVV4")
        products: List[Product] = []
        seen = set()

        for card in cards:
            name_el = (
                card.select_one("div.KzDlHZ")
                or card.select_one("a.wjcEIp")
                or card.select_one("div._4rR01T")
                or card.select_one("div.s1Q9rs")
                or card.select_one("a[title]")
            )
            price_el = card.select_one("div.Nx9bqj") or card.select_one("div._30jeq3") or card.select_one("div._25b18c")
            rating_el = card.select_one("div.XQDdHH") or card.select_one("div._3LWZlK")
            reviews_el = card.select_one("span.Wphh3N") or card.select_one("span._2_R_DZ")
            url_el = (
                card.select_one("a.CGtC98")
                or card.select_one("a.wjcEIp")
                or card.select_one("a._1fQZEK")
                or card.select_one("a[href*='/p/']")
            )
            image_el = card.select_one("img.DByuf4") or card.select_one("img._396cs4") or card.select_one("img[src]")

            if not url_el:
                continue

            url = urljoin(self.base_url, url_el.get("href", "").strip())
            if not url or url in seen:
                continue
            seen.add(url)

            card_text = card.get_text(" ", strip=True)
            raw_name = name_el.get_text(strip=True) if name_el else url_el.get("title", "").strip()
            name = self._clean_product_name(raw_name, url)
            if not name:
                continue
            products.append(
                Product(
                    source="flipkart",
                    name=name,
                    price=self._clean_price(price_el.get_text(strip=True) if price_el else card_text),
                    rating=self._clean_rating(rating_el.get_text(strip=True) if rating_el else card_text),
                    reviews_count=self._clean_reviews(reviews_el.get_text(strip=True) if reviews_el else card_text),
                    product_url=url,
                    image_url=self._best_image_url(image_el),
                )
            )
            if len(products) >= limit:
                break
        return products

    def _extract_urls_from_ldjson(self, html: str, limit: int) -> List[dict]:
        soup = BeautifulSoup(html, "lxml")
        script = soup.find("script", attrs={"type": "application/ld+json"})
        if not script:
            return []

        raw = script.get_text(strip=True)
        if not raw:
            return []

        try:
            payload = json.loads(raw)
        except Exception:
            return []

        if isinstance(payload, dict):
            payload = [payload]

        items: List[dict] = []
        for block in payload:
            if block.get("@type") != "ItemList":
                continue
            for elem in block.get("itemListElement", []):
                name = elem.get("name")
                url = elem.get("url")
                if not url:
                    continue
                items.append({"name": name or "Unknown product", "url": url})
                if len(items) >= limit:
                    return items
        return items

    def _parse_flipkart_product_page(self, html: str, url: str, fallback_name: str) -> Optional[Product]:
        soup = BeautifulSoup(html, "lxml")
        name_el = (
            soup.select_one("span.VU-ZEz")
            or soup.select_one("span.B_NuCI")
            or soup.select_one("h1 span")
            or soup.select_one("h1")
        )
        price_el = soup.select_one("div.Nx9bqj") or soup.select_one("div._30jeq3") or soup.select_one("div._16Jk6d")
        rating_el = soup.select_one("div.XQDdHH") or soup.select_one("div._3LWZlK")
        reviews_el = soup.select_one("span.Wphh3N") or soup.select_one("span._2_R_DZ")
        image_el = (
            soup.select_one("img._396cs4")
            or soup.select_one("img.DByuf4")
            or soup.select_one("img[src*='rukminim']")
        )

        text_blob = soup.get_text(" ", strip=True)
        price = self._clean_price(price_el.get_text(strip=True) if price_el else text_blob)
        if price is None:
            return None

        name = self._clean_product_name(name_el.get_text(strip=True) if name_el else fallback_name, url)
        if not name:
            return None

        return Product(
            source="flipkart",
            name=name,
            price=price,
            rating=self._clean_rating(rating_el.get_text(strip=True) if rating_el else text_blob),
            reviews_count=self._clean_reviews(reviews_el.get_text(strip=True) if reviews_el else text_blob),
            product_url=url,
            image_url=self._best_image_url(image_el),
        )

    def _parse_via_ldjson_product_pages(self, html: str, limit: int) -> List[Product]:
        candidates = self._extract_urls_from_ldjson(html, limit=max(4, min(limit, 6)))
        if not candidates:
            return []

        products: List[Product] = []
        driver = self._open_page(self.base_url, wait_selectors=["body"])
        try:
            for item in candidates:
                try:
                    driver.get(item["url"])
                    self._close_popups(driver)
                    self._wait_for_any(driver, ["body"], timeout=12)
                    self._scroll_to_load(driver, steps=2)
                    product_html = driver.page_source
                except Exception:
                    continue

                if self._looks_blocked(product_html):
                    continue

                parsed = self._parse_flipkart_product_page(product_html, item["url"], item["name"])
                if parsed:
                    products.append(parsed)
                if len(products) >= limit:
                    break
                time.sleep(random.uniform(0.15, 0.35))
        finally:
            driver.quit()
        return products

    def _parse_from_anchors(self, driver: webdriver.Chrome, limit: int) -> List[Product]:
        products: List[Product] = []
        seen = set()
        anchors = driver.find_elements(By.CSS_SELECTOR, "a[href*='/p/']")
        for anchor in anchors:
            href = anchor.get_attribute("href") or ""
            if not href or href in seen:
                continue
            seen.add(href)

            name = (anchor.get_attribute("title") or anchor.text or "").strip()
            image_url = None
            card_text = ""
            try:
                card = anchor.find_element(By.XPATH, "./ancestor::*[self::div or self::article][1]")
                card_text = card.text or ""
                imgs = card.find_elements(By.CSS_SELECTOR, "img")
                if imgs:
                    image_url = (
                        imgs[0].get_attribute("src")
                        or imgs[0].get_attribute("data-src")
                        or self._extract_from_srcset(imgs[0].get_attribute("srcset"))
                    )
            except Exception:
                pass

            if not name or len(name) < 8:
                name = card_text.split("₹")[0].strip()[:120] if card_text else ""
            name = self._clean_product_name(name, href)
            price = self._clean_price(card_text)
            if not name or price is None:
                continue

            products.append(
                Product(
                    source="flipkart",
                    name=name,
                    price=price,
                    rating=self._clean_rating(card_text),
                    reviews_count=self._clean_reviews(card_text),
                    product_url=href,
                    image_url=image_url,
                )
            )
            if len(products) >= limit:
                break
        return products

    def search(self, query: str, limit: int = 10) -> List[Product]:
        search_url = (
            f"{self.base_url}/search?q={quote_plus(query)}"
            "&otracker=search&otracker1=search&marketplace=FLIPKART"
        )
        products: List[Product] = []
        skip_selenium = False

        # Fast path: use direct HTTP first.
        try:
            html = self._fetch_html(search_url, referer=self.base_url, retries=1)
            if not self._looks_blocked(html):
                products = self._parse_from_html(html, limit=limit)
            else:
                skip_selenium = True
        except ScraperError as exc:
            # Flipkart commonly returns 403 to bots; avoid long Selenium retries in that case.
            if "status=403" in str(exc):
                skip_selenium = True
        except Exception:
            products = []

        if products:
            return products[:limit]
        if skip_selenium:
            raise ScraperError(f"Flipkart blocked query '{query}'")

        # Fallback path: Selenium only if needed.
        driver = self._open_page(
            search_url,
            wait_selectors=["a[href*='/p/']", "div[data-id]", "div._1AtVbE"],
        )
        try:
            html = driver.page_source
            if self._looks_blocked(html):
                raise ScraperError(f"Flipkart blocked query '{query}'")

            fallback = self._parse_from_html(html, limit=limit)
            if fallback and len(fallback) > len(products):
                products = fallback
            if len(products) < min(limit, 3):
                anchors = self._parse_from_anchors(driver, limit=limit)
                if anchors and len(anchors) > len(products):
                    products = anchors
        finally:
            driver.quit()

        if not products:
            raise ScraperError(f"No Flipkart products parsed for query '{query}'")
        return products[:limit]


def compute_trend_score(product: Product) -> float:
    rating = product.rating or 0.0
    reviews = product.reviews_count or 0
    return round(rating * math.log1p(reviews + 1), 3)


def enrich_products(products: List[Product]) -> List[dict]:
    enriched = []
    for p in products:
        item = asdict(p)
        item["trend_score"] = compute_trend_score(p)
        enriched.append(item)
    return enriched


def pick_top(items: List[dict], key: str, n: int = 5) -> List[dict]:
    return sorted(items, key=lambda x: x.get(key) or 0, reverse=True)[:n]


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "service": app.title,
        "api_version": API_VERSION,
    }


@app.get("/")
def root() -> dict:
    return {
        "service": app.title,
        "status": "running",
        "api_version": API_VERSION,
        "health": "/health",
        "search_example": "/search?q=iphone&limit=5",
        "docs": "/docs",
    }


@app.get("/search")
def search_products(
    q: str = Query(..., min_length=2, description="Search keyword, like iphone"),
    limit: int = Query(8, ge=1, le=20),
) -> dict:
    try:
        amazon = AmazonScraper()
        flipkart = FlipkartScraper()
        source_errors: List[str] = []

        amazon_results: List[Product] = []
        flipkart_results: List[Product] = []

        # Run both sources in parallel and cap end-to-end latency.
        executor = ThreadPoolExecutor(max_workers=2)
        try:
            future_to_source = {
                executor.submit(amazon.search, q, limit): "amazon",
                executor.submit(flipkart.search, q, limit): "flipkart",
            }

            done, not_done = wait(future_to_source.keys(), timeout=20)

            for future in done:
                source = future_to_source[future]
                try:
                    results = future.result()
                    if source == "amazon":
                        amazon_results = results
                    else:
                        flipkart_results = results
                except ScraperError as exc:
                    source_errors.append(f"{source}: {exc}")
                except Exception as exc:
                    source_errors.append(f"{source}: unexpected error: {exc}")

            for future in not_done:
                source = future_to_source[future]
                future.cancel()
                source_errors.append(f"{source}: timed out while scraping")
        finally:
            # Do not block response waiting for slow background browser workers.
            executor.shutdown(wait=False, cancel_futures=True)

        if not amazon_results and not flipkart_results:
            cached = _get_cached_payload(q, limit)
            if cached:
                cached["warnings"] = source_errors + [
                    "Live sources are temporarily unavailable; showing cached results."
                ]
                cached["cached"] = True
                return cached

            return {
                "query": q,
                "total_results": 0,
                "results": [],
                "trending_products": [],
                "best_selling_products": [],
                "warnings": source_errors + ["No products available right now. Please retry in a moment."],
                "cached": False,
            }

        all_products = enrich_products(amazon_results + flipkart_results)
        trending = pick_top(all_products, "trend_score", n=5)
        best_selling = pick_top(all_products, "reviews_count", n=5)

        payload = {
            "query": q,
            "total_results": len(all_products),
            "results": all_products,
            "trending_products": trending,
            "best_selling_products": best_selling,
            "warnings": source_errors,
            "cached": False,
        }
        _set_cached_payload(q, limit, payload)
        return payload
    except Exception as exc:
        cached = _get_cached_payload(q, limit)
        if cached:
            cached["warnings"] = [f"Unexpected error: {exc}", "Showing cached results."]
            cached["cached"] = True
            return cached
        return {
            "query": q,
            "total_results": 0,
            "results": [],
            "trending_products": [],
            "best_selling_products": [],
            "warnings": [f"Unexpected error: {exc}"],
            "cached": False,
        }

