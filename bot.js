// Bot WhatsApp jualan BEAST STORE untuk grup WA yang sudah ada.
// PERINGATAN: Baileys = WhatsApp Web tidak resmi. Wajib nomor khusus bot,
// JANGAN nomor utama user/toko. Nomor bot hanya dari env WA_BOT_NUMBER.
if (!globalThis.crypto) globalThis.crypto = require('node:crypto').webcrypto;
const crypto = require('node:crypto');
const pino = require('pino');
const baileys = require('@whiskeysockets/baileys');
const makeWASocket = baileys.default;
const { DisconnectReason, fetchLatestWaWebVersion, initAuthCreds, BufferJSON, proto } = baileys;
const { createClient } = require('@supabase/supabase-js');

const STORE_URL = process.env.STORE_URL || 'https://beast-store-ruddy.vercel.app';
const ADMIN_WA = String(process.env.ADMIN_WA || '6281533278757').replace(/\D/g, '');
const ADMIN_JID = `${ADMIN_WA}@s.whatsapp.net`;
const supabase = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  : null;

const LIST_ITEMS = ['aiodrama','am','amazon','apple music','apple tv','bstation','canva','cc','crunchyroll','dazzcam','disney','dramabox','dramawave','duolingo','filmkita','fizzo novel','gemini','getcontact','goodnotes','gpt','hbo','humata','ibis paint','iqiyi','lightroom','llovepdf','loklok','meitu','melolo','moviebox','netflix','nokos','oldroll','pay','prime video','rcti','reelshort','remini','scribd','shortmax','spo','strava','sunshiroll','vidio','viki','vision+','viu','wetv','wibuku','wink','wps','youku','yt','zoom'];
const ALIASES = { am:['alight motion','alightmation','alightmotion','am'], cc:['capcut','cc'], yt:['youtube','yt'], spo:['spotify','spo'], gpt:['gpt','chatgpt'], nf:['netflix','neflix'], capcut:['capcut'], canva:['canva'], netflix:['netflix','neflix'], neflix:['netflix','neflix'], youtube:['youtube','yt'], spotify:['spotify','spo'], chatgpt:['gpt','chatgpt'] };

function rowId(seed) {
  const hex = crypto.createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
const VANX_STATE_ID = rowId('beast-notify-bot-state');
const WA_AUTH_ID = rowId('beast-wa-bot-auth');

// ---------- Auth state persisten di Supabase (Railway filesystem ephemeral) ----------
async function useSupabaseAuthState() {
  let data = { creds: initAuthCreds(), keys: {} };
  if (supabase) {
    try {
      const { data: row } = await supabase.from('beast_products').select('description').eq('id', WA_AUTH_ID).maybeSingle();
      if (row?.description) data = JSON.parse(row.description, BufferJSON.reviver);
    } catch (e) { console.error('Baca auth WA gagal:', e.message); }
  }
  let saveTimer = null;
  const save = () => {
    if (!supabase) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        await supabase.from('beast_products').upsert({
          id: WA_AUTH_ID, name: '__bot__:beast-wa-auth', price: null,
          description: JSON.stringify(data, BufferJSON.replacer),
          image_url: null, sort_order: 9996, active: false, updated_at: new Date().toISOString(),
        }, { onConflict: 'id' });
      } catch (e) { console.error('Simpan auth WA gagal:', e.message); }
    }, 500);
  };
  return {
    state: {
      creds: data.creds,
      keys: {
        get: (type, ids) => {
          const out = {};
          for (const id of ids) {
            let v = data.keys[`${type}-${id}`];
            if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v);
            out[id] = v;
          }
          return out;
        },
        set: (newData) => {
          for (const type of Object.keys(newData)) {
            for (const id of Object.keys(newData[type])) {
              const v = newData[type][id];
              if (v) data.keys[`${type}-${id}`] = v; else delete data.keys[`${type}-${id}`];
            }
          }
          save();
        },
      },
    },
    saveCreds: save,
  };
}

// ---------- Pricelist dari kategori Vanx (Supabase) + fallback katalog web ----------
let priceCache = { at: 0, categories: {} };
async function getCategories() {
  if (Date.now() - priceCache.at < 60_000 && Object.keys(priceCache.categories).length) return priceCache.categories;
  if (!supabase) return priceCache.categories;
  try {
    const { data: row } = await supabase.from('beast_products').select('description').eq('id', VANX_STATE_ID).maybeSingle();
    if (row?.description) {
      const parsed = JSON.parse(row.description);
      priceCache = { at: Date.now(), categories: parsed.pricelist || {} };
    }
  } catch (e) { console.error('Baca pricelist Vanx gagal:', e.message); }
  return priceCache.categories;
}
function cleanName(s) { return String(s || '').toLowerCase().replace(/[✦◆★⚡\s]+/g, ' ').trim(); }
async function findPricelist(keyword) {
  const kw = keyword.trim().toLowerCase();
  const targets = ALIASES[kw] || [kw];
  const cats = await getCategories();
  for (const [name, text] of Object.entries(cats)) {
    const cn = cleanName(name);
    if (targets.some((t) => cn === t || cn.split(' ').includes(t) || cn.includes(t))) {
      return `⚡━━━ PRICELIST ${name.toUpperCase()} ━━━⚡\n\n${text}`;
    }
  }
  // fallback katalog web
  try {
    const r = await fetch(`${STORE_URL}/api/store`);
    if (r.ok) {
      const data = await r.json();
      const p = (data.products || []).find((x) => x.active !== false && targets.some((t) => cleanName(x.name).includes(t)));
      if (p) {
        const lines = [`⚡ ${p.name.toUpperCase()} ⚡`, ''];
        for (const v of (p.variants || []).filter((v) => v.active !== false).sort((a, b) => a.price - b.price)) {
          lines.push(`◆ ${v.name} — Rp${Number(v.price).toLocaleString('id-ID')}`);
        }
        lines.push('', 'Tanyakan stock dulu sebelum order ya.');
        return lines.join('\n');
      }
    }
  } catch {}
  return null;
}

