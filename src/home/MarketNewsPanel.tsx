import { useEffect, useState } from "react";
import { ExternalLink, Newspaper } from "lucide-react";
import { loadMarketNews, type MarketNews } from "./marketNewsService";
import "./market-news.css";

export function MarketNewsPanel() {
  const [news, setNews] = useState<MarketNews>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void loadMarketNews(controller.signal).then(result => {
      if (active) setNews(result);
    }).catch(() => {
      if (active) setNews(undefined);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; controller.abort(); };
  }, []);

  return (
    <section className="panel market-news" aria-labelledby="market-news-title" aria-busy={loading}>
      <header className="market-news-heading">
        <Newspaper size={20} aria-hidden="true" />
        <h2 id="market-news-title">Market pulse: Swiss reinsurance</h2>
      </header>
      <div className="market-news-body" aria-live="polite">
        {loading ? <p role="status">Loading market news...</p> : !news
          ? <p role="status">Market news unavailable</p>
          : <>
            <h3>What it means for a property cat treaty underwriter</h3>
            <ul className="market-news-bullets">{news.bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul>
            <ul className="market-news-articles">{news.articles.map(article => (
              <li key={article.url}>
                <a href={article.url} target="_blank" rel="noopener noreferrer">
                  {article.title}<ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
                </a>
                <small>{article.source}{article.date && <> &middot; <time dateTime={article.date}>
                  {new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(article.date))}
                </time></>}</small>
              </li>
            ))}</ul>
            <p className="market-news-asof">As of <time dateTime={news.retrievedAt}>
              {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(news.retrievedAt))}
            </time></p>
          </>}
      </div>
      <footer>Public news via Microsoft Web IQ. No submission or client data is sent to the web.</footer>
    </section>
  );
}
