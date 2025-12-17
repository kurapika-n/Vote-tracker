function getContextKey(interaction) {
  if (interaction.guildId && interaction.channelId) {
    return `guild-${interaction.guildId}-channel-${interaction.channelId}`;
  }
  return `dm-${interaction.user.id}`;
}

module.exports = { getContextKey };
