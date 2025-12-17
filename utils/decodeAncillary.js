const fs = require('fs');
const path = require('path');
const { ethers } = require("ethers");

const bridgeABI = [
  "event PriceRequestBridged(address indexed requester, bytes32 identifier, uint256 time, bytes ancillaryData, bytes32 indexed childRequestId, bytes32 indexed parentRequestId)"
];

const CACHE_FILE = path.join(__dirname, 'bridgedQuestions.json');
let cache = {};

if (fs.existsSync(CACHE_FILE)) {
  try {
    cache = JSON.parse(fs.readFileSync(CACHE_FILE));
  } catch {
    cache = {};
  }
}

async function decodeAncillary(ancillaryData) {
  try {
    const decoded = Buffer.from(ancillaryData.slice(2), 'hex').toString('utf8');
    if (decoded.includes("q:")) {
      return parseQ(decoded);
    }

    // Try to detect bridge format
    const raw = decoded.trim();
    if (!raw.startsWith("ancillaryDataHash:")) return { raw, q: null, description: null, labels: {} };

    const parts = Object.fromEntries(raw.split(",").map(p => p.split(":")));

    const hash = "0x" + parts.ancillaryDataHash;
    const block = parseInt(parts.childBlockNumber);
    const chainId = parseInt(parts.childChainId);
    const oracle = "0x" + parts.childOracle;

    // ✅ CACHE CHECK
    if (cache[hash]) return cache[hash];

    const provider = getProvider(chainId);
    const contract = new ethers.Contract(oracle, bridgeABI, provider);

    const logs = await contract.queryFilter("PriceRequestBridged", block, block);
    for (const log of logs) {
      const parsed = contract.interface.parseLog(log);
      const match = ethers.utils.keccak256(parsed.args.ancillaryData);
      if (match === hash) {
        const questionText = Buffer.from(parsed.args.ancillaryData.slice(2), 'hex').toString('utf8');
        const final = parseQ(questionText);
        cache[hash] = final;
        fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
        return final;
      }
    }

    return { raw, q: null, description: null, labels: {} };
  } catch (err) {
    console.error("❌ Error decoding ancillaryData:", err);
    return { raw: ancillaryData, q: null, description: null, labels: {} };
  }
}

function parseQ(str) {
  const result = { raw: str, q: null, description: null, labels: {} };

  const matchQ = str.match(/q:\s*(.+?)(,|$)/);
  const matchDesc = str.match(/description:\s*(.+?)(,|$)/);

  if (matchQ) result.q = matchQ[1].trim();
  if (matchDesc) result.description = matchDesc[1].trim();

  // 📌 Label pattern for "p1 corresponds to X, p2 to Y..."
  const labelMatch = str.match(
    /Where\s+p1\s+corresponds\s+to\s+(.*?),\s*p2\s+to\s+(.*?)(?:,\s*p3\s+to\s+(.*?))?(?:,\s*p4\s+to\s+(.*?))?[\.\n]/i
  );

  if (labelMatch) {
    result.labels.p1 = labelMatch[1]?.trim();
    result.labels.p2 = labelMatch[2]?.trim();
    if (labelMatch[3]) result.labels.p3 = labelMatch[3].trim();
    if (labelMatch[4]) result.labels.p4 = labelMatch[4].trim();
  }

  return result;
}


function getProvider(chainId) {
  switch (chainId) {
    case 137: return new ethers.providers.JsonRpcProvider("https://polygon-rpc.com");
    case 1: return new ethers.providers.JsonRpcProvider("https://rpc.ankr.com/eth");
    case 8453: return new ethers.providers.JsonRpcProvider("https://rpc.ankr.com/base");
    case 5000: return new ethers.providers.JsonRpcProvider("https://rpc.mantlenetwork.io");
    default: throw new Error("Unsupported chainId: " + chainId);
  }
}

module.exports = decodeAncillary;
