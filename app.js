/* VIA NFC Logger - v0 demo (PWA)
 * - All data is stored locally (localStorage).
 * - Web NFC requires Chrome on Android + HTTPS/localhost + user gesture.  https://developer.chrome.com/docs/capabilities/nfc
 * - Web Share API lets us share CSV files to Gmail/WhatsApp.  https://developer.mozilla.org/en-US/docs/Web/API/Web_Share_API
 */

// ===== PWA install prompt handling =====
let deferredPrompt;
const installBtn = document.getElementById('installBtn');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.classList.remove('hidden');
});
installBtn?.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.classList.add('hidden');
});

// ===== Storage helpers (localStorage) =====
const KEYS = {
  SCANS: 'nfc_scans_v1',
  SETTINGS: 'nfc_settings_v1'
};

function loadScans() {
  try { return JSON.parse(localStorage.getItem(KEYS.SCANS) || '[]'); } catch { return []; }
}
function saveScans(scans) { localStorage.setItem(KEYS.SCANS, JSON.stringify(scans)); }
function addScan(record) {
  const scans = loadScans();
  scans.push(record);
  saveScans(scans);
}

function loadSettings() {
  const defaults = { emailTo: '', sendTime: '07:00', expectedTags: [] };
  try {
    const obj = JSON.parse(localStorage.getItem(KEYS.SETTINGS) || '{}');
    return { ...defaults, ...obj };
  } catch { return defaults; }
}
function saveSettings(obj) { localStorage.setItem(KEYS.SETTINGS, JSON.stringify(obj)); }
// --- Tag Names (UID -> Friendly Name) ---
const KEYS = {
  SCANS: 'nfc_scans_v1',
  SETTINGS: 'nfc_settings_v1',
  NAMES: 'nfc_names_v1'           // <--- add this key
};

function loadNames() {
  try { return JSON.parse(localStorage.getItem(KEYS.NAMES) || '{}'); } catch { return {}; }
}
function saveNames(map) { localStorage.setItem(KEYS.NAMES, JSON.stringify(map)); }
function getName(uid) { return loadNames()[uid] || ''; }
function setName(uid, name) {
  const map = loadNames();
  if (name) map[uid] = name; else delete map[uid];
  saveNames(map);
}

// ===== Date helpers =====
function toLocalISO(d) {
  const tzOffsetMs = d.getTimezoneOffset() * 60000;
  return new Date(d - tzOffsetMs).toISOString().slice(0,19); // yyyy-mm-ddTHH:MM:SS
}
function todayRange() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { start, end };
}
function isToday(ts) {
  const { start, end } = todayRange();
  const d = new Date(ts);
  return d >= start && d < end;
}

// ===== UI wiring =====
const scanBtn = document.getElementById('scanBtn');
const exportBtn = document.getElementById('exportBtn');
const shareBtn = document.getElementById('shareBtn');
const clearTodayBtn = document.getElementById('clearTodayBtn');
const scanList = document.getElementById('scanList');
const nfcStatus = document.getElementById('nfcStatus');
const todayStats = document.getElementById('todayStats');

const emailToEl = document.getElementById('emailTo');
const sendTimeEl = document.getElementById('sendTime');
const expectedTagsEl = document.getElementById('expectedTags');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');
const showMissingBtn = document.getElementById('showMissingBtn');
const missingEl = document.getElementById('missing');

// Load settings to form
(function initSettings() {
  const s = loadSettings();
  emailToEl.value = s.emailTo;
  sendTimeEl.value = s.sendTime || '07:00';
  expectedTagsEl.value = (s.expectedTags || []).join(', ');
})();

// Render today list
function renderToday() {
  const scans = loadScans().filter(s => isToday(s.ts));
  scanList.innerHTML = '';
  for (const s of scans.sort((a, b) => a.ts - b.ts)) {
    const li = document.createElement('li');
    const dt = new Date(s.ts);
    const date = dt.toLocaleDateString();
    const time = dt.toLocaleTimeString();

    const friendly = getName(s.tagId);
    const label = friendly ? `${friendly} (${s.tagId})` : s.tagId; // show both

    li.textContent = `${label} — ${date} ${time}`;
    li.dataset.uid = s.tagId;
    li.title = 'Tap to rename this tag';
    li.addEventListener('click', () => {
      const current = getName(s.tagId);
      const name = prompt(`Name for ${s.tagId}`, current || '');
      if (name !== null) { setName(s.tagId, name.trim()); renderToday(); }
    });

    scanList.appendChild(li);
  }
  todayStats.textContent = scans.length ? `${scans.length} scan(s) today` : 'No scans yet today.';
}


