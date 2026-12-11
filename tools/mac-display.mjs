// macOS only: is the console screen locked, or the display asleep? WebKit (Playwright) on a locked Mac can't click
// anything (the html element intercepts every pointer event) and fails audio ("Failed to start the audio device"),
// so every test fails at its first tap (wiz-war-ib1h). Returns a reason string, or '' when fine or not on macOS.
import { execFileSync } from 'node:child_process';

const sh = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
  } catch {
    return '';
  }
};

export function displayProblem() {
  if (process.platform !== 'darwin') return '';
  if (/"CGSSessionScreenIsLocked"\s*=\s*(Yes|1|true)/.test(sh('ioreg', ['-n', 'Root', '-d1']))) return 'the screen is locked';
  const power = sh('ioreg', ['-r', '-d1', '-c', 'IODisplayWrangler']).match(/"CurrentPowerState"=(\d+)/);
  if (power && Number(power[1]) < 4) return 'the display is asleep';
  return '';
}
