// Independent interval matching on one anonymized recording per line.
import {createInterface} from 'node:readline';
import {analyzeEvents} from '../web/lib/event-review.mjs';
try {
  for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    const {metrics,details} = analyzeEvents(JSON.parse(line));
    const latencies = details[0].events.filter(e=>e.alarm!==null).map(e=>e.latency);
    const {events,alarms,matched,missed,falseAlarms,monitoredSeconds} = metrics;
    process.stdout.write(JSON.stringify({events,alarms,matched,missed,falseAlarms,latencies,monitoredSeconds})+'\n');
  }
} catch {
  process.stderr.write('Independent event check failed.\n');
  process.exitCode=1;
}
