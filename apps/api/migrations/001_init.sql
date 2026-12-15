CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text,
  name text NOT NULL DEFAULT '',
  phone text,
  locale text NOT NULL DEFAULT 'ru',
  email_verified_at timestamptz,
  role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','operator','content','manager','owner')),
  permissions text[],
  is_blocked boolean NOT NULL DEFAULT false,
  bonus_balance int NOT NULL DEFAULT 0 CHECK (bonus_balance >= 0),
  total_spent int NOT NULL DEFAULT 0,
  admin_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE identities (
  provider text NOT NULL, provider_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_id), UNIQUE (user_id, provider)
);
CREATE TABLE sessions (
  id text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip text, user_agent text, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);
CREATE INDEX ON sessions(user_id);
CREATE TABLE email_codes (
  id bigserial PRIMARY KEY, email text NOT NULL, purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
  code_hash text NOT NULL, attempts int NOT NULL DEFAULT 0, used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);
CREATE INDEX ON email_codes(email, purpose, created_at DESC);

CREATE TABLE categories (
  id serial PRIMARY KEY, slug text NOT NULL UNIQUE, parent_id int REFERENCES categories(id) ON DELETE SET NULL,
  name jsonb NOT NULL, image text, sort int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true
);
CREATE TABLE ingredients (
  id serial PRIMARY KEY, name jsonb NOT NULL, kind text NOT NULL CHECK (kind IN ('sauce','cheese','meat','veg','other')),
  price int NOT NULL CHECK (price >= 0), is_topping boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true
);
CREATE TABLE pizza_sizes (
  id serial PRIMARY KEY, label jsonb NOT NULL, cm int NOT NULL, topping_factor numeric(4,2) NOT NULL DEFAULT 1,
  builder_price int NOT NULL CHECK (builder_price >= 0), sort int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true
);
CREATE TABLE doughs (
  id serial PRIMARY KEY, name jsonb NOT NULL, price int NOT NULL DEFAULT 0, sort int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true
);
CREATE TABLE products (
  id serial PRIMARY KEY, slug text NOT NULL UNIQUE, category_id int NOT NULL REFERENCES categories(id),
  kind text NOT NULL CHECK (kind IN ('pizza','simple','combo')),
  name jsonb NOT NULL, description jsonb NOT NULL, composition jsonb NOT NULL DEFAULT '{"ru":"","kk":"","en":""}',
  image text NOT NULL DEFAULT '', price int NOT NULL CHECK (price >= 0),
  weight_g int, kcal int, in_stock boolean NOT NULL DEFAULT true, active boolean NOT NULL DEFAULT true,
  featured boolean NOT NULL DEFAULT false, is_new boolean NOT NULL DEFAULT false, sort int NOT NULL DEFAULT 0,
  sold_count int NOT NULL DEFAULT 0, rating_avg numeric(3,2) NOT NULL DEFAULT 0, rating_count int NOT NULL DEFAULT 0,
  deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON products(category_id) WHERE deleted_at IS NULL;
CREATE TABLE product_prices (
  product_id int NOT NULL REFERENCES products(id) ON DELETE CASCADE, size_id int NOT NULL REFERENCES pizza_sizes(id) ON DELETE CASCADE,
  price int NOT NULL CHECK (price >= 0), weight_g int, kcal int, PRIMARY KEY (product_id, size_id)
);
CREATE TABLE product_ingredients (
  product_id int NOT NULL REFERENCES products(id) ON DELETE CASCADE, ingredient_id int NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  removable boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0, PRIMARY KEY (product_id, ingredient_id)
);
CREATE INDEX ON product_ingredients(ingredient_id);
CREATE TABLE combo_items (
  combo_id int NOT NULL REFERENCES products(id) ON DELETE CASCADE, product_id int NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size_id int REFERENCES pizza_sizes(id), qty int NOT NULL DEFAULT 1 CHECK (qty > 0), PRIMARY KEY (combo_id, product_id)
);
CREATE TABLE promotions (
  id serial PRIMARY KEY, slug text NOT NULL UNIQUE, title jsonb NOT NULL, description jsonb NOT NULL, image text NOT NULL DEFAULT '',
  percent int NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 90),
  category_ids int[] NOT NULL DEFAULT '{}', product_ids int[] NOT NULL DEFAULT '{}',
  starts_at timestamptz NOT NULL DEFAULT now(), ends_at timestamptz, active boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0
);
CREATE TABLE promocodes (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE CHECK (code = upper(code)), type text NOT NULL CHECK (type IN ('percent','fixed')),
  value int NOT NULL CHECK (value > 0), min_total int NOT NULL DEFAULT 0, product_ids int[] NOT NULL DEFAULT '{}',
  starts_at timestamptz, ends_at timestamptz, max_uses int, per_customer int, used_count int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (type <> 'percent' OR value <= 100)
);
CREATE TABLE delivery_zones (
  id serial PRIMARY KEY, name jsonb NOT NULL, fee int NOT NULL CHECK (fee >= 0), free_from int, min_order int NOT NULL DEFAULT 0,
  eta_min int NOT NULL DEFAULT 45, polygon jsonb NOT NULL DEFAULT '[]', active boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0
);
CREATE TABLE addresses (
  id serial PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, label text NOT NULL DEFAULT '',
  zone_id int REFERENCES delivery_zones(id) ON DELETE SET NULL, street text NOT NULL, house text NOT NULL, apartment text NOT NULL DEFAULT '',
  floor text NOT NULL DEFAULT '', entrance text NOT NULL DEFAULT '', comment text NOT NULL DEFAULT '', lat float8, lng float8,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON addresses(user_id);

CREATE SEQUENCE order_number_seq START 10001;
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE DEFAULT ('Q' || nextval('order_number_seq')),
  token text NOT NULL UNIQUE, idempotency_key text NOT NULL UNIQUE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'placed' CHECK (status IN ('placed','confirmed','cooking','on_way','delivered','cancelled')),
  type text NOT NULL CHECK (type IN ('delivery','pickup')),
  payment_method text NOT NULL CHECK (payment_method IN ('online','cash','kaspi','card')),
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','pending','paid','failed','refunded')),
  name text NOT NULL, phone text NOT NULL, email text NOT NULL, address jsonb, zone_id int REFERENCES delivery_zones(id) ON DELETE SET NULL,
  comment text NOT NULL DEFAULT '', scheduled_for timestamptz, eta_at timestamptz NOT NULL,
  subtotal int NOT NULL, promotion_discount int NOT NULL DEFAULT 0, promo_discount int NOT NULL DEFAULT 0, bonus_used int NOT NULL DEFAULT 0,
  delivery_fee int NOT NULL DEFAULT 0, total int NOT NULL CHECK (total >= 0), bonus_earned int NOT NULL DEFAULT 0,
  promocode_id int REFERENCES promocodes(id) ON DELETE SET NULL, promocode text, locale text NOT NULL DEFAULT 'ru',
  cancel_reason text, created_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz, cancelled_at timestamptz
);
CREATE INDEX ON orders(created_at DESC); CREATE INDEX ON orders(user_id, created_at DESC); CREATE INDEX ON orders(status); CREATE INDEX ON orders(scheduled_for);
CREATE TABLE order_items (
  id bigserial PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id int REFERENCES products(id) ON DELETE SET NULL, kind text NOT NULL, title jsonb NOT NULL, image text, options jsonb NOT NULL,
  cart_item jsonb NOT NULL, unit_price int NOT NULL, old_unit_price int NOT NULL, qty int NOT NULL CHECK (qty > 0), total int NOT NULL
);
CREATE INDEX ON order_items(order_id); CREATE INDEX ON order_items(product_id);
CREATE TABLE order_events (
  id bigserial PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE, type text NOT NULL, status text,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL, note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON order_events(order_id);
CREATE TABLE payments (
  id bigserial PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE, provider text NOT NULL,
  provider_payment_id text, amount int NOT NULL, refunded_amount int NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('created','paid','failed','refunded')), is_test boolean NOT NULL DEFAULT false,
  redirect_url text, error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_payment_id)
);
CREATE INDEX ON payments(order_id);

