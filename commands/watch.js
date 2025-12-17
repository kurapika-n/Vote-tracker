const { SlashCommandBuilder } = require('discord.js');
const fs   = require('fs');
const path = require('path');
const Web3 = require('web3').default;
const { getContextKey } = require('../utils/context');
const decodeAncillary   = require('../utils/decodeAncillary');

const watchlistPath = path.join(__dirname, '..', 'watchlist.json');
const lastPath      = path.join(__dirname, '..', 'lastVotes.json');
const statsPath     = path.join(__dirname, '..', 'voteStats.json');

const web3                = new Web3(process.env.UMA_RPC);
const VOTING_CONTRACT     = process.env.VOTING_CONTRACT;
const VOTE_REVEALED_TOPIC = '0x97fd2ce926defea5c438a5e8084209a81af5ad8539d8198af200a52e0b7b374c';

function formatVote(price, labels = {}) {
  const str = price.toString();
  if (str === '0')    return `🟥 ${labels.p1 || 'p1'}`;
  if (str === '1000000000000000000') return `🟩 ${labels.p2 || 'p2'}`;
  if (str === '500000000000000000')  return `🟨 ${labels.p3 || 'p3'}`;
  if (str === '-57896044618658097711785492504343953926634992332820282019728792003956564819968')
    return `🌀 ${labels.p4 || 'Too early'}`;
  return `📊 Raw: ${str}`;
}

function formatPower(power) {
  const raw = BigInt(power);
  const uma = raw / BigInt(1e18);
  return `${uma.toLocaleString()} UMA`;
}

