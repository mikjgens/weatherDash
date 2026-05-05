# permaDash

A retro-inspired, tactical dashboard for real-time Florida data, built on Node.js – all running in your terminal.

## What is permaDash?

This is a command-line dashboard that displays live information about:
- **Florida weather & alerts**
- **Airspace radar**
- **Seismic/earthquake activity**
- **Market news & asset prices**
- **Custom maps with city markers**
- **Music and sound effects**
- ...and more!

You interact with it using your keyboard, and it shows everything inside your terminal window. No web browser needed!

## How to Run It

### Option 1: Run Locally (macOS)

#### Requirements

- macOS (designed and tested for Mac)
- [Node.js](https://nodejs.org/) installed
- [VLC Media Player](https://www.videolan.org/vlc/) installed (for music features)

#### Installation & Setup

1. **Clone the Repository:**
   ```bash
   git clone https://github.com/mikjgens/permaDash.git
   cd permaDash
   ```

2. **Install Dependencies:**
   ```bash
   npm install
   ```

3. **Set Up Your Environment Variables:**
   Create a file named `.env` in your project's main folder (the same directory as `app.js`). This file stores your API credentials securely and is never uploaded to GitHub.
   
   Copy the example file and edit it:
   ```bash
   cp .env.example .env
   ```
   
   Then edit `.env` with your actual OpenSky credentials:
   ```
   OPENSKY_CLIENT_ID=your_actual_client_id_here
   OPENSKY_CLIENT_SECRET=your_actual_client_secret_here
   ```
   
   **How to get OpenSky credentials:**
   - Go to https://opensky-network.org/
   - Create a free account
   - Go to your account settings and find your API credentials
   
   **Important:** Never share your real `.env` file! It is already in `.gitignore`, which means Git automatically ignores it and will never upload it to GitHub or any public place.

4. **Start permaDash:**
   In your Terminal, from your project directory, run:
   ```bash
   npm start
   ```
   or
   ```bash
   node app.js
   ```

The dashboard will fill your terminal screen. Be patient while modules initialize – some live data feeds take a moment to connect.

---

### Option 2: Run in GitHub Codespaces (Browser-Based)

**Don't have Node.js installed? Want to try it right now in your browser?** Use GitHub Codespaces!

1. **Open the repository in Codespaces:**
   - Go to the GitHub repository page
   - Click the green **"Code"** button
   - Click the **"Codespaces"** tab
   - Click **"Create codespace on main"** (or your branch name)

2. **Wait for setup:**
   - Codespaces will automatically create a cloud development environment
   - It will run `npm install` automatically (defined in `.devcontainer/devcontainer.json`)
   - This takes about 1-2 minutes

3. **Set up your environment variables:**
   - In the Codespace terminal, copy the example file:
     ```bash
     cp .env.example .env
     ```
   - Edit the `.env` file with your OpenSky credentials (click the file in the Explorer sidebar to edit)

4. **Run the dashboard:**
   - Open the terminal in Codespaces (Ctrl+` or Terminal → New Terminal)
   - Run:
     ```bash
     npm start
     ```

5. **View the dashboard:**
   - The terminal-based dashboard will appear in the Codespaces terminal
   - Use your keyboard to interact with it (P, N, B, ESC, etc.)

**Note:** Codespaces gives you 60 hours of free usage per month for personal accounts. The dashboard runs in a full VS Code editor in your browser, complete with a terminal where you can see and interact with permaDash.

## Keyboard Controls

Once the dashboard is running, use these keyboard shortcuts to control permaDash:

- `[P]` Play or pause the current music track
- `[N]` Skip to the next track in your music folder
- `[R]` Play a random track from your music library
- `[B]` Play the full weather & coastal brief (voice synthesis with avatar animation)
- `[O]` Pause the current track (separate from play/pause)
- `[Esc]` or `[Ctrl+C]` or `[Q]` Quit and exit the dashboard

## Project Structure

Here's how the code is organized:

- `app.js` – Main entry point; initializes all modules and sets up the terminal grid layout

### /ui – All user interface modules that display data on screen:

- `alertsModule.js` – Florida weather alerts and warnings from NWS
- `avatarAnimationModule.js` – Animated companion avatar with signal visualizations
- `avatarTranscriptModule.js` – Live transcript display for voice briefings
- `clockModule.js` – 24-hour military time clock and sunrise/sunset data
- `floridaMap.js` – Retro heat map of Florida with city temperature probes
- `map.js` – Operational theater map with markers
- `marketModule.js` – Live cryptocurrency and global asset prices
- `radarModule.js` – Central Florida airspace radar (public OpenSky data)
- `radioModule.js` – VLC-based music player with playlist management
- `seismicModule.js` – Global earthquake and seismic activity (USGS data)
- `weatherVoiceModule.js` – Text-to-speech weather briefing system

### /core – Shared application logic:

- `store.js` – Central state management for map, markers, and active target

### /data – Geographic and reference data:

- `florida_geo.json` – GeoJSON polygon data for drawing Florida's outline

### /music – Your personal music library (MP3, WAV, MIDI files go here)

### /sfx – Sound effects:

- `welcomeAOL.mp3` – Startup dial-up sound
- `alertAOL.mp3` – Alert notification sound

### Root Files:

- `.env` – Your secret API keys (not uploaded to GitHub, automatically ignored)
- `.gitignore` – Tells Git which files to ignore (keeps secrets and clutter off GitHub)
- `package.json` – Project metadata and dependency list
- `package-lock.json` – Locked versions of all dependencies

## Features in Detail

### Weather & Alerts

The FL WARNING SIREN module pulls live alerts from the National Weather Service for Florida. It displays:

- Active threat count
- Severity levels (Extreme, Severe, Moderate, Minor)
- Time remaining for each alert
- Color-coded visual indicators

### Real-Time Airspace Radar

The CENTRAL FL AIRSPACE module connects to the OpenSky Network (public data, no authentication needed for this). It shows:

- Active aircraft in Central Florida's airspace
- Altitude, heading, speed, and vertical rate
- Aircraft callsign, origin, and status
- Real-time scanning with animated visualization

### Seismic Activity Monitor

The SEISMIC ACTIVITY module tracks earthquakes worldwide using USGS data. Features include:

- Global earthquake map with color-coded magnitude markers
- Top 3 most significant recent events
- Live ticker of major seismic events
- Automatic updates every 10 minutes

### Market Watch

The MARKET WATCH module displays six core global assets (Bitcoin, Ethereum, Solana, XRP, BNB, USDC) with:

- Current price in USD
- 24-hour percentage change (green for gains, red for losses)
- Trading volume and market cap
- 24-hour high
- Mechanical "split-flap" page-turning animation every 5 seconds
- Live news headlines ticker

### Temperature Heat Map

The FL THEATER module shows:

- Retro ASCII/Braille heat map of Florida's outline
- Temperature probes from 23 major Florida cities
- Color ramp from cold (blue) to hot (red)
- Live weather data pulled from Open-Meteo API every 10 minutes

### Voice Weather Briefing

Press `[B]` to hear a complete weather and coastal forecast:

- Main weather brief for Clermont, Florida (spoken by "Alex")
- West coast marine forecast for Gulf waters (spoken by "Samantha")
- East coast marine forecast for Atlantic waters (spoken by "Samantha")
- Real-time transcript display with animated avatar lip-sync
- Alert tone before briefing begins

### Secure Music Player

The RADIO (SECURE) module lets you play your own music library:

- Automatically scans the `/music` folder for MP3, WAV, and MIDI files
- Play, pause, skip, and random play controls
- Shows current, next, and upcoming track information
- Auto-advance to the next track when current finishes
- Live signal visualization (animated bars)
- Time display showing current position and total duration

## Data Sources & APIs

permaDash pulls live data from these free, public sources:

- NWS Alerts – National Weather Service (no API key required)
- Weather Data – Open-Meteo API (free weather forecast and current conditions)
- Marine Forecast – Open-Meteo Marine API (wave, wind, and swell data)
- Airspace Radar – OpenSky Network (public aircraft tracking, OpenSky credentials required)
- Seismic Data – USGS Earthquake Hazards Program (no API key required)
- Market Data – CoinGecko API (cryptocurrency and asset prices, no API key required)
- News Headlines – BBC World News RSS via RSS2JSON (no API key required)
- Sunrise/Sunset – Calculated from Open-Meteo weather API
- Text-to-Speech – macOS native `say` command (no external dependency)

## Customization

### Adding Your Own Music

Simply drop MP3, WAV, or MIDI files into the `/music` folder. permaDash will automatically scan and add them to the playlist. The file names appear in alphabetical order on the ticker.

### Changing Dashboard Layout

Edit the grid coordinates in `app.js` to reposition any module. The grid uses a 12×12 coordinate system. Each module's position is defined with:

```javascript
grid.set(row, column, height, width, moduleType, options)
```

### Changing Locations

Edit the latitude/longitude coordinates in these files to monitor different regions:

- `weatherVoiceModule.js` – Change `LAND_LAT`, `LAND_LON`, `WEST_COAST_LAT`, `WEST_COAST_LON`, `EAST_COAST_LAT`, `EAST_COAST_LON`
- `floridaMap.js` – Add or modify entries in the `CITIES` array
- `core/store.js` – Change the default hub and `activeTarget` coordinates

## Troubleshooting

- **Module not displaying data:** Check the Intel Feed log (bottom left) for error messages. Most errors indicate network connectivity issues or API rate limits. Wait a few seconds and the data usually loads.

- **VLC not found:** If the radio module fails, make sure VLC Media Player is installed on your Mac:
```bash
brew install --cask vlc
```

- **Weather brief not speaking:** Make sure your Mac's audio output is working and the volume is not muted. The `say` command uses macOS's built-in text-to-speech, which requires audio to be enabled.

- **API rate limits:** Some APIs have rate limits. If you see rate-limit errors, wait a few minutes before running permaDash again. Different data sources refresh on different schedules (weather every 10 minutes, alerts every 2 minutes, market data every 5 minutes, etc.).

## Can Others Use This Project?

Yes! Anyone with Node.js and macOS can clone this repository and run it. They'll need to:

- Clone the repo:
```bash
git clone https://github.com/mikjgens/permaDash.git
cd permaDash
```

- Install dependencies:
```bash
npm install
```

- Copy the example environment file and add their own OpenSky credentials:
```bash
cp .env.example .env
```
Then edit `.env` with their actual credentials.

- Run:
```bash
npm start
```

The `.gitignore` file ensures that no one's secrets (`.env` files) are ever committed to GitHub or shared publicly.

### Try It Right Now in Your Browser!

Don't want to install anything? Click the **"Code"** button on the GitHub repo, go to the **Codespaces** tab, and click **"Create codespace"**. GitHub will spin up a complete development environment in your browser where you can run permaDash instantly! See the "Option 2: Run in GitHub Codespaces" section above for detailed instructions. 

If you want to contribute fixes, features, or improvements, feel free to open issues or submit pull requests!

## License

This project is maintained by Mikel Jorgensen (@mikjgens). Feel free to fork, modify, and learn from the code.

permaDash: Real-time tactical intelligence, right in your terminal.
