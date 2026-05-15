const http = require('http');

const MONITOR_URL = 'http://localhost:3000/api/monitor';
const POS_WATCH_URL = 'http://localhost:3000/api/position-watch';
const INTERVAL = 30000; // 每 30 秒检查一次

function check() {
  console.log('[Heartbeat] Checking strategy at ' + new Date().toLocaleString());
  http.get(MONITOR_URL, (res) => {
    let data = '';
    res.on('data', (chunk) => { data += chunk; });
    res.on('end', () => {
      try {
        const json = JSON.parse(data);
        console.log('[Heartbeat] Status:', json.status, '| Msg:', json.message || 'ok');
      } catch (e) {
        console.log('[Heartbeat] Error parsing response');
      }
    });
  }).on('error', (err) => {
    console.log('[Heartbeat] Request failed (Server might be down):', err.message);
  });

  // Also watch for position closures (SL/TP triggered by exchange)
  http.get(POS_WATCH_URL, (res) => {
    let data = '';
    res.on('data', (chunk) => { data += chunk; });
    res.on('end', () => {
      try {
        const json = JSON.parse(data);
        if (json.closures) {
          console.log('[PositionWatch]', json.closures.join(', '));
        }
      } catch (e) {
        console.log('[PositionWatch] Parse error');
      }
    });
  }).on('error', (err) => {
    console.log('[PositionWatch] Request failed:', err.message);
  });
}

console.log('--- Trading Bot Server-side Heartbeat Started ---');
console.log('Polling:', MONITOR_URL);
console.log('Position Watch:', POS_WATCH_URL);
setInterval(check, INTERVAL);
check();
