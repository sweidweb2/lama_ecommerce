// Order, cart, payment, shipping, and promo types.
// These are app-level TypeScript interfaces that mirror the DB schema.

export type UUID = string;

// ---------- Enums ----------

export type OrderStatus =
  | 'pending'
  | 'processing'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'returned'
  | 'cancelled';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';

export type DiscountType = 'percentage' | 'fixed';

// ---------- Cart ----------

export interface Cart {
  id: UUID;
  user_id: UUID | null;
  session_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CartItem {
  id: UUID;
  cart_id: UUID;
  customised_product_id: UUID;
  quantity: number;
  created_at: string;
}

// ---------- Orders ----------

export interface Order {
  id: UUID;
  user_id: UUID | null;
  session_id: string | null;
  status: OrderStatus;
  subtotal: number | null;
  shipping_fee: number | null;
  discount: number | null;
  total: number | null;
  payment_status: PaymentStatus;
  promo_code_id?: string | null;
  address_snapshot: AddressSnapshot | null;
  phone: string | null;
  email: string | null;
  /** Zone selected at checkout; null if zone was deleted. */
  shipping_zone_id?: UUID | null;
  /** Immutable zone name snapshot at checkout. */
  shipping_zone_name?: string | null;
  /** True after line quantities were returned to variant stock. */
  stock_restored?: boolean;
  created_at: string;
  updated_at: string;
}

/** Shape of the address stored as a JSONB snapshot on orders. */
export interface AddressSnapshot {
  country: string;
  city: string;
  address: string;
  postal_code?: string | null;
}

export interface OrderItem {
  id: UUID;
  order_id: UUID;
  customised_product_id: UUID | null;
  quantity: number;
  price_snapshot: number | null;
  product_name_snapshot: string | null;
  size_snapshot: string | null;
  material_snapshot: string | null;
  color_snapshot: string | null;
  /** Edition name at checkout (null for products without editions). */
  edition_snapshot?: string | null;
  created_at: string;
}

// ---------- Payments ----------

export interface Payment {
  id: UUID;
  order_id: UUID;
  status: PaymentStatus;
  transaction_id: string | null;
  paid_at: string | null;
  amount: number | null;
  currency: string | null;
  gateway: string | null;
  payment_method: string | null;
  payment_url: string | null;
  callback_payload: unknown | null; // jsonb
  created_at: string;
}

// ---------- Shipping ----------

export interface ShippingZone {
  id: UUID;
  name: string;
  estimated_time: string | null;
  created_at: string;
}

export interface ShippingFee {
  id: UUID;
  zone_id: UUID;
  fee: number | null;
  created_at: string;
}

export interface Shipment {
  id: UUID;
  order_id: UUID;
  carrier_name: string | null;
  tracking_number: string | null;
  created_at: string;
}

// ---------- Promotions ----------

export interface PromoCode {
  id: UUID;
  code: string;
  discount_type: DiscountType;
  discount_value: number | null;
  expires_at: string | null;
  max_uses: number | null;
  /** Max orders per customer (account, or email for guests). null = unlimited. */
  max_uses_per_customer: number | null;
  use_count: number;
  is_active: boolean;
  created_at: string;
}

// ---------- Helpful composites ----------

export interface OrderWithItems extends Order {
  items?: OrderItem[];
  payments?: Payment[];
  shipment?: Shipment | null;
}

export interface CartWithItems extends Cart {
  items?: CartItem[];
}
