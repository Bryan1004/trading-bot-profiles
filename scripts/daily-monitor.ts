/**
 * Daily Monitor Trigger Script
 * To run: npx tsx scripts/daily-monitor.ts
 */
async function main() {
  const url = 'http://localhost:3000/api/cron/daily-monitor';
  console.log(`[Daily Monitor] Sending request to ${url}...`);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const json = await res.json();
    if (res.ok) {
      console.log('✅ Daily Monitor Triggered Successfully:', json);
    } else {
      console.error('❌ Failed to trigger Daily Monitor:', json);
      process.exit(1);
    }
  } catch (e: any) {
    console.error('❌ Daily Monitor Network error:', e.message);
    process.exit(1);
  }
}

main().catch(console.error);
