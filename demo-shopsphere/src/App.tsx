import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowRight, ArrowUpRight, BadgeCheck, Check, ChevronDown, ChevronLeft,
  ChevronRight, CircleHelp, Cpu, Heart, MapPin, Menu, Minus, Moon, PackageCheck,
  Plus, Search, ShieldCheck, ShoppingBag, ShoppingCart, SlidersHorizontal, Sparkles,
  Star, Sun, Truck, UserRound, X, Zap
} from 'lucide-react';

const API_BASE_URL = 'http://localhost:3000/api/v1';
const STORAGE_KEY = 'shopsphere.sdk-key';
const SESSION_ID = `shopsphere_${Date.now().toString(36)}`;

type Plan = 'free' | 'premium' | 'enterprise';
type Country = 'India' | 'Singapore' | 'US' | 'UK';
type Device = 'desktop' | 'mobile' | 'tablet';
type UserContext = { userId: string; plan: Plan; country: Country; device: Device };
type FlagValue = {
  flagKey: string;
  value: unknown;
  reason: string;
  configVersion: number;
};
type FlagMap = Record<string, FlagValue>;
type ConnectionState = { kind: 'missing' | 'connecting' | 'connected' | 'error'; latency?: number; message?: string };
type Product = {
  id: string;
  name: string;
  category: string;
  detail: string;
  price: number;
  originalPrice: number;
  rating: number;
  reviews: string;
  badge?: string;
  image: string;
  color: string;
};

const defaults: FlagMap = {
  checkout_banner_copy: { flagKey: 'checkout_banner_copy', value: 'A little joy, delivered. Free shipping over ₹999.', reason: 'LOCAL_FALLBACK', configVersion: 0 },
  new_checkout: { flagKey: 'new_checkout', value: false, reason: 'LOCAL_FALLBACK', configVersion: 0 },
  ai_search_bar: { flagKey: 'ai_search_bar', value: false, reason: 'LOCAL_FALLBACK', configVersion: 0 },
  dark_mode_v2: { flagKey: 'dark_mode_v2', value: false, reason: 'LOCAL_FALLBACK', configVersion: 0 }
};

const products: Product[] = [
  { id: 'headphones', name: 'QuietComfort Wireless Headphones', category: 'Audio', detail: 'Immersive sound · 30-hour battery', price: 8499, originalPrice: 11999, rating: 4.8, reviews: '2.4k', badge: 'BESTSELLER', image: 'photo-1505740420928-5e560c06d30e', color: '#f1e8da' },
  { id: 'watch', name: 'Series 9 Smart Watch', category: 'Wearables', detail: 'Always-on display · Health tracking', price: 12999, originalPrice: 18999, rating: 4.7, reviews: '1.8k', badge: 'NEW DROP', image: 'photo-1523275335684-37898b6baf30', color: '#e8e9e9' },
  { id: 'speaker', name: 'SoundLink Mini Speaker', category: 'Audio', detail: 'Big sound, beautifully compact', price: 4299, originalPrice: 5999, rating: 4.6, reviews: '946', image: 'photo-1608043152269-423dbba4e7e1', color: '#e6e9ec' },
  { id: 'camera', name: 'Instax Mini 12 Camera', category: 'Lifestyle', detail: 'Point, shoot, keep the moment', price: 6999, originalPrice: 8999, rating: 4.9, reviews: '3.2k', badge: 'TOP RATED', image: 'photo-1516035069371-29a1b244cc32', color: '#f5e1db' },
  { id: 'lamp', name: 'Aura Ambient Desk Lamp', category: 'Home', detail: 'Warm light · Touch dimmer', price: 2499, originalPrice: 3499, rating: 4.5, reviews: '512', image: 'photo-1507473885765-e6ed057f782c', color: '#f1eadc' },
  { id: 'keyboard', name: 'Studio Mechanical Keyboard', category: 'Computers', detail: 'Tactile switches · Wireless', price: 5799, originalPrice: 7999, rating: 4.7, reviews: '781', badge: '−28%', image: 'photo-1587829741301-dc798b83add3', color: '#e5e9f1' },
  { id: 'backpack', name: 'Everyday Carry Backpack', category: 'Lifestyle', detail: 'Weatherproof · 16-inch laptop sleeve', price: 3199, originalPrice: 4499, rating: 4.6, reviews: '1.1k', image: 'photo-1553062407-98eeb64c6a62', color: '#e6e4df' },
  { id: 'tablet', name: 'Paperwhite E-Reader', category: 'Computers', detail: 'Glare-free screen · Weeks of battery', price: 9999, originalPrice: 13999, rating: 4.8, reviews: '5.6k', badge: 'FAN FAVORITE', image: 'photo-1544244015-0df4b3ffc6b0', color: '#e4e9e8' },
  { id: 'bottle', name: 'Hydro Steel Bottle · 750ml', category: 'Home', detail: 'Cold for 24h · Leak-proof lid', price: 1299, originalPrice: 1799, rating: 4.4, reviews: '638', image: 'photo-1602143407151-7111542de6e8', color: '#e3ece8' }
];

