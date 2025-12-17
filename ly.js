require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const { sendVoteNotification } = require('./utils/notifier');
const decodeAncillary = require('./utils/decodeAncillary');
const fetchMarketStats = require('./utils/fetchMarketStats');

const VOTING_CONTRACT = process.env.VOTING_CONTRACT;
const VOTE_REVEALED_TOPIC = '0x97fd2ce926defea5c438a5e8084209a81af5ad8539d8198af200a52e0b7b374c';

const watchlistPath = path.join(__dirname, 'watchlist.json');
const lastVotesPath = path.join(__dirname, 'lastVotes.json');

let provider;
let voting;
let clientRef;
const votingAbi = JSON.parse(process.env.VOTING_ABI_JSON);

// === MAIN HANDLER
async function handleLog(log) {
  console.log('📩 New log received:', log.transactionHash);

  const decoded = voting.interface.decodeEventLog('VoteRevealed', log.data, log.topics);
  const { voter, roundId, price, numTokens, ancillaryData } = decoded;
  const voterLower = voter.toLowerCase();
  console.log('🧪 Raw ancillaryData to decode:', ancillaryData);

  const market = await decodeAncillary(ancillaryData);
  const marketDesc = market.q || market.description || '[unknown market]';

  if (!market.q && !market.description) {
    console.log("⏳ Market decoding incomplete. Skipping this log.");
    return;
  }

  const powerBig = ethers.BigNumber.from(numTokens);
  const threshold = ethers.utils.parseUnits("10", 18);
  if (powerBig.lt(threshold)) {
    console.log(`⚠️ Skipping vote: Power (${ethers.utils.formatUnits(numTokens, 18)}) < 10 UMA`);
    return;
  }

  const formattedPower = ethers.utils.commify(
    ethers.utils.formatUnits(numTokens, 18).split('.')[0]
  );

  const voteStats = await fetchMarketStats(ancillaryData);

  console.log(`🧠 Decoded:\n- Voter: ${voterLower}\n- Round: ${roundId}\n- Price: ${price}\n- Power: ${formattedPower}\n- Market: ${marketDesc}`);

  let data = { contexts: {} };
  try {
    const raw = fs.readFileSync(watchlistPath, 'utf-8');
    data = JSON.parse(raw.trim() || '{"contexts":{}}');
  } catch (e) {
    console.warn('⚠️ watchlist.json missing or invalid.');
  }

  for (const [contextKey, context] of Object.entries(data.contexts)) {
    const isWatched = context.watchEveryone || voterLower in context.addresses;
    if (isWatched) {
      const nickname = context.addresses[voterLower] || null;
      await sendVoteNotification(clientRef, contextKey, {
        voter,
        roundId: roundId.toString(),
        vote: price.toString(),
        nickname,
        power: formattedPower,
        description: marketDesc,
        labels: market.labels || {},
        stats: voteStats
      });
    }
  }

  let last = {};
  try {
    if (fs.existsSync(lastVotesPath)) {
      last = JSON.parse(fs.readFileSync(lastVotesPath));
    }
  } catch (e) {
    console.warn('⚠️ Could not read lastVotes.json');
  }

  last[voterLower] = {
    vote: price.toString(),
    power: formattedPower,
    description: marketDesc,
    roundId: roundId.toString(),
    timestamp: Math.floor(Date.now() / 1000),
    labels: market.labels || {}
  };

  fs.writeFileSync(lastVotesPath, JSON.stringify(last, null, 2));
  console.log('✅ Vote saved to lastVotes.json');
}

// === LOG SUBSCRIPTION
function subscribeToLogs() {
  provider.on({
    address: VOTING_CONTRACT,
    topics: [VOTE_REVEALED_TOPIC]
  }, async (log) => {
    try {
      await handleLog(log);
    } catch (err) {
      if (err.code === 'NETWORK_ERROR') {
        console.error('🌐 NETWORK_ERROR during log handling. Restarting provider...');
        cleanupProvider();
        setTimeout(createProvider, 3000);
      } else {
        console.error('⚠️ Error processing log:', err);
      }
    }
  });
}

// === CLEANUP
function cleanupProvider() {
  try {
    provider.removeAllListeners();
    provider._websocket?.terminate?.();
  } catch (e) {
    console.warn('⚠️ Cleanup failed:', e.message);
  }
}

// === CREATE PROVIDER
function createProvider() {
  provider = new ethers.providers.WebSocketProvider(process.env.UMA_RPC);
  voting = new ethers.Contract(VOTING_CONTRACT, votingAbi, provider);

  provider._websocket.on('open', () => {
    console.log('✅ WebSocket connected');
    subscribeToLogs();
  });

  provider._websocket.on('close', () => {
    console.error('🔌 WebSocket disconnected. Retrying in 3s...');
    cleanupProvider();
    setTimeout(createProvider, 3000);
  });

  provider._websocket.on('error', err => {
    console.error('❌ WebSocket error:', err.message);
    provider._websocket.terminate();
  });
}

// === EXPORT MAIN HANDLER
module.exports = (client) => {
  console.log('🟢 Discord ready. Listening to UMA VoteRevealed logs via topic...');
  clientRef = client;
  createProvider();
};