const LIST_TEXT = ['⚔◆ 𝕾𝖙𝖔𝖗𝖊 𝕸𝖆𝖝𝖝 ◆⚔', '⚡━━━ DAFTAR LIST BEAST STORE ━━━⚡', '', 'Berikut daftar list yang tersedia:', '', ...LIST_ITEMS.map((i) => `- ${i}`), '', 'Ketik nama list untuk melihat pricelistnya.', 'Kalau APK-nya ga ada di list atau listnya belum dibikin, ketik admin buat tanya Admin Max.'].join('\n');
const MENU_TEXT = ['⚔◆ 𝕾𝖙𝖔𝖗𝖊 𝕸𝖆𝖝𝖝 ◆⚔', '★ APK PREMIUM ★ ROBUX ★', '', 'Ketik:', '• list — daftar produk', '• nama produk (capcut/canva/netflix/yt/cc/am/spo/gpt) — pricelist', '• order — format order', '• admin — panggil Admin Max', '• aturan — aturan grup', '', 'Jam operasional: 08.00–23.00 WIB', `Web: ${STORE_URL}`].join('\n');
const ORDER_FORMAT = ['📦 FORMAT ORDER BEAST STORE', '━━━━━━━━━━━━━━', 'Nama :', 'Produk/Tipe :', 'Jumlah :', 'Catatan :', '━━━━━━━━━━━━━━', '', 'Salin format di atas, isi, lalu kirim ke sini. Order diteruskan ke admin.'].join('\n');
const RULES_TEXT = ['⚔◆ 𝕾𝖙𝖔𝖗𝖊 𝕸𝖆𝖝𝖝 ◆⚔', '', '★ Tanya stok dulu sebelum order', '★ Order wajib sabar, jangan rush admin', '★ Dilarang spam, promosi toko lain, share link aneh', '★ Claim garansi wajib bukti screenshot', '★ All trx no refund, kecuali kesalahan admin', '', 'Jam operasional: 08.00–23.00 WIB'].join('\n');

const cooldowns = new Map();
function cooldown(key) {
  const now = Date.now();
  if (now - (cooldowns.get(key) || 0) < 4000) return true;
  cooldowns.set(key, now);
  return false;
}
function msgText(m) {
  const c = m?.message;
  return c?.conversation || c?.extendedTextMessage?.text || c?.imageMessage?.caption || c?.videoMessage?.caption || '';
}
const LINK_RE = /(https?:\/\/|www\.|chat\.whatsapp\.com|t\.me\/|bit\.ly)/i;

let pairingRequested = false;
let reconnectTimer = null;