function timeAgo(unixTime) {
  const seconds = Math.floor(Date.now() / 1000) - unixTime;
  if (seconds < 60)    return `${seconds}s ago`;
  if (seconds < 3600)  return `${Math.floor(seconds/60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds/3600)}h ago`;
  return `${Math.floor(seconds/86400)}d ago`;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('watch')
    .setDescription('Manage your UMA vote watchlist')
    // ... your subcommands here ...
    .addSubcommand(sub =>
      sub.setName('stats')
         .setDescription('Show current vote tallies for all markets')),
  
  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    // ─── /watch stats ────────────────────────────────────────────────────────────
if (sub === 'stats') {
  // 1) Load stats
  let allStats;
  try {
    allStats = JSON.parse(fs.readFileSync(statsPath, 'utf-8'));
  } catch (err) {
    return interaction.reply({ content: `❌ Couldn’t load voteStats.json: ${err.message}`, ephemeral: true });
  }

  const blocks = Object.values(allStats).map(entry => {
    const title = entry.marketDesc;
    const total = Number(entry.totalVotes);
    const labels = entry.labels || {};
    const counts = {
      p1: Number(entry.p1),
      p2: Number(entry.p2),
      p3: Number(entry.p3),
      p4: Number(entry.p4),
    };
    const pct = n => total > 0 ? `(${((n/total)*100).toFixed(1)}%)` : '(0.0%)';

    return [
      `**${title}**`,
      `🟥 ${labels.p1||'p1'}: ${counts.p1.toLocaleString()} ${pct(counts.p1)}`,
      `🟩 ${labels.p2||'p2'}: ${counts.p2.toLocaleString()} ${pct(counts.p2)}`,
      `🟨 ${labels.p3||'p3'}: ${counts.p3.toLocaleString()} ${pct(counts.p3)}`,
      `🌀 ${labels.p4||'p4'}: ${counts.p4.toLocaleString()} ${pct(counts.p4)}`,
      `🧮 Total: ${total.toLocaleString()}`
    ].join('\n');
  });

  if (!blocks.length) {
    return interaction.reply({ content: 'ℹ️ No vote stats to display.', ephemeral: true });
  }

  // 2) Publicly defer
  await interaction.deferReply();

  // 3) Header
  await interaction.editReply('📊 **Current Vote Totals**:');

  // 4) Public follow‑ups for each block
  for (const block of blocks) {
    await interaction.followUp({ content: block });
  }

  return;
}


    // ─── all other subcommands ──────────────────────────────────────────────────
    // defer once ephemerally for add/remove/rename/etc.
    await interaction.deferReply({ ephemeral: true });
    const contextKey = getContextKey(interaction);
    const reply      = msg => interaction.editReply({ content: msg, ephemeral: true });

    // load or init watchlist
    let data = { contexts: {} };
    try {
      const raw = fs.readFileSync(watchlistPath, 'utf-8').trim() || '{"contexts":{}}';
      data = JSON.parse(raw);
    } catch {}
    const ctx = data.contexts[contextKey] ??= { watchEveryone: false, addresses: {} };

    // ─── add ───────────────────────────────
    if (sub === 'add') {
      const address  = interaction.options.getString('address').toLowerCase();
      const nickname = interaction.options.getString('nickname') || '';
      ctx.addresses[address] = nickname;
      fs.writeFileSync(watchlistPath, JSON.stringify(data, null, 2));
      return reply(`✅ Added \`${address}\`${nickname ? ` as **${nickname}**` : ''}.`);
    }

    // ─── remove ────────────────────────────
    if (sub === 'remove') {
      const query = interaction.options.getString('query').toLowerCase();
      const match = Object.entries(ctx.addresses).find(([addr, name]) =>
        addr === query || (name && name.toLowerCase() === query)
      );
      if (!match) return reply('❌ No match found.');
      delete ctx.addresses[match[0]];
      fs.writeFileSync(watchlistPath, JSON.stringify(data, null, 2));
      return reply(`🗑️ Removed \`${match[0]}\`.`);
    }

    // ─── rename ────────────────────────────
    if (sub === 'rename') {
      const oldQ = interaction.options.getString('old').toLowerCase();
      const newN = interaction.options.getString('new');
      const match = Object.entries(ctx.addresses).find(([addr, name]) =>
        addr === oldQ || (name && name.toLowerCase() === oldQ)
      );
      if (!match) return reply('❌ No match found.');
      ctx.addresses[match[0]] = newN;
      fs.writeFileSync(watchlistPath, JSON.stringify(data, null, 2));
      return reply(`✏️ Renamed \`${match[0]}\` to **${newN}**.`);
    }

    // ─── enable-all ───────────────────────
    if (sub === 'enable-all') {
      ctx.watchEveryone = true;
      fs.writeFileSync(watchlistPath, JSON.stringify(data, null, 2));
      return reply('👁️ Now watching all vote reveals.');
    }

    // ─── disable-all ──────────────────────
    if (sub === 'disable-all') {
      ctx.watchEveryone = false;
      fs.writeFileSync(watchlistPath, JSON.stringify(data, null, 2));
      return reply('🚫 Watching manual only.');
    }

    // ─── list ─────────────────────────────
    if (sub === 'list') {
      const lines = Object.entries(ctx.addresses).map(([addr, name]) =>
        `- \`${addr}\`${name ? ` (**${name}**)` : ''}`
      );
      return reply(`📋 Watchlist (${ctx.watchEveryone ? 'All' : 'Manual'}):\n` +
                   (lines.length ? lines.join('\n') : '_Empty_'));
    }

    // ─── last ─────────────────────────────
    if (sub === 'last') {
      const query = interaction.options.getString('query').toLowerCase();
      const match = Object.entries(ctx.addresses).find(([addr, name]) =>
        addr === query || (name && name.toLowerCase() === query)
      );
      const addr     = match ? match[0] : query;
      const nickname = match ? ctx.addresses[addr] : null;

      // try local cache
      let last = {};
      try { last = JSON.parse(fs.readFileSync(lastPath, 'utf-8').trim() || '{}'); } catch {}
      if (last[addr]) {
        const v = last[addr];
        return reply(
          `📬 Last for \`${addr}\`:\n` +
          `> **Market**: ${v.description}\n` +
          `> **Vote**: ${formatVote(v.vote)}\n` +
          `> **Power**: ${formatPower(v.power)}\n` +
          `> **Round**: ${v.roundId}\n` +
          `> ⏱️ Revealed: ${timeAgo(v.timestamp)}`
        );
      }

      // on‑chain fallback
      try {
        const topic1 = '0x' + addr.replace(/^0x/, '').padStart(64,'0');
        const logs = await web3.eth.getPastLogs({
          address: VOTING_CONTRACT,
          fromBlock: 0, toBlock: 'latest',
          topics: [VOTE_REVEALED_TOPIC, topic1]
        });
        if (!logs.length) return reply(`ℹ️ No on-chain reveal for \`${addr}\`.`);

        const latest = logs.pop();
        const d = web3.eth.abi.decodeLog([
          { type:'address', name:'voter',    indexed:true },
          { type:'address', name:'caller',   indexed:true },
          { type:'uint32',  name:'roundId' },
          { type:'bytes32', name:'identifier',indexed:true },
          { type:'uint256', name:'time' },
          { type:'bytes',   name:'ancillaryData' },
          { type:'int256',  name:'price' },
          { type:'uint128', name:'numTokens'}
        ], latest.data, latest.topics.slice(1));

        const meta   = decodeAncillary(d.ancillaryData);
        const desc   = meta.q || meta.description || '[unknown]';
        const labels = meta.labels || {};

        return reply(
          `📬 On-chain for ${nickname?`**${nickname}**`:`\`${addr}\``}:\n` +
          `> **Market**: ${desc}\n` +
          `> **Vote**: ${formatVote(d.price, labels)}\n` +
          `> **Power**: ${formatPower(d.numTokens)}\n` +
          `> **Round**: ${d.roundId}\n` +
          `> ⏱️ Revealed (on-chain)`
        );
      } catch (err) {
        console.error('Fallback failed:', err);
        return reply('❌ On-chain check failed.');
      }
    }
  }
};
