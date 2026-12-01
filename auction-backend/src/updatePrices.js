import dotenv from 'dotenv';
import { pool } from './db.js';
import { CURRENT_IPL_PRICES_CR, PLAYER_PRICE_ALIASES } from './currentPrices.js';
import { MIN_BID_FLOOR_CR } from './rules.js';

dotenv.config();

async function updatePlayerPrices() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: players } = await client.query(`SELECT id, name FROM players ORDER BY name`);
    const matched = new Set();
    let updated = 0;

    for (const player of players) {
      const priceName = PLAYER_PRICE_ALIASES.get(player.name) ?? player.name;
      const price = CURRENT_IPL_PRICES_CR.get(priceName) ?? MIN_BID_FLOOR_CR;
      if (CURRENT_IPL_PRICES_CR.has(priceName)) matched.add(priceName);
      await client.query(
        `UPDATE players SET current_ipl_price_cr=$1, updated_at=NOW() WHERE id=$2`,
        [price, player.id]
      );
      updated++;
    }

    await client.query('COMMIT');
    const missingFromPool = [...CURRENT_IPL_PRICES_CR.keys()].filter(name => !matched.has(name));
    console.log(`Updated ${updated} player prices; used ₹${MIN_BID_FLOOR_CR.toFixed(2)} Cr for unlisted pool players.`);
    if (missingFromPool.length) {
      console.log(`Provided names not in the seeded player pool (${missingFromPool.length}): ${missingFromPool.join(', ')}`);
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

updatePlayerPrices()
  .catch(error => {
    console.error('Player price update failed', error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
