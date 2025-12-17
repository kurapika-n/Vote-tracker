
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const decodeAncillary = require('./utils/decodeAncillary');
const {
  getTodayMarkets,
  setCachedVoteStats,
  setDailyMarket
} = require('./utils/cacheManager');

const votingAbi = JSON.parse(process.env.VOTING_ABI_JSON);
const provider = new ethers.providers.JsonRpcProvider(process.env.UMA_HTTP);
const voting = new ethers.Contract(process.env.VOTING_CONTRACT, votingAbi, provider);
const VOTE_REVEALED_TOPIC = '0x97fd2ce926defea5c438a5e8084209a81af5ad8539d8198af200a52e0b7b374c';

const dailyMarketsPath = path.join(__dirname, 'utils', 'dailyMarkets.json');
const loadDailyMarkets = () => {
  if (!fs.existsSync(dailyMarketsPath)) return {};
  return JSON.parse(fs.readFileSync(dailyMarketsPath, 'utf8'));
};

const saveDailyMarkets = (data) => {
  fs.writeFileSync(dailyMarketsPath, JSON.stringify(data, null, 2));
};

async function refreshOneMarket(ancillaryHash, ancillaryData) {
  const filter = {
    address: process.env.VOTING_CONTRACT,
    topics: [VOTE_REVEALED_TOPIC]
  };

  const logs = await provider.getLogs(filter);

  const stats = {
    totalVotes: ethers.BigNumber.from(0),
    votes: {
      p1: ethers.BigNumber.from(0),
      p2: ethers.BigNumber.from(0),
      p3: ethers.BigNumber.from(0),
      p4: ethers.BigNumber.from(0)
    }
  };

  for (const log of logs) {
    try {
      const decoded = voting.interface.decodeEventLog('VoteRevealed', log.data, log.topics);
      const { ancillaryData: logData, price, numTokens } = decoded;
      if (ethers.utils.keccak256(logData) !== ancillaryHash) continue;

      const labels = (await decodeAncillary(logData)).labels || {};
      const option = Object.keys(labels).find(k => labels[k] === price.toString());
      if (option && stats.votes[option]) {
        stats.votes[option] = stats.votes[option].add(numTokens);
        stats.totalVotes = stats.totalVotes.add(numTokens);
      }
    } catch (err) {
      console.warn('❌ Log decode error:', err.message);
    }
  }

  const formatted = {};
  for (const [key, val] of Object.entries(stats.votes)) {
    const percent = stats.totalVotes.isZero()
      ? '0%'
      : `${(parseFloat(ethers.utils.formatUnits(val, 18)) / parseFloat(ethers.utils.formatUnits(stats.totalVotes, 18)) * 100).toFixed(1)}%`;
    formatted[key] = {
      raw: val.toString(),
      human: ethers.utils.commify(ethers.utils.formatUnits(val, 18).split('.')[0]),
      percent
    };
  }

  const finalStats = {
    totalVotes: ethers.utils.commify(ethers.utils.formatUnits(stats.totalVotes, 18).split('.')[0]),
    breakdown: formatted
  };

  setCachedVoteStats(ancillaryHash, ancillaryData, finalStats);
  console.log(`✅ Refreshed market ${ancillaryHash}`);
}

async function run() {
  const dailyMarkets = loadDailyMarkets();
  let markets = Object.entries(dailyMarkets);

  if (!markets.length) {
    console.log('📭 No markets to refresh. Scanning recent transactions for VoteRevealed logs...');

    try {
      const latestBlock = await provider.getBlockNumber();
      const found = {};

      for (let i = 0; i < 1000; i++) {
        const block = await provider.getBlockWithTransactions(latestBlock - i);
        for (const tx of block.transactions) {
          if (tx.to && tx.to.toLowerCase() === process.env.VOTING_CONTRACT.toLowerCase()) {
            const receipt = await provider.getTransactionReceipt(tx.hash);
            const logs = receipt.logs.filter(log =>
              log.topics[0] === VOTE_REVEALED_TOPIC &&
              log.address.toLowerCase() === process.env.VOTING_CONTRACT.toLowerCase()
            );

            for (const log of logs) {
              try {
                const decoded = voting.interface.decodeEventLog('VoteRevealed', log.data, log.topics);
                const raw = decoded.ancillaryData;
                const hash = ethers.utils.keccak256(raw);
                if (!found[hash]) {
                  found[hash] = raw;
                  setDailyMarket(hash, raw);
                }
              } catch (err) {
                console.warn('⚠️ Decode error:', err.message);
              }
            }
          }
        }
      }

      saveDailyMarkets(found);
      markets = Object.entries(found);
    } catch (err) {
      console.warn('❌ Error scanning recent txs:', err.message);
    }
  }

  if (!markets.length) {
    console.log("🚫 Still no markets to refresh.");
    return;
  }

  console.log(`🔁 Refreshing ${markets.length} market(s)...`);
  for (const [hash, raw] of markets) {
    await refreshOneMarket(hash, raw);
  }
}

run();
module.exports = { run };
