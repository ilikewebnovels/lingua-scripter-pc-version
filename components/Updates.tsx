import { useEffect, useState } from 'react';

export default function Updates() {
  const [label, setLabel] = useState('Check for updates');
  const [busy, setBusy] = useState(false);
  async function check(manual: boolean) {
    setBusy(true);
    if (manual) setLabel('Checking for updates…');
    try {
      const response = await fetch('/api/update', {method: 'POST'});
      if (!response.ok) throw Error();
      const {current, version, failed} = await response.json();
      setLabel(version ? `v${version} ready · Installs on close` : failed ? 'Update failed · Retry' :
        `v${current} · ${manual ? 'Up to date' : 'Check for updates'}`);
    } catch { setLabel(manual ? 'Update check failed · Retry' : 'Check for updates'); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!window.ipc) return;
    void check(false);
    const timer = setInterval(() => void check(false), 6 * 3600000);
    return () => clearInterval(timer);
  }, []);
  return <button className="text-xs text-[var(--text-secondary)] hover:underline" disabled={busy}
    title="Check GitHub for updates. Verified updates install when you close the app." onClick={() => void check(true)}>{label}</button>;
}
