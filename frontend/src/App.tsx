import { useEffect, useState, useCallback, useRef, type FormEvent } from 'react';
import {
  Mic, MicOff, Send, IndianRupee, Package, ShoppingBag, Terminal,
  AlertTriangle, CheckCircle2, Smartphone, Monitor, Sun, Moon,
  Globe, Phone, Layers, RefreshCw, MessageSquareText,
  Camera, BellRing, Clock, X, Plus, Trash2, Edit3, Search,
  ArrowUpRight, BookOpen, TrendingUp, QrCode, Sparkles, Radio, ShieldCheck
} from 'lucide-react';
import { useGeminiLive, type NoiseGateLevel } from './hooks/useGeminiLive';
import { type OutputLanguage } from './config/geminiConfig';
import { type DashboardData, type InventoryItem } from './types/dashboard';
import { HardwareSimulatorModal } from './components/HardwareSimulatorModal';

const PRESET_NUMBERS = [
  { label: '918879869667', value: '918879869667' },
  { label: '918450909613', value: '918450909613' }
];

const MEASUREMENT_UNITS = ['kg', 'g', 'litre', 'ml', 'dozen', 'pcs', 'boxes', 'packs', 'rolls'];

const KIRANA_DEMO_PROMPTS = [
  'Hey Vani, Sunita Joshi ke naam pe 500 g Toor Dal 80 rupaye ka order likh aur WhatsApp bill bhej de',
  'Hey Vani, Vikas Patil ke naam pe 2 litre Fortune Sunflower Oil 280 ka order likh, 100 advance jama kar',
  'Hey Vani, Amit Sharma ne 750 rupaye jama kiye hain, udhaar se kam kar de',
  'Hey Vani, aaj ka total profit ya loss kitna hua aur kal kya-kya hua tha?',
  'Hey Vani, remind me in 1 minute to check Amul Taaza Milk stock',
];

const DEFAULT_STOCK: Partial<InventoryItem> = {
  itemName: '',
  unit: 'kg',
  stockQty: 10,
  costPrice: 40,
  unitPrice: 50,
  lowStockThreshold: 5,
};

const DEFAULT_ORDER_FORM = {
  customerName: '',
  itemSummary: 'Indrayani Basmati Rice',
  customSpecs: 'Standard Pack',
  quantity: 1,
  unit: 'kg',
  totalAmount: 85,
  advancePaid: 85,
  sendWhatsAppBill: true,
};

type ActiveTab = 'overview' | 'inventory' | 'orders' | 'khata' | 'journal';

