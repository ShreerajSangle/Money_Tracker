import { CalendarDays, ChartColumn, ChartPie, CreditCard, LayoutGrid, Landmark, ReceiptText, Target } from "lucide-react";

/** What is still to come, and where the money is. */
export const plans = [
  { href: "/bills", label: "Bills", icon: CalendarDays },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/debts", label: "Debts", icon: CreditCard },
  { href: "/accounts", label: "Accounts", icon: Landmark },
] as const;

export const places = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/spending", label: "Spending", icon: ReceiptText },
  { href: "/budgets", label: "Budgets", icon: ChartPie },
  ...plans,
  { href: "/reports", label: "Reports", icon: ChartColumn },
] as const;
