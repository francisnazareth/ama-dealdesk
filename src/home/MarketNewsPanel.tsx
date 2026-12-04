import { useEffect, useState } from "react";
import { ExternalLink, Newspaper } from "lucide-react";
import { loadMarketNews, type MarketNews } from "./marketNewsService";
import "./market-news.css";

function ArticleCard({ article }: { article: MarketNews["articles"][number] }) {
  const [failedImage, setFailedImage] = useState<string>();
  const showImage = article.thumbnailUrl && article.thumbnailUrl !== failedImage;
  return (
    <li>
      <a className="market-news-article-card" href={article.url} target="_blank" rel="noopener noreferrer">
        <span className="market-news-thumbnail" aria-hidden="true">
          {showImage ? <img src={article.thumbnailUrl ?? undefined} alt="" width={112} height={84}
            loading="lazy" decoding="async" referrerPolicy="no-referrer"
            onError={() => setFailedImage(article.thumbnailUrl ?? undefined)} />
            : <span className="market-news-image-placeholder"><Newspaper size={24} />Image unavailable</span>}
        </span>
        <span className="market-news-article-copy">
          <span className="market-news-article-title">
            {article.title}<ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
          </span>
          <small>{article.source}{article.date && <> &middot; <time dateTime={article.date}>
            {new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(article.date))}
          </time></>}</small>
        </span>
      </a>
    </li>
  );
}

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
            <ul className="market-news-articles">{news.articles.map(article =>
              <ArticleCard key={article.url} article={article} />)}</ul>
            <p className="market-news-asof">As of <time dateTime={news.retrievedAt}>
              {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(news.retrievedAt))}
            </time></p>
          </>}
      </div>
      <footer>Public news via Microsoft Web IQ. No submission or client data is sent to the web.</footer>
    </section>
  );
}
