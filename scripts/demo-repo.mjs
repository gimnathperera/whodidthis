#!/usr/bin/env node
// Builds the small demo repository used for the README screenshots and GIF.
//
//   node scripts/demo-repo.mjs <empty-directory>
//
// Everyone in it is made up. Dates are relative to now, so annotations read "3 days ago".
// The repository's own Git identity is Maya Chen, so her lines show "You".
//
// Shot list (Default Dark Modern, font size 15, minimap and breadcrumbs off):
//   demo.gif         Sidebar hidden. Click line 18 (Leo), arrow down through the discount lines (You)
//                    to the `total` line (Sam), hover the annotation, open Line History, pick Leo's change.
//   inline.png       Cursor at the end of `const total = ...` (line 22) in src/checkout.ts.
//   hover.png        Hover the annotation on that line.
//   line-history.png Line History on that line: four changes by three people.
//   who-else.png     Select the `checkout` function (lines 13-25), run Who Else Touched This?.
//
// The `total` line was written by Leo, changed by Priya twice, then by Sam.
// src/discounts.ts was renamed from src/pricing.ts, and line 10 has an uncommitted edit.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/demo-repo.mjs <empty-directory>');
  process.exit(1);
}
if (existsSync(dir) && readdirSync(dir).length > 0) {
  console.error(`${dir} is not empty`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });

const people = {
  maya: ['Maya Chen', 'maya.chen@example.com'],
  leo: ['Leo Park', 'leo.park@example.com'],
  priya: ['Priya Nair', 'priya.nair@example.com'],
  sam: ['Sam Rivera', 'sam.rivera@example.com'],
};

function git(args, env = {}) {
  return execFileSync('git', args, { cwd: dir, env: { ...process.env, ...env }, encoding: 'utf8' });
}

function write(file, text) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text.replace(/^\n/, ''));
}

function commit(who, daysAgo, message) {
  const [name, email] = people[who];
  // Spread commits over working hours so they don't all share a time.
  const date = `${Math.floor(Date.now() / 1000 - daysAgo * 86400 - 3600 * (daysAgo % 7))} +0000`;
  git(['add', '-A']);
  git(['commit', '-q', '-m', message], {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    GIT_COMMITTER_DATE: date,
  });
}

function checkout({ module = 'pricing', emptyCheck = false, discount, note = false, shipping = false, total, rounding = false }) {
  return `
import { Cart, CartItem } from './cart';
import { discountFor, Member } from './${module}';

export interface Receipt {
  subtotal: number;
  discount: number;
  total: number;
}

const FREE_SHIPPING_OVER = 50;
const SHIPPING_FEE = 4.99;

export function checkout(cart: Cart, member?: Member): Receipt {
${emptyCheck ? `  if (cart.items.length === 0) {
    throw new Error('Cannot check out an empty cart');
  }

` : ''}  const subtotal = calculateTotal(cart.items);
${note ? '  // Never discount more than the order is worth.\n' : ''}  const discount = ${discount};
${shipping ? '  const shipping = subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;\n' : ''}  const total = ${total};

  return { subtotal, discount, total };
}

export function calculateTotal(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}
${rounding ? `
function roundToCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}
` : ''}`;
}

function discounts({ premium = false }) {
  return `
export type Tier = 'standard'${premium ? " | 'premium'" : ''};

export interface Member {
  id: string;
  tier: Tier;
}

const RATES: Record<Tier, number> = {
  standard: 0.05,${premium ? `\n  premium: 0.15,` : ''}
};

export function discountFor(member: Member | undefined, subtotal: number): number {
  if (!member) return 0;
  return subtotal * RATES[member.tier];
}
`;
}

const cart = (withRemove) => `
export interface CartItem {
  sku: string;
  name: string;
  price: number;
  quantity: number;
}

export interface Cart {
  items: CartItem[];
}

export function addItem(cart: Cart, item: CartItem): Cart {
  const existing = cart.items.find((i) => i.sku === item.sku);
  if (existing) {
    return {
      items: cart.items.map((i) => (i.sku === item.sku ? { ...i, quantity: i.quantity + item.quantity } : i)),
    };
  }
  return { items: [...cart.items, item] };
}
${withRemove ? `
export function removeItem(cart: Cart, sku: string): Cart {
  return { items: cart.items.filter((i) => i.sku !== sku) };
}
` : ''}`;

git(['init', '-q', '-b', 'main']);
git(['config', 'user.name', people.maya[0]]);
git(['config', 'user.email', people.maya[1]]);
git(['config', 'commit.gpgsign', 'false']);
git(['remote', 'add', 'origin', 'https://github.com/example/shop.git']);

write('README.md', '\n# Shop\n\nCart and checkout for the shop front end.\n');
write('src/cart.ts', cart(false));
write('src/pricing.ts', discounts({}));
write('src/checkout.ts', checkout({ discount: 'discountFor(member, subtotal)', total: 'subtotal' }));
commit('leo', 330, 'Add cart and checkout');

write('src/checkout.ts', checkout({ discount: 'discountFor(member, subtotal)', total: 'subtotal - discount' }));
commit('priya', 240, 'Apply member discounts to the checkout total');

write('src/cart.ts', cart(true));
commit('leo', 200, 'Let shoppers remove items from the cart');

git(['mv', 'src/pricing.ts', 'src/discounts.ts']);
write('src/checkout.ts', checkout({ module: 'discounts', discount: 'discountFor(member, subtotal)', total: 'subtotal - discount' }));
commit('sam', 170, 'Rename pricing module to discounts');

write('src/checkout.ts', checkout({ module: 'discounts', emptyCheck: true, discount: 'discountFor(member, subtotal)', total: 'subtotal - discount' }));
commit('leo', 120, 'Refuse to check out an empty cart');

write('src/discounts.ts', discounts({ premium: true }));
commit('priya', 90, 'Add premium membership tier');

write('src/checkout.ts', checkout({ module: 'discounts', emptyCheck: true, discount: 'discountFor(member, subtotal)', total: 'roundToCents(subtotal - discount)', rounding: true }));
commit('priya', 60, 'Round discounted totals to whole cents');

write('src/checkout.ts', checkout({ module: 'discounts', emptyCheck: true, discount: 'discountFor(member, subtotal)', shipping: true, total: 'roundToCents(subtotal - discount + shipping)', rounding: true }));
commit('sam', 21, 'Add free shipping over $50');

write('src/checkout.ts', checkout({ module: 'discounts', emptyCheck: true, discount: 'Math.min(discountFor(member, subtotal), subtotal)', note: true, shipping: true, total: 'roundToCents(subtotal - discount + shipping)', rounding: true }));
commit('maya', 3, 'Cap discounts at the subtotal');

// One uncommitted change, so a line shows "You · Uncommitted changes".
write('src/checkout.ts', checkout({ module: 'discounts', emptyCheck: true, discount: 'Math.min(discountFor(member, subtotal), subtotal)', note: true, shipping: true, total: 'roundToCents(subtotal - discount + shipping)', rounding: true }).replace('FREE_SHIPPING_OVER = 50', 'FREE_SHIPPING_OVER = 40'));

console.log(git(['log', '--format=%h %an, %ar: %s']).trim());
