/* The five views above the table, as plain filter settings. The page, the tests and the dated evidence use this one definition. {y} = chosen number of years */
export const SCREENS_VERSION = 'screens-1';
export const SCREENS = { version: SCREENS_VERSION, list: [
  { k: 'all', t: 'All stocks', say: 'Every member of the list, including loss-making and unpriced companies.', f: {} },
  { k: 'usual', t: 'Below usual P/E', say: 'P/E is below the company’s own median of the chosen years.', f: { du: { op: 'gt', a: 0 } } },
  { k: 'peers', t: 'Below peers too', say: 'P/E is below the company’s own median and below the median of its industry peers.', f: { du: { op: 'gt', a: 0 }, dp: { op: 'gt', a: 0 } } },
  { k: 'quality', t: 'Quality at a discount', say: 'Exploratory settings, not a tested method. Every condition is a chip you can edit. Banks and lenders are left out, because cash-flow rules do not suit them.', f: { ty: { vals: ['0'] }, es: { vals: ['pos'] }, du: { op: 'ge', a: 20 }, dp: { op: 'gt', a: 0 }, cf: { vals: ['1'] }, nd: { vals: ['y'] } } },
  { k: 'risks', t: 'Risks to check', say: 'Stocks with at least one recorded caution: falling or negative earnings, negative cash flow, debt above equity, a possible one-off gain, thin trading, a short history or doubtful data.', f: { rk: { vals: ['any'] } } }] };