async function start() {
  const { state, saveCreds } = await useSupabaseAuthState();
  const { version } = await fetchLatestWaWebVersion().catch(() => ({ version: undefined }));
  const sock = makeWASocket({
    version, auth: state, printQRInTerminal: false,
    browser: ['BEAST STORE', 'Chrome', '1.0.0'],
    markOnlineOnConnect: false, syncFullHistory: false,
    logger: pino({ level: 'silent' }),
  });

  if (!state.creds.registered && !pairingRequested) {
    const botNumber = String(process.env.WA_BOT_NUMBER || '').replace(/\D/g, '');
    if (!botNumber) {
      console.log('WA_BOT_NUMBER belum diisi di Railway. Isi nomor khusus bot (format 628xxx) lalu redeploy untuk pairing.');
    } else {
      pairingRequested = true;
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(botNumber);
          console.log(`KODE PAIRING WA: ${code}`);
        } catch (e) { console.error('Gagal minta kode pairing:', e.message); }
      }, 4000);
    }
  }

  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', (u) => {
    if (u.connection === 'open') { console.log('Bot WA BEAST STORE online.'); return; }
    if (u.connection !== 'close') return;
    const code = u.lastDisconnect?.error?.output?.statusCode;
    const again = code !== DisconnectReason.loggedOut;
    console.log('Koneksi WA tertutup, reconnect:', again, 'code:', code);
    if (!again || reconnectTimer) return;
    reconnectTimer = setTimeout(() => { reconnectTimer = null; start().catch((e) => console.error(e.message)); }, 15000);
  });

  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    if (action !== 'add') return;
    const own = String(sock.user?.id || '').split(':')[0];
    const news = (participants || []).filter((j) => String(j).split('@')[0] !== own);
    if (!news.length) return;
    const mentions = news.map((j) => `@${String(j).split('@')[0]}`).join(' ');
    await sock.sendMessage(id, {
      text: `Selamat datang ${mentions} di ⚔◆ 𝕾𝖙𝖔𝖗𝖊 𝕸𝖆𝖝𝖝 ◆⚔\n\nKetik list buat lihat produk, ketik nama produk buat pricelist, ketik order buat pesan, ketik admin buat panggil Admin Max.\nJam operasional: 08.00–23.00 WIB`,
      mentions: news,
    }).catch(() => {});
  });

  async function isGroupAdmin(jid, sender) {
    if (sender === ADMIN_JID) return true;
    try {
      const meta = await sock.groupMetadata(jid);
      return meta.participants.some((p) => p.id === sender && (p.admin === 'admin' || p.admin === 'superadmin'));
    } catch { return false; }
  }

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type && type !== 'notify') return;
    for (const m of messages || []) {
      try {
        if (!m?.message || m.key?.fromMe) continue;
        const jid = m.key.remoteJid;
        if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
        const isGroup = jid.endsWith('@g.us');
        const sender = m.key.participant || jid;
        const raw = msgText(m).trim();
        if (!raw) continue;
        const cmd = raw.toLowerCase().replace(/^[!/]/, '').trim();
        const send = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }).catch(() => {});

        // Anti-link dasar di grup (admin bebas)
        if (isGroup && LINK_RE.test(raw) && !(await isGroupAdmin(jid, sender))) {
          await sock.sendMessage(jid, { delete: m.key }).catch(() => {});
          if (!cooldown(`link:${sender}`)) await send(`@${String(sender).split('@')[0]} dilarang share link di grup ini ya.`, { mentions: [sender] });
          continue;
        }

        // Format order terisi -> teruskan ke admin
        if (/nama\s*:/i.test(raw) && /(produk|tipe)\s*:/i.test(raw)) {
          const who = m.pushName || String(sender).split('@')[0];
          await sock.sendMessage(ADMIN_JID, { text: `📦 ORDER BARU dari grup WA\nDari: ${who} (${String(sender).split('@')[0]})\n\n${raw}` }).catch(() => {});
          await send('Order kamu sudah diteruskan ke Admin Max. Sabar ya, jangan rush admin 🙏');
          continue;
        }
        if (cooldown(`${jid}:${sender}:${cmd}`)) continue;

        if (['list', 'daftar', 'daftarlist'].includes(cmd)) { await send(LIST_TEXT); continue; }
        if (['menu', 'help', 'start'].includes(cmd)) { await send(MENU_TEXT); continue; }
        if (cmd === 'order') { await send(ORDER_FORMAT); continue; }
        if (['aturan', 'rules'].includes(cmd)) { await send(RULES_TEXT); continue; }
        if (['admin', 'max', 'admin max', 'panggil admin'].includes(cmd)) {
          const who = m.pushName || String(sender).split('@')[0];
          await send(`📣 Admin Max dipanggil... @${ADMIN_WA} ada yang butuh bantuan nih.`, { mentions: [ADMIN_JID] });
          await sock.sendMessage(ADMIN_JID, { text: `📣 PANGGILAN ADMIN dari grup WA\nDari: ${who} (${String(sender).split('@')[0]})` }).catch(() => {});
          continue;
        }
        if (['close', 'tutup grup', 'open', 'buka grup'].includes(cmd)) {
          if (!isGroup) { await send('Perintah ini cuma bisa di grup.'); continue; }
          if (!(await isGroupAdmin(jid, sender))) { await send('Cuma admin grup yang bisa buka/tutup grup.'); continue; }
          const close = cmd === 'close' || cmd === 'tutup grup';
          await sock.groupSettingUpdate(jid, close ? 'announcement' : 'not_announcement').catch(() => {});
          await send(close ? '🔒 Grup ditutup. Cuma admin yang bisa kirim pesan.' : '🔓 Grup dibuka. Semua anggota bisa kirim pesan.');
          continue;
        }
        if (cmd.length <= 30) {
          const price = await findPricelist(cmd);
          if (price) { await send(price); continue; }
          if (LIST_ITEMS.includes(cmd)) {
            await send(`List ${cmd} tersedia di BEAST STORE, pricelistnya lagi disiapkan admin. Ketik admin buat tanya stok dan harga ya.`);
          }
        }
      } catch (e) { console.error('Error pesan WA:', e.message); }
    }
  });
}

if (require.main === module) start().catch((e) => { console.error('Bot WA gagal start:', e.message); process.exitCode = 1; });
module.exports = { LIST_ITEMS, LIST_TEXT, MENU_TEXT, ORDER_FORMAT, cleanName };
