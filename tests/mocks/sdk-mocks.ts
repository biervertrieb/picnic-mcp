/**
 * Mock picnic-api client for unit tests.
 * Mirrors the shape of the real PicnicClient so tool handlers can be tested
 * without hitting the live API or needing a PICNIC_AUTH_KEY.
 */

export interface MockSearchResult {
  id: string;
  name: string;
  display_price: number;
  unit_quantity: string;
}

export interface MockProductDetails {
  name: string;
  brand?: string | null;
  unitQuantity: string;
  displayPrice: number;
  unitPrice?: string | null;
  description?: string | null;
  highlights: string[];
  allergens: string[];
  infoSections: Array<{ title: string; content: string }>;
  bundles: Array<{ quantity: number; pricePerUnit: number }>;
  similarProducts: Array<{ name: string; displayPrice: number; id: string }>;
}

export interface MockDeliverySlot {
  slot_id: string;
  window_start: string;
  window_end: string;
  is_available: boolean;
  minimum_order_value?: number;
}

export interface MockOrderLine {
  type: "ORDER_LINE";
  id: string;
  items: Array<{
    type: "ORDER_ARTICLE";
    id: string;
    name: string;
    unit_quantity: string;
  }>;
  display_price: number;
}

export interface MockCart {
  total_count: number;
  items: MockOrderLine[];
  total_price: number;
  checkout_total_price?: number;
  deposit_breakdown: Array<{ type: string; value: number }>;
}

export interface MockDeliveryDetail {
  delivery_id: string;
  creation_time: string;
  slot: MockDeliverySlot;
  eta2?: { start: string; end: string };
  status: "CURRENT" | "COMPLETED" | "CANCELLED";
  delivery_time?: { start: string; end: string };
  orders: Array<{
    id: string;
    creation_time: string;
    total_price: number;
    status: string;
    cancellation_time?: string | null;
    items: MockOrderLine[];
  }>;
  returned_containers: Array<{ type: string; localized_name: string; quantity: number; price: number }>;
}

export interface MockDeliveryPosition {
  version: number;
  scenario_ts: number;
  eta: number;
  eta_window: { start: string; end: string };
  query_interval: number;
  scenario_in_progress: boolean;
}

export interface MockDeliveryScenario {
  version: number;
  scenario: Array<{ ts: number; lat: number; lng: number }>;
  vehicle: { image: string; name?: string };
  driver?: { name: string; photo_url?: string };
}

export function createMockClient(overrides: Partial<MockClient> = {}): MockClient {
  return {
    catalog: {
      search: async () => [],
      getProductDetails: async () => ({
        name: "Mock Product",
        unitQuantity: "1 x 500 ml",
        displayPrice: 250,
        brand: null,
        unitPrice: null,
        description: null,
        highlights: [],
        allergens: [],
        infoSections: [],
        bundles: [],
        similarProducts: [],
      }),
    },
    cart: {
      getCart: async () => ({ total_count: 0, items: [], total_price: 0, deposit_breakdown: [] }),
      addProductToCart: async () => {},
      removeProductFromCart: async () => {},
      clearCart: async () => {},
      setDeliverySlot: async () => {},
      getDeliverySlots: async () => ({ delivery_slots: [] }),
      confirmOrder: async () => ({ order_id: "o_mock", delivery_slot: undefined }),
    },
    delivery: {
      getDeliveries: async () => [],
      getDelivery: async () => ({
        delivery_id: "d_mock",
        creation_time: new Date().toISOString(),
        slot: {
          slot_id: "s_mock",
          window_start: new Date().toISOString(),
          window_end: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
          is_available: true,
        },
        status: "CURRENT",
        orders: [],
        returned_containers: [],
      }),
      cancelDelivery: async () => {},
      getDeliveryPosition: async () => ({
        version: 1,
        scenario_ts: Date.now(),
        eta: Date.now() + 3600000,
        eta_window: { start: new Date(Date.now() + 3500000).toISOString(), end: new Date(Date.now() + 3700000).toISOString() },
        query_interval: 30,
        scenario_in_progress: false,
      }),
      getDeliveryScenario: async () => ({
        version: 1,
        scenario: [],
        vehicle: { image: "" },
      }),
    },
    ...overrides,
  };
}

export interface MockClient {
  catalog: {
    search: (query: string) => Promise<MockSearchResult[]>;
    getProductDetails: (id: string) => Promise<MockProductDetails>;
  };
  cart: {
    getCart: () => Promise<MockCart>;
    addProductToCart: (productId: string, count?: number) => Promise<void>;
    removeProductFromCart: (productId: string, count?: number) => Promise<void>;
    clearCart: () => Promise<void>;
    setDeliverySlot: (slotId: string) => Promise<void>;
    getDeliverySlots: () => Promise<{ delivery_slots: MockDeliverySlot[] }>;
    confirmOrder: (orderId: string) => Promise<{ order_id: string; delivery_slot?: any }>;
  };
  delivery: {
    getDeliveries: (filter?: string[]) => Promise<MockDeliveryDetail[]>;
    getDelivery: (id: string) => Promise<MockDeliveryDetail>;
    cancelDelivery: (id: string) => Promise<void>;
    getDeliveryPosition: (id: string) => Promise<MockDeliveryPosition>;
    getDeliveryScenario: (id: string) => Promise<MockDeliveryScenario>;
  };
}
