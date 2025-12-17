const fs = require('fs');
const path = require('path');

const cacheDir = path.join(__dirname, '../cache');
const voteStatsPath = path.join(cacheDir, 'voteStats.json');
const dailyMarketsPath = path.join(cacheDir, 'dailyMarkets.json');
const TEN_MINUTES = 10 * 60 * 1000;

// === Internal Utilities ===
function ensureCacheFile(filePath, defaultValue = {}) {
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir);
  }
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultValue, null, 2));
  }
}

function loadJSON(filePath) {
  ensureCacheFile(filePath);
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function saveJSON(filePath, data) {
  ensureCacheFile(filePath);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

// === Vote Stats Caching ===
function getCachedVoteStats(ancillaryHash) {
  const cache = loadJSON(voteStatsPath);
  const entry = cache[ancillaryHash];
  if (!entry) return null;
  const isFresh = Date.now() - entry.updatedAt < TEN_MINUTES;
  return isFresh ? entry.stats : null;
}

function setCachedVoteStats(ancillaryHash, fullAncillaryData, stats) {
  const cache = loadJSON(voteStatsPath);
  cache[ancillaryHash] = {
    updatedAt: Date.now(),
    ancillaryData: fullAncillaryData,
    stats
  };
  saveJSON(voteStatsPath, cache);
}

function getFullAncillary(ancillaryHash) {
  const cache = loadJSON(voteStatsPath);
  return cache[ancillaryHash]?.ancillaryData || null;
}

// === Daily Market Tracker (flat map!) ===
function setDailyMarket(ancillaryHash, rawAncillaryData) {
  const markets = loadJSON(dailyMarketsPath);
  if (!markets[ancillaryHash]) {
    markets[ancillaryHash] = rawAncillaryData;
    saveJSON(dailyMarketsPath, markets);
  }
}

function getTodayMarkets() {
  const markets = loadJSON(dailyMarketsPath);
  return Object.keys(markets);
}

module.exports = {
  getCachedVoteStats,
  setCachedVoteStats,
  getFullAncillary,
  setDailyMarket,
  getTodayMarkets
};
