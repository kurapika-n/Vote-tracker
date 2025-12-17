require('dotenv').config();
const fs        = require('fs');
const path      = require('path');
const { ethers }= require('ethers');
const { sendVoteNotification } = require('./utils/notifier');
const decodeAncillary          = require('./utils/decodeAncillary');
const fetchMarketStats         = require('./utils/fetchMarketStats');

const VOTING_CONTRACT     = process.env.VOTING_CONTRACT;
const VOTE_REVEALED_TOPIC = '0x97fd2ce926defea5c438a5e8084209a81af5ad8539d8198af200a52e0b7b374c';

const watchlistPath = path.join(__dirname, 'watchlist.json');
const lastVotesPath = path.join(__dirname, 'lastVotes.json');

let provider, voting, clientRef;
const votingAbi = JSON.parse(process.env.VOTING_ABI_JSON);

async function handleLog(log) {
  console.log('📩 New log received:', log.transactionHash);

  // Decode the VoteRevealed event
  const decoded    = voting.interface.decodeEventLog('VoteRevealed', log.data, log.topics);
  const { voter, roundId, price, numTokens, ancillaryData } = decoded;
  const voterLower = voter.toLowerCase();

  // Keep the full wei string so we can convert it later
  const rawPower = numTokens.toString(); // e.g. "509000000000000000000"

  // Filter out tiny votes (<100000 UMA)
  const powerBig  = ethers.BigNumber.from(numTokens);
  const threshold = ethers.utils.parseUnits("100000", 18);
  if (powerBig.lt(threshold)) {
    console.log(`⚠️ Skipping vote: Power (${ethers.utils.formatUnits(numTokens, 18)}) < 10 UMA`);
    return;
  }

  // Also format a human‐friendly version for local storage
  const formattedPower = ethers.utils.commify(
    ethers.utils.formatUnits(numTokens, 18).split('.')[0]
  );

  // Decode market info
  const market     = await decodeAncillary(ancillaryData);
  const marketDesc = market.q || market.description || '[unknown market]';

  // Fetch current vote‐stats for this market
  const voteStats  = await fetchMarketStats(ancillaryData);

  console.log(`🧠 Decoded:
    - Voter: ${voterLower}
    - Round: ${roundId}
    - Price: ${price.toString()}
    - Power: ${formattedPower} UMA
    - Market: ${marketDesc}
  `);

  // Load watchlist.json
  let watchData = { contexts: {} };
  try {
    watchData = JSON.parse(fs.readFileSync(watchlistPath, 'utf-8'));
  } catch (e) {
    console.warn('⚠️ watchlist.json missing or invalid; using empty watchlist.');
  }

  // Notify each context if they care about this voter
  for (const [contextKey, context] of Object.entries(watchData.contexts)) {
    const isWatched = context.watchEveryone || (voterLower in context.addresses);
    if (!isWatched) continue;

    const nickname = context.addresses[voterLower] || null;
    await sendVoteNotification(clientRef, contextKey, {
      voter,
      roundId: roundId.toString(),
      vote:    price.toString(),
      nickname,
      power:   rawPower,      // Pass the full wei string
      description: marketDesc,
      labels:     market.labels || {},
      stats:      voteStats
    });
  }

  // Update lastVotes.json
  let last = {};
  try {
    if (fs.existsSync(lastVotesPath)) {
      last = JSON.parse(fs.readFileSync(lastVotesPath, 'utf-8'));
    }
  } catch (e) {
    console.warn('⚠️ Could not read lastVotes.json; creating new.');
  }

  last[voterLower] = {
    vote:        price.toString(),
    power:       formattedPower,  // human form here
    description: marketDesc,
    roundId:     roundId.toString(),
    timestamp:   Math.floor(Date.now() / 1000),
    labels:      market.labels || {}
  };
  fs.writeFileSync(lastVotesPath, JSON.stringify(last, null, 2));
  console.log('✅ Vote saved to lastVotes.json');
}

// Subscribe to logs over WebSocket
function subscribeToLogs() {
  provider.on({
    address: VOTING_CONTRACT,
    topics:  [VOTE_REVEALED_TOPIC]
  }, async (log) => {
    try {
      await handleLog(log);
    } catch (err) {
      console.error('⚠️ Error processing log:', err);
    }
  });
}

// Clean up old listeners
function cleanupProvider() {
  try {
    provider.removeAllListeners();
    provider._websocket?.terminate?.();
  } catch (e) {
    console.warn('⚠️ Cleanup failed:', e.message);
  }
}

// Create and manage the WebSocket provider
function createProvider() {
  provider = new ethers.providers.WebSocketProvider(process.env.UMA_RPC);
  voting   = new ethers.Contract(VOTING_CONTRACT, votingAbi, provider);

  provider._websocket.on('open', () => {
    console.log('✅ WebSocket connected');
    subscribeToLogs();
  });

  provider._websocket.on('close', () => {
    console.error('🔌 WebSocket disconnected. Reconnecting in 3s...');
    cleanupProvider();
    setTimeout(createProvider, 3000);
  });

  provider._websocket.on('error', err => {
    console.error('❌ WebSocket error:', err.message);
    provider._websocket.terminate();
  });
}

// Export your entry point
module.exports = (client) => {
  console.log('🟢 Discord ready. Listening for UMA VoteRevealed events…');
  clientRef = client;
  createProvider();
};
