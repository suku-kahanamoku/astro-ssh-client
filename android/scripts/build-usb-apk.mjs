import { execFileSync } from 'node:child_process';

const cwd = new URL('../', import.meta.url);
const env = { ...process.env, WORKSPACE_USB: '1' };
execFileSync('npx', ['expo', 'prebuild', '--platform', 'android', '--no-install'], { cwd, env, stdio: 'inherit' });
execFileSync('./gradlew', [':app:assembleRelease', '--max-workers=3', '-PreactNativeArchitectures=arm64-v8a,x86_64'], {
  cwd: new URL('android/', cwd), env, stdio: 'inherit',
});
