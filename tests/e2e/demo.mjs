// The built app with made-up money, on this computer only. Everything resets when it stops.
import { spawn } from "node:child_process";
import { startFakeSupabase } from "./fake-supabase.mjs";

const app = Number(process.env.PORT ?? 3100), api = app + 51200, site = `http://localhost:${app}`;
const [email, password, code] = ["demo@example.com", "just-a-demo-password", "123456"];
const fake = await startFakeSupabase(api, "demo-secret", { code, mail: false, people: [
  { name: "Demo", role: "owner", email, password }, { name: "Ana", role: "member", email: "ana@example.com", password },
] });

// Payday is always three days away, so the demo looks the same whenever it runs.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(Date.now());
const me = (await fake.db.query("select user_id from members where role = 'owner'")).rows[0].user_id;
const add = (sql, ...values) => fake.db.query(sql.replaceAll(":me", "$1::uuid").replaceAll(":today", "$2::date"), [me, today, ...values]);
await add("insert into settings (user_id, payday_weekday, pay_anchor, pay_since, typical_pay_cents, cushion_cents) values (:me, extract(isodow from :today + 3), :today + 3, :today - 77, 45000, 10000)");
await add(`insert into categories (user_id, name, icon, color, limit_cents, position, period) select :me, v.* from (values
  ('Food', 'utensils', 'burgundy', 18000, 1, 'monthly'), ('Groceries', 'basket', 'clay', 24000, 2, 'monthly'), ('Fun', 'clapperboard', 'champagne', 10000, 3, 'monthly'), ('Transport', 'train', 'midnight', 10000, 4, 'monthly'),
  ('Home', 'house', 'moss', 12000, 5, 'monthly'), ('Travel', 'plane', 'sage', 120000, 6, 'yearly'), ('Gifts', 'gift', 'slate', 30000, 7, 'yearly')) v where :today is not null`);
await add("insert into transactions (user_id, kind, delta_cents, label, occurred_on) values (:me, 'opening', 64000, 'Opening balance', :today - 77)");
await add("insert into transactions (user_id, kind, delta_cents, label, payday_on, occurred_on) select :me, 'income', 45000 + ((n * 37) % 11 - 5) * 900, 'Salary', :today + 3 - 7 * n, :today + 3 - 7 * n from generate_series(1, 11) n");
// Counted back from today, so this week always has something in it.
await add(`insert into transactions (user_id, kind, delta_cents, label, category_id, occurred_on)
  select :me, 'spending', -(v.cents + ((:today - d::date) * 53) % (v.cents / 5)), v.label, c.id, d::date
  from generate_series(:today - 76, :today, '1 day') d join (values
    (0, 'Food', 420, 'Coffee'), (1, 'Transport', 1950, 'Leap card'), (1, 'Food', 390, 'Coffee'), (2, 'Food', 1350, 'Lunch'), (3, 'Home', 1100, 'Dealz'),
    (5, 'Groceries', 4700, 'Tesco'), (5, 'Fun', 1500, 'Cinema'), (6, 'Food', 1600, 'Takeaway'), (6, 'Food', 410, 'Coffee')) v (back, budget, cents, label)
    on (:today - d::date) % 7 = v.back join categories c on c.name = v.budget`);
await add("insert into transactions (user_id, kind, delta_cents, label, category_id, occurred_on) select :me, 'spending', -1700, 'Birthday card and flowers', id, :today - 1 from categories where name = 'Gifts'");
await add(`insert into bills (user_id, name, icon, color, amount_cents, cadence, first_due) select :me, v.name, v.icon, v.color, v.cents, 'monthly', (:today + v.days - interval '2 months')::date from (values
  ('Internet', 'wifi', 'midnight', 4000, 2), ('Phone', 'phone', 'sage', 2000, 6), ('Music', 'music', 'clay', 1099, 11), ('Gym', 'dumbbell', 'moss', 3200, 17), ('Rent share', 'house', 'burgundy', 38000, 9)) v (name, icon, color, cents, days)`);
