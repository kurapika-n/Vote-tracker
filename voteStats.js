require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const { DateTime } = require('luxon');
const decodeAncillary = require('./utils/decodeAncillary'); // ← YOUR util

const votingAbi        = JSON.parse(process.env.VOTING_ABI_JSON);
const votingContract   = process.env.VOTING_CONTRACT;
const provider         = new ethers.providers.JsonRpcProvider(process.env.UMA_HTTP);
const voting           = new ethers.Contract(votingContract, votingAbi, provider);
const VOTE_REVEALED_TOPIC = '0x97fd2ce926defea5c438a5e8084209a81af5ad8539d8198af200a52e0b7b374c';

const CHUNK_SIZE   = 2000;
const UMA_DECIMALS = 10n ** 18n;

// pre‐load your market.json list
const marketList = JSON
  .parse(fs.readFileSync('market.json', 'utf-8'))
  .map(item => item.trim().toLowerCase());

function isInMarketJson(ancillaryHex) {
  return marketList.includes(ancillaryHex.trim().toLowerCase());
}

async function getBlockByTimestamp(ts) {
  const latest = await provider.getBlockNumber();
  let low = 0, high = latest;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const block = await provider.getBlock(mid);
    if (!block) break;
    if (block.timestamp < ts) low = mid + 1;
    else                   high = mid - 1;
  }
  return low;
}

async function fetchVoteStats() {
  const todayStart    = DateTime.utc().plus({ hours: 1 }).startOf('day');
  const tomorrowStart = todayStart.plus({ days: 1 });
  const fromTs = Math.floor(todayStart.toSeconds());
  const toTs   = Math.floor(tomorrowStart.toSeconds());

  console.log(`[i] Scanning votes from ${fromTs} to ${toTs} (UTC+1)`);
  const fromBlock = await getBlockByTimestamp(fromTs);
  const toBlock   = await getBlockByTimestamp(toTs);
  console.log(`→ Blocks ${fromBlock}–${toBlock}`);

  const voteStats = {};
  let totalLogs = 0, matchedLogs = 0, unmatchedLogs = 0;

  for (let start = fromBlock; start <= toBlock; start += CHUNK_SIZE) {
    const end = Math.min(start + CHUNK_SIZE - 1, toBlock);
    console.log(`🔍 Scanning ${start}–${end}`);

    let logs = [];
    try {
      logs = await provider.getLogs({
        fromBlock: start, toBlock: end,
        address: votingContract,
        topics: [VOTE_REVEALED_TOPIC]
      });
    } catch (err) {
      console.warn(`⚠️ Failed to fetch logs ${start}–${end}: ${err.message}`);
      continue;
    }

    console.log(`📦 ${logs.length} logs`);
    for (const log of logs) {
      totalLogs++;
      let parsed;
      try {
        parsed = voting.interface.parseLog(log);
      } catch {
        console.warn(`⚠️ Could not parse log ${log.transactionHash}`);
        continue;
      }

      const ancillary = parsed.args.ancillaryData;
      const vote      = parsed.args.price.toString();
      const weight    = parsed.args.numTokens.toString();

      if (!isInMarketJson(ancillary)) {
        unmatchedLogs++;
        continue;
      }
      matchedLogs++;

      if (!voteStats[ancillary]) {
        voteStats[ancillary] = { p1: 0n, p2: 0n, p3: 0n, p4: 0n };
      }

      const w = BigInt(weight);
      if (vote === '0')                         voteStats[ancillary].p1 += w;
      else if (vote === UMA_DECIMALS.toString())voteStats[ancillary].p2 += w;
      else if (vote === (UMA_DECIMALS / 2n).toString()) voteStats[ancillary].p3 += w;
      else                                      voteStats[ancillary].p4 += w;
    }
  }

  // Build final output, decoding each ancillaryData
  const output = {};
  for (const [anc, stats] of Object.entries(voteStats)) {
    const total = stats.p1 + stats.p2 + stats.p3 + stats.p4;

    // decode the market text
    const market = await decodeAncillary(anc);
    const marketDesc = market.q || market.description || '[unknown market]';

    output[anc] = {
      q: market.q,
      description: market.description,
      labels: market.labels,
      marketDesc,
      totalVotes: (total / UMA_DECIMALS).toString(),
      p1: (stats.p1 / UMA_DECIMALS).toString(),
      p2: (stats.p2 / UMA_DECIMALS).toString(),
      p3: (stats.p3 / UMA_DECIMALS).toString(),
      p4: (stats.p4 / UMA_DECIMALS).toString()
    };
  }

  fs.writeFileSync('voteStats.json', JSON.stringify(output, null, 2));
  console.log(`✅ voteStats.json updated (total ${totalLogs}, matched ${matchedLogs}, unmatched ${unmatchedLogs})`);
}

// run now, then every 5 minutes
fetchVoteStats();
setInterval(fetchVoteStats, 5 * 60 * 1000);
