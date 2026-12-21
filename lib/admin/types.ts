export interface AdminCustomer {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  plan_name: string | null;
  start_date: string | null;
  due_date: string | null;
  status: string;
  vpn_link: string | null;
  supplier_id?: string | null;
  access_method?: 'link' | 'app';
  last_reminder_sent: string | null;
  notes: string | null;
  created_at: string;
}

export interface AdminOrder {
  id: string;
  email: string;
  plan_name: string;
  plan_code: string | null;
  vpn_link: string | null;
  supplier_id?: string | null;
  access_method?: 'link' | 'app';
  status: string;
  amount_cents: number | null;
  currency: string | null;
  dodo_payment_id: string | null;
  created_at: string;
}
