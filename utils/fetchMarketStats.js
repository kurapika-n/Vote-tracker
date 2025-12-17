const fs = require('fs');
const path = require('path');

// Path to your local voteStats.json file
const voteStatsPath = path.join(__dirname, '..', 'voteStats.json');

/**
 * Fetch voting stats by matching raw ancillaryData against voteStats.json
 * @param {string} ancillaryData - raw bytes string (0x...)
 * @returns {{ total: number, p1: number, p2: number, p3: number, p4: number } | null}
 */
async function fetchMarketStats(ancillaryData) {
  let allStats;
  try {
    const raw = fs.readFileSync(voteStatsPath, 'utf-8');
    allStats = JSON.parse(raw);
  } catch (err) {
    console.warn('⚠️ Could not load voteStats.json:', err.message);
    return null;
  }

  const entry = allStats[ancillaryData];
  if (!entry) {
    console.warn(`⚠️ No stats found for key ${ancillaryData}`);
    return null;
  }

  // Convert string values to numbers
  const total = Number(entry.totalVotes);
  const p1 = Number(entry.p1);
  const p2 = Number(entry.p2);
  const p3 = Number(entry.p3);
  const p4 = Number(entry.p4);

  return { total, p1, p2, p3, p4 };
}

module.exports = fetchMarketStats;