const presets: UserContext[] = [
  { userId: 'customer_1001', plan: 'premium', country: 'India', device: 'desktop' },
  { userId: 'customer_1002', plan: 'free', country: 'India', device: 'desktop' },
  { userId: 'customer_1003', plan: 'premium', country: 'Singapore', device: 'mobile' }
];
const categories = ['All finds', 'Audio', 'Wearables', 'Computers', 'Lifestyle', 'Home'];
const aiFilters = ['Popular picks', 'Under ₹5,000', 'Top rated', 'Work from anywhere'];

function readSavedUser(): UserContext {
  try {
    const saved = JSON.parse(window.localStorage.getItem('shopsphere.user-context') ?? 'null') as Partial<UserContext> | null;
    if (
      saved &&
      typeof saved.userId === 'string' &&
      ['free', 'premium', 'enterprise'].includes(saved.plan ?? '') &&
      ['India', 'Singapore', 'US', 'UK'].includes(saved.country ?? '') &&
      ['desktop', 'mobile', 'tablet'].includes(saved.device ?? '')
    ) {
      return saved as UserContext;
    }
  } catch {
    return presets[0];
  }
  return presets[0];
}

function readSavedKey(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function money(value: number): string {
  return `₹${value.toLocaleString('en-IN')}`;
}

function eventId(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `event_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function App() {
  const [sdkKeyInput, setSdkKeyInput] = useState(readSavedKey);
  const [sdkKey, setSdkKey] = useState(readSavedKey);
  const [connection, setConnection] = useState<ConnectionState>(
    readSavedKey() ? { kind: 'connecting' } : { kind: 'missing' }
  );
  const [user, setUser] = useState<UserContext>(readSavedUser);
  const [flags, setFlags] = useState<FlagMap>(defaults);
  const [modal, setModal] = useState<'user' | 'checkout' | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [draftUser, setDraftUser] = useState<UserContext>(presets[0]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [category, setCategory] = useState('All finds');
  const [query, setQuery] = useState('');
  const [checkoutStep, setCheckoutStep] = useState(0);
  const [notice, setNotice] = useState('');
  const [telemetryError, setTelemetryError] = useState('');
  const [saved, setSaved] = useState<string[]>([]);
  const [configChangeCounter, setConfigChangeCounter] = useState(0);
  const latestEvaluation = useRef(0);
  const exposureSignature = useRef('');

  const darkMode = flags.dark_mode_v2.value === true;
  const newCheckout = flags.new_checkout.value === true;
  const aiSearch = flags.ai_search_bar.value === true;
  const bannerCopy = typeof flags.checkout_banner_copy.value === 'string'
    ? flags.checkout_banner_copy.value
    : String(defaults.checkout_banner_copy.value);
  const itemCount = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);
  const subtotal = products.reduce((sum, product) => sum + product.price * (cart[product.id] ?? 0), 0);

  const visibleProducts = useMemo(() => {
    const text = query.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = category === 'All finds' || product.category === category;
      const matchesText = !text || `${product.name} ${product.category} ${product.detail}`.toLowerCase().includes(text);
      return matchesCategory && matchesText;
    });
  }, [category, query]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 3400);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    const requestId = ++latestEvaluation.current;
    if (!sdkKey) {
      setConnection({ kind: 'missing' });
      setFlags(defaults);
      return;
    }

    const controller = new AbortController();
    const startedAt = performance.now();
    setConnection({ kind: 'connecting' });
    fetch(`${API_BASE_URL}/evaluate/batch`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'X-SDK-Key': sdkKey },
      body: JSON.stringify({
        flags: [
          { flagKey: 'checkout_banner_copy', fallbackValue: defaults.checkout_banner_copy.value },
          { flagKey: 'new_checkout', fallbackValue: false },
          { flagKey: 'ai_search_bar', fallbackValue: false },
          { flagKey: 'dark_mode_v2', fallbackValue: false }
        ],
        context: {
          userId: user.userId,
          attributes: { plan: user.plan, country: user.country, device: user.device }
        }
      })
    })
      .then(async (response) => {
        const payload = await response.json() as { results?: FlagValue[]; message?: string; error?: string };
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? `HTTP ${response.status}`);
        if (!Array.isArray(payload.results)) throw new Error('The API returned an invalid batch evaluation response.');
        if (latestEvaluation.current !== requestId) return;
        const nextFlags = { ...defaults };
        for (const result of payload.results) {
          if (result && typeof result.flagKey === 'string' && result.flagKey in nextFlags) {
            nextFlags[result.flagKey] = result;
          }
        }
        setFlags(nextFlags);
        setConnection({ kind: 'connected', latency: Math.round(performance.now() - startedAt) });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || latestEvaluation.current !== requestId) return;
        setConnection({
          kind: 'error',
          latency: Math.round(performance.now() - startedAt),
          message: error instanceof Error ? error.message : 'Unable to reach the Feature Flag API.'
        });
      });

    return () => controller.abort();
  }, [configChangeCounter, sdkKey, user]);

  useEffect(() => {
    if (!sdkKey) return;
    const stream = new EventSource(`${API_BASE_URL}/sdk/stream?sdkKey=${encodeURIComponent(sdkKey)}`);
    stream.addEventListener('config_updated', () => setConfigChangeCounter((current) => current + 1));
    return () => stream.close();
  }, [sdkKey]);

  useEffect(() => {
    if (!sdkKey) return;
    const renderedFlags = Object.values(flags).filter((flag) => flag.configVersion > 0);
    const signature = `${user.userId}:${renderedFlags.map((flag) => `${flag.flagKey}:${flag.configVersion}:${JSON.stringify(flag.value)}`).join('|')}`;
    if (!renderedFlags.length || signature === exposureSignature.current) return;
    exposureSignature.current = signature;
    Promise.all(renderedFlags.map((flag) => sendTelemetry('/telemetry/exposures', {
      eventId: eventId(),
      flagKey: flag.flagKey,
      userId: user.userId,
      value: flag.value,
      sessionId: SESSION_ID,
      properties: { page: '/', configVersion: flag.configVersion },
      sdkName: 'shopsphere-web',
      sdkVersion: '0.1.0',
      occurredAt: new Date().toISOString()
    })))
      .then(() => setTelemetryError(''))
      .catch((error: unknown) => {
        setTelemetryError(error instanceof Error ? error.message : 'Exposure telemetry could not be sent.');
      });
  }, [flags, sdkKey, user]);

  function saveSdkKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextKey = sdkKeyInput.trim();
    try {
      if (nextKey) window.localStorage.setItem(STORAGE_KEY, nextKey);
      else window.localStorage.removeItem(STORAGE_KEY);
      setSdkKey(nextKey);
      setTelemetryError('');
      setConnection(nextKey ? { kind: 'connecting' } : { kind: 'missing' });
    } catch (error) {
      setConnection({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not save SDK key in localStorage.'
      });
    }
  }

  function setUserContext(nextUser: UserContext) {
    setUser(nextUser);
    setDraftUser(nextUser);
    setModal(null);
    try {
      window.localStorage.setItem('shopsphere.user-context', JSON.stringify(nextUser));
    } catch {
      setNotice('User context changed for this session, but could not be saved in this browser.');
    }
  }

  function addToCart(id: string) {
    setCart((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }));
    setNotice('Added to your bag');
  }

  function changeQuantity(id: string, delta: number) {
    setCart((current) => {
      const next = { ...current };
      const quantity = (next[id] ?? 0) + delta;
      if (quantity <= 0) delete next[id];
      else next[id] = quantity;
      return next;
    });
  }

  function applyAiFilter(filter: string) {
    setCategory('All finds');
    if (filter === 'Under ₹5,000') setQuery('under-5000');
    else if (filter === 'Top rated') setQuery('top-rated');
    else if (filter === 'Work from anywhere') setCategory('Computers');
    else setQuery('');
  }

  const searchResults = useMemo(() => {
    if (query === 'under-5000') return products.filter((product) => product.price < 5000);
    if (query === 'top-rated') return products.filter((product) => product.rating >= 4.7);
    return visibleProducts;
  }, [query, visibleProducts]);

  async function sendTelemetry(path: string, body: Record<string, unknown>) {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SDK-Key': sdkKey },
      body: JSON.stringify(body)
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { message?: string; error?: string };
      throw new Error(payload.message ?? payload.error ?? `Telemetry request failed (HTTP ${response.status}).`);
    }
  }

  async function placeOrder() {
    const orderTotal = subtotal;
    setCart({});
    setModal(null);
    setCartOpen(false);
    setCheckoutStep(0);
    if (!sdkKey) {
      setNotice('Order placed! Connect an SDK key to record conversion telemetry.');
      return;
    }
    try {
      await sendTelemetry('/telemetry/conversions', {
        eventId: eventId(),
        eventName: 'checkout_completed',
        flagKey: 'new_checkout',
        userId: user.userId,
        sessionId: SESSION_ID,
        properties: { orderTotal, currency: 'INR', checkoutExperience: newCheckout ? 'express' : 'classic' },
        sdkName: 'shopsphere-web',
        sdkVersion: '0.1.0',
        occurredAt: new Date().toISOString()
      });
      setNotice('Order placed — thank you for shopping ShopSphere!');
    } catch (error) {
      setNotice(`Order placed. Conversion telemetry failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  function openCheckout() {
    setCartOpen(false);
    setCheckoutStep(0);
    setModal('checkout');
  }

  const renderedProducts = query === 'under-5000' || query === 'top-rated'
    ? searchResults
    : visibleProducts;

  return (
    <div className={`storefront${darkMode ? ' theme-dark' : ''}`}>
      <div className="promo-strip">
        <span className="promo-copy"><Sparkles size={14} />{bannerCopy}</span>
        <span className="promo-right">Thoughtfully picked. Happily priced.</span>
      </div>

      <section className="sdk-bar" aria-label="SDK connection">
        <div className="sdk-bar-brand"><span className="sdk-pulse" /> <span>FEATURE FLAG SDK</span></div>
        <form className="sdk-form" onSubmit={saveSdkKey}>
          <label className="sr-only" htmlFor="sdk-key">Environment SDK key</label>
          <input
            id="sdk-key"
            value={sdkKeyInput}
            onChange={(event) => setSdkKeyInput(event.target.value)}
            placeholder="Paste environment SDK key · ff_srv_..."
            spellCheck={false}
          />
          <button type="submit">{sdkKey ? 'Save key' : 'Connect'}</button>
        </form>
        <div className={`sdk-status status-${connection.kind}`}>
          <span className="status-dot" />
          <span>{connection.kind === 'connected' ? 'Connected' : connection.kind === 'connecting' ? 'Connecting' : connection.kind === 'error' ? 'Disconnected' : 'Add SDK key'}</span>
          {connection.latency !== undefined && <span className="latency">{connection.latency} ms</span>}
        </div>
        <span className="sdk-error" title={connection.message}>{connection.kind === 'error' ? connection.message : ''}</span>
      </section>

      <header className="main-header">
        <button className="mobile-menu icon-button" aria-label="Open menu"><Menu size={21} /></button>
        <a className="wordmark" href="#" aria-label="ShopSphere home">
          <span className="wordmark-mark"><ShoppingBag size={21} strokeWidth={2.5} /></span>
          <span>shop<span>sphere</span><i>.</i></span>
        </a>
        <button className="location-button">
          <MapPin size={16} />
          <span><small>Deliver to</small><strong>{user.country}</strong></span>
          <ChevronDown size={14} />
        </button>
        <div className={`search-box${aiSearch ? ' ai-enabled' : ''}`}>
          <Search size={19} className="search-icon" />
          <input
            aria-label="Search products"
            value={query === 'under-5000' || query === 'top-rated' ? '' : query}
            onChange={(event) => { setQuery(event.target.value); setCategory('All finds'); }}
            onKeyDown={(event) => { if (event.key === 'Enter') setCategory('All finds'); }}
            placeholder={aiSearch ? 'Ask for something you’ll love...' : 'Search for anything...'}
          />
          {aiSearch && <span className="ai-badge"><Sparkles size={12} /> AI Smart Search</span>}
          <button aria-label="Search" className="search-submit"><ArrowRight size={17} /></button>
        </div>
        <button className="header-account" onClick={() => { setDraftUser(user); setModal('user'); }}>
          <span className="account-avatar"><UserRound size={17} /></span>
          <span><small>Hello, {user.userId.split('_')[0]}</small><strong>Account <ChevronDown size={13} /></strong></span>
        </button>
        <button className="cart-button" onClick={() => setCartOpen(true)} aria-label={`Shopping cart, ${itemCount} items`}>
          <ShoppingCart size={23} />
          {itemCount > 0 && <span className="cart-count">{itemCount}</span>}
          <span>Bag</span>
        </button>
      </header>

      {aiSearch && (
        <div className="ai-filters">
          <div className="ai-filter-label"><Sparkles size={14} /> Inspired by your search</div>
          {aiFilters.map((filter) => (
            <button key={filter} onClick={() => applyAiFilter(filter)} className="ai-chip">{filter}<ArrowUpRight size={12} /></button>
          ))}
          <button className="ai-filter-close" onClick={() => setQuery('')} aria-label="Clear AI filters"><X size={14} /></button>
        </div>
      )}

      <main>
        <section className="hero">
          <div className="hero-content">
            <div className="eyebrow"><span /> THE EVERYDAY EDIT <span /></div>
            <h1>Good things.<br /><em>Great finds.</em></h1>
            <p>Everyday upgrades, little luxuries, and a few things you didn’t know you needed. All in one happy place.</p>
            <a className="hero-cta" href="#catalog">Explore the edit <ArrowRight size={16} /></a>
            <div className="hero-proof"><span className="avatar-stack"><i>R</i><i>A</i><i>M</i></span><span><b>4.9/5</b> from 12k+ happy shoppers</span></div>
          </div>
          <div className="hero-art">
            <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
            <div className="hero-image-frame">
              <img src="https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=960&q=85" alt="A calm, sunlit living room with considered home details" />
              <div className="hero-image-note"><span className="note-star"><Star size={14} fill="currentColor" /></span><span><b>The Sunday Reset</b><small>Soft mornings start here</small></span><ArrowUpRight size={16} /></div>
            </div>
            <span className="hero-sticker">find your<br />everyday<br /><b>favorite</b></span>
            <div className="hero-floating-dot" />
          </div>
          <div className="hero-bottom-note"><span>01</span> Curated for your kind of everyday <ArrowDown size={14} /></div>
        </section>

        <section className="benefit-row" aria-label="Shopping benefits">
          <div><Truck size={19} /><span><b>Free delivery</b><small>On orders over ₹999</small></span></div>
          <div><ShieldCheck size={19} /><span><b>Only the good stuff</b><small>Quality, always checked</small></span></div>
          <div><PackageCheck size={19} /><span><b>Easy 7-day returns</b><small>Changed your mind? No stress.</small></span></div>
          <div><BadgeCheck size={19} /><span><b>Secure checkout</b><small>Your details stay yours</small></span></div>
        </section>

        <section id="catalog" className="catalog">
          <div className="section-heading">
            <div><div className="eyebrow eyebrow-dark">THE SHOPSPHERE EDIT</div><h2>Find your next <em>favorite.</em></h2></div>
            <button className="view-all" onClick={() => { setCategory('All finds'); setQuery(''); }}>See everything <ArrowRight size={15} /></button>
          </div>
          <div className="catalog-controls">
            <div className="category-tabs" role="tablist" aria-label="Product categories">
              {categories.map((item) => <button key={item} role="tab" aria-selected={category === item} className={category === item ? 'active' : ''} onClick={() => { setCategory(item); setQuery(''); }}>{item}</button>)}
            </div>
            <button className="sort-button" onClick={() => setNotice('Showing our most-loved picks first')}><SlidersHorizontal size={15} /> <span>Curated for you</span><ChevronDown size={14} /></button>
          </div>

          <div className="product-grid">
            {renderedProducts.map((product, index) => {
              const quantity = cart[product.id] ?? 0;
              return (
                <article key={product.id} className="product-card" style={{ animationDelay: `${index * 45}ms` }}>
                  <div className="product-image" style={{ backgroundColor: product.color }}>
                    <img src={`https://images.unsplash.com/${product.image}?auto=format&fit=crop&w=680&q=80`} alt={product.name} loading="lazy" />
                    {product.badge && <span className="product-tag">{product.badge}</span>}
                    <button className={`favorite-button${saved.includes(product.id) ? ' is-saved' : ''}`} aria-label={saved.includes(product.id) ? 'Remove from saved items' : 'Save item'} onClick={() => setSaved((current) => current.includes(product.id) ? current.filter((id) => id !== product.id) : [...current, product.id])}><Heart size={16} fill={saved.includes(product.id) ? 'currentColor' : 'none'} /></button>
                  </div>
                  <div className="product-info">
                    <div className="product-category">{product.category}</div>
                    <h3>{product.name}</h3>
                    <p className="product-detail">{product.detail}</p>
                    <div className="rating"><Star size={13} fill="currentColor" /><b>{product.rating}</b><span>({product.reviews})</span></div>
                    <div className="product-buy-row">
                      <div><strong>{money(product.price)}</strong><del>{money(product.originalPrice)}</del></div>
                      {quantity > 0 ? (
                        <div className="quantity-control"><button aria-label="Remove one" onClick={() => changeQuantity(product.id, -1)}><Minus size={13} /></button><b>{quantity}</b><button aria-label="Add one" onClick={() => changeQuantity(product.id, 1)}><Plus size={13} /></button></div>
                      ) : (
                        <button className="add-button" onClick={() => addToCart(product.id)}><Plus size={15} /> Add</button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {renderedProducts.length === 0 && <div className="empty-search"><Search size={25} /><b>No finds just yet</b><span>Try another search or browse all of our picks.</span><button onClick={() => { setQuery(''); setCategory('All finds'); }}>Clear filters</button></div>}
        </section>

        <section className="story-banner">
          <div className="story-copy"><span className="story-kicker"><Sparkles size={13} /> A LITTLE MORE YOU</span><h2>Shopping that just<br /><em>gets your good taste.</em></h2><p>Thoughtful picks, no endless scrolling. The good stuff, minus the guesswork.</p><button onClick={() => { setQuery('top-rated'); setCategory('All finds'); document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' }); }}>Meet your new favorites <ArrowRight size={15} /></button></div>
          <div className="story-photo"><img src="https://images.unsplash.com/photo-1490312278390-ab64016e0aa9?auto=format&fit=crop&w=900&q=85" alt="A thoughtfully styled home with soft daylight" /><div className="story-photo-tag"><span>THE GOOD LIFE, EDITED</span><b>Made for your everyday.</b></div></div>
        </section>
      </main>

      <footer className="footer">
        <a className="wordmark footer-mark" href="#"><span className="wordmark-mark"><ShoppingBag size={18} /></span><span>shop<span>sphere</span><i>.</i></span></a>
        <span>Little things. A little more lovely.</span><span className="footer-right">© 2025 ShopSphere · Made for good finds</span>
      </footer>

      <button className="inspector-tab" onClick={() => document.body.classList.toggle('inspector-open')}><span className="inspector-led" /> <Cpu size={15} /> SDK Flag Inspector <ChevronUpDown /></button>
      <Inspector flags={flags} connection={connection} telemetryError={telemetryError} userId={user.userId} />

      {cartOpen && <div className="overlay overlay-right" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false); }}>
        <aside className="cart-drawer">
          <div className="drawer-heading"><div><span className="drawer-kicker">YOUR SHOPSPHERE BAG</span><h2>Your good finds <span>({itemCount})</span></h2></div><button className="icon-button" onClick={() => setCartOpen(false)} aria-label="Close cart"><X size={20} /></button></div>
          {itemCount === 0 ? <div className="empty-cart"><span className="empty-cart-icon"><ShoppingBag size={24} /></span><b>Your bag is taking a little breather.</b><p>Find something lovely to bring home.</p><button onClick={() => setCartOpen(false)}>Explore the edit <ArrowRight size={15} /></button></div> : <>
            <div className="cart-items">{products.filter((product) => cart[product.id]).map((product) => <div className="cart-item" key={product.id}><img src={`https://images.unsplash.com/${product.image}?auto=format&fit=crop&w=180&q=70`} alt="" /><div className="cart-item-info"><span>{product.category}</span><b>{product.name}</b><strong>{money(product.price)}</strong><div className="quantity-control cart-quantity"><button aria-label="Remove one" onClick={() => changeQuantity(product.id, -1)}><Minus size={12} /></button><b>{cart[product.id]}</b><button aria-label="Add one" onClick={() => changeQuantity(product.id, 1)}><Plus size={12} /></button></div></div><button className="remove-item" onClick={() => setCart((current) => { const next = { ...current }; delete next[product.id]; return next; })} aria-label={`Remove ${product.name}`}><X size={15} /></button></div>)}</div>
            <div className="shipping-note"><Truck size={16} /> {subtotal >= 999 ? 'You unlocked free delivery!' : `Add ${money(999 - subtotal)} more for free delivery`}</div>
            <div className="cart-summary"><div><span>Subtotal</span><b>{money(subtotal)}</b></div><small>Taxes included. Shipping calculated at checkout.</small><button className="checkout-button" onClick={openCheckout}>Continue to checkout <ArrowRight size={16} /></button><button className="continue-shopping" onClick={() => setCartOpen(false)}>Keep looking around</button></div>
          </>}
        </aside>
      </div>}

      {modal === 'user' && <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}>
        <div className="dialog user-dialog" role="dialog" aria-modal="true" aria-labelledby="user-modal-title">
          <div className="dialog-top"><span className="dialog-icon"><UserRound size={18} /></span><button className="icon-button" aria-label="Close" onClick={() => setModal(null)}><X size={19} /></button></div>
          <div className="dialog-eyebrow">CUSTOMER CONTEXT</div><h2 id="user-modal-title">Who’s shopping today?</h2><p className="dialog-description">Switch users or create a new one to see how your flags personalize ShopSphere.</p>
          <div className="preset-label">QUICK SWITCH</div>
          <div className="preset-list">{presets.map((preset) => <button key={preset.userId} className={`preset-button${user.userId === preset.userId ? ' selected' : ''}`} onClick={() => setUserContext(preset)}><span className="preset-avatar">{preset.userId === 'customer_1001' ? 'R' : preset.userId === 'customer_1002' ? 'A' : 'P'}</span><span><b>{preset.userId}</b><small>{preset.plan} · {preset.country}</small></span>{user.userId === preset.userId && <Check size={16} />}</button>)}</div>
          <div className="form-divider"><span>OR CUSTOMIZE</span></div>
          <form onSubmit={(event) => { event.preventDefault(); if (!draftUser.userId.trim()) return; setUserContext({ ...draftUser, userId: draftUser.userId.trim() }); }}>
            <label className="field-label">USER ID<input value={draftUser.userId} onChange={(event) => setDraftUser({ ...draftUser, userId: event.target.value })} placeholder="e.g. rahul_blr" maxLength={191} required /></label>
            <div className="form-select-row">
              <label className="field-label">PLAN<select value={draftUser.plan} onChange={(event) => setDraftUser({ ...draftUser, plan: event.target.value as Plan })}><option value="free">Free</option><option value="premium">Premium</option><option value="enterprise">Enterprise</option></select></label>
              <label className="field-label">COUNTRY<select value={draftUser.country} onChange={(event) => setDraftUser({ ...draftUser, country: event.target.value as Country })}><option>India</option><option>Singapore</option><option>US</option><option>UK</option></select></label>
              <label className="field-label">DEVICE<select value={draftUser.device} onChange={(event) => setDraftUser({ ...draftUser, device: event.target.value as Device })}><option value="desktop">Desktop</option><option value="mobile">Mobile</option><option value="tablet">Tablet</option></select></label>
            </div>
            <button className="dialog-primary" type="submit">Apply user context <ArrowRight size={16} /></button>
          </form>
          <div className="context-footnote"><CircleHelp size={13} /> A batch evaluation runs as soon as the context changes.</div>
        </div>
      </div>}

      {modal === 'checkout' && <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}>
        <div className={`dialog checkout-dialog${newCheckout ? ' express-dialog' : ''}`} role="dialog" aria-modal="true" aria-labelledby="checkout-title">
          <div className="dialog-top"><span className="dialog-icon">{newCheckout ? <Zap size={18} /> : <ShoppingBag size={18} />}</span><button className="icon-button" aria-label="Close checkout" onClick={() => setModal(null)}><X size={19} /></button></div>
          {newCheckout ? <>
            <div className="express-pill"><Zap size={12} fill="currentColor" /> NEW CHECKOUT EXPERIENCE</div>
            <h2 id="checkout-title">Checkout, <em>without the wait.</em></h2>
            <p className="dialog-description">Your usual details, your favorite payment method. One tap and it’s on its way.</p>
            <div className="express-order-card"><div className="express-order-header"><span>DELIVERING TO</span><b>{user.userId}@shopsphere · {user.country}</b><button onClick={() => { setModal('user'); setDraftUser(user); }}>Change</button></div><div className="express-payment"><span className="upi-icon">UPI</span><span><b>UPI · Instant checkout</b><small>Fast, safe, and ready to go</small></span><span className="payment-check"><Check size={13} /></span></div><div className="express-shipping"><Truck size={15} /> Free delivery included</div><div className="express-total"><span>Total today</span><b>{money(subtotal)}</b></div></div>
            <button className="express-place-order" onClick={() => void placeOrder()}><Zap size={16} fill="currentColor" /> Place order with UPI <ArrowRight size={16} /></button>
            <div className="express-trust"><ShieldCheck size={14} /> Secure 1-click checkout <span>·</span> Prime-speed delivery</div>
          </> : <>
            <div className="classic-kicker">THE CLASSIC CHECKOUT</div><h2 id="checkout-title">Almost <em>yours.</em></h2>
            <div className="checkout-steps"><div className={checkoutStep >= 0 ? 'current' : ''}><i>1</i> Address</div><span /><div className={checkoutStep >= 1 ? 'current' : ''}><i>2</i> Payment</div><span /><div className={checkoutStep >= 2 ? 'current' : ''}><i>3</i> Place order</div></div>
            {checkoutStep === 0 && <form className="checkout-step-panel" onSubmit={(event) => { event.preventDefault(); setCheckoutStep(1); }}><h3>Where should we send the good stuff?</h3><div className="checkout-fields"><label className="field-label">FULL NAME<input placeholder="Your name" required /></label><label className="field-label">PHONE NUMBER<input placeholder="+91 98765 43210" inputMode="tel" required /></label><label className="field-label full-field">DELIVERY ADDRESS<input placeholder="House / flat, street, landmark" required /></label><label className="field-label">CITY<input placeholder="Bengaluru" required /></label><label className="field-label">PIN CODE<input placeholder="560001" inputMode="numeric" required /></label></div><button className="dialog-primary" type="submit">Continue to payment <ArrowRight size={16} /></button></form>}
            {checkoutStep === 1 && <div className="checkout-step-panel"><button className="back-link" onClick={() => setCheckoutStep(0)}><ChevronLeft size={14} /> Back to address</button><h3>How would you like to pay?</h3><div className="payment-options"><label><input type="radio" name="payment" defaultChecked /><span className="payment-choice"><b>UPI</b><small>Google Pay, PhonePe, Paytm</small></span><Check size={15} /></label><label><input type="radio" name="payment" /><span className="payment-choice"><b>Credit or debit card</b><small>All major cards accepted</small></span></label><label><input type="radio" name="payment" /><span className="payment-choice"><b>Cash on delivery</b><small>Pay when your order arrives</small></span></label></div><button className="dialog-primary" onClick={() => setCheckoutStep(2)}>Review your order <ArrowRight size={16} /></button></div>}
            {checkoutStep === 2 && <div className="checkout-step-panel"><button className="back-link" onClick={() => setCheckoutStep(1)}><ChevronLeft size={14} /> Back to payment</button><h3>One last look.</h3><div className="review-row"><span>{itemCount} items · delivery to {user.country}</span><b>{money(subtotal)}</b></div><div className="review-row review-total"><span>Total</span><b>{money(subtotal)}</b></div><button className="dialog-primary" onClick={() => void placeOrder()}>Place your order <ArrowRight size={16} /></button></div>}
            <div className="express-trust"><ShieldCheck size={14} /> Your payment details are always protected</div>
          </>}
        </div>
      </div>}

      {notice && <div className="toast"><span className="toast-check"><Check size={14} /></span>{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification"><X size={14} /></button></div>}
    </div>
  );
}

function ChevronUpDown() {
  return <ChevronDown size={14} />;
}

function Inspector({ flags, connection, telemetryError, userId }: { flags: FlagMap; connection: ConnectionState; telemetryError: string; userId: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const update = () => setOpen(document.body.classList.contains('inspector-open'));
    document.addEventListener('click', update);
    return () => document.removeEventListener('click', update);
  }, []);

  return <aside className={`inspector-panel${open ? ' open' : ''}`}>
    <div className="inspector-heading"><div><span className="inspector-led" /><span>FLAG EVALUATIONS</span></div><span className={`inspector-connection ${connection.kind}`}>{connection.kind === 'connected' ? 'LIVE' : connection.kind === 'error' ? 'ERROR' : connection.kind === 'connecting' ? 'SYNCING' : 'OFFLINE'}</span></div>
    <div className="inspector-context"><span>ACTIVE USER</span><b>{userId}</b><span>FLAGS</span></div>
    <div className="inspector-flags">{Object.values(flags).map((flag) => <div className="inspector-flag" key={flag.flagKey}><div><span className="inspector-flag-name">{flag.flagKey}</span><span className="inspector-flag-value">{typeof flag.value === 'string' ? `"${flag.value}"` : JSON.stringify(flag.value)}</span></div><div className="inspector-flag-meta"><span className={`reason-pill ${flag.reason.includes('MATCH') || flag.reason === 'ROLLOUT_INCLUDED' ? 'reason-on' : flag.reason === 'FLAG_DISABLED' ? 'reason-off' : 'reason-neutral'}`}>{flag.reason}</span><span>v{flag.configVersion}</span></div></div>)}</div>
    <div className="inspector-footer">{telemetryError ? <span className="inspector-telemetry-error" title={telemetryError}>Telemetry issue · {telemetryError}</span> : <span><span className="inspector-led" /> Exposures are tracked when flags render</span>}<span>{connection.latency !== undefined ? `${connection.latency}ms` : '—'}</span></div>
  </aside>;
}

export default App;
