import { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  ChevronDown,
  CircleHelp,
  Command,
  Grid2X2,
  KeyRound,
  LayoutDashboard,
  Link2,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Menu,
  MessageCircle,
  Plus,
  QrCode,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  Unplug,
  UserRound,
  X,
} from 'lucide-react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const getToken = () => localStorage.getItem('leo-token');
async function request(path, options = {}) {
  const response = await fetch(`${API}/api${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(body.error || 'Permintaan gagal.');
  return body;
}
const nav = [
  ['Overview', LayoutDashboard],
  ['My bots', Bot],
  ['Menu Editor', Grid2X2],
  ['Command Manager', Command],
  ['Templates', Terminal],
  ['Activity logs', Activity],
  ['Settings', Settings],
];
function App() {
  const [token, setToken] = useState(getToken()),
    [me, setMe] = useState(null),
    [page, setPage] = useState('Overview'),
    [data, setData] = useState(null),
    [logs, setLogs] = useState([]),
    [bots, setBots] = useState([]),
    [modal, setModal] = useState(''),
    [selected, setSelected] = useState(null),
    [toast, setToast] = useState(''),
    [mobile, setMobile] = useState(false),
    [live, setLive] = useState([]);
  const [authPage, setAuthPage] = useState('landing'),
    [authBusy, setAuthBusy] = useState(false);
  async function refresh() {
    try {
      const d = await request('/dashboard');
      setData(d);
      setBots(d.bots);
      setLogs(d.activity);
    } catch (e) {
      notify(e.message);
    }
  }
  function notify(message) {
    setToast(message);
    window.clearTimeout(window.__toast);
    window.__toast = window.setTimeout(() => setToast(''), 3500);
  }
  useEffect(() => {
    if (!token) return;
    request('/auth/me')
      .then((r) => setMe(r.user))
      .catch(() => {
        localStorage.removeItem('leo-token');
        setToken('');
      });
    refresh();
  }, [token]);
  useEffect(() => {
    if (!token) return;
    const socket = io(API, { auth: { token } });
    socket.on('bot:status', (e) => {
      setBots((v) =>
        v.map((b) => (b.id === e.botId ? { ...b, status: e.status } : b)),
      );
      refresh();
    });
    socket.on('activity:new', (e) => setLive((v) => [e, ...v].slice(0, 5)));
    socket.on('message:new', (e) => {
      setLive((v) =>
        [
          { ...e, action: 'Pesan masuk', createdAt: new Date().toISOString() },
          ...v,
        ].slice(0, 5),
      );
      refresh();
    });
    socket.on('whatsapp:qr', (e) => {
      if (selected?.id === e.botId || modal === 'connect')
        setSelected((v) => ({ ...v, qr: e.dataUrl, botId: e.botId }));
    });
    socket.on('whatsapp:pairing', (e) => {
      setSelected((v) => ({ ...v, pairing: e.code, botId: e.botId }));
    });
    socket.on('bot:error', (e) => notify(e.message));
    return () => socket.disconnect();
  }, [token, modal, selected?.id]);
  async function authenticate(e) {
    e.preventDefault();
    setAuthBusy(true);
    const form = new FormData(e.currentTarget);
    try {
      const body =
        authPage === 'login'
          ? {
              email: form.get('email'),
              password: form.get('password'),
              rememberMe: form.get('rememberMe') === 'true',
            }
          : {
              username: form.get('username'),
              email: form.get('email'),
              password: form.get('password'),
            };
      if (
        authPage === 'register' &&
        body.password !== form.get('confirmPassword')
      )
        throw Error('Konfirmasi kata sandi belum sama.');
      const r = await request(
        `/auth/${authPage === 'login' ? 'login' : 'register'}`,
        { method: 'POST', body: JSON.stringify(body) },
      );
      localStorage.setItem('leo-token', r.token);
      setToken(r.token);
      setMe(r.user);
      notify(
        authPage === 'login'
          ? 'Selamat datang kembali!'
          : 'Akun berhasil dibuat.',
      );
    } catch (err) {
      notify(err.message);
    } finally {
      setAuthBusy(false);
    }
  }
  function logout() {
    localStorage.removeItem('leo-token');
    setToken('');
    setMe(null);
    setData(null);
  }
  async function disconnect(bot) {
    try {
      await request(`/bots/${bot.id}/disconnect`, { method: 'POST' });
      notify(`${bot.name} terputus.`);
      refresh();
    } catch (e) {
      notify(e.message);
    }
  }
  async function removeBot(bot) {
    if (
      !window.confirm(
        `Hapus ${bot.name}? Data dan session bot ini ikut dihapus.`,
      )
    )
      return;
    try {
      await request(`/bots/${bot.id}`, { method: 'DELETE' });
      notify('Bot dihapus.');
      refresh();
    } catch (e) {
      notify(e.message);
    }
  }
  if (!token)
    return authPage === 'landing' ? (
      <Landing
        onStart={() => setAuthPage('register')}
        onLogin={() => setAuthPage('login')}
      />
    ) : (
      <AuthPage
        page={authPage}
        setPage={setAuthPage}
        submit={authenticate}
        busy={authBusy}
      />
    );
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobile ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">
            <Bot size={23} />
          </div>
          <div>
            <b>LEO BOT</b>
            <span>CONNECTOR</span>
          </div>
          <button
            className="icon-button mobile-close"
            onClick={() => setMobile(false)}
            aria-label="Tutup menu"
          >
            <X size={18} />
          </button>
        </div>
        <div className="workspace-chip">
          <div className="workspace-dot">L</div>
          <div>
            <b>Workspace</b>
            <span>Personal account</span>
          </div>
          <ChevronDown size={15} />
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Navigasi utama">
          {nav.map(([name, Icon]) => (
            <button
              key={name}
              className={`nav-item ${page === name ? 'active' : ''}`}
              onClick={() => {
                setPage(name);
                setMobile(false);
                if (name === 'Activity logs')
                  request('/logs').then((r) => setLogs(r.logs));
                if (name === 'My bots')
                  request('/bots').then((r) => setBots(r.bots));
              }}
            >
              <Icon size={18} />
              <span>{name}</span>
              {name === 'My bots' && <small>{bots.length}</small>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon">
              <CircleHelp size={18} />
            </div>
            <b>Need a hand?</b>
            <span>Explore our quick setup guide.</span>
            <button
              onClick={() =>
                window.open('/README.md', '_blank', 'noopener,noreferrer')
              }
            >
              Open guide <ArrowRight size={14} />
            </button>
          </div>
          <button className="profile-row" onClick={() => setPage('Settings')}>
            <div className="avatar">
              {me?.username?.[0]?.toUpperCase() || 'L'}
            </div>
            <div>
              <b>{me?.username || 'Your profile'}</b>
              <span>{me?.email}</span>
            </div>
            <ChevronDown size={15} />
          </button>
        </div>
      </aside>
      {mobile && (
        <button
          className="mobile-shade"
          onClick={() => setMobile(false)}
          aria-label="Tutup navigasi"
        />
      )}
      <main className="main-area">
        <header className="topbar">
          <button
            className="icon-button menu-trigger"
            aria-label="Buka menu"
            onClick={() => setMobile(true)}
          >
            <Menu size={20} />
          </button>
          <div className="crumb">
            Workspace <span>/</span> <b>{page}</b>
          </div>
          <div className="top-actions">
            <div className="connection-pill">
              <i /> All systems operational
            </div>
            <button className="top-avatar" onClick={() => setPage('Settings')}>
              {me?.username?.[0]?.toUpperCase() || 'L'}
            </button>
          </div>
        </header>
        <div className="page-wrap">
          <AnimatePresence mode="wait">
            <motion.div
              key={page}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -5 }}
              transition={{ duration: 0.2 }}
            >
              {page === 'Overview' && (
                <Dashboard
                  data={data}
                  bots={bots}
                  logs={live.length ? live : logs}
                  onAdd={() => {
                    setSelected(null);
                    setModal('connect');
                  }}
                  onManage={(b) => {
                    setSelected(b);
                    setModal('manage');
                  }}
                  loading={!data}
                />
              )}
              {page === 'My bots' && (
                <BotsPage
                  bots={bots}
                  onAdd={() => {
                    setSelected(null);
                    setModal('connect');
                  }}
                  onManage={(b) => {
                    setSelected(b);
                    setModal('manage');
                  }}
                  onDisconnect={disconnect}
                  onDelete={removeBot}
                />
              )}
              {page === 'Menu Editor' && (
                <MenuEditorPage bots={bots} notify={notify} />
              )}
              {page === 'Command Manager' && (
                <CommandManagerPage bots={bots} notify={notify} />
              )}
              {page === 'Templates' && (
                <TemplatesPage bots={bots} notify={notify} />
              )}
              {page === 'Activity logs' && <LogsPage logs={logs} bots={bots} />}
              {page === 'Settings' && (
                <SettingsPage
                  me={me}
                  notify={notify}
                  onLogout={logout}
                  onProfile={async (username) => {
                    try {
                      const r = await request('/auth/profile', {
                        method: 'PUT',
                        body: JSON.stringify({ username }),
                      });
                      setMe(r.user);
                      notify('Profil diperbarui.');
                    } catch (e) {
                      notify(e.message);
                    }
                  }}
                  onPassword={async (values) => {
                    try {
                      await request('/auth/password', {
                        method: 'PUT',
                        body: JSON.stringify(values),
                      });
                      notify('Kata sandi diperbarui.');
                    } catch (e) {
                      notify(e.message);
                    }
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
      <AnimatePresence>
        {modal === 'connect' && (
          <ConnectModal
            onClose={() => setModal('')}
            onCreated={async (bot) => {
              setModal('');
              setSelected({
                id: bot.id,
                name: bot.name,
                qr: null,
                pairing: null,
              });
              setModal('connect');
              await refresh();
            }}
            onError={notify}
            selected={selected}
            setSelected={setSelected}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {modal === 'manage' && selected && (
          <ManageModal
            bot={selected}
            onClose={() => setModal('')}
            onToast={notify}
            refresh={refresh}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {toast && (
          <motion.div
            className="toast"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
          >
            <Check size={17} />
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
function Landing({ onStart, onLogin }) {
  return (
    <div className="landing">
      <header className="landing-nav">
        <a className="brand" href="#home">
          <div className="brand-mark">
            <Bot size={23} />
          </div>
          <div>
            <b>LEO BOT</b>
            <span>CONNECTOR</span>
          </div>
        </a>
        <nav aria-label="Navigasi halaman">
          <a href="#features">Features</a>
          <a href="#platforms">Platforms</a>
        </nav>
        <div>
          <button className="landing-login" onClick={onLogin}>
            Log in
          </button>
          <button className="primary-button" onClick={onStart}>
            Get started <ArrowRight size={15} />
          </button>
        </div>
      </header>
      <main id="home">
        <section className="landing-hero">
          <div className="landing-copy">
            <span className="eyebrow">
              <Sparkles size={14} /> YOUR BOT WORKSPACE
            </span>
            <h1>
              Bring your bots
              <br />
              together <em>beautifully.</em>
            </h1>
            <p>
              One calm little dashboard for your Telegram and WhatsApp bots.
              Connect, manage, and keep conversations flowing.
            </p>
            <div className="landing-ctas">
              <button className="primary-button" onClick={onStart}>
                Get started <ArrowRight size={16} />
              </button>
              <button className="landing-login" onClick={onLogin}>
                I already have an account
              </button>
            </div>
            <div className="landing-proof">
              <span>
                <i /> Secure connections
              </span>
              <span>
                <i /> One simple workspace
              </span>
            </div>
          </div>
          <div className="landing-art">
            <div className="landing-halo" />
            <div className="landing-card landing-card-a">
              <div className="bot-type-icon telegram">
                <Send size={19} />
              </div>
              <div>
                <b>Telegram</b>
                <span>Webhook ready</span>
              </div>
              <i />
            </div>
            <div className="landing-card landing-card-b">
              <div className="bot-type-icon whatsapp">
                <MessageCircle size={19} />
              </div>
              <div>
                <b>WhatsApp</b>
                <span>Linked device</span>
              </div>
              <i />
            </div>
            <div className="landing-bot">
              <Bot size={57} />
              <span>
                <i /> Your bots, in harmony
              </span>
            </div>
            <span className="landing-star star-one">✳</span>
            <span className="landing-star star-two">✦</span>
          </div>
        </section>
        <section className="landing-features" id="features">
          <div className="landing-section-title">
            <span className="eyebrow">SMALL THINGS, MADE SIMPLE</span>
            <h2>Everything in its right place.</h2>
            <p>
              Thoughtful tools for the bots that keep your conversations moving.
            </p>
          </div>
          <div className="feature-grid">
            <article>
              <div className="feature-icon mint">
                <Grid2X2 size={21} />
              </div>
              <h3>One clear dashboard</h3>
              <p>
                See bot connections, message totals, and fresh activity in one
                glance.
              </p>
            </article>
            <article>
              <div className="feature-icon lilac">
                <ShieldCheck size={21} />
              </div>
              <h3>Private by design</h3>
              <p>
                Encrypted Telegram tokens and isolated WhatsApp sessions stay on
                your backend.
              </p>
            </article>
            <article>
              <div className="feature-icon peach">
                <Command size={21} />
              </div>
              <h3>Replies that feel right</h3>
              <p>
                Set welcome messages, custom commands, and helpful fallback
                replies.
              </p>
            </article>
          </div>
        </section>
        <section className="platform-section" id="platforms">
          <div>
            <span className="eyebrow">TWO PLATFORMS. ONE PLACE.</span>
            <h2>Keep both conversations close.</h2>
            <p>
              Connect a Telegram bot with its BotFather token or link a WhatsApp
              device with a real Baileys QR or pairing code.
            </p>
            <button className="primary-button" onClick={onStart}>
              Connect your first bot <ArrowRight size={15} />
            </button>
          </div>
          <div className="platform-pills">
            <div>
              <span className="platform-logo telegram">
                <Send size={22} />
              </span>
              <span>
                <b>Telegram</b>
                <small>Bot API + webhooks</small>
              </span>
              <Check size={16} />
            </div>
            <div>
              <span className="platform-logo whatsapp">
                <MessageCircle size={23} />
              </span>
              <span>
                <b>WhatsApp</b>
                <small>Linked devices with Baileys</small>
              </span>
              <Check size={16} />
            </div>
          </div>
        </section>
      </main>
      <footer className="landing-footer">
        <a className="brand" href="#home">
          <div className="brand-mark">
            <Bot size={20} />
          </div>
          <div>
            <b>LEO BOT</b>
            <span>CONNECTOR</span>
          </div>
        </a>
        <span>One home for your helpful little bots.</span>
        <span>© {new Date().getFullYear()} LEO BOT CONNECTOR</span>
      </footer>
    </div>
  );
}
function AuthPage({ page, setPage, submit, busy }) {
  return (
    <div className="auth-screen">
      <div className="auth-art">
        <div className="brand auth-brand">
          <div className="brand-mark">
            <Bot size={23} />
          </div>
          <div>
            <b>LEO BOT</b>
            <span>CONNECTOR</span>
          </div>
        </div>
        <div className="auth-copy">
          <div className="eyebrow">
            <Sparkles size={14} /> ONE PLACE. TWO PLATFORMS.
          </div>
          <h1>
            Your bots,
            <br />
            <em>in harmony.</em>
          </h1>
          <p>
            Bring Telegram and WhatsApp together in one simple, delightful
            workspace.
          </p>
          <div className="auth-visual">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="float-card telegram-float">
              <Send size={22} />
            </div>
            <div className="float-card whatsapp-float">
              <MessageCircle size={23} />
            </div>
            <div className="bot-orb">
              <Bot size={48} />
              <span />
            </div>
            <div className="tiny-star star-a">✳</div>
            <div className="tiny-star star-b">✦</div>
          </div>
        </div>
        <div className="auth-footer">
          © 2026 LEO BOT CONNECTOR <span>·</span> Made for simpler conversations
        </div>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-wrap">
          <div className="mobile-auth-brand brand">
            <div className="brand-mark">
              <Bot size={22} />
            </div>
            <div>
              <b>LEO BOT</b>
              <span>CONNECTOR</span>
            </div>
          </div>
          <div className="form-eyebrow">
            {page === 'login' ? 'WELCOME BACK' : 'GET STARTED'}
          </div>
          <h2>
            {page === 'login' ? 'Sign in to your space' : 'Create your account'}
          </h2>
          <p className="form-sub">
            {page === 'login'
              ? 'Your conversations are waiting for you.'
              : 'Start managing your bots in one place.'}
          </p>
          <form onSubmit={submit} className="auth-form">
            {page === 'register' && (
              <label>
                Username
                <div className="input-wrap">
                  <UserRound size={17} />
                  <input
                    name="username"
                    placeholder="Your name"
                    required
                    minLength="2"
                    maxLength="32"
                    autoComplete="name"
                  />
                </div>
              </label>
            )}
            <label>
              Email address
              <div className="input-wrap">
                <Send size={17} />
                <input
                  name="email"
                  type="email"
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                />
              </div>
            </label>
            <label>
              Password
              <div className="input-wrap">
                <LockKeyhole size={17} />
                <input
                  name="password"
                  type="password"
                  placeholder="At least 8 characters"
                  required
                  minLength="8"
                  autoComplete={
                    page === 'login' ? 'current-password' : 'new-password'
                  }
                />
              </div>
            </label>
            {page === 'register' && (
              <label>
                Confirm password
                <div className="input-wrap">
                  <LockKeyhole size={17} />
                  <input
                    name="confirmPassword"
                    type="password"
                    placeholder="Repeat your password"
                    required
                    minLength="8"
                    autoComplete="new-password"
                  />
                </div>
              </label>
            )}
            {page === 'login' && (
              <div className="remember-row">
                <label>
                  <input type="checkbox" name="rememberMe" value="true" />{' '}
                  Remember me
                </label>
                <span>Secure sign in</span>
              </div>
            )}
            <button className="primary-button full" disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={17} /> : null}
              {page === 'login' ? 'Sign in' : 'Create account'}{' '}
              <ArrowRight size={17} />
            </button>
          </form>
          <div className="auth-switch">
            {page === 'login'
              ? "Don't have an account?"
              : 'Already have an account?'}{' '}
            <button
              onClick={() => setPage(page === 'login' ? 'register' : 'login')}
            >
              {page === 'login' ? 'Create one' : 'Sign in'}
            </button>
          </div>
          <div className="secure-note">
            <ShieldCheck size={15} /> Your account and bot credentials are
            protected.
          </div>
        </div>
      </div>
    </div>
  );
}
function Dashboard({ data, bots, logs, onAdd, onManage, loading }) {
  const stats = data?.stats || {
    total: 0,
    telegram: 0,
    whatsapp: 0,
    offline: 0,
    messages: 0,
  };
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="date-line">
            {new Date()
              .toLocaleDateString('en-US', {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })
              .toUpperCase()}{' '}
            <span>·</span> YOUR WORKSPACE
          </div>
          <h1>
            Good to see you <span>✳</span>
          </h1>
          <p>Here’s what’s happening with your bots today.</p>
        </div>
        <button className="primary-button" onClick={onAdd}>
          <Plus size={17} /> Add new bot
        </button>
      </div>
      <div className="hero-banner">
        <div className="hero-orb" />
        <div className="hero-content">
          <div className="hero-tag">
            <Sparkles size={13} /> YOUR AUTOMATION SPACE
          </div>
          <h2>
            Every conversation,
            <br />
            beautifully connected.
          </h2>
          <p>Your Telegram and WhatsApp bots are all in one place.</p>
          <button className="hero-button" onClick={onAdd}>
            Connect a bot <ArrowRight size={15} />
          </button>
        </div>
        <div className="hero-decor">
          <div className="hero-chat chat-one">
            <Send size={18} />
            <i />
          </div>
          <div className="hero-chat chat-two">
            <MessageCircle size={21} />
            <i />
          </div>
          <div className="hero-center">
            <Bot size={49} />
            <div>
              <span /> Ready to connect
            </div>
          </div>
          <div className="hero-spark">✳</div>
          <div className="hero-spark two">✦</div>
        </div>
      </div>
      <div className="section-heading">
        <div>
          <h2>Your overview</h2>
          <p>A little snapshot of your connected workspace.</p>
        </div>
        <span className="live-label">
          <i /> LIVE DATA
        </span>
      </div>
      <div className="stats-grid">
        {[
          [
            'Total bots',
            stats.total,
            Grid2X2,
            'stat-lilac',
            'Across both platforms',
          ],
          [
            'Telegram active',
            stats.telegram,
            Send,
            'stat-blue',
            'Connected and ready',
          ],
          [
            'WhatsApp active',
            stats.whatsapp,
            MessageCircle,
            'stat-green',
            'Linked devices',
          ],
          [
            'Messages handled',
            stats.messages,
            ArrowUpRight,
            'stat-peach',
            'Since you joined',
          ],
        ].map(([label, value, Icon, color, caption]) => (
          <div key={label} className="stat-card">
            <div className={`stat-icon ${color}`}>
              <Icon size={19} />
            </div>
            <span className="stat-caption">{caption}</span>
            <b>{loading ? <i className="skeleton" /> : value}</b>
            <span className="stat-label">{label}</span>
          </div>
        ))}
      </div>
      <div className="content-grid">
        <section className="panel bots-panel">
          <div className="panel-head">
            <div>
              <h3>Connected bots</h3>
              <p>Your little helpers, all in one view.</p>
            </div>
            <button className="text-button" onClick={onAdd}>
              Add bot <ArrowRight size={14} />
            </button>
          </div>
          {loading ? (
            <div className="empty-state">
              <span className="loading-ring" />
              Loading your bots…
            </div>
          ) : bots.length ? (
            <div className="bot-list">
              {bots.slice(0, 4).map((bot) => (
                <BotRow key={bot.id} bot={bot} onClick={() => onManage(bot)} />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon">
                <Bot size={23} />
              </div>
              <b>No bots just yet</b>
              <span>Connect Telegram or WhatsApp to get started.</span>
              <button className="soft-button" onClick={onAdd}>
                <Plus size={15} /> Connect your first bot
              </button>
            </div>
          )}
        </section>
        <section className="panel activity-panel">
          <div className="panel-head">
            <div>
              <h3>Recent activity</h3>
              <p>Little updates from your bots.</p>
            </div>
            <span className="activity-badge">
              <Activity size={15} />
            </span>
          </div>
          {logs?.length ? (
            <div className="activity-list">
              {logs.slice(0, 5).map((item, i) => (
                <div className="activity-row" key={item.id || i}>
                  <div
                    className={`activity-icon ${item.action?.includes('masuk') ? 'in' : 'out'}`}
                  >
                    {item.action?.includes('masuk') ? (
                      <ArrowDownLeft size={15} />
                    ) : (
                      <Activity size={15} />
                    )}
                  </div>
                  <div>
                    <b>{item.action || 'Pesan masuk'}</b>
                    <span>{item.details || item.text || item.from}</span>
                  </div>
                  <time>{relative(item.createdAt)}</time>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state compact">
              <div className="empty-icon">
                <Activity size={20} />
              </div>
              <b>Quiet for now</b>
              <span>Activity appears here as things happen.</span>
            </div>
          )}
        </section>
      </div>
      <div className="bottom-note">
        <div>
          <span className="note-icon">
            <ShieldCheck size={17} />
          </span>
          <div>
            <b>Your workspace is in good shape</b>
            <span>
              Credentials stay private and each bot is isolated to your account.
            </span>
          </div>
        </div>
        <button
          onClick={() =>
            document.querySelector('.nav-item:last-child')?.click()
          }
        >
          Review security <ArrowRight size={14} />
        </button>
      </div>
    </>
  );
}
function BotRow({ bot, onClick }) {
  return (
    <button className="bot-row" onClick={onClick}>
      <div
        className={`bot-type-icon ${bot.type === 'TELEGRAM' ? 'telegram' : 'whatsapp'}`}
      >
        {bot.type === 'TELEGRAM' ? (
          <Send size={18} />
        ) : (
          <MessageCircle size={19} />
        )}
      </div>
      <div className="bot-info">
        <b>{bot.name}</b>
        <span>
          {bot.type === 'TELEGRAM' ? 'Telegram bot' : 'WhatsApp device'}{' '}
          <i>·</i> {bot.messageCount || 0} messages
        </span>
      </div>
      <div
        className={`status-pill ${bot.status === 'Connected' ? 'online' : ''}`}
      >
        <i />
        {bot.status}
      </div>
      <ArrowRight className="row-arrow" size={16} />
    </button>
  );
}
function BotsPage({ bots, onAdd, onManage, onDisconnect, onDelete }) {
  const [filter, setFilter] = useState('All bots');
  const visible = bots.filter(
    (bot) =>
      filter === 'All bots' ||
      bot.type === (filter === 'Telegram' ? 'TELEGRAM' : 'WHATSAPP'),
  );
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="date-line">
            WORKSPACE <span>·</span> BOT MANAGEMENT
          </div>
          <h1>
            My bots <span>✳</span>
          </h1>
          <p>Manage connections, settings, and bot activity.</p>
        </div>
        <button className="primary-button" onClick={onAdd}>
          <Plus size={17} /> Add new bot
        </button>
      </div>
      <div className="bots-toolbar">
        <div>
          <h2>
            All connections <span>{bots.length}</span>
          </h2>
          <p>Your connected Telegram and WhatsApp bots.</p>
        </div>
        <div className="toolbar-filter">
          {['All bots', 'Telegram', 'WhatsApp'].map((item) => (
            <button
              key={item}
              className={filter === item ? 'filter-active' : ''}
              onClick={() => setFilter(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <div className="bot-cards-grid">
        {visible.map((bot) => (
          <article className="bot-card" key={bot.id}>
            <div className="bot-card-top">
              <div
                className={`bot-type-icon ${bot.type === 'TELEGRAM' ? 'telegram' : 'whatsapp'}`}
              >
                {bot.type === 'TELEGRAM' ? (
                  <Send size={18} />
                ) : (
                  <MessageCircle size={19} />
                )}
              </div>
              <button
                className="icon-button"
                aria-label="Manage bot"
                onClick={() => onManage(bot)}
              >
                <ChevronDown size={17} />
              </button>
            </div>
            <h3>{bot.name}</h3>
            <span className="bot-card-type">
              {bot.type === 'TELEGRAM' ? 'Telegram bot' : 'WhatsApp device'}
            </span>
            <div
              className={`status-pill ${bot.status === 'Connected' ? 'online' : ''}`}
            >
              <i />
              {bot.status}
            </div>
            <div className="bot-card-meta">
              <span>
                <MessageCircle size={14} /> {bot.messageCount || 0} messages
              </span>
              <span>
                Added {new Date(bot.createdAt).toLocaleDateString('id-ID')}
              </span>
            </div>
            <div className="bot-card-actions">
              <button className="soft-button" onClick={() => onManage(bot)}>
                Manage <ArrowRight size={14} />
              </button>
              <button
                className="icon-button danger"
                onClick={() => onDisconnect(bot)}
                aria-label="Disconnect bot"
              >
                <Unplug size={16} />
              </button>
              <button
                className="icon-button danger"
                onClick={() => onDelete(bot)}
                aria-label="Delete bot"
              >
                <Trash2 size={16} />
              </button>
            </div>
          </article>
        ))}
        {!bots.length && (
          <div className="empty-bots">
            <div className="empty-icon">
              <Bot size={25} />
            </div>
            <h3>Your bot list is ready</h3>
            <p>Connect your first bot and it will show up here.</p>
            <button className="primary-button" onClick={onAdd}>
              <Plus size={16} /> Add new bot
            </button>
          </div>
        )}
      </div>
    </>
  );
}
function LogsPage({ logs, bots }) {
  const [filter, setFilter] = useState('All activity'),
    [botId, setBotId] = useState('');
  const shown = logs.filter(
    (l) =>
      (!botId || l.botId === botId) &&
      (filter === 'All activity' ||
        (filter === 'Messages'
          ? l.action?.includes('Pesan')
          : !l.action?.includes('Pesan'))),
  );
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="date-line">
            WORKSPACE <span>·</span> HISTORY
          </div>
          <h1>
            Activity logs <span>✳</span>
          </h1>
          <p>A clear view of what’s happening across your bots.</p>
        </div>
        <div className="live-label">
          <i /> UPDATING LIVE
        </div>
      </div>
      <section className="panel log-panel">
        <div className="panel-head">
          <div>
            <h3>All activity</h3>
            <p>{logs.length} recent events from your workspace</p>
          </div>
          <div className="log-filters">
            <select
              value={botId}
              onChange={(e) => setBotId(e.target.value)}
              aria-label="Filter by bot"
            >
              <option value="">All bots</option>
              {bots.map((bot) => (
                <option key={bot.id} value={bot.id}>
                  {bot.name}
                </option>
              ))}
            </select>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Filter activity"
            >
              <option>All activity</option>
              <option>Messages</option>
              <option>Connections</option>
            </select>
          </div>
        </div>
        {shown.length ? (
          <div className="log-table">
            <div className="log-table-head">
              <span>EVENT</span>
              <span>BOT</span>
              <span>DETAILS</span>
              <span>TIME</span>
            </div>
            {shown.map((l, i) => (
              <div className="log-table-row" key={l.id || i}>
                <div>
                  <span
                    className={`log-event-icon ${l.action?.includes('masuk') ? 'in' : ''}`}
                  >
                    <Activity size={15} />
                  </span>
                  <b>{l.action || 'Pesan masuk'}</b>
                </div>
                <span>{l.bot?.name || l.type || '—'}</span>
                <span className="log-detail">{l.details || l.text || '—'}</span>
                <time>{new Date(l.createdAt).toLocaleString('id-ID')}</time>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon">
              <Activity size={22} />
            </div>
            <b>No activity yet</b>
            <span>Connection updates and messages appear here.</span>
          </div>
        )}
      </section>
    </>
  );
}
function SettingsPage({
  me,
  notify,
  onLogout,
  onProfile,
  onEmail,
  onPassword,
}) {
  const [username, setUsername] = useState(me?.username || ''),
    [email, setEmail] = useState(me?.email || ''),
    [currentPassword, setCurrent] = useState(''),
    [password, setPassword] = useState('');
  useEffect(() => {
    setUsername(me?.username || '');
    setEmail(me?.email || '');
  }, [me]);
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="date-line">
            WORKSPACE <span>·</span> PERSONAL
          </div>
          <h1>
            Settings <span>✳</span>
          </h1>
          <p>Personalize your account and keep things secure.</p>
        </div>
      </div>
      <div className="settings-grid">
        <section className="panel settings-panel">
          <div className="settings-title">
            <div className="settings-icon">
              <UserRound size={19} />
            </div>
            <div>
              <h3>Profile details</h3>
              <p>Update the name shown in your workspace.</p>
            </div>
          </div>
          <label>
            Username
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              maxLength="32"
            />
          </label>
          <label>
            Email address
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </label>
          <div className="settings-actions">
            <button
              className="primary-button"
              onClick={() => onProfile(username)}
            >
              Save profile
            </button>
            <button className="soft-button" onClick={() => onEmail(email)}>
              Update email
            </button>
          </div>
        </section>
        <section className="panel settings-panel">
          <div className="settings-title">
            <div className="settings-icon sage">
              <KeyRound size={19} />
            </div>
            <div>
              <h3>Change password</h3>
              <p>Choose a strong password with 8 or more characters.</p>
            </div>
          </div>
          <label>
            Current password
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </label>
          <label>
            New password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength="8"
            />
          </label>
          <button
            className="soft-button"
            onClick={() => {
              if (password.length < 8)
                return notify('Kata sandi minimal 8 karakter.');
              onPassword({ currentPassword, password });
              setCurrent('');
              setPassword('');
            }}
          >
            Update password
          </button>
        </section>
        <section className="panel security-panel">
          <div className="settings-title">
            <div className="settings-icon sage">
              <ShieldCheck size={19} />
            </div>
            <div>
              <h3>Security & session</h3>
              <p>Your tokens are encrypted and your sessions are private.</p>
            </div>
          </div>
          <div className="security-row">
            <span>
              <LockKeyhole size={16} /> Account protection
            </span>
            <span className="secured">
              <i /> Protected
            </span>
          </div>
          <div className="security-row">
            <span>
              <Smartphone size={16} /> Active workspace
            </span>
            <span>Personal account</span>
          </div>
          <button className="logout-button" onClick={onLogout}>
            <LogOut size={16} /> Sign out of your account
          </button>
        </section>
      </div>
    </>
  );
}
function ConnectModal({ onClose, onCreated, onError, selected, setSelected }) {
  const [stage, setStage] = useState(selected?.id ? 'waiting' : 'choose'),
    [type, setType] = useState(''),
    [method, setMethod] = useState('qr'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const dialogRef = useRef(null);
  useEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open) el.showModal();
    return () => {
      if (el?.open) el.close();
    };
  }, []);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    try {
      let r;
      if (type === 'TELEGRAM')
        r = await request('/telegram/connect', {
          method: 'POST',
          body: JSON.stringify({
            name: f.get('name'),
            token: f.get('token'),
            ownerId: f.get('ownerId'),
          }),
        });
      else
        r = await request(
          `/whatsapp/connect/${method === 'qr' ? 'qr' : 'pairing'}`,
          {
            method: 'POST',
            body: JSON.stringify({
              name: f.get('name'),
              phoneNumber: f.get('phoneNumber'),
            }),
          },
        );
      setSelected({ id: r.bot.id, name: r.bot.name, qr: null, pairing: null });
      setStage(type === 'WHATSAPP' ? 'waiting' : 'success');
      onCreated(r.bot);
    } catch (e) {
      setError(e.message);
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <motion.dialog
      ref={dialogRef}
      className="modal-card connect-modal"
      initial={{ opacity: 0, y: 18, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10 }}
      aria-labelledby="connect-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-top">
        <div>
          <span className="modal-eyebrow">CONNECT YOUR PLATFORM</span>
          <h2 id="connect-title">
            {stage === 'choose'
              ? 'Choose a connection'
              : type === 'TELEGRAM'
                ? 'Connect Telegram'
                : stage === 'success'
                  ? 'You’re connected!'
                  : 'Connect WhatsApp'}
          </h2>
          <p>
            {stage === 'choose'
              ? 'Pick a platform and we’ll guide you through it.'
              : 'A few quick details and your bot will be ready.'}
          </p>
        </div>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="Close dialog"
        >
          <X size={19} />
        </button>
      </div>
      {stage === 'choose' ? (
        <div className="platform-options">
          <button
            className="platform-card"
            onClick={() => {
              setType('TELEGRAM');
              setStage('form');
            }}
          >
            <div className="platform-logo telegram">
              <Send size={23} />
            </div>
            <div>
              <b>Telegram</b>
              <span>Connect using a BotFather token</span>
            </div>
            <ArrowRight size={17} />
          </button>
          <button
            className="platform-card"
            onClick={() => {
              setType('WHATSAPP');
              setStage('method');
            }}
          >
            <div className="platform-logo whatsapp">
              <MessageCircle size={24} />
            </div>
            <div>
              <b>WhatsApp</b>
              <span>Link your device using QR or code</span>
            </div>
            <ArrowRight size={17} />
          </button>
          <div className="connect-note">
            <LockKeyhole size={15} /> Your credentials are encrypted and kept
            private.
          </div>
        </div>
      ) : stage === 'method' ? (
        <div className="method-options">
          <button
            className={`method-card ${method === 'qr' ? 'chosen' : ''}`}
            onClick={() => setMethod('qr')}
          >
            <div className="method-icon">
              <QrCode size={21} />
            </div>
            <div>
              <b>Scan a QR code</b>
              <span>Open Linked Devices and scan with your phone.</span>
            </div>
            <i />
          </button>
          <button
            className={`method-card ${method === 'pairing' ? 'chosen' : ''}`}
            onClick={() => setMethod('pairing')}
          >
            <div className="method-icon lilac">
              <Smartphone size={21} />
            </div>
            <div>
              <b>Use a pairing code</b>
              <span>Connect your phone number without scanning.</span>
            </div>
            <i />
          </button>
          <button
            className="primary-button full"
            onClick={() => setStage('form')}
          >
            Continue <ArrowRight size={16} />
          </button>
        </div>
      ) : stage === 'waiting' ? (
        <div className="waiting-connect">
          {selected?.qr ? (
            <img src={selected.qr} alt="QR autentikasi WhatsApp dari Baileys" />
          ) : selected?.pairing ? (
            <div className="pairing-code">{selected.pairing}</div>
          ) : (
            <div className="qr-placeholder">
              <LoaderCircle className="spin" size={23} />
            </div>
          )}
          <b>
            {selected?.pairing
              ? 'Enter this code on your phone'
              : selected?.qr
                ? 'Scan this code with WhatsApp'
                : 'Preparing your secure connection…'}
          </b>
          <span>
            {selected?.pairing
              ? 'WhatsApp → Linked devices → Link with phone number'
              : selected?.qr
                ? 'WhatsApp → Linked devices → Link a device'
                : 'Keep this window open while Baileys creates a session.'}
          </span>
          <div className="status-pill">
            <i />
            {selected?.qr
              ? 'Waiting for QR Scan'
              : selected?.pairing
                ? 'Waiting for Pairing Code'
                : 'Initializing'}
          </div>
          {!selected?.id && (
            <button className="text-button" onClick={() => setStage('choose')}>
              Back to platforms
            </button>
          )}
        </div>
      ) : stage === 'success' ? (
        <div className="success-state">
          <div className="success-mark">
            <Check size={25} />
          </div>
          <b>Connection is active</b>
          <span>Your Telegram webhook has been set and validated.</span>
          <button className="primary-button" onClick={onClose}>
            Done <Check size={16} />
          </button>
        </div>
      ) : (
        <form className="connect-form" onSubmit={submit}>
          <div className="selected-platform">
            <div
              className={`platform-logo ${type === 'TELEGRAM' ? 'telegram' : 'whatsapp'}`}
            >
              {type === 'TELEGRAM' ? (
                <Send size={21} />
              ) : (
                <MessageCircle size={22} />
              )}
            </div>
            <div>
              <b>{type === 'TELEGRAM' ? 'Telegram bot' : 'WhatsApp bot'}</b>
              <span>
                {type === 'TELEGRAM'
                  ? 'Validated with Telegram Bot API'
                  : 'Baileys device connection'}
              </span>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() =>
                setStage(type === 'WHATSAPP' ? 'method' : 'choose')
              }
            >
              Change
            </button>
          </div>
          <label>
            Bot name
            <input
              name="name"
              placeholder={
                type === 'TELEGRAM'
                  ? 'e.g. Support Assistant'
                  : 'e.g. Main WhatsApp'
              }
              required
              minLength="2"
              maxLength="60"
            />
          </label>
          {type === 'TELEGRAM' ? (
            <>
              <label>
                Bot token
                <input
                  name="token"
                  type="password"
                  placeholder="123456789:ABC…"
                  required
                  autoComplete="off"
                />
              </label>
              <p className="field-hint">
                <LockKeyhole size={14} /> Create or copy a token from{' '}
                <b>@BotFather</b>. Token is encrypted before storage.
              </p>
              <label>
                Owner Telegram ID
                <input
                  name="ownerId"
                  inputMode="numeric"
                  pattern="\d{5,20}"
                  placeholder="123456789"
                  required
                  autoComplete="off"
                />
              </label>
              <p className="field-hint">
                ID Telegram kamu sebagai owner bot. Hanya owner yang bisa
                memakai command /addprem, /delprem, dan /listprem.
              </p>
            </>
          ) : (
            method === 'pairing' && (
              <label>
                Phone number
                <input
                  name="phoneNumber"
                  type="tel"
                  placeholder="628123456789"
                  required
                  pattern="\\+?[1-9][0-9]{7,14}"
                />
                <small>Include your country code. Example: 628123456789</small>
              </label>
            )
          )}
          {error && <div className="inline-error">{error}</div>}
          <button className="primary-button full" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : type === 'TELEGRAM' ? (
              <Link2 size={17} />
            ) : method === 'qr' ? (
              <QrCode size={17} />
            ) : (
              <Smartphone size={17} />
            )}{' '}
            {busy
              ? 'Connecting…'
              : type === 'TELEGRAM'
                ? 'Validate & connect'
                : method === 'qr'
                  ? 'Create QR session'
                  : 'Get pairing code'}{' '}
            <ArrowRight size={16} />
          </button>
        </form>
      )}
    </motion.dialog>
  );
}
function ManageModal({ bot, onClose, onToast, refresh }) {
  const [tab, setTab] = useState('settings'),
    [enabled, setEnabled] = useState(bot.enabled !== false),
    [settings, setSettings] = useState({
      autoReply: true,
      welcomeMessage: '',
      fallbackMessage: '',
      commandPrefix: '.',
    }),
    [commands, setCommands] = useState([]);
  const dialogRef = useRef(null);
  useEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open) el.showModal();
    return () => {
      if (el?.open) el.close();
    };
  }, []);
  useEffect(() => {
    request(`/bots/${bot.id}/settings`)
      .then((r) => {
        setSettings(r.settings || settings);
        setCommands(r.commands || []);
      })
      .catch((e) => onToast(e.message));
  }, [bot.id]);
  async function save() {
    try {
      const r = await request(`/bots/${bot.id}/settings`, {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(r.settings);
      onToast('Pengaturan bot disimpan.');
    } catch (e) {
      onToast(e.message);
    }
  }
  async function add(e) {
    e.preventDefault();
    const form = e.currentTarget,
      f = new FormData(form);
    try {
      const r = await request(`/bots/${bot.id}/commands`, {
        method: 'POST',
        body: JSON.stringify({
          command: f.get('command'),
          response: f.get('response'),
        }),
      });
      setCommands((v) => [...v, r.command]);
      form.reset();
      onToast('Command ditambahkan.');
    } catch (e) {
      onToast(e.message);
    }
  }
  async function del(id) {
    try {
      await request(`/bots/${bot.id}/commands/${id}`, { method: 'DELETE' });
      setCommands((v) => v.filter((c) => c.id !== id));
    } catch (e) {
      onToast(e.message);
    }
  }
  async function toggleBot() {
    try {
      const r = await request(`/bots/${bot.id}/active`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: !enabled }),
      });
      setEnabled(r.bot.enabled);
      onToast(r.bot.enabled ? 'Bot diaktifkan.' : 'Bot dinonaktifkan.');
      refresh();
    } catch (e) {
      onToast(e.message);
    }
  }
  return (
    <motion.dialog
      ref={dialogRef}
      className="modal-card manage-modal"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal-top">
        <div>
          <span className="modal-eyebrow">BOT MANAGEMENT</span>
          <h2>{bot.name}</h2>
          <p>
            {bot.type === 'TELEGRAM' ? 'Telegram bot' : 'WhatsApp device'} ·{' '}
            {bot.status}
          </p>
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Close">
          <X size={19} />
        </button>
      </div>
      <div className="manage-active-row">
        <span
          className={`status-pill ${bot.status === 'Connected' ? 'online' : ''}`}
        >
          <i />
          {bot.status}
        </span>
        <button className="soft-button" onClick={toggleBot}>
          {enabled ? 'Pause bot' : 'Enable bot'}
        </button>
      </div>
      <div className="manage-tabs">
        <button
          className={tab === 'settings' ? 'selected' : ''}
          onClick={() => setTab('settings')}
        >
          <Settings size={15} /> Auto-reply
        </button>
        <button
          className={tab === 'commands' ? 'selected' : ''}
          onClick={() => setTab('commands')}
        >
          <Command size={15} /> Commands
        </button>
        <button
          className={tab === 'send' ? 'selected' : ''}
          onClick={() => setTab('send')}
        >
          <Send size={15} /> Send message
        </button>
      </div>
      {tab === 'settings' ? (
        <div className="manage-content">
          <label className="toggle-row">
            <span>
              <b>Automatic replies</b>
              <small>Reply to messages when no custom command matches.</small>
            </span>
            <input
              type="checkbox"
              checked={Boolean(settings.autoReply)}
              onChange={(e) =>
                setSettings({ ...settings, autoReply: e.target.checked })
              }
            />
          </label>
          <label>
            Welcome message
            <textarea
              value={settings.welcomeMessage || ''}
              onChange={(e) =>
                setSettings({ ...settings, welcomeMessage: e.target.value })
              }
              placeholder="Message sent for /start"
              rows="3"
            />
          </label>
          {bot.type === 'WHATSAPP' && (
            <label>
              Command prefix
              <input
                value={settings.commandPrefix ?? '.'}
                maxLength={8}
                onChange={(e) =>
                  setSettings({ ...settings, commandPrefix: e.target.value })
                }
                placeholder="."
              />
              <small>
                Use . ! / #, another prefix, or leave blank for no prefix.
              </small>
            </label>
          )}
          <label>
            Fallback response
            <textarea
              value={settings.fallbackMessage || ''}
              onChange={(e) =>
                setSettings({ ...settings, fallbackMessage: e.target.value })
              }
              placeholder="Sent when your bot doesn't recognize a message"
              rows="3"
            />
          </label>
          <button className="primary-button" onClick={save}>
            Save settings <Check size={15} />
          </button>
        </div>
      ) : tab === 'commands' ? (
        <div className="manage-content">
          <form onSubmit={add} className="command-form">
            <label>
              Command
              <input name="command" placeholder="help" required />
            </label>
            <label>
              Response
              <textarea
                name="response"
                placeholder="Write your bot's response…"
                required
                rows="2"
              />
            </label>
            <button className="soft-button">
              <Plus size={15} /> Add command
            </button>
          </form>
          <div className="command-list">
            {commands.map((c) => (
              <div key={c.id}>
                <span>
                  <b>/{c.command}</b>
                  <small>{c.response}</small>
                </span>
                <button
                  className="icon-button danger"
                  onClick={() => del(c.id)}
                  aria-label={`Hapus ${c.command}`}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            {!commands.length && (
              <p className="empty-inline">No custom commands yet.</p>
            )}
          </div>
        </div>
      ) : (
        <SendMessage bot={bot} onToast={onToast} />
      )}
    </motion.dialog>
  );
}
function SendMessage({ bot, onToast }) {
  const [sent, setSent] = useState(false);
  async function send(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await request(`/bots/${bot.id}/send`, {
        method: 'POST',
        body: JSON.stringify({ to: f.get('to'), message: f.get('message') }),
      });
      setSent(true);
      e.currentTarget.reset();
      onToast('Pesan berhasil dikirim.');
    } catch (e) {
      onToast(e.message);
    }
  }
  return (
    <form className="manage-content send-form" onSubmit={send}>
      <label>
        {bot.type === 'TELEGRAM' ? 'Chat ID' : 'Phone number'}
        <input
          name="to"
          required
          placeholder={
            bot.type === 'TELEGRAM' ? 'e.g. 123456789' : 'e.g. 628123456789'
          }
        />
        <small>Pesan dikirim melalui koneksi bot aktif.</small>
      </label>
      <label>
        Message
        <textarea
          name="message"
          rows="4"
          required
          maxLength="4000"
          placeholder="Write a message…"
        />
      </label>
      <button className="primary-button">
        <Send size={15} /> Send message
      </button>
      {sent && (
        <span className="sent-note">
          <Check size={14} /> Message sent
        </span>
      )}
    </form>
  );
}
function MenuEditorPage({ bots, notify }) {
  const [platform, setPlatform] = useState('WHATSAPP'),
    [botId, setBotId] = useState(''),
    [menu, setMenu] = useState(null),
    [busy, setBusy] = useState(false);
  const available = bots.filter((b) => b.type === platform);
  useEffect(() => {
    if (!available.some((b) => b.id === botId))
      setBotId(available[0]?.id || '');
  }, [platform, bots]);
  useEffect(() => {
    if (!botId) {
      setMenu(null);
      return;
    }
    request(`/menus?botId=${encodeURIComponent(botId)}`)
      .then((r) =>
        setMenu({ ...r.menu, versionCount: r.versions?.length || 0 }),
      )
      .catch((e) => notify(e.message));
  }, [botId]);
  const cfg = menu?.draft || {},
    set = (key, value) =>
      setMenu((m) => ({ ...m, draft: { ...m.draft, [key]: value } }));
  function applyXeroPreset() {
    const botName = available.find((b) => b.id === botId)?.name || 'LEO BOT';
    setMenu((m) => ({
      ...m,
      draft: {
        ...m.draft,
        theme: 'xero',
        title: `╭━━━⭓「 ${botName} 」⭓━━━╮`,
        subtitle: '「 ✦ BOT MENU ✦ 」',
        welcomeMessage:
          'Selamat datang, {pushName}!\nBot: {botName}\nPlatform: {platform}\nWaktu: {time}',
        mainMenuDescription:
          '╭━━━⭓「 MENU UTAMA 」⭓━━━╮\nPilih salah satu menu berikut:',
        helpMessage: 'Gunakan menu di bawah atau command yang sudah dipublish.',
        ownerMessage: 'Informasi owner bot.',
        informationMessage: 'Bot: {botName}\nPlatform: {platform}',
        productMessage: 'Daftar produk tersedia.',
        statusMessage:
          '「 STATUS BOT 」\n{botName} aktif di {platform}.\nWaktu: {time}',
        errorMessage: 'Terjadi kesalahan. Coba lagi nanti.',
        unknownCommandMessage:
          'Command tidak dikenal. Buka menu untuk melihat pilihan.',
        footerMessage: '╰━━━━━━━━━━━━━━━━━━━━╯\n{date} · {time}',
        maintenanceMessage: 'Bot sedang maintenance.',
        buttons: [
          {
            id: 'xero_settings',
            name: 'Menu Setting',
            emoji: '⚙️',
            callbackData: 'm:xero_settings',
            responseText:
              '╭━━「 MENU SETTING 」━━╮\nPengaturan menu dan command bisa diedit melalui dashboard.\n╰━━━━━━━━━━━━━━━━━━╯',
            actionType: 'TEXT',
            position: 0,
            enabled: true,
            permission: 'PUBLIC',
          },
          {
            id: 'xero_tools',
            name: 'Menu Tools',
            emoji: '🧰',
            callbackData: 'm:xero_tools',
            responseText:
              '╭━━「 MENU TOOLS 」━━╮\nTools yang aktif mengikuti command yang dipublish di dashboard.\n╰━━━━━━━━━━━━━━━━╯',
            actionType: 'TEXT',
            position: 1,
            enabled: true,
            permission: 'PUBLIC',
          },
        ],
      },
    }));
    notify(
      'Preset dimuat ke draft. Edit teks dan tombol, lalu simpan atau publish.',
    );
  }
  async function save(publish = false) {
    if (!menu || busy) return;
    setBusy(true);
    try {
      const saved = await request(menu.id ? `/menus/${menu.id}` : '/menus', {
        method: menu.id ? 'PUT' : 'POST',
        body: JSON.stringify(
          menu.id ? { config: menu.draft } : { botId, config: menu.draft },
        ),
      });
      let item = saved.menu;
      if (publish) {
        item = (await request(`/menus/${item.id}/publish`, { method: 'POST' }))
          .menu;
      }
      setMenu({
        ...item,
        versionCount: (menu.versionCount || 0) + (publish ? 1 : 0),
      });
      notify(publish ? 'Menu published.' : 'Draft tersimpan.');
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function reset() {
    if (!menu?.id) return;
    try {
      const r = await request(`/menus/${menu.id}/reset`, { method: 'POST' });
      setMenu(r.menu);
      notify('Draft dikembalikan ke versi published.');
    } catch (e) {
      notify(e.message);
    }
  }
  async function restorePrevious() {
    if (
      !menu?.id ||
      !window.confirm('Restore the previous published version into this draft?')
    )
      return;
    try {
      const r = await request(`/menus/${menu.id}/restore-previous`, {
        method: 'POST',
      });
      setMenu({ ...menu, draft: r.menu.draft });
      notify(`Versi ${r.restoredVersion} dimuat ke draft.`);
    } catch (e) {
      notify(e.message);
    }
  }
  async function deleteMenu() {
    if (
      !menu?.id ||
      !window.confirm('Hapus konfigurasi menu dan pulihkan menu bawaan?')
    )
      return;
    try {
      await request(`/menus/${menu.id}`, { method: 'DELETE' });
      const r = await request(`/menus?botId=${encodeURIComponent(botId)}`);
      setMenu(r.menu);
      notify('Konfigurasi menu direset ke bawaan.');
    } catch (e) {
      notify(e.message);
    }
  }
  function move(from, to) {
    const list = [...(cfg.buttons || [])];
    if (to < 0 || to >= list.length) return;
    const [x] = list.splice(from, 1);
    list.splice(to, 0, x);
    set(
      'buttons',
      list.map((b, i) => ({ ...b, position: i })),
    );
  }
  function addButton() {
    set('buttons', [
      ...(cfg.buttons || []),
      {
        id: `button_${Date.now()}`,
        name: 'Tombol baru',
        emoji: '✨',
        callbackData: `m:${Date.now()}`,
        responseText: 'Respons tombol baru.',
        actionType: 'TEXT',
        position: (cfg.buttons || []).length,
        enabled: true,
      },
    ]);
  }
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="date-line">WORKSPACE · BOT CONFIGURATION</div>
          <h1>
            Menu Editor <span>✳</span>
          </h1>
          <p>Atur teks dan tombol menu untuk tiap bot.</p>
        </div>
        <label className="bot-select-label">
          Bot
          <select value={botId} onChange={(e) => setBotId(e.target.value)}>
            {available.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="config-tabs" aria-label="Platform menu">
        {[['WHATSAPP', 'WhatsApp Menu Editor']].map(([v, label]) => (
          <button
            type="button"
            aria-pressed={platform === v}
            className={platform === v ? 'active' : ''}
            key={v}
            onClick={() => setPlatform(v)}
          >
            {label}
          </button>
        ))}
      </div>
      {!available.length ? (
        <div className="panel config-empty">
          Connect a {platform === 'TELEGRAM' ? 'Telegram' : 'WhatsApp'} bot to
          edit its menu.
        </div>
      ) : cfg.title === undefined ? (
        <div className="panel config-empty">Loading menu…</div>
      ) : (
        <div className="config-layout">
          <section className="panel config-form">
            <div className="panel-head">
              <div>
                <h3>Menu text</h3>
                <p>Changes appear in the preview as you type.</p>
              </div>
            </div>
            <div className="menu-preset">
              <div>
                <b>Menu style</b>
                <small>
                  Preset ini hanya mengubah draft; teks dan tombol bisa diedit
                  setelah diterapkan.
                </small>
              </div>
              <button
                type="button"
                className="soft-button"
                onClick={applyXeroPreset}
              >
                Apply XeroAngel style
              </button>
            </div>
            {[
              ['title', 'Menu title'],
              ['subtitle', 'Menu subtitle'],
              ['welcomeMessage', 'Welcome message'],
              ['mainMenuDescription', 'Main menu description'],
              ['helpMessage', 'Help message'],
              ['ownerMessage', 'Owner message'],
              ['informationMessage', 'Information message'],
              ['productMessage', 'Product message'],
              ['statusMessage', 'Status message'],
              ['errorMessage', 'Error message'],
              ['unknownCommandMessage', 'Unknown command message'],
              ['footerMessage', 'Footer message'],
              ['maintenanceMessage', 'Maintenance message'],
            ].map(([key, label]) => (
              <label key={key}>
                {label}
                <textarea
                  rows={key === 'title' || key === 'subtitle' ? 1 : 2}
                  value={cfg[key] || ''}
                  onChange={(e) => set(key, e.target.value)}
                />
              </label>
            ))}
            <div className="panel-head button-manager-head">
              <div>
                <h3>Buttons</h3>
                <p>Edit the name, emoji, response, order, and status.</p>
              </div>
              <button className="soft-button" onClick={addButton}>
                <Plus size={15} /> Add button
              </button>
            </div>
            <div className="editor-buttons">
              {(cfg.buttons || []).map((button, index) => (
                <article
                  key={button.id}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData('text/plain', String(index))
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    move(Number(e.dataTransfer.getData('text/plain')), index);
                  }}
                >
                  <div className="button-row-actions">
                    <span>⠿ {index + 1}</span>
                    <label className="switch-label">
                      <input
                        type="checkbox"
                        checked={button.enabled !== false}
                        onChange={(e) =>
                          set(
                            'buttons',
                            cfg.buttons.map((b, i) =>
                              i === index
                                ? { ...b, enabled: e.target.checked }
                                : b,
                            ),
                          )
                        }
                      />
                      Enabled
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        set('buttons', [
                          ...cfg.buttons.slice(0, index + 1),
                          {
                            ...button,
                            id: `${button.id}_copy_${Date.now()}`,
                            position: index + 1,
                          },
                          ...cfg.buttons
                            .slice(index + 1)
                            .map((b, i) => ({ ...b, position: index + i + 2 })),
                        ])
                      }
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => move(index, index - 1)}
                      aria-label="Move button up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => move(index, index + 1)}
                      aria-label="Move button down"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        set(
                          'buttons',
                          cfg.buttons.filter((_, i) => i !== index),
                        )
                      }
                      aria-label="Delete button"
                    >
                      ×
                    </button>
                  </div>
                  <div className="editor-button-fields">
                    <label>
                      Emoji
                      <input
                        value={button.emoji || ''}
                        maxLength={12}
                        onChange={(e) =>
                          set(
                            'buttons',
                            cfg.buttons.map((b, i) =>
                              i === index ? { ...b, emoji: e.target.value } : b,
                            ),
                          )
                        }
                      />
                    </label>
                    <label>
                      Button name
                      <input
                        value={button.name || ''}
                        maxLength={80}
                        onChange={(e) =>
                          set(
                            'buttons',
                            cfg.buttons.map((b, i) =>
                              i === index ? { ...b, name: e.target.value } : b,
                            ),
                          )
                        }
                      />
                    </label>
                  </div>
                  <label>
                    Response
                    <textarea
                      rows="2"
                      value={button.responseText || ''}
                      onChange={(e) =>
                        set(
                          'buttons',
                          cfg.buttons.map((b, i) =>
                            i === index
                              ? { ...b, responseText: e.target.value }
                              : b,
                          ),
                        )
                      }
                    />
                  </label>
                </article>
              ))}
            </div>
            <div className="config-actions">
              <button
                className="soft-button"
                onClick={reset}
                disabled={!menu?.id}
              >
                Reset draft
              </button>
              <button
                className="soft-button"
                onClick={restorePrevious}
                disabled={(menu.versionCount || 0) < 2}
              >
                Restore previous version
              </button>
              <button
                className="soft-button"
                onClick={deleteMenu}
                disabled={!menu?.id}
              >
                Delete menu
              </button>
              <button
                className="soft-button"
                onClick={() => save(false)}
                disabled={busy}
              >
                Save draft
              </button>
              <button
                className="primary-button"
                onClick={() => save(true)}
                disabled={busy}
              >
                Publish / Apply to bot
              </button>
            </div>
          </section>
          <section
            className={`panel live-preview ${platform === 'TELEGRAM' ? 'telegram-preview' : 'whatsapp-preview'}`}
          >
            <div className="panel-head">
              <div>
                <h3>Live preview</h3>
                <p>
                  {platform === 'TELEGRAM' ? 'Telegram chat' : 'WhatsApp chat'}
                </p>
              </div>
              <span className="live-label">
                <i /> PREVIEW
              </span>
            </div>
            <div className="chat-preview">
              <div
                className={`chat-preview-head ${cfg.theme === 'xero' ? 'xero-preview-head' : ''}`}
              >
                {cfg.title || 'Bot'} <small>bot</small>
              </div>
              <div
                className={`chat-bubble ${cfg.theme === 'xero' ? 'xero-preview-bubble' : ''}`}
              >
                {cfg.theme === 'xero' && (
                  <div className="xero-preview-subtitle">{cfg.subtitle}</div>
                )}
                <b>{cfg.title}</b>
                <br />
                {cfg.welcomeMessage}
                <br />
                <br />
                {cfg.mainMenuDescription}
                <div
                  className={`preview-buttons ${platform === 'TELEGRAM' ? 'telegram-buttons' : ''}`}
                >
                  {(cfg.buttons || [])
                    .filter((b) => b.enabled !== false)
                    .sort((a, b) => a.position - b.position)
                    .map((b, index) => (
                      <div className="preview-button" key={b.id}>
                        {platform === 'WHATSAPP'
                          ? `${b.number || index + 1}. `
                          : ''}
                        {b.emoji} {b.name}
                      </div>
                    ))}
                </div>
                <small>{cfg.footerMessage}</small>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
function CommandManagerPage({ bots, notify }) {
  const [platform, setPlatform] = useState('TELEGRAM'),
    [botId, setBotId] = useState(''),
    [items, setItems] = useState([]),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState('all'),
    [editing, setEditing] = useState(null),
    [dialogOpen, setDialogOpen] = useState(false),
    [form, setForm] = useState({
      command: '',
      prefix: '/',
      description: '',
      response: '',
      permission: 'PUBLIC',
      commandType: 'TEXT',
    });
  const dialogRef = useRef(null);
  useEffect(() => {
    const d = dialogRef.current;
    if (dialogOpen && !d?.open) d?.showModal();
    else if (!dialogOpen && d?.open) d.close();
  }, [dialogOpen]);
  const available = bots.filter((b) => b.type === platform);
  useEffect(() => {
    if (!available.some((b) => b.id === botId))
      setBotId(available[0]?.id || '');
  }, [platform, bots]);
  async function load() {
    if (!botId) {
      setItems([]);
      return;
    }
    try {
      const r = await request(`/commands?botId=${encodeURIComponent(botId)}`);
      setItems(r.commands);
    } catch (e) {
      notify(e.message);
    }
  }
  useEffect(() => {
    load();
  }, [botId]);
  function open(item = null) {
    setDialogOpen(true);
    setEditing(item?.id || null);
    setForm(
      item
        ? {
            command: item.command,
            prefix: item.prefix || '/',
            description: item.description || '',
            response: item.response,
            permission: item.permission || 'PUBLIC',
            commandType: item.commandType || 'TEXT',
          }
        : {
            command: '',
            prefix: platform === 'TELEGRAM' ? '/' : '.',
            description: '',
            response: '',
            permission: 'PUBLIC',
            commandType: 'TEXT',
          },
    );
  }
  async function submit(e) {
    e.preventDefault();
    try {
      if (editing)
        await request(`/commands/${editing}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      else
        await request('/commands', {
          method: 'POST',
          body: JSON.stringify({ ...form, botId, platform, published: true }),
        });
      notify(
        editing ? 'Command diperbarui.' : 'Command ditambahkan dan dipublish.',
      );
      setEditing(null);
      setDialogOpen(false);
      await load();
    } catch (e) {
      notify(e.message);
    }
  }
  async function action(item, action) {
    try {
      if (action === 'delete') {
        if (!window.confirm(`Hapus ${item.prefix}${item.command}?`)) return;
        await request(`/commands/${item.id}`, { method: 'DELETE' });
        notify('Command dihapus.');
      } else if (action === 'duplicate') {
        await request('/commands', {
          method: 'POST',
          body: JSON.stringify({
            ...item,
            botId,
            command: `${item.command}_copy`,
            published: false,
          }),
        });
        notify('Salinan draft dibuat.');
      } else if (action === 'test') {
        const r = await request(`/commands/${item.id}/test`, {
          method: 'POST',
        });
        window.alert(r.preview);
      } else {
        await request(`/commands/${item.id}/${action}`, { method: 'POST' });
        notify(`Command ${action} berhasil.`);
      }
      await load();
    } catch (e) {
      notify(e.message);
    }
  }
  const filtered = items.filter(
    (i) =>
      (!query ||
        `${i.command} ${i.description}`
          .toLowerCase()
          .includes(query.toLowerCase())) &&
      (status === 'all' ||
        (status === 'enabled'
          ? i.enabled && !i.published
          : status === 'published'
            ? i.enabled && i.published
            : !i.enabled)),
  );
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="date-line">WORKSPACE · AUTOMATION</div>
          <h1>
            Command Manager <span>✳</span>
          </h1>
          <p>Kelola command Telegram dan WhatsApp per bot.</p>
        </div>
        <button
          className="primary-button"
          onClick={() => open()}
          disabled={!botId}
        >
          <Plus size={16} /> Add command
        </button>
      </div>
      <div className="config-tabs" aria-label="Platform command">
        {[
          ['TELEGRAM', 'Telegram Commands'],
          ['WHATSAPP', 'WhatsApp Commands'],
        ].map(([v, label]) => (
          <button
            type="button"
            aria-pressed={platform === v}
            className={platform === v ? 'active' : ''}
            key={v}
            onClick={() => setPlatform(v)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="command-toolbar">
        <label>
          Bot
          <select value={botId} onChange={(e) => setBotId(e.target.value)}>
            {available.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Search
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a command"
          />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            <option value="published">Published</option>
            <option value="enabled">Draft</option>
            <option value="disabled">Disabled</option>
          </select>
        </label>
      </div>
      {dialogOpen && (
        <dialog
          ref={dialogRef}
          className="command-dialog"
          aria-labelledby="command-dialog-title"
          onCancel={(e) => {
            e.preventDefault();
            setDialogOpen(false);
            setEditing(null);
          }}
        >
          <form onSubmit={submit}>
            <div className="panel-head">
              <div>
                <h3 id="command-dialog-title">
                  {editing ? 'Edit command' : 'Add command'}
                </h3>
                <p>Command changes apply only to this bot.</p>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => {
                  setEditing(null);
                  setDialogOpen(false);
                }}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <CommandFields form={form} setForm={setForm} platform={platform} />
            <div className="config-actions">
              <button
                type="button"
                className="soft-button"
                onClick={() => {
                  setEditing(null);
                  setDialogOpen(false);
                }}
              >
                Cancel
              </button>
              <button className="primary-button">Save command</button>
            </div>
          </form>
        </dialog>
      )}
      <div
        className="panel command-table-wrap"
        role="region"
        aria-label="Command list"
        tabIndex="0"
      >
        <table className="command-table">
          <caption>
            Commands for{' '}
            {available.find((b) => b.id === botId)?.name || 'selected bot'}
          </caption>
          <thead>
            <tr>
              <th scope="col">Command</th>
              <th scope="col">Platform</th>
              <th scope="col">Bot</th>
              <th scope="col">Permission</th>
              <th scope="col">Status</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((item) => (
              <tr key={item.id}>
                <th scope="row">
                  {item.prefix}
                  {item.command}
                  <small>{item.description}</small>
                </th>
                <td data-label="Platform">{platform}</td>
                <td data-label="Bot">
                  {item.bot?.name ||
                    available.find((b) => b.id === botId)?.name}
                </td>
                <td data-label="Permission">{item.permission}</td>
                <td data-label="Status">
                  {item.enabled
                    ? item.published
                      ? 'Published'
                      : 'Draft'
                    : 'Disabled'}
                </td>
                <td data-label="Action" className="row-actions">
                  <button onClick={() => open(item)}>Edit</button>
                  <button onClick={() => action(item, 'duplicate')}>
                    Duplicate
                  </button>
                  <button onClick={() => action(item, 'test')}>Test</button>
                  <button
                    onClick={() =>
                      action(item, item.enabled ? 'disable' : 'enable')
                    }
                  >
                    {item.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button onClick={() => action(item, 'publish')}>
                    Publish
                  </button>
                  <button onClick={() => action(item, 'delete')}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && (
          <div className="config-empty">No commands match these filters.</div>
        )}
      </div>
      <button
        className="soft-button add-command-bottom"
        onClick={() => open()}
        disabled={!botId}
      >
        <Plus size={15} /> Add command
      </button>
    </>
  );
}
function CommandFields({ form, setForm, platform }) {
  return (
    <div className="command-fields">
      <label>
        Command name
        <input
          required
          maxLength={32}
          value={form.command}
          onChange={(e) =>
            setForm({
              ...form,
              command: e.target.value.replace(/^[/!.#]+/, ''),
            })
          }
          placeholder="ping"
        />
      </label>
      <label>
        Prefix
        <input
          value={platform === 'TELEGRAM' ? '/' : form.prefix}
          disabled={platform === 'TELEGRAM'}
          onChange={(e) => setForm({ ...form, prefix: e.target.value })}
        />
      </label>
      <label>
        Description
        <input
          maxLength={200}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </label>
      <label>
        Permission
        <select
          value={form.permission}
          onChange={(e) => setForm({ ...form, permission: e.target.value })}
        >
          <option>PUBLIC</option>
          <option>ADMIN</option>
          <option>OWNER</option>
          <option>PREMIUM</option>
        </select>
      </label>
      <label>
        Command type
        <select
          value={form.commandType}
          onChange={(e) => setForm({ ...form, commandType: e.target.value })}
        >
          {[
            'TEXT',
            'MENU',
            'BUTTON',
            ...(platform === 'TELEGRAM' ? ['IMAGE', 'DOCUMENT'] : []),
            'LINK',
            'ACTION',
          ].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label className="command-response">
        Response
        <textarea
          required
          rows={4}
          value={form.response}
          onChange={(e) => setForm({ ...form, response: e.target.value })}
          placeholder="Supports {args}, {pushName}, {botName}, and other placeholders"
        />
      </label>
    </div>
  );
}
function TemplatesPage({ bots, notify }) {
  const [data, setData] = useState({ commands: [], messages: [] });
  const [kind, setKind] = useState('command'),
    [botId, setBotId] = useState('');
  const presets = [
    ['Basic Menu', 'menu', 'Pilih menu utama.'],
    ['Ping', 'ping', 'Pong!'],
    ['Owner', 'owner', 'Hubungi owner bot.'],
    ['Information', 'info', 'Informasi bot: {botName}'],
    ['Product', 'produk', 'Daftar produk tersedia.'],
    ['Help', 'help', 'Kirim command untuk melihat bantuan.'],
    ['Status', 'status', 'Bot {botName} aktif di {platform}.'],
    ['Welcome', 'start', 'Halo {pushName}, selamat datang!'],
  ];
  async function load() {
    try {
      setData(await request('/templates'));
    } catch (e) {
      notify(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function saveDefault(p) {
    try {
      await request('/templates', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'command',
          name: p[0],
          command: p[1],
          response: p[2],
          platform: null,
        }),
      });
      notify('Template disimpan.');
      load();
    } catch (e) {
      notify(e.message);
    }
  }
  async function remove(t, k) {
    try {
      await request(`/templates/${t.id}?kind=${k}`, { method: 'DELETE' });
      load();
    } catch (e) {
      notify(e.message);
    }
  }
  const list = kind === 'command' ? data.commands : data.messages;
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="date-line">WORKSPACE · REUSABLE CONTENT</div>
          <h1>
            Templates <span>✳</span>
          </h1>
          <p>
            Simpan template untuk dipakai kemudian; template tidak mengubah bot
            sampai dipasang.
          </p>
        </div>
      </div>
      <div className="config-tabs" aria-label="Template type">
        <button
          type="button"
          aria-pressed={kind === 'command'}
          className={kind === 'command' ? 'active' : ''}
          onClick={() => setKind('command')}
        >
          Command templates
        </button>
        <button
          type="button"
          aria-pressed={kind === 'message'}
          className={kind === 'message' ? 'active' : ''}
          onClick={() => setKind('message')}
        >
          Message templates
        </button>
      </div>
      <section className="panel template-section template-create">
        <div className="panel-head">
          <div>
            <h3>Create a custom {kind} template</h3>
            <p>This only saves a template; it does not change a live bot.</p>
          </div>
        </div>
        <label>
          Template name
          <input
            name="name"
            required
            maxLength="80"
            placeholder="My template"
          />
        </label>
        {kind === 'command' && (
          <label>
            Command name
            <input name="command" required maxLength="32" placeholder="hello" />
          </label>
        )}
        <label>
          {kind === 'command' ? 'Response' : 'Message content'}
          <textarea
            name={kind === 'command' ? 'response' : 'content'}
            required
            rows="3"
            placeholder="Use placeholders such as {pushName} and {args}"
          />
        </label>
        <button
          className="soft-button"
          onClick={async (e) => {
            const form = e.currentTarget.closest('.template-create'),
              get = (name) => form.querySelector(`[name="${name}"]`)?.value;
            try {
              await request('/templates', {
                method: 'POST',
                body: JSON.stringify({
                  kind,
                  name: get('name'),
                  command: get('command'),
                  response: get('response'),
                  content: get('content'),
                }),
              });
              form
                .querySelectorAll('input,textarea')
                .forEach((el) => (el.value = ''));
              notify('Template disimpan.');
              load();
            } catch (err) {
              notify(err.message);
            }
          }}
        >
          Save custom template
        </button>
      </section>
      <section className="panel template-section">
        <div className="panel-head">
          <div>
            <h3>
              {kind === 'command'
                ? 'Starter command templates'
                : 'Message templates'}
            </h3>
            <p>Choose a template to save it in your library.</p>
          </div>
        </div>
        {kind === 'command' ? (
          <div className="template-grid">
            {presets.map((p) => (
              <article key={p[1]}>
                <b>{p[0]}</b>
                <code>/{p[1]}</code>
                <p>{p[2]}</p>
                <button className="soft-button" onClick={() => saveDefault(p)}>
                  Save template
                </button>
              </article>
            ))}
          </div>
        ) : (
          <div className="template-grid">
            {[
              ['Simple', '{pushName}, {args}'],
              ['Modern', '✨ {botName}\n{args}'],
              ['Premium', '╭━━ {botName} ━━╮\n{args}'],
              ['Minimalist', '{args}'],
              ['Custom', 'Tulis format pesan Anda'],
            ].map(([name, content]) => (
              <article key={name}>
                <b>{name}</b>
                <p>{content}</p>
                <button
                  className="soft-button"
                  onClick={async () => {
                    try {
                      await request('/templates', {
                        method: 'POST',
                        body: JSON.stringify({
                          kind: 'message',
                          name,
                          content,
                        }),
                      });
                      notify(`${name} template saved.`);
                      load();
                    } catch (e) {
                      notify(e.message);
                    }
                  }}
                >
                  Save template
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="panel template-section">
        <div className="panel-head">
          <div>
            <h3>Your saved {kind} templates</h3>
            <p>{list.length} templates</p>
          </div>
        </div>
        {kind === 'command' && (
          <label>
            Apply a saved command to this bot
            <select value={botId} onChange={(e) => setBotId(e.target.value)}>
              <option value="">Choose bot</option>
              {bots.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} · {b.type}
                </option>
              ))}
            </select>
          </label>
        )}
        {list.map((t) => (
          <article className="saved-template" key={t.id}>
            <div>
              <b>{t.name}</b>
              <code>{kind === 'command' ? `/${t.command}` : t.content}</code>
            </div>
            <div className="template-actions">
              <button
                className="soft-button"
                onClick={async () => {
                  const name = window.prompt('Template name', t.name);
                  if (name === null) return;
                  const content = window.prompt(
                    kind === 'command' ? 'Command response' : 'Message content',
                    kind === 'command' ? t.response : t.content,
                  );
                  if (content === null) return;
                  try {
                    await request(`/templates/${t.id}`, {
                      method: 'PUT',
                      body: JSON.stringify({
                        kind,
                        name,
                        command: t.command,
                        response: content,
                        content,
                      }),
                    });
                    notify('Template diperbarui.');
                    load();
                  } catch (e) {
                    notify(e.message);
                  }
                }}
              >
                Edit
              </button>
              <button
                className="soft-button"
                onClick={async () => {
                  try {
                    await request('/templates', {
                      method: 'POST',
                      body: JSON.stringify(
                        kind === 'command'
                          ? {
                              kind,
                              name: `${t.name} copy`,
                              platform: t.platform,
                              command: t.command,
                              response: t.response,
                              permission: t.permission,
                              commandType: t.commandType,
                            }
                          : {
                              kind,
                              name: `${t.name} copy`,
                              platform: t.platform,
                              content: t.content,
                            },
                      ),
                    });
                    notify('Template duplicated.');
                    load();
                  } catch (e) {
                    notify(e.message);
                  }
                }}
              >
                Duplicate
              </button>
              {kind === 'command' && (
                <button
                  className="soft-button"
                  disabled={!botId}
                  onClick={async () => {
                    const bot = bots.find((b) => b.id === botId);
                    if (
                      !bot ||
                      !window.confirm(
                        `Create /${t.command} as a draft command for ${bot.name}?`,
                      )
                    )
                      return;
                    try {
                      await request('/commands', {
                        method: 'POST',
                        body: JSON.stringify({
                          botId,
                          command: t.command,
                          response: t.response,
                          permission: t.permission,
                          commandType: t.commandType,
                          published: false,
                        }),
                      });
                      notify(
                        'Draft command created. Publish it in Command Manager when ready.',
                      );
                    } catch (e) {
                      notify(e.message);
                    }
                  }}
                >
                  Use on bot
                </button>
              )}
              <button
                className="icon-button danger"
                onClick={() => remove(t, kind)}
              >
                Delete
              </button>
            </div>
          </article>
        ))}
        {!list.length && (
          <p className="config-empty">No saved templates yet.</p>
        )}
      </section>
    </>
  );
}
function relative(date) {
  if (!date) return 'Just now';
  const m = Math.max(0, Math.floor((Date.now() - new Date(date)) / 60000));
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.floor(m / 60)}h ago`;
  return `${Math.floor(m / 1440)}d ago`;
}
export default App;
