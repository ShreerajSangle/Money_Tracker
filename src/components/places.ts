import { CalendarDays, ChartColumn, ChartPie, CreditCard, LayoutGrid, Landmark, ListChecks, ReceiptText, Target } from "lucide-react";

/** What is still to come. One place in the menu, four pages behind it. */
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
  { href: "/bills", label: "Plan", icon: ListChecks },
  { href: "/reports", label: "Reports", icon: ChartColumn },
] as const;

/** Whether a menu entry stands for the page that is open. */
export const isHere = (href: string, path: string) => href === path || (href === "/bills" && plans.some((p) => p.href === path));
