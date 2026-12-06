export interface Customer {
  id: number;
  name: string;
  phone: string;
  udhaarBalance: number;
  updatedAt: string;
}

export interface InventoryItem {
  id: number;
  itemName: string;
  unit: string;
  stockQty: number;
  lowStockThreshold: number;
  costPrice: number;
  unitPrice: number;
}

export interface ShopOrder {
  id: number;
  customer: Customer;
  itemSummary: string;
  customSpecs: string;
  totalAmount: number;
  advancePaid: number;
  balanceDue: number;
  costOfGoodsSold: number;
  profit: number;
  paymentMode: string;
  deliveryDate: string;
  status: string;
  createdAt: string;
}

export interface LedgerTxn {
  id: number;
  customer: Customer;
  txnType: 'CREDIT_ADDED' | 'PAYMENT_RECEIVED';
  amount: number;
  note: string;
  createdAt: string;
}

export interface UniversalRecord {
  id: number;
  businessCategory: string;
  recordType: string;
  entityName: string;
  summary: string;
  dynamicAttributesJson: string;
  amount: number;
  createdAt: string;
}

export interface ScheduledReminder {
  id: number;
  taskTitle: string;
  remindAt: string;
  targetPhone: string;
  status: 'PENDING' | 'SENT';
  createdAt: string;
}

export interface DailySummary {
  id: number;
  summaryDate: string;
  conversationNotes: string;
  eodDigest: string;
  totalSales: number;
  netProfit: number;
  interactionCount: number;
  updatedAt: string;
}

export interface DashboardData {
  kpis: {
    todayOrderCount: number;
    todaySales: number;
    todayCost: number;
    todayProfit: number;
    todayCash: number;
    totalUdhaar: number;
  };
  orders: ShopOrder[];
  customers: Customer[];
  inventory: InventoryItem[];
  transactions: LedgerTxn[];
  universalRecords: UniversalRecord[];
  reminders: ScheduledReminder[];
  dailySummaries: DailySummary[];
}