CREATE TABLE favorites (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, product_id int NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, product_id)
);
CREATE TABLE reviews (
  id serial PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, product_id int NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  order_id uuid REFERENCES orders(id) ON DELETE SET NULL, rating int NOT NULL CHECK (rating BETWEEN 1 AND 5), text text NOT NULL DEFAULT '',
  photo text, status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')), reply text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, product_id)
);
CREATE INDEX ON reviews(product_id, status);
CREATE TABLE bonus_transactions (
  id bigserial PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
  amount int NOT NULL, type text NOT NULL CHECK (type IN ('earn','spend','return','revoke','adjust')), note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON bonus_transactions(user_id, created_at DESC);
CREATE TABLE notifications (
  id bigserial PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, order_id uuid REFERENCES orders(id) ON DELETE CASCADE,
  type text NOT NULL, title jsonb NOT NULL, body jsonb NOT NULL, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notifications(user_id, created_at DESC);
CREATE TABLE email_log (
  id bigserial PRIMARY KEY, recipient text NOT NULL, subject text NOT NULL, status text NOT NULL, error text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE banners (
  id serial PRIMARY KEY, title jsonb NOT NULL, subtitle jsonb NOT NULL, button jsonb NOT NULL, image text NOT NULL, link text NOT NULL DEFAULT '/menu',
  active boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0
);
CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL);
CREATE TABLE admin_audit (
  id bigserial PRIMARY KEY, user_id uuid REFERENCES users(id) ON DELETE SET NULL, action text NOT NULL, entity text NOT NULL, entity_id text,
  data jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