// ---- helpers (the backend may return numeric strings / decimals) ----
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const inr = (v: unknown): string => num(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const signedInr = (v: unknown): string => {
  const n = num(v);
  return `${n >= 0 ? '+' : '-'}₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};
const qty = (v: unknown): number => Number(num(v).toFixed(3));

interface ApiResult {
  ok: boolean;
  json: any;
  error: string;
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const isLight = theme === 'light';

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [outputLang, setOutputLang] = useState<OutputLanguage>('hindi');
  const [isHardwareOpen, setIsHardwareOpen] = useState(false);

  // Phone: preset OR custom (digits only)
  const [presetPhone, setPresetPhone] = useState<string>(PRESET_NUMBERS[0].value);
  const [useCustomPhone, setUseCustomPhone] = useState<boolean>(false);
  const [customPhone, setCustomPhone] = useState<string>('');
  const ownerPhone = useCustomPhone ? customPhone.replace(/\D/g, '') : presetPhone;
  const phoneValid = /^\d{10,15}$/.test(ownerPhone);

  const [quickCommand, setQuickCommand] = useState<string>('');

  const [data, setData] = useState<DashboardData | null>(null);
  const [backendOffline, setBackendOffline] = useState(false);
  const [viewMode, setViewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [sendingReport, setSendingReport] = useState(false);
  const [sendingNudges, setSendingNudges] = useState(false);
  const [sendingUpiCustomer, setSendingUpiCustomer] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const [eodPreview, setEodPreview] = useState<string | null>(null);

  // Stock Search & Filter
  const [stockSearch, setStockSearch] = useState('');
  const [lowStockFilter, setLowStockFilter] = useState(false);

  // Modals
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [editingStock, setEditingStock] = useState<Partial<InventoryItem>>(DEFAULT_STOCK);

  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [newOrderForm, setNewOrderForm] = useState(DEFAULT_ORDER_FORM);

  const [ledgerModalOpen, setLedgerModalOpen] = useState(false);
  const [ledgerForm, setLedgerForm] = useState({
    customerName: '',
    txnType: 'PAYMENT_RECEIVED' as 'PAYMENT_RECEIVED' | 'CREDIT_ADDED',
    amount: 0,
    note: '',
  });

  const [journalNote, setJournalNote] = useState('');

  // Camera Scanner
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetchSeqRef = useRef(0);

  const backendUrl = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8080/api';

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ type, text });
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // ---- API helpers ----
  const apiRequest = useCallback(
    async (path: string, method: string = 'GET', body?: unknown): Promise<ApiResult> => {
      try {
        const res = await fetch(`${backendUrl}${path}`, {
          method,
          headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        let json: any = null;
        try {
          json = await res.json();
        } catch {
          // empty / non-JSON body
        }
        if (!res.ok) {
          return { ok: false, json, error: json?.message || json?.error || `Request failed (${res.status})` };
        }
        return { ok: true, json, error: '' };
      } catch (e: any) {
        return { ok: false, json: null, error: e?.message || 'Network error' };
      }
    },
    [backendUrl]
  );

  const fetchDashboard = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    try {
      const res = await fetch(`${backendUrl}/dashboard`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (seq !== fetchSeqRef.current) return;
      setData(json);
      setBackendOffline(false);
    } catch (e) {
      if (seq !== fetchSeqRef.current) return;
      console.error('Dashboard fetch error:', e);
      setBackendOffline(true);
    }
  }, [backendUrl]);

  useEffect(() => {
    fetchDashboard();
    const timer = setInterval(() => {
      if (!document.hidden) fetchDashboard();
    }, 15000);
    return () => clearInterval(timer);
  }, [fetchDashboard]);

  const {
    isConnected,
    isConnecting,
    isSpeaking,
    isNearFieldOpen,
    micLevel,
    noiseGate,
    setNoiseGate,
    liveTranscript,
    assistantTranscript,
    statusText,
    errorMsg,
    toolLogs,
    connect,
    disconnect,
    sendTextCommand,
    sendImageFrame,
  } = useGeminiLive(fetchDashboard, outputLang, ownerPhone);

  const voiceActive = isConnected || isConnecting;

  useEffect(() => {
    if (!errorMsg) setDismissedError(null);
  }, [errorMsg]);

  // Esc closes any open modal & lock body scroll when full-screen scanner is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setStockModalOpen(false);
      setOrderModalOpen(false);
      setLedgerModalOpen(false);
      setCameraOpen(false);
      setIsHardwareOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.body.style.overflow = cameraOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [cameraOpen]);

  const requirePhone = useCallback((): boolean => {
    if (phoneValid) return true;
    showToast('error', 'Enter a valid WhatsApp number (country code + number, digits only).');
    return false;
  }, [phoneValid, showToast]);

  const callTool = useCallback(
    (name: string, args: Record<string, unknown>) =>
      apiRequest('/agent/tool-call', 'POST', { name, args: { ...args, targetOwnerPhone: ownerPhone } }),
    [apiRequest, ownerPhone]
  );

  // --- CRUD & Tool Handlers ---
  const handleSaveStock = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const itemName = (editingStock.itemName || '').trim();
    if (!itemName) {
      showToast('error', 'Item name is required.');
      return;
    }
    if (num(editingStock.stockQty) < 0 || num(editingStock.costPrice) < 0 || num(editingStock.unitPrice) < 0) {
      showToast('error', 'Quantity and prices cannot be negative.');
      return;
    }
    setSaving(true);
    const r = await apiRequest('/inventory', 'POST', { ...editingStock, itemName });
    setSaving(false);
    if (r.ok) {
      showToast('success', `Saved stock: ${itemName}`);
      setStockModalOpen(false);
      fetchDashboard();
    } else {
      showToast('error', r.error);
    }
  };

  const handleQuickAdjustStock = async (item: InventoryItem, delta: number) => {
    const nextQty = Math.max(0, Math.round((num(item.stockQty) + delta) * 1000) / 1000);
    setData((prev) =>
      prev
        ? { ...prev, inventory: prev.inventory.map((i) => (i.id === item.id ? { ...i, stockQty: nextQty } : i)) }
        : prev
    );
    const r = await apiRequest('/inventory', 'POST', { ...item, stockQty: nextQty });
    if (!r.ok) showToast('error', r.error);
    fetchDashboard();
  };

  const handleDeleteStock = async (item: InventoryItem) => {
    if (!window.confirm(`Delete "${item.itemName}" from stock?`)) return;
    const r = await apiRequest(`/inventory/${item.id}`, 'DELETE');
    showToast(r.ok ? 'success' : 'error', r.ok ? 'Stock item removed' : r.error);
    fetchDashboard();
  };

  const handleCreateOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !requirePhone()) return;
    const customerName = newOrderForm.customerName.trim();
    if (!customerName) {
      showToast('error', 'Customer name is required.');
      return;
    }
    if (num(newOrderForm.quantity) <= 0) {
      showToast('error', 'Quantity must be greater than 0.');
      return;
    }
    if (num(newOrderForm.totalAmount) < 0 || num(newOrderForm.advancePaid) < 0) {
      showToast('error', 'Amounts cannot be negative.');
      return;
    }
    if (num(newOrderForm.advancePaid) > num(newOrderForm.totalAmount)) {
      showToast('error', 'Advance paid cannot exceed the total amount.');
      return;
    }
    setSaving(true);
    const r = await apiRequest('/orders', 'POST', { ...newOrderForm, customerName, targetOwnerPhone: ownerPhone });
    setSaving(false);
    if (r.ok) {
      showToast('success', `Order logged for ${customerName}`);
      setOrderModalOpen(false);
      setNewOrderForm(DEFAULT_ORDER_FORM);
      fetchDashboard();
    } else {
      showToast('error', r.error);
    }
  };

  const handleOrderStatusChange = async (orderId: number, status: string) => {
    if (!requirePhone()) return;
    const r = await apiRequest(`/orders/${orderId}/status`, 'PATCH', { status, targetOwnerPhone: ownerPhone });
    showToast(r.ok ? 'success' : 'error', r.ok ? `Order #${orderId} marked ${status}` : r.error);
    fetchDashboard();
  };

  const handleDeleteOrder = async (orderId: number) => {
    if (!window.confirm(`Delete order #${orderId}? The customer's balance will be adjusted.`)) return;
    const r = await apiRequest(`/orders/${orderId}`, 'DELETE');
    showToast(r.ok ? 'success' : 'error', r.ok ? `Order #${orderId} deleted & balance adjusted` : r.error);
    fetchDashboard();
  };

  const handleSaveLedger = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !requirePhone()) return;
    const customerName = ledgerForm.customerName.trim();
    if (!customerName) {
      showToast('error', 'Customer name is required.');
      return;
    }
    if (num(ledgerForm.amount) <= 0) {
      showToast('error', 'Amount must be greater than 0.');
      return;
    }
    setSaving(true);
    const r = await apiRequest('/ledger', 'POST', { ...ledgerForm, customerName, targetOwnerPhone: ownerPhone });
    setSaving(false);
    if (r.ok) {
      showToast('success', `Khata updated for ${customerName}`);
      setLedgerModalOpen(false);
      fetchDashboard();
    } else {
      showToast('error', r.error);
    }
  };

  const handleSendSingleUpiReminder = async (customerName: string) => {
    if (!requirePhone()) return;
    setSendingUpiCustomer(customerName);
    const r = await callTool('send_udhaar_upi_reminder', { customerName });
    setSendingUpiCustomer(null);
    const sent = r.ok && r.json?.status === 'sent';
    showToast(
      sent ? 'success' : 'error',
      sent
        ? `📲 UPI payment link & QR sent to ${customerName} via WhatsApp!`
        : r.json?.message || r.error || 'Failed to send UPI reminder'
    );
  };

  const handleAddJournalNote = async (e: FormEvent) => {
    e.preventDefault();
    const note = journalNote.trim();
    if (!note) return;
    const r = await apiRequest('/summaries/note', 'POST', { note });
    if (r.ok) {
      setJournalNote('');
      showToast('success', 'Added note to today’s business journal');
      fetchDashboard();
    } else {
      showToast('error', r.error);
    }
  };

  const handleDeleteReminder = async (id: number) => {
    const r = await apiRequest(`/reminders/${id}`, 'DELETE');
    if (!r.ok) showToast('error', r.error);
    fetchDashboard();
  };

  const handleDeleteUniversal = async (id: number) => {
    const r = await apiRequest(`/universal/${id}`, 'DELETE');
    if (!r.ok) showToast('error', r.error);
    fetchDashboard();
  };

  // ---- Camera scanner ----
  const openCameraScanner = () => {
    if (!voiceActive) void connect();
    setCameraOpen(true);
  };

  const closeCameraScanner = () => setCameraOpen(false);

  useEffect(() => {
    if (!cameraOpen) return;
    let cancelled = false;

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cameraStreamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch((err) => {
        if (cancelled) return;
        showToast('error', 'Camera access denied: ' + String(err?.message || err));
        setCameraOpen(false);
      });

    return () => {
      cancelled = true;
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    };
  }, [cameraOpen, showToast]);

  const captureAndScanBill = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      showToast('error', 'Camera is not ready yet. Try again in a moment.');
      return;
    }
    if (!isConnected) {
      showToast('error', 'Voice session is still starting. Wait for "Standby", then capture again.');
      return;
    }
    const scale = Math.min(1, 1440 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const base64 = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
    sendImageFrame(
      base64,
      'Read all items, quantities, units, purchase prices, and selling prices from this supplier bill or stock photo and call restockInventoryFromBill.'
    );
    showToast('success', '📸 Supplier bill sent to Gemini Live!');
    closeCameraScanner();
  };

  const handleManualEodReport = async () => {
    if (!requirePhone()) return;
    setSendingReport(true);
    const r = await callTool('triggerDailyWhatsAppReport', {});
    setSendingReport(false);
    if (r.json?.reportPreview) setEodPreview(r.json.reportPreview);
    const ok = r.ok && r.json?.status === 'success';
    showToast(ok ? 'success' : 'error', ok ? `EOD Report sent to +${ownerPhone}!` : r.json?.message || r.error || 'WhatsApp dispatch failed.');
    fetchDashboard();
  };

  const handleSendUdhaarNudges = async () => {
    if (!requirePhone()) return;
    setSendingNudges(true);
    const r = await callTool('sendUdhaarPaymentReminders', { minBalance: 1 });
    setSendingNudges(false);
    const failed = !r.ok || r.json?.status === 'error';
    showToast(
      failed ? 'error' : 'success',
      failed
        ? r.json?.message || r.error || 'Failed to send udhaar nudges'
        : `Udhaar nudges sent (${r.json?.customersNotified ?? 0} debtors) to +${ownerPhone}`
    );
  };

  const inventory = data?.inventory ?? [];
  const filteredInventory = inventory.filter((item) => {
    const matchesQuery = (item.itemName || '').toLowerCase().includes(stockSearch.toLowerCase());
    const matchesLow = !lowStockFilter || num(item.stockQty) <= num(item.lowStockThreshold);
    return matchesQuery && matchesLow;
  });

  const lowStockCount = inventory.filter((i) => num(i.stockQty) <= num(i.lowStockThreshold)).length;
  const totalStockValue = inventory.reduce(
    (sum, i) => sum + num(i.stockQty) * num(i.costPrice || i.unitPrice || 0),
    0
  );
  const todayProfit = num(data?.kpis?.todayProfit);

  const bgPage = isLight ? 'bg-slate-50/90 text-slate-900' : 'bg-[#05070f] text-slate-100';
  const bgCard = isLight ? 'bg-white border-slate-200/90 shadow-sm' : 'bg-[#0B1120] border-slate-800/90';
  const bgSubCard = isLight ? 'bg-slate-50 border-slate-200/80' : 'bg-slate-900/75 border-slate-800/80';
  const textMuted = isLight ? 'text-slate-500' : 'text-slate-400';

  const visibleError = errorMsg && errorMsg !== dismissedError ? errorMsg : null;

  return (
    <div className={isLight ? '' : 'dark'}>
      <div className={`min-h-screen overflow-x-hidden transition-colors duration-200 ${bgPage}`}>
        {/* Two-Tier Sticky Header */}
        <header
          className={`sticky top-0 z-30 border-b backdrop-blur-md ${
            isLight ? 'bg-white/95 border-slate-200' : 'bg-[#0B1120]/95 border-slate-800/80'
          }`}
        >
          {/* Tier 1: Compact Utility Bar (Config & Environment) */}
          <div className="border-b border-slate-200/60 dark:border-slate-800/60">
            <div className="max-w-7xl mx-auto px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2 text-[11px] overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1.5 font-semibold text-teal-600 dark:text-teal-400">
                  <span className="w-2 h-2 rounded-full bg-teal-500 animate-pulse" />
                  <span className="hidden sm:inline">Shree Ganesh Kirana •</span> Gemini 3.8 Live
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {/* Near-Field Noise Gate Selector */}
                <div className={`flex items-center gap-1 px-2 py-1 rounded-lg border ${bgSubCard}`}>
                  <ShieldCheck className="w-3 h-3 text-cyan-600 dark:text-cyan-400 shrink-0" />
                  <select
                    value={noiseGate}
                    onChange={(e) => setNoiseGate(e.target.value as NoiseGateLevel)}
                    aria-label="Noise gate mode"
                    className="bg-transparent font-semibold focus:outline-none cursor-pointer"
                  >
                    <option value="crowd" className="text-slate-900">Gate: Crowd</option>
                    <option value="normal" className="text-slate-900">Gate: Normal</option>
                    <option value="quiet" className="text-slate-900">Gate: Quiet</option>
                  </select>
                </div>

                <div className={`flex items-center gap-1 px-2 py-1 rounded-lg border ${bgSubCard}`}>
                  <Globe className="w-3 h-3 text-indigo-500 shrink-0" />
                  <select
                    value={outputLang}
                    onChange={(e) => setOutputLang(e.target.value as OutputLanguage)}
                    disabled={voiceActive}
                    aria-label="Reply language"
                    className="bg-transparent font-semibold focus:outline-none cursor-pointer"
                  >
                    <option value="english" className="text-slate-900">English</option>
                    <option value="hindi" className="text-slate-900">हिंदी</option>
                    <option value="marathi" className="text-slate-900">मराठी</option>
                  </select>
                </div>

                <div className={`flex items-center gap-1 px-2 py-1 rounded-lg border ${bgSubCard}`}>
                  <Phone className="w-3 h-3 text-teal-600 shrink-0" />
                  <select
                    value={useCustomPhone ? 'custom' : presetPhone}
                    onChange={(e) => {
                      if (e.target.value === 'custom') {
                        setUseCustomPhone(true);
                      } else {
                        setUseCustomPhone(false);
                        setPresetPhone(e.target.value);
                      }
                    }}
                    aria-label="Owner WhatsApp number"
                    className="bg-transparent font-semibold focus:outline-none cursor-pointer"
                  >
                    {PRESET_NUMBERS.map((p) => (
                      <option key={p.value} value={p.value} className="text-slate-900">{p.label}</option>
                    ))}
                    <option value="custom" className="text-slate-900">Custom #</option>
                  </select>
                  {useCustomPhone && (
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="9198XXXXXXXX"
                      value={customPhone}
                      onChange={(e) => setCustomPhone(e.target.value.replace(/\D/g, ''))}
                      className={`w-24 sm:w-28 px-1.5 py-0.5 rounded border text-slate-900 text-[11px] ${
                        phoneValid ? 'border-slate-300' : 'border-rose-400'
                      }`}
                    />
                  )}
                </div>

                <div className={`hidden lg:flex items-center border rounded-lg p-0.5 ${bgSubCard}`}>
                  <button
                    onClick={() => setViewMode('desktop')}
                    title="Desktop View"
                    aria-label="Desktop view"
                    className={`p-1 rounded cursor-pointer ${viewMode === 'desktop' ? 'bg-indigo-600 text-white' : textMuted}`}
                  >
                    <Monitor className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => setViewMode('mobile')}
                    title="Mobile Preview"
                    aria-label="Mobile preview"
                    className={`p-1 rounded cursor-pointer ${viewMode === 'mobile' ? 'bg-indigo-600 text-white' : textMuted}`}
                  >
                    <Smartphone className="w-3 h-3" />
                  </button>
                </div>

                <button
                  onClick={() => setTheme(isLight ? 'dark' : 'light')}
                  title="Toggle Theme"
                  aria-label="Toggle theme"
                  className={`p-1.5 rounded-lg border cursor-pointer shrink-0 ${bgSubCard}`}
                >
                  {isLight ? <Moon className="w-3.5 h-3.5 text-slate-700" /> : <Sun className="w-3.5 h-3.5 text-amber-400" />}
                </button>
              </div>
            </div>
          </div>

          {/* Tier 2: Brand & Primary Copilot Actions */}
          <div className="max-w-7xl mx-auto px-3 sm:px-4 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-teal-500 to-indigo-600 flex items-center justify-center font-extrabold text-white shadow-md shrink-0">
                  VK
                </div>
                <div>
                  <h1 className="text-base sm:text-lg font-bold tracking-tight leading-none">VaniKhata</h1>
                  <p className={`text-[11px] sm:text-xs mt-1 ${textMuted}`}>Multilingual Voice, Vision & Profit Copilot</p>
                </div>
              </div>

              {/* Primary Mobile Voice Toggle in Top Row */}
              <button
                onClick={() => (voiceActive ? disconnect() : void connect())}
                className={`sm:hidden flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs shadow-md cursor-pointer transition ${
                  voiceActive ? 'bg-rose-600 hover:bg-rose-500 text-white' : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                }`}
              >
                {voiceActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{isConnecting ? 'Wait...' : isConnected ? 'Stop' : 'Start Voice'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                onClick={() => setIsHardwareOpen(true)}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/25 text-xs font-semibold transition cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Hardware Sim</span>
              </button>

              <button
                onClick={openCameraScanner}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Scan Bill</span>
              </button>

              <button
                onClick={() =>
                  sendTextCommand(
                    'Hey Vani, run get_morning_briefing with sendWhatsApp=true right now, then speak a concise morning briefing summarizing yesterday net profit, low stock items, and top udhaar debtors.'
                  )
                }
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition cursor-pointer"
              >
                <Sun className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Morning Brief</span>
              </button>

              <button
                onClick={handleManualEodReport}
                disabled={sendingReport}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{sendingReport ? 'Sending...' : 'EOD Report'}</span>
              </button>

              <button
                onClick={() => (voiceActive ? disconnect() : void connect())}
                className={`hidden sm:flex items-center gap-1.5 px-4 py-2 rounded-xl font-semibold text-xs shadow-md cursor-pointer transition ${
                  voiceActive ? 'bg-rose-600 hover:bg-rose-500 text-white' : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                }`}
              >
                {voiceActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{isConnecting ? 'Connecting… (Cancel)' : isConnected ? 'Stop Voice' : 'Start Voice'}</span>
              </button>
            </div>
          </div>

          {/* Sub-Navigation Tabs */}
          <div className="max-w-7xl mx-auto px-3 sm:px-4 flex items-center gap-1.5 overflow-x-auto border-t border-slate-200/60 dark:border-slate-800/60 py-2">
            {[
              { id: 'overview', label: 'Overview' },
              { id: 'inventory', label: `Stock (${data?.inventory?.length ?? 0})` },
              { id: 'orders', label: `Orders (${data?.orders?.length ?? 0})` },
              { id: 'khata', label: `Khata (${data?.customers?.length ?? 0})` },
              { id: 'journal', label: `Journal (${data?.dailySummaries?.length ?? 0}d)` },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as ActiveTab)}
                className={`px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : `${textMuted} hover:bg-slate-200/60 dark:hover:bg-slate-800`
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </header>

        {/* Notifications */}
        {(toast || visibleError || backendOffline) && (
          <div className="max-w-7xl mx-auto px-3 sm:px-4 pt-3 space-y-2">
            {toast && (
              <div
                className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-semibold ${
                  toast.type === 'success'
                    ? 'bg-teal-500/15 border-teal-500/40 text-teal-800 dark:text-teal-200'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-800 dark:text-rose-200'
                }`}
              >
                {toast.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{toast.text}</span>
              </div>
            )}
            {visibleError && (
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-800 dark:text-rose-200 text-xs font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="flex-1">{visibleError}</span>
                <button onClick={() => setDismissedError(visibleError)} aria-label="Dismiss error" className="cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {backendOffline && (
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-200 text-xs font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Cannot reach the backend. Showing last known data; retrying automatically.</span>
              </div>
            )}
          </div>
        )}

        {/* Main Workspace */}
        <main
          className={`mx-auto px-3 sm:px-4 py-4 sm:py-6 transition-all ${
            viewMode === 'mobile'
              ? `max-w-[430px] my-4 border-2 rounded-[2.2rem] shadow-2xl ${
                  isLight ? 'border-slate-300 bg-white' : 'border-slate-800 bg-[#070b16]'
                }`
              : 'max-w-7xl'
          }`}
        >
          <div className="space-y-5 sm:space-y-6">
            {/* Voice Copilot Command Center */}
            <div className={`rounded-2xl p-3.5 sm:p-4 border ${bgCard}`}>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-4">
                <div className="flex items-start sm:items-center gap-3">
                  <div
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 transition-all ${
                      isSpeaking
                        ? 'bg-teal-500 text-white scale-105 shadow-lg'
                        : isNearFieldOpen
                        ? 'bg-cyan-500 text-slate-950 scale-105 shadow-md'
                        : isConnected
                        ? 'bg-indigo-600 text-white'
                        : isConnecting
                        ? 'bg-indigo-500/20 text-indigo-600 animate-pulse'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    <Mic className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="text-xs sm:text-sm font-bold break-words">{statusText}</span>
                      {isConnected && (
                        <span
                          className={`text-[10px] sm:text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            isNearFieldOpen
                              ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                              : 'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {isNearFieldOpen ? 'Near-Field Open' : `Crowd Filtered (${noiseGate})`}
                        </span>
                      )}
                    </div>
                    {liveTranscript || assistantTranscript ? (
                      <div className="text-xs mt-1 space-y-0.5 break-words">
                        {liveTranscript && (
                          <div className="text-indigo-600 dark:text-indigo-300 font-medium">
                            You: "{liveTranscript}"
                          </div>
                        )}
                        {assistantTranscript && (
                          <div className="text-teal-600 dark:text-teal-300 font-medium">
                            Vani: {assistantTranscript}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className={`text-[11px] sm:text-xs mt-1 ${textMuted}`}>
                        Tap Start Voice, then say "Hey Vani" + your command. Supports fractional units & auto COGS profit/loss.
                      </p>
                    )}
                  </div>
                </div>

                {/* Direct Text-to-Voice Command Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!quickCommand.trim()) return;
                    const cmd = quickCommand.trim();
                    sendTextCommand(/vani/i.test(cmd) ? cmd : `Hey Vani, ${cmd}`);
                    setQuickCommand('');
                  }}
                  className="flex items-center gap-2 w-full lg:max-w-md"
                >
                  <input
                    type="text"
                    placeholder="Type Hinglish command..."
                    value={quickCommand}
                    onChange={(e) => setQuickCommand(e.target.value)}
                    className={`min-w-0 flex-1 px-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-indigo-500 ${bgSubCard}`}
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Ask</span>
                  </button>
                  <button
                    type="button"
                    onClick={fetchDashboard}
                    title="Refresh Dashboard"
                    aria-label="Refresh dashboard"
                    className={`p-2 rounded-xl border cursor-pointer shrink-0 ${bgSubCard}`}
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </form>
              </div>

              {/* Quick Demo Prompt Chips: horizontal scroll on mobile, wrap on desktop */}
              <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-nowrap sm:flex-wrap overflow-x-auto gap-1.5 pb-1 sm:pb-0">
                {KIRANA_DEMO_PROMPTS.map((sample, i) => (
                  <button
                    key={i}
                    onClick={() => sendTextCommand(sample)}
                    className={`text-[11px] px-2.5 py-1.5 rounded-lg border transition cursor-pointer shrink-0 sm:shrink text-left ${bgSubCard} hover:border-indigo-500`}
                  >
                    "{sample}"
                  </button>
                ))}
              </div>
            </div>

            {/* 5-Card KPI Strip */}
            <div
              className={`grid gap-3 sm:gap-4 ${
                viewMode === 'mobile' ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
              }`}
            >
              <div className={`rounded-2xl p-3.5 sm:p-4 border ${bgCard}`}>
                <div className={`flex items-center justify-between text-[11px] sm:text-xs font-medium ${textMuted}`}>
                  <span>Today's Sales</span>
                  <IndianRupee className="w-4 h-4 text-teal-500 shrink-0" />
                </div>
                <div className="text-xl sm:text-2xl font-extrabold mt-1.5 sm:mt-2">₹{inr(data?.kpis?.todaySales)}</div>
                <div className="text-[11px] sm:text-xs text-teal-600 dark:text-teal-400 mt-1">
                  {data?.kpis?.todayOrderCount ?? 0} orders today
                </div>
              </div>

              <div className={`rounded-2xl p-3.5 sm:p-4 border ${bgCard}`}>
                <div className={`flex items-center justify-between text-[11px] sm:text-xs font-medium ${textMuted}`}>
                  <span>Net {todayProfit >= 0 ? 'Profit' : 'Loss'}</span>
                  <TrendingUp className={`w-4 h-4 shrink-0 ${todayProfit >= 0 ? 'text-emerald-500' : 'text-rose-500'}`} />
                </div>
                <div
                  className={`text-xl sm:text-2xl font-extrabold mt-1.5 sm:mt-2 ${
                    todayProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                  }`}
                >
                  {signedInr(todayProfit)}
                </div>
                <div className={`text-[11px] sm:text-xs mt-1 ${textMuted}`}>COGS: ₹{inr(data?.kpis?.todayCost)}</div>
              </div>

              <div className={`rounded-2xl p-3.5 sm:p-4 border ${bgCard}`}>
                <div className={`flex items-center justify-between text-[11px] sm:text-xs font-medium ${textMuted}`}>
                  <span>Cash / UPI</span>
                  <ShoppingBag className="w-4 h-4 text-indigo-500 shrink-0" />
                </div>
                <div className="text-xl sm:text-2xl font-extrabold mt-1.5 sm:mt-2">₹{inr(data?.kpis?.todayCash)}</div>
                <div className={`text-[11px] sm:text-xs mt-1 truncate ${textMuted}`}>+{ownerPhone || '—'}</div>
              </div>

              <div
                onClick={() => setActiveTab('khata')}
                className={`rounded-2xl p-3.5 sm:p-4 border cursor-pointer hover:border-amber-500 transition ${bgCard}`}
              >
                <div className={`flex items-center justify-between text-[11px] sm:text-xs font-medium ${textMuted}`}>
                  <span>Pending Udhaar</span>
                  <IndianRupee className="w-4 h-4 text-amber-500 shrink-0" />
                </div>
                <div className="text-xl sm:text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1.5 sm:mt-2">
                  ₹{inr(data?.kpis?.totalUdhaar)}
                </div>
                <div className={`text-[11px] sm:text-xs mt-1 flex items-center gap-1 ${textMuted}`}>
                  <span>{data?.customers?.length ?? 0} accounts</span>
                  <ArrowUpRight className="w-3 h-3" />
                </div>
              </div>

              <div
                onClick={() => setActiveTab('inventory')}
                className={`col-span-2 sm:col-span-1 rounded-2xl p-3.5 sm:p-4 border cursor-pointer hover:border-indigo-500 transition ${bgCard}`}
              >
                <div className={`flex items-center justify-between text-[11px] sm:text-xs font-medium ${textMuted}`}>
                  <span>Stock Cost Value</span>
                  <Package className="w-4 h-4 text-rose-500 shrink-0" />
                </div>
                <div className="text-xl sm:text-2xl font-extrabold mt-1.5 sm:mt-2">₹{inr(totalStockValue)}</div>
                <div className="text-[11px] sm:text-xs text-rose-500 font-semibold mt-1 flex items-center gap-1">
                  <span>{lowStockCount} low stock alerts</span>
                  <ArrowUpRight className="w-3 h-3" />
                </div>
              </div>
            </div>

            {/* ==================== STOCK & INVENTORY SECTION ==================== */}
            {(activeTab === 'overview' || activeTab === 'inventory') && (
              <div className={`rounded-2xl border overflow-hidden ${bgCard}`}>
                <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold flex items-center gap-2">
                      <Package className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span>Kirana Stock & Unit Margin Ledger</span>
                    </h2>
                    <p className={`text-xs ${textMuted}`}>
                      Supports kg, g, litre, ml, dozen & pcs with purchase cost vs. retail selling price.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs flex-1 sm:flex-initial ${bgSubCard}`}>
                      <Search className="w-3.5 h-3.5 opacity-60 shrink-0" />
                      <input
                        type="text"
                        placeholder="Search grocery..."
                        value={stockSearch}
                        onChange={(e) => setStockSearch(e.target.value)}
                        className="bg-transparent focus:outline-none w-full sm:w-36"
                      />
                    </div>

                    <button
                      onClick={() => setLowStockFilter(!lowStockFilter)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                        lowStockFilter
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-300'
                          : `${bgSubCard} ${textMuted}`
                      }`}
                    >
                      Low ({lowStockCount})
                    </button>

                    <button
                      onClick={() => {
                        setEditingStock(DEFAULT_STOCK);
                        setStockModalOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Item</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs min-w-[640px]">
                    <thead className={isLight ? 'bg-slate-100 text-slate-600' : 'bg-slate-900/80 text-slate-400'}>
                      <tr>
                        <th className="px-4 py-3">Item Name</th>
                        <th className="px-4 py-3">In Stock</th>
                        <th className="px-4 py-3">Purchase Cost</th>
                        <th className="px-4 py-3">Selling Price</th>
                        <th className="px-4 py-3">Unit Margin</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredInventory.length === 0 ? (
                        <tr>
                          <td colSpan={7} className={`px-4 py-6 text-center ${textMuted}`}>
                            {inventory.length === 0
                              ? 'No stock items yet. Click "Add Item" or scan a supplier bill.'
                              : 'No items match your search or filter.'}
                          </td>
                        </tr>
                      ) : (
                        filteredInventory.map((inv) => {
                          const isLow = num(inv.stockQty) <= num(inv.lowStockThreshold);
                          const margin = num(inv.unitPrice) - num(inv.costPrice);
                          return (
                            <tr key={inv.id} className="hover:bg-slate-500/5">
                              <td className="px-4 py-3 font-semibold">{inv.itemName}</td>
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={() => handleQuickAdjustStock(inv, -1)}
                                    aria-label={`Decrease ${inv.itemName}`}
                                    className={`w-7 h-7 rounded-md border font-bold cursor-pointer ${bgSubCard}`}
                                  >
                                    -
                                  </button>
                                  <span className={`font-bold min-w-[72px] text-center ${isLow ? 'text-rose-500' : ''}`}>
                                    {qty(inv.stockQty)} {inv.unit}
                                  </span>
                                  <button
                                    onClick={() => handleQuickAdjustStock(inv, 1)}
                                    aria-label={`Increase ${inv.itemName}`}
                                    className={`w-7 h-7 rounded-md border font-bold cursor-pointer ${bgSubCard}`}
                                  >
                                    +
                                  </button>
                                </div>
                              </td>
                              <td className="px-4 py-3 text-slate-500">₹{inr(inv.costPrice)}/{inv.unit}</td>
                              <td className="px-4 py-3 font-semibold">₹{inr(inv.unitPrice)}/{inv.unit}</td>
                              <td className="px-4 py-3">
                                <span className={margin >= 0 ? 'text-emerald-600 font-semibold' : 'text-rose-500 font-semibold'}>
                                  {signedInr(margin)}
                                </span>
                              </td>
                              <td className="px-4 py-3">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                                    isLow
                                      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                                      : 'bg-teal-500/15 text-teal-700 dark:text-teal-300'
                                  }`}
                                >
                                  {isLow ? `LOW (Min ${inv.lowStockThreshold})` : 'HEALTHY'}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                                <button
                                  onClick={() => {
                                    setEditingStock(inv);
                                    setStockModalOpen(true);
                                  }}
                                  aria-label={`Edit ${inv.itemName}`}
                                  className={`p-1.5 rounded-lg border cursor-pointer ${bgSubCard}`}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleDeleteStock(inv)}
                                  aria-label={`Delete ${inv.itemName}`}
                                  className="p-1.5 rounded-lg border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ==================== ORDERS SECTION ==================== */}
            {(activeTab === 'overview' || activeTab === 'orders') && (
              <div className={`rounded-2xl border overflow-hidden ${bgCard}`}>
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold">Customer Orders & Profit Breakdown</h2>
                  <button
                    onClick={() => setOrderModalOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Order</span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs min-w-[640px]">
                    <thead className={isLight ? 'bg-slate-100 text-slate-600' : 'bg-slate-900/80 text-slate-400'}>
                      <tr>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Item & Unit Qty</th>
                        <th className="px-4 py-3">Total / Paid</th>
                        <th className="px-4 py-3">Due</th>
                        <th className="px-4 py-3">Net Profit</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {!data?.orders || data.orders.length === 0 ? (
                        <tr>
                          <td colSpan={7} className={`px-4 py-6 text-center ${textMuted}`}>
                            No orders logged yet today. Speak a voice order or click "+ New Order".
                          </td>
                        </tr>
                      ) : (
                        data.orders.map((o) => (
                          <tr key={o.id}>
                            <td className="px-4 py-3 font-semibold">{o.customer?.name}</td>
                            <td className="px-4 py-3">
                              <div>{o.itemSummary}</div>
                              <div className={`text-[11px] ${textMuted}`}>{o.customSpecs}</div>
                            </td>
                            <td className="px-4 py-3">
                              ₹{inr(o.totalAmount)} <span className="text-teal-600">(₹{inr(o.advancePaid)})</span>
                            </td>
                            <td className="px-4 py-3 font-bold text-amber-600 dark:text-amber-300">₹{inr(o.balanceDue)}</td>
                            <td
                              className={`px-4 py-3 font-bold ${
                                num(o.profit) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                              }`}
                            >
                              {signedInr(o.profit)}
                            </td>
                            <td className="px-4 py-3">
                              <select
                                value={o.status}
                                onChange={(e) => handleOrderStatusChange(o.id, e.target.value)}
                                aria-label={`Status of order ${o.id}`}
                                className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${bgSubCard}`}
                              >
                                <option value="PENDING" className="text-slate-900">PENDING</option>
                                <option value="READY" className="text-slate-900">READY (Notify WA)</option>
                                <option value="DELIVERED" className="text-slate-900">DELIVERED</option>
                              </select>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                onClick={() => handleDeleteOrder(o.id)}
                                aria-label={`Delete order ${o.id}`}
                                className="p-1.5 rounded-lg border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ==================== UDHAAR KHATA & LEDGER ==================== */}
            {(activeTab === 'overview' || activeTab === 'khata') && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
                <div className={`rounded-2xl border p-4 ${bgCard}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-bold">Customer Udhaar Khata</h3>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          setLedgerForm({ customerName: '', txnType: 'PAYMENT_RECEIVED', amount: 0, note: '' });
                          setLedgerModalOpen(true);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        + Jama / Udhaar
                      </button>
                      <button
                        onClick={handleSendUdhaarNudges}
                        disabled={sendingNudges}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <BellRing className="w-3 h-3" />
                        <span>{sendingNudges ? 'Sending...' : 'Nudge All'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {!data?.customers || data.customers.length === 0 ? (
                      <p className={`text-xs py-6 text-center ${textMuted}`}>No khata accounts yet.</p>
                    ) : (
                      data.customers.map((c) => {
                        const balance = num(c.udhaarBalance);
                        return (
                          <div key={c.id} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs ${bgSubCard}`}>
                            <div className="min-w-0">
                              <div className="font-semibold truncate">{c.name}</div>
                              <div className={`text-[10px] ${textMuted}`}>+{c.phone}</div>
                            </div>
                            <div className="flex items-center gap-1.5 sm:gap-2">
                              <span className="font-bold text-amber-600 dark:text-amber-300 mr-1">₹{inr(balance)}</span>
                              {balance > 0 && (
                                <>
                                  <button
                                    onClick={() => handleSendSingleUpiReminder(c.name)}
                                    disabled={sendingUpiCustomer === c.name}
                                    title="Send WhatsApp UPI Payment Link & QR"
                                    className="flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    <QrCode className="w-3 h-3" />
                                    <span>{sendingUpiCustomer === c.name ? '...' : 'UPI Link'}</span>
                                  </button>
                                  <button
                                    onClick={() => {
                                      setLedgerForm({
                                        customerName: c.name,
                                        txnType: 'PAYMENT_RECEIVED',
                                        amount: balance,
                                        note: 'Cash/UPI settlement',
                                      });
                                      setLedgerModalOpen(true);
                                    }}
                                    className="px-2 py-1 rounded-md bg-teal-600 hover:bg-teal-500 text-white text-[10px] font-semibold cursor-pointer"
                                  >
                                    Settle
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className={`rounded-2xl border p-4 ${bgCard}`}>
                  <h3 className="text-sm font-bold mb-3">Recent Ledger Transactions</h3>
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {!data?.transactions || data.transactions.length === 0 ? (
                      <p className={`text-xs py-6 text-center ${textMuted}`}>No ledger transactions recorded yet.</p>
                    ) : (
                      data.transactions.map((tx) => (
                        <div key={tx.id} className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${bgSubCard}`}>
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{tx.customer?.name}</div>
                            <div className={`text-[10px] truncate ${textMuted}`}>{tx.note}</div>
                          </div>
                          <span
                            className={`font-bold shrink-0 ${
                              tx.txnType === 'PAYMENT_RECEIVED' ? 'text-teal-600' : 'text-amber-600'
                            }`}
                          >
                            {tx.txnType === 'PAYMENT_RECEIVED' ? `-₹${inr(tx.amount)} JAMA` : `+₹${inr(tx.amount)} UDHAAR`}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== DAILY CONTEXT JOURNAL, REMINDERS & AGENT CONSOLE ==================== */}
            {(activeTab === 'overview' || activeTab === 'journal') && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
                <div className="lg:col-span-2 space-y-5 sm:space-y-6">
                  <div className={`rounded-2xl border p-4 space-y-3 ${bgCard}`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-start sm:items-center gap-2">
                        <BookOpen className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5 sm:mt-0" />
                        <div>
                          <h2 className="text-sm font-bold">Daily Context Journal & Past Day Memory</h2>
                          <p className={`text-xs ${textMuted}`}>
                            Auto-accumulated from every voice turn & order; queryable anytime ("Kal kya hua tha?").
                          </p>
                        </div>
                      </div>
                      <form onSubmit={handleAddJournalNote} className="flex items-center gap-1.5 w-full sm:w-auto">
                        <input
                          type="text"
                          placeholder="Add manual note to today..."
                          value={journalNote}
                          onChange={(e) => setJournalNote(e.target.value)}
                          className={`px-3 py-1.5 rounded-xl border text-xs flex-1 sm:w-48 ${bgSubCard}`}
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer shrink-0"
                        >
                          Save
                        </button>
                      </form>
                    </div>

                    {!data?.dailySummaries || data.dailySummaries.length === 0 ? (
                      <p className={`text-xs py-4 text-center ${textMuted}`}>
                        Speak with VaniKhata to start building today’s summary archive.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {data.dailySummaries.map((day) => (
                          <div key={day.id} className={`p-3.5 rounded-xl border text-xs space-y-2 ${bgSubCard}`}>
                            <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-200 dark:border-slate-800 pb-2">
                              <span className="font-bold text-indigo-600 dark:text-indigo-300">
                                📅 {new Date(day.summaryDate).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                              </span>
                              <div className="flex items-center gap-2 font-semibold">
                                <span>Sales: ₹{inr(day.totalSales)}</span>
                                <span className={num(day.netProfit) >= 0 ? 'text-emerald-600' : 'text-rose-500'}>
                                  ({signedInr(day.netProfit)})
                                </span>
                              </div>
                            </div>
                            <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed opacity-90 max-h-36 overflow-y-auto">
                              {day.conversationNotes || 'No notes logged yet.'}
                            </pre>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className={`rounded-2xl border p-4 ${bgCard}`}>
                      <div className="flex items-center gap-2 mb-3">
                        <Clock className="w-4 h-4 text-indigo-500" />
                        <h2 className="text-sm font-bold">Scheduled WhatsApp Reminders</h2>
                      </div>
                      {!data?.reminders || data.reminders.length === 0 ? (
                        <p className={`text-xs py-4 text-center ${textMuted}`}>
                          Say "Hey Vani, remind me in 1 minute to check stock" to test auto WhatsApp alerts.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {data.reminders.map((rem) => (
                            <div key={rem.id} className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${bgSubCard}`}>
                              <div className="min-w-0">
                                <div className="font-bold truncate">{rem.taskTitle}</div>
                                <div className={`text-[11px] ${textMuted}`}>
                                  {new Date(rem.remindAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    rem.status === 'SENT' ? 'bg-teal-500/15 text-teal-700' : 'bg-amber-500/15 text-amber-700'
                                  }`}
                                >
                                  {rem.status}
                                </span>
                                <button
                                  onClick={() => handleDeleteReminder(rem.id)}
                                  aria-label="Delete reminder"
                                  className="text-rose-500 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className={`rounded-2xl border p-4 ${bgCard}`}>
                      <div className="flex items-center gap-2 mb-3">
                        <Layers className="w-4 h-4 text-purple-500" />
                        <h2 className="text-sm font-bold">Custom Shop & Expense Logs</h2>
                      </div>
                      {!data?.universalRecords || data.universalRecords.length === 0 ? (
                        <p className={`text-xs py-4 text-center ${textMuted}`}>
                          Logs shop expenses, delivery boy wages, or non-retail workflows.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {data.universalRecords.map((rec) => (
                            <div key={rec.id} className={`p-3 rounded-xl border text-xs space-y-1 ${bgSubCard}`}>
                              <div className="flex items-center justify-between">
                                <span className="px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-700 dark:text-purple-300 font-bold text-[10px]">
                                  {rec.businessCategory} • {rec.recordType}
                                </span>
                                <button
                                  onClick={() => handleDeleteUniversal(rec.id)}
                                  aria-label="Delete record"
                                  className="text-rose-500 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div className="font-bold">{rec.entityName} {num(rec.amount) > 0 ? `(₹${inr(rec.amount)})` : ''}</div>
                              <div className={textMuted}>{rec.summary}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right Column: Live Gemini Tool Console & WhatsApp EOD Preview */}
                <div className="space-y-4">
                  <div className={`rounded-2xl border flex flex-col max-h-[520px] ${bgCard}`}>
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                      <Terminal className="w-4 h-4 text-indigo-500" />
                      <h2 className="text-sm font-bold">Gemini Tool Console</h2>
                    </div>
                    <div className="p-4 overflow-y-auto space-y-3 flex-1 font-mono text-[11px]">
                      {toolLogs.length === 0 ? (
                        <div className={`text-center py-8 ${textMuted}`}>
                          Click Start Voice and say "Hey Vani" to watch Gemini execute tools live.
                        </div>
                      ) : (
                        toolLogs.map((log) => (
                          <div key={log.id} className={`border rounded-xl p-3 space-y-1 ${bgSubCard}`}>
                            <div className="flex justify-between font-bold text-teal-600 dark:text-teal-400">
                              <span>⚡ {log.name}()</span>
                              <span className="text-[10px] opacity-60">{log.timestamp}</span>
                            </div>
                            <pre className="text-indigo-600 dark:text-indigo-300 whitespace-pre-wrap break-all">
                              {JSON.stringify(log.args, null, 2)}
                            </pre>
                            {log.result && (
                              <pre className="text-emerald-700 dark:text-emerald-300 border-t border-slate-200 dark:border-slate-800 pt-1 whitespace-pre-wrap break-all">
                                → {JSON.stringify(log.result, null, 2)}
                              </pre>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {eodPreview && (
                    <div className={`rounded-2xl border p-4 space-y-2 ${bgCard}`}>
                      <div className="flex items-center justify-between text-xs font-bold text-teal-600">
                        <span className="flex items-center gap-1.5"><MessageSquareText className="w-4 h-4" /> WhatsApp EOD Digest</span>
                        <button onClick={() => setEodPreview(null)} className="text-[11px] opacity-70 cursor-pointer">Close</button>
                      </div>
                      <pre className={`text-xs rounded-xl p-3 whitespace-pre-wrap font-sans ${bgSubCard}`}>{eodPreview}</pre>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>

        {/* ==================== MODALS ==================== */}

        {/* VaniBox Smart-Speaker Hardware Simulation Modal */}
        <HardwareSimulatorModal
          isOpen={isHardwareOpen}
          onClose={() => setIsHardwareOpen(false)}
          isConnected={isConnected}
          isConnecting={isConnecting}
          isSpeaking={isSpeaking}
          isNearFieldOpen={isNearFieldOpen}
          micLevel={micLevel}
          noiseGate={noiseGate}
          onNoiseGateChange={setNoiseGate}
          liveTranscript={liveTranscript}
          assistantTranscript={assistantTranscript}
          statusText={statusText}
          onToggleVoice={() => (voiceActive ? disconnect() : void connect())}
          onTriggerDemoPhrase={(phrase) => sendTextCommand(phrase)}
        />

        {/* Add / Edit Stock Modal */}
        {stockModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
            <form
              onSubmit={handleSaveStock}
              className={`w-full max-w-md rounded-t-3xl sm:rounded-2xl border p-5 space-y-4 max-h-[90dvh] overflow-y-auto ${bgCard}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm">{editingStock.id ? 'Edit Kirana Stock Item' : 'Add Kirana Stock Item'}</h3>
                <button type="button" onClick={() => setStockModalOpen(false)} aria-label="Close" className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold block mb-1">Item Name</label>
                  <input
                    required
                    placeholder="e.g. Toor Dal Premium"
                    value={editingStock.itemName || ''}
                    onChange={(e) => setEditingStock({ ...editingStock, itemName: e.target.value })}
                    className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Quantity</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      required
                      value={editingStock.stockQty ?? 0}
                      onChange={(e) => setEditingStock({ ...editingStock, stockQty: Number(e.target.value) })}
                      className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Measurement Unit</label>
                    <select
                      value={editingStock.unit || 'kg'}
                      onChange={(e) => setEditingStock({ ...editingStock, unit: e.target.value })}
                      className={`w-full px-3 py-2.5 rounded-xl border font-semibold ${bgSubCard}`}
                    >
                      {MEASUREMENT_UNITS.map((u) => (
                        <option key={u} value={u} className="text-slate-900">{u}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Purchase Cost / {editingStock.unit || 'unit'} (₹)</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      required
                      value={editingStock.costPrice ?? 0}
                      onChange={(e) => setEditingStock({ ...editingStock, costPrice: Number(e.target.value) })}
                      className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Selling Price / {editingStock.unit || 'unit'} (₹)</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      required
                      value={editingStock.unitPrice ?? 0}
                      onChange={(e) => setEditingStock({ ...editingStock, unitPrice: Number(e.target.value) })}
                      className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 items-center">
                  <div>
                    <label className="font-semibold block mb-1">Low Stock Alert At</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      required
                      value={editingStock.lowStockThreshold ?? 5}
                      onChange={(e) => setEditingStock({ ...editingStock, lowStockThreshold: Number(e.target.value) })}
                      className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                    />
                  </div>
                  <div className="pt-4 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    Margin: ₹{(num(editingStock.unitPrice) - num(editingStock.costPrice)).toFixed(2)} / {editingStock.unit || 'unit'}
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setStockModalOpen(false)} className={`px-3.5 py-2 rounded-xl border text-xs cursor-pointer ${bgSubCard}`}>Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
                  {saving ? 'Saving...' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* New Order Modal */}
        {orderModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
            <form
              onSubmit={handleCreateOrder}
              className={`w-full max-w-md rounded-t-3xl sm:rounded-2xl border p-5 space-y-4 max-h-[90dvh] overflow-y-auto ${bgCard}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm">Create Kirana Order</h3>
                <button type="button" onClick={() => setOrderModalOpen(false)} aria-label="Close" className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold block mb-1">Customer Name</label>
                  <input
                    required
                    placeholder="e.g. Sunita Joshi"
                    value={newOrderForm.customerName}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, customerName: e.target.value })}
                    className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Item Name</label>
                  <input
                    required
                    value={newOrderForm.itemSummary}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, itemSummary: e.target.value })}
                    className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Quantity (e.g. 500 or 2)</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      required
                      value={newOrderForm.quantity}
                      onChange={(e) => setNewOrderForm({ ...newOrderForm, quantity: Number(e.target.value) })}
                      className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Unit</label>
                    <select
                      value={newOrderForm.unit}
                      onChange={(e) => setNewOrderForm({ ...newOrderForm, unit: e.target.value })}
                      className={`w-full px-3 py-2.5 rounded-xl border font-semibold ${bgSubCard}`}
                    >
                      {MEASUREMENT_UNITS.map((u) => (
                        <option key={u} value={u} className="text-slate-900">{u}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Total Amount (₹)</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      required
                      value={newOrderForm.totalAmount}
                      onChange={(e) => setNewOrderForm({ ...newOrderForm, totalAmount: Number(e.target.value) })}
                      className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Advance Paid (₹)</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      required
                      value={newOrderForm.advancePaid}
                      onChange={(e) => setNewOrderForm({ ...newOrderForm, advancePaid: Number(e.target.value) })}
                      className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 font-medium py-1">
                  <input
                    type="checkbox"
                    checked={newOrderForm.sendWhatsAppBill}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, sendWhatsAppBill: e.target.checked })}
                  />
                  <span>Send WhatsApp Receipt Immediately</span>
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setOrderModalOpen(false)} className={`px-3.5 py-2 rounded-xl border text-xs cursor-pointer ${bgSubCard}`}>Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
                  {saving ? 'Creating...' : 'Create Order'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Settle / Add Udhaar Modal */}
        {ledgerModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
            <form
              onSubmit={handleSaveLedger}
              className={`w-full max-w-md rounded-t-3xl sm:rounded-2xl border p-5 space-y-4 max-h-[90dvh] overflow-y-auto ${bgCard}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm">Record Udhaar / Jama Payment</h3>
                <button type="button" onClick={() => setLedgerModalOpen(false)} aria-label="Close" className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold block mb-1">Customer Name</label>
                  <input
                    required
                    value={ledgerForm.customerName}
                    onChange={(e) => setLedgerForm({ ...ledgerForm, customerName: e.target.value })}
                    className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Entry Type</label>
                    <select
                      value={ledgerForm.txnType}
                      onChange={(e) => setLedgerForm({ ...ledgerForm, txnType: e.target.value as 'PAYMENT_RECEIVED' | 'CREDIT_ADDED' })}
                      className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                    >
                      <option value="PAYMENT_RECEIVED" className="text-slate-900">PAYMENT RECEIVED (Jama)</option>
                      <option value="CREDIT_ADDED" className="text-slate-900">CREDIT ADDED (Udhaar)</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Amount (₹)</label>
                    <input
                      type="number"
                      step="any"
                      min={0.01}
                      required
                      value={ledgerForm.amount}
                      onChange={(e) => setLedgerForm({ ...ledgerForm, amount: Number(e.target.value) })}
                      className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                    />
                  </div>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Note (optional)</label>
                  <input
                    placeholder="e.g. Cash / UPI settlement"
                    value={ledgerForm.note}
                    onChange={(e) => setLedgerForm({ ...ledgerForm, note: e.target.value })}
                    className={`w-full px-3 py-2.5 rounded-xl border ${bgSubCard}`}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setLedgerModalOpen(false)} className={`px-3.5 py-2 rounded-xl border text-xs cursor-pointer ${bgSubCard}`}>Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
                  {saving ? 'Saving...' : 'Save Entry'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Full-Screen Snap-to-Stock & Supplier Bill Camera Scanner */}
        {cameraOpen && (
          <div className="fixed inset-0 z-50 h-[100dvh] w-screen bg-black flex flex-col justify-between overflow-hidden select-none">
            {/* Full-Bleed Live Camera Feed */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 h-full w-full object-cover"
            />

            {/* Subtle Viewfinder Framing Guides */}
            <div className="pointer-events-none absolute inset-6 sm:inset-14 border border-white/25 rounded-3xl flex items-center justify-center">
              <div className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-purple-400 rounded-tl-3xl" />
              <div className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-purple-400 rounded-tr-3xl" />
              <div className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-purple-400 rounded-bl-3xl" />
              <div className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-purple-400 rounded-br-3xl" />
            </div>

            {/* Top Overlay Header */}
            <div className="relative z-10 flex items-center justify-between px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent text-white">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-600/90 flex items-center justify-center shadow">
                  <Camera className="w-4 h-4 text-white" />
                </div>
                <div>
                  <div className="text-sm font-bold leading-tight">Snap-to-Stock Bill Scanner</div>
                  <div className="text-[11px] text-slate-300">
                    Align supplier invoice or grocery items inside the frame
                  </div>
                </div>
              </div>
              <button
                onClick={closeCameraScanner}
                aria-label="Close scanner"
                className="w-10 h-10 rounded-full bg-black/60 border border-white/20 flex items-center justify-center text-white hover:bg-black/80 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Bottom Overlay Shutter & Controls */}
            <div className="relative z-10 px-4 sm:px-6 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/90 via-black/60 to-transparent flex flex-col items-center gap-3 text-white">
              {!isConnected && (
                <div className="px-3.5 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-medium text-center">
                  {isConnecting
                    ? 'Connecting Gemini Live… Capture unlocks in a moment'
                    : 'Voice session required to scan bill'}
                </div>
              )}

              <div className="w-full max-w-md flex items-center justify-between gap-4">
                <button
                  onClick={closeCameraScanner}
                  className="px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  onClick={captureAndScanBill}
                  disabled={!isConnected}
                  className="flex-1 flex items-center justify-center gap-2 py-3.5 px-6 rounded-2xl bg-purple-600 hover:bg-purple-500 active:scale-[0.98] text-white text-sm font-bold shadow-xl shadow-purple-900/50 transition cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-5 h-5" />
                  <span>Capture & Update Stock</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}