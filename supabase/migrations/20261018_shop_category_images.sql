create table if not exists shop_image_dims (
  url text primary key,
  width int,
  height int,
  checked_at timestamptz not null default now()
);

-- One real product photo per taxonomy node, chosen by scripts/build-category-images.ts.
-- source = 'manual' rows are never overwritten by the script (admin override).
create table if not exists shop_category_images (
  node_id uuid primary key,
  image_url text not null,
  width int,
  height int,
  source text not null default 'auto',
  updated_at timestamptz not null default now()
);
