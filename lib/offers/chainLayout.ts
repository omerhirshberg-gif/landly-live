// The card order of a Raayonit chain's offer page, decided once for the website (components/offers/ChainOfferView.tsx) and the Expo app
// (landly-mobile/src/components/ChainOfferView.tsx): business info and locations on top ("Participating stores" beside "About the business"),
// then the full-width "How to redeem" card beneath, on every offer.
//  - info row: both cards exist -> a balanced pair (from lg on the web, from 600pt in the app; stacked below); one exists -> it spans the row; none -> no row, no gap;
//  - redeem card: always last and full width; with terms it splits steps | terms (start | end, mirrored in RTL), without them the steps take the whole card.
export type ChainLayout = {
  info: 'pair' | 'list' | 'about' | 'none'
  /** Top to bottom. */
  order: ('list' | 'about' | 'redeem')[]
  redeem: 'split' | 'steps'
}

export function chainLayout({ hasList, hasAbout, hasTerms }: { hasList: boolean; hasAbout: boolean; hasTerms: boolean }): ChainLayout {
  const info = hasList && hasAbout ? 'pair' : hasList ? 'list' : hasAbout ? 'about' : 'none'
  const order: ChainLayout['order'] = [...(hasList ? (['list'] as const) : []), ...(hasAbout ? (['about'] as const) : []), 'redeem']
  return { info, order, redeem: hasTerms ? 'split' : 'steps' }
}