await add("insert into transactions (user_id, kind, delta_cents, label, bill_id, due_on, occurred_on) select :me, 'bill', -amount_cents, name, id, d, d from (select b.*, (first_due + n * interval '1 month')::date d from bills b, generate_series(0, 1) n) x where d < :today");
// Rent is moved to savings week by week, then paid from there.
await add("insert into savings (user_id, name, start_cents) select :me, 'Backup account', 6000 where :today is not null");
await add("update bills set savings_id = (select id from savings) where name = 'Rent share' and user_id = :me and :today is not null");
await add("insert into transactions (user_id, kind, delta_cents, label, savings_id, occurred_on) select :me, 'savings', -9500, 'Main account to Backup account', id, :today + 3 - 7 * n from savings, generate_series(1, 6) n");
await add("insert into transactions (user_id, kind, delta_cents, label, savings_id, occurred_on) select :me, 'savings', 38000, 'Backup account to Main account', s.id, t.occurred_on from savings s, transactions t where t.label = 'Rent share' and :today is not null order by t.occurred_on desc limit 1");
// Electricity for a household of four, paid in full and partly paid back.
await add("insert into transactions (user_id, kind, delta_cents, label, category_id, total_cents, people, occurred_on) select :me, 'spending', -2500, 'Electricity', id, 10000, 4, :today - 2 from categories where name = 'Home'");
await add("insert into transactions (user_id, kind, delta_cents, label, shared_id, occurred_on) select :me, v.kind, v.cents, 'Electricity', id, :today - v.ago from transactions, (values ('lent', -7500, 2), ('repaid', 2500, 1)) v (kind, cents, ago) where label = 'Electricity'");
await add("insert into transactions (user_id, kind, delta_cents, label, category_id, occurred_on) select :me, 'spending', -18900, 'Flights to Lisbon', id, :today - 40 from categories where name = 'Travel'");
await add("insert into goals (user_id, name, icon, color, target_cents, already_saved_cents, weekly_cents) select :me, v.* from (values ('Lisbon trip', 'plane', 'burgundy', 90000, 0, 4000), ('Rainy day', 'umbrella', 'moss', 60000, 42000, 1000)) v where :today is not null");
await add("insert into transactions (user_id, kind, delta_cents, label, goal_id, occurred_on) select :me, 'goal', -weekly_cents, name, id, :today + 4 - 7 * n from goals, generate_series(2, 9) n");
await add("insert into debts (user_id, name, borrowed_cents, start_cents, yearly_rate, payment_cents, first_due) values (:me, 'Credit card', 90000, 54000, 19.9, 6000, (:today + 13 - interval '2 months')::date)");
await add("insert into transactions (user_id, kind, delta_cents, label, debt_id, due_on, occurred_on) select :me, 'debt', -payment_cents, name, id, d, d from (select x.*, (first_due + n * interval '1 month')::date d from debts x, generate_series(0, 1) n) y where d < :today");

// Start from whatever leaves an ordinary balance today.
await add("update transactions set delta_cents = delta_cents + 78000 - (select sum(delta_cents) from transactions where user_id = :me and :today is not null) where user_id = :me and kind = 'opening'");

// Only this computer can reach it.
const next = spawn("node_modules/.bin/next", ["start", "-p", String(app), "-H", "localhost"], { stdio: "inherit",
  env: { ...process.env, SUPABASE_URL: `http://127.0.0.1:${api}`, SUPABASE_PUBLISHABLE_KEY: "demo-publishable", SUPABASE_SECRET_KEY: "demo-secret", SITE_URL: site, OWNER_EMAIL: email } });
console.log(`\nDemo: ${site}\nEmail ${email}, password ${password}, code ${code}\n`);
const stop = () => { next.kill(); process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop); next.on("exit", () => process.exit(1));
