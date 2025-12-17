# UMA Discord Bot (v2)

A Discord bot that tracks UMA Voting Protocol events, specifically `VoteRevealed` events, and notifies channels/users when specific addresses vote or when any vote occurs.

## Features

- **Watchlist**: Track specific wallets and get notifications when they vote.
- **Global Watch**: Option to get notified for ALL votes.
- **Vote Stats**: View current vote tallies for active markets.
- **On-chain Data**: Fetches data directly from the UMA Voting contract.

## Prerequisites

- Node.js (v16+)
- A Discord Bot Token [Guide](https://discordjs.guide/preparations/setting-up-a-bot-application.html)
- An RPC provider URL (WebSocket required) for Ethereum/Polygon (wherever the voting contract is).
- UMA Voting Contract Address.

## Setup

1.  **Install Dependencies**
    ```bash
    npm install
    ```

2.  **Environment Variables**
    Copy `.env.example` to `.env`:
    ```bash
    cp .env.example .env
    ```
    Fill in your details in `.env`:
    - `DISCORD_TOKEN`: Your bot token.
    - `CLIENT_ID`: Your bot's client ID.
    - `UMA_RPC`: WebSocket URL (e.g., Infura/Alchemy wss://...).
    - `VOTING_CONTRACT`: Address of the UMA Voting contract.

3.  **Watchlist Configuration**
    Copy `watchlist.json.example` to `watchlist.json`:
    ```bash
    cp watchlist.json.example watchlist.json
    ```
    Edit `watchlist.json` to configure where notifications should go.
    
    Format:
    ```json
    "contexts": {
      "guild-GUILD_ID-channel-CHANNEL_ID": { ... }
    }
    ```
    Replace `GUILD_ID` and `CHANNEL_ID` with the actual IDs of the Discord server and channel where you want alerts.

4.  **Register Commands**
    Before running the bot, register the slash commands (`/watch`):
    ```bash
    npm run deploy
    ```

5.  **Run the Bot**
    ```bash
    npm start
    ```

## Usage

- `/watch add <address> [nickname]`: Add an address to the watchlist for the current channel.
- `/watch remove <address>`: Remove an address.
- `/watch list`: List watched addresses.
- `/watch stats`: Show current vote distribution.

## Directory Structure

- `commands/`: Slash command definitions.
- `utils/`: Helper functions for decoding UMA data and notifications.
- `bot.js`: Main entry point.
- `listener.js`: Handles blockchain event listening.

## License

MIT
