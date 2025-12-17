require('dotenv').config();
const { ethers } = require('ethers');
const fs = require('fs');
const path = require('path');

// === ENV & CONTRACT SETUP ===
const INFURA_URL = process.env.INFURA_URL;
const ABI = JSON.parse(process.env.VOTING_ABI_JSON);
const CONTRACT_ADDRESS = '0x004395edb43EFca9885CEdad51EC9fAf93Bd34ac';

const provider = new ethers.providers.JsonRpcProvider(INFURA_URL);
const iface = new ethers.utils.Interface(ABI);

async function fetchPendingRequests() {
  const now = new Date().toISOString();
  console.log(`\n[${now}] 🚀 Starting fetchPendingRequests()`);
  try {
    console.log(`→ Encoding call to getPendingRequests()`);
    const data = iface.encodeFunctionData('getPendingRequests');

    console.log(`→ Calling contract at ${CONTRACT_ADDRESS}`);
    const raw = await provider.call({ to: CONTRACT_ADDRESS, data });
    console.log(`→ Raw response: ${raw}`);

    console.log(`→ Decoding response...`);
    const decoded = iface.decodeFunctionResult('getPendingRequests', raw);
    const pendingRequests = decoded[0];
    console.log(`→ Got ${pendingRequests.length} pending request(s)`);

    if (pendingRequests.length === 0) {
      console.log(`⚠️ No pending requests found. Exiting.`);
      return;
    }

    // Build the ancillaryData array
    const allAncillary = pendingRequests.map((entry, idx) => {
      const rawAnc = entry[5];
      console.log(`\n  • Entry #${idx}: ancillaryData field =`, rawAnc);

      // If it's already a hex string, use it
      if (typeof rawAnc === 'string' && rawAnc.startsWith('0x')) {
        console.log(`    – Detected hex string, using as-is`);
        return rawAnc;
      }

      // If it's a BigNumber, convert to hex (unlikely for this field)
      if (ethers.BigNumber.isBigNumber(rawAnc)) {
        const hex = rawAnc.toHexString();
        console.log(`    – BigNumber detected, hexlify to ${hex}`);
        return hex;
      }

      // Otherwise assume it's Uint8Array/Buffer and hexlify
      const bytes = Array.isArray(rawAnc) || rawAnc instanceof Uint8Array
        ? rawAnc
        : Buffer.from(rawAnc);
      const hex = '0x' + Buffer.from(bytes).toString('hex');
      console.log(`    – Buffer/bytes detected, converted to ${hex}`);
      return hex;
    });

    const filePath = path.join(__dirname, 'market.json');
    console.log(`\n→ Writing ${allAncillary.length} entries to ${filePath}`);
    fs.writeFileSync(filePath, JSON.stringify(allAncillary, null, 2));
    console.log(`✅ Saved ancillaryData array to market.json`);
  } catch (err) {
    console.error(`❌ Error in fetchPendingRequests():`, err);
    console.error(err.stack);
  }
}

function msUntilNextUtcPlus1Midnight() {
  const now = new Date();
  const target = new Date(now.toISOString());
  target.setUTCHours(23, 0, 0, 0); // 23:00 UTC = midnight CET
  if (now > target) target.setUTCDate(target.getUTCDate() + 1);
  return target.getTime() - now.getTime();
}

// Run immediately, then schedule
fetchPendingRequests();

const delay = msUntilNextUtcPlus1Midnight();
console.log(`⏰ Next run in ${Math.round(delay/1000/60)} minutes at UTC+1 midnight.`);
setTimeout(() => {
  fetchPendingRequests();
  setInterval(fetchPendingRequests, 24 * 60 * 60 * 1000);
}, delay);
