require("dotenv").config({ quiet: true });
const axios = require("axios");
const fs = require("fs");

const MIN_VOLUME = 50000000;
const BATCH_SIZE = 10;

// ==============================
// Load ticker
// ==============================
function loadTickers() {
  const raw = fs.readFileSync("idx_tickers.txt", "utf-8");
  return raw.split("\n").map(t => t.trim()).filter(Boolean);
}

// ==============================
// Fetch Yahoo Finance
// ==============================
async function getStockData(symbol) {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}.JK?range=1mo&interval=1d`;
    const response = await axios.get(url);

    const result = response.data.chart.result?.[0];
    if (!result) return null;

    const timestamps = result.timestamp;
    const quotes = result.indicators.quote[0];

    return timestamps.map((time, i) => ({
      date: new Date(time * 1000),
      open: quotes.open[i],
      close: quotes.close[i],
      volume: quotes.volume[i],
    })).filter(d => d.close !== null);

  } catch {
    return null;
  }
}

// ==============================
// Screening Rules
// ==============================
function screenStock(symbol, data) {
  if (!data || data.length < 6) return null;

  data.sort((a, b) => a.date - b.date);

  const today = data[data.length - 1];
  const yesterday = data[data.length - 2];

  const close = Number(today.close);
  const open = Number(today.open);
  const volume = Number(today.volume);
  const prevClose = Number(yesterday.close);
  const prevVolume = Number(yesterday.volume);

  const last5 = data.slice(-5);
  const ma5 =
    last5.reduce((sum, d) => sum + Number(d.close), 0) / 5;

  const rule1 = close >= ma5;
  const rule2 = close >= prevClose * 1.05;
  const rule3 = close >= open;
  const rule4 = volume >= prevVolume * 0.2;
  const rule5 = volume > MIN_VOLUME;

  if (rule1 && rule2 && rule3 && rule4 && rule5) {
    return {
      Symbol: symbol,
      Price: close,
      MA5: Number(ma5.toFixed(2)),
      PrevPrice: prevClose,
      Open: open,
      Volume: volume,
      PrevVolume: prevVolume,
      Gain: Number(((close - prevClose) / prevClose * 100).toFixed(2))
    };
  }

  return null;
}

// ==============================
// Telegram Sender
// ==============================
async function sendToTelegram(message) {
  const token = process.env.TELEGRAM_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    console.log("Telegram token/chat id belum diisi.");
    return;
  }

  const url = `https://api.telegram.org/bot${token}/sendMessage`;

  try {
    await axios.post(url, {
      chat_id: chatId,
      text: message,
      parse_mode: "HTML"
    });
    console.log("Telegram message sent ✅");
  } catch (error) {
    console.log("Error kirim Telegram:", error.message);
  }
}

// ==============================
// Batch processor
// ==============================
async function processBatch(symbols, results) {
  const promises = symbols.map(async symbol => {
    const data = await getStockData(symbol);
    const screened = screenStock(symbol, data);
    if (screened) results.push(screened);
  });

  await Promise.all(promises);
}

// ==============================
// MAIN
// ==============================
async function run() {
  console.log("=== FULL IDX SCANNER ===");
  console.log("Date:", new Date().toLocaleDateString());
  console.log("--------------------------------");

  const symbols = loadTickers();
  console.log("Total ticker:", symbols.length);

  const results = [];

  for (let i = 0; i < symbols.length; i += BATCH_SIZE) {
    const batch = symbols.slice(i, i + BATCH_SIZE);
    await processBatch(batch, results);
  }

  results.sort((a, b) => b.Volume - a.Volume);

  console.table(results);

  let message = `<b>📊 IHSG Screener Result</b>\n`;
  message += `Date: ${new Date().toLocaleDateString()}\n\n`;

  if (results.length === 0) {
    message += "No stocks matched criteria.";
  } else {
    results.forEach(stock => {
      message += `<b>${stock.Symbol}</b> (+${stock.Gain}%)\n`;
      message += `Price: ${stock.Price}\n`;
      message += `MA5: ${stock.MA5}\n`;
      message += `Volume: ${stock.Volume}\n\n`;
    });
  }

  await sendToTelegram(message);

  console.log("Done ✅");
}

// ==============================
// AUTO LOOP SETIAP 15 MENIT
// ==============================

async function start() {
  await run(); // langsung jalan pertama kali

  setInterval(async () => {
    console.log("\n⏳ Running scheduled scan...");
    await run();
  },0 * 60 * 1000); // 5 menit
}

start();
