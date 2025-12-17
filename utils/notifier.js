const { EmbedBuilder } = require('discord.js');

function parseContextKey(key, client) {
  if (key.startsWith('dm-')) {
    const userId = key.split('-')[1];
    return client.users.fetch(userId);
  }

  const parts = key.split('-');
  const guildId = parts[1];
  const channelId = parts[3];

  return client.guilds.fetch(guildId)
    .then(guild => guild.channels.fetch(channelId));
}

function formatVote(price, labels = {}) {
  const str = price.toString();

  if (str === '0') return `🟥 p1 (${labels.p1 || 'p1'})`;
  if (str === '1000000000000000000') return `🟩 p2 (${labels.p2 || 'p2'})`;
  if (str === '500000000000000000') return `🟨 p3 (${labels.p3 || 'p3'})`;
  if (str === '-57896044618658097711785492504343953926634992332820282019728792003956564819968')
    return `🌀 p4 (${labels.p4 || 'Too early'})`;

  return `📊 Raw: ${str}`;
}

function formatPower(tokens) {
  // tokens is now the full wei string, e.g. "509000000000000000000"
  let raw;
  try {
    raw = BigInt(tokens);
  } catch {
    return '0 UMA';
  }
  const wholeUma = raw / 10n**18n;
  return `${wholeUma.toLocaleString()} UMA`;
}



function formatStats(stats, labels = {}) {
  const percent = (x, total) =>
    total > 0 ? `${((x / total) * 100).toFixed(1)}%` : '0.0%';

  const options = [
    { key: 'p1', emoji: '🟥', label: labels.p1 || 'p1', value: stats.p1 },
    { key: 'p2', emoji: '🟩', label: labels.p2 || 'p2', value: stats.p2 },
    { key: 'p3', emoji: '🟨', label: labels.p3 || 'p3', value: stats.p3 },
    { key: 'p4', emoji: '🌀', label: labels.p4 || 'p4', value: stats.p4 }
  ];

  const maxValue = Math.max(...options.map(opt => opt.value));

  const lines = options
    .filter(opt => opt.value > 0)
    .map(opt => {
      const percentText = percent(opt.value, stats.total);
      const line = `${opt.emoji} ${opt.label}: ${opt.value.toLocaleString()} (${percentText})`;
      return opt.value === maxValue ? `**${line}**` : line;
    });

  lines.push(`🧮 Total: ${stats.total.toLocaleString()}`);
  return lines.join('\n');
}

/**
 * @param {import('discord.js').Client} client
 * @param {string} contextKey
 * @param {object} options
 * @param {string} options.voter
 * @param {string|number} options.roundId
 * @param {string|number} options.vote
 * @param {string} options.nickname
 * @param {string|number} options.power
 * @param {string} options.description
 * @param {object} [options.labels]
 * @param {{ total: number, p1: number, p2: number, p3: number, p4: number }} [options.stats]
 */
async function sendVoteNotification(
  client,
  contextKey,
  { voter, roundId, vote, nickname, power, description, labels = {}, stats = null }
) {
  const target = await parseContextKey(contextKey, client);

  const embed = new EmbedBuilder()
    .setTitle('📢 UMA Vote Revealed')
    .setDescription(description)
    .addFields(
      { name: 'Voter', value: nickname || voter },
      { name: 'Vote',  value: formatVote(vote, labels),  inline: true },
      { name: 'Power', value: formatPower(power),       inline: true },
      { name: 'Round', value: roundId.toString(),       inline: true }
    )
    .setColor(0x00ff99)
    .setTimestamp();

  if (stats) {
    embed.addFields({
      name: '📊 Vote Stats',
      value: formatStats(stats, labels)
    });
  }

  try {
    await target.send({ embeds: [embed] });
  } catch (err) {
    console.error(`❌ Failed to send alert to ${contextKey}:`, err.message);
  }
}

module.exports = { sendVoteNotification };
