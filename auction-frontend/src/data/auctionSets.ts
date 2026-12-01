const AUCTION_SET_CODES = [
  'M1', 'M2', 'BA1', 'AL1', 'WK1', 'FA1', 'SP1', 'BA2', 'AL2', 'WK2', 'FA2',
  'SP2', 'UBA1', 'UAL1', 'UWK1', 'UFA1', 'USP1', 'UBA2', 'UAL2', 'UWK2', 'UFA2', 'USP2',
]

export function getAuctionSetLabel(setNumber: number) {
  const code = AUCTION_SET_CODES[setNumber - 1]
  return code ? `SET ${setNumber} · ${code}` : `SET ${setNumber}`
}
