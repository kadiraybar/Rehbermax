import { Link } from "react-router-dom";
import "./CategoryMarquee.css";

export type MarqueeCategory = { id: string; slug: string; name: string };

type Props = {
  items: MarqueeCategory[];
  /** İletişimdeki çerçeveli bant; ana sayfada çerçevesiz akış. */
  framed?: boolean;
  className?: string;
};

/*
 * Kayan kategori şeridi — iki sayfada tek bileşen.
 *
 * İz iki eşit kopya taşır; yarısı kadar kaydırılınca döngü kesintisiz olur.
 * İlk kopya gerçek bağlantılardır (okunur, tıklanır, klavyeyle gezilir).
 * İkinci kopya yalnız dekordur: ekran okuyucuya kapalı ve sekme sırasının
 * dışında, böylece her kategori klavyede iki kez çıkmaz.
 *
 * Süre kategori sayısına göre verilir; hız (~55px/s) sayfaya göre değişmez.
 */
export function CategoryMarquee({ items, framed = false, className = "" }: Props) {
  if (items.length === 0) return null;

  const classes = ["cat-marquee", framed ? "cat-marquee--framed" : "", className]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes}>
      <div className="cat-marquee__viewport">
        <div
          className="cat-marquee__track"
          style={{ animationDuration: `${Math.max(24, items.length * 4)}s` }}
        >
          {[0, 1].map((copy) => (
            <div className="cat-marquee__group" key={copy} aria-hidden={copy === 1}>
              {items.map((item) => (
                <Link
                  key={`${copy}-${item.id}`}
                  className="cat-marquee__item"
                  to={`/kategori/${item.slug}`}
                  tabIndex={copy === 1 ? -1 : undefined}
                >
                  {item.name}
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
