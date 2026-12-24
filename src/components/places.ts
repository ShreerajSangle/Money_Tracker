import { CalendarDays, ChartColumn, ChartPie, CreditCard, LayoutGrid, ReceiptText, Target } from "lucide-react";

export const places = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/spending", label: "Spending", icon: ReceiptText },
  { href: "/budgets", label: "Budgets", icon: ChartPie },
  { href: "/bills", label: "Bills", icon: CalendarDays },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/debts", label: "Debts", icon: CreditCard },
  { href: "/reports", label: "Reports", icon: ChartColumn },
] as const;