// ===== NFC scan =====
async function startScan() {
  nfcStatus.textContent = '';
  if (!('NDEFReader' in window)) {
    nfcStatus.textContent = 'Web NFC not available. Use Chrome on Android and open over HTTPS.';
    return;
  }
  try {
    const ndef = new NDEFReader();
    await ndef.scan(); // prompts for NFC permission on first use
    ndef.onreadingerror = () => nfcStatus.textContent = 'Could not read NFC tag. Try another?';
    ndef.onreading = (event) => {
      const tagId = event.serialNumber || '(no-serial)';
      const ts = Date.now();
      addScan({ tagId, ts });
      renderToday();
      nfcStatus.textContent = `Scanned: ${tagId}`;
    };
    nfcStatus.textContent = 'Scanning… tap a tag.';
  } catch (err) {
    nfcStatus.textContent = `NFC error: ${err.message || err}`;
  }
}
scanBtn.addEventListener('click', startScan);

// ===== CSV export & share =====
function scansToCSV(scans) {
  const header = ['Tag ID', 'Date', 'Time', 'ISO Timestamp'];
  const rows = scans.map(s => {
    const d = new Date(s.ts);
    const date = d.toLocaleDateString();
    const time = d.toLocaleTimeString();
    const iso = toLocalISO(d).replace('T', ' ');
    return [s.tagId, date, time, iso];
  });
  const lines = [header, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
  return lines.join('\r\n');
}

function getTodayCSV() {
  const scans = loadScans().filter(s => isToday(s.ts));
  const csv = scansToCSV(scans);
  const blob = new Blob([csv], { type: 'text/csv' });
  const date = new Date();
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth()+1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const filename = `nfc-scans-${yyyy}-${mm}-${dd}.csv`;
  return { blob, filename, count: scans.length };
}

function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

exportBtn.addEventListener('click', () => {
  const { blob, filename, count } = getTodayCSV();
  if (!count) { alert('No scans today to export.'); return; }
  downloadBlob(blob, filename);
});

shareBtn.addEventListener('click', async () => {
  const { blob, filename, count } = getTodayCSV();
  if (!count) { alert('No scans today to share.'); return; }
  const file = new File([blob], filename, { type: 'text/csv' });
  const shareData = { files: [file], title: 'NFC Scans', text: `NFC scans for ${filename.replace('.csv','')}` };

  if (navigator.canShare?.(shareData)) {
    try {
      await navigator.share(shareData); // Android share sheet (Gmail, WhatsApp, etc.)
    } catch (e) {
      console.warn('Share cancelled or failed', e);
    }
  } else {
    function scansToCSV(scans) {
  const header = ['Tag ID', 'Name', 'Date', 'Time', 'ISO Timestamp']; // added Name
  const rows = scans.map(s => {
    const d = new Date(s.ts);
    return [
      s.tagId,
      getName(s.tagId) || '',
      d.toLocaleDateString(),
      d.toLocaleTimeString(),
      toLocalISO(d).replace('T', ' ')
    ];
  });
  const lines = [header, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
  return lines.join('\r\n');
}

    // Fallback: download + mailto
    downloadBlob(blob, filename);
    const s = loadSettings();
    const body = encodeURIComponent(`Attached: ${filename}\n\n(If attachment didn't auto-attach, find it in Downloads.)`);
    window.location.href = `mailto:${encodeURIComponent(s.emailTo || '')}?subject=${encodeURIComponent(filename)}&body=${body}`;
  }
});

// ===== Clear today's scans =====
clearTodayBtn.addEventListener('click', () => {
  if (!confirm('Clear today’s scans?')) return;
  const scans = loadScans().filter(s => !isToday(s.ts));
  saveScans(scans);
  renderToday();
});

// ===== Save settings & missing =====
saveSettingsBtn.addEventListener('click', () => {
  const expected = expectedTagsEl.value.split(',').map(s => s.trim()).filter(Boolean);
  saveSettings({ emailTo: emailToEl.value.trim(), sendTime: sendTimeEl.value, expectedTags: expected });
  alert('Settings saved.');
});

showMissingBtn.addEventListener('click', () => {
  const s = loadSettings();
  const todays = new Set(loadScans().filter(x => isToday(x.ts)).map(x => x.tagId));
  const missing = (s.expectedTags || []).filter(id => !todays.has(id));
  missingEl.textContent = (s.expectedTags.length === 0)
    ? 'No expected tags configured.'
    : (missing.length ? `Missing today: ${missing.join(', ')}` : 'All expected tags scanned today. ✅');
});

// ===== Morning reminder (app must be opened) =====
(function morningReminder() {
  const s = loadSettings();
  if (!s.sendTime) return;
  const [hh, mm] = s.sendTime.split(':').map(Number);
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm);
  const delta = target - now;
  if (delta > 0 && delta < 30 * 60 * 1000) {
    setTimeout(() => {
      if (loadScans().some(isToday)) {
        if (confirm('Time to share today’s NFC scans. Open the share dialog now?')) shareBtn.click();
      } else {
        alert('Reminder: no scans yet today.');
      }
    }, delta);
  }
})();

// ===== Register service worker =====
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('service-worker.js'));
}
