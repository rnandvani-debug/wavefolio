/* Splits and bonuses that explain a signal whose price and levels were written on two different share counts.
   Evidence, not a rule: an entry needs the ratio, the ex date and a public source. It is used only when a stored record breaks its own level order,
   and only if dividing the stored levels by the ratio puts that order right. Stored records are never changed.
   factor = new shares for each old share. seen = what the dated daily candles showed on the new share count. */
export const ACTIONS = [
  { s: 'BOSCHLTD', ex: '2026-12-23', factor: 20, what: 'share split 1 into 5 and bonus 3 for 1',
    sources: ['https://www.businesstoday.in/markets/trending-stocks/story/bosch-stock-split-bonus-issue-record-date-set-for-december-23-how-1-share-will-become-20-569922-2026-11-27'],
    seen: { '2026-12-14': { t: '2026-12-18', high: 2955 } } },
];
