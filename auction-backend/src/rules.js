/*==============================================================================
IPL MEGA AUCTION 2027 — RULES ENGINE (2025 Cycle Ruleset)
All monetary values in Crores (₹ Cr) unless noted.
==============================================================================*/

export const PURSE_START_CR = 120.00;
export const MIN_SQUAD = 18;
export const MAX_SQUAD = 25;
export const MAX_OVERSEAS_SQUAD = 8;
export const MAX_OVERSEAS_XI = 4;
export const MAX_RETENTION_RTM_TOTAL = 6;
export const MAX_CAPPED = 5;
export const MAX_UNCAPPED = 2;
export const UNCAPPED_SLAB_CR = 4.00;
export const MIN_BID_FLOOR_CR = 0.30; // ₹30 Lakh

// Direct retention slabs (capped) in order of selection
export const CAPPED_RETENTION_SLABS_CR = [18, 14, 11, 18, 14]; // 1st..5th

// Base price tiers (Lakhs)
export const BASE_PRICE_TIERS_LAKH = [30, 40, 50, 75, 100, 125, 150, 200];

/*------------------------------------------------------------------------------
Bid increment steps (per paddle raise)
------------------------------------------------------------------------------*/
export function getMinIncrement(currentBidCr) {
  const b = Number(currentBidCr);
  if (b < 1.0) return 0.05;        // 30L–1Cr : +5L
  if (b < 2.0) return 0.10;        // 1Cr–2Cr : +10L
  if (b < 5.0) return 0.20;        // 2Cr–5Cr : +20L
  return 0.25;                     // above 5Cr : +25L
}

/*------------------------------------------------------------------------------
Purse guardrail:
A team cannot bid X if Remaining_Purse - X < (Min_Required_Players_Left * 0.30 Cr)
------------------------------------------------------------------------------*/
export function canBid(remainingPurseCr, bidAmountCr, minRequiredPlayersLeft) {
  return (remainingPurseCr - bidAmountCr) >= (minRequiredPlayersLeft * 0.30) - 0.000001;
}

export function computeGuardrailLimit(remainingPurseCr, minRequiredPlayersLeft) {
  return remainingPurseCr - (minRequiredPlayersLeft * 0.30);
}

/*------------------------------------------------------------------------------
Retention / RTM cap validation within the 6-player total
------------------------------------------------------------------------------*/
export function countCurrentSelections(selections) {
  return {
    total: selections.length,
    capped: selections.filter(s => s.playerType === 'capped').length,
    uncapped: selections.filter(s => s.playerType === 'uncapped').length,
  };
}

export function validateRetentionSelection(selections, newSelection) {
  const proposed = [...selections, newSelection];
  const counts = countCurrentSelections(proposed);
  if (counts.total > MAX_RETENTION_RTM_TOTAL) {
    return { ok: false, reason: `Maximum ${MAX_RETENTION_RTM_TOTAL} retentions + RTM allowed` };
  }
  if (counts.capped > MAX_CAPPED) {
    return { ok: false, reason: `Maximum ${MAX_CAPPED} capped players allowed` };
  }
  if (counts.uncapped > MAX_UNCAPPED) {
    return { ok: false, reason: `Maximum ${MAX_UNCAPPED} uncapped players allowed` };
  }
  if (newSelection.playerType === 'uncapped' && newSelection.origin !== 'Indian') {
    return { ok: false, reason: 'Uncapped retentions must be Indian players only' };
  }
  return { ok: true, counts };
}

/*------------------------------------------------------------------------------
Uncapped Indian Eligibility:
A capped Indian reverts to "Uncapped" if NO Intl Starting XI in preceding 5 years
AND no BCCI Central Contract.
------------------------------------------------------------------------------*/
export function computeEffectivePlayerType(player) {
  if (player.player_type === 'uncapped') return 'uncapped';
  if (player.origin === 'Overseas') return 'capped';
  const currentYear = player.currentYear || new Date().getFullYear();
  const yearsGap = currentYear - (player.last_intl_xi_year || 0);
  const hasCentralContract = !!player.bcci_central_contract;
  if (yearsGap >= 5 && !hasCentralContract) return 'uncapped';
  return 'capped';
}

/*------------------------------------------------------------------------------
Retention purse deduction slab (direct retention).
Returns deduction amount (slab or actual salary, whichever is higher).
------------------------------------------------------------------------------*/
export function retentionDeductionCr(index1Based, playerType, actualSalaryCr) {
  if (playerType === 'uncapped') {
    return Math.max(UNCAPPED_SLAB_CR, Number(actualSalaryCr || 0));
  }
  const slab = CAPPED_RETENTION_SLABS_CR[index1Based - 1] || CAPPED_RETENTION_SLABS_CR[CAPPED_RETENTION_SLABS_CR.length - 1];
  return Math.max(slab, Number(actualSalaryCr || 0));
}

/*------------------------------------------------------------------------------
RTM flow (2025 rule):
  1. Bidding concludes, Team B = highest bidder at price P
  2. Previous franchise (Team A) asked if they want to exercise RTM
  3. If Yes -> Team B gets ONE final raise to any amount R
  4. Team A must match R to win, else Team B signs at R
------------------------------------------------------------------------------*/
export const RTM_STEP_NONE = 'none';
export const RTM_STEP_ASK_PREVIOUS = 'ask_previous';
export const RTM_STEP_FINAL_RAISE = 'final_raise';
export const RTM_STEP_MATCH_OR_DECLINE = 'match_or_decline';

export function rtmInitialState() {
  return {
    step: RTM_STEP_NONE,
    playerId: null,
    highestBidderId: null,
    highestBidCr: 0,
    previousFranchiseId: null,
    finalRaiseCr: null,
    rtmExercised: false,
    rtmMatchPriceCr: null,
    winnerId: null,
    winnerPriceCr: null,
  };
}
